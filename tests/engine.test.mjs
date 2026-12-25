import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateSampleSize,
  evaluateAbResults,
  normInv,
  erfc,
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
