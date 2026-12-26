/**
 * Tipos do Pacote 7 — Estatística de Experimentação Nível Staff (TupiniRocket)
 * Alinhados ao contrato de avaliação sequencial (mSPRT), multi-variantes (A/B/C/n) e matriz de guardrails.
 */

export interface SequentialTestRequest {
  controlVisitors: number;
  controlConversions: number;
  variantVisitors: number;
  variantConversions: number;
  alpha?: number;
  tau?: number;
}

export interface SequentialTestResult {
  controlRatePct: number;
  variantRatePct: number;
  absoluteLiftPct: number;
  relativeLiftPct: number;
  likelihoodRatio: number;
  alwaysValidPValue: number;
  naivePValue: number;
  peekingTrapDetected: boolean;
  ciLowPct: number;
  ciHighPct: number;
  alpha: number;
  tau: number;
  verdict: 'stop_winner' | 'stop_control' | 'continue_collecting' | 'needs_data';
  verdictLabel: string;
  verdictSummary: string;
}

export interface MultiVariantArmInput {
  id: string;
  name: string;
  visitors: number;
  conversions: number;
  expectedTrafficPct?: number;
}

export interface MultiVariantRequest {
  variants: MultiVariantArmInput[];
  alpha?: number;
}

export interface MultiVariantArmResult {
  id: string;
  name: string;
  isControl: boolean;
  visitors: number;
  conversions: number;
  ratePct: number;
  expectedTrafficPct: number;
  observedTrafficPct: number;
  relativeLiftPct: number;
  zScore: number;
  rawPValue: number;
  pHolm: number;
  qFdr: number;
  probBestPct: number;
  significantHolm: boolean;
  significantFdr: boolean;
}

export interface MultiVariantSrm {
  chiSquare: number;
  pValue: number;
  detected: boolean;
  severity: 'ok' | 'warning' | 'critical';
  label: string;
  message: string;
}

export interface MultiVariantResult {
  controlId: string;
  totalVisitors: number;
  totalConversions: number;
  alpha: number;
  omnibusChiSquare: number;
  omnibusPValue: number;
  omnibusSignificant: boolean;
  srm: MultiVariantSrm;
  arms: MultiVariantArmResult[];
  winnerVariantId: string | null;
  summary: string;
}

export type GuardrailDirection = 'higher_is_better' | 'lower_is_better';

export interface GuardrailInput {
  id?: string;
  name: string;
  unit?: string;
  controlValue: number;
  variantValue: number;
  direction: GuardrailDirection;
  maxAllowedDegradationPct: number;
  pValue?: number;
}

export interface GuardrailMatrixRequest {
  primary: {
    name: string;
    controlRatePct: number;
    variantRatePct: number;
    pValue: number;
    isSignificant?: boolean;
    minDesiredLiftPct?: number;
  };
  guardrails: GuardrailInput[];
}

export interface EvaluatedGuardrail extends GuardrailInput {
  deltaAbs: number;
  deltaRelPct: number;
  degradationPct: number;
  status: 'ok' | 'warning' | 'violated';
  statusLabel?: string;
  note?: string;
  message?: string;
}

export interface GuardrailPrimarySummary {
  name: string;
  controlRatePct: number;
  variantRatePct: number;
  absoluteDiffPp: number;
  relativeLiftPct: number;
  pValue: number;
  isSignificant: boolean;
  minDesiredLiftPct: number;
  meetsMinDesiredLift: boolean;
}

export type GuardrailDecision = 'ship' | 'iterate' | 'rollback' | 'wait';

export interface GuardrailMatrixResult {
  decision: GuardrailDecision;
  decisionLabel: string;
  headline: string;
  rationale: string;
  primarySummary: string | GuardrailPrimarySummary;
  evaluatedGuardrails: EvaluatedGuardrail[];
  nextActions: string[];
}
