const BAYESIAN_SAMPLES = 4000;
const BAYESIAN_FIXED_SEED = 0x54524b54; // "TRKT" — seed determinístico
const SENSITIVITY_MDES = [5, 10, 15, 20, 30];

class StatsValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StatsValidationError';
    this.status = 400;
    this.code = 'INVALID_STATS_INPUT';
  }
}

function round(value, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Aproximação racional de Peter John Acklam para a inversa da normal padrão.
 * Erro absoluto inferior a 1.15e-9 em (0, 1).
 */
export function normInv(p) {
  if (!Number.isFinite(p) || p <= 0 || p >= 1) {
    throw new StatsValidationError('Probabilidade fora do intervalo válido (0, 1).');
  }

  const a = [
    -3.969683028665376e1,
    2.209460984245205e2,
    -2.759285104469687e2,
    1.38357751867269e2,
    -3.066479806614716e1,
    2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1,
    1.615858368580409e2,
    -1.556989798598866e2,
    6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3,
    -3.223964580411365e-1,
    -2.400758277161838,
    -2.549732539343734,
    4.374664141464968,
    2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3,
    3.224671290700398e-1,
    2.445134137142996,
    3.754408661907416,
  ];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }

  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }

  const q = Math.sqrt(-2 * Math.log(1 - p));
  return (
    -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

/**
 * Função erro complementar (erfc) com precisão de cauda (Chebyshev / Abramowitz-Stegun).
 * Evita cancelamento catastrófico em valores extremos de Z.
 */
export function erfc(x) {
  if (!Number.isFinite(x)) {
    return x > 0 ? 0 : 2;
  }
  if (x === 0) {
    return 1;
  }
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? ans : 2 - ans;
}

/**
 * PRNG determinístico Mulberry32.
 */
function createMulberry32(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createStandardNormalSampler(rng) {
  let spare = null;
  return function nextNormal() {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    let u1 = rng();
    while (u1 <= Number.EPSILON) {
      u1 = rng();
    }
    const u2 = rng();
    const mag = Math.sqrt(-2 * Math.log(u1));
    spare = mag * Math.sin(2 * Math.PI * u2);
    return mag * Math.cos(2 * Math.PI * u2);
  };
}

/**
 * Amostragem Gamma(shape, 1) pelo método de Marsaglia e Tsang (2000).
 */
function sampleGamma(shape, rng, nextNormal) {
  if (shape <= 0) {
    return 0;
  }

  if (shape < 1) {
    let u = rng();
    while (u <= Number.EPSILON) {
      u = rng();
    }
    return sampleGamma(shape + 1, rng, nextNormal) * u ** (1 / shape);
  }

  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);

  for (let i = 0; i < 1000; i += 1) {
    let x;
    let v;
    do {
      x = nextNormal();
      v = 1 + c * x;
    } while (v <= 0);

    v = v * v * v;
    let u = rng();
    while (u <= Number.EPSILON) {
      u = rng();
    }

    if (u < 1 - 0.0331 * (x * x) * (x * x)) {
      return d * v;
    }
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }

  return d;
}

function sampleBeta(alpha, beta, rng, nextNormal) {
  const x = sampleGamma(alpha, rng, nextNormal);
  const y = sampleGamma(beta, rng, nextNormal);
  const total = x + y;
  if (total <= 0) {
    return 0.5;
  }
  return x / total;
}

function computeBayesianProbBBeatsA(
  controlConversions,
  controlVisitors,
  variantConversions,
  variantVisitors,
  samples = BAYESIAN_SAMPLES,
) {
  const rng = createMulberry32(BAYESIAN_FIXED_SEED);
  const nextNormal = createStandardNormalSampler(rng);

  const alphaA = controlConversions + 1;
  const betaA = Math.max(0, controlVisitors - controlConversions) + 1;
  const alphaB = variantConversions + 1;
  const betaB = Math.max(0, variantVisitors - variantConversions) + 1;

  let bWins = 0;
  for (let i = 0; i < samples; i += 1) {
    const drawA = sampleBeta(alphaA, betaA, rng, nextNormal);
    const drawB = sampleBeta(alphaB, betaB, rng, nextNormal);
    if (drawB > drawA) {
      bWins += 1;
    }
  }

  return round((bWins / samples) * 100, 2);
}

function toNumber(value, fallback = NaN) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : NaN;
}

function normalizeRatePct(primaryPct, aliasValue, fieldLabel) {
  if (primaryPct !== undefined && primaryPct !== null && primaryPct !== '') {
    const val = toNumber(primaryPct);
    if (!Number.isFinite(val)) {
      throw new StatsValidationError(`${fieldLabel} deve ser um número válido.`);
    }
    return val;
  }
  if (aliasValue !== undefined && aliasValue !== null && aliasValue !== '') {
    const val = toNumber(aliasValue);
    if (!Number.isFinite(val)) {
      throw new StatsValidationError(`${fieldLabel} deve ser um número válido.`);
    }
    // Se vier como proporção (0 < valor <= 1), converte para porcentagem.
    return val > 0 && val <= 1 ? val * 100 : val;
  }
  return NaN;
}

function computeRequiredPerVariant(p1, mdeRelativePct, alpha, power, variants) {
  const p2Raw = p1 * (1 + mdeRelativePct / 100);
  const p2 = Math.min(0.999999, p2Raw);
  const diff = p2 - p1;
  if (diff <= 0) {
    throw new StatsValidationError('O MDE relativo precisa gerar uma taxa alvo maior que a taxa base.');
  }

  const effectiveAlpha = variants > 2 ? alpha / (variants - 1) : alpha;
  const zAlpha = normInv(1 - effectiveAlpha / 2);
  const zBeta = normInv(power);
  const pBar = (p1 + p2) / 2;

  const termH0 = zAlpha * Math.sqrt(2 * pBar * (1 - pBar));
  const termH1 = zBeta * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  const samplePerVariant = Math.ceil(((termH0 + termH1) ** 2) / (diff ** 2));

  return {
    targetRatePct: round(p2 * 100, 2),
    samplePerVariant,
    totalSample: samplePerVariant * variants,
  };
}

export function calculateSampleSize(input = {}) {
  const baselineRatePct = normalizeRatePct(
    input.baselineRatePct,
    input.baselineRate,
    'Taxa de conversão base',
  );
  const mdeRelativePct = normalizeRatePct(
    input.mdeRelativePct,
    input.mdeRelative,
    'MDE relativo',
  );

  let alpha = toNumber(input.alpha, 0.05);
  if (
    input.alpha === undefined &&
    input.confidenceLevel !== undefined &&
    input.confidenceLevel !== null &&
    input.confidenceLevel !== ''
  ) {
    const conf = toNumber(input.confidenceLevel);
    if (Number.isFinite(conf)) {
      const confPct = conf <= 1 ? conf * 100 : conf;
      alpha = 1 - confPct / 100;
    }
  }

  let power = toNumber(input.power, 0.8);
  if (Number.isFinite(power) && power > 1 && power <= 100) {
    power /= 100;
  }

  const dailyVisitors = Math.round(toNumber(input.dailyVisitors, 1000));
  const variants = Math.round(toNumber(input.variants, 2));

  if (!Number.isFinite(baselineRatePct) || baselineRatePct <= 0 || baselineRatePct >= 100) {
    throw new StatsValidationError('A taxa de conversão base deve estar entre 0% e 100% (exclusivo).');
  }
  if (!Number.isFinite(mdeRelativePct) || mdeRelativePct <= 0 || mdeRelativePct > 500) {
    throw new StatsValidationError('O MDE relativo deve ser maior que 0% e no máximo 500%.');
  }
  if (!Number.isFinite(alpha) || alpha <= 0.0001 || alpha >= 0.5) {
    throw new StatsValidationError('O nível de significância (alpha) deve estar entre 0,0001 e 0,5.');
  }
  if (!Number.isFinite(power) || power <= 0.5 || power >= 0.9999) {
    throw new StatsValidationError('O poder estatístico deve estar entre 50% (0,5) e 99,99% (0,9999).');
  }
  if (!Number.isFinite(dailyVisitors) || dailyVisitors <= 0) {
    throw new StatsValidationError('O volume diário de visitantes deve ser maior que zero.');
  }
  if (!Number.isInteger(variants) || variants < 2 || variants > 10) {
    throw new StatsValidationError('O número de variantes deve ser um inteiro entre 2 e 10.');
  }

  const p1 = baselineRatePct / 100;
  const main = computeRequiredPerVariant(p1, mdeRelativePct, alpha, power, variants);
  const estimatedDays = Math.max(1, Math.ceil(main.totalSample / dailyVisitors));

  const sensitivity = SENSITIVITY_MDES.map((rowMde) => {
    const calc = computeRequiredPerVariant(p1, rowMde, alpha, power, variants);
    return {
      mdeRelativePct: rowMde,
      targetRatePct: calc.targetRatePct,
      samplePerVariant: calc.samplePerVariant,
      totalSample: calc.totalSample,
      estimatedDays: Math.max(1, Math.ceil(calc.totalSample / dailyVisitors)),
    };
  });

  return {
    baselineRatePct: round(baselineRatePct, 2),
    mdeRelativePct: round(mdeRelativePct, 2),
    targetRatePct: main.targetRatePct,
    alpha: round(alpha, 4),
    power: round(power, 4),
    variants,
    samplePerVariant: main.samplePerVariant,
    totalSample: main.totalSample,
    dailyVisitors,
    estimatedDays,
    sensitivity,
  };
}

export function evaluateAbResults(input = {}) {
  const controlVisitors = toNumber(input.controlVisitors);
  const controlConversions = toNumber(input.controlConversions);
  const variantVisitors = toNumber(input.variantVisitors);
  const variantConversions = toNumber(input.variantConversions);
  let confidenceLevelPct = toNumber(input.confidenceLevel, 95);

  if (Number.isFinite(confidenceLevelPct) && confidenceLevelPct > 0 && confidenceLevelPct < 1) {
    confidenceLevelPct *= 100;
  }

  if (
    !Number.isFinite(controlVisitors) ||
    !Number.isFinite(controlConversions) ||
    !Number.isFinite(variantVisitors) ||
    !Number.isFinite(variantConversions)
  ) {
    throw new StatsValidationError('Informe números válidos para visitantes e conversões em A e B.');
  }

  if (
    controlVisitors < 0 ||
    controlConversions < 0 ||
    variantVisitors < 0 ||
    variantConversions < 0
  ) {
    throw new StatsValidationError('Visitantes e conversões não podem ser negativos.');
  }

  if (controlConversions > controlVisitors) {
    throw new StatsValidationError('As conversões do Controle (A) não podem exceder o número de visitantes.');
  }
  if (variantConversions > variantVisitors) {
    throw new StatsValidationError('As conversões da Variante (B) não podem exceder o número de visitantes.');
  }

  if (!Number.isFinite(confidenceLevelPct) || confidenceLevelPct < 50 || confidenceLevelPct >= 100) {
    throw new StatsValidationError('O nível de confiança deve estar entre 50% e 99,9%.');
  }

  if (
    controlVisitors <= 0 ||
    variantVisitors <= 0 ||
    (controlConversions === 0 && variantConversions === 0)
  ) {
    return {
      controlRatePct: 0,
      variantRatePct: 0,
      absoluteLiftPct: 0,
      relativeLiftPct: 0,
      standardError: 0,
      zScore: 0,
      pValue: 1,
      confidenceLevelPct: round(confidenceLevelPct, 1),
      ciLowPct: 0,
      ciHighPct: 0,
      bayesianProbBBeatsA: 50,
      isSignificant: false,
      verdict: 'needs_data',
      verdictLabel: 'Dados insuficientes',
      verdictSummary:
        'Ainda não há visitantes ou conversões suficientes nas duas variantes para uma leitura confiável. Mantenha o experimento ativo até acumular volume mínimo em A e B.',
    };
  }

  const pA = controlConversions / controlVisitors;
  const pB = variantConversions / variantVisitors;
  const diff = pB - pA;

  const pPool = (controlConversions + variantConversions) / (controlVisitors + variantVisitors);
  const sePooled = Math.sqrt(
    pPool * (1 - pPool) * (1 / controlVisitors + 1 / variantVisitors),
  );
  const seUnpooled = Math.sqrt(
    (pA * (1 - pA)) / controlVisitors + (pB * (1 - pB)) / variantVisitors,
  );

  const zScore = sePooled > 0 ? diff / sePooled : 0;
  const pValue = sePooled > 0 ? Math.min(1, Math.max(0, erfc(Math.abs(zScore) / Math.SQRT2))) : 1;

  const alpha = 1 - confidenceLevelPct / 100;
  const zCrit = normInv(1 - alpha / 2);
  const ciLowPct = (diff - zCrit * seUnpooled) * 100;
  const ciHighPct = (diff + zCrit * seUnpooled) * 100;

  const controlRatePct = round(pA * 100, 2);
  const variantRatePct = round(pB * 100, 2);
  const absoluteLiftPct = round(diff * 100, 2);
  const relativeLiftPct =
    pA > 0 ? round(((pB - pA) / pA) * 100, 2) : pB > 0 ? 100 : 0;

  const bayesianProbBBeatsA = computeBayesianProbBBeatsA(
    controlConversions,
    controlVisitors,
    variantConversions,
    variantVisitors,
    BAYESIAN_SAMPLES,
  );

  const isSignificant = sePooled > 0 && pValue < alpha;
  const smallSampleWarning =
    controlVisitors < 100 || variantVisitors < 100
      ? ' Atenção: o volume por variante ainda está abaixo de 100 visitantes; confirme estabilidade antes de encerrar definitivamente.'
      : '';

  let verdict;
  let verdictLabel;
  let verdictSummary;

  const fmtPct = (v) => v.toFixed(2).replace('.', ',');
  const fmtSigned = (v) => `${v >= 0 ? '+' : ''}${fmtPct(v)}`;

  if (isSignificant && pB > pA) {
    verdict = 'winner_variant';
    verdictLabel = 'Variante B vencedora';
    verdictSummary = `Com ${round(confidenceLevelPct, 1)}% de confiança (p = ${pValue.toFixed(4)}), a Variante B superou o Controle A em ${fmtSigned(relativeLiftPct)}% (${fmtSigned(absoluteLiftPct)} p.p.). Probabilidade Bayesiana P(B > A): ${fmtPct(bayesianProbBBeatsA)}%. Recomendação: priorizar a publicação da Variante B e monitorar métricas de proteção.${smallSampleWarning}`;
  } else if (isSignificant && pA > pB) {
    verdict = 'winner_control';
    verdictLabel = 'Controle A vencedor';
    verdictSummary = `Com ${round(confidenceLevelPct, 1)}% de confiança (p = ${pValue.toFixed(4)}), o Controle A superou a Variante B (variação de ${fmtSigned(relativeLiftPct)}% / ${fmtSigned(absoluteLiftPct)} p.p.). Probabilidade Bayesiana P(B > A): ${fmtPct(bayesianProbBBeatsA)}%. Recomendação: manter a versão atual e revisar a hipótese antes de iterar.${smallSampleWarning}`;
  } else {
    verdict = 'inconclusive';
    verdictLabel = 'Resultado inconclusivo';
    verdictSummary = `A diferença observada (${fmtSigned(relativeLiftPct)}% / ${fmtSigned(absoluteLiftPct)} p.p.) ainda não atingiu significância estatística de ${round(confidenceLevelPct, 1)}% (p = ${pValue.toFixed(4)}). Probabilidade Bayesiana P(B > A): ${fmtPct(bayesianProbBBeatsA)}%. Recomendação: continue coletando tráfego até completar a amostra planejada ou teste uma variação com maior impacto.${smallSampleWarning}`;
  }

  return {
    controlRatePct,
    variantRatePct,
    absoluteLiftPct,
    relativeLiftPct,
    standardError: round(sePooled, 6),
    zScore: round(zScore, 3),
    pValue: round(pValue, 5),
    confidenceLevelPct: round(confidenceLevelPct, 1),
    ciLowPct: round(ciLowPct, 2),
    ciHighPct: round(ciHighPct, 2),
    bayesianProbBBeatsA,
    isSignificant,
    verdict,
    verdictLabel,
    verdictSummary,
  };
}
