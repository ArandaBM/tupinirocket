import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPageSpeedCwv } from '../server/pagespeed.js';
import {
  buildSandboxExperimentResults,
  fetchGa4ExperimentResults,
} from '../server/ga4Experiments.js';
import { buildSandboxGa4Report, fetchGa4Report } from '../server/ga4.js';
import {
  CONTENT_SECURITY_POLICY,
  securityHeadersMiddleware,
} from '../server/middleware.js';

function createMockResponse({ ok = true, status = 200, body = {} } = {}) {
  return {
    ok,
    status,
    async json() {
      return body;
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

function createMockRes() {
  const headers = new Map();
  return {
    headers,
    setHeader(name, value) {
      headers.set(String(name).toLowerCase(), String(value));
    },
    getHeader(name) {
      return headers.get(String(name).toLowerCase());
    },
  };
}

async function withMockFetch(mockImpl, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockImpl;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// ============================================================================
// A. server/pagespeed.js — Anti-SSRF, CrUX, Lighthouse, Cache TTL e Fallback
// ============================================================================

test('pagespeed: bloqueia URLs internas/privadas (anti-SSRF) com HTTP 400 e zero chamadas fetch', async () => {
  const blockedUrls = [
    'http://localhost:8080',
    'http://127.0.0.1',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.1',
  ];

  let fetchCalls = 0;
  await withMockFetch(
    async () => {
      fetchCalls += 1;
      throw new Error('fetch não deve ser chamado para URL bloqueada');
    },
    async () => {
      for (const targetUrl of blockedUrls) {
        await assert.rejects(
          () => fetchPageSpeedCwv({ url: targetUrl, strategy: 'mobile' }),
          (err) => {
            assert.equal(err.status, 400, `Esperado status 400 para ${targetUrl}`);
            assert.equal(err.code, 'SSRF_BLOCKED', `Esperado SSRF_BLOCKED para ${targetUrl}`);
            return true;
          },
        );
      }
    },
  );

  assert.equal(fetchCalls, 0);
});

test('pagespeed: faz parsing de CrUX field (crux_field) e não vaza apiKey', async () => {
  const secretKey = 'psi-secret-key-crux-9988';
  let calledUrl = '';

  const result = await withMockFetch(
    async (reqUrl) => {
      calledUrl = String(reqUrl);
      return createMockResponse({
        ok: true,
        status: 200,
        body: {
          loadingExperience: {
            metrics: {
              LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2140 },
              INTERACTION_TO_NEXT_PAINT: { percentile: 145 },
              CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 4 },
              FIRST_CONTENTFUL_PAINT_MS: { percentile: 1180 },
              EXPERIMENTAL_TIME_TO_FIRST_BYTE: { percentile: 390 },
            },
          },
          lighthouseResult: {
            categories: { performance: { score: 0.92 } },
            audits: {
              'unused-javascript': {
                title: 'Reduzir JavaScript não utilizado',
                details: { type: 'opportunity', overallSavingsMs: 420 },
              },
              'render-blocking-resources': {
                title: 'Eliminar recursos que bloqueiam a renderização',
                details: { type: 'opportunity', overallSavingsMs: 260 },
              },
            },
          },
        },
      });
    },
    () =>
      fetchPageSpeedCwv({
        url: 'https://93.184.216.34/pack8-crux',
        strategy: 'mobile',
        apiKey: secretKey,
      }),
  );

  assert.match(calledUrl, /strategy=mobile/);
  assert.match(calledUrl, new RegExp(`key=${secretKey}`));
  assert.equal(result.source, 'crux_field');
  assert.equal(result.strategy, 'mobile');
  assert.equal(result.lcpMs, 2140);
  assert.equal(result.inpMs, 145);
  assert.equal(result.cls, 0.04);
  assert.equal(result.fcpMs, 1180);
  assert.equal(result.ttfbMs, 390);
  assert.equal(result.performanceScore, 92);
  assert.equal(result.grade, 'Bom');
  assert.equal(result.opportunities.length, 2);
  assert.equal(result.opportunities[0].id, 'unused-javascript');
  assert.equal(JSON.stringify(result).includes(secretKey), false);
});

test('pagespeed: faz parsing de Lighthouse lab (lighthouse_lab) quando CrUX está ausente', async () => {
  const result = await withMockFetch(
    async () =>
      createMockResponse({
        ok: true,
        status: 200,
        body: {
          loadingExperience: { metrics: {} },
          lighthouseResult: {
            categories: { performance: { score: 0.68 } },
            audits: {
              'largest-contentful-paint': { numericValue: 3120.4 },
              'interaction-to-next-paint': { numericValue: 260.2 },
              'cumulative-layout-shift': { numericValue: 0.14 },
              'first-contentful-paint': { numericValue: 1850.9 },
              'server-response-time': { numericValue: 540.1 },
              'uses-optimized-images': {
                title: 'Otimizar imagens',
                details: { type: 'opportunity', overallSavingsMs: 610 },
              },
            },
          },
        },
      }),
    () =>
      fetchPageSpeedCwv({
        url: 'https://93.184.216.34/pack8-lab',
        strategy: 'desktop',
      }),
  );

  assert.equal(result.source, 'lighthouse_lab');
  assert.equal(result.strategy, 'desktop');
  assert.equal(result.lcpMs, 3120);
  assert.equal(result.inpMs, 260);
  assert.equal(result.cls, 0.14);
  assert.equal(result.fcpMs, 1851);
  assert.equal(result.ttfbMs, 540);
  assert.equal(result.performanceScore, 68);
  assert.equal(result.grade, 'Precisa melhorar');
  assert.equal(result.opportunities.length, 1);
  assert.equal(result.opportunities[0].id, 'uses-optimized-images');
});

test('pagespeed: reutiliza cache TTL na segunda chamada sem executar novo fetch', async () => {
  let fetchCalls = 0;

  const targetUrl = 'https://93.184.216.34/pack8-cache-ttl';
  const [first, second] = await withMockFetch(
    async () => {
      fetchCalls += 1;
      return createMockResponse({
        ok: true,
        status: 200,
        body: {
          loadingExperience: {
            metrics: {
              LARGEST_CONTENTFUL_PAINT_MS: { percentile: 1950 },
              INTERACTION_TO_NEXT_PAINT: { percentile: 110 },
              CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 2 },
            },
          },
          lighthouseResult: {
            categories: { performance: { score: 0.95 } },
            audits: {},
          },
        },
      });
    },
    async () => {
      const r1 = await fetchPageSpeedCwv({ url: targetUrl, strategy: 'mobile' });
      const r2 = await fetchPageSpeedCwv({ url: targetUrl, strategy: 'mobile' });
      return [r1, r2];
    },
  );

  assert.equal(fetchCalls, 1);
  assert.equal(first.source, 'crux_field');
  assert.equal(second.source, 'crux_field');
  assert.equal(second.lcpMs, first.lcpMs);
  assert.equal(second.fetchedAt, first.fetchedAt);
});

test('pagespeed: aplica fallback heurístico gracioso em HTTP 429 sem vazar apiKey', async () => {
  const secretKey = 'psi-secret-key-429-leak-check';

  const result = await withMockFetch(
    async () =>
      createMockResponse({
        ok: false,
        status: 429,
        body: `Quota exceeded for key=${secretKey}`,
      }),
    () =>
      fetchPageSpeedCwv({
        url: 'https://93.184.216.34/pack8-429',
        strategy: 'mobile',
        apiKey: secretKey,
      }),
  );

  assert.equal(result.source, 'heuristic_fallback');
  assert.equal(result.strategy, 'mobile');
  assert.ok(Number.isFinite(result.lcpMs) && result.lcpMs > 0);
  assert.ok(Number.isFinite(result.performanceScore) && result.performanceScore > 0);
  assert.ok(Array.isArray(result.opportunities) && result.opportunities.length >= 1);
  assert.match(result.note, /429/);
  assert.equal(JSON.stringify(result).includes(secretKey), false);
});

// ============================================================================
// B. server/ga4Experiments.js — Sandbox, Live mockado e dimensões ausentes
// ============================================================================

test('ga4Experiments: sandbox é determinístico e inclui braços, control, variant e 3 guardrails', () => {
  const input = {
    experimentKey: 'exp_hero_multi_cta',
    conversionEvent: 'sign_up',
    goal: 'saas_trial',
    pagePath: '/planos',
  };

  const first = buildSandboxExperimentResults(input);
  const second = buildSandboxExperimentResults(input);

  assert.deepEqual(first, second);
  assert.equal(first.source, 'sandbox_demo');
  assert.equal(first.experimentKey, 'exp_hero_multi_cta');
  assert.equal(first.conversionEvent, 'sign_up');
  assert.ok(Array.isArray(first.arms) && first.arms.length === 3);
  assert.equal(first.arms[0].variantId, 'A');
  assert.equal(first.arms[1].variantId, 'B');
  assert.equal(first.arms[2].variantId, 'C');
  assert.equal(first.control.visitors, first.arms[0].visitors);
  assert.equal(first.control.conversions, first.arms[0].conversions);
  assert.equal(first.variant.visitors, first.arms[1].visitors);
  assert.equal(first.variant.conversions, first.arms[1].conversions);
  assert.equal(first.guardrails.length, 3);
  assert.deepEqual(
    first.guardrails.map((g) => g.id),
    ['bounce_rate', 'engagement_rate', 'avg_engagement_time'],
  );
});

test('ga4Experiments: consulta live mockada retorna braços ordenados e guardrails calculados', async () => {
  let callIndex = 0;

  const result = await withMockFetch(
    async (_url, init) => {
      const payload = JSON.parse(String(init?.body || '{}'));
      const dims = (payload.dimensions || []).map((d) => d.name);
      callIndex += 1;

      if (dims.includes('customEvent:experiment_id')) {
        return createMockResponse({
          ok: true,
          status: 200,
          body: {
            rows: [
              {
                dimensionValues: [
                  { value: 'exp_checkout_v2' },
                  { value: 'B' },
                  { value: 'experiment_impression' },
                ],
                metricValues: [{ value: '1200' }, { value: '1320' }],
              },
              {
                dimensionValues: [
                  { value: 'exp_checkout_v2' },
                  { value: 'B' },
                  { value: 'purchase' },
                ],
                metricValues: [{ value: '60' }, { value: '62' }],
              },
              {
                dimensionValues: [
                  { value: 'exp_checkout_v2' },
                  { value: 'A' },
                  { value: 'experiment_impression' },
                ],
                metricValues: [{ value: '1200' }, { value: '1300' }],
              },
              {
                dimensionValues: [
                  { value: 'exp_checkout_v2' },
                  { value: 'A' },
                  { value: 'purchase' },
                ],
                metricValues: [{ value: '36' }, { value: '36' }],
              },
            ],
          },
        });
      }

      // Guardrail report
      return createMockResponse({
        ok: true,
        status: 200,
        body: {
          rows: [
            {
              dimensionValues: [{ value: 'A' }],
              metricValues: [
                { value: '0.42' },
                { value: '0.58' },
                { value: '120000' },
                { value: '1200' },
              ],
            },
            {
              dimensionValues: [{ value: 'B' }],
              metricValues: [
                { value: '0.39' },
                { value: '0.61' },
                { value: '132000' },
                { value: '1200' },
              ],
            },
          ],
        },
      });
    },
    () =>
      fetchGa4ExperimentResults({
        propertyId: '123456789',
        accessToken: 'ya29.fake-test-token',
        experimentKey: 'exp_checkout_v2',
        conversionEvent: 'purchase',
        pagePath: '/checkout',
      }),
  );

  assert.ok(callIndex >= 2);
  assert.equal(result.source, 'ga4_live');
  assert.equal(result.propertyId, '123456789');
  assert.equal(result.experimentKey, 'exp_checkout_v2');
  assert.equal(result.arms.length, 2);
  assert.equal(result.arms[0].variantId, 'A');
  assert.equal(result.arms[0].conversionRatePct, 3);
  assert.equal(result.arms[1].variantId, 'B');
  assert.equal(result.arms[1].conversionRatePct, 5);
  assert.deepEqual(result.control, { visitors: 1200, conversions: 36 });
  assert.deepEqual(result.variant, { visitors: 1200, conversions: 60 });
  assert.equal(result.guardrails.length, 3);
  assert.equal(result.guardrails[0].controlValue, 42);
  assert.equal(result.guardrails[0].variantValue, 39);
});

test('ga4Experiments: dimensões ausentes degradam sem lançar erro para ga4_dimensions_missing', async () => {
  const result = await withMockFetch(
    async () =>
      createMockResponse({
        ok: false,
        status: 400,
        body: {
          error: {
            message: 'Field customEvent:experiment_id is not a valid dimension.',
          },
        },
      }),
    () =>
      fetchGa4ExperimentResults({
        propertyId: '123456789',
        accessToken: 'ya29.fake-test-token',
        experimentKey: 'exp_sem_dimensao',
        conversionEvent: 'generate_lead',
      }),
  );

  assert.equal(result.source, 'ga4_dimensions_missing');
  assert.equal(result.propertyId, '123456789');
  assert.deepEqual(result.arms, []);
  assert.deepEqual(result.guardrails, []);
  assert.ok(Array.isArray(result.setupInstructions) && result.setupInstructions.length >= 4);
  assert.match(result.note, /experiment_id/);
});

// ============================================================================
// C. server/ga4.js — ecommerce em sandbox e live (com e sem compras)
// ============================================================================

test('ga4: buildSandboxGa4Report retorna ecommerce coerente em BRL', () => {
  const report = buildSandboxGa4Report({
    goal: 'checkout',
    pagePath: '/checkout',
    propertyId: 'sandbox-demo',
  });

  assert.equal(report.source, 'sandbox_demo');
  assert.ok(report.ecommerce && typeof report.ecommerce === 'object');
  assert.equal(report.ecommerce.currency, 'BRL');
  assert.ok(report.ecommerce.transactions > 0);
  assert.ok(report.ecommerce.purchaseRevenue > 0);
  assert.ok(report.ecommerce.avgOrderValue > 0);

  const expectedAov =
    Math.round((report.ecommerce.purchaseRevenue / report.ecommerce.transactions + Number.EPSILON) * 100) /
    100;
  assert.equal(report.ecommerce.avgOrderValue, expectedAov);
});

test('ga4: fetchGa4Report mockado popula ecommerce e retorna zeros quando propriedade não tem e-commerce', async () => {
  const buildMockGa4Handler = (ecommerceResp) => async (_url, init) => {
    const payload = JSON.parse(String(init?.body || '{}'));
    const metricNames = (payload.metrics || []).map((m) => m.name);
    const dimNames = (payload.dimensions || []).map((d) => d.name);

    if (metricNames.includes('purchaseRevenue')) {
      return ecommerceResp;
    }

    if (dimNames.includes('date')) {
      return createMockResponse({
        ok: true,
        status: 200,
        body: {
          rows: [
            {
              dimensionValues: [{ value: '20261220' }],
              metricValues: [{ value: '500' }, { value: '15' }, { value: '0.62' }],
            },
          ],
        },
      });
    }

    if (dimNames.includes('eventName')) {
      return createMockResponse({
        ok: true,
        status: 200,
        body: {
          rows: [
            {
              dimensionValues: [{ value: 'page_view' }],
              metricValues: [{ value: '1800' }, { value: '900' }, { value: '0' }],
            },
            {
              dimensionValues: [{ value: 'purchase' }],
              metricValues: [{ value: '30' }, { value: '28' }, { value: '30' }],
            },
          ],
        },
      });
    }

    return createMockResponse({
      ok: true,
      status: 200,
      body: {
        rows: [
          {
            metricValues: [
              { value: '1200' },
              { value: '900' },
              { value: '30' },
              { value: '0.64' },
              { value: '90000' },
              { value: '0.36' },
            ],
          },
        ],
      },
    });
  };

  const withEcommerce = await withMockFetch(
    buildMockGa4Handler(
      createMockResponse({
        ok: true,
        status: 200,
        body: {
          metadata: { currencyCode: 'USD' },
          rows: [
            {
              metricValues: [
                { value: '15000.50' },
                { value: '30' },
                { value: '500.02' },
              ],
            },
          ],
        },
      }),
    ),
    () =>
      fetchGa4Report({
        propertyId: '987654321',
        accessToken: 'ya29.fake-ga4-token',
        goal: 'checkout',
      }),
  );

  assert.equal(withEcommerce.source, 'ga4_live');
  assert.deepEqual(withEcommerce.ecommerce, {
    currency: 'USD',
    purchaseRevenue: 15000.5,
    transactions: 30,
    avgOrderValue: 500.02,
  });

  const withoutEcommerce = await withMockFetch(
    buildMockGa4Handler(
      createMockResponse({
        ok: false,
        status: 400,
        body: { error: { message: 'purchaseRevenue unavailable' } },
      }),
    ),
    () =>
      fetchGa4Report({
        propertyId: '987654321',
        accessToken: 'ya29.fake-ga4-token',
        goal: 'leads',
      }),
  );

  assert.equal(withoutEcommerce.source, 'ga4_live');
  assert.deepEqual(withoutEcommerce.ecommerce, {
    currency: 'BRL',
    purchaseRevenue: 0,
    transactions: 0,
    avgOrderValue: 0,
  });
});

// ============================================================================
// D. server/middleware.js — securityHeadersMiddleware e HSTS condicional
// ============================================================================

test('middleware: securityHeadersMiddleware envia CSP, COOP, nosniff, X-Frame-Options e HSTS condicional', () => {
  const prevKService = process.env.K_SERVICE;
  delete process.env.K_SERVICE;

  try {
    // 1. HTTP puro local: sem HSTS
    const resHttp = createMockRes();
    let nextCalled = false;
    securityHeadersMiddleware({ secure: false, headers: {} }, resHttp, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(resHttp.getHeader('content-security-policy'), CONTENT_SECURITY_POLICY);
    assert.equal(resHttp.getHeader('cross-origin-opener-policy'), 'same-origin-allow-popups');
    assert.equal(resHttp.getHeader('x-content-type-options'), 'nosniff');
    assert.equal(resHttp.getHeader('x-frame-options'), 'SAMEORIGIN');
    assert.equal(resHttp.getHeader('strict-transport-security'), undefined);

    // 2. req.secure === true: com HSTS
    const resSecure = createMockRes();
    securityHeadersMiddleware({ secure: true, headers: {} }, resSecure, () => {});
    assert.equal(
      resSecure.getHeader('strict-transport-security'),
      'max-age=31536000; includeSubDomains',
    );

    // 3. x-forwarded-proto: https: com HSTS
    const resProxy = createMockRes();
    securityHeadersMiddleware(
      { secure: false, headers: { 'x-forwarded-proto': 'https, http' } },
      resProxy,
      () => {},
    );
    assert.equal(
      resProxy.getHeader('strict-transport-security'),
      'max-age=31536000; includeSubDomains',
    );

    // 4. Cloud Run (K_SERVICE definido): com HSTS mesmo sem req.secure
    process.env.K_SERVICE = 'tupinirocket';
    const resCloudRun = createMockRes();
    securityHeadersMiddleware({ secure: false, headers: {} }, resCloudRun, () => {});
    assert.equal(
      resCloudRun.getHeader('strict-transport-security'),
      'max-age=31536000; includeSubDomains',
    );
  } finally {
    if (prevKService === undefined) {
      delete process.env.K_SERVICE;
    } else {
      process.env.K_SERVICE = prevKService;
    }
  }
});
