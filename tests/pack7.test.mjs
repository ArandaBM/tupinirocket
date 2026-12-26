import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSequentialTest,
  evaluateMultiVariant,
  evaluateGuardrailMatrix,
} from '../server/statsAdvanced.js';
import { erfc } from '../server/stats.js';

function assertAllFinite(obj, path = 'root') {
  if (typeof obj === 'number') {
    assert.ok(Number.isFinite(obj), `Esperado número finito em ${path}, recebido ${obj}`);
    return;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item, i) => assertAllFinite(item, `${path}[${i}]`));
    return;
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      assertAllFinite(v, `${path}.${k}`);
    }
  }
}

function assertHttp400(fn, codePattern) {
  assert.throws(fn, (err) => {
    assert.equal(err.status, 400);
    assert.ok(typeof err.code === 'string' && err.code.length > 0);
    if (codePattern) {
      assert.match(err.code, codePattern);
    }
    return true;
  });
}

// ============================================================================
// A. Teste Sequencial mSPRT
// ============================================================================

test('mSPRT detecta armadilha de peeking (peekingTrapDetected = true) e alwaysValidPValue >= naivePValue', () => {
  const res = evaluateSequentialTest({
    controlVisitors: 500,
    controlConversions: 25,
    variantVisitors: 500,
    variantConversions: 41,
    alpha: 0.05,
    tau: 0.0025,
  });

  assertAllFinite(res);
  assert.ok(res.naivePValue < 0.05, `Esperado naivePValue < 0.05, obtido ${res.naivePValue}`);
  assert.ok(
    res.alwaysValidPValue >= 0.05,
    `Esperado alwaysValidPValue >= 0.05, obtido ${res.alwaysValidPValue}`,
  );
  assert.ok(res.alwaysValidPValue >= res.naivePValue);
  assert.equal(res.peekingTrapDetected, true);
  assert.equal(res.verdict, 'continue_collecting');
  // Dualidade: p sequencial >= alpha => 0 está dentro da sequência de confiança
  assert.ok(res.ciLowPct <= 0 && res.ciHighPct >= 0);
  assert.match(res.verdictSummary, /peeking/i);
});

test('mSPRT retorna stop_winner em efeito positivo forte e respeita dualidade do IC', () => {
  const res = evaluateSequentialTest({
    controlVisitors: 5000,
    controlConversions: 250, // 5%
    variantVisitors: 5000,
    variantConversions: 400, // 8%
    alpha: 0.05,
    tau: 0.0025,
  });

  assertAllFinite(res);
  assert.equal(res.verdict, 'stop_winner');
  assert.ok(res.alwaysValidPValue < 0.05);
  assert.ok(res.alwaysValidPValue >= res.naivePValue);
  assert.equal(res.peekingTrapDetected, false);
  assert.ok(res.ciLowPct > 0, `Esperado ciLowPct > 0, obtido ${res.ciLowPct}`);
  assert.ok(res.ciHighPct > res.ciLowPct);
  assert.equal(res.absoluteLiftPct, 3);
  assert.equal(res.relativeLiftPct, 60);
});

test('mSPRT retorna stop_control em regressão forte', () => {
  const res = evaluateSequentialTest({
    controlVisitors: 5000,
    controlConversions: 400, // 8%
    variantVisitors: 5000,
    variantConversions: 250, // 5%
    alpha: 0.05,
    tau: 0.0025,
  });

  assertAllFinite(res);
  assert.equal(res.verdict, 'stop_control');
  assert.ok(res.alwaysValidPValue < 0.05);
  assert.ok(res.ciHighPct < 0, `Esperado ciHighPct < 0, obtido ${res.ciHighPct}`);
  assert.equal(res.absoluteLiftPct, -3);
  assert.equal(res.relativeLiftPct, -37.5);
});

test('mSPRT retorna needs_data para amostra zero em qualquer braço', () => {
  const bothZero = evaluateSequentialTest({
    controlVisitors: 0,
    controlConversions: 0,
    variantVisitors: 0,
    variantConversions: 0,
  });
  assertAllFinite(bothZero);
  assert.equal(bothZero.verdict, 'needs_data');
  assert.equal(bothZero.alwaysValidPValue, 1);
  assert.equal(bothZero.peekingTrapDetected, false);

  const oneZero = evaluateSequentialTest({
    controlVisitors: 100,
    controlConversions: 5,
    variantVisitors: 0,
    variantConversions: 0,
  });
  assertAllFinite(oneZero);
  assert.equal(oneZero.verdict, 'needs_data');
  assert.equal(oneZero.controlRatePct, 5);
});

test('mSPRT lida com taxas extremas (0% vs 100% e 0% vs 0%) sem NaN/Infinity e faz clamp de alpha/tau', () => {
  const extreme = evaluateSequentialTest({
    controlVisitors: 100,
    controlConversions: 0,
    variantVisitors: 100,
    variantConversions: 100,
    alpha: 0.00001, // clamped -> 0.001
    tau: 5, // clamped -> 0.5
  });
  assertAllFinite(extreme);
  assert.equal(extreme.alpha, 0.001);
  assert.equal(extreme.tau, 0.5);
  assert.equal(extreme.verdict, 'stop_winner');
  assert.ok(extreme.alwaysValidPValue < 0.001);
  assert.ok(extreme.ciLowPct > 0);

  const zeroBoth = evaluateSequentialTest({
    controlVisitors: 50,
    controlConversions: 0,
    variantVisitors: 50,
    variantConversions: 0,
    alpha: 0.9, // clamped -> 0.2
    tau: 0.000001, // clamped -> 0.0001
  });
  assertAllFinite(zeroBoth);
  assert.equal(zeroBoth.alpha, 0.2);
  assert.equal(zeroBoth.tau, 0.0001);
  assert.equal(zeroBoth.verdict, 'continue_collecting');
  assert.equal(zeroBoth.alwaysValidPValue, 1);
  assert.equal(zeroBoth.naivePValue, 1);
});

test('mSPRT valida entradas inválidas com erro HTTP 400', () => {
  assertHttp400(() =>
    evaluateSequentialTest({
      controlVisitors: 100,
      controlConversions: 101,
      variantVisitors: 100,
      variantConversions: 10,
    }),
  );
  assertHttp400(() =>
    evaluateSequentialTest({
      controlVisitors: -10,
      controlConversions: 0,
      variantVisitors: 100,
      variantConversions: 10,
    }),
  );
  assertHttp400(() =>
    evaluateSequentialTest({
      controlVisitors: 100.5,
      controlConversions: 10,
      variantVisitors: 100,
      variantConversions: 10,
    }),
  );
  assertHttp400(() =>
    evaluateSequentialTest({
      controlVisitors: 100,
      controlConversions: 10,
      variantVisitors: 100,
      variantConversions: 10,
      alpha: NaN,
    }),
  );
});

// ============================================================================
// B. Multi-Variantes (A/B/C/n)
// ============================================================================

test('Multi-variante A/B/C calcula Holm, BH FDR, omnibus e Bayesiano determinístico somando ~100%', () => {
  const payload = {
    alpha: 0.05,
    variants: [
      { id: 'ctrl', name: 'Controle', visitors: 3000, conversions: 150 }, // 5.0%
      { id: 'var_b', name: 'Checkout Curto', visitors: 3000, conversions: 204 }, // 6.8% (forte)
      { id: 'var_c', name: 'Botão Verde', visitors: 3000, conversions: 162 }, // 5.4% (fraco)
    ],
  };

  const res1 = evaluateMultiVariant(payload);
  const res2 = evaluateMultiVariant(payload);
  assertAllFinite(res1);
  assert.deepEqual(res1, res2, 'Cálculo Bayesiano precisa ser determinístico (seed fixo)');

  assert.equal(res1.controlId, 'ctrl');
  assert.equal(res1.totalVisitors, 9000);
  assert.equal(res1.totalConversions, 516);
  assert.equal(res1.arms.length, 3);
  assert.equal(res1.omnibusSignificant, true);
  assert.equal(res1.srm.detected, false);
  assert.equal(res1.srm.severity, 'ok');
  assert.equal(res1.winnerVariantId, 'var_b');

  // pHolm >= qFdr >= rawPValue para cada variante desafiante
  for (const arm of res1.arms) {
    if (!arm.isControl) {
      assert.ok(arm.pHolm >= arm.rawPValue, `pHolm (${arm.pHolm}) < rawPValue (${arm.rawPValue})`);
      assert.ok(arm.qFdr >= arm.rawPValue, `qFdr (${arm.qFdr}) < rawPValue (${arm.rawPValue})`);
      assert.ok(arm.pHolm >= arm.qFdr, `pHolm (${arm.pHolm}) < qFdr (${arm.qFdr})`);
      assert.ok(arm.qFdr >= 0 && arm.qFdr <= 1);
      assert.ok(arm.pHolm >= 0 && arm.pHolm <= 1);
    }
  }

  const probSum = res1.arms.reduce((acc, arm) => acc + arm.probBestPct, 0);
  assert.ok(
    Math.abs(probSum - 100) <= 0.5,
    `Soma de probBestPct esperada ~100%, obtida ${probSum}`,
  );
  assert.ok(res1.arms[1].probBestPct > 85);
});

test('Multi-variante confirma precisão de chi-quadrado df=1 vs erfc e detecta SRM crítico em split 80/10/10', () => {
  const res = evaluateMultiVariant({
    variants: [
      { id: 'a', name: 'Controle', visitors: 8000, conversions: 400 },
      { id: 'b', name: 'Variante B', visitors: 1000, conversions: 52 },
      { id: 'c', name: 'Variante C', visitors: 1000, conversions: 51 },
    ],
  });
  assertAllFinite(res);
  assert.equal(res.srm.detected, true);
  assert.equal(res.srm.severity, 'critical');
  assert.ok(res.srm.pValue < 0.001);
  assert.match(res.summary, /SRM/i);

  // Checa consistência de 2 braços (df = 1) com erfc(sqrt(chiSquare / 2))
  const twoArm = evaluateMultiVariant({
    variants: [
      { id: 'a', name: 'Controle', visitors: 1000, conversions: 100 },
      { id: 'b', name: 'Variante B', visitors: 1000, conversions: 130 },
    ],
  });
  const expectedP = erfc(Math.sqrt(twoArm.omnibusChiSquare / 2));
  assert.ok(Math.abs(twoArm.omnibusPValue - expectedP) < 0.002);
});

test('Multi-variante normaliza expectedTrafficPct explícito sem falso alarme de SRM', () => {
  const res = evaluateMultiVariant({
    variants: [
      { id: 'ctrl', name: 'A', visitors: 5000, conversions: 250, expectedTrafficPct: 50 },
      { id: 'b', name: 'B', visitors: 2500, conversions: 125, expectedTrafficPct: 25 },
      { id: 'c', name: 'C', visitors: 2500, conversions: 125, expectedTrafficPct: 25 },
    ],
  });
  assert.equal(res.srm.detected, false);
  assert.equal(res.srm.severity, 'ok');
  assert.equal(res.srm.chiSquare, 0);
  assert.equal(res.srm.pValue, 1);
});

test('Multi-variante diferencia Holm-Bonferroni de Benjamini-Hochberg FDR com 4 variantes', () => {
  // 4 variantes vs controle -> m = 4; duas com efeito moderado (p ~ 0.015..0.024)
  const res = evaluateMultiVariant({
    alpha: 0.05,
    variants: [
      { id: 'ctrl', name: 'Controle', visitors: 1000, conversions: 100 }, // 10.0%
      { id: 'v1', name: 'V1', visitors: 1000, conversions: 135 }, // 13.5% (qFdr < 0.05, pHolm >= 0.05)
      { id: 'v2', name: 'V2', visitors: 1000, conversions: 134 }, // 13.4% (qFdr < 0.05, pHolm >= 0.05)
      { id: 'v3', name: 'V3', visitors: 1000, conversions: 105 }, // 10.5%
      { id: 'v4', name: 'V4', visitors: 1000, conversions: 101 }, // 10.1%
    ],
  });
  assertAllFinite(res);
  const v1 = res.arms.find((a) => a.id === 'v1');
  const v2 = res.arms.find((a) => a.id === 'v2');
  assert.equal(v1.significantFdr, true);
  assert.equal(v2.significantFdr, true);
  assert.equal(v1.significantHolm, false);
  assert.equal(v2.significantHolm, false);
  assert.equal(res.winnerVariantId, null);
  assert.match(res.summary, /FDR/i);
});

test('Multi-variante rejeita < 2 ou > 5 braços e entradas inválidas com HTTP 400', () => {
  assertHttp400(
    () => evaluateMultiVariant({ variants: [{ id: 'a', name: 'A', visitors: 100, conversions: 10 }] }),
    /INVALID_VARIANTS_COUNT/,
  );
  assertHttp400(
    () =>
      evaluateMultiVariant({
        variants: Array.from({ length: 6 }, (_, i) => ({
          id: `v${i}`,
          name: `V${i}`,
          visitors: 100,
          conversions: 10,
        })),
      }),
    /INVALID_VARIANTS_COUNT/,
  );
  assertHttp400(() =>
    evaluateMultiVariant({
      variants: [
        { id: 'dup', name: 'A', visitors: 100, conversions: 10 },
        { id: 'dup', name: 'B', visitors: 100, conversions: 12 },
      ],
    }),
  );
  assertHttp400(() =>
    evaluateMultiVariant({
      variants: [
        { id: 'a', name: 'A', visitors: 100, conversions: 10, expectedTrafficPct: 50 },
        { id: 'b', name: 'B', visitors: 100, conversions: 12 },
      ],
    }),
  );
  assertHttp400(() =>
    evaluateMultiVariant({
      variants: [
        { id: 'a', name: 'A', visitors: 100, conversions: 150 },
        { id: 'b', name: 'B', visitors: 100, conversions: 12 },
      ],
    }),
  );
});

// ============================================================================
// C. Matriz de Decisão Executiva com Guardrails
// ============================================================================

test('Matriz de guardrails retorna ship quando primária é significativa >= meta e todos os guardrails ok', () => {
  const res = evaluateGuardrailMatrix({
    primary: {
      name: 'Taxa de conversão do checkout',
      controlRatePct: 4.0,
      variantRatePct: 4.6, // +15% relativo
      pValue: 0.004,
      minDesiredLiftPct: 10,
    },
    guardrails: [
      {
        id: 'aov',
        name: 'Ticket médio',
        unit: 'R$',
        controlValue: 200,
        variantValue: 198, // -1% degradação vs 3% limite -> ok
        direction: 'higher_is_better',
        maxAllowedDegradationPct: 3,
      },
      {
        id: 'lcp',
        name: 'Tempo de carregamento (LCP)',
        unit: 's',
        controlValue: 2.0,
        variantValue: 1.9, // melhorou (lower_is_better) -> degradação 0%
        direction: 'lower_is_better',
        maxAllowedDegradationPct: 5,
      },
    ],
  });

  assertAllFinite(res);
  assert.equal(res.decision, 'ship');
  assert.equal(res.decisionLabel, 'Lançar');
  assert.equal(res.primarySummary.relativeLiftPct, 15);
  assert.equal(res.primarySummary.meetsMinDesiredLift, true);
  assert.ok(res.evaluatedGuardrails.every((g) => g.status === 'ok'));
  assert.ok(res.nextActions.length >= 2);
});

test('Matriz de guardrails retorna iterate quando guardrail entra em warning (>= 60% do limite) ou lift abaixo da meta', () => {
  const warningCase = evaluateGuardrailMatrix({
    primary: {
      name: 'Conversão de assinatura',
      controlRatePct: 5.0,
      variantRatePct: 5.6, // +12%
      pValue: 0.01,
      minDesiredLiftPct: 5,
    },
    guardrails: [
      {
        name: 'Ticket médio',
        unit: 'R$',
        controlValue: 100,
        variantValue: 96.5, // 3.5% degradação vs 5% max (70% >= 60%) -> warning
        direction: 'higher_is_better',
        maxAllowedDegradationPct: 5,
      },
    ],
  });
  assertAllFinite(warningCase);
  assert.equal(warningCase.decision, 'iterate');
  assert.equal(warningCase.decisionLabel, 'Iterar');
  assert.equal(warningCase.evaluatedGuardrails[0].status, 'warning');

  const belowMinLift = evaluateGuardrailMatrix({
    primary: {
      name: 'Conversão de lead',
      controlRatePct: 10.0,
      variantRatePct: 10.4, // +4% relativo < 8% meta
      pValue: 0.02,
      minDesiredLiftPct: 8,
    },
    guardrails: [
      {
        name: 'Taxa de erro API',
        unit: '%',
        controlValue: 0.5,
        variantValue: 0.5, // 0% degradação mesmo com teto 0% -> ok
        direction: 'lower_is_better',
        maxAllowedDegradationPct: 0,
      },
    ],
  });
  assertAllFinite(belowMinLift);
  assert.equal(belowMinLift.decision, 'iterate');
  assert.equal(belowMinLift.evaluatedGuardrails[0].status, 'ok');
  assert.equal(belowMinLift.primarySummary.meetsMinDesiredLift, false);
});

test('Matriz de guardrails retorna rollback em violação lower_is_better, higher_is_better, empate significativo ou queda primária', () => {
  const lowerViolated = evaluateGuardrailMatrix({
    primary: {
      name: 'Conversão de compra',
      controlRatePct: 3.0,
      variantRatePct: 3.5,
      pValue: 0.002,
    },
    guardrails: [
      {
        name: 'Tempo de carregamento',
        unit: 's',
        controlValue: 2.0,
        variantValue: 2.3, // +15% piora (lower_is_better) > 10%
        direction: 'lower_is_better',
        maxAllowedDegradationPct: 10,
      },
    ],
  });
  assert.equal(lowerViolated.decision, 'rollback');
  assert.equal(lowerViolated.decisionLabel, 'Reverter');
  assert.equal(lowerViolated.evaluatedGuardrails[0].status, 'violated');
  assert.equal(lowerViolated.evaluatedGuardrails[0].degradationPct, 15);

  const higherViolatedAtExactLimitSig = evaluateGuardrailMatrix({
    primary: {
      name: 'Conversão de compra',
      controlRatePct: 3.0,
      variantRatePct: 3.4,
      pValue: 0.01,
    },
    guardrails: [
      {
        name: 'Ticket médio',
        unit: 'R$',
        controlValue: 100,
        variantValue: 95, // exatamente 5% com pValue < 0.05 -> violated
        direction: 'higher_is_better',
        maxAllowedDegradationPct: 5,
        pValue: 0.02,
      },
    ],
  });
  assert.equal(higherViolatedAtExactLimitSig.decision, 'rollback');
  assert.equal(higherViolatedAtExactLimitSig.evaluatedGuardrails[0].status, 'violated');

  const primaryRegression = evaluateGuardrailMatrix({
    primary: {
      name: 'Conversão de compra',
      controlRatePct: 5.0,
      variantRatePct: 4.2,
      pValue: 0.005,
    },
    guardrails: [
      {
        name: 'Taxa de erro',
        unit: '%',
        controlValue: 1.0,
        variantValue: 1.0,
        direction: 'lower_is_better',
        maxAllowedDegradationPct: 5,
      },
    ],
  });
  assert.equal(primaryRegression.decision, 'rollback');
});

test('Matriz de guardrails retorna wait quando primária não é significativa e nenhum guardrail foi violado', () => {
  const res = evaluateGuardrailMatrix({
    primary: {
      name: 'Conversão do onboarding',
      controlRatePct: 12.0,
      variantRatePct: 12.5,
      pValue: 0.28,
    },
    guardrails: [
      {
        name: 'Tempo de resposta p95',
        unit: 'ms',
        controlValue: 300,
        variantValue: 305, // +1.67% vs 5% limite -> ok
        direction: 'lower_is_better',
        maxAllowedDegradationPct: 5,
      },
    ],
  });
  assertAllFinite(res);
  assert.equal(res.decision, 'wait');
  assert.equal(res.decisionLabel, 'Aguardar');
  assert.equal(res.primarySummary.isSignificant, false);

  // Override explícito via isSignificant === true
  const overridden = evaluateGuardrailMatrix({
    primary: {
      name: 'Conversão do onboarding',
      controlRatePct: 12.0,
      variantRatePct: 13.0,
      pValue: 0.06,
      isSignificant: true,
    },
    guardrails: [
      {
        name: 'Ticket médio',
        unit: 'R$',
        controlValue: 150,
        variantValue: 152,
        direction: 'higher_is_better',
        maxAllowedDegradationPct: 3,
      },
    ],
  });
  assert.equal(overridden.decision, 'ship');
});

test('Matriz de guardrails rejeita entradas inválidas com HTTP 400', () => {
  assertHttp400(
    () =>
      evaluateGuardrailMatrix({
        primary: { name: 'Conv', controlRatePct: 5, variantRatePct: 6, pValue: 0.01 },
        guardrails: [],
      }),
    /INVALID_GUARDRAILS_COUNT/,
  );
  assertHttp400(
    () =>
      evaluateGuardrailMatrix({
        primary: { name: 'Conv', controlRatePct: 5, variantRatePct: 6, pValue: 0.01 },
        guardrails: Array.from({ length: 5 }, (_, i) => ({
          name: `G${i}`,
          controlValue: 10,
          variantValue: 10,
          direction: 'higher_is_better',
          maxAllowedDegradationPct: 5,
        })),
      }),
    /INVALID_GUARDRAILS_COUNT/,
  );
  assertHttp400(() =>
    evaluateGuardrailMatrix({
      primary: { name: 'Conv', controlRatePct: 5, variantRatePct: 6, pValue: 0.01 },
      guardrails: [
        {
          name: 'Latência',
          controlValue: 100,
          variantValue: 110,
          direction: 'invalid_dir',
          maxAllowedDegradationPct: 5,
        },
      ],
    }),
  );
  assertHttp400(() =>
    evaluateGuardrailMatrix({
      primary: { name: 'Conv', controlRatePct: 5, variantRatePct: 6, pValue: 1.2 },
      guardrails: [
        {
          name: 'Ticket',
          controlValue: 100,
          variantValue: 100,
          direction: 'higher_is_better',
          maxAllowedDegradationPct: 5,
        },
      ],
    }),
  );
});
