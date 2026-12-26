import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  BusinessGoal,
  EventPriority,
  ExperimentProposal,
  ExperimentStatus,
  FunnelStage,
  ProjectRecord,
  TrackingEventParameter,
  TrackingEventProposal,
  TrackingEventStatus,
} from '../types/growth';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const PROJECTS_COLLECTION = 'projects';
const EVENTS_COLLECTION = 'trackingEvents';
const EXPERIMENTS_COLLECTION = 'experiments';
const AUDIT_SNAPSHOTS_COLLECTION = 'auditSnapshots';
const SHARED_REPORTS_COLLECTION = 'sharedReports';
const PUBLIC_REPORTS_COLLECTION = 'publicReports';

const SHARE_SLUG_REGEX = /^[a-zA-Z0-9]{20,40}$/;
const FIRESTORE_URL_REGEX = /^https?:\/\/[^ \t\r\n/?#@\\]+([/?#].*)?$/;

const VALID_GOALS = new Set<BusinessGoal>([
  'leads',
  'checkout',
  'saas_trial',
  'demo_booking',
  'engagement',
]);

const VALID_STAGES = new Set<FunnelStage>([
  'awareness',
  'consideration',
  'conversion',
  'friction',
]);

const VALID_PRIORITIES = new Set<EventPriority>(['alta', 'media', 'baixa']);
const VALID_EVENT_STATUS = new Set<TrackingEventStatus>(['proposed', 'approved', 'implemented']);
const VALID_EXP_STATUS = new Set<ExperimentStatus>([
  'backlog',
  'ready',
  'running',
  'won',
  'inconclusive',
  'archived',
]);

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('É necessário entrar com sua conta Google para salvar alterações.');
  }
  return uid;
}

function clampString(value: string | undefined, max: number, fallback = ''): string {
  const trimmed = (value ?? '').trim();
  if (trimmed.length === 0) {
    return fallback.trim().slice(0, max);
  }
  return trimmed.slice(0, max);
}

function clampNumber(value: number | undefined, min: number, max: number, fallback = 0): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeGa4PropertyId(value: string | undefined): string {
  return (value ?? '').replace(/[^0-9]/g, '').slice(0, 40);
}

function normalizeUrl(url: string): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) {
    return 'https://exemplo.com.br';
  }

  if (/[\s\\\u0000-\u001f\u007f]/.test(trimmed)) {
    return 'https://exemplo.com.br';
  }

  let candidate = trimmed;
  if (/^https?:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^https?:\/\//i, (scheme) => scheme.toLowerCase());
  } else if (!candidate.includes('://')) {
    candidate = `https://${candidate}`;
  } else {
    return 'https://exemplo.com.br';
  }

  if (!FIRESTORE_URL_REGEX.test(candidate)) {
    return 'https://exemplo.com.br';
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return 'https://exemplo.com.br';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'https://exemplo.com.br';
  }
  if (parsed.username || parsed.password || !parsed.hostname) {
    return 'https://exemplo.com.br';
  }

  const normalized = parsed.toString();
  if (
    normalized.length < 8 ||
    normalized.length > 2048 ||
    /[\s\\\u0000-\u001f\u007f]/.test(normalized) ||
    !FIRESTORE_URL_REGEX.test(normalized)
  ) {
    return 'https://exemplo.com.br';
  }
  return normalized;
}

export function sanitizeEventName(raw: string): string {
  const normalized = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+/, '')
    .replace(/_+/g, '_')
    .replace(/_+$/, '')
    .slice(0, 40);

  if (!/^[a-z]/.test(normalized)) {
    const prefixed = `ev_${normalized}`.replace(/_+$/, '').slice(0, 40);
    return /^[a-z][a-z0-9_]{1,39}$/.test(prefixed) ? prefixed : 'custom_event';
  }
  if (normalized.length < 2) {
    return `${normalized}_event`;
  }
  return normalized;
}

function serializeTimestamp(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return ((value as { toDate: () => Date }).toDate()).toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }
  return undefined;
}

function parseParametersJson(raw: unknown): TrackingEventParameter[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item) => {
        const rawType = String(item.type ?? 'string');
        const type: TrackingEventParameter['type'] =
          rawType === 'number' || rawType === 'boolean' ? rawType : 'string';
        return {
          name: String(item.name ?? 'param').slice(0, 40),
          type,
          example: String(item.example ?? '').slice(0, 120),
          description: String(item.description ?? '').slice(0, 200),
        };
      });
  } catch {
    return [];
  }
}

export interface WorkspaceCallbacks {
  onProjects: (projects: ProjectRecord[]) => void;
  onEvents: (events: TrackingEventProposal[]) => void;
  onExperiments: (experiments: ExperimentProposal[]) => void;
  onError?: (err: unknown) => void;
}

/**
 * Conecta listeners em tempo real exclusivamente filtrados por ownerId == uid.
 * Deve ser chamado apenas dentro de onAuthStateChanged quando user != null.
 */
export function subscribeUserWorkspace(uid: string, callbacks: WorkspaceCallbacks): Unsubscribe {
  const projectsQuery = query(
    collection(db, PROJECTS_COLLECTION),
    where('ownerId', '==', uid)
  );
  const eventsQuery = query(
    collection(db, EVENTS_COLLECTION),
    where('ownerId', '==', uid)
  );
  const experimentsQuery = query(
    collection(db, EXPERIMENTS_COLLECTION),
    where('ownerId', '==', uid)
  );

  const unsubProjects = onSnapshot(
    projectsQuery,
    (snapshot) => {
      const items: ProjectRecord[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const goal = VALID_GOALS.has(d.goal as BusinessGoal) ? (d.goal as BusinessGoal) : 'leads';
        return {
          id: snap.id,
          ownerId: String(d.ownerId ?? uid),
          isDemo: false,
          name: String(d.name ?? 'Projeto sem nome'),
          url: String(d.url ?? 'https://exemplo.com.br'),
          goal,
          industry: String(d.industry ?? 'Geral'),
          ga4PropertyId: d.ga4PropertyId ? String(d.ga4PropertyId) : undefined,
          monthlyVisitors: Number(d.monthlyVisitors ?? 0),
          baselineConversionRate: Number(d.baselineConversionRate ?? 0),
          avgOrderValue: Number(d.avgOrderValue ?? 0),
          auditScore: Number(d.auditScore ?? 0),
          auditSummary: String(d.auditSummary ?? ''),
          createdAt: serializeTimestamp(d.createdAt),
          updatedAt: serializeTimestamp(d.updatedAt),
        };
      });
      items.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
      callbacks.onProjects(items);
    },
    (err) => {
      callbacks.onError?.(err);
      handleFirestoreError(err, OperationType.LIST, PROJECTS_COLLECTION);
    }
  );

  const unsubEvents = onSnapshot(
    eventsQuery,
    (snapshot) => {
      const items: TrackingEventProposal[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const funnelStage = VALID_STAGES.has(d.funnelStage as FunnelStage)
          ? (d.funnelStage as FunnelStage)
          : 'consideration';
        const priority = VALID_PRIORITIES.has(d.priority as EventPriority)
          ? (d.priority as EventPriority)
          : 'media';
        const status = VALID_EVENT_STATUS.has(d.status as TrackingEventStatus)
          ? (d.status as TrackingEventStatus)
          : 'approved';
        const parametersJson = typeof d.parametersJson === 'string' ? d.parametersJson : '[]';
        return {
          id: snap.id,
          ownerId: String(d.ownerId ?? uid),
          projectId: String(d.projectId ?? ''),
          eventName: String(d.eventName ?? 'custom_event'),
          funnelStage,
          priority,
          trigger: String(d.trigger ?? ''),
          rationale: String(d.rationale ?? ''),
          parametersJson,
          parameters: parseParametersJson(parametersJson),
          status,
          persisted: true,
          createdAt: serializeTimestamp(d.createdAt),
          updatedAt: serializeTimestamp(d.updatedAt),
        };
      });
      callbacks.onEvents(items);
    },
    (err) => {
      callbacks.onError?.(err);
      handleFirestoreError(err, OperationType.LIST, EVENTS_COLLECTION);
    }
  );

  const unsubExperiments = onSnapshot(
    experimentsQuery,
    (snapshot) => {
      const items: ExperimentProposal[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const status = VALID_EXP_STATUS.has(d.status as ExperimentStatus)
          ? (d.status as ExperimentStatus)
          : 'backlog';
        const impact = Math.round(clampNumber(Number(d.impact ?? 5), 1, 10, 5));
        const confidence = Math.round(clampNumber(Number(d.confidence ?? 5), 1, 10, 5));
        const ease = Math.round(clampNumber(Number(d.ease ?? 5), 1, 10, 5));
        const controlVisitors = Math.round(clampNumber(Number(d.controlVisitors ?? 0), 0, 1_000_000_000, 0));
        const controlConversions = Math.min(
          controlVisitors,
          Math.max(0, Math.round(clampNumber(Number(d.controlConversions ?? 0), 0, 1_000_000_000, 0)))
        );
        const variantVisitors = Math.round(clampNumber(Number(d.variantVisitors ?? 0), 0, 1_000_000_000, 0));
        const variantConversions = Math.min(
          variantVisitors,
          Math.max(0, Math.round(clampNumber(Number(d.variantConversions ?? 0), 0, 1_000_000_000, 0)))
        );
        return {
          id: snap.id,
          ownerId: String(d.ownerId ?? uid),
          projectId: String(d.projectId ?? ''),
          title: String(d.title ?? 'Experimento sem título'),
          hypothesis: String(d.hypothesis ?? ''),
          elementTarget: String(d.elementTarget ?? ''),
          controlCopy: String(d.controlCopy ?? ''),
          variantCopy: String(d.variantCopy ?? ''),
          primaryMetric: String(d.primaryMetric ?? ''),
          guardrailMetric: String(d.guardrailMetric ?? ''),
          impact,
          confidence,
          ease,
          iceScore: Math.max(1, Math.min(1000, impact * confidence * ease)),
          expectedLiftPct: Number(d.expectedLiftPct ?? 10),
          status,
          controlVisitors,
          controlConversions,
          variantVisitors,
          variantConversions,
          learningNote: String(d.learningNote ?? ''),
          persisted: true,
          createdAt: serializeTimestamp(d.createdAt),
          updatedAt: serializeTimestamp(d.updatedAt),
        };
      });
      items.sort((a, b) => b.iceScore - a.iceScore);
      callbacks.onExperiments(items);
    },
    (err) => {
      callbacks.onError?.(err);
      handleFirestoreError(err, OperationType.LIST, EXPERIMENTS_COLLECTION);
    }
  );

  return () => {
    unsubProjects();
    unsubEvents();
    unsubExperiments();
  };
}

function buildProjectPayload(ownerId: string, project: Omit<ProjectRecord, 'id' | 'ownerId' | 'isDemo' | 'createdAt' | 'updatedAt'>) {
  const payload: Record<string, unknown> = {
    ownerId,
    name: clampString(project.name, 120, 'Novo Projeto'),
    url: normalizeUrl(project.url),
    goal: VALID_GOALS.has(project.goal) ? project.goal : 'leads',
    industry: clampString(project.industry, 80, 'Digital'),
    monthlyVisitors: Math.round(clampNumber(project.monthlyVisitors, 0, 100_000_000, 10000)),
    baselineConversionRate: Number(clampNumber(project.baselineConversionRate, 0, 100, 2).toFixed(2)),
    avgOrderValue: Number(clampNumber(project.avgOrderValue, 0, 10_000_000, 250).toFixed(2)),
    auditScore: Math.round(clampNumber(project.auditScore, 0, 100, 60)),
    auditSummary: clampString(project.auditSummary, 2000, 'Auditoria inicial criada.'),
  };
  const ga4PropertyId = sanitizeGa4PropertyId(project.ga4PropertyId);
  if (ga4PropertyId.length > 0) {
    payload.ga4PropertyId = ga4PropertyId;
  }
  return payload;
}

export async function saveProject(
  project: Omit<ProjectRecord, 'id' | 'ownerId' | 'isDemo' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const uid = requireUid();
  const payload = {
    ...buildProjectPayload(uid, project),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = await addDoc(collection(db, PROJECTS_COLLECTION), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, PROJECTS_COLLECTION);
  }
}

export async function updateProject(
  projectId: string,
  patch: Partial<Omit<ProjectRecord, 'id' | 'ownerId' | 'isDemo' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const uid = requireUid();
  const path = `${PROJECTS_COLLECTION}/${projectId}`;
  const clean: Record<string, unknown> = {
    ownerId: uid,
    updatedAt: serverTimestamp(),
  };

  if (patch.name !== undefined) clean.name = clampString(patch.name, 120, 'Projeto');
  if (patch.url !== undefined) clean.url = normalizeUrl(patch.url);
  if (patch.goal !== undefined && VALID_GOALS.has(patch.goal)) clean.goal = patch.goal;
  if (patch.industry !== undefined) clean.industry = clampString(patch.industry, 80, 'Digital');
  if (patch.ga4PropertyId !== undefined) clean.ga4PropertyId = sanitizeGa4PropertyId(patch.ga4PropertyId);
  if (patch.monthlyVisitors !== undefined) {
    clean.monthlyVisitors = Math.round(clampNumber(patch.monthlyVisitors, 0, 100_000_000, 0));
  }
  if (patch.baselineConversionRate !== undefined) {
    clean.baselineConversionRate = Number(clampNumber(patch.baselineConversionRate, 0, 100, 0).toFixed(2));
  }
  if (patch.avgOrderValue !== undefined) {
    clean.avgOrderValue = Number(clampNumber(patch.avgOrderValue, 0, 10_000_000, 0).toFixed(2));
  }
  if (patch.auditScore !== undefined) {
    clean.auditScore = Math.round(clampNumber(patch.auditScore, 0, 100, 0));
  }
  if (patch.auditSummary !== undefined) {
    clean.auditSummary = clampString(patch.auditSummary, 2000);
  }

  try {
    await updateDoc(doc(db, PROJECTS_COLLECTION, projectId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProject(projectId: string): Promise<void> {
  const uid = requireUid();
  const path = `${PROJECTS_COLLECTION}/${projectId}`;
  try {
    const eventsQuery = query(
      collection(db, EVENTS_COLLECTION),
      where('ownerId', '==', uid),
      where('projectId', '==', projectId)
    );
    const experimentsQuery = query(
      collection(db, EXPERIMENTS_COLLECTION),
      where('ownerId', '==', uid),
      where('projectId', '==', projectId)
    );
    const snapshotsQuery = query(
      collection(db, AUDIT_SNAPSHOTS_COLLECTION),
      where('ownerId', '==', uid),
      where('projectId', '==', projectId)
    );
    const sharedReportsQuery = query(
      collection(db, SHARED_REPORTS_COLLECTION),
      where('ownerId', '==', uid),
      where('projectId', '==', projectId)
    );

    const [eventsSnap, experimentsSnap, snapshotsSnap, sharedReportsSnap] = await Promise.all([
      getDocs(eventsQuery),
      getDocs(experimentsQuery),
      getDocs(snapshotsQuery),
      getDocs(sharedReportsQuery),
    ]);

    // publicReports deve vir antes (ou no mesmo lote) de sharedReports para que
    // exists(/sharedReports/{slug}) pré-batch nas Rules autorize a deleção pública.
    const publicReportRefs = sharedReportsSnap.docs
      .filter((d) => SHARE_SLUG_REGEX.test(d.id))
      .map((d) => doc(db, PUBLIC_REPORTS_COLLECTION, d.id));
    const sharedReportRefs = sharedReportsSnap.docs.map((d) => d.ref);

    const childRefs = [
      ...publicReportRefs,
      ...sharedReportRefs,
      ...eventsSnap.docs.map((d) => d.ref),
      ...experimentsSnap.docs.map((d) => d.ref),
      ...snapshotsSnap.docs.map((d) => d.ref),
    ];
    const projectRef = doc(db, PROJECTS_COLLECTION, projectId);

    if (childRefs.length + 1 <= 500) {
      const batch = writeBatch(db);
      childRefs.forEach((ref) => batch.delete(ref));
      batch.delete(projectRef);
      await batch.commit();
    } else {
      for (let i = 0; i < childRefs.length; i += 450) {
        const chunkBatch = writeBatch(db);
        childRefs.slice(i, i + 450).forEach((ref) => chunkBatch.delete(ref));
        await chunkBatch.commit();
      }
      const projectBatch = writeBatch(db);
      projectBatch.delete(projectRef);
      await projectBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveTrackingEvent(
  event: Omit<TrackingEventProposal, 'id' | 'ownerId' | 'persisted' | 'createdAt' | 'updatedAt'> & {
    projectId: string;
  }
): Promise<string> {
  const uid = requireUid();
  const serializedParams =
    event.parametersJson && event.parametersJson.trim()
      ? event.parametersJson.slice(0, 2000)
      : JSON.stringify(event.parameters ?? []).slice(0, 2000);

  const payload = {
    ownerId: uid,
    projectId: clampString(event.projectId, 120),
    eventName: sanitizeEventName(event.eventName),
    funnelStage: VALID_STAGES.has(event.funnelStage) ? event.funnelStage : 'consideration',
    priority: VALID_PRIORITIES.has(event.priority) ? event.priority : 'media',
    trigger: clampString(event.trigger, 240, 'Interação principal do usuário'),
    rationale: clampString(event.rationale, 600, 'Mensuração necessária para acompanhar o funil.'),
    parametersJson: serializedParams,
    status: VALID_EVENT_STATUS.has(event.status) ? event.status : 'approved',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = await addDoc(collection(db, EVENTS_COLLECTION), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, EVENTS_COLLECTION);
  }
}

export async function updateTrackingEventStatus(
  eventId: string,
  status: TrackingEventStatus
): Promise<void> {
  requireUid();
  const path = `${EVENTS_COLLECTION}/${eventId}`;
  try {
    await updateDoc(doc(db, EVENTS_COLLECTION, eventId), {
      status: VALID_EVENT_STATUS.has(status) ? status : 'approved',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTrackingEvent(eventId: string): Promise<void> {
  requireUid();
  const path = `${EVENTS_COLLECTION}/${eventId}`;
  try {
    await deleteDoc(doc(db, EVENTS_COLLECTION, eventId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveExperiment(
  experiment: Omit<ExperimentProposal, 'id' | 'ownerId' | 'persisted' | 'createdAt' | 'updatedAt'> & {
    projectId: string;
  }
): Promise<string> {
  const uid = requireUid();
  const impact = Math.round(clampNumber(experiment.impact, 1, 10, 5));
  const confidence = Math.round(clampNumber(experiment.confidence, 1, 10, 5));
  const ease = Math.round(clampNumber(experiment.ease, 1, 10, 5));
  const iceScore = Math.max(1, Math.min(1000, impact * confidence * ease));

  const controlVisitors = Math.round(clampNumber(experiment.controlVisitors, 0, 1_000_000_000, 0));
  const controlConversions = Math.min(
    controlVisitors,
    Math.max(0, Math.round(clampNumber(experiment.controlConversions, 0, 1_000_000_000, 0)))
  );
  const variantVisitors = Math.round(clampNumber(experiment.variantVisitors, 0, 1_000_000_000, 0));
  const variantConversions = Math.min(
    variantVisitors,
    Math.max(0, Math.round(clampNumber(experiment.variantConversions, 0, 1_000_000_000, 0)))
  );

  const payload = {
    ownerId: uid,
    projectId: clampString(experiment.projectId, 120),
    title: clampString(experiment.title, 160, 'Novo experimento A/B'),
    hypothesis: clampString(experiment.hypothesis, 800, 'Se ajustarmos o elemento alvo, a conversão aumentará.'),
    elementTarget: clampString(experiment.elementTarget, 120, 'Seção principal'),
    controlCopy: clampString(experiment.controlCopy, 400, 'Versão atual (A)'),
    variantCopy: clampString(experiment.variantCopy, 400, 'Versão proposta (B)'),
    primaryMetric: clampString(experiment.primaryMetric, 100, 'Taxa de conversão'),
    guardrailMetric: clampString(experiment.guardrailMetric, 100, 'Taxa de rejeição'),
    impact,
    confidence,
    ease,
    iceScore,
    expectedLiftPct: Number(clampNumber(experiment.expectedLiftPct, 0, 200, 10).toFixed(1)),
    status: VALID_EXP_STATUS.has(experiment.status) ? experiment.status : 'backlog',
    controlVisitors,
    controlConversions,
    variantVisitors,
    variantConversions,
    learningNote: clampString(experiment.learningNote, 1000, ''),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = await addDoc(collection(db, EXPERIMENTS_COLLECTION), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, EXPERIMENTS_COLLECTION);
  }
}

export async function updateExperiment(
  experimentId: string,
  patch: Partial<Omit<ExperimentProposal, 'id' | 'ownerId' | 'persisted' | 'createdAt' | 'updatedAt'>>,
  currentExperiment?: Partial<
    Pick<
      ExperimentProposal,
      | 'impact'
      | 'confidence'
      | 'ease'
      | 'controlVisitors'
      | 'controlConversions'
      | 'variantVisitors'
      | 'variantConversions'
    >
  >
): Promise<void> {
  requireUid();
  const path = `${EXPERIMENTS_COLLECTION}/${experimentId}`;
  const clean: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.title !== undefined) clean.title = clampString(patch.title, 160, 'Experimento A/B');
  if (patch.hypothesis !== undefined) clean.hypothesis = clampString(patch.hypothesis, 800);
  if (patch.elementTarget !== undefined) clean.elementTarget = clampString(patch.elementTarget, 120);
  if (patch.controlCopy !== undefined) clean.controlCopy = clampString(patch.controlCopy, 400);
  if (patch.variantCopy !== undefined) clean.variantCopy = clampString(patch.variantCopy, 400);
  if (patch.primaryMetric !== undefined) clean.primaryMetric = clampString(patch.primaryMetric, 100);
  if (patch.guardrailMetric !== undefined) clean.guardrailMetric = clampString(patch.guardrailMetric, 100);

  const hasIceChange =
    patch.impact !== undefined ||
    patch.confidence !== undefined ||
    patch.ease !== undefined ||
    patch.iceScore !== undefined;
  const hasControlChange =
    patch.controlVisitors !== undefined || patch.controlConversions !== undefined;
  const hasVariantChange =
    patch.variantVisitors !== undefined || patch.variantConversions !== undefined;

  let base: Partial<ExperimentProposal> = currentExperiment ?? {};
  const needsDocRead =
    (hasIceChange &&
      (base.impact === undefined || base.confidence === undefined || base.ease === undefined)) ||
    (hasControlChange &&
      (base.controlVisitors === undefined || base.controlConversions === undefined)) ||
    (hasVariantChange &&
      (base.variantVisitors === undefined || base.variantConversions === undefined));

  if (needsDocRead) {
    try {
      const snap = await getDoc(doc(db, EXPERIMENTS_COLLECTION, experimentId));
      if (snap.exists()) {
        const d = snap.data();
        base = {
          impact: base.impact ?? (typeof d.impact === 'number' ? d.impact : undefined),
          confidence: base.confidence ?? (typeof d.confidence === 'number' ? d.confidence : undefined),
          ease: base.ease ?? (typeof d.ease === 'number' ? d.ease : undefined),
          controlVisitors:
            base.controlVisitors ?? (typeof d.controlVisitors === 'number' ? d.controlVisitors : undefined),
          controlConversions:
            base.controlConversions ??
            (typeof d.controlConversions === 'number' ? d.controlConversions : undefined),
          variantVisitors:
            base.variantVisitors ?? (typeof d.variantVisitors === 'number' ? d.variantVisitors : undefined),
          variantConversions:
            base.variantConversions ??
            (typeof d.variantConversions === 'number' ? d.variantConversions : undefined),
        };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }

  if (hasIceChange) {
    const impact = Math.round(clampNumber(patch.impact ?? base.impact, 1, 10, 5));
    const confidence = Math.round(clampNumber(patch.confidence ?? base.confidence, 1, 10, 5));
    const ease = Math.round(clampNumber(patch.ease ?? base.ease, 1, 10, 5));
    clean.impact = impact;
    clean.confidence = confidence;
    clean.ease = ease;
    clean.iceScore = Math.max(1, Math.min(1000, impact * confidence * ease));
  }

  if (patch.expectedLiftPct !== undefined) {
    clean.expectedLiftPct = Number(clampNumber(patch.expectedLiftPct, 0, 200, 0).toFixed(1));
  }
  if (patch.status !== undefined && VALID_EXP_STATUS.has(patch.status)) {
    clean.status = patch.status;
  }

  if (hasControlChange) {
    const controlVisitors = Math.round(
      clampNumber(patch.controlVisitors ?? base.controlVisitors, 0, 1_000_000_000, 0)
    );
    const controlConversions = Math.min(
      controlVisitors,
      Math.max(
        0,
        Math.round(
          clampNumber(patch.controlConversions ?? base.controlConversions, 0, 1_000_000_000, 0)
        )
      )
    );
    clean.controlVisitors = controlVisitors;
    clean.controlConversions = controlConversions;
  }

  if (hasVariantChange) {
    const variantVisitors = Math.round(
      clampNumber(patch.variantVisitors ?? base.variantVisitors, 0, 1_000_000_000, 0)
    );
    const variantConversions = Math.min(
      variantVisitors,
      Math.max(
        0,
        Math.round(
          clampNumber(patch.variantConversions ?? base.variantConversions, 0, 1_000_000_000, 0)
        )
      )
    );
    clean.variantVisitors = variantVisitors;
    clean.variantConversions = variantConversions;
  }

  if (patch.learningNote !== undefined) {
    clean.learningNote = clampString(patch.learningNote, 1000, '');
  }

  try {
    await updateDoc(doc(db, EXPERIMENTS_COLLECTION, experimentId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteExperiment(experimentId: string): Promise<void> {
  requireUid();
  const path = `${EXPERIMENTS_COLLECTION}/${experimentId}`;
  try {
    await deleteDoc(doc(db, EXPERIMENTS_COLLECTION, experimentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
