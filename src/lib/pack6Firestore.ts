import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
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
  PageAuditResult,
  ProjectRecord,
  TaxonomyAuditResult,
  TrackingEventProposal,
  TrackingEventStatus,
} from '../types/growth';
import type {
  AuditSnapshotRecord,
  SharedReportPayload,
  SharedReportRecord,
} from '../types/pack6';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export const AUDIT_SNAPSHOTS_COLLECTION = 'auditSnapshots';
export const SHARED_REPORTS_COLLECTION = 'sharedReports';
export const PUBLIC_REPORTS_COLLECTION = 'publicReports';

const SHARE_SLUG_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SHARE_SLUG_LENGTH = 24;
const SHARE_SLUG_REGEX = /^[a-zA-Z0-9]{20,40}$/;
const PROJECT_ID_REGEX = /^[a-zA-Z0-9_-]{1,120}$/;
const SNAPSHOT_ID_REGEX = /^[a-zA-Z0-9_-]{1,120}$/;
const MAX_SHARED_PAYLOAD_BYTES = 45000;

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

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const CPF_PATTERN = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const GOOGLE_KEY_PATTERN = /\bAIza[0-9A-Za-z_-]{20,}\b/g;
const OPENAI_KEY_PATTERN = /\bsk-[A-Za-z0-9_-]{16,}\b/g;
const AWS_KEY_PATTERN = /\bAKIA[0-9A-Z]{16}\b/g;
const GITHUB_TOKEN_PATTERN = /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g;
const SLACK_TOKEN_PATTERN = /\bxox[baprs]-[A-Za-z0-9-]+\b/g;
const GOOGLE_OAUTH_PATTERN = /\bya29\.[0-9A-Za-z_-]{12,}\b/g;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

const utf8Encoder = new TextEncoder();

export type NewAuditSnapshotInput = Omit<
  AuditSnapshotRecord,
  'id' | 'ownerId' | 'isDemo' | 'createdAt'
>;

export interface CreateSharedReportInput {
  projectId: string;
  title: string;
  payload: SharedReportPayload;
}

export interface CreateSharedReportResult {
  shareSlug: string;
  url: string;
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('É necessário entrar com sua conta Google para salvar ou gerenciar este recurso.');
  }
  return uid;
}

function clampNumber(value: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampInt(value: unknown, min: number, max: number, fallback = 0): number {
  return Math.round(clampNumber(value, min, max, fallback));
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function redactPiiAndSecrets(value: string): string {
  return value
    .replace(BEARER_PATTERN, 'Bearer [redigido]')
    .replace(GOOGLE_KEY_PATTERN, '[chave-redigida]')
    .replace(OPENAI_KEY_PATTERN, '[chave-redigida]')
    .replace(AWS_KEY_PATTERN, '[chave-redigida]')
    .replace(GITHUB_TOKEN_PATTERN, '[token-redigido]')
    .replace(SLACK_TOKEN_PATTERN, '[token-redigido]')
    .replace(GOOGLE_OAUTH_PATTERN, '[token-redigido]')
    .replace(JWT_PATTERN, '[token-redigido]')
    .replace(CPF_PATTERN, '[cpf-redigido]')
    .replace(EMAIL_PATTERN, '[email-redigido]');
}

function cleanText(value: unknown, maxLen: number, fallback = ''): string {
  const raw = typeof value === 'string' ? value : fallback;
  const trimmed = redactPiiAndSecrets(raw).replace(/\s+/g, ' ').trim();
  if (!trimmed) return fallback.slice(0, maxLen);
  return trimmed.slice(0, maxLen);
}

function cleanPublicUrl(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return 'https://exemplo.com.br';
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'https://exemplo.com.br';
    }
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString().slice(0, 300);
  } catch {
    return 'https://exemplo.com.br';
  }
}

function cleanIsoDate(value: unknown): string {
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

function cleanEventName(value: unknown): string {
  const normalized = String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+/, '')
    .replace(/_+/g, '_')
    .replace(/_+$/, '')
    .slice(0, 40);
  return normalized || 'custom_event';
}

function serializeTimestamp(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
  }
  return undefined;
}

function measureJsonBytes(value: unknown): { json: string; bytes: number } {
  const json = JSON.stringify(value);
  return {
    json,
    bytes: utf8Encoder.encode(json).length,
  };
}

function isValidProjectId(projectId: string): boolean {
  return PROJECT_ID_REGEX.test(projectId);
}

function assertValidSnapshotInput(input: NewAuditSnapshotInput): {
  projectId: string;
  label: string;
  auditScore: number;
  maturityScore: number;
  conversionRate: number;
  implementedEventsCount: number;
  totalEventsCount: number;
} {
  const projectId = typeof input.projectId === 'string' ? input.projectId.trim() : '';
  if (!isValidProjectId(projectId)) {
    throw new Error('Identificador de projeto inválido para salvar o snapshot.');
  }

  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (label.length < 1 || label.length > 100) {
    throw new Error('O rótulo do snapshot deve ter entre 1 e 100 caracteres.');
  }

  if (
    typeof input.auditScore !== 'number' ||
    !Number.isInteger(input.auditScore) ||
    input.auditScore < 0 ||
    input.auditScore > 100
  ) {
    throw new Error('O score de auditoria deve ser um número inteiro entre 0 e 100.');
  }

  if (
    typeof input.maturityScore !== 'number' ||
    !Number.isInteger(input.maturityScore) ||
    input.maturityScore < 0 ||
    input.maturityScore > 100
  ) {
    throw new Error('O score de maturidade deve ser um número inteiro entre 0 e 100.');
  }

  if (
    typeof input.conversionRate !== 'number' ||
    !Number.isFinite(input.conversionRate) ||
    input.conversionRate < 0 ||
    input.conversionRate > 100
  ) {
    throw new Error('A taxa de conversão deve ser um número entre 0 e 100.');
  }

  if (
    typeof input.implementedEventsCount !== 'number' ||
    !Number.isInteger(input.implementedEventsCount) ||
    input.implementedEventsCount < 0 ||
    input.implementedEventsCount > 500
  ) {
    throw new Error('A contagem de eventos implementados deve ser um número inteiro entre 0 e 500.');
  }

  if (
    typeof input.totalEventsCount !== 'number' ||
    !Number.isInteger(input.totalEventsCount) ||
    input.totalEventsCount < 0 ||
    input.totalEventsCount > 500
  ) {
    throw new Error('O total de eventos deve ser um número inteiro entre 0 e 500.');
  }

  if (input.implementedEventsCount > input.totalEventsCount) {
    throw new Error('Eventos implementados não pode ser maior que o total de eventos planejados.');
  }

  return {
    projectId,
    label,
    auditScore: input.auditScore,
    maturityScore: input.maturityScore,
    conversionRate: round(input.conversionRate, 2),
    implementedEventsCount: input.implementedEventsCount,
    totalEventsCount: input.totalEventsCount,
  };
}

/**
 * Gera um identificador público de 24 caracteres em [a-zA-Z0-9] via CSPRNG sem viés de módulo.
 */
export function generateShareSlug(): string {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Gerador criptográfico indisponível neste ambiente para criar o link compartilhado.');
  }

  const maxUnbiased = Math.floor(256 / SHARE_SLUG_ALPHABET.length) * SHARE_SLUG_ALPHABET.length;
  const result: string[] = [];
  const buffer = new Uint8Array(SHARE_SLUG_LENGTH * 2);

  while (result.length < SHARE_SLUG_LENGTH) {
    cryptoObj.getRandomValues(buffer);
    for (let i = 0; i < buffer.length && result.length < SHARE_SLUG_LENGTH; i += 1) {
      const byte = buffer[i];
      if (byte < maxUnbiased) {
        result.push(SHARE_SLUG_ALPHABET[byte % SHARE_SLUG_ALPHABET.length]);
      }
    }
  }

  return result.join('');
}

/**
 * Sanitiza um relatório executivo garantindo ausência de PII/segredos e tamanho JSON <= 45000 bytes.
 */
export function sanitizeSharedReportPayload(input: SharedReportPayload): SharedReportPayload {
  const safeGoal = VALID_GOALS.has(input?.project?.goal) ? input.project.goal : 'leads';

  const sanitized: SharedReportPayload = {
    platform: 'TupiniRocket',
    version: 1,
    exportedAt: cleanIsoDate(input?.exportedAt),
    project: {
      name: cleanText(input?.project?.name, 120, 'Projeto TupiniRocket'),
      url: cleanPublicUrl(input?.project?.url),
      goal: safeGoal,
      industry: cleanText(input?.project?.industry, 80, 'Digital'),
      auditScore: clampInt(input?.project?.auditScore, 0, 100, 0),
      auditSummary: cleanText(input?.project?.auditSummary, 1500, ''),
    },
    kpis: {
      sessions: clampInt(input?.kpis?.sessions, 0, 1_000_000_000, 0),
      conversionRate: round(clampNumber(input?.kpis?.conversionRate, 0, 100, 0), 2),
      engagementRate: round(clampNumber(input?.kpis?.engagementRate, 0, 100, 0), 1),
      coveragePct: round(clampNumber(input?.kpis?.coveragePct, 0, 100, 0), 1),
      maturityScore: clampInt(input?.kpis?.maturityScore, 0, 100, 0),
      incrementalMonthly: round(clampNumber(input?.kpis?.incrementalMonthly, 0, 1_000_000_000, 0), 2),
      incrementalAnnual: round(clampNumber(input?.kpis?.incrementalAnnual, 0, 12_000_000_000, 0), 2),
    },
    simulation: {
      visitors: clampInt(input?.simulation?.visitors, 0, 1_000_000_000, 0),
      baseRate: round(clampNumber(input?.simulation?.baseRate, 0, 100, 0), 2),
      liftPct: round(clampNumber(input?.simulation?.liftPct, 0, 500, 0), 2),
      ticket: round(clampNumber(input?.simulation?.ticket, 0, 10_000_000, 0), 2),
    },
    snapshots: (Array.isArray(input?.snapshots) ? input.snapshots : []).slice(0, 24).map((snap) => ({
      label: cleanText(snap?.label, 100, 'Snapshot'),
      auditScore: clampInt(snap?.auditScore, 0, 100, 0),
      maturityScore: clampInt(snap?.maturityScore, 0, 100, 0),
      conversionRate: round(clampNumber(snap?.conversionRate, 0, 100, 0), 2),
      createdAt: cleanIsoDate(snap?.createdAt),
    })),
    experiments: (Array.isArray(input?.experiments) ? input.experiments : []).slice(0, 30).map((exp) => ({
      title: cleanText(exp?.title, 140, 'Experimento A/B'),
      status: VALID_EXP_STATUS.has(exp?.status) ? exp.status : 'backlog',
      iceScore: clampInt(exp?.iceScore, 1, 1000, 1),
      expectedLiftPct: round(clampNumber(exp?.expectedLiftPct, 0, 200, 0), 1),
      primaryMetric: cleanText(exp?.primaryMetric, 100, 'Taxa de conversão'),
      learningNote: cleanText(exp?.learningNote, 400, ''),
    })),
    events: (Array.isArray(input?.events) ? input.events : []).slice(0, 50).map((ev) => ({
      eventName: cleanEventName(ev?.eventName),
      funnelStage: VALID_STAGES.has(ev?.funnelStage) ? ev.funnelStage : 'consideration',
      priority: VALID_PRIORITIES.has(ev?.priority) ? ev.priority : 'media',
      status: VALID_EVENT_STATUS.has(ev?.status) ? ev.status : 'proposed',
      trigger: cleanText(ev?.trigger, 180, ''),
    })),
  };

  if (measureJsonBytes(sanitized).bytes <= MAX_SHARED_PAYLOAD_BYTES) {
    return sanitized;
  }

  sanitized.project.auditSummary = sanitized.project.auditSummary.slice(0, 600);
  sanitized.experiments = sanitized.experiments.map((exp) => ({
    ...exp,
    learningNote: exp.learningNote.slice(0, 180),
  }));
  sanitized.events = sanitized.events.map((ev) => ({
    ...ev,
    trigger: ev.trigger.slice(0, 100),
  }));

  while (measureJsonBytes(sanitized).bytes > MAX_SHARED_PAYLOAD_BYTES) {
    if (sanitized.events.length > 10) {
      sanitized.events.pop();
    } else if (sanitized.experiments.length > 10) {
      sanitized.experiments.pop();
    } else if (sanitized.snapshots.length > 6) {
      sanitized.snapshots.shift();
    } else if (sanitized.events.length > 0) {
      sanitized.events.pop();
    } else if (sanitized.experiments.length > 0) {
      sanitized.experiments.pop();
    } else if (sanitized.snapshots.length > 0) {
      sanitized.snapshots.shift();
    } else if (sanitized.project.auditSummary.length > 0) {
      sanitized.project.auditSummary = sanitized.project.auditSummary.slice(
        0,
        Math.max(0, sanitized.project.auditSummary.length - 100)
      );
    } else {
      break;
    }
  }

  return sanitized;
}

/**
 * Gera uma série cronológica realista de 4 snapshots para exibição imediata no gráfico de evolução.
 */
export function buildDemoSnapshotsForProject(
  project: ProjectRecord,
  audit?: Partial<PageAuditResult> | null,
  taxonomy?: Partial<TaxonomyAuditResult> | null,
  events: TrackingEventProposal[] = [],
  experiments: ExperimentProposal[] = []
): AuditSnapshotRecord[] {
  const safeAuditScore = clampInt(audit?.auditScore ?? project?.auditScore, 0, 100, 64);
  const safeMaturityScore = clampInt(
    taxonomy?.maturityScore ?? Math.round(safeAuditScore * 0.85),
    0,
    100,
    Math.round(safeAuditScore * 0.85)
  );
  const safeConversionRate = round(clampNumber(project?.baselineConversionRate, 0, 100, 2.4), 2);
  const safeTotalEvents = Math.max(
    Math.min(500, events.length),
    clampInt(taxonomy?.plannedTotal, 0, 500, 0),
    6
  );
  const rawImplemented = events.filter((ev) => ev.status === 'implemented').length;
  const safeImplemented = Math.min(safeTotalEvents, rawImplemented);
  const hasWinner = experiments.some((exp) => exp.status === 'won');

  const convFactors = hasWinner ? [0.78, 0.86, 0.94, 1.0] : [0.84, 0.91, 0.96, 1.0];
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const stages = [
    {
      label: 'Baseline Inicial',
      daysAgo: 45,
      auditDelta: 22,
      maturityDelta: 28,
      convFactor: convFactors[0],
      implFactor: 0.2,
    },
    {
      label: 'Pós-auditoria Tagging',
      daysAgo: 30,
      auditDelta: 13,
      maturityDelta: 17,
      convFactor: convFactors[1],
      implFactor: 0.5,
    },
    {
      label: 'Sprint Mensuração',
      daysAgo: 14,
      auditDelta: 5,
      maturityDelta: 7,
      convFactor: convFactors[2],
      implFactor: 0.8,
    },
    {
      label: 'Revisão Atual',
      daysAgo: 0,
      auditDelta: 0,
      maturityDelta: 0,
      convFactor: convFactors[3],
      implFactor: 1.0,
    },
  ];

  return stages.map((stage, index) => {
    const implementedEventsCount =
      index === stages.length - 1
        ? safeImplemented
        : Math.min(safeImplemented, Math.round(safeImplemented * stage.implFactor));

    return {
      id: `demo-snap-${project.id || 'project'}-${index + 1}`,
      projectId: project.id,
      label: stage.label,
      auditScore: clampInt(safeAuditScore - stage.auditDelta, 0, 100, 0),
      maturityScore: clampInt(safeMaturityScore - stage.maturityDelta, 0, 100, 0),
      conversionRate: round(clampNumber(safeConversionRate * stage.convFactor, 0, 100, 0), 2),
      implementedEventsCount,
      totalEventsCount: safeTotalEvents,
      isDemo: true,
      createdAt: new Date(now - stage.daysAgo * dayMs).toISOString(),
    };
  });
}

export async function saveAuditSnapshot(snapshot: NewAuditSnapshotInput): Promise<string> {
  const uid = requireUid();
  const validated = assertValidSnapshotInput(snapshot);

  const payload = {
    ownerId: uid,
    ...validated,
    createdAt: serverTimestamp(),
  };

  try {
    const ref = await addDoc(collection(db, AUDIT_SNAPSHOTS_COLLECTION), payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, AUDIT_SNAPSHOTS_COLLECTION);
  }
}

export function subscribeAuditSnapshots(
  uid: string,
  onData: (snapshots: AuditSnapshotRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const snapshotsQuery = query(
    collection(db, AUDIT_SNAPSHOTS_COLLECTION),
    where('ownerId', '==', uid)
  );

  return onSnapshot(
    snapshotsQuery,
    (snapshot) => {
      const items: AuditSnapshotRecord[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const totalEventsCount = clampInt(d.totalEventsCount, 0, 500, 0);
        const implementedEventsCount = Math.min(
          totalEventsCount,
          clampInt(d.implementedEventsCount, 0, totalEventsCount, 0)
        );
        return {
          id: snap.id,
          ownerId: String(d.ownerId ?? uid),
          projectId: String(d.projectId ?? ''),
          label: String(d.label ?? 'Snapshot'),
          auditScore: clampInt(d.auditScore, 0, 100, 0),
          maturityScore: clampInt(d.maturityScore, 0, 100, 0),
          conversionRate: round(clampNumber(d.conversionRate, 0, 100, 0), 2),
          implementedEventsCount,
          totalEventsCount,
          isDemo: false,
          createdAt: serializeTimestamp(d.createdAt) ?? new Date().toISOString(),
        };
      });

      items.sort((a, b) => {
        const timeA = Date.parse(a.createdAt);
        const timeB = Date.parse(b.createdAt);
        if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
          return timeA - timeB;
        }
        return a.createdAt.localeCompare(b.createdAt);
      });

      onData(items);
    },
    (err) => {
      onError?.(err);
      handleFirestoreError(err, OperationType.LIST, AUDIT_SNAPSHOTS_COLLECTION);
    }
  );
}

export async function deleteAuditSnapshot(snapshotId: string): Promise<void> {
  requireUid();
  const cleanId = typeof snapshotId === 'string' ? snapshotId.trim() : '';
  if (!SNAPSHOT_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador de snapshot inválido.');
  }

  const path = `${AUDIT_SNAPSHOTS_COLLECTION}/${cleanId}`;
  try {
    await deleteDoc(doc(db, AUDIT_SNAPSHOTS_COLLECTION, cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createSharedReport({
  projectId,
  title,
  payload,
}: CreateSharedReportInput): Promise<CreateSharedReportResult> {
  const uid = requireUid();
  const cleanProjectId = typeof projectId === 'string' ? projectId.trim() : '';
  if (!isValidProjectId(cleanProjectId)) {
    throw new Error('Identificador de projeto inválido para compartilhar o relatório.');
  }

  const shareSlug = generateShareSlug();
  const sanitizedPayload = sanitizeSharedReportPayload(payload);
  const { json: payloadJson, bytes } = measureJsonBytes(sanitizedPayload);

  if (bytes > MAX_SHARED_PAYLOAD_BYTES || payloadJson.length > MAX_SHARED_PAYLOAD_BYTES) {
    throw new Error('O relatório excede o limite máximo de 45 KB para compartilhamento.');
  }

  const cleanTitle = cleanText(title, 140, 'Relatório Executivo TupiniRocket').slice(0, 140);
  const path = `${SHARED_REPORTS_COLLECTION}/${shareSlug}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, SHARED_REPORTS_COLLECTION, shareSlug), {
      ownerId: uid,
      projectId: cleanProjectId,
      title: cleanTitle,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, PUBLIC_REPORTS_COLLECTION, shareSlug), {
      title: cleanTitle,
      isPublic: true,
      payloadJson,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return {
    shareSlug,
    url: `${origin}/?share=${shareSlug}`,
  };
}

export async function getSharedReportBySlug(
  shareSlug: string
): Promise<{ record: SharedReportRecord; payload: SharedReportPayload } | null> {
  const cleanSlug = typeof shareSlug === 'string' ? shareSlug.trim() : '';
  if (!SHARE_SLUG_REGEX.test(cleanSlug)) {
    return null;
  }

  const path = `${PUBLIC_REPORTS_COLLECTION}/${cleanSlug}`;
  let snap;
  try {
    snap = await getDoc(doc(db, PUBLIC_REPORTS_COLLECTION, cleanSlug));
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'permission-denied' || code === 'not-found') {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    return null;
  }

  const d = snap.data();
  if (d.isPublic !== true || typeof d.payloadJson !== 'string' || !d.payloadJson.trim()) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(d.payloadJson);
  } catch {
    return null;
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    (parsed as Record<string, unknown>).platform !== 'TupiniRocket' ||
    (parsed as Record<string, unknown>).version !== 1
  ) {
    return null;
  }

  const payload = sanitizeSharedReportPayload(parsed as SharedReportPayload);
  const record: SharedReportRecord = {
    shareSlug: snap.id,
    title: cleanText(d.title, 140, 'Relatório Executivo TupiniRocket'),
    isPublic: true,
    payloadJson: JSON.stringify(payload),
    createdAt: serializeTimestamp(d.createdAt),
    updatedAt: serializeTimestamp(d.updatedAt),
  };

  return { record, payload };
}

export function subscribeUserSharedReports(
  uid: string,
  onData: (reports: SharedReportRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const reportsQuery = query(
    collection(db, SHARED_REPORTS_COLLECTION),
    where('ownerId', '==', uid)
  );

  return onSnapshot(
    reportsQuery,
    (snapshot) => {
      const items: SharedReportRecord[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        return {
          shareSlug: snap.id,
          ownerId: String(d.ownerId ?? uid),
          projectId: String(d.projectId ?? ''),
          title: String(d.title ?? 'Relatório Compartilhado'),
          isPublic: d.isPublic === true,
          createdAt: serializeTimestamp(d.createdAt),
          updatedAt: serializeTimestamp(d.updatedAt),
        };
      });

      items.sort((a, b) =>
        String(b.updatedAt ?? b.createdAt ?? '').localeCompare(
          String(a.updatedAt ?? a.createdAt ?? '')
        )
      );

      onData(items);
    },
    (err) => {
      onError?.(err);
      handleFirestoreError(err, OperationType.LIST, SHARED_REPORTS_COLLECTION);
    }
  );
}

export async function revokeSharedReport(shareSlug: string): Promise<void> {
  requireUid();
  const cleanSlug = typeof shareSlug === 'string' ? shareSlug.trim() : '';
  if (!SHARE_SLUG_REGEX.test(cleanSlug)) {
    throw new Error('Link de compartilhamento inválido.');
  }

  const path = `${SHARED_REPORTS_COLLECTION}/${cleanSlug}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, PUBLIC_REPORTS_COLLECTION, cleanSlug));
    batch.delete(doc(db, SHARED_REPORTS_COLLECTION, cleanSlug));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
