import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  AbSampleSizeResult,
  AbSignificanceResult,
  MdeSensitivityRow,
  PosteriorCurve,
  PosteriorCurvePoint,
  SrmCheckResult,
} from '../types/growth';

import {
  IntegrationRequiredCard,
  IntegrationSourceBadge,
  type DataSourceMode,
} from './IntegrationGateBanner';

export interface AbCalculatorProps {
  initialDailyVisitors: number;
  initialBaselineRatePct: number;
  initialControlVisitors?: number;
  initialControlConversions?: number;
  initialVariantVisitors?: number;
  initialVariantConversions?: number;
  initialMdeRelativePct?: number;
  dataSourceMode?: DataSourceMode;
  onOpenIntegrations?: () => void;
  onUseSampleSize?: (samplePerVariant: number, estimatedDays: number) => void;
}

type CalculatorTab = 'sample' | 'results';

/** Normal standard CDF approximation (Abramowitz & Stegun 7.1.26). */
function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf =
    1 -
    (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) *
      Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

/** Inverse standard normal CDF approximation (Acklam). */
function normInv(p: number): number {
  const clamped = Math.min(0.999999, Math.max(0.000001, p));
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

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
        q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

function calcSampleForMde(
  baselineRatePct: number,
  mdeRelativePct: number,
  alpha: number,
  power: number,
  variants: number,
  dailyVisitors: number
): MdeSensitivityRow {
  const p1 = Math.min(0.95, Math.max(0.0005, baselineRatePct / 100));
  const safeMde = Math.max(1, mdeRelativePct);
  const p2 = Math.min(0.99, p1 * (1 + safeMde / 100));
  const pBar = (p1 + p2) / 2;
  const zAlpha = normInv(1 - alpha / 2);
  const zBeta = normInv(power);
  const diff = Math.max(0.0001, Math.abs(p2 - p1));
  const numerator = Math.pow(
    zAlpha * Math.sqrt(2 * pBar * (1 - pBar)) +
      zBeta * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)),
    2
  );
  const samplePerVariant = Math.max(10, Math.ceil(numerator / (diff * diff)));
  const totalSample = samplePerVariant * variants;
  const estimatedDays = Math.max(
    1,
    Math.ceil(totalSample / Math.max(1, dailyVisitors))
  );

  return {
    mdeRelativePct: safeMde,
    targetRatePct: Number((p2 * 100).toFixed(2)),
    samplePerVariant,
    totalSample,
    estimatedDays,
  };
}

function computeLocalSampleSize(params: {
  dailyVisitors: number;
  baselineRatePct: number;
  mdeRelativePct: number;
  confidenceLevelPct: number;
  powerPct: number;
  variants: number;
}): AbSampleSizeResult {
  const dailyVisitors = Math.max(1, Math.round(params.dailyVisitors || 1));
  const baselineRatePct = Math.min(95, Math.max(0.1, params.baselineRatePct || 0.1));
  const mdeRelativePct = Math.min(200, Math.max(1, params.mdeRelativePct || 1));
  const alpha = Math.max(0.005, Math.min(0.2, 1 - params.confidenceLevelPct / 100));
  const power = Math.max(0.5, Math.min(0.99, params.powerPct / 100));
  const variants = Math.max(2, Math.min(4, Math.round(params.variants || 2)));

  const current = calcSampleForMde(
    baselineRatePct,
    mdeRelativePct,
    alpha,
    power,
    variants,
    dailyVisitors
  );

  const presetMdes = [5, 10, 15, 20, 25, 30, 40];
  const uniqueMdes = Array.from(new Set([...presetMdes, mdeRelativePct])).sort(
    (a, b) => a - b
  );
  const sensitivity = uniqueMdes.map((mde) =>
    calcSampleForMde(baselineRatePct, mde, alpha, power, variants, dailyVisitors)
  );

  return {
    baselineRatePct,
    mdeRelativePct,
    targetRatePct: current.targetRatePct,
    alpha: Number(alpha.toFixed(4)),
    power: Number(power.toFixed(2)),
    variants,
    samplePerVariant: current.samplePerVariant,
    totalSample: current.totalSample,
    dailyVisitors,
    estimatedDays: current.estimatedDays,
    sensitivity,
  };
}

const BAYESIAN_SAMPLES = 4000;
const BAYESIAN_FIXED_SEED = 0x54524b54; // "TRKT" — seed determinístico
const POSTERIOR_POINTS = 48;

function roundValue(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** PRNG determinístico Mulberry32 (alinhado ao motor estatístico). */
function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createStandardNormalSampler(rng: () => number): () => number {
  let spare: number | null = null;
  return () => {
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

function sampleGamma(
  shape: number,
  rng: () => number,
  nextNormal: () => number
): number {
  if (shape <= 0) return 0;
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
    let x = 0;
    let v = 0;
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

function sampleBeta(
  alpha: number,
  beta: number,
  rng: () => number,
  nextNormal: () => number
): number {
  const x = sampleGamma(alpha, rng, nextNormal);
  const y = sampleGamma(beta, rng, nextNormal);
  const total = x + y;
  return total > 0 ? x / total : 0.5;
}

/** Aproximação de Lanczos para ln(Gamma(z)). */
function logGamma(z: number): number {
  const g = 7;
  const p = [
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
    return (
      Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z)
    );
  }
  const x = z - 1;
  let acc = p[0];
  for (let i = 1; i < g + 2; i += 1) {
    acc += p[i] / (x + i);
  }
  const t = x + g + 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(acc)
  );
}

function betaPdf(p: number, alpha: number, beta: number): number {
  const safeP = Math.min(0.999999, Math.max(0.000001, p));
  const logNorm = logGamma(alpha) + logGamma(beta) - logGamma(alpha + beta);
  const logDensity =
    (alpha - 1) * Math.log(safeP) +
    (beta - 1) * Math.log(1 - safeP) -
    logNorm;
  return Math.exp(Math.min(50, Math.max(-700, logDensity)));
}

function computePosteriorCurve(
  alphaA: number,
  betaA: number,
  alphaB: number,
  betaB: number
): PosteriorCurve {
  const sumA = alphaA + betaA;
  const sumB = alphaB + betaB;
  const muA = alphaA / sumA;
  const muB = alphaB / sumB;
  const sdA = Math.sqrt((alphaA * betaA) / (sumA * sumA * (sumA + 1)));
  const sdB = Math.sqrt((alphaB * betaB) / (sumB * sumB * (sumB + 1)));

  let minRate = Math.max(0.0001, Math.min(muA - 3.6 * sdA, muB - 3.6 * sdB));
  let maxRate = Math.min(0.9999, Math.max(muA + 3.6 * sdA, muB + 3.6 * sdB));

  if (maxRate - minRate < 0.004) {
    const center = (muA + muB) / 2;
    minRate = Math.max(0.0001, center - 0.002);
    maxRate = Math.min(0.9999, center + 0.002);
  }

  const points: PosteriorCurvePoint[] = [];
  for (let i = 0; i < POSTERIOR_POINTS; i += 1) {
    const rate = minRate + (i / (POSTERIOR_POINTS - 1)) * (maxRate - minRate);
    points.push({
      ratePct: roundValue(rate * 100, 3),
      controlDensity: roundValue(betaPdf(rate, alphaA, betaA), 4),
      variantDensity: roundValue(betaPdf(rate, alphaB, betaB), 4),
    });
  }

  return {
    minRatePct: roundValue(minRate * 100, 2),
    maxRatePct: roundValue(maxRate * 100, 2),
    controlMeanPct: roundValue(muA * 100, 2),
    variantMeanPct: roundValue(muB * 100, 2),
    points,
  };
}

function computeSrmCheck(
  nA: number,
  nB: number,
  expectedSplitControlPct: number
): SrmCheckResult {
  const safeExpectedCtrl = Math.min(95, Math.max(5, expectedSplitControlPct));
  const total = nA + nB;
  const expectedCtrlRatio = safeExpectedCtrl / 100;
  const expectedVarRatio = 1 - expectedCtrlRatio;

  const observedControlPct =
    total > 0 ? roundValue((nA / total) * 100, 2) : safeExpectedCtrl;
  const observedVariantPct =
    total > 0 ? roundValue((nB / total) * 100, 2) : 100 - safeExpectedCtrl;

  if (total < 30) {
    return {
      expectedControlPct: safeExpectedCtrl,
      observedControlPct,
      observedVariantPct,
      chiSquare: 0,
      pValue: 1,
      detected: false,
      severity: 'ok',
      label: 'Amostra inicial para checagem de SRM',
      message:
        'Acumule pelo menos 30 visitantes combinados para avaliar desvios na divisão de tráfego.',
    };
  }

  const expectedA = total * expectedCtrlRatio;
  const expectedB = total * expectedVarRatio;
  const chiSquare =
    expectedA > 0 && expectedB > 0
      ? ((nA - expectedA) ** 2) / expectedA +
        ((nB - expectedB) ** 2) / expectedB
      : 0;
  const pValue = Math.min(
    1,
    Math.max(0, 2 * (1 - normCdf(Math.sqrt(Math.max(0, chiSquare)))))
  );

  if (pValue < 0.001) {
    return {
      expectedControlPct: safeExpectedCtrl,
      observedControlPct,
      observedVariantPct,
      chiSquare: roundValue(chiSquare, 3),
      pValue: roundValue(pValue, 5),
      detected: true,
      severity: 'critical',
      label: 'Alerta crítico de SRM detectado',
      message:
        'A divisão real de visitantes diverge fortemente do esperado. Revise o roteamento e a instrumentação antes de confiar no resultado.',
    };
  }

  if (pValue < 0.01) {
    return {
      expectedControlPct: safeExpectedCtrl,
      observedControlPct,
      observedVariantPct,
      chiSquare: roundValue(chiSquare, 3),
      pValue: roundValue(pValue, 5),
      detected: true,
      severity: 'warning',
      label: 'Desequilíbrio moderado de tráfego (SRM)',
      message:
        'Há indício de desvio na alocação entre Controle A e Variante B. Monitore a distribuição antes de encerrar o teste.',
    };
  }

  return {
    expectedControlPct: safeExpectedCtrl,
    observedControlPct,
    observedVariantPct,
    chiSquare: roundValue(chiSquare, 3),
    pValue: roundValue(pValue, 5),
    detected: false,
    severity: 'ok',
    label: 'Divisão de tráfego saudável (sem SRM)',
    message:
      'O volume observado entre Controle A e Variante B está dentro da variação estatística esperada.',
  };
}

function computeBayesianAnalysis(
  cA: number,
  nA: number,
  cB: number,
  nB: number
): {
  bayesianProbBBeatsA: number;
  expectedLossVariantPct: number;
  expectedLossControlPct: number;
  posteriorCurve: PosteriorCurve;
} {
  const alphaA = cA + 1;
  const betaA = Math.max(0, nA - cA) + 1;
  const alphaB = cB + 1;
  const betaB = Math.max(0, nB - cB) + 1;

  const rng = createMulberry32(BAYESIAN_FIXED_SEED);
  const nextNormal = createStandardNormalSampler(rng);

  let bWins = 0;
  let lossVariantSum = 0;
  let lossControlSum = 0;

  for (let i = 0; i < BAYESIAN_SAMPLES; i += 1) {
    const drawA = sampleBeta(alphaA, betaA, rng, nextNormal);
    const drawB = sampleBeta(alphaB, betaB, rng, nextNormal);
    if (drawB > drawA) {
      bWins += 1;
    }
    if (drawA > drawB) {
      lossVariantSum += drawA - drawB;
    } else if (drawB > drawA) {
      lossControlSum += drawB - drawA;
    }
  }

  return {
    bayesianProbBBeatsA: roundValue((bWins / BAYESIAN_SAMPLES) * 100, 1),
    expectedLossVariantPct: roundValue(
      (lossVariantSum / BAYESIAN_SAMPLES) * 100,
      3
    ),
    expectedLossControlPct: roundValue(
      (lossControlSum / BAYESIAN_SAMPLES) * 100,
      3
    ),
    posteriorCurve: computePosteriorCurve(alphaA, betaA, alphaB, betaB),
  };
}

function computeLocalSignificance(params: {
  controlVisitors: number;
  controlConversions: number;
  variantVisitors: number;
  variantConversions: number;
  confidenceLevelPct: number;
  expectedSplitControlPct: number;
}): AbSignificanceResult {
  const nA = Math.max(0, Math.round(params.controlVisitors || 0));
  const nB = Math.max(0, Math.round(params.variantVisitors || 0));
  const cA = Math.min(nA, Math.max(0, Math.round(params.controlConversions || 0)));
  const cB = Math.min(nB, Math.max(0, Math.round(params.variantConversions || 0)));

  const pA = nA > 0 ? cA / nA : 0;
  const pB = nB > 0 ? cB / nB : 0;
  const controlRatePct = Number((pA * 100).toFixed(2));
  const variantRatePct = Number((pB * 100).toFixed(2));
  const absoluteLiftPct = Number(((pB - pA) * 100).toFixed(2));
  const relativeLiftPct =
    pA > 0 ? Number((((pB - pA) / pA) * 100).toFixed(2)) : 0;

  const srm = computeSrmCheck(nA, nB, params.expectedSplitControlPct);
  const bayesian = computeBayesianAnalysis(cA, nA, cB, nB);

  const alpha = 1 - params.confidenceLevelPct / 100;
  const zCrit = normInv(1 - alpha / 2);

  if (nA < 30 || nB < 30 || cA + cB < 5) {
    return {
      controlRatePct,
      variantRatePct,
      absoluteLiftPct,
      relativeLiftPct,
      standardError: 0,
      zScore: 0,
      pValue: 1,
      confidenceLevelPct: params.confidenceLevelPct,
      ciLowPct: 0,
      ciHighPct: 0,
      bayesianProbBBeatsA: bayesian.bayesianProbBBeatsA,
      expectedLossVariantPct: bayesian.expectedLossVariantPct,
      expectedLossControlPct: bayesian.expectedLossControlPct,
      srm,
      posteriorCurve: bayesian.posteriorCurve,
      isSignificant: false,
      verdict: 'needs_data',
      verdictLabel: 'Coletar mais dados',
      verdictSummary:
        'A amostra ainda é pequena para inferência confiável. Recomenda-se ao menos 30 visitantes por variante e 5 conversões combinadas.',
    };
  }

  const pooledP = (cA + cB) / (nA + nB);
  const pooledSe = Math.sqrt(Math.max(1e-12, pooledP * (1 - pooledP) * (1 / nA + 1 / nB)));
  const unpooledSe = Math.sqrt(
    Math.max(1e-12, (pA * (1 - pA)) / nA + (pB * (1 - pB)) / nB)
  );

  const zScore = (pB - pA) / pooledSe;
  const pValue = Math.min(1, Math.max(0, 2 * (1 - normCdf(Math.abs(zScore)))));
  const diff = pB - pA;
  const ciLowPct = Number(((diff - zCrit * unpooledSe) * 100).toFixed(2));
  const ciHighPct = Number(((diff + zCrit * unpooledSe) * 100).toFixed(2));

  const isSignificant = pValue < alpha;
  let verdict: AbSignificanceResult['verdict'] = 'inconclusive';
  let verdictLabel = 'Resultado inconclusivo';
  let verdictSummary = `A diferença observada ainda não atingiu ${params.confidenceLevelPct}% de confiança estatística. Mantenha o experimento ativo até alcançar a amostra planejada.`;

  if (isSignificant && pB > pA) {
    verdict = 'winner_variant';
    verdictLabel = 'Variante B venceu';
    verdictSummary = `A Variante B superou o Controle A com ${params.confidenceLevelPct}% de confiança estatística e ganho relativo de ${relativeLiftPct >= 0 ? '+' : ''}${relativeLiftPct.toFixed(1).replace('.', ',')}%.`;
  } else if (isSignificant && pA > pB) {
    verdict = 'winner_control';
    verdictLabel = 'Controle A venceu';
    verdictSummary = `O Controle A apresentou desempenho superior com ${params.confidenceLevelPct}% de confiança estatística. Evite publicar a variante atual.`;
  }

  return {
    controlRatePct,
    variantRatePct,
    absoluteLiftPct,
    relativeLiftPct,
    standardError: Number((unpooledSe * 100).toFixed(3)),
    zScore: Number(zScore.toFixed(3)),
    pValue: Number(pValue.toFixed(4)),
    confidenceLevelPct: params.confidenceLevelPct,
    ciLowPct,
    ciHighPct,
    bayesianProbBBeatsA: bayesian.bayesianProbBBeatsA,
    expectedLossVariantPct: bayesian.expectedLossVariantPct,
    expectedLossControlPct: bayesian.expectedLossControlPct,
    srm,
    posteriorCurve: bayesian.posteriorCurve,
    isSignificant,
    verdict,
    verdictLabel,
    verdictSummary,
  };
}

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('pt-BR');
}

function formatPct(n: number, decimals = 2): string {
  return `${n.toFixed(decimals).replace('.', ',')}%`;
}

function formatSignedPct(n: number, decimals = 2): string {
  const prefix = n > 0 ? '+' : '';
  return `${prefix}${n.toFixed(decimals).replace('.', ',')}%`;
}

function formatPValue(p: number): string {
  if (p < 0.0001) return '< 0,0001';
  return p.toFixed(4).replace('.', ',');
}

export function AbCalculator({
  initialDailyVisitors,
  initialBaselineRatePct,
  initialControlVisitors = 1200,
  initialControlConversions = 42,
  initialVariantVisitors = 1210,
  initialVariantConversions = 58,
  initialMdeRelativePct = 15,
  dataSourceMode,
  onOpenIntegrations,
  onUseSampleSize,
}: AbCalculatorProps) {
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<CalculatorTab>('sample');

  const effectiveMode: DataSourceMode = dataSourceMode ?? 'demo_readonly';
  const hasSampleMetrics = initialDailyVisitors > 0 && initialBaselineRatePct > 0;
  const isSampleBlocked = effectiveMode === 'integration_required' || !hasSampleMetrics;
  const isResultsBlocked = effectiveMode === 'integration_required';

  // Observed sample planner values (read-only from integration/props)
  const dailyVisitors = Math.max(1, Math.round(initialDailyVisitors || 0));
  const baselineRatePct = Math.min(
    95,
    Math.max(0.1, Number((initialBaselineRatePct || 0).toFixed(2)))
  );

  // Sample planner editable parameters
  const [mdeRelativePct, setMdeRelativePct] = useState<number>(
    Math.max(1, Math.round(initialMdeRelativePct || 15))
  );
  const [confidenceLevelPct, setConfidenceLevelPct] = useState<number>(95);
  const [powerPct, setPowerPct] = useState<number>(80);
  const [variants, setVariants] = useState<number>(2);

  // Observed results values (read-only from integration/props)
  const controlVisitors = Math.max(0, Math.round(initialControlVisitors));
  const controlConversions = Math.max(0, Math.round(initialControlConversions));
  const variantVisitors = Math.max(0, Math.round(initialVariantVisitors));
  const variantConversions = Math.max(0, Math.round(initialVariantConversions));

  // Results analyzer editable parameters
  const [resultsConfidencePct, setResultsConfidencePct] = useState<number>(95);
  const [expectedSplitControlPct, setExpectedSplitControlPct] =
    useState<number>(50);

  useEffect(() => {
    if (typeof initialMdeRelativePct === 'number') {
      setMdeRelativePct(Math.max(1, Math.round(initialMdeRelativePct)));
    }
  }, [initialMdeRelativePct]);

  const localSampleResult = useMemo(
    () =>
      computeLocalSampleSize({
        dailyVisitors,
        baselineRatePct,
        mdeRelativePct,
        confidenceLevelPct,
        powerPct,
        variants,
      }),
    [
      dailyVisitors,
      baselineRatePct,
      mdeRelativePct,
      confidenceLevelPct,
      powerPct,
      variants,
    ]
  );

  const localSignificanceResult = useMemo(
    () =>
      computeLocalSignificance({
        controlVisitors,
        controlConversions,
        variantVisitors,
        variantConversions,
        confidenceLevelPct: resultsConfidencePct,
        expectedSplitControlPct,
      }),
    [
      controlVisitors,
      controlConversions,
      variantVisitors,
      variantConversions,
      resultsConfidencePct,
      expectedSplitControlPct,
    ]
  );

  const [sampleResult, setSampleResult] =
    useState<AbSampleSizeResult>(localSampleResult);
  const [significanceResult, setSignificanceResult] =
    useState<AbSignificanceResult>(localSignificanceResult);
  const [isCalculating, setIsCalculating] = useState<boolean>(false);

  // Keep instant local feedback while querying POST /api/stats/ab
  useEffect(() => {
    setSampleResult(localSampleResult);
    if (isSampleBlocked) {
      setIsCalculating(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsCalculating(true);
      try {
        const res = await fetch('/api/stats/ab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            mode: 'sample_size',
            dailyVisitors,
            baselineRatePct,
            mdeRelativePct,
            confidenceLevelPct,
            powerPct,
            alpha: Number((1 - confidenceLevelPct / 100).toFixed(4)),
            power: Number((powerPct / 100).toFixed(2)),
            variants,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const candidate = data?.sampleSize ?? data?.result ?? data;
        if (
          candidate &&
          typeof candidate.samplePerVariant === 'number' &&
          typeof candidate.estimatedDays === 'number' &&
          Array.isArray(candidate.sensitivity) &&
          candidate.sensitivity.length > 0
        ) {
          setSampleResult(candidate as AbSampleSizeResult);
        }
      } catch {
        // Fallback silencioso já aplicado em localSampleResult
      } finally {
        if (!controller.signal.aborted) {
          setIsCalculating(false);
        }
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    isSampleBlocked,
    localSampleResult,
    dailyVisitors,
    baselineRatePct,
    mdeRelativePct,
    confidenceLevelPct,
    powerPct,
    variants,
  ]);

  useEffect(() => {
    setSignificanceResult(localSignificanceResult);
    if (isResultsBlocked) {
      setIsCalculating(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsCalculating(true);
      try {
        const res = await fetch('/api/stats/ab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            mode: 'significance',
            controlVisitors,
            controlConversions,
            variantVisitors,
            variantConversions,
            confidenceLevelPct: resultsConfidencePct,
            confidenceLevel: resultsConfidencePct,
            expectedSplitControlPct,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const candidate = data?.significance ?? data?.result ?? data;
        if (
          candidate &&
          typeof candidate.pValue === 'number' &&
          typeof candidate.verdict === 'string' &&
          typeof candidate.bayesianProbBBeatsA === 'number'
        ) {
          const typedCandidate = candidate as AbSignificanceResult;
          setSignificanceResult({
            ...localSignificanceResult,
            ...typedCandidate,
            expectedLossVariantPct:
              typedCandidate.expectedLossVariantPct ??
              localSignificanceResult.expectedLossVariantPct,
            expectedLossControlPct:
              typedCandidate.expectedLossControlPct ??
              localSignificanceResult.expectedLossControlPct,
            srm: typedCandidate.srm ?? localSignificanceResult.srm,
            posteriorCurve:
              typedCandidate.posteriorCurve ??
              localSignificanceResult.posteriorCurve,
          });
        }
      } catch {
        // Fallback silencioso já aplicado em localSignificanceResult
      } finally {
        if (!controller.signal.aborted) {
          setIsCalculating(false);
        }
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    isResultsBlocked,
    localSignificanceResult,
    controlVisitors,
    controlConversions,
    variantVisitors,
    variantConversions,
    resultsConfidencePct,
    expectedSplitControlPct,
  ]);

  const sampleTabRef = useRef<HTMLButtonElement>(null);
  const resultsTabRef = useRef<HTMLButtonElement>(null);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next: CalculatorTab = activeTab === 'sample' ? 'results' : 'sample';
      setActiveTab(next);
      if (next === 'sample') {
        sampleTabRef.current?.focus();
      } else {
        resultsTabRef.current?.focus();
      }
    }
  };

  // Chart geometry for MDE x Duration (days)
  const chartModel = useMemo(() => {
    const rawRows = [...sampleResult.sensitivity];
    const hasSelected = rawRows.some(
      (r) => Math.abs(r.mdeRelativePct - sampleResult.mdeRelativePct) < 1e-6
    );
    if (!hasSelected) {
      rawRows.push({
        mdeRelativePct: sampleResult.mdeRelativePct,
        targetRatePct: sampleResult.targetRatePct,
        samplePerVariant: sampleResult.samplePerVariant,
        totalSample: sampleResult.totalSample,
        estimatedDays: sampleResult.estimatedDays,
      });
    }
    const rows = rawRows.sort((a, b) => a.mdeRelativePct - b.mdeRelativePct);

    const width = 640;
    const height = 260;
    const padLeft = 64;
    const padRight = 28;
    const padTop = 30;
    const padBottom = 48;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxDays = Math.max(
      7,
      ...rows.map((r) => r.estimatedDays)
    );
    const yMax = Math.ceil(maxDays * 1.15);

    const basePoints = rows.map((row, idx) => {
      const x =
        rows.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (rows.length - 1)) * plotW;
      const y = padTop + plotH - (row.estimatedDays / yMax) * plotH;
      const isSelected =
        Math.abs(row.mdeRelativePct - sampleResult.mdeRelativePct) < 1e-6;
      return {
        ...row,
        x,
        y,
        isSelected,
      };
    });

    const selectedPoint = basePoints.find((pt) => pt.isSelected);
    const points = basePoints.map((pt) => ({
      ...pt,
      showXLabel:
        pt.isSelected ||
        !selectedPoint ||
        Math.abs(pt.x - selectedPoint.x) >= 38,
    }));

    const linePath = points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');

    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      value: Math.round(yMax * ratio),
      y: padTop + plotH - ratio * plotH,
    }));

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      points,
      linePath,
      areaPath,
      yTicks,
    };
  }, [sampleResult]);

  const controlConversionOverflow = controlConversions > controlVisitors;
  const variantConversionOverflow = variantConversions > variantVisitors;

  // Chart geometry for Beta posterior distributions (Controle A vs Variante B)
  const posteriorModel = useMemo(() => {
    const curve =
      significanceResult.posteriorCurve ??
      localSignificanceResult.posteriorCurve;
    if (!curve || curve.points.length === 0) {
      return null;
    }

    const width = 640;
    const height = 240;
    const padLeft = 24;
    const padRight = 24;
    const padTop = 34;
    const padBottom = 42;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const minX = curve.minRatePct;
    const maxX = Math.max(minX + 0.1, curve.maxRatePct);
    const maxDensity = Math.max(
      1e-6,
      ...curve.points.map((pt) => Math.max(pt.controlDensity, pt.variantDensity))
    );
    const yMax = maxDensity * 1.12;

    const toX = (ratePct: number) =>
      padLeft + ((ratePct - minX) / (maxX - minX)) * plotW;
    const toY = (density: number) =>
      padTop + plotH - (density / yMax) * plotH;

    const controlCoords = curve.points.map((pt) => ({
      x: toX(pt.ratePct),
      y: toY(pt.controlDensity),
    }));
    const variantCoords = curve.points.map((pt) => ({
      x: toX(pt.ratePct),
      y: toY(pt.variantDensity),
    }));

    const buildLine = (coords: Array<{ x: number; y: number }>) =>
      coords
        .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
        .join(' ');
    const buildArea = (
      line: string,
      coords: Array<{ x: number; y: number }>
    ) =>
      `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${(
        padTop + plotH
      ).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

    const controlLine = buildLine(controlCoords);
    const variantLine = buildLine(variantCoords);
    const controlArea = buildArea(controlLine, controlCoords);
    const variantArea = buildArea(variantLine, variantCoords);

    const meanAX = Math.min(
      padLeft + plotW,
      Math.max(padLeft, toX(curve.controlMeanPct))
    );
    const meanBX = Math.min(
      padLeft + plotW,
      Math.max(padLeft, toX(curve.variantMeanPct))
    );
    const meansClose = Math.abs(meanAX - meanBX) < 62;

    const decimals = maxX - minX < 3 ? 2 : 1;
    const xTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const value = minX + ratio * (maxX - minX);
      return {
        value,
        label: `${value.toFixed(decimals).replace('.', ',')}%`,
        x: padLeft + ratio * plotW,
      };
    });

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      controlLine,
      controlArea,
      variantLine,
      variantArea,
      meanAX,
      meanBX,
      meansClose,
      controlMeanPct: curve.controlMeanPct,
      variantMeanPct: curve.variantMeanPct,
      xTicks,
    };
  }, [significanceResult.posteriorCurve, localSignificanceResult.posteriorCurve]);

  const maxRateForBars = Math.max(
    0.5,
    significanceResult.controlRatePct,
    significanceResult.variantRatePct
  );
  const controlBarWidthPct = Math.min(
    100,
    Math.max(4, (significanceResult.controlRatePct / maxRateForBars) * 100)
  );
  const variantBarWidthPct = Math.min(
    100,
    Math.max(4, (significanceResult.variantRatePct / maxRateForBars) * 100)
  );

  const renderSrmIcon = (severity: SrmCheckResult['severity']) => {
    if (severity === 'ok') {
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      );
    }
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    );
  };

  const renderVerdictIcon = (verdict: AbSignificanceResult['verdict']) => {
    if (verdict === 'winner_variant') {
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      );
    }
    if (verdict === 'winner_control') {
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <polyline points="9 12 11 14 15 10" />
        </svg>
      );
    }
    if (verdict === 'inconclusive') {
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="8" y1="12" x2="16" y2="12" />
        </svg>
      );
    }
    return (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    );
  };

  const sampleTabId = `${baseId}-tab-sample`;
  const resultsTabId = `${baseId}-tab-results`;
  const samplePanelId = `${baseId}-panel-sample`;
  const resultsPanelId = `${baseId}-panel-results`;

  return (
    <section className="tr-card tr-ab-calculator" aria-label="Calculadora estatística A/B">
      <div className="tr-ab-header">
        <div>
          <h3 className="tr-ab-title">Calculadora de Experimentação A/B</h3>
          <p className="tr-ab-subtitle">
            Dimensione a duração do teste antes de publicar ou valide a significância estatística dos resultados coletados.
          </p>
        </div>
        <span className="tr-badge tr-badge-info" aria-live="polite">
          {isCalculating ? 'Atualizando cálculo...' : 'Cálculo estatístico ativo'}
        </span>
      </div>

      <div
        className="tr-tabs"
        role="tablist"
        aria-label="Modos da calculadora A/B"
      >
        <button
          ref={sampleTabRef}
          id={sampleTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === 'sample'}
          aria-controls={samplePanelId}
          tabIndex={activeTab === 'sample' ? 0 : -1}
          className={`tr-tab ${activeTab === 'sample' ? 'tr-tab-active' : ''}`}
          onClick={() => setActiveTab('sample')}
          onKeyDown={handleTabKeyDown}
        >
          Planejar Amostra
        </button>
        <button
          ref={resultsTabRef}
          id={resultsTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === 'results'}
          aria-controls={resultsPanelId}
          tabIndex={activeTab === 'results' ? 0 : -1}
          className={`tr-tab ${activeTab === 'results' ? 'tr-tab-active' : ''}`}
          onClick={() => setActiveTab('results')}
          onKeyDown={handleTabKeyDown}
        >
          Analisar Resultados
        </button>
      </div>

      {activeTab === 'sample' && (
        <div
          id={samplePanelId}
          role="tabpanel"
          aria-labelledby={sampleTabId}
          className="tr-ab-panel"
        >
          {isSampleBlocked ? (
            <IntegrationRequiredCard
              compact
              title="Conecte o GA4 para planejar o tamanho de amostra"
              description="Visitantes diários e taxa de conversão base são importados automaticamente do Google Analytics 4 — nunca digitados manualmente."
              signals={['Visitantes diários', 'Conversão base (%)']}
              onConnect={onOpenIntegrations}
            />
          ) : (
            <>
              <div>
                <IntegrationSourceBadge
                  mode={effectiveMode}
                  onConnectGa4={onOpenIntegrations}
                  compact
                />
              </div>

              <div
                className="tr-int-readonly-grid"
                role="group"
                aria-label="Métricas base importadas da integração"
              >
                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Visitantes diários</span>
                  <strong className="tr-int-readonly-value">
                    {formatNumber(dailyVisitors)}
                  </strong>
                </div>
                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Conversão base (%)</span>
                  <strong className="tr-int-readonly-value">
                    {formatPct(baselineRatePct)}
                  </strong>
                </div>
              </div>

              <div className="tr-ab-grid">
                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-mde`}>
                    MDE relativo (%)
                  </label>
                  <input
                    id={`${baseId}-mde`}
                    className="tr-input"
                    type="number"
                    min={1}
                    max={200}
                    step={1}
                    value={mdeRelativePct}
                    onChange={(e) =>
                      setMdeRelativePct(
                        Math.min(200, Math.max(1, Number(e.target.value) || 1))
                      )
                    }
                  />
                </div>

                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-confidence`}>
                    Nível de confiança
                  </label>
                  <select
                    id={`${baseId}-confidence`}
                    className="tr-select"
                    value={confidenceLevelPct}
                    onChange={(e) => setConfidenceLevelPct(Number(e.target.value))}
                  >
                    <option value={90}>90% (α = 0,10)</option>
                    <option value={95}>95% (α = 0,05)</option>
                    <option value={99}>99% (α = 0,01)</option>
                  </select>
                </div>

                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-power`}>
                    Poder estatístico
                  </label>
                  <select
                    id={`${baseId}-power`}
                    className="tr-select"
                    value={powerPct}
                    onChange={(e) => setPowerPct(Number(e.target.value))}
                  >
                    <option value={80}>80% (padrão)</option>
                    <option value={90}>90% (rigoroso)</option>
                  </select>
                </div>

                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-variants`}>
                    Variantes no teste
                  </label>
                  <select
                    id={`${baseId}-variants`}
                    className="tr-select"
                    value={variants}
                    onChange={(e) => setVariants(Number(e.target.value))}
                  >
                    <option value={2}>2 variantes (A/B)</option>
                    <option value={3}>3 variantes (A/B/C)</option>
                    <option value={4}>4 variantes (A/B/C/D)</option>
                  </select>
                </div>
              </div>

          <div className="tr-kpi-grid">
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Amostra por variante</span>
              <strong className="tr-kpi-value">
                {formatNumber(sampleResult.samplePerVariant)}
              </strong>
              <span className="tr-kpi-hint">visitantes por braço</span>
            </div>

            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Amostra total</span>
              <strong className="tr-kpi-value">
                {formatNumber(sampleResult.totalSample)}
              </strong>
              <span className="tr-kpi-hint">
                {sampleResult.variants} variantes combinadas
              </span>
            </div>

            <div className="tr-kpi-card tr-kpi-card-accent">
              <span className="tr-kpi-label">Duração estimada</span>
              <strong className="tr-kpi-value">
                {sampleResult.estimatedDays}{' '}
                {sampleResult.estimatedDays === 1 ? 'dia' : 'dias'}
              </strong>
              <span className="tr-kpi-hint">
                Meta alvo: {formatPct(sampleResult.targetRatePct)}
              </span>
            </div>
          </div>

          {onUseSampleSize && (
            <div className="tr-ab-actions">
              <button
                type="button"
                className="tr-btn tr-btn-gold"
                onClick={() =>
                  onUseSampleSize(
                    sampleResult.samplePerVariant,
                    sampleResult.estimatedDays
                  )
                }
              >
                Aplicar ao experimento
              </button>
            </div>
          )}

          <div className="tr-ab-chart-box">
            <div className="tr-ab-chart-header">
              <h4 className="tr-ab-chart-title">
                Sensibilidade: MDE relativo (%) × Duração estimada (dias)
              </h4>
              <span className="tr-ab-chart-legend">
                Ponto dourado: MDE selecionado ({sampleResult.mdeRelativePct}%)
              </span>
            </div>

            <svg
              className="tr-ab-chart-svg"
              viewBox={`0 0 ${chartModel.width} ${chartModel.height}`}
              width="100%"
              role="img"
              aria-label={`Gráfico de sensibilidade entre MDE relativo e duração do experimento. Para MDE de ${sampleResult.mdeRelativePct}%, a duração estimada é de ${sampleResult.estimatedDays} dias.`}
            >
              {/* Horizontal grid lines & Y axis labels */}
              {chartModel.yTicks.map((tick) => (
                <g key={tick.value}>
                  <line
                    x1={chartModel.padLeft}
                    y1={tick.y}
                    x2={chartModel.width - chartModel.padRight}
                    y2={tick.y}
                    stroke="var(--tr-border)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <text
                    x={chartModel.padLeft - 10}
                    y={tick.y + 4}
                    textAnchor="end"
                    fill="var(--tr-navy)"
                    fontSize={13}
                    fontWeight="500"
                  >
                    {tick.value}d
                  </text>
                </g>
              ))}

              {/* Axes */}
              <line
                x1={chartModel.padLeft}
                y1={chartModel.padTop}
                x2={chartModel.padLeft}
                y2={chartModel.padTop + chartModel.plotH}
                stroke="var(--tr-navy)"
                strokeWidth="1.5"
              />
              <line
                x1={chartModel.padLeft}
                y1={chartModel.padTop + chartModel.plotH}
                x2={chartModel.width - chartModel.padRight}
                y2={chartModel.padTop + chartModel.plotH}
                stroke="var(--tr-navy)"
                strokeWidth="1.5"
              />

              {/* Area and curve */}
              {chartModel.areaPath && (
                <path
                  d={chartModel.areaPath}
                  fill="var(--tr-blue)"
                  fillOpacity="0.1"
                />
              )}
              {chartModel.linePath && (
                <path
                  d={chartModel.linePath}
                  fill="none"
                  stroke="var(--tr-blue)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Data points & X labels */}
              {chartModel.points.map((pt) => (
                <g key={pt.mdeRelativePct}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={pt.isSelected ? 7.5 : 4.5}
                    fill={pt.isSelected ? 'var(--tr-gold)' : 'var(--tr-blue)'}
                    stroke={pt.isSelected ? 'var(--tr-navy)' : 'var(--tr-white)'}
                    strokeWidth="2"
                  />
                  {pt.isSelected && (
                    <text
                      x={pt.x}
                      y={Math.max(16, pt.y - 14)}
                      textAnchor="middle"
                      fill="var(--tr-navy)"
                      fontSize={13}
                      fontWeight="700"
                    >
                      {pt.estimatedDays}d
                    </text>
                  )}
                  {pt.showXLabel && (
                    <text
                      x={pt.x}
                      y={chartModel.padTop + chartModel.plotH + 22}
                      textAnchor="middle"
                      fill="var(--tr-navy)"
                      fontSize={13}
                      fontWeight={pt.isSelected ? '700' : '500'}
                    >
                      +{pt.mdeRelativePct}%
                    </text>
                  )}
                </g>
              ))}

              {/* Axis captions */}
              <text
                x={chartModel.padLeft + chartModel.plotW / 2}
                y={chartModel.height - 6}
                textAnchor="middle"
                fill="var(--tr-muted)"
                fontSize={12}
                fontWeight="600"
              >
                MDE relativo (%)
              </text>
            </svg>
          </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'results' && (
        <div
          id={resultsPanelId}
          role="tabpanel"
          aria-labelledby={resultsTabId}
          className="tr-ab-panel"
        >
          {isResultsBlocked ? (
            <IntegrationRequiredCard
              compact
              title="Conecte o GA4 para avaliar os resultados A/B"
              description="Os totais de visitantes e conversões por variante são sincronizados diretamente dos eventos do Google Analytics 4 (experiment_impression e conversão)."
              signals={['Visitantes A/B', 'Conversões A/B', 'Split observado (SRM)']}
              onConnect={onOpenIntegrations}
            />
          ) : (
            <>
              <div>
                <IntegrationSourceBadge
                  mode={effectiveMode}
                  onConnectGa4={onOpenIntegrations}
                  compact
                />
              </div>

              <div className="tr-ab-results-inputs">
                <fieldset className="tr-fieldset">
                  <legend className="tr-legend">Controle (A)</legend>
                  <div
                    className="tr-int-readonly-grid"
                    role="group"
                    aria-label="Métricas observadas do Controle (A)"
                  >
                    <div className="tr-int-readonly-cell">
                      <span className="tr-int-readonly-label">Visitantes (A)</span>
                      <strong className="tr-int-readonly-value">
                        {formatNumber(controlVisitors)}
                      </strong>
                    </div>
                    <div className="tr-int-readonly-cell">
                      <span className="tr-int-readonly-label">Conversões (A)</span>
                      <strong className="tr-int-readonly-value">
                        {formatNumber(controlConversions)}
                      </strong>
                    </div>
                  </div>
                  {controlConversionOverflow && (
                    <p className="tr-field-warning" role="status">
                      As conversões do Controle A foram ajustadas ao máximo de visitantes.
                    </p>
                  )}
                </fieldset>

                <fieldset className="tr-fieldset">
                  <legend className="tr-legend">Variante (B)</legend>
                  <div
                    className="tr-int-readonly-grid"
                    role="group"
                    aria-label="Métricas observadas da Variante (B)"
                  >
                    <div className="tr-int-readonly-cell">
                      <span className="tr-int-readonly-label">Visitantes (B)</span>
                      <strong className="tr-int-readonly-value">
                        {formatNumber(variantVisitors)}
                      </strong>
                    </div>
                    <div className="tr-int-readonly-cell">
                      <span className="tr-int-readonly-label">Conversões (B)</span>
                      <strong className="tr-int-readonly-value">
                        {formatNumber(variantConversions)}
                      </strong>
                    </div>
                  </div>
                  {variantConversionOverflow && (
                    <p className="tr-field-warning" role="status">
                      As conversões da Variante B foram ajustadas ao máximo de visitantes.
                    </p>
                  )}
                </fieldset>

                <div className="tr-field tr-ab-confidence-row">
                  <label className="tr-label" htmlFor={`${baseId}-res-conf`}>
                    Nível de confiança para decisão
                  </label>
                  <select
                    id={`${baseId}-res-conf`}
                    className="tr-select"
                    value={resultsConfidencePct}
                    onChange={(e) => setResultsConfidencePct(Number(e.target.value))}
                  >
                    <option value={90}>90% de confiança</option>
                    <option value={95}>95% de confiança</option>
                    <option value={99}>99% de confiança</option>
                  </select>
                </div>

                <div className="tr-field tr-ab-srm-row">
                  <label className="tr-label" htmlFor={`${baseId}-res-srm`}>
                    Divisão de tráfego esperada (SRM)
                  </label>
                  <select
                    id={`${baseId}-res-srm`}
                    className="tr-select"
                    value={expectedSplitControlPct}
                    onChange={(e) =>
                      setExpectedSplitControlPct(Number(e.target.value))
                    }
                  >
                    <option value={50}>50% / 50%</option>
                    <option value={60}>60% / 40%</option>
                    <option value={70}>70% / 30%</option>
                    <option value={80}>80% / 20%</option>
                    <option value={90}>90% / 10%</option>
                  </select>
                </div>
              </div>

          {/* Banner de Status SRM */}
          {significanceResult.srm && (
            <div
              className={`tr-srm-banner tr-srm-${significanceResult.srm.severity}`}
              role={significanceResult.srm.detected ? 'alert' : 'status'}
              aria-live="polite"
            >
              <div className="tr-srm-head">
                <div className="tr-srm-title">
                  {renderSrmIcon(significanceResult.srm.severity)}
                  <strong>{significanceResult.srm.label}</strong>
                </div>
                <div className="tr-srm-metrics">
                  <span className="tr-srm-metric-chip">
                    Observado:{' '}
                    {formatPct(significanceResult.srm.observedControlPct, 1)} /{' '}
                    {formatPct(significanceResult.srm.observedVariantPct, 1)}
                  </span>
                  <span className="tr-srm-metric-chip">
                    Esperado: {significanceResult.srm.expectedControlPct}% /{' '}
                    {100 - significanceResult.srm.expectedControlPct}%
                  </span>
                  <span className="tr-srm-metric-chip">
                    χ² ={' '}
                    {significanceResult.srm.chiSquare
                      .toFixed(2)
                      .replace('.', ',')}
                  </span>
                  <span className="tr-srm-metric-chip">
                    p-value SRM ={' '}
                    {formatPValue(significanceResult.srm.pValue)}
                  </span>
                </div>
              </div>
              <p className="tr-srm-message">
                {significanceResult.srm.message}
              </p>
            </div>
          )}

          {/* Verdict Banner */}
          <div
            className={`tr-verdict-banner tr-verdict-${significanceResult.verdict}`}
            role="status"
            aria-live="polite"
          >
            <div className="tr-verdict-badge">
              {renderVerdictIcon(significanceResult.verdict)}
              <strong>{significanceResult.verdictLabel}</strong>
            </div>
            <p className="tr-verdict-summary">
              {significanceResult.verdictSummary}
            </p>
          </div>

          {/* Comparative horizontal bars */}
          <div className="tr-ab-bars" aria-label="Comparativo de taxa de conversão">
            <div className="tr-ab-bar-row">
              <div className="tr-ab-bar-meta">
                <span>Controle (A)</span>
                <strong>{formatPct(significanceResult.controlRatePct)}</strong>
              </div>
              <div className="tr-ab-bar-track">
                <div
                  className="tr-ab-bar-fill tr-ab-bar-control"
                  style={{ width: `${controlBarWidthPct}%` }}
                />
              </div>
            </div>

            <div className="tr-ab-bar-row">
              <div className="tr-ab-bar-meta">
                <span>Variante (B)</span>
                <strong>{formatPct(significanceResult.variantRatePct)}</strong>
              </div>
              <div className="tr-ab-bar-track">
                <div
                  className={`tr-ab-bar-fill ${
                    significanceResult.verdict === 'winner_variant'
                      ? 'tr-ab-bar-winner'
                      : 'tr-ab-bar-variant'
                  }`}
                  style={{ width: `${variantBarWidthPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Results KPIs */}
          <div className="tr-kpi-grid tr-kpi-grid-4">
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Lift relativo</span>
              <strong className="tr-kpi-value">
                {formatSignedPct(significanceResult.relativeLiftPct)}
              </strong>
              <span className="tr-kpi-hint">
                {significanceResult.absoluteLiftPct >= 0 ? '+' : ''}
                {significanceResult.absoluteLiftPct.toFixed(2).replace('.', ',')} p.p. absolutos
              </span>
            </div>

            <div className="tr-kpi-card">
              <span className="tr-kpi-label">p-value</span>
              <strong className="tr-kpi-value">
                {formatPValue(significanceResult.pValue)}
              </strong>
              <span className="tr-kpi-hint">
                {significanceResult.isSignificant
                  ? 'Estatisticamente significativo'
                  : 'Não significativo'}
              </span>
            </div>

            <div className="tr-kpi-card">
              <span className="tr-kpi-label">
                IC {significanceResult.confidenceLevelPct}% (p.p.)
              </span>
              <strong className="tr-kpi-value tr-kpi-value-sm">
                {significanceResult.ciLowPct >= 0 ? '+' : ''}
                {significanceResult.ciLowPct.toFixed(2).replace('.', ',')} a{' '}
                {significanceResult.ciHighPct >= 0 ? '+' : ''}
                {significanceResult.ciHighPct.toFixed(2).replace('.', ',')}
              </strong>
              <span className="tr-kpi-hint">intervalo da diferença</span>
            </div>

            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Probabilidade Bayesiana P(B &gt; A)</span>
              <strong className="tr-kpi-value">
                {formatPct(significanceResult.bayesianProbBBeatsA, 1)}
              </strong>
              <span className="tr-kpi-hint">chance de B superar A</span>
            </div>
          </div>

          {/* 2 KPIs extras de Perda Esperada Bayesiana */}
          <div
            className="tr-ab-loss-grid"
            aria-label="Perda esperada bayesiana para decisão de produto"
          >
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Perda esperada (publicar B)</span>
              <strong className="tr-kpi-value tr-kpi-value-sm">
                {(significanceResult.expectedLossVariantPct ?? 0)
                  .toFixed(3)
                  .replace('.', ',')}{' '}
                p.p.
              </strong>
              <span className="tr-kpi-hint">
                risco médio de conversão se B for pior que A (quanto menor, mais
                seguro publicar B)
              </span>
            </div>

            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Perda esperada (manter A)</span>
              <strong className="tr-kpi-value tr-kpi-value-sm">
                {(significanceResult.expectedLossControlPct ?? 0)
                  .toFixed(3)
                  .replace('.', ',')}{' '}
                p.p.
              </strong>
              <span className="tr-kpi-hint">
                oportunidade perdida na taxa de conversão se B for superior e não
                for publicada
              </span>
            </div>
          </div>

          {/* Gráfico SVG das Distribuições Posteriores (Beta) */}
          {posteriorModel && (
            <div className="tr-posterior-box">
              <div className="tr-posterior-header">
                <div>
                  <h4 className="tr-posterior-title">
                    Distribuições Posteriores (Beta) — Controle A vs Variante B
                  </h4>
                  <p className="tr-helper-text">
                    Curvas de probabilidade para a taxa real de conversão de cada
                    versão com base nos dados observados.
                  </p>
                </div>

                <div className="tr-posterior-legend">
                  <span className="tr-posterior-legend-item">
                    <span
                      className="tr-posterior-swatch-control"
                      aria-hidden="true"
                    />
                    <span>
                      Controle A (μA ={' '}
                      {formatPct(posteriorModel.controlMeanPct)})
                    </span>
                  </span>
                  <span className="tr-posterior-legend-item">
                    <span
                      className="tr-posterior-swatch-variant"
                      aria-hidden="true"
                    />
                    <span>
                      Variante B (μB ={' '}
                      {formatPct(posteriorModel.variantMeanPct)})
                    </span>
                  </span>
                </div>
              </div>

              <svg
                className="tr-posterior-svg"
                viewBox={`0 0 ${posteriorModel.width} ${posteriorModel.height}`}
                width="100%"
                role="img"
                aria-label={`Gráfico das distribuições posteriores Beta. Média do Controle A em ${formatPct(posteriorModel.controlMeanPct)} e média da Variante B em ${formatPct(posteriorModel.variantMeanPct)}.`}
              >
                {/* Baseline X axis */}
                <line
                  x1={posteriorModel.padLeft}
                  y1={posteriorModel.padTop + posteriorModel.plotH}
                  x2={posteriorModel.width - posteriorModel.padRight}
                  y2={posteriorModel.padTop + posteriorModel.plotH}
                  stroke="var(--tr-border)"
                  strokeWidth="1.5"
                />

                {/* Vertical grid ticks */}
                {posteriorModel.xTicks.map((tick) => (
                  <g key={tick.label}>
                    <line
                      x1={tick.x}
                      y1={posteriorModel.padTop}
                      x2={tick.x}
                      y2={posteriorModel.padTop + posteriorModel.plotH}
                      stroke="var(--tr-border)"
                      strokeWidth="1"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={tick.x}
                      y={posteriorModel.padTop + posteriorModel.plotH + 20}
                      textAnchor="middle"
                      fill="var(--tr-muted)"
                      fontSize={12}
                      fontWeight="500"
                    >
                      {tick.label}
                    </text>
                  </g>
                ))}

                {/* Control A translucent fill & stroke */}
                <path
                  d={posteriorModel.controlArea}
                  fill="var(--tr-blue)"
                  fillOpacity="0.2"
                />
                <path
                  d={posteriorModel.controlLine}
                  fill="none"
                  stroke="var(--tr-blue)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Variant B translucent fill & stroke */}
                <path
                  d={posteriorModel.variantArea}
                  fill="var(--tr-green)"
                  fillOpacity="0.22"
                />
                <path
                  d={posteriorModel.variantLine}
                  fill="none"
                  stroke="var(--tr-green)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Mean vertical dashed lines μA and μB */}
                <line
                  x1={posteriorModel.meanAX}
                  y1={posteriorModel.padTop}
                  x2={posteriorModel.meanAX}
                  y2={posteriorModel.padTop + posteriorModel.plotH}
                  stroke="var(--tr-blue)"
                  strokeWidth="1.8"
                  strokeDasharray="5 4"
                />
                <text
                  x={
                    posteriorModel.meansClose
                      ? Math.max(
                          posteriorModel.padLeft + 18,
                          posteriorModel.meanAX - 6
                        )
                      : posteriorModel.meanAX
                  }
                  y={posteriorModel.padTop - 10}
                  textAnchor={
                    posteriorModel.meansClose
                      ? posteriorModel.meanAX <= posteriorModel.meanBX
                        ? 'end'
                        : 'start'
                      : 'middle'
                  }
                  fill="var(--tr-blue)"
                  fontSize={12}
                  fontWeight="700"
                >
                  μA
                </text>

                <line
                  x1={posteriorModel.meanBX}
                  y1={posteriorModel.padTop}
                  x2={posteriorModel.meanBX}
                  y2={posteriorModel.padTop + posteriorModel.plotH}
                  stroke="var(--tr-green)"
                  strokeWidth="1.8"
                  strokeDasharray="5 4"
                />
                <text
                  x={
                    posteriorModel.meansClose
                      ? Math.min(
                          posteriorModel.width - posteriorModel.padRight - 18,
                          posteriorModel.meanBX + 6
                        )
                      : posteriorModel.meanBX
                  }
                  y={posteriorModel.padTop - 10}
                  textAnchor={
                    posteriorModel.meansClose
                      ? posteriorModel.meanBX >= posteriorModel.meanAX
                        ? 'start'
                        : 'end'
                      : 'middle'
                  }
                  fill="var(--tr-green)"
                  fontSize={12}
                  fontWeight="700"
                >
                  μB
                </text>

                {/* X-axis caption */}
                <text
                  x={posteriorModel.padLeft + posteriorModel.plotW / 2}
                  y={posteriorModel.height - 4}
                  textAnchor="middle"
                  fill="var(--tr-muted)"
                  fontSize={12}
                  fontWeight="600"
                >
                  Taxa de conversão estimada (%)
                </text>
              </svg>
            </div>
          )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
