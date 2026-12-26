import { normInv, erfc } from './stats.js';

const BAYESIAN_SAMPLES = 4000;
const BAYESIAN_FIXED_SEED = 0x54524b54; // "TRKT" — mesmo seed determinístico de stats.js
const MSPRT_MIN_ALPHA = 0.001;
const MSPRT_MAX_ALPHA = 0.2;
const MSPRT_DEFAULT_ALPHA = 0.05;
const MSPRT_MIN_TAU = 0.0001;
const MSPRT_MAX_TAU = 0.5;
const MSPRT_DEFAULT_TAU = 0.0025;
const MSPRT_MAX_EXP_ARG = 700;
const MIN_VARIANCE = 1e-12;
const MULTIVARIANT_MIN_ARMS = 2;
const MULTIVARIANT_MAX_ARMS = 5;
const GUARDRAIL_MIN_ITEMS = 1;
const GUARDRAIL_MAX_ITEMS = 4;

class StatsAdvancedValidationError extends Error {
  constructor(message, code = 'INVALID_STATS_INPUT') {
    super(message);
    this.name = 'StatsAdvancedValidationError';
    this.status = 400;
    this.code = code;
  }
}

function assertPlainObject(value, message, code = 'INVALID_STATS_INPUT') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new StatsAdvancedValidationError(message, code);
  }
}

function round(value, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  if (Math.abs(value) > 1e12) return value;
  const factor = 10 ** decimals;
  const scaled = (value + Number.EPSILON) * factor;
  if (!Number.isFinite(scaled)) return value;
  return Math.round(scaled) / factor;
}

/**
 * Arredondamento monotônico para p-values e q-values, preservando caudas pequenas sem truncar para 0.
 */
function roundPValue(value) {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(1, Math.max(0, value));
  if (clamped === 0 || clamped >= 1e-4) {
    return round(clamped, 6);
  }
  return Number(clamped.toPrecision(4));
}

function roundRatio(value) {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (value >= 1e6) return Number(value.toPrecision(6));
  return round(value, 4);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function fmtPtBr(value, decimals = 2) {
  return Number(value).toFixed(decimals).replace('.', ',');
}

function fmtSignedPtBr(value, decimals = 2) {
  return `${value >= 0 ? '+' : ''}${fmtPtBr(value, decimals)}`;
}

function toFiniteNumber(value, fallback = NaN) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  if (typeof value === 'boolean') {
    return NaN;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : NaN;
}

function parseNonNegativeInt(value, fieldLabel, code = 'INVALID_COUNT') {
  const num = toFiniteNumber(value);
  if (!Number.isInteger(num) || num < 0) {
    throw new StatsAdvancedValidationError(
      `${fieldLabel} deve ser um número inteiro maior ou igual a zero.`,
      code,
    );
  }
  return num;
}

function parseOptionalBoundedParam(value, defaultValue, min, max, fieldLabel, code) {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  const num = toFiniteNumber(value);
  if (!Number.isFinite(num)) {
    throw new StatsAdvancedValidationError(`${fieldLabel} deve ser um número válido.`, code);
  }
  return clamp(num, min, max);
}

/**
 * PRNG determinístico Mulberry32 (padrão de server/stats.js).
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

/**
 * Aproximação de Lanczos (g = 7) para ln(Gamma(z)).
 */
function logGamma(z) {
  const coeffs = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const shifted = z - 1;
  let x = coeffs[0];
  for (let i = 1; i < coeffs.length; i += 1) {
    x += coeffs[i] / (shifted + i);
  }
  const t = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Função gamma incompleta regularizada superior Q(a, x) = Gamma(a, x) / Gamma(a).
 * Série para x < a + 1 e fração contínua de Lentz modificada para x >= a + 1.
 */
function regularizedGammaQ(a, x) {
  if (!Number.isFinite(a) || !Number.isFinite(x) || a <= 0) {
    return 1;
  }
  if (x <= 0) {
    return 1;
  }

  const gln = logGamma(a);
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 300; n += 1) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-13) {
        break;
      }
    }
    const logPrefactor = -x + a * Math.log(x) - gln;
    const pLower = logPrefactor < -740 ? 0 : sum * Math.exp(logPrefactor);
    return clamp(1 - pLower, 0, 1);
  }

  const fpMin = 1e-300;
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 300; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-13) {
      break;
    }
  }
  const logPrefactor = -x + a * Math.log(x) - gln;
  if (logPrefactor < -740) {
    return 0;
  }
  return clamp(Math.exp(logPrefactor) * h, 0, 1);
}

/**
 * P-value exato da distribuição Qui-quadrado com `df` graus de liberdade.
 */
function chiSquarePValue(chiSquare, df) {
  if (!Number.isFinite(chiSquare) || !Number.isFinite(df) || df <= 0 || chiSquare <= 0) {
    return 1;
  }
  if (df === 1) {
    return clamp(erfc(Math.sqrt(chiSquare / 2)), 0, 1);
  }
  if (df === 2) {
    return clamp(Math.exp(-chiSquare / 2), 0, 1);
  }
  return regularizedGammaQ(df / 2, chiSquare / 2);
}

/**
 * Teste Sequencial mSPRT (Johari, Pekelis & Walsh, 2017) com mistura normal de variância `tau`.
 * Fornece p-values e intervalos de confiança always-valid sob monitoramento contínuo.
 *
 * Dualidade exata usada na sequência de confiança:
 *   Lambda_n >= 1/alpha  <=>  |diff| >= sqrt((2 * v * (v + tau) / tau) * (ln(1/alpha) + 0.5 * ln((v + tau) / v))).
 */
export function evaluateSequentialTest(input = {}) {
  assertPlainObject(input, 'Payload inválido para o teste sequencial mSPRT.', 'INVALID_SEQUENTIAL_INPUT');

  const controlVisitors = parseNonNegativeInt(
    input.controlVisitors,
    'Visitantes do Controle (A)',
    'INVALID_SEQUENTIAL_INPUT',
  );
  const controlConversions = parseNonNegativeInt(
    input.controlConversions,
    'Conversões do Controle (A)',
    'INVALID_SEQUENTIAL_INPUT',
  );
  const variantVisitors = parseNonNegativeInt(
    input.variantVisitors,
    'Visitantes da Variante (B)',
    'INVALID_SEQUENTIAL_INPUT',
  );
  const variantConversions = parseNonNegativeInt(
    input.variantConversions,
    'Conversões da Variante (B)',
    'INVALID_SEQUENTIAL_INPUT',
  );

  if (controlConversions > controlVisitors) {
    throw new StatsAdvancedValidationError(
      'As conversões do Controle (A) não podem exceder o número de visitantes.',
      'INVALID_SEQUENTIAL_INPUT',
    );
  }
  if (variantConversions > variantVisitors) {
    throw new StatsAdvancedValidationError(
      'As conversões da Variante (B) não podem exceder o número de visitantes.',
      'INVALID_SEQUENTIAL_INPUT',
    );
  }

  const alpha = parseOptionalBoundedParam(
    input.alpha,
    MSPRT_DEFAULT_ALPHA,
    MSPRT_MIN_ALPHA,
    MSPRT_MAX_ALPHA,
    'O nível de significância (alpha)',
    'INVALID_SEQUENTIAL_INPUT',
  );
  const tau = parseOptionalBoundedParam(
    input.tau,
    MSPRT_DEFAULT_TAU,
    MSPRT_MIN_TAU,
    MSPRT_MAX_TAU,
    'A variância prior (tau)',
    'INVALID_SEQUENTIAL_INPUT',
  );

  if (controlVisitors < 1 || variantVisitors < 1) {
    const partialCtrlRate = controlVisitors > 0 ? (controlConversions / controlVisitors) * 100 : 0;
    const partialVarRate = variantVisitors > 0 ? (variantConversions / variantVisitors) * 100 : 0;
    return {
      controlRatePct: round(partialCtrlRate, 2),
      variantRatePct: round(partialVarRate, 2),
      absoluteLiftPct: 0,
      relativeLiftPct: 0,
      likelihoodRatio: 1,
      alwaysValidPValue: 1,
      naivePValue: 1,
      peekingTrapDetected: false,
      ciLowPct: 0,
      ciHighPct: 0,
      alpha: round(alpha, 4),
      tau: round(tau, 6),
      verdict: 'needs_data',
      verdictLabel: 'Dados insuficientes',
      verdictSummary:
        'Ainda não há visitantes em ambos os braços (Controle A e Variante B) para calcular o teste sequencial mSPRT. Aguarde a coleta inicial antes de monitorar.',
    };
  }

  const p0 = controlConversions / controlVisitors;
  const p1 = variantConversions / variantVisitors;
  const diff = p1 - p0;
  const relativeLiftPctRaw = p0 > 0 ? (diff / p0) * 100 : p1 > 0 ? 100 : 0;

  // Variância não agrupada estabilizada para evitar divisão por zero em taxas extremas (0% ou 100%).
  const v = Math.max(
    MIN_VARIANCE,
    (p0 * (1 - p0)) / controlVisitors + (p1 * (1 - p1)) / variantVisitors,
  );
  const vPlusTau = v + tau;
  const rawExpArg = (tau * diff * diff) / (2 * v * vPlusTau);
  const expArg = Math.min(MSPRT_MAX_EXP_ARG, Math.max(0, rawExpArg));
  const rawLambda = Math.sqrt(v / vPlusTau) * Math.exp(expArg);
  const lambda = Number.isFinite(rawLambda) ? rawLambda : Number.MAX_VALUE;
  const alwaysValidPValueRaw = clamp(1 / Math.max(MIN_VARIANCE, lambda), 0, 1);

  // Sequência de confiança always-valid exata (inversão de Lambda_n >= 1/alpha).
  const logTerm = Math.max(0, Math.log(1 / alpha) + 0.5 * Math.log(vPlusTau / v));
  const margin = Math.sqrt(Math.max(0, ((2 * v * vPlusTau) / tau) * logTerm));
  const ciLowPctRaw = (diff - margin) * 100;
  const ciHighPctRaw = (diff + margin) * 100;

  // Teste Z naive de horizonte fixo para diagnosticar armadilha de peeking.
  const naiveZ = diff / Math.sqrt(v);
  const naivePValueRaw = clamp(erfc(Math.abs(naiveZ) / Math.SQRT2), 0, 1);
  const peekingTrapDetected = naivePValueRaw < alpha && alwaysValidPValueRaw >= alpha;

  const controlRatePct = round(p0 * 100, 2);
  const variantRatePct = round(p1 * 100, 2);
  const absoluteLiftPct = round(diff * 100, 2);
  const relativeLiftPct = round(relativeLiftPctRaw, 2);
  const alwaysValidPValue = roundPValue(alwaysValidPValueRaw);
  const naivePValue = roundPValue(naivePValueRaw);
  const ciLowPct = round(ciLowPctRaw, 3);
  const ciHighPct = round(ciHighPctRaw, 3);
  const alphaPct = fmtPtBr(alpha * 100, 1);

  let verdict;
  let verdictLabel;
  let verdictSummary;

  if (alwaysValidPValueRaw < alpha && diff > 0) {
    verdict = 'stop_winner';
    verdictLabel = 'Parar — Variante vencedora';
    verdictSummary = `O teste sequencial mSPRT atingiu evidência always-valid com α = ${alphaPct}% (p sequencial = ${alwaysValidPValue}, razão Λ = ${roundRatio(lambda)}). A Variante B supera o Controle A em ${fmtSignedPtBr(relativeLiftPct)}% (${fmtSignedPtBr(absoluteLiftPct)} p.p.), com IC sequencial [${fmtPtBr(ciLowPct, 2)} p.p., ${fmtPtBr(ciHighPct, 2)} p.p.]. É seguro encerrar e planejar o lançamento.`;
  } else if (alwaysValidPValueRaw < alpha && diff < 0) {
    verdict = 'stop_control';
    verdictLabel = 'Parar — Controle vencedor';
    verdictSummary = `O teste sequencial mSPRT confirmou regressão da Variante B com α = ${alphaPct}% (p sequencial = ${alwaysValidPValue}, razão Λ = ${roundRatio(lambda)}). A variação é de ${fmtSignedPtBr(relativeLiftPct)}% (${fmtSignedPtBr(absoluteLiftPct)} p.p.), com IC sequencial [${fmtPtBr(ciLowPct, 2)} p.p., ${fmtPtBr(ciHighPct, 2)} p.p.]. Recomenda-se encerrar o experimento e manter o Controle A.`;
  } else {
    verdict = 'continue_collecting';
    verdictLabel = 'Continuar coletando';
    const peekingNote = peekingTrapDetected
      ? ` Atenção — armadilha de peeking detectada: o teste Z convencional apontaria significância (p naive = ${naivePValue}), mas o p-value always-valid ainda está em ${alwaysValidPValue}. Não encerre o teste prematuramente.`
      : '';
    verdictSummary = `Ainda não há evidência sequencial suficiente em α = ${alphaPct}% (p sequencial = ${alwaysValidPValue}, p naive = ${naivePValue}, razão Λ = ${roundRatio(lambda)}). O IC sequencial permanece em [${fmtPtBr(ciLowPct, 2)} p.p., ${fmtPtBr(ciHighPct, 2)} p.p.], cruzando zero. Mantenha a coleta ativa.${peekingNote}`;
  }

  return {
    controlRatePct,
    variantRatePct,
    absoluteLiftPct,
    relativeLiftPct,
    likelihoodRatio: roundRatio(lambda),
    alwaysValidPValue,
    naivePValue,
    peekingTrapDetected,
    ciLowPct,
    ciHighPct,
    alpha: round(alpha, 4),
    tau: round(tau, 6),
    verdict,
    verdictLabel,
    verdictSummary,
  };
}

function buildMultiVariantSrm(normalizedArms, totalVisitors) {
  const k = normalizedArms.length;
  const df = k - 1;

  if (totalVisitors <= 0) {
    return {
      chiSquare: 0,
      pValue: 1,
      detected: false,
      severity: 'ok',
      label: 'Aguardando tráfego',
      message: 'Ainda não há visitantes suficientes para validar a divisão de tráfego entre os braços (SRM).',
    };
  }

  let chiSquare = 0;
  for (const arm of normalizedArms) {
    const expectedCount = totalVisitors * (arm.expectedTrafficPct / 100);
    chiSquare += ((arm.visitors - expectedCount) ** 2) / expectedCount;
  }
  const pValueRaw = chiSquarePValue(chiSquare, df);
  const observedList = normalizedArms
    .map((arm) => `${arm.name}: ${fmtPtBr((arm.visitors / totalVisitors) * 100, 1)}%`)
    .join(' | ');
  const expectedList = normalizedArms
    .map((arm) => `${arm.name}: ${fmtPtBr(arm.expectedTrafficPct, 1)}%`)
    .join(' | ');

  let severity = 'ok';
  let detected = false;
  let label = 'Divisão equilibrada';
  let message = `A divisão observada (${observedList}) está alinhada ao esperado (${expectedList}; p = ${roundPValue(pValueRaw)}).`;

  if (totalVisitors < 100) {
    label = 'Volume baixo para SRM';
    message = `Ainda há menos de 100 visitantes no total (${totalVisitors}). Continue coletando tráfego para uma checagem confiável de SRM multi-braço.`;
  } else if (pValueRaw < 0.001) {
    severity = 'critical';
    detected = true;
    label = 'SRM crítico detectado';
    message = `Desequilíbrio grave de tráfego entre os braços! Observado (${observedList}) vs esperado (${expectedList}; χ² = ${fmtPtBr(chiSquare, 2)}, p = ${roundPValue(pValueRaw)}). Audite o sorteio, redirecionamentos e telemetria antes de tomar decisão.`;
  } else if (pValueRaw < 0.01) {
    severity = 'warning';
    detected = false;
    label = 'Atenção à divisão de tráfego';
    message = `Leve desvio na divisão observada (${observedList}) frente ao esperado (${expectedList}; χ² = ${fmtPtBr(chiSquare, 2)}, p = ${roundPValue(pValueRaw)}). Monitore a estabilidade da coleta.`;
  }

  return {
    chiSquare: round(chiSquare, 3),
    pValue: roundPValue(pValueRaw),
    detected,
    severity,
    label,
    message,
  };
}

function computeMultiArmBayesianProbs(normalizedArms, samples = BAYESIAN_SAMPLES) {
  const rng = createMulberry32(BAYESIAN_FIXED_SEED);
  const nextNormal = createStandardNormalSampler(rng);
  const k = normalizedArms.length;
  const wins = new Array(k).fill(0);

  const priors = normalizedArms.map((arm) => ({
    alpha: arm.conversions + 1,
    beta: Math.max(0, arm.visitors - arm.conversions) + 1,
  }));

  for (let s = 0; s < samples; s += 1) {
    let bestIdx = 0;
    let bestDraw = -Infinity;
    for (let i = 0; i < k; i += 1) {
      const draw = sampleBeta(priors[i].alpha, priors[i].beta, rng, nextNormal);
      if (draw > bestDraw) {
        bestDraw = draw;
        bestIdx = i;
      }
    }
    wins[bestIdx] += 1;
  }

  return wins.map((count) => round((count / samples) * 100, 2));
}

/**
 * Análise multi-variante (A/B/C/n) para 2 a 5 braços com:
 * - Teste Omnibus Qui-quadrado (2×k)
 * - SRM multi-braço (Pearson)
 * - Comparações par-a-par contra o Controle (índice 0)
 * - Correção Holm-Bonferroni (FWER step-down) e Benjamini-Hochberg (FDR step-up)
 * - Probabilidade Bayesiana determinística P(melhor braço) via Mulberry32 + Marsaglia-Tsang.
 */
export function evaluateMultiVariant(input = {}) {
  assertPlainObject(input, 'Payload inválido para análise multi-variante.', 'INVALID_MULTIVARIANT_INPUT');

  const rawVariants = input.variants;
  if (!Array.isArray(rawVariants)) {
    throw new StatsAdvancedValidationError(
      'O campo variants deve ser um array contendo de 2 a 5 braços.',
      'INVALID_MULTIVARIANT_INPUT',
    );
  }
  if (rawVariants.length < MULTIVARIANT_MIN_ARMS || rawVariants.length > MULTIVARIANT_MAX_ARMS) {
    throw new StatsAdvancedValidationError(
      `Informe entre ${MULTIVARIANT_MIN_ARMS} e ${MULTIVARIANT_MAX_ARMS} braços para a análise multi-variante (recebido: ${rawVariants.length}).`,
      'INVALID_VARIANTS_COUNT',
    );
  }

  const alpha = toFiniteNumber(input.alpha, 0.05);
  if (!Number.isFinite(alpha) || alpha <= 0.0001 || alpha >= 0.5) {
    throw new StatsAdvancedValidationError(
      'O nível de significância (alpha) deve estar entre 0,0001 e 0,5.',
      'INVALID_MULTIVARIANT_INPUT',
    );
  }

  const seenIds = new Set();
  const parsedArms = rawVariants.map((raw, idx) => {
    assertPlainObject(
      raw,
      `O braço na posição ${idx + 1} deve ser um objeto válido.`,
      'INVALID_MULTIVARIANT_INPUT',
    );

    const id =
      raw.id !== undefined && raw.id !== null && String(raw.id).trim() !== ''
        ? String(raw.id).trim()
        : idx === 0
          ? 'control'
          : `variant_${idx}`;
    if (seenIds.has(id)) {
      throw new StatsAdvancedValidationError(
        `Identificador de braço duplicado: "${id}". Cada braço deve ter um id único.`,
        'INVALID_MULTIVARIANT_INPUT',
      );
    }
    seenIds.add(id);

    const name =
      raw.name !== undefined && raw.name !== null && String(raw.name).trim() !== ''
        ? String(raw.name).trim()
        : idx === 0
          ? 'Controle'
          : `Variante ${String.fromCharCode(65 + idx)}`;

    const visitors = parseNonNegativeInt(
      raw.visitors,
      `Visitantes de "${name}"`,
      'INVALID_MULTIVARIANT_INPUT',
    );
    const conversions = parseNonNegativeInt(
      raw.conversions,
      `Conversões de "${name}"`,
      'INVALID_MULTIVARIANT_INPUT',
    );
    if (conversions > visitors) {
      throw new StatsAdvancedValidationError(
        `As conversões de "${name}" (${conversions}) não podem exceder os visitantes (${visitors}).`,
        'INVALID_MULTIVARIANT_INPUT',
      );
    }

    const hasExpected =
      raw.expectedTrafficPct !== undefined &&
      raw.expectedTrafficPct !== null &&
      raw.expectedTrafficPct !== '';
    let expectedTrafficRaw = null;
    if (hasExpected) {
      expectedTrafficRaw = toFiniteNumber(raw.expectedTrafficPct);
      if (!Number.isFinite(expectedTrafficRaw) || expectedTrafficRaw <= 0) {
        throw new StatsAdvancedValidationError(
          `O tráfego esperado (expectedTrafficPct) de "${name}" deve ser um número maior que zero.`,
          'INVALID_MULTIVARIANT_INPUT',
        );
      }
    }

    return {
      id,
      name,
      isControl: idx === 0,
      visitors,
      conversions,
      expectedTrafficRaw,
    };
  });

  const expectedCountProvided = parsedArms.filter((arm) => arm.expectedTrafficRaw !== null).length;
  if (expectedCountProvided > 0 && expectedCountProvided < parsedArms.length) {
    throw new StatsAdvancedValidationError(
      'Informe expectedTrafficPct para todos os braços ou deixe em branco para split uniforme.',
      'INVALID_MULTIVARIANT_INPUT',
    );
  }

  const totalExpectedWeight =
    expectedCountProvided === parsedArms.length
      ? parsedArms.reduce((acc, arm) => acc + arm.expectedTrafficRaw, 0)
      : 0;

  const normalizedArms = parsedArms.map((arm) => ({
    ...arm,
    expectedTrafficPct:
      totalExpectedWeight > 0
        ? (arm.expectedTrafficRaw / totalExpectedWeight) * 100
        : 100 / parsedArms.length,
  }));

  const totalVisitors = normalizedArms.reduce((acc, arm) => acc + arm.visitors, 0);
  const totalConversions = normalizedArms.reduce((acc, arm) => acc + arm.conversions, 0);
  const totalNonConversions = totalVisitors - totalConversions;

  // Teste Omnibus Qui-quadrado (tabela 2×k de conversões vs não-conversões).
  const activeArms = normalizedArms.filter((arm) => arm.visitors > 0);
  let omnibusChiSquareRaw = 0;
  let omnibusPValueRaw = 1;
  if (activeArms.length >= 2 && totalConversions > 0 && totalNonConversions > 0) {
    const activeTotalVis = activeArms.reduce((acc, arm) => acc + arm.visitors, 0);
    const activeTotalConv = activeArms.reduce((acc, arm) => acc + arm.conversions, 0);
    const activeTotalNonConv = activeTotalVis - activeTotalConv;
    if (activeTotalConv > 0 && activeTotalNonConv > 0) {
      for (const arm of activeArms) {
        const expConv = arm.visitors * (activeTotalConv / activeTotalVis);
        const expNonConv = arm.visitors * (activeTotalNonConv / activeTotalVis);
        const obsNonConv = arm.visitors - arm.conversions;
        omnibusChiSquareRaw +=
          ((arm.conversions - expConv) ** 2) / expConv +
          ((obsNonConv - expNonConv) ** 2) / expNonConv;
      }
      omnibusPValueRaw = chiSquarePValue(omnibusChiSquareRaw, activeArms.length - 1);
    }
  }
  const omnibusSignificant = omnibusPValueRaw < alpha;

  const srm = buildMultiVariantSrm(normalizedArms, totalVisitors);
  const probBestList = computeMultiArmBayesianProbs(normalizedArms, BAYESIAN_SAMPLES);

  // Comparações par-a-par contra o Controle (índice 0).
  const control = normalizedArms[0];
  const controlRate = control.visitors > 0 ? control.conversions / control.visitors : 0;

  const pairwise = normalizedArms.map((arm, idx) => {
    const rate = arm.visitors > 0 ? arm.conversions / arm.visitors : 0;
    if (idx === 0) {
      return {
        rate,
        absoluteLiftPct: 0,
        relativeLiftPct: 0,
        zScore: 0,
        rawPValue: 1,
      };
    }

    if (
      control.visitors === 0 ||
      arm.visitors === 0 ||
      (control.conversions === 0 && arm.conversions === 0)
    ) {
      return {
        rate,
        absoluteLiftPct: 0,
        relativeLiftPct: 0,
        zScore: 0,
        rawPValue: 1,
      };
    }

    const diff = rate - controlRate;
    const pPool = (control.conversions + arm.conversions) / (control.visitors + arm.visitors);
    const sePooled = Math.sqrt(
      pPool * (1 - pPool) * (1 / control.visitors + 1 / arm.visitors),
    );
    const zScore = sePooled > 0 ? diff / sePooled : 0;
    const rawPValue = sePooled > 0 ? clamp(erfc(Math.abs(zScore) / Math.SQRT2), 0, 1) : 1;
    const relativeLiftPct = controlRate > 0 ? (diff / controlRate) * 100 : rate > 0 ? 100 : 0;

    return {
      rate,
      absoluteLiftPct: diff * 100,
      relativeLiftPct,
      zScore,
      rawPValue,
    };
  });

  // Ajustes múltiplos sobre os m = k - 1 braços desafiantes.
  const variantIndices = [];
  for (let i = 1; i < normalizedArms.length; i += 1) {
    variantIndices.push(i);
  }
  const m = variantIndices.length;
  const sortedOrder = [...variantIndices].sort((a, b) => {
    const diff = pairwise[a].rawPValue - pairwise[b].rawPValue;
    return diff !== 0 ? diff : a - b;
  });

  const pHolmRaw = new Array(normalizedArms.length).fill(1);
  let prevMax = 0;
  for (let rank = 0; rank < m; rank += 1) {
    const idx = sortedOrder[rank];
    const adjusted = Math.min(1, Math.max(prevMax, pairwise[idx].rawPValue * (m - rank)));
    pHolmRaw[idx] = adjusted;
    prevMax = adjusted;
  }

  const qFdrRaw = new Array(normalizedArms.length).fill(1);
  let prevMin = 1;
  for (let rank = m - 1; rank >= 0; rank -= 1) {
    const idx = sortedOrder[rank];
    const adjusted = Math.min(1, Math.min(prevMin, (pairwise[idx].rawPValue * m) / (rank + 1)));
    qFdrRaw[idx] = adjusted;
    prevMin = adjusted;
  }

  const arms = normalizedArms.map((arm, idx) => {
    const pw = pairwise[idx];
    const observedTrafficPct = totalVisitors > 0 ? (arm.visitors / totalVisitors) * 100 : 0;
    const significantHolm = idx > 0 && pHolmRaw[idx] < alpha;
    const significantFdr = idx > 0 && qFdrRaw[idx] < alpha;

    return {
      id: arm.id,
      name: arm.name,
      isControl: arm.isControl,
      visitors: arm.visitors,
      conversions: arm.conversions,
      ratePct: round(pw.rate * 100, 2),
      expectedTrafficPct: round(arm.expectedTrafficPct, 2),
      observedTrafficPct: round(observedTrafficPct, 2),
      absoluteLiftPct: round(pw.absoluteLiftPct, 2),
      relativeLiftPct: round(pw.relativeLiftPct, 2),
      zScore: round(pw.zScore, 3),
      rawPValue: roundPValue(pw.rawPValue),
      pHolm: idx === 0 ? 1 : roundPValue(pHolmRaw[idx]),
      qFdr: idx === 0 ? 1 : roundPValue(qFdrRaw[idx]),
      probBestPct: probBestList[idx],
      significantHolm,
      significantFdr,
    };
  });

  // Seleciona vencedora apenas entre variantes com ganho positivo significativo após Holm-Bonferroni.
  const winningCandidates = arms
    .filter((arm) => !arm.isControl && arm.significantHolm && arm.ratePct > arms[0].ratePct)
    .sort((a, b) => {
      if (b.ratePct !== a.ratePct) return b.ratePct - a.ratePct;
      if (b.probBestPct !== a.probBestPct) return b.probBestPct - a.probBestPct;
      return a.pHolm - b.pHolm;
    });
  const winnerArm = winningCandidates.length > 0 ? winningCandidates[0] : null;
  const winnerVariantId = winnerArm ? winnerArm.id : null;

  const leaderByBayes = [...arms].sort((a, b) => b.probBestPct - a.probBestPct)[0];
  const fdrOnlyCount = arms.filter(
    (arm) => !arm.isControl && arm.significantFdr && !arm.significantHolm && arm.relativeLiftPct > 0,
  ).length;
  const srmWarning = srm.detected
    ? ' Alerta crítico de SRM: audite a distribuição de tráfego antes de promover qualquer braço.'
    : '';

  let summary;
  if (totalVisitors === 0) {
    summary =
      'Ainda não há visitantes registrados nos braços do experimento. Inicie a coleta para calcular o teste omnibus e as correções múltiplas.';
  } else if (winnerArm) {
    const omnibusClause = omnibusSignificant
      ? `O teste omnibus identificou diferença global entre os ${arms.length} braços (p = ${roundPValue(omnibusPValueRaw)}).`
      : `Embora o teste omnibus não tenha atingido significância global isolada (p = ${roundPValue(omnibusPValueRaw)}),`;
    summary = `${omnibusClause} Após correção conservadora de Holm-Bonferroni (α = ${fmtPtBr(alpha * 100, 1)}%), "${winnerArm.name}" é a vencedora frente ao Controle ("${arms[0].name}"), com lift relativo de ${fmtSignedPtBr(winnerArm.relativeLiftPct)}% (p Holm = ${winnerArm.pHolm}, P(melhor) = ${fmtPtBr(winnerArm.probBestPct)}%).${srmWarning}`;
  } else if (fdrOnlyCount > 0) {
    summary = `Nenhuma variante superou o critério conservador de Holm-Bonferroni (α = ${fmtPtBr(alpha * 100, 1)}%), mas ${fdrOnlyCount} variante(s) mostraram sinal positivo controlado por FDR (Benjamini-Hochberg). No critério Bayesiano, "${leaderByBayes.name}" lidera com ${fmtPtBr(leaderByBayes.probBestPct)}% de probabilidade de ser a melhor. Recomenda-se validar com mais amostra antes do rollout definitivo.${srmWarning}`;
  } else if (omnibusSignificant) {
    summary = `O teste omnibus detectou heterogeneidade entre os braços (p = ${roundPValue(omnibusPValueRaw)}), porém nenhuma variante obteve vitória positiva após Holm-Bonferroni frente ao Controle ("${arms[0].name}"). "${leaderByBayes.name}" lidera no Bayesiano (${fmtPtBr(leaderByBayes.probBestPct)}%). Revise se a diferença decorre de queda de uma variante ou mantenha a coleta.${srmWarning}`;
  } else {
    summary = `Não há diferença estatisticamente significativa entre os ${arms.length} braços no teste omnibus (p = ${roundPValue(omnibusPValueRaw)}). Pelo critério Bayesiano, "${leaderByBayes.name}" apresenta maior chance atual de ser a melhor (${fmtPtBr(leaderByBayes.probBestPct)}%). Mantenha o experimento ativo ou concentre tráfego em hipóteses com maior impacto esperado.${srmWarning}`;
  }

  return {
    controlId: control.id,
    totalVisitors,
    totalConversions,
    alpha: round(alpha, 4),
    omnibusChiSquare: round(omnibusChiSquareRaw, 3),
    omnibusPValue: roundPValue(omnibusPValueRaw),
    omnibusSignificant,
    srm,
    arms,
    winnerVariantId,
    summary,
  };
}

/**
 * Matriz de Decisão Executiva combinando métrica primária e 1 a 4 métricas de proteção (guardrails).
 * Retorna decisão acionável: 'ship' | 'iterate' | 'rollback' | 'wait'.
 */
export function evaluateGuardrailMatrix(input = {}) {
  assertPlainObject(input, 'Payload inválido para matriz de guardrails.', 'INVALID_GUARDRAIL_INPUT');

  const primary = input.primary;
  assertPlainObject(
    primary,
    'Informe o objeto primary com a métrica principal do experimento.',
    'INVALID_GUARDRAIL_INPUT',
  );

  const primaryName =
    primary.name !== undefined && primary.name !== null && String(primary.name).trim() !== ''
      ? String(primary.name).trim()
      : 'Métrica primária';

  const controlRatePct = toFiniteNumber(primary.controlRatePct);
  const variantRatePct = toFiniteNumber(primary.variantRatePct);
  const primaryPValue = toFiniteNumber(primary.pValue);
  const minDesiredLiftPct =
    primary.minDesiredLiftPct === undefined ||
    primary.minDesiredLiftPct === null ||
    primary.minDesiredLiftPct === ''
      ? 0
      : toFiniteNumber(primary.minDesiredLiftPct);

  if (!Number.isFinite(controlRatePct) || controlRatePct < 0 || controlRatePct > 100) {
    throw new StatsAdvancedValidationError(
      'primary.controlRatePct deve estar entre 0% e 100%.',
      'INVALID_GUARDRAIL_INPUT',
    );
  }
  if (!Number.isFinite(variantRatePct) || variantRatePct < 0 || variantRatePct > 100) {
    throw new StatsAdvancedValidationError(
      'primary.variantRatePct deve estar entre 0% e 100%.',
      'INVALID_GUARDRAIL_INPUT',
    );
  }
  if (!Number.isFinite(primaryPValue) || primaryPValue < 0 || primaryPValue > 1) {
    throw new StatsAdvancedValidationError(
      'primary.pValue deve estar entre 0 e 1.',
      'INVALID_GUARDRAIL_INPUT',
    );
  }
  if (!Number.isFinite(minDesiredLiftPct) || minDesiredLiftPct < 0) {
    throw new StatsAdvancedValidationError(
      'primary.minDesiredLiftPct deve ser um número maior ou igual a zero.',
      'INVALID_GUARDRAIL_INPUT',
    );
  }
  if (primary.isSignificant !== undefined && typeof primary.isSignificant !== 'boolean') {
    throw new StatsAdvancedValidationError(
      'primary.isSignificant, quando informado, deve ser booleano.',
      'INVALID_GUARDRAIL_INPUT',
    );
  }

  const rawGuardrails = input.guardrails;
  if (!Array.isArray(rawGuardrails)) {
    throw new StatsAdvancedValidationError(
      'O campo guardrails deve ser um array contendo de 1 a 4 métricas de proteção.',
      'INVALID_GUARDRAIL_INPUT',
    );
  }
  if (rawGuardrails.length < GUARDRAIL_MIN_ITEMS || rawGuardrails.length > GUARDRAIL_MAX_ITEMS) {
    throw new StatsAdvancedValidationError(
      `Informe entre ${GUARDRAIL_MIN_ITEMS} e ${GUARDRAIL_MAX_ITEMS} guardrails (recebido: ${rawGuardrails.length}).`,
      'INVALID_GUARDRAILS_COUNT',
    );
  }

  const evaluatedGuardrails = rawGuardrails.map((item, idx) => {
    assertPlainObject(
      item,
      `O guardrail na posição ${idx + 1} deve ser um objeto válido.`,
      'INVALID_GUARDRAIL_INPUT',
    );

    const id =
      item.id !== undefined && item.id !== null && String(item.id).trim() !== ''
        ? String(item.id).trim()
        : `guardrail_${idx + 1}`;
    const name =
      item.name !== undefined && item.name !== null && String(item.name).trim() !== ''
        ? String(item.name).trim()
        : '';
    if (!name) {
      throw new StatsAdvancedValidationError(
        `O guardrail na posição ${idx + 1} precisa de um nome (name).`,
        'INVALID_GUARDRAIL_INPUT',
      );
    }

    const unit =
      item.unit !== undefined && item.unit !== null ? String(item.unit).trim() : '';
    const controlValue = toFiniteNumber(item.controlValue);
    const variantValue = toFiniteNumber(item.variantValue);
    const maxAllowedDegradationPct = toFiniteNumber(item.maxAllowedDegradationPct);
    const direction = item.direction;

    if (!Number.isFinite(controlValue) || !Number.isFinite(variantValue)) {
      throw new StatsAdvancedValidationError(
        `Os valores de controle e variante do guardrail "${name}" devem ser numéricos.`,
        'INVALID_GUARDRAIL_INPUT',
      );
    }
    if (direction !== 'higher_is_better' && direction !== 'lower_is_better') {
      throw new StatsAdvancedValidationError(
        `A direção (direction) do guardrail "${name}" deve ser "higher_is_better" ou "lower_is_better".`,
        'INVALID_GUARDRAIL_INPUT',
      );
    }
    if (!Number.isFinite(maxAllowedDegradationPct) || maxAllowedDegradationPct < 0) {
      throw new StatsAdvancedValidationError(
        `maxAllowedDegradationPct do guardrail "${name}" deve ser maior ou igual a zero.`,
        'INVALID_GUARDRAIL_INPUT',
      );
    }

    let guardrailPValue = null;
    if (item.pValue !== undefined && item.pValue !== null && item.pValue !== '') {
      const parsedP = toFiniteNumber(item.pValue);
      if (!Number.isFinite(parsedP) || parsedP < 0 || parsedP > 1) {
        throw new StatsAdvancedValidationError(
          `pValue do guardrail "${name}" deve estar entre 0 e 1.`,
          'INVALID_GUARDRAIL_INPUT',
        );
      }
      guardrailPValue = parsedP;
    }

    const deltaAbsRaw = variantValue - controlValue;
    const deltaRelPctRaw =
      controlValue !== 0
        ? (deltaAbsRaw / Math.abs(controlValue)) * 100
        : variantValue === 0
          ? 0
          : variantValue > 0
            ? 100
            : -100;

    const degradationPctRaw =
      direction === 'higher_is_better'
        ? Math.max(0, -deltaRelPctRaw)
        : Math.max(0, deltaRelPctRaw);

    const hasSignificantP = guardrailPValue !== null && guardrailPValue < 0.05;
    let status = 'ok';
    let statusLabel = 'Dentro do limite';
    if (
      degradationPctRaw > maxAllowedDegradationPct ||
      (degradationPctRaw > 0 && degradationPctRaw >= maxAllowedDegradationPct && hasSignificantP)
    ) {
      status = 'violated';
      statusLabel = 'Violado';
    } else if (degradationPctRaw > 0 && degradationPctRaw >= maxAllowedDegradationPct * 0.6) {
      status = 'warning';
      statusLabel = 'Atenção';
    }

    const unitSuffix = unit ? ` ${unit}` : '';
    const directionText = direction === 'higher_is_better' ? 'maior é melhor' : 'menor é melhor';
    let message;
    if (status === 'violated') {
      message = `"${name}" (${directionText}) degradou ${fmtPtBr(degradationPctRaw, 2)}%, ultrapassando o teto tolerado de ${fmtPtBr(maxAllowedDegradationPct, 2)}% (Controle: ${fmtPtBr(controlValue, 2)}${unitSuffix} → Variante: ${fmtPtBr(variantValue, 2)}${unitSuffix}).`;
    } else if (status === 'warning') {
      message = `"${name}" (${directionText}) recuou ${fmtPtBr(degradationPctRaw, 2)}%, próximo ao limite de ${fmtPtBr(maxAllowedDegradationPct, 2)}% (≥ 60% da tolerância). Monitore antes de escalar.`;
    } else if (degradationPctRaw > 0) {
      message = `"${name}" (${directionText}) teve pequena variação desfavorável de ${fmtPtBr(degradationPctRaw, 2)}%, ainda abaixo do teto de ${fmtPtBr(maxAllowedDegradationPct, 2)}%.`;
    } else {
      message = `"${name}" (${directionText}) permaneceu estável ou melhorou (${fmtSignedPtBr(deltaRelPctRaw, 2)}%).`;
    }

    return {
      id,
      name,
      unit,
      direction,
      controlValue: round(controlValue, 4),
      variantValue: round(variantValue, 4),
      deltaAbs: round(deltaAbsRaw, 4),
      deltaRelPct: round(deltaRelPctRaw, 2),
      degradationPct: round(degradationPctRaw, 2),
      maxAllowedDegradationPct: round(maxAllowedDegradationPct, 2),
      pValue: guardrailPValue === null ? null : roundPValue(guardrailPValue),
      status,
      statusLabel,
      message,
    };
  });

  const primaryAbsDiffPpRaw = variantRatePct - controlRatePct;
  const primaryLiftRelPctRaw =
    controlRatePct > 0
      ? ((variantRatePct - controlRatePct) / controlRatePct) * 100
      : variantRatePct > 0
        ? 100
        : 0;
  const primarySig = primaryPValue < 0.05 || primary.isSignificant === true;
  const meetsMinDesiredLift = primaryLiftRelPctRaw >= minDesiredLiftPct;

  const violatedGuardrails = evaluatedGuardrails.filter((g) => g.status === 'violated');
  const warningGuardrails = evaluatedGuardrails.filter((g) => g.status === 'warning');
  const hasViolated = violatedGuardrails.length > 0;
  const hasWarning = warningGuardrails.length > 0;

  let decision;
  let decisionLabel;
  let headline;
  let rationale;
  let nextActions;

  if (hasViolated || (primaryLiftRelPctRaw < 0 && primarySig)) {
    decision = 'rollback';
    decisionLabel = 'Reverter';
    if (hasViolated) {
      const names = violatedGuardrails.map((g) => g.name).join(', ');
      headline = `Reverter imediatamente: guardrail violado (${names})`;
      rationale = `Mesmo considerando o efeito de ${fmtSignedPtBr(primaryLiftRelPctRaw, 2)}% em "${primaryName}", a variante violou ${violatedGuardrails.length} métrica(s) de proteção (${names}), expondo o negócio a risco operacional ou financeiro acima da tolerância.`;
      nextActions = [
        'Interrompa a exposição da variante e reverta o tráfego para o Controle.',
        `Investigue a causa raiz da degradação em: ${names}.`,
        'Ajuste a hipótese ou isole o trecho de UX/engenharia que afetou os guardrails antes de retestar.',
      ];
    } else {
      headline = `Reverter: queda significativa em "${primaryName}"`;
      rationale = `A métrica primária "${primaryName}" caiu ${fmtSignedPtBr(primaryLiftRelPctRaw, 2)}% (${fmtSignedPtBr(primaryAbsDiffPpRaw, 2)} p.p.) com significância estatística (p = ${roundPValue(primaryPValue)}).`;
      nextActions = [
        'Mantenha o Controle ativo e encerre a variante perdedora.',
        'Documente os aprendizados e hipóteses descartadas no repositório de experimentos.',
        'Priorize nova rodada de descoberta qualitativa/quantitativa antes de propor alternativa.',
      ];
    }
  } else if (primaryLiftRelPctRaw > 0 && primarySig && (hasWarning || !meetsMinDesiredLift)) {
    decision = 'iterate';
    decisionLabel = 'Iterar';
    if (hasWarning) {
      const names = warningGuardrails.map((g) => g.name).join(', ');
      headline = `Iterar com cautela: ganho primário com alerta em guardrail (${names})`;
      rationale = `"${primaryName}" subiu ${fmtSignedPtBr(primaryLiftRelPctRaw, 2)}% de forma significativa (p = ${roundPValue(primaryPValue)}), mas ${warningGuardrails.length} guardrail(s) (${names}) entraram em zona de atenção (≥ 60% do limite tolerado).`;
      nextActions = [
        `Faça uma iteração direcionada para proteger ${names} sem abrir mão do ganho de conversão.`,
        'Considere rollout gradual controlado (ex.: 10% → 25%) apenas se o impacto líquido financeiro for positivo.',
        'Reexecute o experimento validando recuperação dos guardrails em alerta.',
      ];
    } else {
      headline = `Iterar: ganho significativo abaixo da meta mínima de +${fmtPtBr(minDesiredLiftPct, 2)}%`;
      rationale = `"${primaryName}" apresentou melhora significativa de ${fmtSignedPtBr(primaryLiftRelPctRaw, 2)}% (p = ${roundPValue(primaryPValue)}), mas abaixo do lift mínimo desejado de +${fmtPtBr(minDesiredLiftPct, 2)}% para justificar o esforço de lançamento.`;
      nextActions = [
        'Avalie se o custo de manutenção e rollout compensa um ganho abaixo da meta definida.',
        'Combine este aprendizado com uma mudança de maior alavancagem para atingir o lift alvo.',
        'Registre a descoberta positiva como base para a próxima hipótese.',
      ];
    }
  } else if (primaryLiftRelPctRaw > 0 && primarySig && meetsMinDesiredLift && !hasWarning) {
    decision = 'ship';
    decisionLabel = 'Lançar';
    headline = `Lançar variante: ganho confirmado em "${primaryName}" e guardrails saudáveis`;
    rationale = `"${primaryName}" avançou ${fmtSignedPtBr(primaryLiftRelPctRaw, 2)}% (${fmtSignedPtBr(primaryAbsDiffPpRaw, 2)} p.p., p = ${roundPValue(primaryPValue)}), atingindo a meta mínima (+${fmtPtBr(minDesiredLiftPct, 2)}%), com todos os ${evaluatedGuardrails.length} guardrails dentro dos limites seguros.`;
    nextActions = [
      'Aprovar rollout progressivo para 100% da base (ex.: 25% → 50% → 100%).',
      'Monitorar os guardrails nas primeiras 2 semanas pós-lançamento para confirmar estabilidade.',
      'Arquivar o resultado no histórico de crescimento e compartilhar os aprendizados com o time.',
    ];
  } else {
    decision = 'wait';
    decisionLabel = 'Aguardar';
    const warningNote = hasWarning
      ? ` Atenção: ${warningGuardrails.map((g) => g.name).join(', ')} já está(ão) em faixa de alerta.`
      : '';
    const liftNote =
      primaryLiftRelPctRaw > 0 && !meetsMinDesiredLift
        ? ` A estimativa pontual atual (${fmtSignedPtBr(primaryLiftRelPctRaw, 2)}%) ainda está abaixo da meta de +${fmtPtBr(minDesiredLiftPct, 2)}%, mas sem significância definitiva.`
        : '';
    headline = `Aguardar mais dados em "${primaryName}"`;
    rationale = `A métrica primária "${primaryName}" ainda não atingiu significância estatística (p = ${roundPValue(primaryPValue)}, lift atual ${fmtSignedPtBr(primaryLiftRelPctRaw, 2)}%), e nenhum guardrail foi violado.${liftNote}${warningNote}`;
    nextActions = [
      'Mantenha o experimento em execução até atingir o tamanho amostral ou a janela planejada.',
      'Evite encerrar precocemente com base em oscilações pontuais (peeking).',
      hasWarning
        ? `Acompanhe diariamente a evolução de: ${warningGuardrails.map((g) => g.name).join(', ')}.`
        : 'Revise a integridade da coleta (SRM e disparo de eventos) durante o período de espera.',
    ];
  }

  return {
    decision,
    decisionLabel,
    headline,
    rationale,
    primarySummary: {
      name: primaryName,
      controlRatePct: round(controlRatePct, 2),
      variantRatePct: round(variantRatePct, 2),
      absoluteDiffPp: round(primaryAbsDiffPpRaw, 2),
      relativeLiftPct: round(primaryLiftRelPctRaw, 2),
      pValue: roundPValue(primaryPValue),
      isSignificant: primarySig,
      minDesiredLiftPct: round(minDesiredLiftPct, 2),
      meetsMinDesiredLift,
    },
    evaluatedGuardrails,
    nextActions,
  };
}
