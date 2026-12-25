import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  AbSampleSizeResult,
  AbSignificanceResult,
  MdeSensitivityRow,
} from '../types/growth';

export interface AbCalculatorProps {
  initialDailyVisitors: number;
  initialBaselineRatePct: number;
  initialControlVisitors?: number;
  initialControlConversions?: number;
  initialVariantVisitors?: number;
  initialVariantConversions?: number;
  initialMdeRelativePct?: number;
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

function computeLocalSignificance(params: {
  controlVisitors: number;
  controlConversions: number;
  variantVisitors: number;
  variantConversions: number;
  confidenceLevelPct: number;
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
      bayesianProbBBeatsA: 50,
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

  // Bayesian Beta(c+1, n-c+1) normal approximation
  const muA = (cA + 1) / (nA + 2);
  const varA = ((cA + 1) * (nA - cA + 1)) / (Math.pow(nA + 2, 2) * (nA + 3));
  const muB = (cB + 1) / (nB + 2);
  const varB = ((cB + 1) * (nB - cB + 1)) / (Math.pow(nB + 2, 2) * (nB + 3));
  const bayesZ = (muB - muA) / Math.sqrt(Math.max(1e-12, varA + varB));
  const bayesianProbBBeatsA = Number((normCdf(bayesZ) * 100).toFixed(1));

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
    bayesianProbBBeatsA,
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
  onUseSampleSize,
}: AbCalculatorProps) {
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<CalculatorTab>('sample');

  // Sample planner state
  const [dailyVisitors, setDailyVisitors] = useState<number>(
    Math.max(10, Math.round(initialDailyVisitors || 500))
  );
  const [baselineRatePct, setBaselineRatePct] = useState<number>(
    Math.max(0.1, Number((initialBaselineRatePct || 3.2).toFixed(2)))
  );
  const [mdeRelativePct, setMdeRelativePct] = useState<number>(
    Math.max(1, Math.round(initialMdeRelativePct || 15))
  );
  const [confidenceLevelPct, setConfidenceLevelPct] = useState<number>(95);
  const [powerPct, setPowerPct] = useState<number>(80);
  const [variants, setVariants] = useState<number>(2);

  // Results analyzer state
  const [controlVisitors, setControlVisitors] = useState<number>(
    Math.max(0, initialControlVisitors)
  );
  const [controlConversions, setControlConversions] = useState<number>(
    Math.max(0, initialControlConversions)
  );
  const [variantVisitors, setVariantVisitors] = useState<number>(
    Math.max(0, initialVariantVisitors)
  );
  const [variantConversions, setVariantConversions] = useState<number>(
    Math.max(0, initialVariantConversions)
  );
  const [resultsConfidencePct, setResultsConfidencePct] = useState<number>(95);

  // Sync external initial props when project/experiment selection updates
  useEffect(() => {
    setDailyVisitors(Math.max(10, Math.round(initialDailyVisitors || 500)));
  }, [initialDailyVisitors]);

  useEffect(() => {
    setBaselineRatePct(
      Math.max(0.1, Number((initialBaselineRatePct || 3.2).toFixed(2)))
    );
  }, [initialBaselineRatePct]);

  useEffect(() => {
    if (typeof initialMdeRelativePct === 'number') {
      setMdeRelativePct(Math.max(1, Math.round(initialMdeRelativePct)));
    }
  }, [initialMdeRelativePct]);

  useEffect(() => {
    if (typeof initialControlVisitors === 'number') {
      setControlVisitors(Math.max(0, initialControlVisitors));
    }
  }, [initialControlVisitors]);

  useEffect(() => {
    if (typeof initialControlConversions === 'number') {
      setControlConversions(Math.max(0, initialControlConversions));
    }
  }, [initialControlConversions]);

  useEffect(() => {
    if (typeof initialVariantVisitors === 'number') {
      setVariantVisitors(Math.max(0, initialVariantVisitors));
    }
  }, [initialVariantVisitors]);

  useEffect(() => {
    if (typeof initialVariantConversions === 'number') {
      setVariantConversions(Math.max(0, initialVariantConversions));
    }
  }, [initialVariantConversions]);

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
      }),
    [
      controlVisitors,
      controlConversions,
      variantVisitors,
      variantConversions,
      resultsConfidencePct,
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
          setSignificanceResult(candidate as AbSignificanceResult);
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
    localSignificanceResult,
    controlVisitors,
    controlConversions,
    variantVisitors,
    variantConversions,
    resultsConfidencePct,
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
          <div className="tr-ab-grid">
            <div className="tr-field">
              <label className="tr-label" htmlFor={`${baseId}-daily`}>
                Visitantes diários na página
              </label>
              <input
                id={`${baseId}-daily`}
                className="tr-input"
                type="number"
                min={10}
                step={10}
                value={dailyVisitors}
                onChange={(e) =>
                  setDailyVisitors(Math.max(1, Number(e.target.value) || 1))
                }
              />
            </div>

            <div className="tr-field">
              <label className="tr-label" htmlFor={`${baseId}-baseline`}>
                Conversão base (%)
              </label>
              <input
                id={`${baseId}-baseline`}
                className="tr-input"
                type="number"
                min={0.1}
                max={95}
                step={0.1}
                value={baselineRatePct}
                onChange={(e) =>
                  setBaselineRatePct(
                    Math.min(95, Math.max(0.1, Number(e.target.value) || 0.1))
                  )
                }
              />
            </div>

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
        </div>
      )}

      {activeTab === 'results' && (
        <div
          id={resultsPanelId}
          role="tabpanel"
          aria-labelledby={resultsTabId}
          className="tr-ab-panel"
        >
          <div className="tr-ab-results-inputs">
            <fieldset className="tr-fieldset">
              <legend className="tr-legend">Controle (A)</legend>
              <div className="tr-ab-grid">
                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-ctrl-vis`}>
                    Visitantes (A)
                  </label>
                  <input
                    id={`${baseId}-ctrl-vis`}
                    className="tr-input"
                    type="number"
                    min={0}
                    step={1}
                    value={controlVisitors}
                    onChange={(e) =>
                      setControlVisitors(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                </div>
                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-ctrl-conv`}>
                    Conversões (A)
                  </label>
                  <input
                    id={`${baseId}-ctrl-conv`}
                    className="tr-input"
                    type="number"
                    min={0}
                    max={controlVisitors}
                    step={1}
                    value={controlConversions}
                    onChange={(e) =>
                      setControlConversions(
                        Math.max(0, Number(e.target.value) || 0)
                      )
                    }
                  />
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
              <div className="tr-ab-grid">
                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-var-vis`}>
                    Visitantes (B)
                  </label>
                  <input
                    id={`${baseId}-var-vis`}
                    className="tr-input"
                    type="number"
                    min={0}
                    step={1}
                    value={variantVisitors}
                    onChange={(e) =>
                      setVariantVisitors(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                </div>
                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-var-conv`}>
                    Conversões (B)
                  </label>
                  <input
                    id={`${baseId}-var-conv`}
                    className="tr-input"
                    type="number"
                    min={0}
                    max={variantVisitors}
                    step={1}
                    value={variantConversions}
                    onChange={(e) =>
                      setVariantConversions(
                        Math.max(0, Number(e.target.value) || 0)
                      )
                    }
                  />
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
          </div>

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
        </div>
      )}
    </section>
  );
}
