export type BusinessGoal =
  | 'leads'
  | 'checkout'
  | 'saas_trial'
  | 'demo_booking'
  | 'engagement';

export type PillarId = 'analisar' | 'hipotetizar' | 'experimentar' | 'crescer';

export type FunnelStage = 'awareness' | 'consideration' | 'conversion' | 'friction';

export type EventPriority = 'alta' | 'media' | 'baixa';

export type TrackingEventStatus = 'proposed' | 'approved' | 'implemented';

export type ExperimentStatus =
  | 'backlog'
  | 'ready'
  | 'running'
  | 'won'
  | 'inconclusive'
  | 'archived';

export type AiProvider = 'local' | 'gemini' | 'openai';

export interface ProjectRecord {
  id: string;
  ownerId?: string;
  isDemo?: boolean;
  name: string;
  url: string;
  goal: BusinessGoal;
  industry: string;
  ga4PropertyId?: string;
  monthlyVisitors: number;
  baselineConversionRate: number; // porcentagem 0..100
  avgOrderValue: number; // R$
  auditScore: number; // 0..100
  auditSummary: string;
  createdAt?: string | number;
  updatedAt?: string | number;
}

export interface AuditCta {
  text: string;
  tag: string;
  href?: string;
  position: 'hero' | 'body' | 'footer';
}

export interface AuditForm {
  id?: string;
  action?: string;
  fieldCount: number;
  requiredCount: number;
  hasPhoneOrCpf: boolean;
  submitText?: string;
}

export interface AuditFinding {
  id: string;
  severity: 'alta' | 'media' | 'baixa';
  category: 'mensuracao' | 'ux' | 'copy' | 'conversao' | 'confianca';
  title: string;
  description: string;
}

export interface PageAuditResult {
  url: string;
  mode: 'live_url' | 'raw_html' | 'demo_snapshot';
  title: string;
  metaDescription: string;
  h1s: string[];
  h2s: string[];
  ctas: AuditCta[];
  forms: AuditForm[];
  socialProofSignals: string[];
  detectedTrackers: string[];
  wordCount: number;
  auditScore: number;
  auditSummary: string;
  findings: AuditFinding[];
  fetchedAt: string;
}

export interface Ga4DailyPoint {
  date: string; // YYYY-MM-DD ou DD/MM
  sessions: number;
  conversions: number;
  engagementRate: number; // 0..100
}

export interface Ga4FunnelStep {
  step: string;
  eventName: string;
  users: number;
  rateFromStart: number; // 0..100
  dropOffPct: number; // 0..100
}

export interface Ga4ExistingEvent {
  eventName: string;
  count: number;
  users: number;
  isKeyEvent: boolean;
}

export interface Ga4EcommerceSummary {
  currency: string;
  purchaseRevenue: number;
  transactions: number;
  avgOrderValue: number;
}

export interface Ga4ReportResult {
  source: 'ga4_live' | 'sandbox_demo';
  propertyId: string;
  pagePath: string;
  dateRangeLabel: string;
  sessions: number;
  users: number;
  conversions: number;
  conversionRate: number; // 0..100
  engagementRate: number; // 0..100
  avgEngagementSeconds: number;
  bounceRate: number; // 0..100
  ecommerce?: Ga4EcommerceSummary;
  dailySeries: Ga4DailyPoint[];
  funnel: Ga4FunnelStep[];
  existingEvents: Ga4ExistingEvent[];
  missingKeyGaps: string[];
  note?: string;
}

export interface Ga4ExperimentArm {
  variantId: string;
  label: string;
  visitors: number;
  conversions: number;
  conversionRatePct: number;
}

export interface Ga4ExperimentGuardrail {
  id: string;
  name: string;
  unit: string;
  direction: 'lower_is_better' | 'higher_is_better';
  controlValue: number;
  variantValue: number;
  pValue: number;
  maxAllowedDegradationPct: number;
}

export interface Ga4ExperimentResultsRequest {
  propertyId?: string;
  experimentKey?: string;
  conversionEvent?: string;
  pagePath?: string;
  guardrailEvents?: string[];
  goal?: BusinessGoal;
  useSandbox?: boolean;
}

export interface Ga4ExperimentResultsResponse {
  source: 'ga4_live' | 'ga4_dimensions_missing' | 'sandbox_demo';
  propertyId: string;
  experimentKey: string;
  conversionEvent: string;
  dateRangeLabel: string;
  arms: Ga4ExperimentArm[];
  control: { visitors: number; conversions: number };
  variant: { visitors: number; conversions: number };
  guardrails: Ga4ExperimentGuardrail[];
  setupInstructions?: string[];
  note: string;
}

export type PageSpeedCwvSource =
  | 'crux_field'
  | 'lighthouse_lab'
  | 'heuristic_fallback';

export interface PageSpeedCwvOpportunity {
  id: string;
  title: string;
  savingsMs: number;
}

export interface PageSpeedCwvRequest {
  url: string;
  strategy?: 'mobile' | 'desktop';
}

export interface PageSpeedCwvResult {
  url: string;
  strategy: 'mobile' | 'desktop';
  source: PageSpeedCwvSource;
  performanceScore: number;
  lcpMs: number;
  inpMs: number;
  cls: number;
  fcpMs: number;
  ttfbMs: number;
  grade: 'Bom' | 'Precisa melhorar' | 'Crítico';
  opportunities: PageSpeedCwvOpportunity[];
  fetchedAt: string;
  note: string;
}

export interface TrackingEventParameter {
  name: string;
  type: 'string' | 'number' | 'boolean';
  example: string;
  description: string;
}

export interface TrackingEventProposal {
  id: string;
  ownerId?: string;
  projectId: string;
  eventName: string; // snake_case
  funnelStage: FunnelStage;
  priority: EventPriority;
  trigger: string;
  rationale: string;
  parameters: TrackingEventParameter[];
  parametersJson: string;
  status: TrackingEventStatus;
  persisted?: boolean;
  createdAt?: string | number;
  updatedAt?: string | number;
}

export interface ExperimentProposal {
  id: string;
  ownerId?: string;
  projectId: string;
  title: string;
  hypothesis: string;
  elementTarget: string;
  controlCopy: string;
  variantCopy: string;
  primaryMetric: string;
  guardrailMetric: string;
  impact: number; // 1..10
  confidence: number; // 1..10
  ease: number; // 1..10
  iceScore: number; // impact * confidence * ease
  expectedLiftPct: number; // 0..200
  status: ExperimentStatus;
  controlVisitors: number;
  controlConversions: number;
  variantVisitors: number;
  variantConversions: number;
  learningNote: string;
  persisted?: boolean;
  createdAt?: string | number;
  updatedAt?: string | number;
}

export interface AiRecommendationResponse {
  source: 'gemini' | 'openai' | 'heuristic_local' | 'heuristic_fallback';
  modelLabel: string;
  executiveSummary: string;
  warning?: string;
  events: Omit<TrackingEventProposal, 'ownerId' | 'persisted' | 'createdAt' | 'updatedAt'>[];
  experiments: Omit<ExperimentProposal, 'ownerId' | 'persisted' | 'createdAt' | 'updatedAt'>[];
  generatedAt: string;
}

export interface MdeSensitivityRow {
  mdeRelativePct: number;
  targetRatePct: number;
  samplePerVariant: number;
  totalSample: number;
  estimatedDays: number;
}

export interface AbSampleSizeResult {
  baselineRatePct: number;
  mdeRelativePct: number;
  targetRatePct: number;
  alpha: number;
  power: number;
  variants: number;
  samplePerVariant: number;
  totalSample: number;
  dailyVisitors: number;
  estimatedDays: number;
  sensitivity: MdeSensitivityRow[];
}

export interface SrmCheckResult {
  expectedControlPct: number;
  observedControlPct: number;
  observedVariantPct: number;
  chiSquare: number;
  pValue: number;
  detected: boolean;
  severity: 'ok' | 'warning' | 'critical';
  label: string;
  message: string;
}

export interface PosteriorCurvePoint {
  ratePct: number;
  controlDensity: number;
  variantDensity: number;
}

export interface PosteriorCurve {
  minRatePct: number;
  maxRatePct: number;
  controlMeanPct: number;
  variantMeanPct: number;
  points: PosteriorCurvePoint[];
}

export interface AbSignificanceResult {
  controlRatePct: number;
  variantRatePct: number;
  absoluteLiftPct: number;
  relativeLiftPct: number;
  standardError: number;
  zScore: number;
  pValue: number;
  confidenceLevelPct: number;
  ciLowPct: number;
  ciHighPct: number;
  bayesianProbBBeatsA: number; // 0..100
  expectedLossVariantPct?: number; // perda esperada (p.p.) ao escolher Variante B
  expectedLossControlPct?: number; // perda esperada (p.p.) ao manter Controle A
  srm?: SrmCheckResult;
  posteriorCurve?: PosteriorCurve;
  isSignificant: boolean;
  verdict: 'winner_variant' | 'winner_control' | 'inconclusive' | 'needs_data';
  verdictLabel: string;
  verdictSummary: string;
}

export interface GtmExportRequest {
  projectName: string;
  measurementId: string;
  containerPublicId?: string;
  events: TrackingEventProposal[];
}

export interface GtmExportSummary {
  tagCount: number;
  triggerCount: number;
  variableCount: number;
  eventCount: number;
  measurementId: string;
  containerPublicId: string;
  eventsIncluded: string[];
  variableNames: string[];
  warnings: string[];
}

export interface GtmExportResponse {
  filename: string;
  summary: GtmExportSummary;
  containerJson: Record<string, unknown>;
}

export type TaxonomyItemStatus =
  | 'matched'
  | 'missing_in_ga4'
  | 'untracked_in_plan'
  | 'standard_ga4';

export interface TaxonomyEventItem {
  eventName: string;
  status: TaxonomyItemStatus;
  funnelStage?: FunnelStage;
  priority?: EventPriority;
  ga4Count: number;
  ga4Users: number;
  isKeyEvent: boolean;
  namingValid: boolean;
  namingIssue?: string;
}

export interface TaxonomyStageBreakdown {
  stage: FunnelStage;
  label: string;
  plannedCount: number;
  activeCount: number;
  coveragePct: number;
}

export interface TaxonomyAuditResult {
  maturityScore: number;
  maturityTier: 'Inicial' | 'Em Estruturação' | 'Avançado' | 'Orientado a Dados';
  plannedTotal: number;
  matchedCount: number;
  missingInGa4Count: number;
  undocumentedActiveCount: number;
  namingHygienePct: number;
  namingIssues: { eventName: string; reason: string }[];
  stageBreakdown: TaxonomyStageBreakdown[];
  items: TaxonomyEventItem[];
  recommendations: string[];
}

export type BigQuerySqlQueryId =
  | 'funnel_sessions'
  | 'events_flat_unnest'
  | 'ab_experiment_results'
  | 'telemetry_qa_health';

export interface BigQuerySqlRequest {
  projectName?: string;
  gcpProjectId?: string;
  datasetId?: string;
  propertyId?: string;
  pagePath?: string;
  lookbackDays?: number;
  events?: TrackingEventProposal[];
  experiment?: Partial<ExperimentProposal>;
  experiments?: Partial<ExperimentProposal>[];
}

export interface BigQuerySqlQueryItem {
  id: BigQuerySqlQueryId;
  title: string;
  filename: string;
  description: string;
  highlights: string[];
  sql: string;
}

export interface BigQuerySqlResponse {
  bundleFilename: string;
  tableRef: string;
  lookbackDays: number;
  experimentId: string;
  conversionEventName: string;
  eventCount: number;
  parameterCount: number;
  queries: BigQuerySqlQueryItem[];
  combinedSql: string;
  warnings: string[];
}

export interface SplitTestSnippetRequest {
  projectName?: string;
  pageUrl?: string;
  experiment?: Partial<ExperimentProposal>;
  experimentKey?: string;
  cssSelector?: string;
  trafficSplitVariantPct?: number;
  cookieDays?: number;
  conversionEvent?: string;
  includeAntiFlicker?: boolean;
}

export interface SplitTestSnippetResponse {
  experimentKey: string;
  cookieName: string;
  cssSelector: string;
  trafficSplitControlPct: number;
  trafficSplitVariantPct: number;
  cookieDays: number;
  conversionEvent: string;
  previewUrls: {
    control: string;
    variant: string;
    reset: string;
  };
  standaloneScript: string;
  gtmCustomHtml: string;
  qaChecklist: string[];
  warnings: string[];
  filename: string;
}

export interface ExecutiveReportSimulation {
  visitors: number;
  baseRate: number;
  liftPct: number;
  ticket: number;
  currentRevenue: number;
  projectedRevenue: number;
  incrementalMonthly: number;
  incrementalAnnual: number;
  extraConversions: number;
}

export interface AiConfigSession {
  provider: AiProvider;
  apiKey: string;
}

export interface Ga4ConfigSession {
  propertyId: string;
  accessToken: string;
  pagePath: string;
}

export const GOAL_LABELS: Record<BusinessGoal, string> = {
  saas_trial: 'Teste grátis / Cadastro SaaS',
  checkout: 'Conclusão de checkout (E-commerce)',
  leads: 'Geração de leads qualificados',
  demo_booking: 'Agendamento de demonstração B2B',
  engagement: 'Engajamento e retenção de conteúdo',
};

export const FUNNEL_STAGE_LABELS: Record<FunnelStage, string> = {
  awareness: 'Descoberta',
  consideration: 'Consideração',
  conversion: 'Conversão',
  friction: 'Fricção / Erro',
};

export const PRIORITY_LABELS: Record<EventPriority, string> = {
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
};

export const EXPERIMENT_STATUS_LABELS: Record<ExperimentStatus, string> = {
  backlog: 'Backlog',
  ready: 'Pronto',
  running: 'Em teste',
  won: 'Vencedor',
  inconclusive: 'Inconclusivo',
  archived: 'Arquivado',
};

export * from './pack5';
export * from './pack6';
export * from './pack7';

