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

