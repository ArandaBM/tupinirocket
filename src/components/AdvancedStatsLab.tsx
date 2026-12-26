import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { ExperimentProposal } from '../types/growth';
import type {
  EvaluatedGuardrail,
  GuardrailDecision,
  GuardrailDirection,
  GuardrailInput,
  GuardrailMatrixRequest,
  GuardrailMatrixResult,
  MultiVariantArmInput,
  MultiVariantRequest,
  MultiVariantResult,
  MultiVariantSrm,
  SequentialTestRequest,
  SequentialTestResult,
} from '../types/pack7';
import {
  IconAlert,
  IconCheck,
  IconCrescer,
  IconExperimentar,
  IconPlus,
  IconRefresh,
  IconTrash,
} from './BrandIcons';
import '../styles/pack7.css';

export interface AdvancedStatsLabProps {
  experiment: ExperimentProposal;
  baselineRatePct: number;
  onEvaluateSequential: (req: SequentialTestRequest) => Promise<SequentialTestResult>;
  onEvaluateMultiVariant: (req: MultiVariantRequest) => Promise<MultiVariantResult>;
  onEvaluateGuardrails: (req: GuardrailMatrixRequest) => Promise<GuardrailMatrixResult>;
}

type LabTabId = 'sequential' | 'multivariant' | 'guardrails';

const LAB_TABS: { id: LabTabId; label: string; shortLabel: string }[] = [
  {
    id: 'sequential',
    label: 'Teste Sequencial (mSPRT)',
    shortLabel: 'Sequencial (mSPRT)',
  },
  {
    id: 'multivariant',
    label: 'Multi-Variantes (A/B/C/n)',
    shortLabel: 'Multi-Variantes',
  },
  {
    id: 'guardrails',
    label: 'Matriz de Guardrails',
    shortLabel: 'Guardrails',
  },
];

const ALPHA_OPTIONS: { value: number; label: string }[] = [
  { value: 0.01, label: 'α = 0,01 (99%)' },
  { value: 0.05, label: 'α = 0,05 (95%)' },
  { value: 0.1, label: 'α = 0,10 (90%)' },
];

const TAU_PRESETS: { value: number; label: string }[] = [
  { value: 0.005, label: '0,005 (conservador)' },
  { value: 0.01, label: '0,010 (padrão)' },
  { value: 0.025, label: '0,025 (moderado)' },
  { value: 0.05, label: '0,050 (efeito amplo)' },
];

const DEBOUNCE_MS = 250;

function roundNum(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function formatNumberPt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value).toLocaleString('pt-BR');
}

function formatDecimalPt(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  return value.toFixed(decimals).replace('.', ',');
}

function formatPctPt(value: number, decimals = 2): string {
  return `${formatDecimalPt(value, decimals)}%`;
}

function formatSignedPctPt(value: number, decimals = 2, suffix = '%'): string {
  if (!Number.isFinite(value)) return `0${suffix}`;
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(decimals).replace('.', ',')}${suffix}`;
}

function formatPValuePt(p: number): string {
  if (!Number.isFinite(p)) return '1,0000';
  if (p < 0.0001) return '< 0,0001';
  return p.toFixed(4).replace('.', ',');
}

function normCdfApprox(x: number): number {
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

function estimateTwoPropPValue(
  cVis: number,
  cConv: number,
  vVis: number,
  vConv: number
): number {
  if (cVis <= 0 || vVis <= 0) return 0.032;
  const cSafe = Math.min(cVis, Math.max(0, cConv));
  const vSafe = Math.min(vVis, Math.max(0, vConv));
  const p1 = cSafe / cVis;
  const p2 = vSafe / vVis;
  const pooled = (cSafe + vSafe) / (cVis + vVis);
  const se = Math.sqrt(Math.max(1e-9, pooled * (1 - pooled) * (1 / cVis + 1 / vVis)));
  const z = Math.abs((p2 - p1) / se);
  return Math.min(1, Math.max(0.0001, roundNum(2 * (1 - normCdfApprox(z)), 4)));
}

function inferGuardrailDirection(name: string): GuardrailDirection {
  const lower = name.toLowerCase();
  if (
    lower.includes('receita') ||
    lower.includes('ticket') ||
    lower.includes('aov') ||
    lower.includes('margem') ||
    lower.includes('reten') ||
    lower.includes('nps') ||
    lower.includes('engaj') ||
    lower.includes('ltv') ||
    lower.includes('ativ')
  ) {
    return 'higher_is_better';
  }
  return 'lower_is_better';
}

function buildSeededArms(
  experiment: ExperimentProposal,
  baselineRatePct: number
): MultiVariantArmInput[] {
  const safeBaseline = Math.min(80, Math.max(0.5, baselineRatePct || 3.2));
  const hasCounts = experiment.controlVisitors > 0;
  const baseVisitors = hasCounts ? Math.max(100, experiment.controlVisitors) : 1500;
  const controlConversions = hasCounts
    ? Math.min(baseVisitors, Math.max(0, experiment.controlConversions))
    : Math.round(baseVisitors * (safeBaseline / 100));

  const controlRate =
    baseVisitors > 0 ? controlConversions / baseVisitors : safeBaseline / 100;

  const hasVariantCounts = experiment.variantVisitors > 0;
  const variantBVisitors = hasVariantCounts
    ? Math.max(100, experiment.variantVisitors)
    : baseVisitors;
  const liftFactorB = 1 + Math.max(5, experiment.expectedLiftPct || 15) / 100;
  const variantBConversions = hasVariantCounts
    ? Math.min(variantBVisitors, Math.max(0, experiment.variantConversions))
    : Math.min(variantBVisitors, Math.round(variantBVisitors * controlRate * liftFactorB));

  const liftFactorC = 1 + Math.max(3, (experiment.expectedLiftPct || 15) * 0.5) / 100;
  const variantCConversions = Math.min(
    baseVisitors,
    Math.round(baseVisitors * controlRate * liftFactorC)
  );

  return [
    {
      id: 'arm-a',
      name: 'Controle A',
      visitors: baseVisitors,
      conversions: controlConversions,
      expectedTrafficPct: 33.33,
    },
    {
      id: 'arm-b',
      name: 'Variante B',
      visitors: variantBVisitors,
      conversions: variantBConversions,
      expectedTrafficPct: 33.33,
    },
    {
      id: 'arm-c',
      name: 'Variante C',
      visitors: baseVisitors,
      conversions: variantCConversions,
      expectedTrafficPct: 33.34,
    },
  ];
}

function rebalanceTrafficEqual(arms: MultiVariantArmInput[]): MultiVariantArmInput[] {
  const count = arms.length;
  if (count === 0) return arms;
  const baseShare = Math.floor((10000 / count)) / 100;
  const remainder = roundNum(100 - baseShare * count, 2);
  return arms.map((arm, idx) => ({
    ...arm,
    expectedTrafficPct: idx === count - 1 ? roundNum(baseShare + remainder, 2) : baseShare,
  }));
}

function buildSeededGuardrails(experiment: ExperimentProposal): GuardrailInput[] {
  const firstMetricName =
    experiment.guardrailMetric?.trim() || 'Taxa de rejeição / Cancelamento';
  const firstDir = inferGuardrailDirection(firstMetricName);

  return [
    {
      id: 'gr-1',
      name: firstMetricName,
      unit: '%',
      controlValue: firstDir === 'higher_is_better' ? 145 : 18.4,
      variantValue: firstDir === 'higher_is_better' ? 143 : 18.7,
      direction: firstDir,
      maxAllowedDegradationPct: 5,
      pValue: 0.41,
    },
    {
      id: 'gr-2',
      name: 'Latência / Tempo de carregamento',
      unit: 'ms',
      controlValue: 420,
      variantValue: 448,
      direction: 'lower_is_better',
      maxAllowedDegradationPct: 10,
      pValue: 0.16,
    },
  ];
}

function buildSeededPrimary(
  experiment: ExperimentProposal,
  baselineRatePct: number
): GuardrailMatrixRequest['primary'] {
  const safeBaseline = Math.min(80, Math.max(0.5, baselineRatePct || 3.2));
  const controlRate =
    experiment.controlVisitors > 0
      ? roundNum((experiment.controlConversions / experiment.controlVisitors) * 100, 2)
      : roundNum(safeBaseline, 2);

  const variantRate =
    experiment.variantVisitors > 0
      ? roundNum((experiment.variantConversions / experiment.variantVisitors) * 100, 2)
      : roundNum(controlRate * (1 + Math.max(5, experiment.expectedLiftPct || 15) / 100), 2);

  const pValue = estimateTwoPropPValue(
    experiment.controlVisitors,
    experiment.controlConversions,
    experiment.variantVisitors,
    experiment.variantConversions
  );

  return {
    name: experiment.primaryMetric?.trim() || 'Taxa de conversão principal',
    controlRatePct: controlRate,
    variantRatePct: variantRate,
    pValue,
    isSignificant: pValue <= 0.05,
    minDesiredLiftPct: Math.max(1, Math.round(experiment.expectedLiftPct || 5)),
  };
}

function getSequentialVerdictMeta(verdict: SequentialTestResult['verdict']): {
  fallbackLabel: string;
  modifierClass: string;
} {
  switch (verdict) {
    case 'stop_winner':
      return {
        fallbackLabel: 'Parar e lançar',
        modifierClass: 'is-stop-winner',
      };
    case 'stop_control':
      return {
        fallbackLabel: 'Parar (controle vence)',
        modifierClass: 'is-stop-control',
      };
    case 'continue_collecting':
      return {
        fallbackLabel: 'Continuar coletando',
        modifierClass: 'is-continue',
      };
    default:
      return {
        fallbackLabel: 'Dados insuficientes',
        modifierClass: 'is-needs-data',
      };
  }
}

function getDecisionMeta(decision: GuardrailDecision): {
  fallbackLabel: string;
  modifierClass: string;
} {
  switch (decision) {
    case 'ship':
      return { fallbackLabel: 'Lançar', modifierClass: 'is-ship' };
    case 'iterate':
      return { fallbackLabel: 'Iterar', modifierClass: 'is-iterate' };
    case 'rollback':
      return { fallbackLabel: 'Reverter', modifierClass: 'is-rollback' };
    default:
      return { fallbackLabel: 'Aguardar', modifierClass: 'is-wait' };
  }
}

function getGuardrailStatusLabel(status: EvaluatedGuardrail['status']): string {
  switch (status) {
    case 'ok':
      return 'Aprovado';
    case 'warning':
      return 'Atenção';
    case 'violated':
      return 'Violado';
  }
}

function IconClock({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function IconShield({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

export function AdvancedStatsLab({
  experiment,
  baselineRatePct,
  onEvaluateSequential,
  onEvaluateMultiVariant,
  onEvaluateGuardrails,
}: AdvancedStatsLabProps) {
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<LabTabId>('sequential');
  const tabRefs = useRef<Record<LabTabId, HTMLButtonElement | null>>({
    sequential: null,
    multivariant: null,
    guardrails: null,
  });

  // =========================================================================
  // Aba 1: Estado do Teste Sequencial (mSPRT)
  // =========================================================================
  const [seqControlVisitors, setSeqControlVisitors] = useState<number>(
    Math.max(0, experiment.controlVisitors)
  );
  const [seqControlConversions, setSeqControlConversions] = useState<number>(
    Math.max(0, experiment.controlConversions)
  );
  const [seqVariantVisitors, setSeqVariantVisitors] = useState<number>(
    Math.max(0, experiment.variantVisitors)
  );
  const [seqVariantConversions, setSeqVariantConversions] = useState<number>(
    Math.max(0, experiment.variantConversions)
  );
  const [seqAlpha, setSeqAlpha] = useState<number>(0.05);
  const [seqTau, setSeqTau] = useState<number>(0.01);

  const [seqResult, setSeqResult] = useState<SequentialTestResult | null>(null);
  const [seqLoading, setSeqLoading] = useState<boolean>(false);
  const [seqError, setSeqError] = useState<string | null>(null);
  const seqRequestCounter = useRef<number>(0);
  const [seqRetryTick, setSeqRetryTick] = useState<number>(0);

  // =========================================================================
  // Aba 2: Estado Multi-Variantes (A/B/C/n)
  // =========================================================================
  const [mvArms, setMvArms] = useState<MultiVariantArmInput[]>(() =>
    buildSeededArms(experiment, baselineRatePct)
  );
  const [mvAlpha, setMvAlpha] = useState<number>(0.05);

  const [mvResult, setMvResult] = useState<MultiVariantResult | null>(null);
  const [mvLoading, setMvLoading] = useState<boolean>(false);
  const [mvError, setMvError] = useState<string | null>(null);
  const mvRequestCounter = useRef<number>(0);
  const [mvRetryTick, setMvRetryTick] = useState<number>(0);

  // =========================================================================
  // Aba 3: Estado da Matriz de Guardrails
  // =========================================================================
  const [grPrimary, setGrPrimary] = useState<GuardrailMatrixRequest['primary']>(() =>
    buildSeededPrimary(experiment, baselineRatePct)
  );
  const [grGuardrails, setGrGuardrails] = useState<GuardrailInput[]>(() =>
    buildSeededGuardrails(experiment)
  );

  const [grResult, setGrResult] = useState<GuardrailMatrixResult | null>(null);
  const [grLoading, setGrLoading] = useState<boolean>(false);
  const [grError, setGrError] = useState<string | null>(null);
  const grRequestCounter = useRef<number>(0);
  const [grRetryTick, setGrRetryTick] = useState<number>(0);

  // Sincroniza quando o experimento ativo muda
  useEffect(() => {
    setSeqControlVisitors(Math.max(0, experiment.controlVisitors));
    setSeqControlConversions(Math.max(0, experiment.controlConversions));
    setSeqVariantVisitors(Math.max(0, experiment.variantVisitors));
    setSeqVariantConversions(Math.max(0, experiment.variantConversions));

    setMvArms(buildSeededArms(experiment, baselineRatePct));
    setGrPrimary(buildSeededPrimary(experiment, baselineRatePct));
    setGrGuardrails(buildSeededGuardrails(experiment));
  }, [experiment.id, baselineRatePct]);

  // Chamada debounced (250ms) — Teste Sequencial
  useEffect(() => {
    const reqId = ++seqRequestCounter.current;
    setSeqLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await onEvaluateSequential({
          controlVisitors: Math.max(0, Math.round(seqControlVisitors)),
          controlConversions: Math.max(
            0,
            Math.min(seqControlVisitors, Math.round(seqControlConversions))
          ),
          variantVisitors: Math.max(0, Math.round(seqVariantVisitors)),
          variantConversions: Math.max(
            0,
            Math.min(seqVariantVisitors, Math.round(seqVariantConversions))
          ),
          alpha: seqAlpha,
          tau: Math.max(0.0005, seqTau),
        });
        if (seqRequestCounter.current !== reqId) return;
        setSeqResult(result);
        setSeqError(null);
      } catch (err) {
        if (seqRequestCounter.current !== reqId) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível calcular o teste sequencial no momento.';
        setSeqError(msg);
      } finally {
        if (seqRequestCounter.current === reqId) {
          setSeqLoading(false);
        }
      }
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [
    seqControlVisitors,
    seqControlConversions,
    seqVariantVisitors,
    seqVariantConversions,
    seqAlpha,
    seqTau,
    seqRetryTick,
    onEvaluateSequential,
  ]);

  // Chamada debounced (250ms) — Multi-Variantes
  useEffect(() => {
    const reqId = ++mvRequestCounter.current;
    setMvLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const sanitizedArms = mvArms.map((arm) => ({
          ...arm,
          name: arm.name.trim() || 'Braço sem nome',
          visitors: Math.max(0, Math.round(arm.visitors)),
          conversions: Math.max(0, Math.min(arm.visitors, Math.round(arm.conversions))),
        }));
        const result = await onEvaluateMultiVariant({
          variants: sanitizedArms,
          alpha: mvAlpha,
        });
        if (mvRequestCounter.current !== reqId) return;
        setMvResult(result);
        setMvError(null);
      } catch (err) {
        if (mvRequestCounter.current !== reqId) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível avaliar os braços multi-variantes no momento.';
        setMvError(msg);
      } finally {
        if (mvRequestCounter.current === reqId) {
          setMvLoading(false);
        }
      }
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [mvArms, mvAlpha, mvRetryTick, onEvaluateMultiVariant]);

  // Chamada debounced (250ms) — Matriz de Guardrails
  useEffect(() => {
    const reqId = ++grRequestCounter.current;
    setGrLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await onEvaluateGuardrails({
          primary: {
            ...grPrimary,
            name: grPrimary.name.trim() || 'Métrica principal',
            isSignificant: grPrimary.pValue <= 0.05,
          },
          guardrails: grGuardrails.map((g, idx) => ({
            ...g,
            name: g.name.trim() || `Guardrail ${idx + 1}`,
          })),
        });
        if (grRequestCounter.current !== reqId) return;
        setGrResult(result);
        setGrError(null);
      } catch (err) {
        if (grRequestCounter.current !== reqId) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível avaliar a matriz de guardrails no momento.';
        setGrError(msg);
      } finally {
        if (grRequestCounter.current === reqId) {
          setGrLoading(false);
        }
      }
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [grPrimary, grGuardrails, grRetryTick, onEvaluateGuardrails]);

  // Navegação acessível por teclado nas abas (setas, Home, End)
  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % LAB_TABS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + LAB_TABS.length) % LAB_TABS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = LAB_TABS.length - 1;
      }

      if (nextIndex === null) return;
      event.preventDefault();
      const targetTab = LAB_TABS[nextIndex];
      setActiveTab(targetTab.id);
      tabRefs.current[targetTab.id]?.focus();
    },
    []
  );

  // Modelo visual da barra de Intervalo de Confiança Sequencial relativo a 0
  const ciVisual = useMemo(() => {
    if (!seqResult) return null;
    const low = seqResult.ciLowPct;
    const high = seqResult.ciHighPct;
    const lift = seqResult.absoluteLiftPct;
    const maxAbs = Math.max(1.2, Math.abs(low), Math.abs(high), Math.abs(lift));
    const bound = roundNum(maxAbs * 1.25, 2);
    const minBound = -bound;
    const maxBound = bound;
    const span = maxBound - minBound;

    const toPct = (val: number) =>
      Math.min(100, Math.max(0, ((val - minBound) / span) * 100));

    const zeroLeftPct = toPct(0);
    const lowLeftPct = toPct(Math.min(low, high));
    const highLeftPct = toPct(Math.max(low, high));
    const barWidthPct = Math.max(2, highLeftPct - lowLeftPct);
    const pointLeftPct = toPct(lift);

    const toneClass =
      low > 0 ? 'is-positive' : high < 0 ? 'is-negative' : 'is-neutral';

    const relationNote =
      low > 0
        ? 'O intervalo está integralmente acima de zero (ganho positivo consistente).'
        : high < 0
          ? 'O intervalo está integralmente abaixo de zero (variação desfavorável).'
          : 'O intervalo cruza o ponto zero; ainda não exclui efeito nulo.';

    return {
      minBound,
      maxBound,
      zeroLeftPct,
      lowLeftPct,
      barWidthPct,
      pointLeftPct,
      toneClass,
      relationNote,
    };
  }, [seqResult]);

  // Handlers Multi-Variantes
  const handleAddArm = () => {
    if (mvArms.length >= 5) return;
    const letters = ['A', 'B', 'C', 'D', 'E'];
    const nextLetter = letters[mvArms.length] ?? String(mvArms.length + 1);
    const controlArm = mvArms[0];
    const baseVisitors = Math.max(100, controlArm?.visitors || 1500);
    const baseRate =
      controlArm && controlArm.visitors > 0
        ? controlArm.conversions / controlArm.visitors
        : Math.max(0.01, baselineRatePct / 100);

    const nextArm: MultiVariantArmInput = {
      id: `arm-${nextLetter.toLowerCase()}-${Date.now()}`,
      name: `Variante ${nextLetter}`,
      visitors: baseVisitors,
      conversions: Math.min(baseVisitors, Math.round(baseVisitors * baseRate * 1.1)),
      expectedTrafficPct: 20,
    };
    setMvArms((prev) => rebalanceTrafficEqual([...prev, nextArm]));
  };

  const handleRemoveArm = (armId: string) => {
    setMvArms((prev) => {
      if (prev.length <= 2) return prev;
      const filtered = prev.filter((item) => item.id !== armId);
      return rebalanceTrafficEqual(filtered);
    });
  };

  const handleUpdateArm = (armId: string, patch: Partial<MultiVariantArmInput>) => {
    setMvArms((prev) =>
      prev.map((arm) => (arm.id === armId ? { ...arm, ...patch } : arm))
    );
  };

  const trafficSum = useMemo(
    () =>
      roundNum(
        mvArms.reduce((acc, arm) => acc + (Number(arm.expectedTrafficPct) || 0), 0),
        1
      ),
    [mvArms]
  );

  // Handlers Guardrails
  const handleAddGuardrail = () => {
    if (grGuardrails.length >= 4) return;
    const templates: Array<Omit<GuardrailInput, 'id'>> = [
      {
        name: 'Taxa de erro no checkout',
        unit: '%',
        controlValue: 1.2,
        variantValue: 1.15,
        direction: 'lower_is_better',
        maxAllowedDegradationPct: 10,
        pValue: 0.55,
      },
      {
        name: 'Ticket médio (AOV)',
        unit: 'R$',
        controlValue: 189,
        variantValue: 192,
        direction: 'higher_is_better',
        maxAllowedDegradationPct: 5,
        pValue: 0.34,
      },
    ];
    const template = templates[grGuardrails.length % templates.length];
    setGrGuardrails((prev) => [
      ...prev,
      {
        id: `gr-${Date.now()}`,
        ...template,
      },
    ]);
  };

  const handleRemoveGuardrail = (index: number) => {
    setGrGuardrails((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleUpdateGuardrail = (index: number, patch: Partial<GuardrailInput>) => {
    setGrGuardrails((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const isBusy =
    (activeTab === 'sequential' && seqLoading) ||
    (activeTab === 'multivariant' && mvLoading) ||
    (activeTab === 'guardrails' && grLoading);

  const renderSrmBadgeIcon = (severity: MultiVariantSrm['severity']) => {
    if (severity === 'ok') return <IconCheck size={16} />;
    return <IconAlert size={16} />;
  };

  const controlOverflow = seqControlConversions > seqControlVisitors;
  const variantOverflow = seqVariantConversions > seqVariantVisitors;

  return (
    <section
      className="tr-adv-lab"
      aria-labelledby={`${baseId}-heading`}
    >
      <header className="tr-adv-header">
        <div className="tr-adv-title-group">
          <div className="tr-adv-eyebrow">
            <IconExperimentar size={16} />
            <span>Laboratório Estatístico Avançado · TupiniRocket</span>
          </div>
          <h3 id={`${baseId}-heading`} className="tr-adv-title">
            Rigor de decisão para «{experiment.title}»
          </h3>
          <p className="tr-adv-subtitle">
            Monitoramento sequencial sem armadilha de peeking, comparação de múltiplos braços com
            controle de falso positivo e matriz de decisão por guardrails.
          </p>
        </div>

        <div className="tr-adv-status-pill" aria-live="polite">
          <span className={`tr-adv-status-dot ${isBusy ? 'is-loading' : 'is-ready'}`} aria-hidden="true" />
          <span>{isBusy ? 'Calculando modelo...' : 'Análise pronta'}</span>
        </div>
      </header>

      {/* Abas acessíveis com navegação por teclado */}
      <div
        className="tr-adv-tablist"
        role="tablist"
        aria-label="Ferramentas estatísticas avançadas"
      >
        {LAB_TABS.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              className={`tr-adv-tab ${isSelected ? 'is-active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
            >
              <span className="tr-adv-tab-full">{tab.label}</span>
              <span className="tr-adv-tab-short">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* =================================================================
          ABA 1: Teste Sequencial (mSPRT)
         ================================================================= */}
      {activeTab === 'sequential' && (
        <div
          id={`${baseId}-panel-sequential`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-sequential`}
          className="tr-adv-panel"
        >
          <div className="tr-adv-split-layout">
            {/* Coluna de entradas */}
            <div className="tr-adv-card-inset">
              <div className="tr-adv-section-head">
                <h4 className="tr-adv-section-title">Dados acumulados &amp; parâmetros mSPRT</h4>
                {seqControlVisitors === 0 && seqVariantVisitors === 0 ? (
                  <button
                    type="button"
                    className="tr-adv-btn tr-adv-btn-ghost tr-adv-btn-sm"
                    onClick={() => {
                      setSeqControlVisitors(1800);
                      setSeqControlConversions(58);
                      setSeqVariantVisitors(1820);
                      setSeqVariantConversions(83);
                    }}
                  >
                    Simular peeking
                  </button>
                ) : null}
              </div>

              <div className="tr-adv-form-grid">
                <div className="tr-adv-field">
                  <label className="tr-adv-label" htmlFor={`${baseId}-seq-c-vis`}>
                    Visitantes Controle (A)
                  </label>
                  <input
                    id={`${baseId}-seq-c-vis`}
                    type="number"
                    min={0}
                    className="tr-adv-input"
                    value={seqControlVisitors}
                    onChange={(e) =>
                      setSeqControlVisitors(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                </div>

                <div className="tr-adv-field">
                  <label className="tr-adv-label" htmlFor={`${baseId}-seq-c-conv`}>
                    Conversões Controle (A)
                  </label>
                  <input
                    id={`${baseId}-seq-c-conv`}
                    type="number"
                    min={0}
                    className="tr-adv-input"
                    value={seqControlConversions}
                    onChange={(e) =>
                      setSeqControlConversions(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                  {controlOverflow ? (
                    <span className="tr-adv-field-warn">
                      Conversões ajustadas ao limite de visitantes na avaliação.
                    </span>
                  ) : null}
                </div>

                <div className="tr-adv-field">
                  <label className="tr-adv-label" htmlFor={`${baseId}-seq-v-vis`}>
                    Visitantes Variante (B)
                  </label>
                  <input
                    id={`${baseId}-seq-v-vis`}
                    type="number"
                    min={0}
                    className="tr-adv-input"
                    value={seqVariantVisitors}
                    onChange={(e) =>
                      setSeqVariantVisitors(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                </div>

                <div className="tr-adv-field">
                  <label className="tr-adv-label" htmlFor={`${baseId}-seq-v-conv`}>
                    Conversões Variante (B)
                  </label>
                  <input
                    id={`${baseId}-seq-v-conv`}
                    type="number"
                    min={0}
                    className="tr-adv-input"
                    value={seqVariantConversions}
                    onChange={(e) =>
                      setSeqVariantConversions(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                  {variantOverflow ? (
                    <span className="tr-adv-field-warn">
                      Conversões ajustadas ao limite de visitantes na avaliação.
                    </span>
                  ) : null}
                </div>

                <div className="tr-adv-field">
                  <label className="tr-adv-label" htmlFor={`${baseId}-seq-alpha`}>
                    Nível de significância (α)
                  </label>
                  <select
                    id={`${baseId}-seq-alpha`}
                    className="tr-adv-select"
                    value={seqAlpha}
                    onChange={(e) => setSeqAlpha(Number(e.target.value))}
                  >
                    {ALPHA_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="tr-adv-field">
                  <label className="tr-adv-label" htmlFor={`${baseId}-seq-tau`}>
                    Prior de mistura (τ)
                  </label>
                  <input
                    id={`${baseId}-seq-tau`}
                    type="number"
                    min={0.001}
                    max={0.5}
                    step={0.001}
                    className="tr-adv-input"
                    value={seqTau}
                    onChange={(e) =>
                      setSeqTau(
                        Math.min(0.5, Math.max(0.001, Number(e.target.value) || 0.01))
                      )
                    }
                  />
                  <div className="tr-adv-chip-row" aria-label="Atalhos de prior tau">
                    {TAU_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        className={`tr-adv-chip-btn ${
                          Math.abs(seqTau - preset.value) < 0.0001 ? 'is-selected' : ''
                        }`}
                        onClick={() => setSeqTau(preset.value)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Coluna de resultados */}
            <div className="tr-adv-results-col">
              {seqError ? (
                <div className="tr-adv-error-banner" role="alert">
                  <div className="tr-adv-error-body">
                    <IconAlert size={18} />
                    <div>
                      <strong>Falha temporária na avaliação sequencial</strong>
                      <p>{seqError}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tr-adv-btn tr-adv-btn-ghost tr-adv-btn-sm"
                    onClick={() => setSeqRetryTick((n) => n + 1)}
                  >
                    <IconRefresh size={15} />
                    Tentar novamente
                  </button>
                </div>
              ) : null}

              {seqResult ? (
                <>
                  {/* Banner de Veredicto */}
                  {(() => {
                    const meta = getSequentialVerdictMeta(seqResult.verdict);
                    return (
                      <div className={`tr-adv-verdict-box ${meta.modifierClass}`}>
                        <div className="tr-adv-verdict-top">
                          <span className={`tr-adv-badge ${meta.modifierClass}`}>
                            {seqResult.verdict === 'stop_winner' ? (
                              <IconCheck size={14} />
                            ) : seqResult.verdict === 'stop_control' ? (
                              <IconShield size={14} />
                            ) : seqResult.verdict === 'continue_collecting' ? (
                              <IconClock size={14} />
                            ) : (
                              <IconAlert size={14} />
                            )}
                            <span>{seqResult.verdictLabel || meta.fallbackLabel}</span>
                          </span>
                          <span className="tr-adv-mono-meta">
                            Λ = {formatDecimalPt(seqResult.likelihoodRatio, 2)} · α ={' '}
                            {formatDecimalPt(seqResult.alpha, 2)} · τ ={' '}
                            {formatDecimalPt(seqResult.tau, 3)}
                          </span>
                        </div>
                        <p className="tr-adv-verdict-summary">{seqResult.verdictSummary}</p>
                      </div>
                    );
                  })()}

                  {/* Destaque dourado quando Armadilha de Peeking é detectada */}
                  {seqResult.peekingTrapDetected ? (
                    <div className="tr-adv-peeking-alert" role="status">
                      <span className="tr-adv-peeking-icon" aria-hidden="true">
                        <IconAlert size={20} />
                      </span>
                      <div className="tr-adv-peeking-content">
                        <strong>Armadilha de peeking detectada!</strong>
                        <p>
                          O p-value tradicional (horizonte fixo) já cruzou o limiar{' '}
                          {formatDecimalPt(seqResult.alpha, 2)}, mas o p-value sequencial{' '}
                          <em>always-valid</em> ainda não confirma significância. Encerrar agora
                          eleva o risco de falso positivo.
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {/* Comparação lado a lado: Always-Valid vs Naive */}
                  <div className="tr-adv-compare-grid">
                    <div
                      className={`tr-adv-metric-card ${
                        seqResult.alwaysValidPValue <= seqResult.alpha
                          ? 'is-significant'
                          : ''
                      }`}
                    >
                      <span className="tr-adv-metric-eyebrow">
                        p-value Sequencial (always-valid)
                      </span>
                      <strong className="tr-adv-metric-big">
                        {formatPValuePt(seqResult.alwaysValidPValue)}
                      </strong>
                      <span className="tr-adv-metric-sub">
                        {seqResult.alwaysValidPValue <= seqResult.alpha ? (
                          <>
                            <IconCheck size={14} /> Evidência válida para decisão contínua (≤{' '}
                            {formatDecimalPt(seqResult.alpha, 2)})
                          </>
                        ) : (
                          <>
                            <IconClock size={14} /> Acima de α ({formatDecimalPt(seqResult.alpha, 2)}
                            ) — seguir coletando
                          </>
                        )}
                      </span>
                    </div>

                    <div
                      className={`tr-adv-metric-card ${
                        seqResult.peekingTrapDetected ? 'is-trap' : ''
                      }`}
                    >
                      <span className="tr-adv-metric-eyebrow">
                        p-value Naive (horizonte fixo)
                      </span>
                      <strong className="tr-adv-metric-big">
                        {formatPValuePt(seqResult.naivePValue)}
                      </strong>
                      <span className="tr-adv-metric-sub">
                        {seqResult.peekingTrapDetected ? (
                          <>
                            <IconAlert size={14} /> Falso sinal se interrompido antes do prazo
                          </>
                        ) : seqResult.naivePValue <= seqResult.alpha ? (
                          <>
                            <IconCheck size={14} /> Significativo também sob horizonte fixo
                          </>
                        ) : (
                          <>
                            <IconClock size={14} /> Ainda sem significância fixa
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Resumo de taxas e lift */}
                  <div className="tr-adv-kpi-strip">
                    <div className="tr-adv-kpi-cell">
                      <span className="tr-adv-kpi-label">Taxa Controle A</span>
                      <strong className="tr-adv-kpi-val">
                        {formatPctPt(seqResult.controlRatePct, 2)}
                      </strong>
                    </div>
                    <div className="tr-adv-kpi-cell">
                      <span className="tr-adv-kpi-label">Taxa Variante B</span>
                      <strong className="tr-adv-kpi-val">
                        {formatPctPt(seqResult.variantRatePct, 2)}
                      </strong>
                    </div>
                    <div className="tr-adv-kpi-cell">
                      <span className="tr-adv-kpi-label">Lift absoluto</span>
                      <strong className="tr-adv-kpi-val">
                        {formatSignedPctPt(seqResult.absoluteLiftPct, 2, ' p.p.')}
                      </strong>
                    </div>
                    <div className="tr-adv-kpi-cell">
                      <span className="tr-adv-kpi-label">Lift relativo</span>
                      <strong className="tr-adv-kpi-val">
                        {formatSignedPctPt(seqResult.relativeLiftPct, 2, '%')}
                      </strong>
                    </div>
                  </div>

                  {/* Barra visual do intervalo de confiança sequencial relativo a 0 */}
                  {ciVisual ? (
                    <div
                      className="tr-adv-ci-box"
                      role="region"
                      aria-label={`Intervalo de confiança sequencial de ${formatSignedPctPt(
                        seqResult.ciLowPct,
                        2,
                        ' p.p.'
                      )} até ${formatSignedPctPt(seqResult.ciHighPct, 2, ' p.p.')}`}
                    >
                      <div className="tr-adv-ci-head">
                        <span className="tr-adv-ci-title">
                          Intervalo de confiança sequencial (always-valid)
                        </span>
                        <span className="tr-adv-ci-range">
                          [{formatSignedPctPt(seqResult.ciLowPct, 2, ' p.p.')} ;{' '}
                          {formatSignedPctPt(seqResult.ciHighPct, 2, ' p.p.')}]
                        </span>
                      </div>

                      <div className="tr-adv-ci-track-wrap">
                        <div className="tr-adv-ci-track">
                          <div
                            className="tr-adv-ci-zero-line"
                            style={{ left: `${ciVisual.zeroLeftPct}%` }}
                            aria-hidden="true"
                          />
                          <div
                            className={`tr-adv-ci-bar ${ciVisual.toneClass}`}
                            style={{
                              left: `${ciVisual.lowLeftPct}%`,
                              width: `${ciVisual.barWidthPct}%`,
                            }}
                            aria-hidden="true"
                          />
                          <div
                            className={`tr-adv-ci-point ${ciVisual.toneClass}`}
                            style={{ left: `${ciVisual.pointLeftPct}%` }}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="tr-adv-ci-scale">
                          <span>{formatSignedPctPt(ciVisual.minBound, 1, ' p.p.')}</span>
                          <span className="tr-adv-ci-zero-label">0 (sem efeito)</span>
                          <span>{formatSignedPctPt(ciVisual.maxBound, 1, ' p.p.')}</span>
                        </div>
                      </div>
                      <p className="tr-adv-ci-note">{ciVisual.relationNote}</p>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="tr-adv-empty-state">
                  {seqLoading
                    ? 'Calculando estatísticas sequenciais...'
                    : 'Informe os dados do experimento para iniciar a avaliação sequencial.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          ABA 2: Multi-Variantes (A/B/C/n)
         ================================================================= */}
      {activeTab === 'multivariant' && (
        <div
          id={`${baseId}-panel-multivariant`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-multivariant`}
          className="tr-adv-panel"
        >
          {/* Barra de configuração */}
          <div className="tr-adv-mv-toolbar">
            <div className="tr-adv-mv-controls">
              <div className="tr-adv-field tr-adv-field-inline">
                <label className="tr-adv-label" htmlFor={`${baseId}-mv-alpha`}>
                  Nível α
                </label>
                <select
                  id={`${baseId}-mv-alpha`}
                  className="tr-adv-select"
                  value={mvAlpha}
                  onChange={(e) => setMvAlpha(Number(e.target.value))}
                >
                  {ALPHA_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <span className="tr-adv-mv-count-badge">
                {mvArms.length} de 5 braços ativos · Soma esperada:{' '}
                {formatPctPt(trafficSum, 1)}
              </span>
            </div>

            <div className="tr-adv-mv-actions">
              <button
                type="button"
                className="tr-adv-btn tr-adv-btn-ghost tr-adv-btn-sm"
                onClick={() => setMvArms((prev) => rebalanceTrafficEqual(prev))}
              >
                Equalizar tráfego
              </button>
              <button
                type="button"
                className="tr-adv-btn tr-adv-btn-primary tr-adv-btn-sm"
                disabled={mvArms.length >= 5}
                onClick={handleAddArm}
              >
                <IconPlus size={15} />
                Adicionar variante
              </button>
            </div>
          </div>

          {/* Editor de 2 a 5 braços */}
          <div className="tr-adv-arms-grid" role="group" aria-label="Editor de braços do experimento">
            {mvArms.map((arm, idx) => {
              const isControl = idx === 0;
              const armRate =
                arm.visitors > 0 ? (Math.min(arm.visitors, arm.conversions) / arm.visitors) * 100 : 0;
              return (
                <div
                  key={arm.id}
                  className={`tr-adv-arm-card ${isControl ? 'is-control' : ''}`}
                >
                  <div className="tr-adv-arm-head">
                    <span
                      className={`tr-adv-badge ${
                        isControl ? 'is-navy' : 'is-blue'
                      }`}
                    >
                      {isControl ? 'Controle' : `Braço ${idx + 1}`}
                    </span>
                    <div className="tr-adv-arm-head-right">
                      <span className="tr-adv-arm-rate">Taxa: {formatPctPt(armRate, 2)}</span>
                      {!isControl && mvArms.length > 2 ? (
                        <button
                          type="button"
                          className="tr-adv-icon-btn"
                          aria-label={`Remover ${arm.name}`}
                          onClick={() => handleRemoveArm(arm.id)}
                        >
                          <IconTrash size={15} />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="tr-adv-arm-fields">
                    <div className="tr-adv-field">
                      <label className="tr-adv-label" htmlFor={`${baseId}-arm-name-${arm.id}`}>
                        Nome
                      </label>
                      <input
                        id={`${baseId}-arm-name-${arm.id}`}
                        type="text"
                        maxLength={40}
                        className="tr-adv-input"
                        value={arm.name}
                        onChange={(e) => handleUpdateArm(arm.id, { name: e.target.value })}
                      />
                    </div>

                    <div className="tr-adv-arm-num-row">
                      <div className="tr-adv-field">
                        <label className="tr-adv-label" htmlFor={`${baseId}-arm-vis-${arm.id}`}>
                          Visitantes
                        </label>
                        <input
                          id={`${baseId}-arm-vis-${arm.id}`}
                          type="number"
                          min={0}
                          className="tr-adv-input"
                          value={arm.visitors}
                          onChange={(e) =>
                            handleUpdateArm(arm.id, {
                              visitors: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </div>

                      <div className="tr-adv-field">
                        <label className="tr-adv-label" htmlFor={`${baseId}-arm-conv-${arm.id}`}>
                          Conversões
                        </label>
                        <input
                          id={`${baseId}-arm-conv-${arm.id}`}
                          type="number"
                          min={0}
                          className="tr-adv-input"
                          value={arm.conversions}
                          onChange={(e) =>
                            handleUpdateArm(arm.id, {
                              conversions: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </div>

                      <div className="tr-adv-field">
                        <label className="tr-adv-label" htmlFor={`${baseId}-arm-pct-${arm.id}`}>
                          Tráfego esp. (%)
                        </label>
                        <input
                          id={`${baseId}-arm-pct-${arm.id}`}
                          type="number"
                          min={1}
                          max={99}
                          step={0.5}
                          className="tr-adv-input"
                          value={arm.expectedTrafficPct ?? roundNum(100 / mvArms.length, 1)}
                          onChange={(e) =>
                            handleUpdateArm(arm.id, {
                              expectedTrafficPct: Math.min(
                                99,
                                Math.max(1, Number(e.target.value) || 1)
                              ),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {mvError ? (
            <div className="tr-adv-error-banner" role="alert">
              <div className="tr-adv-error-body">
                <IconAlert size={18} />
                <div>
                  <strong>Falha na avaliação multi-variantes</strong>
                  <p>{mvError}</p>
                </div>
              </div>
              <button
                type="button"
                className="tr-adv-btn tr-adv-btn-ghost tr-adv-btn-sm"
                onClick={() => setMvRetryTick((n) => n + 1)}
              >
                <IconRefresh size={15} />
                Tentar novamente
              </button>
            </div>
          ) : null}

          {mvResult ? (
            <div className="tr-adv-mv-results">
              {/* Resumo Omnibus + SRM Multi-Braço */}
              <div className="tr-adv-mv-banners">
                <div
                  className={`tr-adv-summary-box ${
                    mvResult.omnibusSignificant ? 'is-ok' : 'is-neutral'
                  }`}
                >
                  <div className="tr-adv-summary-head">
                    <span className="tr-adv-summary-title">
                      {mvResult.omnibusSignificant ? (
                        <IconCheck size={17} />
                      ) : (
                        <IconClock size={17} />
                      )}
                      <span>Teste Omnibus Qui-quadrado</span>
                    </span>
                    <span
                      className={`tr-adv-badge ${
                        mvResult.omnibusSignificant ? 'is-green' : 'is-muted'
                      }`}
                    >
                      {mvResult.omnibusSignificant
                        ? 'Diferença global detectada'
                        : 'Sem diferença global'}
                    </span>
                  </div>
                  <p className="tr-adv-summary-meta">
                    χ² = <strong>{formatDecimalPt(mvResult.omnibusChiSquare, 3)}</strong> · p ={' '}
                    <strong>{formatPValuePt(mvResult.omnibusPValue)}</strong> · Total:{' '}
                    {formatNumberPt(mvResult.totalVisitors)} visitantes /{' '}
                    {formatNumberPt(mvResult.totalConversions)} conversões
                  </p>
                </div>

                <div className={`tr-adv-srm-box is-${mvResult.srm.severity}`}>
                  <div className="tr-adv-summary-head">
                    <span className="tr-adv-summary-title">
                      {renderSrmBadgeIcon(mvResult.srm.severity)}
                      <span>SRM Multi-Braço · {mvResult.srm.label}</span>
                    </span>
                    <span className="tr-adv-mono-meta">
                      χ² = {formatDecimalPt(mvResult.srm.chiSquare, 2)} · p ={' '}
                      {formatPValuePt(mvResult.srm.pValue)}
                    </span>
                  </div>
                  <p className="tr-adv-summary-desc">{mvResult.srm.message}</p>
                </div>
              </div>

              {/* Tabela desktop -> cards empilhados no mobile */}
              <div className="tr-adv-table-wrap">
                <table className="tr-adv-table">
                  <caption className="tr-adv-sr-only">
                    Comparativo estatístico entre os braços do experimento multi-variantes
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Braço</th>
                      <th scope="col">Amostra / Tráfego</th>
                      <th scope="col">Taxa</th>
                      <th scope="col">Lift vs A</th>
                      <th scope="col">p bruto</th>
                      <th scope="col">p Holm</th>
                      <th scope="col">q FDR</th>
                      <th scope="col">P(Melhor)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mvResult.arms.map((arm) => {
                      const isWinner = mvResult.winnerVariantId === arm.id;
                      const probWidth = Math.min(100, Math.max(0, arm.probBestPct));
                      return (
                        <tr
                          key={arm.id}
                          className={`${arm.isControl ? 'is-control-row' : ''} ${
                            isWinner ? 'is-winner-row' : ''
                          }`}
                        >
                          <td data-label="Braço">
                            <div className="tr-adv-cell-arm">
                              <strong>{arm.name}</strong>
                              <div className="tr-adv-cell-badges">
                                {arm.isControl ? (
                                  <span className="tr-adv-badge is-navy">Controle</span>
                                ) : null}
                                {isWinner ? (
                                  <span className="tr-adv-badge is-green">
                                    <IconCheck size={12} /> Vencedor
                                  </span>
                                ) : null}
                                {arm.significantHolm && !arm.isControl ? (
                                  <span className="tr-adv-badge is-blue">Holm</span>
                                ) : null}
                                {arm.significantFdr && !arm.significantHolm && !arm.isControl ? (
                                  <span className="tr-adv-badge is-gold">FDR</span>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td data-label="Amostra / Tráfego">
                            <span className="tr-adv-num-main">
                              {formatNumberPt(arm.visitors)} ({formatNumberPt(arm.conversions)})
                            </span>
                            <span className="tr-adv-num-sub">
                              Obs: {formatPctPt(arm.observedTrafficPct, 1)} · Esp:{' '}
                              {formatPctPt(arm.expectedTrafficPct, 1)}
                            </span>
                          </td>
                          <td data-label="Taxa">
                            <strong>{formatPctPt(arm.ratePct, 2)}</strong>
                          </td>
                          <td data-label="Lift vs A">
                            {arm.isControl ? (
                              <span className="tr-adv-muted-tag">Referência</span>
                            ) : (
                              <span
                                className={`tr-adv-lift-val ${
                                  arm.relativeLiftPct > 0
                                    ? 'is-up'
                                    : arm.relativeLiftPct < 0
                                      ? 'is-down'
                                      : ''
                                }`}
                              >
                                {formatSignedPctPt(arm.relativeLiftPct, 2, '%')}
                              </span>
                            )}
                          </td>
                          <td data-label="p bruto">
                            {arm.isControl ? '—' : formatPValuePt(arm.rawPValue)}
                          </td>
                          <td data-label="p Holm">
                            {arm.isControl ? (
                              '—'
                            ) : (
                              <span
                                className={
                                  arm.significantHolm ? 'tr-adv-sig-text' : undefined
                                }
                              >
                                {formatPValuePt(arm.pHolm)}
                              </span>
                            )}
                          </td>
                          <td data-label="q FDR">
                            {arm.isControl ? (
                              '—'
                            ) : (
                              <span
                                className={
                                  arm.significantFdr ? 'tr-adv-sig-text' : undefined
                                }
                              >
                                {formatPValuePt(arm.qFdr)}
                              </span>
                            )}
                          </td>
                          <td data-label="P(Melhor)">
                            <div className="tr-adv-prob-cell">
                              <div className="tr-adv-prob-track" aria-hidden="true">
                                <div
                                  className={`tr-adv-prob-fill ${isWinner ? 'is-winner' : ''}`}
                                  style={{ width: `${probWidth}%` }}
                                />
                              </div>
                              <span className="tr-adv-prob-val">
                                {formatPctPt(arm.probBestPct, 1)}
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="tr-adv-note-strip">
                <IconCrescer size={16} />
                <span>{mvResult.summary}</span>
              </div>
            </div>
          ) : (
            <div className="tr-adv-empty-state">
              {mvLoading
                ? 'Calculando comparações multi-variantes...'
                : 'Configure de 2 a 5 braços para avaliar Holm, FDR e probabilidade bayesiana.'}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          ABA 3: Matriz de Guardrails
         ================================================================= */}
      {activeTab === 'guardrails' && (
        <div
          id={`${baseId}-panel-guardrails`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-guardrails`}
          className="tr-adv-panel"
        >
          <div className="tr-adv-split-layout">
            {/* Inputs da métrica primária + guardrails */}
            <div className="tr-adv-gr-inputs-col">
              <div className="tr-adv-card-inset">
                <h4 className="tr-adv-section-title">Métrica Primária de Sucesso</h4>
                <div className="tr-adv-form-grid">
                  <div className="tr-adv-field tr-adv-span-full">
                    <label className="tr-adv-label" htmlFor={`${baseId}-gr-pri-name`}>
                      Nome da métrica primária
                    </label>
                    <input
                      id={`${baseId}-gr-pri-name`}
                      type="text"
                      maxLength={80}
                      className="tr-adv-input"
                      value={grPrimary.name}
                      onChange={(e) =>
                        setGrPrimary((prev) => ({ ...prev, name: e.target.value }))
                      }
                    />
                  </div>

                  <div className="tr-adv-field">
                    <label className="tr-adv-label" htmlFor={`${baseId}-gr-pri-c`}>
                      Controle A (%)
                    </label>
                    <input
                      id={`${baseId}-gr-pri-c`}
                      type="number"
                      min={0}
                      max={100}
                      step={0.01}
                      className="tr-adv-input"
                      value={grPrimary.controlRatePct}
                      onChange={(e) =>
                        setGrPrimary((prev) => ({
                          ...prev,
                          controlRatePct: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </div>

                  <div className="tr-adv-field">
                    <label className="tr-adv-label" htmlFor={`${baseId}-gr-pri-v`}>
                      Variante B (%)
                    </label>
                    <input
                      id={`${baseId}-gr-pri-v`}
                      type="number"
                      min={0}
                      max={100}
                      step={0.01}
                      className="tr-adv-input"
                      value={grPrimary.variantRatePct}
                      onChange={(e) =>
                        setGrPrimary((prev) => ({
                          ...prev,
                          variantRatePct: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </div>

                  <div className="tr-adv-field">
                    <label className="tr-adv-label" htmlFor={`${baseId}-gr-pri-p`}>
                      p-value primário
                    </label>
                    <input
                      id={`${baseId}-gr-pri-p`}
                      type="number"
                      min={0}
                      max={1}
                      step={0.001}
                      className="tr-adv-input"
                      value={grPrimary.pValue}
                      onChange={(e) =>
                        setGrPrimary((prev) => ({
                          ...prev,
                          pValue: Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                        }))
                      }
                    />
                  </div>

                  <div className="tr-adv-field">
                    <label className="tr-adv-label" htmlFor={`${baseId}-gr-pri-mde`}>
                      Lift mínimo desejado (%)
                    </label>
                    <input
                      id={`${baseId}-gr-pri-mde`}
                      type="number"
                      min={0}
                      max={200}
                      step={0.5}
                      className="tr-adv-input"
                      value={grPrimary.minDesiredLiftPct ?? 5}
                      onChange={(e) =>
                        setGrPrimary((prev) => ({
                          ...prev,
                          minDesiredLiftPct: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Lista de guardrails editáveis */}
              <div className="tr-adv-card-inset">
                <div className="tr-adv-section-head">
                  <h4 className="tr-adv-section-title">
                    Métricas de Guardrail ({grGuardrails.length}/4)
                  </h4>
                  <button
                    type="button"
                    className="tr-adv-btn tr-adv-btn-primary tr-adv-btn-sm"
                    disabled={grGuardrails.length >= 4}
                    onClick={handleAddGuardrail}
                  >
                    <IconPlus size={15} />
                    Adicionar guardrail
                  </button>
                </div>

                <div className="tr-adv-gr-list">
                  {grGuardrails.map((gr, idx) => (
                    <div key={gr.id ?? idx} className="tr-adv-gr-editor">
                      <div className="tr-adv-gr-editor-head">
                        <span className="tr-adv-badge is-muted">Guardrail {idx + 1}</span>
                        {grGuardrails.length > 1 ? (
                          <button
                            type="button"
                            className="tr-adv-icon-btn"
                            aria-label={`Remover guardrail ${gr.name}`}
                            onClick={() => handleRemoveGuardrail(idx)}
                          >
                            <IconTrash size={15} />
                          </button>
                        ) : null}
                      </div>

                      <div className="tr-adv-form-grid">
                        <div className="tr-adv-field tr-adv-span-full">
                          <label
                            className="tr-adv-label"
                            htmlFor={`${baseId}-gr-name-${idx}`}
                          >
                            Métrica
                          </label>
                          <input
                            id={`${baseId}-gr-name-${idx}`}
                            type="text"
                            maxLength={80}
                            className="tr-adv-input"
                            value={gr.name}
                            onChange={(e) =>
                              handleUpdateGuardrail(idx, { name: e.target.value })
                            }
                          />
                        </div>

                        <div className="tr-adv-field">
                          <label
                            className="tr-adv-label"
                            htmlFor={`${baseId}-gr-dir-${idx}`}
                          >
                            Direção saudável
                          </label>
                          <select
                            id={`${baseId}-gr-dir-${idx}`}
                            className="tr-adv-select"
                            value={gr.direction}
                            onChange={(e) =>
                              handleUpdateGuardrail(idx, {
                                direction: e.target.value as GuardrailDirection,
                              })
                            }
                          >
                            <option value="lower_is_better">Menor é melhor</option>
                            <option value="higher_is_better">Maior é melhor</option>
                          </select>
                        </div>

                        <div className="tr-adv-field">
                          <label
                            className="tr-adv-label"
                            htmlFor={`${baseId}-gr-unit-${idx}`}
                          >
                            Unidade
                          </label>
                          <input
                            id={`${baseId}-gr-unit-${idx}`}
                            type="text"
                            maxLength={10}
                            className="tr-adv-input"
                            value={gr.unit ?? ''}
                            placeholder="%, ms, R$"
                            onChange={(e) =>
                              handleUpdateGuardrail(idx, { unit: e.target.value })
                            }
                          />
                        </div>

                        <div className="tr-adv-field">
                          <label
                            className="tr-adv-label"
                            htmlFor={`${baseId}-gr-c-${idx}`}
                          >
                            Controle A
                          </label>
                          <input
                            id={`${baseId}-gr-c-${idx}`}
                            type="number"
                            step={0.1}
                            className="tr-adv-input"
                            value={gr.controlValue}
                            onChange={(e) =>
                              handleUpdateGuardrail(idx, {
                                controlValue: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </div>

                        <div className="tr-adv-field">
                          <label
                            className="tr-adv-label"
                            htmlFor={`${baseId}-gr-v-${idx}`}
                          >
                            Variante B
                          </label>
                          <input
                            id={`${baseId}-gr-v-${idx}`}
                            type="number"
                            step={0.1}
                            className="tr-adv-input"
                            value={gr.variantValue}
                            onChange={(e) =>
                              handleUpdateGuardrail(idx, {
                                variantValue: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </div>

                        <div className="tr-adv-field">
                          <label
                            className="tr-adv-label"
                            htmlFor={`${baseId}-gr-max-${idx}`}
                          >
                            Degradação máx. (%)
                          </label>
                          <input
                            id={`${baseId}-gr-max-${idx}`}
                            type="number"
                            min={0.5}
                            max={100}
                            step={0.5}
                            className="tr-adv-input"
                            value={gr.maxAllowedDegradationPct}
                            onChange={(e) =>
                              handleUpdateGuardrail(idx, {
                                maxAllowedDegradationPct: Math.max(
                                  0.1,
                                  Number(e.target.value) || 1
                                ),
                              })
                            }
                          />
                        </div>

                        <div className="tr-adv-field">
                          <label
                            className="tr-adv-label"
                            htmlFor={`${baseId}-gr-p-${idx}`}
                          >
                            p-value (opcional)
                          </label>
                          <input
                            id={`${baseId}-gr-p-${idx}`}
                            type="number"
                            min={0}
                            max={1}
                            step={0.01}
                            className="tr-adv-input"
                            value={gr.pValue ?? ''}
                            onChange={(e) =>
                              handleUpdateGuardrail(idx, {
                                pValue:
                                  e.target.value === ''
                                    ? undefined
                                    : Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Coluna de decisão executiva */}
            <div className="tr-adv-results-col">
              {grError ? (
                <div className="tr-adv-error-banner" role="alert">
                  <div className="tr-adv-error-body">
                    <IconAlert size={18} />
                    <div>
                      <strong>Falha na matriz de guardrails</strong>
                      <p>{grError}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tr-adv-btn tr-adv-btn-ghost tr-adv-btn-sm"
                    onClick={() => setGrRetryTick((n) => n + 1)}
                  >
                    <IconRefresh size={15} />
                    Tentar novamente
                  </button>
                </div>
              ) : null}

              {grResult ? (
                <>
                  {/* Card de Decisão Executiva */}
                  {(() => {
                    const meta = getDecisionMeta(grResult.decision);
                    return (
                      <article
                        className={`tr-adv-decision-card ${meta.modifierClass}`}
                        aria-label="Decisão executiva de lançamento"
                      >
                        <div className="tr-adv-decision-head">
                          <span className={`tr-adv-decision-badge ${meta.modifierClass}`}>
                            {grResult.decision === 'ship' ? (
                              <IconCheck size={16} />
                            ) : grResult.decision === 'wait' ? (
                              <IconClock size={16} />
                            ) : (
                              <IconAlert size={16} />
                            )}
                            <span>{grResult.decisionLabel || meta.fallbackLabel}</span>
                          </span>
                          <span className="tr-adv-decision-eyebrow">Recomendação executiva</span>
                        </div>

                        <h4 className="tr-adv-decision-headline">{grResult.headline}</h4>
                        <p className="tr-adv-decision-rationale">{grResult.rationale}</p>
                        <div className="tr-adv-primary-summary">
                          <strong>Métrica primária:</strong>{' '}
                          {typeof grResult.primarySummary === 'string' ? (
                            grResult.primarySummary
                          ) : (
                            <span>
                              {grResult.primarySummary.name}:{' '}
                              {formatPctPt(grResult.primarySummary.controlRatePct, 2)} →{' '}
                              {formatPctPt(grResult.primarySummary.variantRatePct, 2)} (
                              {formatSignedPctPt(grResult.primarySummary.relativeLiftPct, 2, '%')} /{' '}
                              {formatSignedPctPt(grResult.primarySummary.absoluteDiffPp, 2, ' p.p.')}
                              , p = {formatPValuePt(grResult.primarySummary.pValue)})
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })()}

                  {/* Status individual dos guardrails */}
                  <div className="tr-adv-eval-list">
                    <h4 className="tr-adv-section-title">Diagnóstico por Guardrail</h4>
                    {grResult.evaluatedGuardrails.map((item, idx) => (
                      <div
                        key={item.id ?? idx}
                        className={`tr-adv-eval-card is-${item.status}`}
                      >
                        <div className="tr-adv-eval-head">
                          <div className="tr-adv-eval-name">
                            <strong>{item.name}</strong>
                            <span className="tr-adv-eval-dir">
                              {item.direction === 'lower_is_better'
                                ? 'Menor é melhor'
                                : 'Maior é melhor'}
                            </span>
                          </div>
                          <span className={`tr-adv-badge is-gr-${item.status}`}>
                            {item.status === 'ok' ? (
                              <IconCheck size={13} />
                            ) : (
                              <IconAlert size={13} />
                            )}
                            <span>{item.statusLabel || getGuardrailStatusLabel(item.status)}</span>
                          </span>
                        </div>

                        <div className="tr-adv-eval-metrics">
                          <span>
                            Controle:{' '}
                            <strong>
                              {formatDecimalPt(item.controlValue, 2)}
                              {item.unit ?? ''}
                            </strong>
                          </span>
                          <span>
                            Variante:{' '}
                            <strong>
                              {formatDecimalPt(item.variantValue, 2)}
                              {item.unit ?? ''}
                            </strong>
                          </span>
                          <span>
                            Variação:{' '}
                            <strong>
                              {formatSignedPctPt(item.deltaRelPct, 2, '%')}
                            </strong>
                          </span>
                          <span>
                            Degradação:{' '}
                            <strong>{formatPctPt(item.degradationPct, 2)}</strong> (máx.{' '}
                            {formatPctPt(item.maxAllowedDegradationPct, 1)})
                          </span>
                        </div>
                        <p className="tr-adv-eval-note">{item.note || item.message || ''}</p>
                      </div>
                    ))}
                  </div>

                  {/* Checklist de Próximas Ações */}
                  {grResult.nextActions.length > 0 ? (
                    <div className="tr-adv-actions-box">
                      <h4 className="tr-adv-section-title">Próximas ações recomendadas</h4>
                      <ul className="tr-adv-checklist">
                        {grResult.nextActions.map((action, idx) => (
                          <li key={idx} className="tr-adv-checklist-item">
                            <span className="tr-adv-check-icon" aria-hidden="true">
                              <IconCheck size={14} />
                            </span>
                            <span>{action}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="tr-adv-empty-state">
                  {grLoading
                    ? 'Avaliando matriz de guardrails...'
                    : 'Preencha a métrica primária e os guardrails para receber a recomendação.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
