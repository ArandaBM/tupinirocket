import type {
  AiConfigSession,
  AiRecommendationResponse,
  BigQuerySqlRequest,
  BigQuerySqlResponse,
  BusinessGoal,
  Ga4ConfigSession,
  Ga4ExistingEvent,
  Ga4ReportResult,
  GtmExportRequest,
  GtmExportResponse,
  PageAuditResult,
  ProjectRecord,
  SplitTestSnippetRequest,
  SplitTestSnippetResponse,
  TaxonomyAuditResult,
  TrackingEventProposal,
} from '../types/growth';
import { getOptionalIdToken } from './firebase';

async function postJson<T>(
  url: string,
  body: unknown,
  extraHeaders?: Record<string, string>,
  signal?: AbortSignal
): Promise<T> {
  const token = await getOptionalIdToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(body),
  });

  const text = await response.text();
  let payload: Record<string, unknown> = {};
  if (text) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  }

  if (!response.ok) {
    const errorMsg =
      typeof payload.error === 'string' && payload.error.trim()
        ? payload.error
        : typeof payload.message === 'string' && payload.message.trim()
          ? payload.message
          : 'Não foi possível concluir a solicitação agora. Tente novamente em instantes.';
    throw new Error(errorMsg);
  }

  return payload as T;
}

export interface AuditRequestPayload {
  url?: string;
  rawHtml?: string;
  goal: BusinessGoal;
  industry?: string;
}

export async function requestPageAudit(input: AuditRequestPayload): Promise<PageAuditResult> {
  return postJson<PageAuditResult>('/api/audit-url', input);
}

export interface Ga4ReportRequestPayload {
  propertyId?: string;
  accessToken?: string;
  pagePath?: string;
  goal?: BusinessGoal;
  monthlyVisitors?: number;
  baselineConversionRate?: number;
  useSandbox?: boolean;
}

export async function requestGa4Report(input: Ga4ReportRequestPayload): Promise<Ga4ReportResult> {
  const extraHeaders: Record<string, string> = {};
  if (input.accessToken && input.accessToken.trim()) {
    extraHeaders['x-ga4-access-token'] = input.accessToken.trim();
  }

  return postJson<Ga4ReportResult>(
    '/api/ga4/report',
    {
      propertyId: input.propertyId?.trim() || undefined,
      pagePath: input.pagePath?.trim() || '/',
      goal: input.goal,
      monthlyVisitors: input.monthlyVisitors,
      baselineConversionRate: input.baselineConversionRate,
      useSandbox: input.useSandbox,
    },
    extraHeaders
  );
}

export async function testGa4Connection(
  cfg: Ga4ConfigSession
): Promise<{ ok: boolean; message: string }> {
  if (!cfg.propertyId.trim() || !cfg.accessToken.trim()) {
    return {
      ok: false,
      message: 'Informe o ID da propriedade GA4 e o token de leitura antes de testar.',
    };
  }

  try {
    const report = await requestGa4Report({
      propertyId: cfg.propertyId.trim(),
      accessToken: cfg.accessToken.trim(),
      pagePath: cfg.pagePath.trim() || '/',
      useSandbox: false,
    });
    if (report.source === 'ga4_live') {
      return {
        ok: true,
        message: `Conexão validada! Propriedade ${report.propertyId} retornou ${report.sessions.toLocaleString('pt-BR')} sessões.`,
      };
    }
    return {
      ok: false,
      message:
        report.note ||
        'Não foi possível ler dados reais dessa propriedade. Verifique as permissões do token.',
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : 'Falha ao testar a conexão com o Google Analytics 4.',
    };
  }
}

export interface AiRecommendRequestPayload {
  project: ProjectRecord;
  audit: PageAuditResult;
  ga4: Ga4ReportResult;
  aiConfig: AiConfigSession;
}

export async function requestAiRecommendations(
  input: AiRecommendRequestPayload
): Promise<AiRecommendationResponse> {
  const extraHeaders: Record<string, string> = {
    'x-ai-provider': input.aiConfig.provider || 'local',
  };
  if (input.aiConfig.apiKey && input.aiConfig.apiKey.trim()) {
    extraHeaders['x-ai-api-key'] = input.aiConfig.apiKey.trim();
  }

  return postJson<AiRecommendationResponse>(
    '/api/ai/recommend',
    {
      project: {
        id: input.project.id,
        name: input.project.name,
        url: input.project.url,
        goal: input.project.goal,
        industry: input.project.industry,
        monthlyVisitors: input.project.monthlyVisitors,
        baselineConversionRate: input.project.baselineConversionRate,
        avgOrderValue: input.project.avgOrderValue,
      },
      audit: input.audit,
      ga4: input.ga4,
    },
    extraHeaders
  );
}

export interface TaxonomyAuditRequestPayload {
  existingEvents: Ga4ExistingEvent[];
  plannedEvents: TrackingEventProposal[];
  missingKeyGaps: string[];
  goal: BusinessGoal;
}

export async function exportGtmContainer(
  payload: GtmExportRequest,
  signal?: AbortSignal
): Promise<GtmExportResponse> {
  return postJson<GtmExportResponse>('/api/gtm/export', payload, undefined, signal);
}

export async function auditGa4Taxonomy(
  payload: TaxonomyAuditRequestPayload,
  signal?: AbortSignal
): Promise<TaxonomyAuditResult> {
  return postJson<TaxonomyAuditResult>('/api/ga4/taxonomy', payload, undefined, signal);
}

export async function generateBigQuerySql(
  payload: BigQuerySqlRequest,
  signal?: AbortSignal
): Promise<BigQuerySqlResponse> {
  return postJson<BigQuerySqlResponse>('/api/bigquery/sql', payload, undefined, signal);
}

export async function generateSplitTestSnippet(
  payload: SplitTestSnippetRequest,
  signal?: AbortSignal
): Promise<SplitTestSnippetResponse> {
  return postJson<SplitTestSnippetResponse>('/api/experiments/snippet', payload, undefined, signal);
}

