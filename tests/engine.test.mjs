import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateSampleSize,
  evaluateAbResults,
  normInv,
  erfc,
  computeSrmCheck,
  computePosteriorCurve,
} from '../server/stats.js';

import {
  auditPage,
  isBlockedIp,
  validatePublicUrl,
} from '../server/crawler.js';

import {
  buildSandboxGa4Report,
} from '../server/ga4.js';

import {
  generateGrowthRecommendations,
} from '../server/ai.js';

import { buildGtmContainer } from '../server/gtm.js';
import { auditGa4Taxonomy } from '../server/taxonomy.js';
import {
  buildBigQuerySqlPack,
  sanitizeBigQueryIdent,
  escapeSqlString,
} from '../server/bigquery.js';
import {
  buildExperimentKey,
  inferCssSelector,
  buildSplitTestSnippet,
} from '../server/splittest.js';

test('stats.js: normInv & erfc robustness', () => {
  assert.equal(Math.round(normInv(0.5) * 1000) / 1000, 0);
  assert.equal(Math.round(normInv(0.84134474) * 100) / 100, 1.0);
  assert.throws(() => normInv(0), /Probabilidade/);
  assert.throws(() => normInv(1), /Probabilidade/);
  assert.throws(() => normInv(-0.5), /Probabilidade/);

  assert.equal(erfc(0), 1);
  assert.equal(Math.round(erfc(100) * 1000), 0);
  assert.equal(Math.round(erfc(-100) * 1000) / 1000, 2);
});

test('stats.js: calculateSampleSize values & MDE levels', () => {
  const result = calculateSampleSize({ baselineRatePct: 5.0, mdeRelativePct: 20 });
  assert.ok(result);
  assert.equal(typeof result.samplePerVariant, 'number');
  assert.ok(Array.isArray(result.sensitivity));
  assert.equal(result.sensitivity.length, 5);

  for (const item of result.sensitivity) {
    assert.ok(typeof item.mdeRelativePct === 'number');
    assert.ok(typeof item.samplePerVariant === 'number');
  }

  assert.throws(() => calculateSampleSize({ baselineRatePct: 0, mdeRelativePct: 20 }), /conversão/i);
});

test('stats.js: evaluateAbResults variants, p-value and Bayesian probability', () => {
  const zeroData = evaluateAbResults({ controlVisitors: 0, controlConversions: 0, variantVisitors: 0, variantConversions: 0 });
  assert.equal(zeroData.verdict, 'needs_data');

  const winnerRes = evaluateAbResults({ controlVisitors: 5000, controlConversions: 100, variantVisitors: 5000, variantConversions: 200 });
  assert.ok(winnerRes.bayesianProbBBeatsA > 95);
  assert.equal(winnerRes.verdict, 'winner_variant');

  const controlRes = evaluateAbResults({ controlVisitors: 5000, controlConversions: 300, variantVisitors: 5000, variantConversions: 150 });
  assert.equal(controlRes.verdict, 'winner_control');

  const res1 = evaluateAbResults({ controlVisitors: 1000, controlConversions: 50, variantVisitors: 1000, variantConversions: 52 });
  const res2 = evaluateAbResults({ controlVisitors: 1000, controlConversions: 50, variantVisitors: 1000, variantConversions: 52 });
  assert.equal(res1.bayesianProbBBeatsA, res2.bayesianProbBBeatsA);
});

test('crawler.js: SSRF strict blocking for local and private IPs', () => {
  assert.equal(isBlockedIp('127.0.0.1'), true);
  assert.equal(isBlockedIp('::1'), true);
  assert.equal(isBlockedIp('169.254.169.254'), true);
  assert.equal(isBlockedIp('10.0.0.1'), true);
  assert.equal(isBlockedIp('192.168.1.1'), true);
  assert.equal(isBlockedIp('172.16.0.5'), true);
  assert.equal(isBlockedIp('0.0.0.0'), true);
  assert.equal(isBlockedIp('[::1]'), true);
  assert.equal(isBlockedIp('::ffff:127.0.0.1'), true);

  assert.equal(isBlockedIp('93.184.216.34'), false);

  assert.rejects(async () => validatePublicUrl('file:///etc/passwd'), /protocolo|bloqueado/i);
  assert.rejects(async () => validatePublicUrl('http://localhost:3000'), /bloqueado|privado/i);
  assert.rejects(async () => validatePublicUrl('http://169.254.169.254/latest/meta-data/'), /bloqueado|privado/i);
});

test('crawler.js: rawHtml parsing (title, h1s, ctas, forms, trackers, auditScore)', async () => {
  const htmlContent = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>TupiniRocket Growth Platform</title>
        <script src="https://www.googletagmanager.com/gtag/js?id=G-TRK12345"></script>
        <script src="https://connect.facebook.net/en_US/fbevents.js"></script>
      </head>
      <body>
        <h1>Acelere seu crescimento com dados e IA</h1>
        <a href="/pricing" class="btn cta-main">Começar Grátis</a>
        <form action="/signup" method="POST">
          <input type="email" name="email" required />
          <button type="submit">Enviar</button>
        </form>
        <div class="social-proof">Avaliado por mais de 500 empresas líderes</div>
      </body>
    </html>
  `;

  const audit = await auditPage({ url: 'https://example.com', rawHtml: htmlContent, goal: 'leads' });
  assert.equal(audit.url, 'https://example.com');
  assert.equal(audit.title, 'TupiniRocket Growth Platform');
  assert.ok(audit.h1s.includes('Acelere seu crescimento com dados e IA'));
  assert.ok(audit.ctas.length >= 1);
  assert.ok(audit.forms.length >= 1);
  assert.ok(audit.detectedTrackers.length > 0);
  assert.equal(audit.socialProofSignals.length > 0, true);
  assert.ok(typeof audit.auditScore === 'number');
  assert.ok(audit.auditScore >= 0 && audit.auditScore <= 100);
});

test('ga4.js: buildSandboxGa4Report covers all 5 goals consistently', () => {
  const goals = ['saas_trial', 'checkout', 'leads', 'demo_booking', 'engagement'];

  for (const goal of goals) {
    const report = buildSandboxGa4Report({ goal, pagePath: '/' });
    assert.equal(typeof report.conversionRate, 'number');
    assert.ok(Array.isArray(report.dailySeries));
    assert.equal(report.dailySeries.length, 14);
    assert.ok(report.sessions > 0);
    assert.ok(report.engagementRate >= 0);
    assert.ok(Array.isArray(report.missingKeyGaps));
  }
});

test('ai.js: generateGrowthRecommendations heuristic_local output validity', async () => {
  const mockAudit = {
    url: 'https://app.tupinirocket.com',
    title: 'TupiniRocket App',
    h1s: ['Crescimento previsível'],
    ctas: [{ text: 'Cadastre-se' }],
    forms: [{ fields: 3 }],
    detectedTrackers: ['Google Analytics 4'],
    socialProofSignals: true,
    auditScore: 78,
  };

  const recommendations = await generateGrowthRecommendations({
    audit: mockAudit,
    goal: 'saas_trial',
    apiKey: '', // Força o fallback heurístico local
  });

  assert.ok(recommendations);
  assert.equal(recommendations.source, 'heuristic_local');
  assert.ok(Array.isArray(recommendations.events));
  assert.ok(Array.isArray(recommendations.experiments));

  const eventNameRegex = /^[a-z][a-z0-9_]{1,39}$/;

  for (const ev of recommendations.events) {
    assert.ok(eventNameRegex.test(ev.eventName), `Invalid eventName: ${ev.eventName}`);
  }

  for (const exp of recommendations.experiments) {
    assert.equal(exp.iceScore, exp.impact * exp.confidence * exp.ease);
    assert.ok(exp.title);
    assert.ok(exp.hypothesis);
  }
});

// --- NOVOS TESTES DO PACOTE 2 ---

test('gtm.js: gera container GTM v2 válido, tags, triggers e deduplicação de dlv', () => {
  const events = [
    {
      eventName: 'sign_up',
      parameters: [
        { name: 'method', value: 'google' },
        { name: 'plan', value: 'pro' },
      ],
    },
    {
      eventName: 'purchase',
      parameters: [
        { name: 'method', value: 'google' },
        { name: 'currency', value: 'BRL' },
      ],
    },
  ];

  const container = buildGtmContainer({
    projectName: 'TupiniRocket App',
    measurementId: 'G-TRKTEST123',
    containerPublicId: 'GTM-TEST1234',
    events,
  });

  assert.equal(container.containerJson.exportFormatVersion, 2);
  assert.equal(container.containerJson.containerVersion.container.name, 'TupiniRocket App');
  assert.equal(container.containerJson.containerVersion.container.publicId, 'GTM-TEST1234');

  const cVer = container.containerJson.containerVersion;

  // Verifica tag constante do Measurement ID
  const measurementVar = cVer.variable.find(
    (v) => v.name === 'GA4 - Measurement ID' && v.type === 'c',
  );
  assert.ok(measurementVar);
  const tagIdParam = measurementVar.parameter.find((p) => p.key === 'value');
  assert.equal(tagIdParam.value, 'G-TRKTEST123');

  // Verifica tags GA4 (gaawe)
  const ga4Tags = cVer.tag.filter((t) => t.type === 'gaawe');
  assert.equal(ga4Tags.length, 2); // sign_up e purchase

  // Verifica triggers CUSTOM_EVENT
  const triggers = cVer.trigger.filter((tr) => tr.type === 'CUSTOM_EVENT');
  assert.ok(triggers.some((tr) => tr.name.includes('sign_up')));

  // Verifica deduplicação de Data Layer Variables (dlv - method, dlv - plan, dlv - currency)
  const dlvVariables = cVer.variable.filter((v) => v.type === 'v');
  assert.ok(dlvVariables.length >= 3);

  // Verifica eventSettingsTable na tag GA4
  const tagConfig = ga4Tags[0].parameter.find((p) => p.key === 'eventSettingsTable');
  assert.ok(tagConfig);
});

test('gtm.js: lança erro em falta de eventos e emite aviso em measurementId incomum', () => {
  assert.throws(
    () => buildGtmContainer({ projectName: 'Vazio', events: [] }),
    (err) => err.code === 'EMPTY_GTM_EVENTS' && err.status === 400,
  );

  const containerWithWarning = buildGtmContainer({
    projectName: 'Aviso ID',
    measurementId: 'INVALID-ID',
    events: [{ eventName: 'click_cta' }],
  });

  assert.ok(containerWithWarning.summary.warnings.length > 0);
  assert.ok(
    containerWithWarning.summary.warnings.some((w) =>
      w.toLowerCase().includes('formato padrão'),
    ),
  );
});

test('stats.js (SRM): detecta SRM crítico, split saudável e split customizado 70/30', () => {
  // 1. SRM crítico: 5500 vs 4500 em split 50/50
  const crit = computeSrmCheck(5500, 4500, 50);
  assert.equal(crit.detected, true);
  assert.equal(crit.severity, 'critical');
  assert.ok(crit.pValue < 0.001);

  // 2. Split saudável: 5020 vs 4980 em 50/50
  const healthy = computeSrmCheck(5020, 4980, 50);
  assert.equal(healthy.detected, false);

  // 3. Split customizado 70/30: 7000 vs 3000 em 70/30
  const customSplit = computeSrmCheck(7000, 3000, 70);
  assert.equal(customSplit.detected, false);
});

test('stats.js (Expected Loss & Posterior Curve): variante B vencedora e robustez para n = 1000000', () => {
  const result = evaluateAbResults({
    controlVisitors: 50000,
    controlConversions: 2500,
    variantVisitors: 50000,
    variantConversions: 3000,
  });

  assert.ok(result.expectedLossVariantPct < result.expectedLossControlPct);
  assert.equal(result.posteriorCurve.points.length, 48);

  for (const pt of result.posteriorCurve.points) {
    assert.ok(Number.isFinite(pt.ratePct));
    assert.ok(Number.isFinite(pt.controlDensity));
    assert.ok(Number.isFinite(pt.variantDensity));
    assert.ok(pt.ratePct >= 0 && pt.ratePct <= 100);
  }

  // Teste com n = 1,000,000 para garantir ausência de NaN / Infinity
  const largeScaleCurve = computePosteriorCurve(100000, 1000000, 120000, 1000000);
  assert.equal(largeScaleCurve.points.length, 48);
  for (const pt of largeScaleCurve.points) {
    assert.notEqual(pt.controlDensity, NaN);
    assert.notEqual(pt.variantDensity, Infinity);
  }
});

test('taxonomy.js: classifica matched, missing_in_ga4, untracked_in_plan, standard_ga4 e pontuação de maturidade', () => {
  const audit = auditGa4Taxonomy({
    existingEvents: [
      { eventName: 'page_view', count: 12000, users: 4000 },
      { eventName: 'first_visit', count: 3500, users: 3500 },
      { eventName: 'sign_up', count: 500, users: 480 },
    ],
    plannedEvents: [
      { eventName: 'sign_up', funnelStage: 'conversion', isKeyEvent: true },
      { eventName: 'checkout_start', funnelStage: 'conversion', isKeyEvent: false },
    ],
    goal: 'saas_trial',
  });

  assert.equal(typeof audit.maturityScore, 'number');
  assert.ok(audit.maturityScore >= 0 && audit.maturityScore <= 100);
  assert.ok(audit.stageBreakdown);
  assert.ok(Array.isArray(audit.stageBreakdown));
  assert.equal(audit.stageBreakdown.length, 4);

  const allNames = audit.items.map((e) => e.eventName);
  assert.ok(allNames.includes('sign_up'));
  assert.ok(allNames.includes('checkout_start'));
  assert.ok(allNames.includes('page_view'));
});

test('taxonomy.js: detecta eventos fora do padrão snake_case, reduz namingHygienePct e registra namingIssues', () => {
  const audit = auditGa4Taxonomy({
    existingEvents: [
      { eventName: 'CheckoutClick', count: 100, users: 90 },
      { eventName: 'click-cta', count: 200, users: 180 },
      { eventName: 'valid_event', count: 300, users: 250 },
    ],
    plannedEvents: [
      { eventName: 'CheckoutClick', funnelStage: 'conversion' },
    ],
    goal: 'leads',
  });

  assert.ok(audit.namingHygienePct < 100);
  assert.ok(Array.isArray(audit.namingIssues));
  assert.ok(audit.namingIssues.length >= 2);

  const issuesText = JSON.stringify(audit.namingIssues);
  assert.ok(issuesText.includes('CheckoutClick') || issuesText.includes('click-cta'));
});

// --- NOVOS TESTES: BIGQUERY.JS & SPLITTEST.JS ---

test('bigquery.js: gera pacote completo com 4 queries Standard SQL, _TABLE_SUFFIX, combinedSql e contagens', () => {
  const pack = buildBigQuerySqlPack({
    projectName: 'TupiniRocket SaaS',
    gcpProjectId: 'tupini-prod-01',
    propertyId: '987654321',
    pagePath: '/planos',
    lookbackDays: 14,
    events: [
      {
        eventName: 'page_view',
        funnelStage: 'awareness',
        parameters: [{ name: 'page_category', type: 'string' }],
      },
      {
        eventName: 'pricing_scroll',
        funnelStage: 'consideration',
        parameters: [{ name: 'scroll_depth', type: 'number' }],
      },
      {
        eventName: 'trial_signup',
        funnelStage: 'conversion',
        parameters: [{ name: 'is_annual', type: 'boolean' }],
      },
    ],
    experiment: { id: 'exp_hero_1', title: 'Teste Headline Planos' },
  });

  assert.equal(pack.bundleFilename, 'bigquery-ga4-tupinirocket-saas.sql');
  assert.equal(pack.tableRef, 'tupini-prod-01.analytics_987654321.events_*');
  assert.equal(pack.lookbackDays, 14);
  assert.equal(pack.eventCount, 3);
  assert.equal(pack.parameterCount, 3);
  assert.equal(pack.conversionEventName, 'trial_signup');
  assert.equal(pack.queries.length, 4);

  const queryIds = pack.queries.map((q) => q.id);
  assert.deepEqual(queryIds, [
    'funnel_sessions',
    'events_flat_unnest',
    'ab_experiment_results',
    'telemetry_qa_health',
  ]);

  for (const q of pack.queries) {
    assert.ok(q.sql.includes(`\`${pack.tableRef}\``), `Falta tableRef em ${q.id}`);
    assert.ok(q.sql.includes('_TABLE_SUFFIX BETWEEN FORMAT_DATE'), `Falta _TABLE_SUFFIX em ${q.id}`);
    assert.ok(q.sql.includes('INTERVAL 14 DAY'), `Falta lookbackDays=14 em ${q.id}`);
    assert.ok(pack.combinedSql.includes(q.filename), `Falta ${q.filename} no combinedSql`);
    assert.ok(pack.combinedSql.includes(q.sql), `Falta SQL de ${q.id} no combinedSql`);
  }
});

test('bigquery.js: sanitização estrita anti-SQL injection, descarte de eventos inválidos e clamp de lookbackDays', () => {
  assert.equal(sanitizeBigQueryIdent("proj'; DROP TABLE x; --", 'fallback-proj', 'project'), 'fallback-proj');
  assert.equal(sanitizeBigQueryIdent("ds'; DROP TABLE x; --", 'fallback_ds', 'dataset'), 'fallback_ds');
  assert.equal(escapeSqlString("a'b\\c\n"), "a\\'b\\\\c\\n");

  const maxClampPack = buildBigQuerySqlPack({
    projectName: 'Evil */ DROP TABLE x;',
    gcpProjectId: "proj'; DROP TABLE x; --",
    datasetId: "analytics_1'; DROP TABLE y; --",
    pagePath: "/checkout'; DROP TABLE users; --",
    lookbackDays: 9999,
    events: [
      { eventName: "bad'; DROP TABLE z;--", funnelStage: 'conversion' },
      { eventName: 'Invalid-Event-Name', funnelStage: 'awareness' },
      {
        eventName: 'valid_lead',
        funnelStage: 'conversion',
        parameters: [
          { name: "evil';--", type: 'string' },
          { name: 'lead_source', type: 'string' },
        ],
      },
    ],
  });

  assert.equal(maxClampPack.tableRef, 'meu-projeto-gcp.analytics_123456789.events_*');
  assert.equal(maxClampPack.lookbackDays, 365);
  assert.equal(maxClampPack.eventCount, 1);
  assert.equal(maxClampPack.parameterCount, 1);
  assert.ok(!maxClampPack.combinedSql.includes("proj'; DROP TABLE"));
  assert.ok(!maxClampPack.combinedSql.includes("analytics_1'; DROP TABLE"));
  assert.ok(!maxClampPack.combinedSql.includes("bad'; DROP TABLE"));
  assert.ok(!maxClampPack.combinedSql.includes('Invalid-Event-Name'));
  assert.ok(!maxClampPack.combinedSql.includes('Evil */'));
  assert.ok(maxClampPack.combinedSql.includes('Evil * /'));
  assert.ok(maxClampPack.combinedSql.includes("\\'; DROP TABLE users; --"));
  assert.ok(!maxClampPack.combinedSql.includes("'/checkout'; DROP TABLE users; --'"));
  assert.ok(maxClampPack.warnings.length >= 4);

  const minClampPack = buildBigQuerySqlPack({
    gcpProjectId: 'valid-gcp-123',
    datasetId: 'analytics_777888',
    lookbackDays: 0,
    events: [{ eventName: 'page_view', funnelStage: 'awareness' }],
  });
  assert.equal(minClampPack.lookbackDays, 1);
  assert.ok(minClampPack.queries[0].sql.includes('INTERVAL 1 DAY'));
});

test('bigquery.js: extração tipada de UNNEST(event_params), deduplicação e prefixo param_', () => {
  const pack = buildBigQuerySqlPack({
    gcpProjectId: 'tupini-analytics',
    datasetId: 'analytics_555666',
    events: [
      {
        eventName: 'view_item',
        funnelStage: 'consideration',
        parameters: [
          { name: 'plan_name', type: 'string' },
          { name: 'plan_price', type: 'number' },
          { name: 'has_coupon', type: 'boolean' },
        ],
      },
      {
        eventName: 'begin_checkout',
        funnelStage: 'conversion',
        parametersJson: JSON.stringify([
          { name: 'plan_name', type: 'string' },
          { name: 'plan_price', type: 'number' },
          { name: 'checkout_step', type: 'number' },
        ]),
      },
    ],
  });

  assert.equal(pack.parameterCount, 4);
  const flatQuery = pack.queries.find((q) => q.id === 'events_flat_unnest');
  assert.ok(flatQuery);

  assert.ok(
    flatQuery.sql.includes(
      "(SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'plan_name') AS param_plan_name",
    ),
  );
  assert.ok(
    flatQuery.sql.includes(
      "(SELECT COALESCE(CAST(value.int_value AS FLOAT64), value.float_value, value.double_value) FROM UNNEST(event_params) WHERE key = 'plan_price') AS param_plan_price",
    ),
  );
  assert.ok(
    flatQuery.sql.includes(
      "(SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING)) FROM UNNEST(event_params) WHERE key = 'has_coupon') AS param_has_coupon",
    ),
  );
  assert.ok(flatQuery.sql.includes('AS param_checkout_step'));

  // Garante que parâmetros duplicados entre eventos não gerem colunas repetidas
  const planNameMatches = flatQuery.sql.match(/AS param_plan_name\b/g) || [];
  const planPriceMatches = flatQuery.sql.match(/AS param_plan_price\b/g) || [];
  assert.equal(planNameMatches.length, 1);
  assert.equal(planPriceMatches.length, 1);
});

test('bigquery.js: alinhamento de experimentId com buildExperimentKey, join pós-exposição e srm_chi_square', () => {
  const experiment = {
    id: 'exp_fallback',
    title: 'Teste Hero Conversão Imediata',
  };
  const expectedKey = buildExperimentKey(experiment);
  const splitSnippet = buildSplitTestSnippet({ experiment });
  const pack = buildBigQuerySqlPack({
    gcpProjectId: 'tupini-ab-prod',
    datasetId: 'analytics_112233',
    events: [{ eventName: 'trial_started', funnelStage: 'conversion' }],
    experiment,
  });

  assert.equal(pack.experimentId, expectedKey);
  assert.equal(splitSnippet.experimentKey, pack.experimentId);

  const abQuery = pack.queries.find((q) => q.id === 'ab_experiment_results');
  assert.ok(abQuery);
  assert.ok(abQuery.sql.includes(`key = 'experiment_id') = '${expectedKey}'`));
  assert.ok(abQuery.sql.includes("event_name = 'experiment_impression'"));
  assert.ok(abQuery.sql.includes("event_name = 'trial_started'"));
  assert.ok(abQuery.sql.includes('c.conversion_ts >= e.exposure_ts'));
  assert.ok(abQuery.sql.includes('srm_chi_square'));
  assert.ok(abQuery.sql.includes('srm_status'));
});

test('splittest.js: buildExperimentKey determinístico e inferCssSelector sem falsos positivos', () => {
  const title = 'Ação de Conversão: Headline Principal com Título Muito Longo Para Testar Limite';
  const key1 = buildExperimentKey({ title });
  const key2 = buildExperimentKey({ title });

  assert.equal(key1, key2);
  assert.ok(key1.startsWith('exp_'));
  assert.ok(key1.length <= 40);
  assert.match(key1, /^[a-z][a-z0-9_]{2,39}$/);
  assert.ok(!/[áàãâéêíóôõúç]/i.test(key1));

  // Evita prefixo duplicado exp_exp_
  assert.equal(buildExperimentKey('exp_teste_cta_hero'), 'exp_teste_cta_hero');
  assert.ok(!buildExperimentKey('exp_teste_cta_hero').startsWith('exp_exp_'));
  assert.equal(buildExperimentKey({}), 'exp_tupinirocket_ab');

  // Inferência esperada de seletores
  assert.equal(inferCssSelector('Headline principal da dobra'), 'h1, [data-tr-target="headline"]');
  assert.equal(inferCssSelector('Botão CTA primário'), 'a.cta, button.cta, [data-tr-target="primary-cta"]');
  assert.equal(inferCssSelector('Formulário de cadastro'), 'form button[type="submit"], [data-tr-target="form-submit"]');
  assert.equal(inferCssSelector('Tabela de preços e planos'), '.pricing-cta, [data-tr-target="pricing"]');

  // Evita falso positivo em palavras que contêm "form" ou "cta" como substring
  const defaultSel = '[data-tr-target="experiment-target"], h1';
  assert.equal(inferCssSelector('Bloco de informação institucional'), defaultSel);
  assert.equal(inferCssSelector('Texto para impactar visitantes'), defaultSel);
});

test('splittest.js: standaloneScript seguro contra XSS, previewUrls preservam query params, clamps e anti-flicker', () => {
  const result = buildSplitTestSnippet({
    projectName: 'TupiniRocket Store',
    pageUrl: 'https://loja.tupinirocket.com.br/oferta?utm_source=meta&camp=2026',
    experiment: {
      title: 'Teste </script><script>alert(1)</script>',
      controlCopy: 'Comece agora',
      variantCopy: 'Teste grátis </script><img src=x onerror=alert(2)><!--',
    },
    cssSelector: 'h1.hero; } </style><script>alert(3)</script>',
    trafficSplitVariantPct: 99,
    cookieDays: 0,
    includeAntiFlicker: true,
  });

  // Proteção XSS: somente a tag </script> de fechamento real deve existir sem escape
  const rawClosingScriptTags = result.standaloneScript.match(/<\/script>/gi) || [];
  assert.equal(rawClosingScriptTags.length, 1);
  assert.ok(result.standaloneScript.includes('<\\/script'));
  assert.ok(result.standaloneScript.includes('textContent'));
  assert.ok(!result.standaloneScript.includes('innerHTML'));
  assert.ok(!result.standaloneScript.includes('outerHTML'));
  assert.ok(!result.cssSelector.includes(';') && !result.cssSelector.includes('}'));

  // Preview URLs preservam query params existentes
  const controlUrl = new URL(result.previewUrls.control);
  const variantUrl = new URL(result.previewUrls.variant);
  const resetUrl = new URL(result.previewUrls.reset);
  const previewParam = `tr_preview_${result.experimentKey}`;

  assert.equal(controlUrl.searchParams.get('utm_source'), 'meta');
  assert.equal(controlUrl.searchParams.get('camp'), '2026');
  assert.equal(controlUrl.searchParams.get(previewParam), 'A');
  assert.equal(variantUrl.searchParams.get('utm_source'), 'meta');
  assert.equal(variantUrl.searchParams.get(previewParam), 'B');
  assert.equal(resetUrl.searchParams.get('utm_source'), 'meta');
  assert.equal(resetUrl.searchParams.get(previewParam), 'reset');

  // Clamp de split (10..90) e cookieDays (1..90)
  assert.equal(result.trafficSplitVariantPct, 90);
  assert.equal(result.trafficSplitControlPct, 10);
  assert.equal(result.cookieDays, 1);

  const minSplit = buildSplitTestSnippet({
    pageUrl: 'https://loja.tupinirocket.com.br/',
    experiment: { title: 'Min Split', variantCopy: 'Nova copy' },
    trafficSplitVariantPct: 2,
    cookieDays: 365,
    includeAntiFlicker: false,
  });

  assert.equal(minSplit.trafficSplitVariantPct, 10);
  assert.equal(minSplit.trafficSplitControlPct, 90);
  assert.equal(minSplit.cookieDays, 90);
  assert.ok(result.standaloneScript.includes(`<style id="tr-ab-style-${result.experimentKey}">`));
  assert.ok(!minSplit.standaloneScript.includes('<style id="tr-ab-style-'));
});

test('splittest.js: gtmCustomHtml estritamente compatível com ES5 e compilável via new Function', () => {
  const result = buildSplitTestSnippet({
    projectName: 'TupiniRocket GTM',
    pageUrl: 'https://app.tupinirocket.com.br/',
    experiment: {
      title: 'Teste Headline Checkout',
      controlCopy: 'Finalizar compra',
      variantCopy: 'Concluir pedido com garantia',
      elementTarget: 'Botão CTA principal',
    },
    trafficSplitVariantPct: 50,
    cookieDays: 30,
    includeAntiFlicker: true,
  });

  const scriptMatch = result.gtmCustomHtml.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch && scriptMatch[1], 'gtmCustomHtml deve conter bloco <script>...</script>');
  const innerScript = scriptMatch[1];

  assert.ok(!/\bconst\s/.test(innerScript), 'GTM ES5 não deve usar const');
  assert.ok(!/\blet\s/.test(innerScript), 'GTM ES5 não deve usar let');
  assert.ok(!/=>/.test(innerScript), 'GTM ES5 não deve usar arrow function');
  assert.ok(!innerScript.includes('`'), 'GTM ES5 não deve usar template literals');
  assert.ok(!/URLSearchParams/.test(innerScript), 'GTM ES5 não deve usar URLSearchParams');
  assert.ok(!/Object\.assign/.test(innerScript), 'GTM ES5 não deve usar Object.assign');
  assert.ok(!/innerHTML/.test(innerScript), 'GTM não deve usar innerHTML');

  assert.doesNotThrow(() => {
    new Function(innerScript);
  });
});

test('splittest.js: smoke test em runtime para preview A/B, reset, sticky bucketing e deduplicação no dataLayer', () => {
  const snippet = buildSplitTestSnippet({
    pageUrl: 'https://app.tupinirocket.com.br/landing',
    experiment: {
      title: 'Teste Runtime Headline',
      controlCopy: 'Título Original',
      variantCopy: 'Título Variante B',
      elementTarget: 'Headline principal',
    },
    trafficSplitVariantPct: 50,
    cookieDays: 30,
    includeAntiFlicker: true,
  });

  const extractJs = (html) => {
    const m = html.match(/<script>([\s\S]*?)<\/script>/i);
    assert.ok(m && m[1]);
    return m[1];
  };

  const standaloneJs = extractJs(snippet.standaloneScript);
  const gtmJs = extractJs(snippet.gtmCustomHtml);
  const previewParam = `tr_preview_${snippet.experimentKey}`;

  function createRuntimeEnv({
    search = '',
    initialCookies = {},
    initialStorage = {},
    randomValue = 0.1,
    existingTracked = null,
  } = {}) {
    const cookieJar = new Map(Object.entries(initialCookies));
    const storageMap = new Map(Object.entries(initialStorage));
    let cookieWrites = 0;
    let storageWrites = 0;
    let storageClears = 0;
    const targetNode = { textContent: 'Título Original' };
    const classSet = new Set();

    const documentMock = {
      readyState: 'complete',
      documentElement: {
        get className() {
          return [...classSet].join(' ');
        },
        set className(val) {
          classSet.clear();
          String(val || '')
            .split(/\s+/)
            .filter(Boolean)
            .forEach((c) => classSet.add(c));
        },
        classList: {
          add: (c) => classSet.add(c),
          remove: (c) => classSet.delete(c),
          contains: (c) => classSet.has(c),
        },
      },
      get cookie() {
        return [...cookieJar.entries()]
          .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
          .join('; ');
      },
      set cookie(str) {
        cookieWrites += 1;
        const [pair, ...attrs] = String(str).split(';');
        const eqIdx = pair.indexOf('=');
        const name = pair.slice(0, eqIdx).trim();
        const val = decodeURIComponent(pair.slice(eqIdx + 1));
        const isDelete = attrs.some((a) => /max-age=0/i.test(a.trim()));
        if (isDelete) {
          cookieJar.delete(name);
        } else {
          cookieJar.set(name, val);
        }
      },
      querySelectorAll: () => [targetNode],
      addEventListener: () => {},
    };

    const sandbox = {
      URLSearchParams,
      RegExp,
      Math: Object.assign(Object.create(Math), { random: () => randomValue }),
      document: documentMock,
      location: { search, protocol: 'https:' },
      localStorage: {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => {
          storageWrites += 1;
          storageMap.set(k, String(v));
        },
        removeItem: (k) => {
          storageClears += 1;
          storageMap.delete(k);
        },
      },
      dataLayer: [],
      setTimeout: () => 1,
      clearTimeout: () => {},
      __trTrackedExperiments: existingTracked || undefined,
    };
    sandbox.window = sandbox;

    return {
      sandbox,
      cookieJar,
      storageMap,
      targetNode,
      classSet,
      getMetrics: () => ({ cookieWrites, storageWrites, storageClears }),
    };
  }

  // 1. Preview B: aplica variante no DOM, não grava cookie/localStorage, envia preview_mode=true
  const previewB = createRuntimeEnv({ search: `?${previewParam}=B` });
  vm.runInNewContext(standaloneJs, previewB.sandbox);
  assert.equal(previewB.targetNode.textContent, 'Título Variante B');
  assert.equal(previewB.cookieJar.size, 0);
  assert.equal(previewB.storageMap.size, 0);
  assert.equal(previewB.getMetrics().cookieWrites, 0);
  assert.equal(previewB.getMetrics().storageWrites, 0);
  assert.equal(previewB.sandbox.dataLayer.length, 1);
  assert.equal(previewB.sandbox.dataLayer[0].variant_id, 'B');
  assert.equal(previewB.sandbox.dataLayer[0].preview_mode, true);

  // 2. Preview A: mantém controle, não grava cookie/localStorage, envia preview_mode=true
  const previewA = createRuntimeEnv({ search: `?${previewParam}=A` });
  vm.runInNewContext(standaloneJs, previewA.sandbox);
  assert.equal(previewA.targetNode.textContent, 'Título Original');
  assert.equal(previewA.getMetrics().cookieWrites, 0);
  assert.equal(previewA.getMetrics().storageWrites, 0);
  assert.equal(previewA.sandbox.dataLayer.length, 1);
  assert.equal(previewA.sandbox.dataLayer[0].variant_id, 'A');
  assert.equal(previewA.sandbox.dataLayer[0].preview_mode, true);

  // 3. Reset: limpa cookie e localStorage sem regravar e sem disparar experiment_impression
  const resetEnv = createRuntimeEnv({
    search: `?${previewParam}=reset`,
    initialCookies: { [snippet.cookieName]: 'B' },
    initialStorage: { [snippet.cookieName]: 'B' },
  });
  vm.runInNewContext(gtmJs, resetEnv.sandbox);
  assert.equal(resetEnv.cookieJar.has(snippet.cookieName), false);
  assert.equal(resetEnv.storageMap.has(snippet.cookieName), false);
  assert.equal(resetEnv.getMetrics().storageWrites, 0);
  assert.equal(resetEnv.getMetrics().storageClears, 1);
  assert.equal(resetEnv.sandbox.dataLayer.length, 0);
  assert.equal(resetEnv.targetNode.textContent, 'Título Original');

  // 4. Visita normal + deduplicação de dataLayer.push + sticky bucketing
  const normalVisit = createRuntimeEnv({ randomValue: 0.1 });
  vm.runInNewContext(standaloneJs, normalVisit.sandbox);
  assert.equal(normalVisit.cookieJar.get(snippet.cookieName), 'B');
  assert.equal(normalVisit.storageMap.get(snippet.cookieName), 'B');
  assert.equal(normalVisit.targetNode.textContent, 'Título Variante B');
  assert.equal(normalVisit.sandbox.dataLayer.length, 1);
  assert.equal(normalVisit.sandbox.dataLayer[0].preview_mode, undefined);

  // Reexecução na mesma página não deve duplicar experiment_impression
  vm.runInNewContext(standaloneJs, normalVisit.sandbox);
  assert.equal(normalVisit.sandbox.dataLayer.length, 1);

  // Nova página com cookie já gravado mantém 'B' mesmo com Math.random() alto (0.99 -> seria 'A')
  const stickyVisit = createRuntimeEnv({
    initialCookies: { [snippet.cookieName]: 'B' },
    randomValue: 0.99,
  });
  vm.runInNewContext(gtmJs, stickyVisit.sandbox);
  assert.equal(stickyVisit.targetNode.textContent, 'Título Variante B');
  assert.equal(stickyVisit.sandbox.dataLayer.length, 1);
  assert.equal(stickyVisit.sandbox.dataLayer[0].variant_id, 'B');
});
