import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { DEMO_SCENARIOS, getDemoScenarioById } from './data/demoScenarios';
import {
  auditGa4Taxonomy,
  compareCompetitorUrls,
  evaluateGuardrailStats,
  evaluateMultiVariantStats,
  evaluateSequentialStats,
  fetchGa4Properties,
  generateCopyLabVariations,
  requestAiRecommendations,
  requestGa4ExperimentResults,
  requestGa4Report,
  requestPageAudit,
  requestPageSpeedCwv,
  testGa4Connection,
} from './lib/api';
import {
  auth,
  connectGoogleAnalyticsOAuth,
  getStandaloneUrl,
  isEmbeddedContext,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import {
  deleteExperiment,
  deleteProject,
  deleteTrackingEvent,
  sanitizeEventName,
  saveExperiment,
  saveProject,
  saveTrackingEvent,
  subscribeUserWorkspace,
  updateExperiment,
  updateProject,
  updateTrackingEventStatus,
} from './lib/firestore';
import {
  buildDemoSnapshotsForProject,
  createSharedReport,
  deleteAuditSnapshot,
  revokeSharedReport,
  sanitizeSharedReportPayload,
  saveAuditSnapshot,
  subscribeAuditSnapshots,
  subscribeUserSharedReports,
} from './lib/pack6Firestore';
import {
  FUNNEL_STAGE_LABELS,
  type AiConfigSession,
  type AiRecommendationResponse,
  type AuditSnapshotRecord,
  type BigQuerySqlQueryId,
  type BusinessGoal,
  type CompetitiveGapHypothesis,
  type CopyLabRequest,
  type ExecutiveReportSimulation,
  type ExperimentProposal,
  type FunnelStage,
  type Ga4ConfigSession,
  type Ga4ExperimentResultsResponse,
  type Ga4ReportResult,
  type PageAuditResult,
  type PageSpeedCwvResult,
  type PillarId,
  type ProjectRecord,
  type SharedReportPayload,
  type SharedReportRecord,
  type TaxonomyAuditResult,
  type TaxonomyEventItem,
  type TaxonomyItemStatus,
  type TrackingEventProposal,
  type TrackingEventStatus,
} from './types/growth';
import { AnalisarView, type AuditFormValues } from './components/AnalisarView';
import { Header } from './components/Header';
import { IconAlert, IconCheck, IconExternalLink } from './components/BrandIcons';
import { resolveDataSourceMode } from './components/IntegrationGateBanner';

const HipotetizarView = lazy(() =>
  import('./components/HipotetizarView').then((m) => ({ default: m.HipotetizarView }))
);
const ExperimentarView = lazy(() =>
  import('./components/ExperimentarView').then((m) => ({ default: m.ExperimentarView }))
);
const CrescerView = lazy(() =>
  import('./components/CrescerView').then((m) => ({ default: m.CrescerView }))
);
const SnippetModal = lazy(() =>
  import('./components/SnippetModal').then((m) => ({ default: m.SnippetModal }))
);
const IntegrationsDrawer = lazy(() =>
  import('./components/IntegrationsDrawer').then((m) => ({ default: m.IntegrationsDrawer }))
);
const GtmExportModal = lazy(() =>
  import('./components/GtmExportModal').then((m) => ({ default: m.GtmExportModal }))
);
const BigQuerySqlModal = lazy(() =>
  import('./components/BigQuerySqlModal').then((m) => ({ default: m.BigQuerySqlModal }))
);
const SplitTestModal = lazy(() =>
  import('./components/SplitTestModal').then((m) => ({ default: m.SplitTestModal }))
);
const ExecutiveReportModal = lazy(() =>
  import('./components/ExecutiveReportModal').then((m) => ({ default: m.ExecutiveReportModal }))
);
const CopyLabModal = lazy(() =>
  import('./components/CopyLabModal').then((m) => ({ default: m.CopyLabModal }))
);
const ShareReportModal = lazy(() =>
  import('./components/ShareReportModal').then((m) => ({ default: m.ShareReportModal }))
);
const SharedReportView = lazy(() =>
  import('./components/SharedReportView').then((m) => ({ default: m.SharedReportView }))
);

const TAXONOMY_EVENT_NAME_REGEX = /^[a-z][a-z0-9_]{1,39}$/;

const STANDARD_GA4_EVENTS = new Set([
  'first_visit',
  'session_start',
  'page_view',
  'user_engagement',
  'scroll',
]);

const TAXONOMY_STAGE_ORDER: FunnelStage[] = [
  'awareness',
  'consideration',
  'conversion',
  'friction',
];

const TAXONOMY_STATUS_ORDER: Record<TaxonomyItemStatus, number> = {
  missing_in_ga4: 0,
  matched: 1,
  untracked_in_plan: 2,
  standard_ga4: 3,
};

const TAXONOMY_PRIORITY_ORDER = {
  alta: 0,
  media: 1,
  baixa: 2,
} as const;

const GOAL_KEY_EVENT_HINTS: Record<BusinessGoal, string> = {
  saas_trial: 'sign_up',
  checkout: 'purchase',
  leads: 'generate_lead',
  demo_booking: 'demo_booked',
  engagement: 'article_complete',
};

const GA4_GOAL_CONVERSION_EVENTS: Record<BusinessGoal, string> = {
  checkout: 'purchase',
  saas_trial: 'sign_up',
  demo_booking: 'demo_booked',
  leads: 'generate_lead',
  engagement: 'newsletter_signup',
};

function slugifyExperimentKey(raw: string): string {
  const slug = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return slug || 'exp_principal';
}

function deriveConversionEvent(
  primaryMetric: string | undefined,
  goal: BusinessGoal
): string {
  const fallback = GA4_GOAL_CONVERSION_EVENTS[goal] || 'generate_lead';
  const raw = (primaryMetric || '').trim();
  if (!raw) return fallback;
  if (/^[a-z][a-z0-9_]{1,39}$/i.test(raw)) {
    return raw.toLowerCase();
  }
  const normalized = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '_');
  if (/(compra|purchase|pedido|receita|checkout)/.test(normalized)) return 'purchase';
  if (/(trial|cadastro|sign_up|signup|registro)/.test(normalized)) return 'sign_up';
  if (/(demo|agendament|booked|reuniao)/.test(normalized)) return 'demo_booked';
  if (/(newsletter|inscric)/.test(normalized)) return 'newsletter_signup';
  if (/(lead|formulario|contato)/.test(normalized)) return 'generate_lead';
  return fallback;
}

function validateTaxonomyEventName(eventName: string): { valid: boolean; reason?: string } {
  const name = eventName.trim();
  if (!name) {
    return { valid: false, reason: 'Nome de evento vazio.' };
  }
  if (TAXONOMY_EVENT_NAME_REGEX.test(name)) {
    return { valid: true };
  }

  const reasons: string[] = [];
  if (name.length < 2) {
    reasons.push('Nome muito curto (mínimo de 2 caracteres).');
  }
  if (name.length > 40) {
    reasons.push('Excede o limite de 40 caracteres do GA4.');
  }
  if (/[A-Z]/.test(name)) {
    reasons.push('Contém letras maiúsculas; use apenas minúsculas em snake_case.');
  }
  if (/[\s-]/.test(name)) {
    reasons.push('Contém espaços ou hífens; substitua por underscore (_).');
  }
  if (!/^[a-z]/.test(name)) {
    reasons.push('Deve começar com uma letra minúscula (a-z).');
  }
  if (/[^a-zA-Z0-9_\s-]/.test(name)) {
    reasons.push('Contém caracteres inválidos; use apenas minúsculas, números e underscore (_).');
  }

  return {
    valid: false,
    reason:
      reasons.length > 0
        ? reasons.join(' ')
        : 'Não segue o padrão snake_case recomendado para o GA4.',
  };
}

function inferTaxonomyStage(eventName: string): FunnelStage {
  const lower = eventName.toLowerCase();
  if (/(error|erro|fail|falha|abandon|friction|timeout|invalid|blocked)/.test(lower)) {
    return 'friction';
  }
  if (
    /(purchase|generate_lead|sign_up|signup|demo_booked|book_demo|submit|checkout_complete|subscribe|convert|trial_started)/.test(
      lower
    ) &&
    !/start|begin|open/.test(lower)
  ) {
    return 'conversion';
  }
  if (/(page_view|scroll|view_item|landing|hero|impression|first_visit|session_start)/.test(lower)) {
    return 'awareness';
  }
  return 'consideration';
}

function buildLocalTaxonomyFallback(input: {
  existingEvents: Ga4ReportResult['existingEvents'];
  plannedEvents: TrackingEventProposal[];
  missingKeyGaps: string[];
  goal: BusinessGoal;
}): TaxonomyAuditResult {
  const existingMap = new Map<
    string,
    { eventName: string; count: number; users: number; isKeyEvent: boolean }
  >();
  for (const raw of input.existingEvents) {
    const eventName = raw.eventName.trim();
    if (!eventName) continue;
    const prev = existingMap.get(eventName);
    if (prev) {
      prev.count += Math.max(0, Math.round(raw.count || 0));
      prev.users = Math.max(prev.users, Math.max(0, Math.round(raw.users || 0)));
      prev.isKeyEvent = prev.isKeyEvent || Boolean(raw.isKeyEvent);
    } else {
      existingMap.set(eventName, {
        eventName,
        count: Math.max(0, Math.round(raw.count || 0)),
        users: Math.max(0, Math.round(raw.users || 0)),
        isKeyEvent: Boolean(raw.isKeyEvent),
      });
    }
  }

  const plannedMap = new Map<
    string,
    { eventName: string; funnelStage: FunnelStage; priority: 'alta' | 'media' | 'baixa' }
  >();
  for (const ev of input.plannedEvents) {
    const eventName = ev.eventName.trim();
    if (!eventName || plannedMap.has(eventName)) continue;
    plannedMap.set(eventName, {
      eventName,
      funnelStage: ev.funnelStage,
      priority: ev.priority,
    });
  }
  for (const rawGap of input.missingKeyGaps) {
    const gapName = rawGap.trim();
    if (!gapName || plannedMap.has(gapName)) continue;
    plannedMap.set(gapName, {
      eventName: gapName,
      funnelStage: inferTaxonomyStage(gapName),
      priority: 'alta',
    });
  }

  const namingIssues: { eventName: string; reason: string }[] = [];
  const namingCache = new Map<string, { valid: boolean; reason?: string }>();
  for (const existing of existingMap.values()) {
    const check = validateTaxonomyEventName(existing.eventName);
    namingCache.set(existing.eventName, check);
    if (!check.valid && check.reason) {
      namingIssues.push({ eventName: existing.eventName, reason: check.reason });
    }
  }

  const items: TaxonomyEventItem[] = [];
  let matchedCount = 0;
  let missingInGa4Count = 0;

  for (const planned of plannedMap.values()) {
    const existing = existingMap.get(planned.eventName);
    const ga4Count = existing ? existing.count : 0;
    const ga4Users = existing ? existing.users : 0;
    const isKeyEvent = existing ? existing.isKeyEvent : false;
    const isMatched = Boolean(existing && ga4Count > 0);
    if (isMatched) matchedCount += 1;
    else missingInGa4Count += 1;

    const nameCheck = namingCache.get(planned.eventName) ?? validateTaxonomyEventName(planned.eventName);
    items.push({
      eventName: planned.eventName,
      status: isMatched ? 'matched' : 'missing_in_ga4',
      funnelStage: planned.funnelStage,
      priority: planned.priority,
      ga4Count,
      ga4Users,
      isKeyEvent,
      namingValid: nameCheck.valid,
      ...(nameCheck.valid || !nameCheck.reason ? {} : { namingIssue: nameCheck.reason }),
    });
  }

  let undocumentedActiveCount = 0;
  for (const existing of existingMap.values()) {
    if (plannedMap.has(existing.eventName)) continue;
    const status: TaxonomyItemStatus = STANDARD_GA4_EVENTS.has(existing.eventName)
      ? 'standard_ga4'
      : 'untracked_in_plan';
    if (status === 'untracked_in_plan' && existing.count > 0) {
      undocumentedActiveCount += 1;
    }
    const nameCheck = namingCache.get(existing.eventName) ?? validateTaxonomyEventName(existing.eventName);
    items.push({
      eventName: existing.eventName,
      status,
      ga4Count: existing.count,
      ga4Users: existing.users,
      isKeyEvent: existing.isKeyEvent,
      namingValid: nameCheck.valid,
      ...(nameCheck.valid || !nameCheck.reason ? {} : { namingIssue: nameCheck.reason }),
    });
  }

  items.sort((a, b) => {
    const statusDiff = TAXONOMY_STATUS_ORDER[a.status] - TAXONOMY_STATUS_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    if (a.status === 'missing_in_ga4') {
      const pA = a.priority ? TAXONOMY_PRIORITY_ORDER[a.priority] : 9;
      const pB = b.priority ? TAXONOMY_PRIORITY_ORDER[b.priority] : 9;
      if (pA !== pB) return pA - pB;
    }
    return a.eventName.localeCompare(b.eventName);
  });

  const stageBreakdown = TAXONOMY_STAGE_ORDER.map((stage) => {
    let plannedCount = 0;
    let activeCount = 0;
    for (const item of items) {
      if (item.funnelStage !== stage) continue;
      if (item.status === 'matched' || item.status === 'missing_in_ga4') {
        plannedCount += 1;
        if (item.status === 'matched') activeCount += 1;
      }
    }
    return {
      stage,
      label: FUNNEL_STAGE_LABELS[stage],
      plannedCount,
      activeCount,
      coveragePct: plannedCount > 0 ? Math.round((activeCount / plannedCount) * 100) : 0,
    };
  });

  const plannedTotal = plannedMap.size;
  const existingTotal = existingMap.size;
  const namingHygienePct =
    existingTotal > 0
      ? Math.round(((existingTotal - namingIssues.length) / existingTotal) * 100)
      : 0;
  const planCoverageRatio = plannedTotal > 0 ? matchedCount / plannedTotal : 0;
  const coveredStages = stageBreakdown.filter((s) => s.activeCount > 0).length;
  const stageCoverageRatio = coveredStages / TAXONOMY_STAGE_ORDER.length;
  const hasActiveKeyEvent = Array.from(existingMap.values()).some(
    (ev) => ev.isKeyEvent && ev.count > 0
  );

  const maturityScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        planCoverageRatio * 45 +
          stageCoverageRatio * 30 +
          (namingHygienePct / 100) * 15 +
          (hasActiveKeyEvent ? 10 : 0)
      )
    )
  );
  const maturityTier: TaxonomyAuditResult['maturityTier'] =
    maturityScore < 40
      ? 'Inicial'
      : maturityScore < 65
        ? 'Em Estruturação'
        : maturityScore < 85
          ? 'Avançado'
          : 'Orientado a Dados';

  const recommendations: string[] = [];
  if (missingInGa4Count > 0) {
    const topMissing = items
      .filter((i) => i.status === 'missing_in_ga4')
      .slice(0, 3)
      .map((i) => i.eventName)
      .join(', ');
    recommendations.push(
      `Instrumente os ${missingInGa4Count} evento(s) planejado(s) sem disparo no GA4 (priorize: ${topMissing}) exportando o contêiner JSON para o GTM.`
    );
  }
  if (namingIssues.length > 0) {
    const sampleBad = namingIssues
      .slice(0, 2)
      .map((i) => i.eventName)
      .join(', ');
    recommendations.push(
      `Padronize ${namingIssues.length} evento(s) fora do formato snake_case (${sampleBad}) para evitar fragmentação nos relatórios do GA4.`
    );
  }
  if (!hasActiveKeyEvent) {
    const hint = GOAL_KEY_EVENT_HINTS[input.goal] || 'o evento principal de conversão';
    recommendations.push(
      `Marque ao menos um evento ativo (ex.: ${hint}) como Evento-chave no GA4 para destravar atribuição, funis e cálculo de retorno.`
    );
  }
  const blindStages = stageBreakdown.filter((s) => s.activeCount === 0).map((s) => s.label);
  if (blindStages.length > 0) {
    recommendations.push(
      `Feche os pontos cegos nas etapas sem coleta ativa: ${blindStages.join(', ')}. Isso revela onde o usuário abandona antes de priorizar hipóteses.`
    );
  }
  if (undocumentedActiveCount > 0) {
    recommendations.push(
      `Documente ou desative os ${undocumentedActiveCount} evento(s) customizado(s) ativo(s) fora do plano para manter governança entre produto e análise.`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'Taxonomia bem estruturada: mantenha revisões mensais e acompanhe quedas bruscas de volume nos eventos-chave.'
    );
  }

  return {
    maturityScore,
    maturityTier,
    plannedTotal,
    matchedCount,
    missingInGa4Count,
    undocumentedActiveCount,
    namingHygienePct,
    namingIssues,
    stageBreakdown,
    items,
    recommendations: recommendations.slice(0, 3),
  };
}

function normalizeExperimentMetrics(exp: ExperimentProposal): ExperimentProposal {
  const impact = Math.round(Math.min(10, Math.max(1, Number.isFinite(exp.impact) ? exp.impact : 5)));
  const confidence = Math.round(
    Math.min(10, Math.max(1, Number.isFinite(exp.confidence) ? exp.confidence : 5))
  );
  const ease = Math.round(Math.min(10, Math.max(1, Number.isFinite(exp.ease) ? exp.ease : 5)));
  const controlVisitors = Math.round(
    Math.min(1_000_000_000, Math.max(0, Number.isFinite(exp.controlVisitors) ? exp.controlVisitors : 0))
  );
  const controlConversions = Math.min(
    controlVisitors,
    Math.round(
      Math.min(
        1_000_000_000,
        Math.max(0, Number.isFinite(exp.controlConversions) ? exp.controlConversions : 0)
      )
    )
  );
  const variantVisitors = Math.round(
    Math.min(1_000_000_000, Math.max(0, Number.isFinite(exp.variantVisitors) ? exp.variantVisitors : 0))
  );
  const variantConversions = Math.min(
    variantVisitors,
    Math.round(
      Math.min(
        1_000_000_000,
        Math.max(0, Number.isFinite(exp.variantConversions) ? exp.variantConversions : 0)
      )
    )
  );

  return {
    ...exp,
    impact,
    confidence,
    ease,
    iceScore: Math.max(1, Math.min(1000, impact * confidence * ease)),
    controlVisitors,
    controlConversions,
    variantVisitors,
    variantConversions,
  };
}

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'info' | 'error';
}

interface AiMetaState {
  source: AiRecommendationResponse['source'] | null;
  modelLabel: string;
  executiveSummary: string;
  warning?: string;
}

function makeFallbackAudit(project: ProjectRecord): PageAuditResult {
  return {
    url: project.url,
    mode: 'demo_snapshot',
    title: project.name,
    metaDescription: project.auditSummary,
    h1s: [project.name],
    h2s: [],
    ctas: [],
    forms: [],
    socialProofSignals: [],
    detectedTrackers: [],
    wordCount: 0,
    auditScore: project.auditScore,
    auditSummary: project.auditSummary,
    findings: [],
    fetchedAt: new Date().toISOString(),
  };
}

function makeFallbackGa4(project: ProjectRecord): Ga4ReportResult {
  if (!project.isDemo) {
    return {
      source: 'sandbox_demo',
      propertyId: project.ga4PropertyId || '',
      pagePath: '/',
      dateRangeLabel: 'Aguardando conexão GA4',
      sessions: 0,
      users: 0,
      conversions: 0,
      conversionRate: 0,
      engagementRate: 0,
      avgEngagementSeconds: 0,
      bounceRate: 0,
      dailySeries: [],
      funnel: [],
      existingEvents: [],
      missingKeyGaps: [],
      note: 'Conecte sua propriedade do Google Analytics 4 em Integrações para carregar sessões, conversões, funil e eventos reais.',
    };
  }

  const baseSessions = Math.max(0, Math.round(project.monthlyVisitors / 2));
  const convRate = Math.max(0, project.baselineConversionRate);
  const conversions = Math.round((baseSessions * convRate) / 100);
  const dailySeries =
    baseSessions > 0
      ? Array.from({ length: 14 }, (_, idx) => {
          const wave = 0.88 + Math.sin(idx * 0.9) * 0.14;
          const daySessions = Math.max(0, Math.round((baseSessions / 14) * wave));
          const dayConv = Math.max(0, Math.round((daySessions * convRate) / 100));
          return {
            date: `${String(idx + 7).padStart(2, '0')}/12`,
            sessions: daySessions,
            conversions: dayConv,
            engagementRate: Number((62 + Math.cos(idx * 0.7) * 4).toFixed(1)),
          };
        })
      : [];

  return {
    source: 'sandbox_demo',
    propertyId: project.ga4PropertyId || 'demo',
    pagePath: '/',
    dateRangeLabel: 'Últimos 14 dias (Demonstração)',
    sessions: baseSessions,
    users: Math.round(baseSessions * 0.84),
    conversions,
    conversionRate: convRate,
    engagementRate: baseSessions > 0 ? 62.5 : 0,
    avgEngagementSeconds: baseSessions > 0 ? 118 : 0,
    bounceRate: baseSessions > 0 ? 37.5 : 0,
    dailySeries,
    funnel: [],
    existingEvents: [],
    missingKeyGaps: [],
    note: 'Conecte sua propriedade GA4 em Integrações para substituir dados de demonstração por tráfego real.',
  };
}

function buildDemoMaps() {
  const audits: Record<string, PageAuditResult> = {};
  const ga4Reports: Record<string, Ga4ReportResult> = {};
  const events: Record<string, TrackingEventProposal[]> = {};
  const experiments: Record<string, ExperimentProposal[]> = {};
  const aiMetas: Record<string, AiMetaState> = {};

  for (const sc of DEMO_SCENARIOS) {
    audits[sc.id] = sc.audit;
    ga4Reports[sc.id] = sc.ga4;
    events[sc.id] = sc.events.map((ev) => ({ ...ev }));
    experiments[sc.id] = sc.experiments.map((exp) => ({ ...exp }));
    aiMetas[sc.id] = {
      source: null,
      modelLabel: 'Cenário inicial',
      executiveSummary: sc.executiveSummary,
    };
  }

  return { audits, ga4Reports, events, experiments, aiMetas };
}

function buildDefaultSimulation(project: ProjectRecord): ExecutiveReportSimulation {
  const visitors = Math.max(0, project.monthlyVisitors);
  const baseRate = Math.max(0, project.baselineConversionRate);
  const liftPct = 15;
  const ticket = Math.max(0, project.avgOrderValue);
  if (visitors <= 0 || baseRate <= 0 || ticket <= 0) {
    return {
      visitors,
      baseRate,
      liftPct,
      ticket,
      currentRevenue: 0,
      projectedRevenue: 0,
      incrementalMonthly: 0,
      incrementalAnnual: 0,
      extraConversions: 0,
    };
  }
  const currentConversions = visitors * (baseRate / 100);
  const projectedConversions = visitors * ((baseRate * (1 + liftPct / 100)) / 100);
  const extraConversions = Math.max(0, projectedConversions - currentConversions);
  const currentRevenue = currentConversions * ticket;
  const projectedRevenue = projectedConversions * ticket;
  const incrementalMonthly = Math.max(0, projectedRevenue - currentRevenue);
  return {
    visitors,
    baseRate,
    liftPct,
    ticket,
    currentRevenue,
    projectedRevenue,
    incrementalMonthly,
    incrementalAnnual: incrementalMonthly * 12,
    extraConversions,
  };
}

export function App() {
  const initialMaps = useMemo(() => buildDemoMaps(), []);

  // Roteamento público ?share=<slug> e pré-visualização offline
  const [sharedSlug, setSharedSlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const param = new URLSearchParams(window.location.search).get('share');
    return param && param.trim() ? param.trim() : null;
  });
  const [previewSharePayload, setPreviewSharePayload] = useState<SharedReportPayload | null>(null);

  // Navegação e modais
  const [activePillar, setActivePillar] = useState<PillarId>('analisar');
  const [snippetEvent, setSnippetEvent] = useState<TrackingEventProposal | null>(null);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [gtmModalOpen, setGtmModalOpen] = useState(false);
  const [gtmModalMounted, setGtmModalMounted] = useState(false);
  const [bqModalOpen, setBqModalOpen] = useState(false);
  const [bqModalMounted, setBqModalMounted] = useState(false);
  const [bqInitialQueryId, setBqInitialQueryId] = useState<BigQuerySqlQueryId>('funnel_sessions');
  const [bqActiveExperimentId, setBqActiveExperimentId] = useState<string | null>(null);
  const [splitTestExperiment, setSplitTestExperiment] = useState<ExperimentProposal | null>(null);
  const [copyLabExperimentId, setCopyLabExperimentId] = useState<string | null>(null);
  const [execReportOpen, setExecReportOpen] = useState(false);
  const [execReportSim, setExecReportSim] = useState<ExecutiveReportSimulation | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareModalSim, setShareModalSim] = useState<ExecutiveReportSimulation | null>(null);

  // Autenticação e estado de preview embutido
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [showOpenInBrowserLink, setShowOpenInBrowserLink] = useState<boolean>(() =>
    isEmbeddedContext()
  );
  const standaloneUrl = useMemo(() => getStandaloneUrl(), []);

  // Configurações exclusivas de sessão em memória (nunca persistidas no navegador)
  const [ga4Config, setGa4Config] = useState<Ga4ConfigSession>({
    propertyId: '',
    accessToken: '',
    pagePath: '/',
  });
  const [aiConfig, setAiConfig] = useState<AiConfigSession>({
    provider: 'local',
    apiKey: '',
  });

  // Dados sincronizados da conta (somente quando autenticado)
  const [savedProjects, setSavedProjects] = useState<ProjectRecord[]>([]);
  const [savedEvents, setSavedEvents] = useState<TrackingEventProposal[]>([]);
  const [savedExperiments, setSavedExperiments] = useState<ExperimentProposal[]>([]);
  const [savedSnapshots, setSavedSnapshots] = useState<AuditSnapshotRecord[]>([]);
  const [savedSharedReports, setSavedSharedReports] = useState<SharedReportRecord[]>([]);

  // Estado local/rascunho por projeto (demos e projetos recém-auditados)
  const [activeProjectId, setActiveProjectId] = useState<string>(DEMO_SCENARIOS[0].id);
  const [localProjects, setLocalProjects] = useState<Record<string, ProjectRecord>>({});
  const [auditsByProject, setAuditsByProject] = useState<Record<string, PageAuditResult>>(
    initialMaps.audits
  );
  const [ga4ByProject, setGa4ByProject] = useState<Record<string, Ga4ReportResult>>(
    initialMaps.ga4Reports
  );
  const [draftEventsByProject, setDraftEventsByProject] = useState<
    Record<string, TrackingEventProposal[]>
  >(initialMaps.events);
  const [draftExperimentsByProject, setDraftExperimentsByProject] = useState<
    Record<string, ExperimentProposal[]>
  >(initialMaps.experiments);
  const [aiMetaByProject, setAiMetaByProject] = useState<Record<string, AiMetaState>>(
    initialMaps.aiMetas
  );

  // Seleções e estados de carregamento
  const [activeExperimentId, setActiveExperimentId] = useState<string | null>(
    DEMO_SCENARIOS[0].experiments[0]?.id ?? null
  );
  const [isAuditing, setIsAuditing] = useState(false);
  const [isRefreshingGa4, setIsRefreshingGa4] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false);
  const [isCreatingShareLink, setIsCreatingShareLink] = useState(false);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [busyExperimentId, setBusyExperimentId] = useState<string | null>(null);
  const [cwvByProject, setCwvByProject] = useState<Record<string, PageSpeedCwvResult>>({});
  const [cwvStrategy, setCwvStrategy] = useState<'mobile' | 'desktop'>('mobile');
  const [isMeasuringCwv, setIsMeasuringCwv] = useState(false);
  const [cwvErrorByProject, setCwvErrorByProject] = useState<Record<string, string | null>>({});
  const [liveExperimentDataById, setLiveExperimentDataById] = useState<
    Record<string, Ga4ExperimentResultsResponse>
  >({});
  const [isSyncingExperimentId, setIsSyncingExperimentId] = useState<string | null>(null);

  // Notificações toast
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastSeq = useRef(1);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  // Sincronização em tempo real condicionada ao login Google
  useEffect(() => {
    let unsubWorkspace: (() => void) | null = null;
    let unsubSnapshots: (() => void) | null = null;
    let unsubSharedReports: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubWorkspace?.();
      unsubSnapshots?.();
      unsubSharedReports?.();
      unsubWorkspace = null;
      unsubSnapshots = null;
      unsubSharedReports = null;
      setUser(currentUser);

      if (!currentUser) {
        setSavedProjects([]);
        setSavedEvents([]);
        setSavedExperiments([]);
        setSavedSnapshots([]);
        setSavedSharedReports([]);
        setActiveProjectId((curr) => {
          const isDemo = Boolean(getDemoScenarioById(curr));
          return isDemo || curr.startsWith('local-') ? curr : DEMO_SCENARIOS[0].id;
        });
        return;
      }

      unsubWorkspace = subscribeUserWorkspace(currentUser.uid, {
        onProjects: (items) => setSavedProjects(items),
        onEvents: (items) => setSavedEvents(items),
        onExperiments: (items) => setSavedExperiments(items),
        onError: () => {
          notify('Não foi possível sincronizar seus projetos neste momento.', 'error');
        },
      });

      unsubSnapshots = subscribeAuditSnapshots(
        currentUser.uid,
        (items) => setSavedSnapshots(items),
        () => {
          notify('Não foi possível sincronizar o histórico de evolução agora.', 'error');
        }
      );

      unsubSharedReports = subscribeUserSharedReports(
        currentUser.uid,
        (items) => setSavedSharedReports(items),
        () => {
          notify('Não foi possível sincronizar seus links compartilhados agora.', 'error');
        }
      );
    });

    return () => {
      unsubWorkspace?.();
      unsubSnapshots?.();
      unsubSharedReports?.();
      unsubAuth();
    };
  }, [notify]);

  const activeProject: ProjectRecord = useMemo(() => {
    const persisted = savedProjects.find((p) => p.id === activeProjectId);
    if (persisted) return persisted;
    const local = localProjects[activeProjectId];
    if (local) return local;
    const demo = getDemoScenarioById(activeProjectId);
    if (demo) return demo.project;
    return DEMO_SCENARIOS[0].project;
  }, [activeProjectId, localProjects, savedProjects]);

  const activeAudit = useMemo(() => {
    return auditsByProject[activeProject.id] ?? makeFallbackAudit(activeProject);
  }, [auditsByProject, activeProject]);

  const activeGa4 = useMemo(() => {
    return ga4ByProject[activeProject.id] ?? makeFallbackGa4(activeProject);
  }, [ga4ByProject, activeProject]);

  const activeEvents = useMemo(() => {
    const persisted = savedEvents.filter((e) => e.projectId === activeProject.id);
    const drafts = draftEventsByProject[activeProject.id] ?? [];
    const persistedNames = new Set(persisted.map((p) => p.eventName));
    const uniqueDrafts = drafts.filter((d) => !d.persisted && !persistedNames.has(d.eventName));
    return [...persisted, ...uniqueDrafts];
  }, [activeProject.id, draftEventsByProject, savedEvents]);

  const activeExperiments = useMemo(() => {
    const persisted = savedExperiments.filter((e) => e.projectId === activeProject.id);
    const drafts = draftExperimentsByProject[activeProject.id] ?? [];
    const persistedTitles = new Set(persisted.map((p) => p.title.toLowerCase()));
    const uniqueDrafts = drafts.filter(
      (d) => !d.persisted && !persistedTitles.has(d.title.toLowerCase())
    );
    return [...persisted, ...uniqueDrafts];
  }, [activeProject.id, draftExperimentsByProject, savedExperiments]);

  const activeAiMeta: AiMetaState = aiMetaByProject[activeProject.id] ?? {
    source: null,
    modelLabel: '',
    executiveSummary: activeAudit.auditSummary,
  };

  const hasLiveGa4 = Boolean(ga4Config.propertyId.trim() && ga4Config.accessToken.trim());
  const hasLiveAi = Boolean(aiConfig.provider !== 'local' && aiConfig.apiKey.trim());
  const activeDataSourceMode = resolveDataSourceMode(
    activeProject.isDemo,
    hasLiveGa4 && activeGa4.source === 'ga4_live'
  );

  const localTaxonomy = useMemo(
    () =>
      buildLocalTaxonomyFallback({
        existingEvents: activeGa4.existingEvents,
        plannedEvents: activeEvents,
        missingKeyGaps: activeGa4.missingKeyGaps,
        goal: activeProject.goal,
      }),
    [activeGa4, activeEvents, activeProject.goal]
  );

  const [taxonomyResult, setTaxonomyResult] = useState<TaxonomyAuditResult>(localTaxonomy);

  useEffect(() => {
    setTaxonomyResult(localTaxonomy);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await auditGa4Taxonomy(
          {
            existingEvents: activeGa4.existingEvents,
            plannedEvents: activeEvents,
            missingKeyGaps: activeGa4.missingKeyGaps,
            goal: activeProject.goal,
          },
          controller.signal
        );
        if (
          !controller.signal.aborted &&
          result &&
          typeof result.maturityScore === 'number' &&
          Array.isArray(result.items) &&
          Array.isArray(result.stageBreakdown)
        ) {
          setTaxonomyResult(result);
        }
      } catch {
        // Fallback local já aplicado instantaneamente
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [localTaxonomy, activeGa4, activeEvents, activeProject.goal]);

  const activeSnapshots = useMemo(() => {
    const persisted = savedSnapshots.filter((s) => s.projectId === activeProject.id);
    if (persisted.length > 0) return persisted;
    return buildDemoSnapshotsForProject(
      activeProject,
      activeAudit,
      taxonomyResult,
      activeEvents,
      activeExperiments
    );
  }, [savedSnapshots, activeProject, activeAudit, taxonomyResult, activeEvents, activeExperiments]);

  const activeProjectSharedReports = useMemo(
    () => savedSharedReports.filter((r) => r.projectId === activeProject.id),
    [savedSharedReports, activeProject.id]
  );

  const activeCopyLabExperiment = useMemo(() => {
    if (!copyLabExperimentId) return null;
    return activeExperiments.find((e) => e.id === copyLabExperimentId) ?? null;
  }, [activeExperiments, copyLabExperimentId]);

  const handleExitSharedView = useCallback(() => {
    setSharedSlug(null);
    setPreviewSharePayload(null);
    if (typeof window !== 'undefined') {
      try {
        const nextUrl = new URL(window.location.href);
        if (nextUrl.searchParams.has('share')) {
          nextUrl.searchParams.delete('share');
          window.history.replaceState(
            {},
            '',
            `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
          );
        }
      } catch {
        // Ignora ambientes sem History API completa
      }
    }
  }, []);

  const openGtmExport = useCallback(() => {
    setGtmModalMounted(true);
    setGtmModalOpen(true);
  }, []);

  const openBigQuerySql = useCallback(
    (initialQueryId: BigQuerySqlQueryId = 'funnel_sessions', expId: string | null = null) => {
      setBqInitialQueryId(initialQueryId);
      setBqActiveExperimentId(expId);
      setBqModalMounted(true);
      setBqModalOpen(true);
    },
    []
  );

  const openSplitTest = useCallback((exp: ExperimentProposal) => {
    setSplitTestExperiment(exp);
  }, []);

  const openExecutiveReport = useCallback((sim: ExecutiveReportSimulation) => {
    setExecReportSim(sim);
    setExecReportOpen(true);
  }, []);

  const openShareReport = useCallback((sim: ExecutiveReportSimulation) => {
    setShareModalSim(sim);
    setShareModalOpen(true);
  }, []);

  const handleImportUndocumentedEvent = useCallback(
    (eventName: string) => {
      const cleanName = sanitizeEventName(eventName);
      const alreadyExists = activeEvents.some(
        (ev) => ev.eventName === cleanName || ev.eventName === eventName.trim()
      );
      if (alreadyExists) {
        notify(`O evento '${cleanName}' já está documentado no plano.`, 'info');
        return;
      }

      const importedEvent: TrackingEventProposal = {
        id: `imported-ev-${Date.now()}`,
        projectId: activeProject.id,
        eventName: cleanName,
        funnelStage: 'consideration',
        priority: 'media',
        trigger:
          cleanName !== eventName.trim()
            ? `Disparo detectado no GA4 (origem: ${eventName.trim()})`
            : 'Disparo já ativo detectado no GA4',
        rationale:
          'Evento ativo identificado na auditoria de taxonomia e incorporado ao plano para governança e exportação.',
        parameters: [],
        parametersJson: '[]',
        status: 'approved',
        persisted: false,
      };

      setDraftEventsByProject((prev) => ({
        ...prev,
        [activeProject.id]: [importedEvent, ...(prev[activeProject.id] ?? [])],
      }));
      notify(`Evento '${cleanName}' documentado no plano!`, 'success');
    },
    [activeEvents, activeProject.id, notify]
  );

  const handleSignIn = useCallback(async () => {
    setAuthBusy(true);
    try {
      const result = await signInWithGoogle();
      if (result.showOpenInBrowserLink) {
        setShowOpenInBrowserLink(true);
      }
      if (result.user) {
        notify(`Bem-vindo, ${result.user.displayName?.split(' ')[0] || 'visitante'}!`, 'success');
      } else if (result.message) {
        notify(result.message, 'info');
      }
      return result.user;
    } finally {
      setAuthBusy(false);
    }
  }, [notify]);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    notify('Você saiu da sua conta Google.', 'info');
  }, [notify]);

  const ensureAuthenticatedUser = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    notify('Entre com sua conta Google para salvar alterações na nuvem.', 'info');
    return await handleSignIn();
  }, [handleSignIn, notify]);

  /**
   * Garante um projectId real no Firestore antes de salvar eventos ou experimentos.
   * Se o usuário estiver explorando um cenário demo ou rascunho local, promove o projeto primeiro.
   */
  const ensureRealProjectId = useCallback(async (): Promise<string | null> => {
    const currentUser = await ensureAuthenticatedUser();
    if (!currentUser) return null;

    if (!activeProject.isDemo && !activeProject.id.startsWith('local-')) {
      return activeProject.id;
    }

    const oldId = activeProject.id;
    const newId = await saveProject({
      name: activeProject.name,
      url: activeProject.url,
      goal: activeProject.goal,
      industry: activeProject.industry,
      ga4PropertyId: activeProject.ga4PropertyId,
      monthlyVisitors: activeProject.monthlyVisitors,
      baselineConversionRate: activeProject.baselineConversionRate,
      avgOrderValue: activeProject.avgOrderValue,
      auditScore: activeAudit.auditScore,
      auditSummary: activeAudit.auditSummary,
    });

    const promoted: ProjectRecord = {
      ...activeProject,
      id: newId,
      ownerId: currentUser.uid,
      isDemo: false,
      auditScore: activeAudit.auditScore,
      auditSummary: activeAudit.auditSummary,
    };

    setLocalProjects((prev) => ({ ...prev, [newId]: promoted }));
    setAuditsByProject((prev) => ({ ...prev, [newId]: activeAudit }));
    setGa4ByProject((prev) => ({ ...prev, [newId]: activeGa4 }));
    setAiMetaByProject((prev) => ({ ...prev, [newId]: activeAiMeta }));
    setCwvByProject((prev) => (prev[oldId] ? { ...prev, [newId]: prev[oldId] } : prev));

    // Preserva rascunhos da sessão no novo projeto real
    const existingDraftEvents = draftEventsByProject[oldId] ?? [];
    if (existingDraftEvents.length > 0) {
      setDraftEventsByProject((prev) => ({
        ...prev,
        [newId]: existingDraftEvents.map((ev) => ({
          ...ev,
          projectId: newId,
          persisted: false,
        })),
      }));
    }

    const existingDraftExps = draftExperimentsByProject[oldId] ?? [];
    if (existingDraftExps.length > 0) {
      setDraftExperimentsByProject((prev) => ({
        ...prev,
        [newId]: existingDraftExps.map((exp) => ({
          ...exp,
          projectId: newId,
          persisted: false,
        })),
      }));
    }

    setActiveProjectId(newId);
    notify(`Projeto "${promoted.name}" criado na sua conta.`, 'success');
    return newId;
  }, [
    activeAiMeta,
    activeAudit,
    activeGa4,
    activeProject,
    draftEventsByProject,
    draftExperimentsByProject,
    ensureAuthenticatedUser,
    notify,
  ]);

  const handleSelectProject = useCallback(
    (projectId: string, isDemo: boolean) => {
      setActiveProjectId(projectId);
      if (isDemo) {
        const sc = getDemoScenarioById(projectId);
        setActiveExperimentId(sc?.experiments[0]?.id ?? null);
      } else {
        const firstSavedExp = savedExperiments.find((e) => e.projectId === projectId);
        setActiveExperimentId(firstSavedExp?.id ?? null);
      }
    },
    [savedExperiments]
  );

  const handleRunAudit = useCallback(
    async (values: AuditFormValues) => {
      setIsAuditing(true);
      try {
        const auditResult = await requestPageAudit({
          url: values.mode === 'url' ? values.url : values.url || 'https://exemplo.com.br',
          rawHtml: values.mode === 'html' ? values.rawHtml : undefined,
          goal: values.goal,
          industry: values.industry,
        });

        let liveReport: Ga4ReportResult | null = null;
        if (hasLiveGa4) {
          try {
            const fetched = await requestGa4Report({
              propertyId: ga4Config.propertyId.trim(),
              accessToken: ga4Config.accessToken.trim(),
              pagePath: ga4Config.pagePath.trim() || '/',
              goal: values.goal,
              useSandbox: false,
            });
            if (fetched.source === 'ga4_live') {
              liveReport = fetched;
            }
          } catch {
            notify('Auditoria concluída. Não foi possível ler o GA4 ao vivo agora.', 'info');
          }
        }

        const newLocalId = `local-${Date.now()}`;
        const newProj: ProjectRecord = {
          id: newLocalId,
          isDemo: false,
          name: values.name,
          url: auditResult.url || values.url,
          goal: values.goal,
          industry: values.industry,
          ga4PropertyId: liveReport?.propertyId || ga4Config.propertyId.trim() || undefined,
          monthlyVisitors: liveReport ? liveReport.sessions : 0,
          baselineConversionRate: liveReport ? liveReport.conversionRate : 0,
          avgOrderValue:
            liveReport && (liveReport.ecommerce?.avgOrderValue ?? 0) > 0
              ? liveReport.ecommerce!.avgOrderValue
              : 0,
          auditScore: auditResult.auditScore,
          auditSummary: auditResult.auditSummary,
        };

        const report: Ga4ReportResult = liveReport ?? makeFallbackGa4(newProj);

        setLocalProjects((prev) => ({ ...prev, [newLocalId]: newProj }));
        setAuditsByProject((prev) => ({ ...prev, [newLocalId]: auditResult }));
        setGa4ByProject((prev) => ({ ...prev, [newLocalId]: report }));
        setDraftEventsByProject((prev) => ({ ...prev, [newLocalId]: [] }));
        setDraftExperimentsByProject((prev) => ({ ...prev, [newLocalId]: [] }));
        setAiMetaByProject((prev) => ({
          ...prev,
          [newLocalId]: {
            source: null,
            modelLabel: 'Pronto para análise',
            executiveSummary: auditResult.auditSummary,
          },
        }));
        setActiveProjectId(newLocalId);
        setActiveExperimentId(null);
        notify(`Auditoria concluída com score ${auditResult.auditScore}/100!`, 'success');
      } catch (err) {
        notify(
          err instanceof Error
            ? err.message
            : 'Não foi possível auditar essa página agora. Tente colar o HTML manualmente.',
          'error'
        );
      } finally {
        setIsAuditing(false);
      }
    },
    [ga4Config, hasLiveGa4, notify]
  );

  const handleSaveProject = useCallback(async () => {
    setIsSavingProject(true);
    try {
      const currentUser = await ensureAuthenticatedUser();
      if (!currentUser) return;

      if (activeProject.isDemo || activeProject.id.startsWith('local-')) {
        await ensureRealProjectId();
      } else {
        await updateProject(activeProject.id, {
          name: activeProject.name,
          url: activeProject.url,
          goal: activeProject.goal,
          industry: activeProject.industry,
          ga4PropertyId: ga4Config.propertyId.trim() || activeProject.ga4PropertyId,
          monthlyVisitors: activeProject.monthlyVisitors,
          baselineConversionRate: activeProject.baselineConversionRate,
          avgOrderValue: activeProject.avgOrderValue,
          auditScore: activeAudit.auditScore,
          auditSummary: activeAudit.auditSummary,
        });
        notify('Projeto atualizado com sucesso.', 'success');
      }
    } catch {
      notify('Erro ao salvar o projeto. Tente novamente em instantes.', 'error');
    } finally {
      setIsSavingProject(false);
    }
  }, [activeAudit, activeProject, ensureAuthenticatedUser, ensureRealProjectId, ga4Config.propertyId, notify]);

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      try {
        await deleteProject(projectId);
        notify('Projeto removido da sua conta.', 'info');
        setActiveProjectId(DEMO_SCENARIOS[0].id);
        setActiveExperimentId(DEMO_SCENARIOS[0].experiments[0]?.id ?? null);
      } catch {
        notify('Não foi possível excluir o projeto agora.', 'error');
      }
    },
    [notify]
  );

  const handleRefreshGa4 = useCallback(async () => {
    if (!hasLiveGa4) {
      setIntegrationsOpen(true);
      return;
    }
    setIsRefreshingGa4(true);
    try {
      const report = await requestGa4Report({
        propertyId: ga4Config.propertyId.trim(),
        accessToken: ga4Config.accessToken.trim(),
        pagePath: ga4Config.pagePath.trim() || '/',
        goal: activeProject.goal,
        useSandbox: false,
      });
      setGa4ByProject((prev) => ({ ...prev, [activeProject.id]: report }));
      if (report.source === 'ga4_live') {
        const patch: Partial<ProjectRecord> = {
          monthlyVisitors: report.sessions,
          baselineConversionRate: report.conversionRate,
          ga4PropertyId: report.propertyId || ga4Config.propertyId.trim(),
          ...((report.ecommerce?.avgOrderValue ?? 0) > 0
            ? { avgOrderValue: report.ecommerce!.avgOrderValue }
            : {}),
        };
        if (activeProject.id.startsWith('local-')) {
          setLocalProjects((prev) => {
            const current = prev[activeProject.id] ?? activeProject;
            return {
              ...prev,
              [activeProject.id]: {
                ...current,
                ...patch,
              },
            };
          });
          notify(
            'Dados do Google Analytics 4 sincronizados! Clique em "Atualizar projeto" para salvar na sua conta.',
            'success'
          );
        } else if (!activeProject.isDemo) {
          setSavedProjects((prev) =>
            prev.map((p) => (p.id === activeProject.id ? { ...p, ...patch } : p))
          );
          notify(
            'Dados do Google Analytics 4 atualizados! Clique em "Atualizar projeto" para gravar os novos indicadores.',
            'success'
          );
        } else {
          notify('Dados do Google Analytics 4 atualizados!', 'success');
        }
      } else {
        notify(report.note || 'Exibindo dados demonstrativos.', 'info');
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Falha ao consultar o Google Analytics 4.',
        'error'
      );
    } finally {
      setIsRefreshingGa4(false);
    }
  }, [activeProject, ga4Config, hasLiveGa4, notify]);

  const handleMeasureCwv = useCallback(
    async (strategyOverride?: 'mobile' | 'desktop') => {
      const targetStrategy = strategyOverride ?? cwvStrategy;
      const targetUrl = (activeAudit.url || activeProject.url || '').trim();
      const projectId = activeProject.id;

      if (!targetUrl) {
        setCwvErrorByProject((prev) => ({
          ...prev,
          [projectId]: 'Informe uma URL válida antes de medir Core Web Vitals.',
        }));
        return;
      }

      setIsMeasuringCwv(true);
      setCwvErrorByProject((prev) => ({ ...prev, [projectId]: null }));

      if (activeProject.isDemo) {
        const auditScore = Math.max(0, Math.min(100, activeAudit.auditScore || 68));
        const trackerCount = activeAudit.detectedTrackers?.length ?? 2;
        const isDesktop = targetStrategy === 'desktop';
        const perfScore = Math.max(
          42,
          Math.min(
            98,
            Math.round(auditScore + (isDesktop ? 14 : 2) - Math.max(0, trackerCount - 2) * 3)
          )
        );
        const lcpMs = Math.round(
          Math.max(
            1350,
            Math.min(4600, (isDesktop ? 1850 : 2850) + (80 - auditScore) * 24 + trackerCount * 95)
          )
        );
        const inpMs = Math.round(
          Math.max(70, Math.min(480, (isDesktop ? 110 : 195) + trackerCount * 22))
        );
        const cls = Number(
          Math.max(0.02, Math.min(0.28, (isDesktop ? 0.05 : 0.09) + (75 - auditScore) * 0.002)).toFixed(2)
        );
        const fcpMs = Math.round(lcpMs * 0.62);
        const ttfbMs = isDesktop ? 340 : 480;
        const grade: 'Bom' | 'Precisa melhorar' | 'Crítico' =
          lcpMs <= 2500 && inpMs <= 200 && cls <= 0.1
            ? 'Bom'
            : lcpMs > 4000 || inpMs > 500 || cls > 0.25 || perfScore < 50
              ? 'Crítico'
              : 'Precisa melhorar';

        setCwvByProject((prev) => ({
          ...prev,
          [projectId]: {
            url: targetUrl,
            strategy: targetStrategy,
            source: 'heuristic_fallback',
            performanceScore: perfScore,
            lcpMs,
            inpMs,
            cls,
            fcpMs,
            ttfbMs,
            grade,
            opportunities: [
              {
                id: 'demo-render-blocking',
                title: 'Reduzir scripts bloqueantes e tags síncronas no <head>',
                savingsMs: Math.round(280 + trackerCount * 70),
              },
              {
                id: 'demo-lcp-image',
                title: 'Pré-carregar imagem/bloco principal da dobra (LCP)',
                savingsMs: isDesktop ? 240 : 420,
              },
              {
                id: 'demo-unused-js',
                title: 'Carregar trackers de terceiros sob demanda (consentimento/idle)',
                savingsMs: Math.round(160 + trackerCount * 45),
              },
            ],
            fetchedAt: new Date().toISOString(),
            note: 'Estimativa do cenário de demonstração (domínio fictício). Audite uma URL pública real para medir Core Web Vitals ao vivo via PageSpeed Insights / CrUX.',
          },
        }));
        setIsMeasuringCwv(false);
        notify(
          `Estimativa Core Web Vitals (${isDesktop ? 'Desktop' : 'Mobile'}) calculada para o cenário de demonstração.`,
          'info'
        );
        return;
      }

      try {
        const result = await requestPageSpeedCwv({
          url: targetUrl,
          strategy: targetStrategy,
        });
        setCwvByProject((prev) => ({ ...prev, [projectId]: result }));
        notify(
          `Core Web Vitals (${targetStrategy === 'mobile' ? 'Mobile' : 'Desktop'}) medido com sucesso.`,
          'success'
        );
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível medir os Core Web Vitals agora.';
        setCwvErrorByProject((prev) => ({ ...prev, [projectId]: msg }));
        notify(msg, 'error');
      } finally {
        setIsMeasuringCwv(false);
      }
    },
    [
      activeAudit.auditScore,
      activeAudit.detectedTrackers,
      activeAudit.url,
      activeProject.id,
      activeProject.isDemo,
      activeProject.url,
      cwvStrategy,
      notify,
    ]
  );

  const handleGenerateAi = useCallback(async () => {
    setIsGeneratingAi(true);
    try {
      const res = await requestAiRecommendations({
        project: activeProject,
        audit: activeAudit,
        ga4: activeGa4,
        aiConfig,
      });

      const mappedEvents: TrackingEventProposal[] = res.events.map((ev, idx) => ({
        ...ev,
        id: ev.id || `ai-ev-${Date.now()}-${idx}`,
        projectId: activeProject.id,
        persisted: false,
      }));

      const mappedExperiments: ExperimentProposal[] = res.experiments.map((exp, idx) =>
        normalizeExperimentMetrics({
          ...exp,
          id: exp.id || `ai-exp-${Date.now()}-${idx}`,
          projectId: activeProject.id,
          persisted: false,
        })
      );

      setDraftEventsByProject((prev) => {
        const existing = prev[activeProject.id] ?? [];
        const existingNames = new Set(existing.map((e) => e.eventName));
        const additions = mappedEvents.filter((e) => !existingNames.has(e.eventName));
        return { ...prev, [activeProject.id]: [...additions, ...existing] };
      });

      setDraftExperimentsByProject((prev) => {
        const existing = prev[activeProject.id] ?? [];
        const existingTitles = new Set(existing.map((e) => e.title.toLowerCase()));
        const additions = mappedExperiments.filter(
          (e) => !existingTitles.has(e.title.toLowerCase())
        );
        return { ...prev, [activeProject.id]: [...additions, ...existing] };
      });

      setAiMetaByProject((prev) => ({
        ...prev,
        [activeProject.id]: {
          source: res.source,
          modelLabel: res.modelLabel,
          executiveSummary: res.executiveSummary,
          warning: res.warning,
        },
      }));

      if (mappedExperiments[0]) {
        setActiveExperimentId(mappedExperiments[0].id);
      }

      notify(
        `${mappedEvents.length} eventos e ${mappedExperiments.length} hipóteses adicionados.`,
        'success'
      );
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar recomendações neste momento.',
        'error'
      );
    } finally {
      setIsGeneratingAi(false);
    }
  }, [activeAudit, activeGa4, activeProject, aiConfig, notify]);

  const handleSaveEvent = useCallback(
    async (event: TrackingEventProposal, nextStatus?: TrackingEventStatus) => {
      setBusyEventId(event.id);
      try {
        const realProjectId = await ensureRealProjectId();
        if (!realProjectId) return;

        if (event.persisted) {
          await updateTrackingEventStatus(event.id, nextStatus ?? event.status);
          notify(`Evento ${event.eventName} atualizado.`, 'success');
        } else {
          await saveTrackingEvent({
            ...event,
            projectId: realProjectId,
            status: nextStatus ?? event.status,
          });
          setDraftEventsByProject((prev) => ({
            ...prev,
            [realProjectId]: (prev[realProjectId] ?? []).filter(
              (item) => item.eventName !== event.eventName
            ),
          }));
          notify(`Evento ${event.eventName} aprovado e salvo!`, 'success');
        }
      } catch {
        notify('Não foi possível salvar o evento agora.', 'error');
      } finally {
        setBusyEventId(null);
      }
    },
    [ensureRealProjectId, notify]
  );

  const handleChangeEventStatus = useCallback(
    async (event: TrackingEventProposal, status: TrackingEventStatus) => {
      if (event.persisted) {
        setBusyEventId(event.id);
        try {
          await updateTrackingEventStatus(event.id, status);
          notify(`Status de ${event.eventName} atualizado.`, 'success');
        } catch {
          notify('Falha ao atualizar o status do evento.', 'error');
        } finally {
          setBusyEventId(null);
        }
      } else {
        setDraftEventsByProject((prev) => ({
          ...prev,
          [activeProject.id]: (prev[activeProject.id] ?? []).map((item) =>
            item.id === event.id ? { ...item, status } : item
          ),
        }));
      }
    },
    [activeProject.id, notify]
  );

  const handleDeleteEvent = useCallback(
    async (event: TrackingEventProposal) => {
      if (!event.persisted) {
        setDraftEventsByProject((prev) => ({
          ...prev,
          [activeProject.id]: (prev[activeProject.id] ?? []).filter((e) => e.id !== event.id),
        }));
        return;
      }
      setBusyEventId(event.id);
      try {
        await deleteTrackingEvent(event.id);
        notify(`Evento ${event.eventName} removido.`, 'info');
      } catch {
        notify('Não foi possível remover o evento.', 'error');
      } finally {
        setBusyEventId(null);
      }
    },
    [activeProject.id, notify]
  );

  const handleCreateCustomEvent = useCallback(
    async (
      draft: Omit<
        TrackingEventProposal,
        'id' | 'ownerId' | 'projectId' | 'persisted' | 'createdAt' | 'updatedAt'
      >
    ) => {
      const tempId = `custom-ev-${Date.now()}`;
      const eventObj: TrackingEventProposal = {
        ...draft,
        id: tempId,
        projectId: activeProject.id,
        persisted: false,
      };
      setDraftEventsByProject((prev) => ({
        ...prev,
        [activeProject.id]: [eventObj, ...(prev[activeProject.id] ?? [])],
      }));
      await handleSaveEvent(eventObj, 'approved');
    },
    [activeProject.id, handleSaveEvent]
  );

  const handleUpdateExperimentLocal = useCallback(
    (experimentId: string, patch: Partial<ExperimentProposal>) => {
      const applyPatch = (exp: ExperimentProposal): ExperimentProposal =>
        normalizeExperimentMetrics({ ...exp, ...patch });

      const isSaved = savedExperiments.some((e) => e.id === experimentId);
      if (isSaved) {
        setSavedExperiments((prev) =>
          prev.map((exp) => (exp.id === experimentId ? applyPatch(exp) : exp))
        );
      } else {
        setDraftExperimentsByProject((prev) => ({
          ...prev,
          [activeProject.id]: (prev[activeProject.id] ?? []).map((exp) =>
            exp.id === experimentId ? applyPatch(exp) : exp
          ),
        }));
      }
    },
    [activeProject.id, savedExperiments]
  );

  const handleSyncGa4Experiment = useCallback(
    async (experiment: ExperimentProposal) => {
      if (!hasLiveGa4) {
        setIntegrationsOpen(true);
        notify(
          'Conecte sua propriedade do Google Analytics 4 em Integrações antes de sincronizar o experimento.',
          'info'
        );
        return;
      }

      const experimentKey = slugifyExperimentKey(experiment.title || experiment.id);
      const conversionEvent = deriveConversionEvent(experiment.primaryMetric, activeProject.goal);
      setIsSyncingExperimentId(experiment.id);
      try {
        const res = await requestGa4ExperimentResults(
          {
            propertyId: ga4Config.propertyId.trim(),
            experimentKey,
            conversionEvent,
            pagePath: ga4Config.pagePath.trim() || '/',
            goal: activeProject.goal,
            useSandbox: false,
          },
          ga4Config.accessToken.trim()
        );

        setLiveExperimentDataById((prev) => ({
          ...prev,
          [experiment.id]: res,
        }));

        if (res.source === 'ga4_live') {
          if (res.control.visitors > 0 || res.variant.visitors > 0) {
            handleUpdateExperimentLocal(experiment.id, {
              controlVisitors: res.control.visitors,
              controlConversions: res.control.conversions,
              variantVisitors: res.variant.visitors,
              variantConversions: res.variant.conversions,
            });
          }
          notify(
            res.arms.length > 0
              ? `Experimento sincronizado do GA4 (${res.arms.length} braço(s) encontrado(s)).`
              : res.note ||
                'Leitura do GA4 concluída sem exposições registradas para este experimento.',
            'success'
          );
        } else if (res.source === 'ga4_dimensions_missing') {
          notify(
            'As dimensões customizadas experiment_id e variant_id precisam ser registradas no GA4. Siga as instruções exibidas no experimento.',
            'info'
          );
        } else {
          notify(res.note || 'Resultados carregados em modo sandbox.', 'info');
        }
      } catch (err) {
        notify(
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível sincronizar este experimento com o Google Analytics 4.',
          'error'
        );
      } finally {
        setIsSyncingExperimentId((curr) => (curr === experiment.id ? null : curr));
      }
    },
    [activeProject.goal, ga4Config, handleUpdateExperimentLocal, hasLiveGa4, notify]
  );

  const handleUpdateExperimentScores = useCallback(
    (experimentId: string, impact: number, confidence: number, ease: number) => {
      const nextImpact = Math.round(Math.min(10, Math.max(1, impact)));
      const nextConfidence = Math.round(Math.min(10, Math.max(1, confidence)));
      const nextEase = Math.round(Math.min(10, Math.max(1, ease)));
      handleUpdateExperimentLocal(experimentId, {
        impact: nextImpact,
        confidence: nextConfidence,
        ease: nextEase,
        iceScore: Math.max(1, Math.min(1000, nextImpact * nextConfidence * nextEase)),
      });
    },
    [handleUpdateExperimentLocal]
  );

  const handleSaveExperiment = useCallback(
    async (experiment: ExperimentProposal) => {
      setBusyExperimentId(experiment.id);
      try {
        const realProjectId = await ensureRealProjectId();
        if (!realProjectId) return;

        const normalized = normalizeExperimentMetrics(experiment);

        if (normalized.persisted) {
          const currentExperiment =
            savedExperiments.find((item) => item.id === normalized.id) ?? normalized;
          await updateExperiment(
            normalized.id,
            {
              title: normalized.title,
              hypothesis: normalized.hypothesis,
              elementTarget: normalized.elementTarget,
              controlCopy: normalized.controlCopy,
              variantCopy: normalized.variantCopy,
              primaryMetric: normalized.primaryMetric,
              guardrailMetric: normalized.guardrailMetric,
              impact: normalized.impact,
              confidence: normalized.confidence,
              ease: normalized.ease,
              iceScore: normalized.iceScore,
              expectedLiftPct: normalized.expectedLiftPct,
              status: normalized.status,
              controlVisitors: normalized.controlVisitors,
              controlConversions: normalized.controlConversions,
              variantVisitors: normalized.variantVisitors,
              variantConversions: normalized.variantConversions,
              learningNote: normalized.learningNote,
            },
            currentExperiment
          );
          notify('Experimento atualizado na sua conta.', 'success');
        } else {
          const newId = await saveExperiment({
            ...normalized,
            projectId: realProjectId,
          });
          setDraftExperimentsByProject((prev) => ({
            ...prev,
            [realProjectId]: (prev[realProjectId] ?? []).filter(
              (item) => item.title.toLowerCase() !== normalized.title.toLowerCase()
            ),
          }));
          setActiveExperimentId(newId);
          notify('Experimento salvo com sucesso!', 'success');
        }
      } catch {
        notify('Não foi possível salvar o experimento agora.', 'error');
      } finally {
        setBusyExperimentId(null);
      }
    },
    [ensureRealProjectId, notify, savedExperiments]
  );

  const handleDeleteExperiment = useCallback(
    async (experiment: ExperimentProposal) => {
      if (!experiment.persisted) {
        setDraftExperimentsByProject((prev) => ({
          ...prev,
          [activeProject.id]: (prev[activeProject.id] ?? []).filter((e) => e.id !== experiment.id),
        }));
        return;
      }
      setBusyExperimentId(experiment.id);
      try {
        await deleteExperiment(experiment.id);
        notify('Experimento excluído.', 'info');
      } catch {
        notify('Não foi possível excluir o experimento.', 'error');
      } finally {
        setBusyExperimentId(null);
      }
    },
    [activeProject.id, notify]
  );

  const handleCreateCustomExperiment = useCallback(
    async (draft: {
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
    }) => {
      const tempId = `custom-exp-${Date.now()}`;
      const newExp: ExperimentProposal = normalizeExperimentMetrics({
        id: tempId,
        projectId: activeProject.id,
        ...draft,
        iceScore: draft.impact * draft.confidence * draft.ease,
        status: 'backlog',
        controlVisitors: 0,
        controlConversions: 0,
        variantVisitors: 0,
        variantConversions: 0,
        learningNote: '',
        persisted: false,
      });
      setDraftExperimentsByProject((prev) => ({
        ...prev,
        [activeProject.id]: [newExp, ...(prev[activeProject.id] ?? [])],
      }));
      setActiveExperimentId(tempId);
      await handleSaveExperiment(newExp);
    },
    [activeProject.id, handleSaveExperiment]
  );

  const handleCreateBlankExperiment = useCallback(
    async (title: string) => {
      const tempId = `blank-exp-${Date.now()}`;
      const newExp: ExperimentProposal = {
        id: tempId,
        projectId: activeProject.id,
        title,
        hypothesis: 'Se ajustarmos o elemento principal da página, esperamos elevar a conversão mantendo as métricas de proteção estáveis.',
        elementTarget: 'Bloco de decisão principal',
        controlCopy: 'Versão atual publicada (A)',
        variantCopy: 'Nova proposta com benefício e prova social (B)',
        primaryMetric: 'Taxa de conversão principal',
        guardrailMetric: 'Taxa de rejeição',
        impact: 7,
        confidence: 7,
        ease: 8,
        iceScore: 392,
        expectedLiftPct: 12,
        status: 'backlog',
        controlVisitors: 0,
        controlConversions: 0,
        variantVisitors: 0,
        variantConversions: 0,
        learningNote: '',
        persisted: false,
      };
      setDraftExperimentsByProject((prev) => ({
        ...prev,
        [activeProject.id]: [newExp, ...(prev[activeProject.id] ?? [])],
      }));
      setActiveExperimentId(tempId);
      notify('Novo teste A/B adicionado ao projeto.', 'success');
    },
    [activeProject.id, notify]
  );

  const handlePromoteToExperiment = useCallback((exp: ExperimentProposal) => {
    setActiveExperimentId(exp.id);
    setActivePillar('experimentar');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handlePromoteGapToExperiment = useCallback(
    async (gap: CompetitiveGapHypothesis) => {
      const normalizedTitle = gap.title.trim().toLowerCase();
      const duplicate = activeExperiments.find(
        (e) => e.title.trim().toLowerCase() === normalizedTitle
      );
      if (duplicate) {
        setActiveExperimentId(duplicate.id);
        notify('Esta hipótese já está no projeto. Confira no pilar Experimentar.', 'info');
        return;
      }

      const tempId = `gap-exp-${Date.now()}`;
      const candidate: ExperimentProposal = normalizeExperimentMetrics({
        id: tempId,
        projectId: activeProject.id,
        title: gap.title,
        hypothesis: gap.hypothesis,
        elementTarget: gap.elementTarget,
        controlCopy: gap.controlCopy,
        variantCopy: gap.variantCopy,
        primaryMetric: gap.primaryMetric,
        guardrailMetric: gap.guardrailMetric,
        impact: gap.impact,
        confidence: gap.confidence,
        ease: gap.ease,
        iceScore: gap.iceScore,
        expectedLiftPct: gap.expectedLiftPct,
        status: 'backlog',
        controlVisitors: 0,
        controlConversions: 0,
        variantVisitors: 0,
        variantConversions: 0,
        learningNote: '',
        persisted: false,
      });

      const isPersistedProject =
        !activeProject.isDemo && !activeProject.id.startsWith('local-') && Boolean(auth.currentUser);

      if (isPersistedProject) {
        try {
          const newId = await saveExperiment({
            ...candidate,
            projectId: activeProject.id,
          });
          setActiveExperimentId(newId);
          notify(
            `Hipótese "${gap.title}" salva no projeto! Abra Experimentar para configurá-la.`,
            'success'
          );
          return;
        } catch {
          // Mantém rascunho em memória caso ocorra falha de rede
        }
      }

      setDraftExperimentsByProject((prev) => ({
        ...prev,
        [activeProject.id]: [candidate, ...(prev[activeProject.id] ?? [])],
      }));
      setActiveExperimentId(tempId);
      notify(
        `Hipótese "${gap.title}" adicionada! Abra o pilar Experimentar para testar.`,
        'success'
      );
    },
    [activeExperiments, activeProject, notify]
  );

  const handleGenerateCopyLab = useCallback(
    (req: CopyLabRequest) => generateCopyLabVariations(req, aiConfig),
    [aiConfig]
  );

  const handleApplyCopyLabVariation = useCallback(
    (variantCopy: string, frameworkLabel: string) => {
      if (!activeCopyLabExperiment) return;
      handleUpdateExperimentLocal(activeCopyLabExperiment.id, { variantCopy });
      notify(`Copy (${frameworkLabel}) aplicada na Variante B!`, 'success');
    },
    [activeCopyLabExperiment, handleUpdateExperimentLocal, notify]
  );

  const handleCaptureSnapshot = useCallback(
    async (label: string) => {
      setIsSavingSnapshot(true);
      try {
        const realProjectId = await ensureRealProjectId();
        if (!realProjectId) return;

        const totalEventsCount = activeEvents.length;
        const implementedEventsCount = Math.min(
          totalEventsCount,
          activeEvents.filter((ev) => ev.status === 'implemented').length
        );
        const safeConversionRate = Math.min(
          100,
          Math.max(0, Number(activeGa4.conversionRate || activeProject.baselineConversionRate || 0))
        );

        await saveAuditSnapshot({
          projectId: realProjectId,
          label: label.trim().slice(0, 100) || 'Revisão de evolução',
          auditScore: Math.round(Math.min(100, Math.max(0, activeAudit.auditScore))),
          maturityScore: Math.round(Math.min(100, Math.max(0, taxonomyResult.maturityScore))),
          conversionRate: safeConversionRate,
          implementedEventsCount,
          totalEventsCount,
        });
        notify('Snapshot de evolução registrado com sucesso!', 'success');
      } catch {
        notify('Não foi possível registrar o snapshot agora. Tente novamente.', 'error');
      } finally {
        setIsSavingSnapshot(false);
      }
    },
    [activeAudit.auditScore, activeEvents, activeGa4.conversionRate, activeProject.baselineConversionRate, ensureRealProjectId, notify, taxonomyResult.maturityScore]
  );

  const handleDeleteSnapshot = useCallback(
    async (snapshotId: string) => {
      try {
        await deleteAuditSnapshot(snapshotId);
        notify('Snapshot removido do histórico.', 'info');
      } catch {
        notify('Não foi possível remover o snapshot agora.', 'error');
      }
    },
    [notify]
  );

  const buildSharedReportPayload = useCallback(
    (sim: ExecutiveReportSimulation): SharedReportPayload => {
      const implementedCount = activeEvents.filter((e) => e.status === 'implemented').length;
      const coveragePct =
        activeEvents.length > 0 ? Math.round((implementedCount / activeEvents.length) * 100) : 0;

      return sanitizeSharedReportPayload({
        platform: 'TupiniRocket',
        version: 1,
        exportedAt: new Date().toISOString(),
        project: {
          name: activeProject.name,
          url: activeProject.url,
          goal: activeProject.goal,
          industry: activeProject.industry,
          auditScore: activeAudit.auditScore,
          auditSummary: activeAudit.auditSummary,
        },
        kpis: {
          sessions: activeGa4.sessions,
          conversionRate: activeGa4.conversionRate,
          engagementRate: activeGa4.engagementRate,
          coveragePct,
          maturityScore: taxonomyResult.maturityScore,
          incrementalMonthly: sim.incrementalMonthly,
          incrementalAnnual: sim.incrementalAnnual,
        },
        simulation: {
          visitors: sim.visitors,
          baseRate: sim.baseRate,
          liftPct: sim.liftPct,
          ticket: sim.ticket,
        },
        snapshots: activeSnapshots.map((s) => ({
          label: s.label,
          auditScore: s.auditScore,
          maturityScore: s.maturityScore,
          conversionRate: s.conversionRate,
          createdAt: s.createdAt,
        })),
        experiments: activeExperiments.map((exp) => ({
          title: exp.title,
          status: exp.status,
          iceScore: exp.iceScore,
          expectedLiftPct: exp.expectedLiftPct,
          primaryMetric: exp.primaryMetric,
          learningNote: exp.learningNote,
        })),
        events: activeEvents.map((ev) => ({
          eventName: ev.eventName,
          funnelStage: ev.funnelStage,
          priority: ev.priority,
          status: ev.status,
          trigger: ev.trigger,
        })),
      });
    },
    [activeAudit, activeEvents, activeExperiments, activeGa4, activeProject, activeSnapshots, taxonomyResult.maturityScore]
  );

  const handleCreateShareLink = useCallback(
    async (title: string): Promise<{ shareSlug: string; url: string } | null> => {
      setIsCreatingShareLink(true);
      try {
        const realProjectId = await ensureRealProjectId();
        if (!realProjectId) return null;
        const sim = shareModalSim ?? execReportSim ?? buildDefaultSimulation(activeProject);
        const payload = buildSharedReportPayload(sim);
        const result = await createSharedReport({
          projectId: realProjectId,
          title,
          payload,
        });
        notify('Link público criado e pronto para compartilhar!', 'success');
        return result;
      } catch (err) {
        notify(
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível gerar o link público agora.',
          'error'
        );
        return null;
      } finally {
        setIsCreatingShareLink(false);
      }
    },
    [activeProject, buildSharedReportPayload, ensureRealProjectId, execReportSim, notify, shareModalSim]
  );

  const handleRevokeShareLink = useCallback(
    async (shareSlug: string) => {
      try {
        await revokeSharedReport(shareSlug);
        notify('Link público revogado com sucesso.', 'info');
      } catch {
        notify('Não foi possível revogar o link agora.', 'error');
      }
    },
    [notify]
  );

  const handlePreviewShareOffline = useCallback(() => {
    const sim = shareModalSim ?? execReportSim ?? buildDefaultSimulation(activeProject);
    const payload = buildSharedReportPayload(sim);
    setShareModalOpen(false);
    setPreviewSharePayload(payload);
  }, [activeProject, buildSharedReportPayload, execReportSim, shareModalSim]);

  if (sharedSlug || previewSharePayload) {
    return (
      <Suspense
        fallback={
          <div className="tr-shared-shell">
            <main className="tr-shared-main">
              <div className="tr-card tr-loading-card" role="status">
                Carregando estudo de caso público...
              </div>
            </main>
          </div>
        }
      >
        <SharedReportView
          slug={previewSharePayload ? undefined : (sharedSlug ?? undefined)}
          initialPayload={previewSharePayload}
          onExitToApp={handleExitSharedView}
        />
      </Suspense>
    );
  }

  return (
    <div className="tr-app">
      <Header
        activePillar={activePillar}
        onSelectPillar={(p) => {
          setActivePillar(p);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenIntegrations={() => setIntegrationsOpen(true)}
        user={user}
        authBusy={authBusy}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        showOpenInBrowserLink={showOpenInBrowserLink}
        standaloneUrl={standaloneUrl}
        hasLiveGa4={hasLiveGa4}
        hasLiveAi={hasLiveAi}
        pendingCount={{
          events: activeEvents.length,
          experiments: activeExperiments.length,
        }}
      />

      {!user && showOpenInBrowserLink && standaloneUrl ? (
        <div className="tr-embedded-banner" role="region" aria-label="Aviso de login em janela incorporada">
          <div className="tr-embedded-banner-inner">
            <span>
              Você pode explorar livremente todos os cenários. Para salvar seus projetos com sua
              conta Google sem bloqueio de janela:
            </span>
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tr-embedded-link"
            >
              <IconExternalLink size={14} />
              Abrir no navegador para entrar
            </a>
          </div>
        </div>
      ) : null}

      <main className="tr-main">
        {activePillar === 'analisar' ? (
          <AnalisarView
            demoScenarios={DEMO_SCENARIOS.map((s) => ({
              id: s.id,
              shortLabel: s.shortLabel,
              segmentTag: s.segmentTag,
              project: s.project,
            }))}
            savedProjects={savedProjects}
            activeProject={activeProject}
            audit={activeAudit}
            ga4={activeGa4}
            isAuditing={isAuditing}
            isRefreshingGa4={isRefreshingGa4}
            isSavingProject={isSavingProject}
            hasLiveGa4={hasLiveGa4}
            dataSourceMode={activeDataSourceMode}
            taxonomy={taxonomyResult}
            onSelectProject={handleSelectProject}
            onRunAudit={handleRunAudit}
            onSaveProject={handleSaveProject}
            onDeleteProject={handleDeleteProject}
            onRefreshGa4={handleRefreshGa4}
            onGoToHipotetizar={() => setActivePillar('hipotetizar')}
            onOpenIntegrations={() => setIntegrationsOpen(true)}
            onOpenGtmExport={openGtmExport}
            onImportUndocumentedEvent={handleImportUndocumentedEvent}
            onCompareUrls={compareCompetitorUrls}
            onPromoteGapToExperiment={handlePromoteGapToExperiment}
            onNotify={notify}
            cwvResult={cwvByProject[activeProject.id] ?? null}
            cwvStrategy={cwvStrategy}
            isMeasuringCwv={isMeasuringCwv}
            cwvError={cwvErrorByProject[activeProject.id] ?? null}
            onChangeCwvStrategy={setCwvStrategy}
            onMeasureCwv={handleMeasureCwv}
          />
        ) : null}

        {activePillar === 'hipotetizar' ? (
          <Suspense
            fallback={
              <div className="tr-card tr-loading-card" role="status">
                Carregando módulo...
              </div>
            }
          >
            <HipotetizarView
              projectName={activeProject.name}
              events={activeEvents}
              experiments={activeExperiments}
              aiMeta={activeAiMeta}
              isGeneratingAi={isGeneratingAi}
              busyEventId={busyEventId}
              busyExperimentId={busyExperimentId}
              onGenerateAi={handleGenerateAi}
              onOpenSnippet={(ev) => setSnippetEvent(ev)}
              onOpenGtmExport={openGtmExport}
              onOpenBigQuerySql={() => openBigQuerySql('funnel_sessions')}
              onSaveEvent={handleSaveEvent}
              onChangeEventStatus={handleChangeEventStatus}
              onDeleteEvent={handleDeleteEvent}
              onCreateCustomEvent={handleCreateCustomEvent}
              onUpdateExperimentScores={handleUpdateExperimentScores}
              onSaveExperiment={handleSaveExperiment}
              onPromoteToExperiment={handlePromoteToExperiment}
              onDeleteExperiment={handleDeleteExperiment}
              onCreateCustomExperiment={handleCreateCustomExperiment}
            />
          </Suspense>
        ) : null}

        {activePillar === 'experimentar' ? (
          <Suspense
            fallback={
              <div className="tr-card tr-loading-card" role="status">
                Carregando módulo...
              </div>
            }
          >
            <ExperimentarView
              project={activeProject}
              experiments={activeExperiments}
              activeExperimentId={activeExperimentId}
              busyExperimentId={busyExperimentId}
              dataSourceMode={activeDataSourceMode}
              onOpenIntegrations={() => setIntegrationsOpen(true)}
              onSelectExperiment={setActiveExperimentId}
              onUpdateExperimentLocal={handleUpdateExperimentLocal}
              onSaveExperiment={handleSaveExperiment}
              onDeleteExperiment={handleDeleteExperiment}
              onCreateBlankExperiment={handleCreateBlankExperiment}
              onOpenSplitTest={openSplitTest}
              onOpenCopyLab={(exp) => setCopyLabExperimentId(exp.id)}
              onOpenBigQuerySql={(expId) => openBigQuerySql('ab_experiment_results', expId)}
              onEvaluateSequential={evaluateSequentialStats}
              onEvaluateMultiVariant={evaluateMultiVariantStats}
              onEvaluateGuardrails={evaluateGuardrailStats}
              onNotify={notify}
              liveExperimentData={(() => {
                const resolvedId =
                  activeExperimentId &&
                  activeExperiments.some((e) => e.id === activeExperimentId)
                    ? activeExperimentId
                    : activeExperiments[0]?.id ?? null;
                return resolvedId ? (liveExperimentDataById[resolvedId] ?? null) : null;
              })()}
              isSyncingExperiment={(() => {
                const resolvedId =
                  activeExperimentId &&
                  activeExperiments.some((e) => e.id === activeExperimentId)
                    ? activeExperimentId
                    : activeExperiments[0]?.id ?? null;
                return Boolean(resolvedId && isSyncingExperimentId === resolvedId);
              })()}
              onSyncGa4Experiment={handleSyncGa4Experiment}
            />
          </Suspense>
        ) : null}

        {activePillar === 'crescer' ? (
          <Suspense
            fallback={
              <div className="tr-card tr-loading-card" role="status">
                Carregando módulo...
              </div>
            }
          >
            <CrescerView
              project={activeProject}
              audit={activeAudit}
              ga4={activeGa4}
              events={activeEvents}
              experiments={activeExperiments}
              snapshots={activeSnapshots}
              taxonomyMaturityScore={taxonomyResult.maturityScore}
              isSavingSnapshot={isSavingSnapshot}
              dataSourceMode={activeDataSourceMode}
              onOpenIntegrations={() => setIntegrationsOpen(true)}
              onCaptureSnapshot={handleCaptureSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onOpenExperiment={(expId) => {
                setActiveExperimentId(expId);
                setActivePillar('experimentar');
              }}
              onOpenGtmExport={openGtmExport}
              onOpenBigQuerySql={() => openBigQuerySql('funnel_sessions')}
              onOpenExecutiveReport={openExecutiveReport}
              onOpenShareReport={openShareReport}
              onNotify={notify}
            />
          </Suspense>
        ) : null}
      </main>

      <footer className="tr-footer">
        <div className="tr-footer-inner">
          <div className="tr-footer-brand">
            <img
              src="/brand/logos/logo-horizontal-claro.svg"
              alt="TupiniRocket"
              width={220}
              height={58}
            />
            <p className="tr-footer-tagline">FROM DATA TO GROWTH</p>
          </div>
          <div className="tr-footer-meta">
            <p>
              Suas chaves de Google Analytics 4, Gemini e OpenAI permanecem apenas nesta sessão
              ativa e não ficam gravadas no navegador.
            </p>
            <p className="tr-muted-xs">
              TupiniRocket · Análise, mensuração e experimentação. ·{' '}
              <a href="/api/docs" target="_blank" rel="noopener noreferrer">
                API OpenAPI (/api/docs)
              </a>
            </p>
          </div>
        </div>
      </footer>

      {snippetEvent ? (
        <Suspense fallback={null}>
          <SnippetModal
            event={snippetEvent}
            isOpen={Boolean(snippetEvent)}
            onClose={() => setSnippetEvent(null)}
          />
        </Suspense>
      ) : null}

      {integrationsOpen ? (
        <Suspense fallback={null}>
          <IntegrationsDrawer
            isOpen={integrationsOpen}
            onClose={() => setIntegrationsOpen(false)}
            ga4Config={ga4Config}
            aiConfig={aiConfig}
            onSaveGa4={(cfg) => {
              setGa4Config(cfg);
              notify('Configuração de Google Analytics 4 atualizada nesta sessão.', 'success');
            }}
            onSaveAi={(cfg) => {
              setAiConfig(cfg);
              notify('Configuração de inteligência atualizada nesta sessão.', 'success');
            }}
            onTestGa4={testGa4Connection}
            onListGa4Properties={(token, useSandbox) => fetchGa4Properties(token, useSandbox)}
            onConnectGa4OAuth={connectGoogleAnalyticsOAuth}
          />
        </Suspense>
      ) : null}

      {gtmModalMounted ? (
        <Suspense fallback={null}>
          <GtmExportModal
            isOpen={gtmModalOpen}
            onClose={() => setGtmModalOpen(false)}
            projectName={activeProject.name}
            events={activeEvents}
            onExported={(filename, count) =>
              notify(`Container GTM exportado (${count} tags): ${filename}`, 'success')
            }
          />
        </Suspense>
      ) : null}

      {bqModalMounted ? (
        <Suspense fallback={null}>
          <BigQuerySqlModal
            isOpen={bqModalOpen}
            onClose={() => setBqModalOpen(false)}
            project={activeProject}
            ga4PropertyId={ga4Config.propertyId || activeProject.ga4PropertyId}
            pagePath={ga4Config.pagePath || activeGa4.pagePath}
            events={activeEvents}
            experiments={activeExperiments}
            activeExperiment={
              activeExperiments.find(
                (e) => e.id === (bqActiveExperimentId ?? activeExperimentId)
              ) ??
              activeExperiments[0] ??
              null
            }
            initialQueryId={bqInitialQueryId}
            onExported={(filename, queryCount) =>
              notify(
                queryCount > 1
                  ? `Pacote BigQuery SQL exportado (${queryCount} consultas): ${filename}`
                  : `Consulta BigQuery SQL exportada: ${filename}`,
                'success'
              )
            }
          />
        </Suspense>
      ) : null}

      {splitTestExperiment ? (
        <Suspense fallback={null}>
          <SplitTestModal
            isOpen={Boolean(splitTestExperiment)}
            onClose={() => setSplitTestExperiment(null)}
            projectName={activeProject.name}
            pageUrl={activeProject.url}
            experiment={splitTestExperiment}
            events={activeEvents}
            onExported={(filename, experimentKey) =>
              notify(
                `Código Split-Test A/B exportado (${experimentKey}): ${filename}`,
                'success'
              )
            }
          />
        </Suspense>
      ) : null}

      {activeCopyLabExperiment ? (
        <Suspense fallback={null}>
          <CopyLabModal
            isOpen={Boolean(activeCopyLabExperiment)}
            onClose={() => setCopyLabExperimentId(null)}
            project={activeProject}
            experiment={activeCopyLabExperiment}
            audit={activeAudit}
            aiConfig={aiConfig}
            onGenerate={handleGenerateCopyLab}
            onApplyVariation={handleApplyCopyLabVariation}
          />
        </Suspense>
      ) : null}

      {execReportOpen && execReportSim ? (
        <Suspense fallback={null}>
          <ExecutiveReportModal
            isOpen={execReportOpen}
            onClose={() => setExecReportOpen(false)}
            project={activeProject}
            audit={activeAudit}
            ga4={activeGa4}
            taxonomy={taxonomyResult}
            events={activeEvents}
            experiments={activeExperiments}
            simulation={execReportSim}
            onExported={(mode, filename) =>
              notify(
                mode === 'print'
                  ? 'Impressão / exportação PDF do Relatório Executivo aberta.'
                  : `Relatório Executivo HTML exportado: ${filename ?? 'relatorio-executivo.html'}`,
                'success'
              )
            }
          />
        </Suspense>
      ) : null}

      {shareModalOpen ? (
        <Suspense fallback={null}>
          <ShareReportModal
            isOpen={shareModalOpen}
            onClose={() => setShareModalOpen(false)}
            project={activeProject}
            audit={activeAudit}
            ga4={activeGa4}
            taxonomy={taxonomyResult}
            events={activeEvents}
            experiments={activeExperiments}
            snapshots={activeSnapshots}
            simulation={shareModalSim ?? execReportSim ?? buildDefaultSimulation(activeProject)}
            userSignedIn={Boolean(user)}
            existingLinks={activeProjectSharedReports}
            isCreating={isCreatingShareLink}
            onCreateLink={handleCreateShareLink}
            onRevokeLink={handleRevokeShareLink}
            onPreviewOffline={handlePreviewShareOffline}
            onNotify={notify}
          />
        </Suspense>
      ) : null}

      {toasts.length > 0 ? (
        <div className="tr-toast-stack" aria-live="polite" aria-atomic="true">
          {toasts.map((t) => (
            <div key={t.id} className={`tr-toast is-${t.tone}`} role="status">
              {t.tone === 'error' ? <IconAlert size={16} /> : <IconCheck size={16} />}
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default App;
