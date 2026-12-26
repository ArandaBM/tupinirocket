import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoCompetitorSnapshot, comparePages } from '../server/competitive.js';
import { generateCopyVariations } from '../server/copyLab.js';

const EXPECTED_AXES = [
  'value_prop',
  'cta_conversion',
  'form_friction',
  'social_proof',
  'martech_performance',
];

const EXPECTED_FRAMEWORKS = [
  ['social_proof', 'Prova Social'],
  ['risk_reversal', 'Redução de Risco & Fricção'],
  ['urgency_clarity', 'Urgência & Clareza de Valor'],
];

const PRIMARY_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
  <title>Minha Landing de Leads</title>
  <script src="https://www.googletagmanager.com/gtag/js?id=G-ABC12345"></script>
  <script>window.dataLayer = window.dataLayer || [];</script>
  <script src="https://static.hotjar.com/c/hotjar-123.js"></script>
</head>
<body>
  <section class="hero">
    <h1>Soluções digitais para sua empresa</h1>
    <button class="cta">Saiba mais</button>
  </section>
  <section>
    <p>Preencha o formulário completo para falar com a equipe.</p>
    <form id="contato-longo">
      <input name="nome" required />
      <input name="email" type="email" required />
      <input name="telefone" type="tel" required />
      <input name="cpf" required />
      <input name="empresa" required />
      <input name="cargo" />
      <input name="tamanho" />
      <button type="submit">Enviar</button>
    </form>
  </section>
</body>
</html>`;

const COMPETITOR_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Plataforma Líder em Conversão | Diagnóstico em 24h</title>
  <meta name="description" content="Aumente sua taxa de geração de leads com auditoria prática em até 24 horas sem compromisso." />
  <script src="https://www.googletagmanager.com/gtm.js?id=GTM-XYZ9876"></script>
  <script>window.dataLayer = window.dataLayer || []; gtag('config', 'G-COMP9999');</script>
  <script src="https://www.clarity.ms/tag/xyz"></script>
</head>
<body>
  <header class="hero">
    <h1>Aumente seus leads qualificados em 30 dias com plano prático</h1>
    <a class="btn primary" href="#diagnostico">Solicitar diagnóstico gratuito</a>
    <a class="btn" href="#cases">Ver cases reais</a>
  </header>
  <main>
    <h2>Mais de 650 empresas já otimizaram seus funis</h2>
    <p>Avaliação média 4,9/5 de clientes B2B e SaaS em todo o Brasil.</p>
    <p>Sem compromisso comercial e em total conformidade com a LGPD.</p>
    <p>Garantia de entrega do diagnóstico em até 24h úteis para times de produto, marketing e dados que buscam previsibilidade de crescimento e redução de custo de aquisição com experimentação contínua e mensuração confiável no GA4.</p>
    <h2>Solicite agora em menos de 1 minuto</h2>
    <form id="lead-rapido">
      <input name="nome" required />
      <input name="email" type="email" required />
      <button type="submit">Quero meu diagnóstico grátis</button>
    </form>
  </main>
</body>
</html>`;

function assertValidCwv(cwv) {
  assert.ok(cwv && typeof cwv === 'object');
  assert.ok(Number.isInteger(cwv.estimatedLcpMs));
  assert.ok(cwv.estimatedLcpMs >= 1400 && cwv.estimatedLcpMs <= 5200);
  assert.ok(typeof cwv.htmlWeightKb === 'number' && cwv.htmlWeightKb > 0);
  assert.ok(Number.isInteger(cwv.trackerWeightCount) && cwv.trackerWeightCount >= 0);
  assert.ok(
    Number.isInteger(cwv.mobileReadinessScore) &&
      cwv.mobileReadinessScore >= 0 &&
      cwv.mobileReadinessScore <= 100,
  );
  const expectedGrade =
    cwv.estimatedLcpMs <= 2500
      ? 'Bom'
      : cwv.estimatedLcpMs <= 4000
        ? 'Precisa melhorar'
        : 'Crítico';
  assert.equal(cwv.perfGrade, expectedGrade);
  assert.ok(typeof cwv.cwvNote === 'string' && cwv.cwvNote.length > 10);
}

function assertValidGapHypotheses(list) {
  assert.ok(Array.isArray(list));
  assert.ok(list.length >= 3 && list.length <= 4);

  for (let i = 0; i < list.length; i += 1) {
    const h = list[i];
    assert.ok(typeof h.id === 'string' && h.id.length > 0);
    assert.ok(EXPECTED_AXES.includes(h.sourceAxis));
    assert.ok(h.title.length > 0 && h.title.length <= 160);
    assert.ok(h.hypothesis.length > 0 && h.hypothesis.length <= 800);
    assert.ok(h.elementTarget.length > 0 && h.elementTarget.length <= 120);
    assert.ok(h.controlCopy.length > 0 && h.controlCopy.length <= 400);
    assert.ok(h.variantCopy.length > 0 && h.variantCopy.length <= 400);
    assert.ok(h.primaryMetric.length > 0 && h.primaryMetric.length <= 100);
    assert.ok(h.guardrailMetric.length > 0 && h.guardrailMetric.length <= 100);
    assert.ok(Number.isInteger(h.impact) && h.impact >= 1 && h.impact <= 10);
    assert.ok(Number.isInteger(h.confidence) && h.confidence >= 1 && h.confidence <= 10);
    assert.ok(Number.isInteger(h.ease) && h.ease >= 1 && h.ease <= 10);
    assert.equal(h.iceScore, h.impact * h.confidence * h.ease);
    if (i > 0) {
      assert.ok(list[i - 1].iceScore >= h.iceScore);
    }
  }
}

describe('Pacote 5 — CRO Competitivo (server/competitive.js)', () => {
  it('compara primaryHtml e competitorHtml com 5 eixos, martechDiff, CWV e gapHypotheses válidos', async () => {
    const result = await comparePages({
      primaryUrl: 'https://minha-empresa.com.br',
      primaryHtml: PRIMARY_HTML,
      competitorUrl: 'https://concorrente-forte.com.br',
      competitorHtml: COMPETITOR_HTML,
      competitorName: 'Concorrente Forte',
      goal: 'leads',
    });

    assert.equal(result.primary.url, 'https://minha-empresa.com.br');
    assert.equal(result.competitor.name, 'Concorrente Forte');
    assert.equal(result.competitor.url, 'https://concorrente-forte.com.br');
    assert.equal(result.competitor.mode, 'raw_html');

    assert.equal(result.axes.length, 5);
    assert.deepEqual(
      result.axes.map((a) => a.axis),
      EXPECTED_AXES,
    );

    for (const axis of result.axes) {
      assert.ok(axis.primaryScore >= 0 && axis.primaryScore <= 100);
      assert.ok(axis.competitorScore >= 0 && axis.competitorScore <= 100);
      assert.equal(axis.delta, axis.primaryScore - axis.competitorScore);
      const expectedWinner =
        axis.delta > 0 ? 'primary' : axis.delta < 0 ? 'competitor' : 'tie';
      assert.equal(axis.winner, expectedWinner);
      assert.ok(typeof axis.label === 'string' && axis.label.length > 0);
      assert.ok(typeof axis.insight === 'string' && axis.insight.length > 0);
    }

    assert.deepEqual(result.martechDiff.shared, ['dataLayer', 'ga4', 'gtag']);
    assert.deepEqual(result.martechDiff.onlyPrimary, ['hotjar']);
    assert.deepEqual(result.martechDiff.onlyCompetitor, ['GTM', 'clarity']);

    assertValidCwv(result.primary.cwv);
    assertValidCwv(result.competitor.cwv);
    assert.ok(result.competitor.cwv.mobileReadinessScore > result.primary.cwv.mobileReadinessScore);

    assertValidGapHypotheses(result.gapHypotheses);
    assert.equal(result.overallWinner, 'competitor');
    assert.ok(result.overallDelta < 0);
    assert.ok(typeof result.summary === 'string' && result.summary.length > 20);
    assert.ok(!Number.isNaN(Date.parse(result.comparedAt)));
  });

  it('usa snapshot demo realista quando useDemoCompetitor=true e adapta por goal', async () => {
    const saasSnap = buildDemoCompetitorSnapshot('saas_trial', 'https://meu-saas.com.br');
    assert.equal(saasSnap.mode, 'demo_snapshot');
    assert.equal(saasSnap.competitorName, 'Benchmark Líder SaaS');
    assert.ok(saasSnap.auditScore >= 80);
    assert.ok(saasSnap.socialProofSignals.length >= 2);

    const checkoutSnap = buildDemoCompetitorSnapshot('checkout', 'https://minha-loja.com.br');
    assert.equal(checkoutSnap.mode, 'demo_snapshot');
    assert.notEqual(checkoutSnap.competitorName, saasSnap.competitorName);

    const result = await comparePages({
      primaryHtml: PRIMARY_HTML,
      goal: 'saas_trial',
      useDemoCompetitor: true,
    });

    assert.equal(result.competitor.mode, 'demo_snapshot');
    assert.equal(result.competitor.name, 'Benchmark Líder SaaS');
    assert.equal(result.axes.length, 5);
    assertValidCwv(result.primary.cwv);
    assertValidCwv(result.competitor.cwv);
    assertValidGapHypotheses(result.gapHypotheses);
  });

  it('reutiliza primaryAudit válido sem disparar fetch', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('Fetch não deveria ter sido chamado ao reutilizar primaryAudit');
    };

    try {
      const cachedAudit = {
        url: 'https://cliente-cache.com.br',
        mode: 'raw_html',
        title: 'Página já auditada',
        metaDescription: 'Descrição existente',
        h1s: ['Headline já auditada'],
        h2s: ['Subtítulo'],
        ctas: [{ text: 'Criar conta grátis', tag: 'button', position: 'hero' }],
        forms: [{ id: 'signup', fieldCount: 2, requiredCount: 2, hasPhoneOrCpf: false }],
        socialProofSignals: ['+500 empresas ativas'],
        detectedTrackers: ['GTM', 'ga4'],
        wordCount: 280,
        auditScore: 78,
      };

      const result = await comparePages({
        primaryUrl: 'https://cliente-cache.com.br',
        primaryAudit: cachedAudit,
        goal: 'saas_trial',
        useDemoCompetitor: true,
      });

      assert.equal(result.primary.url, 'https://cliente-cache.com.br');
      assert.equal(result.primary.auditScore, 78);
      assert.equal(result.competitor.mode, 'demo_snapshot');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('bloqueia SSRF em competitorUrl de metadata (169.254.169.254)', async () => {
    await assert.rejects(
      () =>
        comparePages({
          primaryHtml: PRIMARY_HTML,
          competitorUrl: 'http://169.254.169.254/latest/meta-data/',
          goal: 'leads',
        }),
      (err) => {
        assert.ok(err instanceof Error);
        assert.match(err.code || err.message, /SSRF_BLOCKED|anti-SSRF|privada|reservada/i);
        return true;
      },
    );
  });
});

describe('Pacote 5 — Copy Lab (server/copyLab.js)', () => {
  const baseInput = {
    project: {
      name: 'Landing SaaS Analytics',
      goal: 'saas_trial',
      industry: 'SaaS B2B',
    },
    experiment: {
      title: 'Teste de H1 com prova social',
      elementTarget: 'Headline principal (H1)',
      controlCopy: 'Plataforma completa para dados',
      variantCopy: 'Descubra gargalos de conversão em minutos',
    },
    audit: {
      socialProofSignals: ['+1.400 times de produto confiam diariamente'],
    },
  };

  it('modo local gera exatamente os 3 frameworks distintos e respeita limite de 400 chars', async () => {
    const res = await generateCopyVariations({ ...baseInput, provider: 'local' });

    assert.equal(res.source, 'heuristic_local');
    assert.equal(res.warning, undefined);
    assert.equal(res.variations.length, 3);
    assert.ok(!Number.isNaN(Date.parse(res.generatedAt)));

    assert.deepEqual(
      res.variations.map((v) => [v.framework, v.frameworkLabel]),
      EXPECTED_FRAMEWORKS,
    );

    for (const v of res.variations) {
      assert.ok(typeof v.id === 'string' && v.id.length > 0);
      assert.ok(v.headlineOrCopy.length > 0 && v.headlineOrCopy.length <= 400);
      assert.ok(v.subcopyHint.length > 0);
      assert.ok(v.psychologicalTrigger.length > 0);
      assert.ok(v.rationale.length > 0);
      assert.ok(typeof v.estimatedLiftPct === 'number' && v.estimatedLiftPct > 0);
    }

    assert.match(res.variations[0].headlineOrCopy, /1\.400 times/);
    assert.match(res.variations[1].headlineOrCopy, /SaaS B2B/i);
  });

  it('faz fallback seguro com warning quando provider=gemini sem chave', async () => {
    const res = await generateCopyVariations({
      ...baseInput,
      provider: 'gemini',
      apiKey: '',
    });

    assert.equal(res.source, 'heuristic_fallback');
    assert.ok(typeof res.warning === 'string' && res.warning.length > 10);
    assert.deepEqual(
      res.variations.map((v) => [v.framework, v.frameworkLabel]),
      EXPECTED_FRAMEWORKS,
    );
  });

  it('faz fallback seguro sem vazar chave quando provider=gemini retorna HTTP 401 ou JSON incompleto', async () => {
    const originalFetch = globalThis.fetch;
    const fakeSecret = 'SECRET_TEST_KEY_99999';

    try {
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: { message: 'API key invalid' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });

      const res401 = await generateCopyVariations({
        ...baseInput,
        provider: 'gemini',
        apiKey: fakeSecret,
      });

      assert.equal(res401.source, 'heuristic_fallback');
      assert.ok(res401.warning && !res401.warning.includes(fakeSecret));
      assert.equal(res401.variations.length, 3);

      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        variations: [
                          {
                            framework: 'social_proof',
                            headlineOrCopy: 'Só uma variação',
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );

      const resIncomplete = await generateCopyVariations({
        ...baseInput,
        provider: 'gemini',
        apiKey: fakeSecret,
      });

      assert.equal(resIncomplete.source, 'heuristic_fallback');
      assert.ok(resIncomplete.warning && !resIncomplete.warning.includes(fakeSecret));
      assert.equal(resIncomplete.variations.length, 3);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('aceita resposta JSON válida mockada do Gemini e limita headlineOrCopy a 400 chars', async () => {
    const originalFetch = globalThis.fetch;
    const longHeadline = `Mais de 1.400 equipes usam todos os dias. ${'Resultado real '.repeat(40)}`;
    let capturedHeaders = null;

    try {
      globalThis.fetch = async (_url, options) => {
        capturedHeaders = options?.headers || {};
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        variations: [
                          {
                            framework: 'social_proof',
                            headlineOrCopy: longHeadline,
                            subcopyHint: 'Logo abaixo dos logotipos de clientes',
                            psychologicalTrigger: 'Prova social quantificada',
                            rationale: 'Ancora confiança imediata no topo.',
                            estimatedLiftPct: 14.2,
                          },
                          {
                            framework: 'risk_reversal',
                            headlineOrCopy: 'Teste grátis por 14 dias sem cartão e sem fidelidade',
                            subcopyHint: 'Cancele em 1 clique direto no painel',
                            psychologicalTrigger: 'Risco zero',
                            rationale: 'Elimina fricção financeira inicial.',
                            estimatedLiftPct: 16.0,
                          },
                          {
                            framework: 'urgency_clarity',
                            headlineOrCopy: 'Enxergue seus gargalos de conversão ainda hoje em 5 minutos',
                            subcopyHint: 'Conexão rápida com GA4',
                            psychologicalTrigger: 'Tempo curto até valor',
                            rationale: 'Deixa o benefício e o prazo cristalinos.',
                            estimatedLiftPct: 12.8,
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      };

      const res = await generateCopyVariations({
        ...baseInput,
        provider: 'gemini',
        apiKey: 'FAKE_OK_KEY',
      });

      assert.equal(capturedHeaders['x-goog-api-key'], 'FAKE_OK_KEY');
      assert.equal(res.source, 'gemini');
      assert.equal(res.warning, undefined);
      assert.deepEqual(
        res.variations.map((v) => [v.framework, v.frameworkLabel]),
        EXPECTED_FRAMEWORKS,
      );
      assert.ok(res.variations[0].headlineOrCopy.length <= 400);
      assert.ok(!JSON.stringify(res).includes('FAKE_OK_KEY'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
