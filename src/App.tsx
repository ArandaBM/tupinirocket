import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { DEMO_SCENARIOS, getDemoScenarioById } from './data/demoScenarios';
import {
  requestAiRecommendations,
  requestGa4Report,
  requestPageAudit,
  testGa4Connection,
} from './lib/api';
import {
  auth,
  getStandaloneUrl,
  isEmbeddedContext,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import {
  deleteExperiment,
  deleteProject,
  deleteTrackingEvent,
  saveExperiment,
  saveProject,
  saveTrackingEvent,
  subscribeUserWorkspace,
  updateExperiment,
  updateProject,
  updateTrackingEventStatus,
} from './lib/firestore';
import type {
  AiConfigSession,
  AiRecommendationResponse,
  ExperimentProposal,
  Ga4ConfigSession,
  Ga4ReportResult,
  PageAuditResult,
  PillarId,
  ProjectRecord,
  TrackingEventProposal,
  TrackingEventStatus,
} from './types/growth';
import { AnalisarView, type AuditFormValues } from './components/AnalisarView';
import { Header } from './components/Header';
import { IconAlert, IconCheck, IconExternalLink } from './components/BrandIcons';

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
  const baseSessions = Math.max(120, Math.round(project.monthlyVisitors / 2));
  const convRate = project.baselineConversionRate || 2.5;
  const conversions = Math.max(1, Math.round((baseSessions * convRate) / 100));
  const dailySeries = Array.from({ length: 14 }, (_, idx) => {
    const wave = 0.88 + Math.sin(idx * 0.9) * 0.14;
    const daySessions = Math.max(5, Math.round((baseSessions / 14) * wave));
    const dayConv = Math.max(0, Math.round((daySessions * convRate) / 100));
    return {
      date: `${String(idx + 7).padStart(2, '0')}/12`,
      sessions: daySessions,
      conversions: dayConv,
      engagementRate: Number((62 + Math.cos(idx * 0.7) * 4).toFixed(1)),
    };
  });

  return {
    source: 'sandbox_demo',
    propertyId: project.ga4PropertyId || 'demo',
    pagePath: '/',
    dateRangeLabel: 'Últimos 14 dias (Estimativa inicial)',
    sessions: baseSessions,
    users: Math.round(baseSessions * 0.84),
    conversions,
    conversionRate: convRate,
    engagementRate: 62.5,
    avgEngagementSeconds: 118,
    bounceRate: 37.5,
    dailySeries,
    funnel: [
      { step: 'Visita na página', eventName: 'page_view', users: Math.round(baseSessions * 0.84), rateFromStart: 100, dropOffPct: 0 },
      { step: 'Engajamento ativo', eventName: 'scroll', users: Math.round(baseSessions * 0.49), rateFromStart: 58.3, dropOffPct: 41.7 },
      { step: 'Conversão principal', eventName: 'conversion', users: conversions, rateFromStart: convRate, dropOffPct: Math.max(0, 100 - (conversions / Math.max(1, Math.round(baseSessions * 0.49))) * 100) },
    ],
    existingEvents: [
      { eventName: 'page_view', count: Math.round(baseSessions * 1.15), users: Math.round(baseSessions * 0.84), isKeyEvent: false },
    ],
    missingKeyGaps: ['hero_cta_click', 'form_start', 'conversion_completed'],
    note: 'Conecte sua propriedade GA4 em Integrações para substituir estimativas por tráfego real.',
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

export function App() {
  const initialMaps = useMemo(() => buildDemoMaps(), []);

  // Navegação e modais
  const [activePillar, setActivePillar] = useState<PillarId>('analisar');
  const [snippetEvent, setSnippetEvent] = useState<TrackingEventProposal | null>(null);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);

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
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [busyExperimentId, setBusyExperimentId] = useState<string | null>(null);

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

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubWorkspace?.();
      unsubWorkspace = null;
      setUser(currentUser);

      if (!currentUser) {
        setSavedProjects([]);
        setSavedEvents([]);
        setSavedExperiments([]);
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
    });

    return () => {
      unsubWorkspace?.();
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

        const newLocalId = `local-${Date.now()}`;
        const newProj: ProjectRecord = {
          id: newLocalId,
          isDemo: true,
          name: values.name,
          url: auditResult.url || values.url,
          goal: values.goal,
          industry: values.industry,
          ga4PropertyId: ga4Config.propertyId.trim() || undefined,
          monthlyVisitors: values.monthlyVisitors,
          baselineConversionRate: values.baselineConversionRate,
          avgOrderValue: values.avgOrderValue,
          auditScore: auditResult.auditScore,
          auditSummary: auditResult.auditSummary,
        };

        let report: Ga4ReportResult = makeFallbackGa4(newProj);
        if (hasLiveGa4) {
          try {
            report = await requestGa4Report({
              propertyId: ga4Config.propertyId.trim(),
              accessToken: ga4Config.accessToken.trim(),
              pagePath: ga4Config.pagePath.trim() || '/',
              goal: values.goal,
              monthlyVisitors: values.monthlyVisitors,
              baselineConversionRate: values.baselineConversionRate,
              useSandbox: false,
            });
          } catch {
            notify('Auditoria concluída. Não foi possível ler o GA4 ao vivo agora.', 'info');
          }
        }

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
        monthlyVisitors: activeProject.monthlyVisitors,
        baselineConversionRate: activeProject.baselineConversionRate,
        useSandbox: false,
      });
      setGa4ByProject((prev) => ({ ...prev, [activeProject.id]: report }));
      notify(
        report.source === 'ga4_live'
          ? 'Dados do Google Analytics 4 atualizados!'
          : report.note || 'Exibindo dados demonstrativos.',
        report.source === 'ga4_live' ? 'success' : 'info'
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Falha ao consultar o Google Analytics 4.',
        'error'
      );
    } finally {
      setIsRefreshingGa4(false);
    }
  }, [activeProject.goal, activeProject.id, ga4Config, hasLiveGa4, notify]);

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
            onSelectProject={handleSelectProject}
            onRunAudit={handleRunAudit}
            onSaveProject={handleSaveProject}
            onDeleteProject={handleDeleteProject}
            onRefreshGa4={handleRefreshGa4}
            onGoToHipotetizar={() => setActivePillar('hipotetizar')}
            onOpenIntegrations={() => setIntegrationsOpen(true)}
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
              onSelectExperiment={setActiveExperimentId}
              onUpdateExperimentLocal={handleUpdateExperimentLocal}
              onSaveExperiment={handleSaveExperiment}
              onDeleteExperiment={handleDeleteExperiment}
              onCreateBlankExperiment={handleCreateBlankExperiment}
              onNotify={notify}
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
              onOpenExperiment={(expId) => {
                setActiveExperimentId(expId);
                setActivePillar('experimentar');
              }}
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
            <p className="tr-muted-xs">TupiniRocket · Análise, mensuração e experimentação.</p>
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
