import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

let server;
let baseUrl;
let expressMod;
let createRateLimiterFn;

function requestHttp(targetUrl, { method = 'GET', headers = {}, body = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const reqHeaders = { ...headers };
    let payload;

    if (body !== undefined) {
      payload = typeof body === 'string' ? body : JSON.stringify(body);
      if (!reqHeaders['content-type'] && !reqHeaders['Content-Type']) {
        reqHeaders['Content-Type'] = 'application/json';
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let json = null;
          const contentType = String(res.headers['content-type'] || '');
          if (contentType.includes('application/json') && rawBody) {
            try {
              json = JSON.parse(rawBody);
            } catch {
              json = null;
            }
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: rawBody,
            json,
          });
        });
      },
    );

    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

function listenServer(expressApp) {
  return new Promise((resolve, reject) => {
    const srv = expressApp.listen(0, '127.0.0.1');
    srv.once('listening', () => resolve(srv));
    srv.once('error', reject);
  });
}

function closeServer(srv) {
  if (!srv) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (typeof srv.closeAllConnections === 'function') {
      srv.closeAllConnections();
    }
    srv.close((err) => {
      if (err) return reject(err);
      return resolve();
    });
  });
}

before(async () => {
  process.env.TR_QUIET_LOGS = '1';
  process.env.TR_DISABLE_RATE_LIMIT = '1';

  const [{ createApp }, { createRateLimiter }, expressImport] = await Promise.all([
    import('../server.js'),
    import('../server/middleware.js'),
    import('express'),
  ]);

  expressMod = expressImport.default;
  createRateLimiterFn = createRateLimiter;

  const app = createApp();
  server = await listenServer(app);
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await closeServer(server);
});

test('1. GET /api/health retorna 200 com metadados e headers de segurança', async () => {
  const res = await requestHttp(`${baseUrl}/api/health`);

  assert.equal(res.status, 200);
  assert.ok(res.json);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.service, 'TupiniRocket');
  assert.equal(typeof res.json.timestamp, 'string');
  assert.ok(res.headers['x-request-id'], 'Header x-request-id deve estar presente');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
});

test('2. GET /api/openapi.json retorna especificação OpenAPI 3.1.0 completa', async () => {
  const res = await requestHttp(`${baseUrl}/api/openapi.json`);

  assert.equal(res.status, 200);
  assert.ok(res.json);
  assert.equal(res.json.openapi, '3.1.0');
  assert.ok(res.json.paths && typeof res.json.paths === 'object');

  const requiredPaths = [
    '/api/health',
    '/api/audit-url',
    '/api/compare-urls',
    '/api/ga4/properties',
    '/api/ai/copy-lab',
    '/api/stats/sequential',
    '/api/stats/multivariant',
    '/api/stats/guardrails',
  ];

  for (const routePath of requiredPaths) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(res.json.paths, routePath),
      `OpenAPI deve documentar a rota ${routePath}`,
    );
  }
});

test('3. GET /api/docs retorna HTML seguro sem innerHTML referenciando /api/openapi.json', async () => {
  const res = await requestHttp(`${baseUrl}/api/docs`);

  assert.equal(res.status, 200);
  assert.match(String(res.headers['content-type'] || ''), /text\/html/i);
  assert.ok(res.body.includes('TupiniRocket'));
  assert.ok(res.body.includes('/api/openapi.json'));
  assert.equal(res.body.includes('innerHTML'), false);
});

test('4. POST /api/audit-url analisa rawHtml (200) e bloqueia SSRF para metadata IP (400)', async () => {
  const rawHtml = `
    <!DOCTYPE html>
    <html lang="pt-BR">
      <head>
        <title>TupiniRocket Growth SaaS</title>
        <meta name="description" content="Plataforma de Growth Analytics e Experimentação A/B." />
        <script src="https://www.googletagmanager.com/gtag/js?id=G-TRK12345"></script>
      </head>
      <body>
        <h1>Transforme dados em crescimento previsível</h1>
        <a href="/trial" class="btn cta-primary">Começar Teste Grátis</a>
        <form action="/signup" method="POST">
          <input type="email" name="email" required />
          <button type="submit">Criar Conta</button>
        </form>
      </body>
    </html>
  `;

  const okRes = await requestHttp(`${baseUrl}/api/audit-url`, {
    method: 'POST',
    body: {
      url: 'https://app.tupinirocket.com.br/',
      rawHtml,
      goal: 'saas_trial',
    },
  });

  assert.equal(okRes.status, 200);
  assert.ok(okRes.json);
  assert.equal(typeof okRes.json.auditScore, 'number');
  assert.ok(okRes.json.auditScore >= 0 && okRes.json.auditScore <= 100);
  assert.ok(Array.isArray(okRes.json.ctas) && okRes.json.ctas.length >= 1);

  const ssrfRes = await requestHttp(`${baseUrl}/api/audit-url`, {
    method: 'POST',
    body: {
      url: 'http://169.254.169.254/latest/meta-data/',
      goal: 'leads',
    },
  });

  assert.equal(ssrfRes.status, 400);
  assert.ok(ssrfRes.json?.error);
});

test('5. POST /api/compare-urls compara HTMLs diretos e concorrente demo (200)', async () => {
  const primaryHtml = `
    <!DOCTYPE html>
    <html>
      <head><title>Minha Landing Page</title></head>
      <body>
        <h1>Produto B2B</h1>
        <a href="/contato" class="btn">Saiba mais</a>
      </body>
    </html>
  `;

  const competitorHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Concorrente Líder</title>
        <meta name="description" content="Aumente suas conversões com segurança." />
        <script src="https://www.googletagmanager.com/gtag/js?id=G-COMP1234"></script>
        <script src="https://static.hotjar.com/c/hotjar-99999.js"></script>
      </head>
      <body>
        <h1>Aumente 38% sua conversão em 14 dias</h1>
        <h2>Resultados comprovados</h2>
        <a href="/trial" class="btn cta">Testar grátis agora</a>
        <div class="social-proof">Mais de 1.200 empresas confiam</div>
        <form action="/demo"><input type="email" name="email" /><button type="submit">Agendar</button></form>
      </body>
    </html>
  `;

  const directRes = await requestHttp(`${baseUrl}/api/compare-urls`, {
    method: 'POST',
    body: {
      primaryUrl: 'https://minhaempresa.com.br/',
      primaryHtml,
      competitorUrl: 'https://concorrente.com.br/',
      competitorHtml,
      goal: 'saas_trial',
    },
  });

  assert.equal(directRes.status, 200);
  assert.ok(Array.isArray(directRes.json?.axes));
  assert.equal(directRes.json.axes.length, 5);
  assert.ok(directRes.json.martechDiff && typeof directRes.json.martechDiff === 'object');
  assert.ok(Array.isArray(directRes.json.gapHypotheses) && directRes.json.gapHypotheses.length >= 1);

  const demoRes = await requestHttp(`${baseUrl}/api/compare-urls`, {
    method: 'POST',
    body: {
      primaryUrl: 'https://minhaempresa.com.br/',
      primaryHtml,
      useDemoCompetitor: true,
      goal: 'saas_trial',
    },
  });

  assert.equal(demoRes.status, 200);
  assert.ok(Array.isArray(demoRes.json?.axes));
  assert.equal(demoRes.json.axes.length, 5);
  assert.ok(demoRes.json.martechDiff && typeof demoRes.json.martechDiff === 'object');
  assert.ok(Array.isArray(demoRes.json.gapHypotheses) && demoRes.json.gapHypotheses.length >= 1);
});

test('6. POST /api/ga4/report e /api/ga4/properties funcionam em modo sandbox', async () => {
  const reportRes = await requestHttp(`${baseUrl}/api/ga4/report`, {
    method: 'POST',
    body: {
      useSandbox: true,
      goal: 'saas_trial',
      pagePath: '/',
    },
  });

  assert.equal(reportRes.status, 200);
  assert.equal(reportRes.json?.source, 'sandbox_demo');
  assert.ok(Array.isArray(reportRes.json?.dailySeries));
  assert.equal(reportRes.json.dailySeries.length, 14);

  const propsRes = await requestHttp(`${baseUrl}/api/ga4/properties`, {
    method: 'POST',
    body: { useSandbox: true },
  });

  assert.equal(propsRes.status, 200);
  assert.ok(Array.isArray(propsRes.json?.properties));
  assert.ok(propsRes.json.properties.length >= 2);
});

test('7. POST /api/ga4/taxonomy retorna maturityScore e 4 estágios de funil', async () => {
  const res = await requestHttp(`${baseUrl}/api/ga4/taxonomy`, {
    method: 'POST',
    body: {
      existingEvents: [
        { eventName: 'page_view', count: 12000, users: 4500 },
        { eventName: 'sign_up', count: 420, users: 400 },
      ],
      plannedEvents: [
        { eventName: 'sign_up', funnelStage: 'conversion', isKeyEvent: true },
        { eventName: 'pricing_view', funnelStage: 'consideration', isKeyEvent: false },
      ],
      goal: 'saas_trial',
    },
  });

  assert.equal(res.status, 200);
  assert.equal(typeof res.json?.maturityScore, 'number');
  assert.ok(Array.isArray(res.json?.stageBreakdown));
  assert.equal(res.json.stageBreakdown.length, 4);
});

test('8. POST /api/gtm/export, /api/bigquery/sql e /api/experiments/snippet mantêm experimentId sincronizado', async () => {
  const sharedExperiment = {
    id: 'exp_hero_principal',
    title: 'Teste Headline Conversão Imediata',
    controlCopy: 'Começar agora',
    variantCopy: 'Testar grátis por 14 dias',
    elementTarget: 'Headline principal',
  };

  const gtmRes = await requestHttp(`${baseUrl}/api/gtm/export`, {
    method: 'POST',
    body: {
      projectName: 'TupiniRocket SaaS',
      measurementId: 'G-TRK123456',
      containerPublicId: 'GTM-TEST99',
      events: [
        {
          eventName: 'sign_up',
          parameters: [{ name: 'plan', value: 'pro' }],
        },
      ],
    },
  });

  assert.equal(gtmRes.status, 200);
  assert.equal(gtmRes.json?.containerJson?.exportFormatVersion, 2);

  const bqRes = await requestHttp(`${baseUrl}/api/bigquery/sql`, {
    method: 'POST',
    body: {
      projectName: 'TupiniRocket SaaS',
      gcpProjectId: 'tupini-prod-01',
      propertyId: '987654321',
      pagePath: '/planos',
      lookbackDays: 14,
      events: [{ eventName: 'sign_up', funnelStage: 'conversion' }],
      experiment: sharedExperiment,
    },
  });

  assert.equal(bqRes.status, 200);
  assert.ok(Array.isArray(bqRes.json?.queries));
  assert.equal(bqRes.json.queries.length, 4);

  const splitRes = await requestHttp(`${baseUrl}/api/experiments/snippet`, {
    method: 'POST',
    body: {
      projectName: 'TupiniRocket SaaS',
      pageUrl: 'https://app.tupinirocket.com.br/planos',
      experiment: sharedExperiment,
      trafficSplitVariantPct: 50,
      cookieDays: 30,
      conversionEvent: 'sign_up',
      includeAntiFlicker: true,
    },
  });

  assert.equal(splitRes.status, 200);
  assert.equal(typeof splitRes.json?.experimentKey, 'string');
  assert.equal(bqRes.json.experimentId, splitRes.json.experimentKey);
});

test('9. POST /api/ai/recommend e /api/ai/copy-lab operam em modo local com 3 ângulos de copy', async () => {
  const recRes = await requestHttp(`${baseUrl}/api/ai/recommend`, {
    method: 'POST',
    body: {
      project: {
        id: 'proj_local',
        name: 'TupiniRocket LP',
        goal: 'saas_trial',
        url: 'https://app.tupinirocket.com.br/',
      },
      audit: {
        url: 'https://app.tupinirocket.com.br/',
        title: 'TupiniRocket',
        h1s: ['Crescimento previsível com dados'],
        ctas: [{ text: 'Começar grátis' }],
        forms: [{ fieldCount: 2 }],
        detectedTrackers: ['Google Analytics 4'],
        auditScore: 78,
      },
      ga4: {
        conversionRate: 3.2,
        sessions: 14000,
        missingKeyGaps: ['sign_up_start'],
      },
    },
  });

  assert.equal(recRes.status, 200);
  assert.equal(recRes.json?.source, 'heuristic_local');
  assert.ok(Array.isArray(recRes.json?.events) && recRes.json.events.length >= 1);
  assert.ok(Array.isArray(recRes.json?.experiments) && recRes.json.experiments.length >= 1);

  const copyRes = await requestHttp(`${baseUrl}/api/ai/copy-lab`, {
    method: 'POST',
    body: {
      project: {
        name: 'TupiniRocket LP',
        goal: 'saas_trial',
        url: 'https://app.tupinirocket.com.br/',
      },
      audit: {
        title: 'TupiniRocket',
        h1s: ['Crescimento previsível com dados'],
        ctas: [{ text: 'Começar grátis' }],
      },
      goal: 'saas_trial',
      currentHeadline: 'Crescimento previsível com dados',
      currentCta: 'Começar grátis',
    },
  });

  assert.equal(copyRes.status, 200);
  const copyLab = copyRes.json?.copyLab && Array.isArray(copyRes.json.copyLab.variations)
    ? copyRes.json.copyLab
    : copyRes.json;
  assert.ok(Array.isArray(copyLab?.variations));
  assert.equal(copyLab.variations.length, 3);

  const angles = new Set(
    copyLab.variations.map(
      (v) => v.angle || v.framework || v.type || v.strategy || v.key || v.id,
    ),
  );
  assert.ok(angles.has('social_proof'), 'Deve incluir variação social_proof');
  assert.ok(angles.has('risk_reversal'), 'Deve incluir variação risk_reversal');
  assert.ok(angles.has('urgency_clarity'), 'Deve incluir variação urgency_clarity');
});

test('10. POST /api/stats/ab suporta modos sample e results com srm e posteriorCurve', async () => {
  const sampleRes = await requestHttp(`${baseUrl}/api/stats/ab`, {
    method: 'POST',
    body: {
      mode: 'sample',
      baselineRatePct: 4.5,
      mdeRelativePct: 15,
      powerPct: 80,
      confidenceLevelPct: 95,
      monthlyVisitors: 25000,
    },
  });

  assert.equal(sampleRes.status, 200);
  assert.equal(typeof sampleRes.json?.samplePerVariant, 'number');
  assert.ok(Array.isArray(sampleRes.json?.sensitivity));

  const resultsRes = await requestHttp(`${baseUrl}/api/stats/ab`, {
    method: 'POST',
    body: {
      mode: 'results',
      controlVisitors: 5000,
      controlConversions: 150,
      variantVisitors: 5000,
      variantConversions: 210,
      confidenceLevel: 95,
    },
  });

  assert.equal(resultsRes.status, 200);
  assert.ok(resultsRes.json?.srm && typeof resultsRes.json.srm === 'object');
  assert.equal(typeof resultsRes.json.srm.detected, 'boolean');
  assert.ok(resultsRes.json?.posteriorCurve && Array.isArray(resultsRes.json.posteriorCurve.points));
  assert.equal(resultsRes.json.posteriorCurve.points.length, 48);
});

test('11. POST /api/stats/sequential, /api/stats/multivariant e /api/stats/guardrails retornam decisões válidas', async () => {
  const seqRes = await requestHttp(`${baseUrl}/api/stats/sequential`, {
    method: 'POST',
    body: {
      controlVisitors: 4000,
      controlConversions: 120,
      variantVisitors: 4000,
      variantConversions: 175,
      plannedVisitorsPerVariant: 8000,
      alpha: 0.05,
      confidenceLevel: 95,
    },
  });

  assert.equal(seqRes.status, 200);
  assert.equal(typeof seqRes.json?.alwaysValidPValue, 'number');
  assert.ok(seqRes.json.alwaysValidPValue >= 0 && seqRes.json.alwaysValidPValue <= 1);

  const mvRes = await requestHttp(`${baseUrl}/api/stats/multivariant`, {
    method: 'POST',
    body: {
      arms: [
        { id: 'A', name: 'Controle A', visitors: 3000, conversions: 90 },
        { id: 'B', name: 'Variante B', visitors: 3000, conversions: 132 },
        { id: 'C', name: 'Variante C', visitors: 3000, conversions: 105 },
      ],
    },
  });

  assert.equal(mvRes.status, 200);
  assert.ok(Array.isArray(mvRes.json?.arms));
  assert.equal(mvRes.json.arms.length, 3);
  const totalProbBest = mvRes.json.arms.reduce(
    (sum, arm) => sum + Number(arm.probBestPct || 0),
    0,
  );
  assert.ok(
    totalProbBest >= 98 && totalProbBest <= 102,
    `probBestPct deve somar ~100% (recebido ${totalProbBest})`,
  );

  const grRes = await requestHttp(`${baseUrl}/api/stats/guardrails`, {
    method: 'POST',
    body: {
      controlVisitors: 5000,
      controlConversions: 150,
      variantVisitors: 5000,
      variantConversions: 215,
      srmDetected: false,
      guardrails: [
        {
          name: 'Bounce Rate (%)',
          direction: 'lower_is_better',
          controlValue: 42.0,
          variantValue: 41.2,
          maxDegradationPct: 5,
        },
        {
          name: 'LCP (ms)',
          direction: 'lower_is_better',
          controlValue: 1800,
          variantValue: 1830,
          maxDegradationPct: 10,
        },
      ],
    },
  });

  assert.equal(grRes.status, 200);
  assert.ok(
    new Set(['ship', 'iterate', 'rollback', 'wait']).has(grRes.json?.decision),
    `Decisão inválida recebida: ${grRes.json?.decision}`,
  );
});

test('12. Erros padronizados (400 INVALID_JSON, 404 NOT_FOUND) e rate limiter isolado (429 RATE_LIMIT_EXCEEDED)', async () => {
  const invalidJsonRes = await requestHttp(`${baseUrl}/api/audit-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{ "url": "https://tupinirocket.com", ',
  });

  assert.equal(invalidJsonRes.status, 400);
  assert.equal(invalidJsonRes.json?.code, 'INVALID_JSON');

  const notFoundRes = await requestHttp(`${baseUrl}/api/rota-que-nao-existe`);

  assert.equal(notFoundRes.status, 404);
  assert.equal(notFoundRes.json?.code, 'NOT_FOUND');

  // Teste isolado do middleware createRateLimiter com bypassable: false
  const rlApp = expressMod();
  rlApp.use(
    createRateLimiterFn({
      windowMs: 10_000,
      max: 2,
      routeGroup: 'test',
      bypassable: false,
    }),
  );
  rlApp.get('/ping', (_req, res) => {
    res.json({ ok: true });
  });

  const rlServer = await listenServer(rlApp);
  try {
    const { port } = rlServer.address();
    const rlUrl = `http://127.0.0.1:${port}/ping`;

    const r1 = await requestHttp(rlUrl);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers['x-ratelimit-limit'], '2');
    assert.equal(r1.headers['x-ratelimit-remaining'], '1');

    const r2 = await requestHttp(rlUrl);
    assert.equal(r2.status, 200);
    assert.equal(r2.headers['x-ratelimit-limit'], '2');
    assert.equal(r2.headers['x-ratelimit-remaining'], '0');

    const r3 = await requestHttp(rlUrl);
    assert.equal(r3.status, 429);
    assert.equal(r3.json?.code, 'RATE_LIMIT_EXCEEDED');
  } finally {
    await closeServer(rlServer);
  }
});

test('13. GET /api/health retorna Content-Security-Policy e Cross-Origin-Opener-Policy', async () => {
  const res = await requestHttp(`${baseUrl}/api/health`);

  assert.equal(res.status, 200);
  assert.ok(
    res.headers['content-security-policy'],
    'Header content-security-policy deve estar presente',
  );
  assert.match(String(res.headers['content-security-policy']), /default-src 'self'/);
  assert.equal(
    res.headers['cross-origin-opener-policy'],
    'same-origin-allow-popups',
  );
});

test('14. GET /api/openapi.json lista exatamente 18 operações REST incluindo experimentos GA4 e PageSpeed CWV', async () => {
  const res = await requestHttp(`${baseUrl}/api/openapi.json`);

  assert.equal(res.status, 200);
  assert.ok(res.json?.paths && typeof res.json.paths === 'object');

  const httpMethods = new Set(['get', 'post', 'put', 'patch', 'delete']);
  const operations = [];
  for (const [routePath, pathItem] of Object.entries(res.json.paths)) {
    for (const method of Object.keys(pathItem || {})) {
      if (httpMethods.has(method.toLowerCase())) {
        operations.push(`${method.toUpperCase()} ${routePath}`);
      }
    }
  }

  assert.equal(
    operations.length,
    18,
    `Esperado exatamente 18 operações REST no OpenAPI, recebido ${operations.length}: ${operations.join(', ')}`,
  );
  assert.ok(operations.includes('POST /api/ga4/experiments'));
  assert.ok(operations.includes('POST /api/pagespeed/cwv'));
  assert.ok(res.json?.components?.securitySchemes?.psiApiKey);
  assert.ok(
    res.json.paths['/api/compare-urls']?.post?.requestBody?.content?.['application/json']?.schema
      ?.properties?.includeLiveCwv,
  );
  assert.ok(
    res.json.paths['/api/ga4/report']?.post?.responses?.['200']?.content?.['application/json']
      ?.schema?.properties?.ecommerce,
  );
});

test('15. POST /api/ga4/experiments em modo sandbox retorna 200 com braços, control, variant e guardrails', async () => {
  const res = await requestHttp(`${baseUrl}/api/ga4/experiments`, {
    method: 'POST',
    body: {
      useSandbox: true,
      experimentKey: 'exp_hero_cta',
      conversionEvent: 'generate_lead',
      goal: 'leads',
      pagePath: '/',
    },
  });

  assert.equal(res.status, 200);
  assert.equal(res.json?.source, 'sandbox_demo');
  assert.ok(Array.isArray(res.json?.arms) && res.json.arms.length >= 2);
  assert.ok(res.json?.control && typeof res.json.control.visitors === 'number');
  assert.ok(res.json?.variant && typeof res.json.variant.visitors === 'number');
  assert.ok(Array.isArray(res.json?.guardrails) && res.json.guardrails.length === 3);
});

test('16. POST /api/pagespeed/cwv bloqueia http://169.254.169.254/ com HTTP 400 (anti-SSRF)', async () => {
  const res = await requestHttp(`${baseUrl}/api/pagespeed/cwv`, {
    method: 'POST',
    body: {
      url: 'http://169.254.169.254/',
      strategy: 'mobile',
    },
  });

  assert.equal(res.status, 400);
  assert.equal(res.json?.code, 'SSRF_BLOCKED');
  assert.ok(res.json?.error);
});

test('17. Serve /robots.txt, /sitemap.xml e /og-image.png com HTTP 200 quando dist/ existir', async (t) => {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(distDir)) {
    t.skip('dist/ ainda não foi compilado neste ambiente.');
    return;
  }

  for (const assetPath of ['/robots.txt', '/sitemap.xml', '/og-image.png']) {
    const res = await requestHttp(`${baseUrl}${assetPath}`);
    assert.equal(res.status, 200, `Esperado HTTP 200 para ${assetPath}`);
  }
});
