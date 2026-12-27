import type {
  BusinessGoal,
  ExperimentProposal,
  PageAuditResult,
  ProjectRecord,
} from './growth';

export type CompetitiveAxisId =
  | 'value_prop'
  | 'cta_conversion'
  | 'form_friction'
  | 'social_proof'
  | 'martech_performance';

export interface CompetitiveAxisScore {
  axis: CompetitiveAxisId;
  label: string;
  primaryScore: number;
  competitorScore: number;
  delta: number;
  winner: 'primary' | 'competitor' | 'tie';
  insight: string;
}

export interface CwvHealthEstimate {
  estimatedLcpMs: number;
  htmlWeightKb: number;
  trackerWeightCount: number;
  mobileReadinessScore: number;
  perfGrade: 'Bom' | 'Precisa melhorar' | 'Crítico';
  cwvNote: string;
  source?: 'crux_field' | 'lighthouse_lab' | 'heuristic_fallback';
  inpMs?: number;
  cls?: number;
  performanceScore?: number;
}

export interface CompetitivePageSummary {
  name?: string;
  url: string;
  mode?: string;
  title: string;
  auditScore: number;
  detectedTrackers: string[];
  cwv: CwvHealthEstimate;
  ctaCount: number;
  formCount: number;
  socialProofCount: number;
}

export interface CompetitiveGapHypothesis {
  id: string;
  sourceAxis: CompetitiveAxisId;
  title: string;
  hypothesis: string;
  elementTarget: string;
  controlCopy: string;
  variantCopy: string;
  primaryMetric: string;
  guardrailMetric: string;
  expectedLiftPct: number;
  impact: number;
  confidence: number;
  ease: number;
  iceScore: number;
}

export interface CompetitiveCompareRequest {
  primaryUrl: string;
  primaryHtml?: string;
  primaryAudit?: PageAuditResult;
  competitorUrl?: string;
  competitorHtml?: string;
  competitorName?: string;
  goal: BusinessGoal;
  useDemoCompetitor?: boolean;
  includeLiveCwv?: boolean;
}

export interface CompetitiveCompareResult {
  primary: CompetitivePageSummary;
  competitor: CompetitivePageSummary;
  overallDelta: number;
  overallWinner: 'primary' | 'competitor' | 'tie';
  summary: string;
  axes: CompetitiveAxisScore[];
  martechDiff: {
    onlyPrimary: string[];
    onlyCompetitor: string[];
    shared: string[];
  };
  gapHypotheses: CompetitiveGapHypothesis[];
  comparedAt: string;
}

export type CopyLabFramework =
  | 'social_proof'
  | 'risk_reversal'
  | 'urgency_clarity';

export interface CopyLabVariation {
  id: string;
  framework: CopyLabFramework;
  frameworkLabel: string;
  headlineOrCopy: string;
  subcopyHint: string;
  psychologicalTrigger: string;
  rationale: string;
  estimatedLiftPct: number;
}

export interface CopyLabRequest {
  project: ProjectRecord;
  experiment: ExperimentProposal;
  audit?: PageAuditResult;
}

export interface CopyLabResponse {
  source: 'gemini' | 'openai' | 'heuristic_local' | 'heuristic_fallback';
  modelLabel: string;
  warning?: string;
  variations: CopyLabVariation[];
  generatedAt: string;
}
