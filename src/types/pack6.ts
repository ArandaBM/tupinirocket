import type {
  BusinessGoal,
  EventPriority,
  ExperimentStatus,
  FunnelStage,
  TrackingEventStatus,
} from './growth';

export interface Ga4PropertySummary {
  propertyId: string;
  displayName: string;
  accountName: string;
  propertyType: string;
}

export interface Ga4PropertiesResponse {
  source: 'ga4_admin_live' | 'sandbox_demo';
  properties: Ga4PropertySummary[];
  note?: string;
}

export interface AuditSnapshotRecord {
  id: string;
  ownerId?: string;
  projectId: string;
  label: string;
  auditScore: number;
  maturityScore: number;
  conversionRate: number;
  implementedEventsCount: number;
  totalEventsCount: number;
  isDemo?: boolean;
  createdAt: string;
}

export interface SharedReportPayload {
  platform: 'TupiniRocket';
  version: 1;
  exportedAt: string;
  project: {
    name: string;
    url: string;
    goal: BusinessGoal;
    industry: string;
    auditScore: number;
    auditSummary: string;
  };
  kpis: {
    sessions: number;
    conversionRate: number;
    engagementRate: number;
    coveragePct: number;
    maturityScore: number;
    incrementalMonthly: number;
    incrementalAnnual: number;
  };
  simulation: {
    visitors: number;
    baseRate: number;
    liftPct: number;
    ticket: number;
  };
  snapshots: {
    label: string;
    auditScore: number;
    maturityScore: number;
    conversionRate: number;
    createdAt: string;
  }[];
  experiments: {
    title: string;
    status: ExperimentStatus;
    iceScore: number;
    expectedLiftPct: number;
    primaryMetric: string;
    learningNote: string;
  }[];
  events: {
    eventName: string;
    funnelStage: FunnelStage;
    priority: EventPriority;
    status: TrackingEventStatus;
    trigger: string;
  }[];
}

export interface SharedReportRecord {
  shareSlug: string;
  ownerId?: string;
  projectId?: string;
  title: string;
  isPublic: boolean;
  payloadJson?: string;
  createdAt?: string;
  updatedAt?: string;
}
