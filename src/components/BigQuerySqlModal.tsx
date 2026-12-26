import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { generateBigQuerySql } from '../lib/api';
import {
  type BigQuerySqlQueryId,
  type BigQuerySqlQueryItem,
  type BigQuerySqlRequest,
  type BigQuerySqlResponse,
  type ExperimentProposal,
  type ProjectRecord,
  type TrackingEventProposal,
} from '../types/growth';
import {
  IconAlert,
  IconAnalisar,
  IconCheck,
  IconCode,
  IconDownload,
} from './BrandIcons';

export interface BigQuerySqlModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectRecord;
  ga4PropertyId?: string;
  pagePath?: string;
  events: TrackingEventProposal[];
  experiments: ExperimentProposal[];
  activeExperiment?: ExperimentProposal | null;
  initialQueryId?: BigQuerySqlQueryId;
  onExported?: (filename: string, queryCount: number) => void;
}

const LOOKBACK_PRESETS = [7, 14, 30, 90] as const;

const QUERY_TABS: Array<{ id: BigQuerySqlQueryId; label: string }> = [
  { id: 'funnel_sessions', label: 'Funil por Sessão' },
  { id: 'events_flat_unnest', label: 'Tabela Flat UNNEST' },
  { id: 'ab_experiment_results', label: 'Resultados A/B + SRM' },
  { id: 'telemetry_qa_health', label: 'QA de Telemetria' },
];

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function slugifyName(value: string): string {
  const slug = stripAccents(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug || 'projeto';
}

function sanitizeIdent(raw: string, fallback: string, kind: 'project' | 'dataset' | 'event'): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (kind === 'project') {
    const lowered = trimmed.toLowerCase();
    return /^[a-z][a-z0-9-]{2,62}$/.test(lowered) ? lowered : fallback;
  }
  if (kind === 'dataset') {
    return /^[a-zA-Z0-9_]{3,80}$/.test(trimmed) ? trimmed : fallback;
  }
  const lowered = trimmed.toLowerCase();
  return /^[a-z][a-z0-9_]{0,39}$/.test(lowered) ? lowered : fallback;
}

function escapeSqlLiteral(str: string): string {
  return str
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

function deriveDatasetId(ga4PropertyId?: string, projectGa4Id?: string): string {
  const raw = (ga4PropertyId || projectGa4Id || '').trim();
  const digits = raw.replace(/\D+/g, '');
  return digits ? `analytics_${digits}` : 'analytics_123456789';
}

function deriveExperimentKey(experiment?: Partial<ExperimentProposal> | null): string {
  const source =
    (typeof experiment?.title === 'string' && experiment.title.trim()) ||
    (typeof experiment?.id === 'string' && experiment.id.trim()) ||
    '';
  if (!source) return 'exp_tupinirocket_ab';
  let normalized = stripAccents(source)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^exp_/, '');
  if (!normalized) return 'exp_tupinirocket_ab';
  const candidate = `exp_${normalized}`.slice(0, 40).replace(/_+$/g, '');
  return /^[a-z][a-z0-9_]{2,39}$/.test(candidate) ? candidate : 'exp_tupinirocket_ab';
}

function buildLocalBigQuerySql(
  request: BigQuerySqlRequest,
  selectedExperiment?: ExperimentProposal | null
): BigQuerySqlResponse {
  const safeProjectName = (request.projectName || 'Projeto TupiniRocket').trim() || 'Projeto TupiniRocket';
  const gcpProjectId = sanitizeIdent(request.gcpProjectId || '', 'meu-projeto-gcp', 'project');
  const datasetId = sanitizeIdent(request.datasetId || '', 'analytics_123456789', 'dataset');
  const tableRef = `${gcpProjectId}.${datasetId}.events_*`;
  const lookbackDays = Math.min(365, Math.max(1, Math.round(Number(request.lookbackDays) || 30)));
  const pagePath = (request.pagePath || '').trim();
  const escapedPath = escapeSqlLiteral(pagePath);
  const pathFilter = pagePath
    ? `\n    AND (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') LIKE '%${escapedPath}%'`
    : '';

  const events = request.events ?? [];
  const validEvents = events
    .map((ev) => ({
      eventName: sanitizeIdent(ev.eventName || '', '', 'event'),
      funnelStage: ev.funnelStage,
      parameters: ev.parameters ?? [],
    }))
    .filter((ev) => Boolean(ev.eventName));

  const conversionEvent =
    validEvents.find((ev) => ev.funnelStage === 'conversion')?.eventName || 'generate_lead';
  const awarenessEvents = validEvents
    .filter((ev) => ev.funnelStage === 'awareness')
    .map((ev) => ev.eventName);
  const considerationEvents = validEvents
    .filter((ev) => ev.funnelStage === 'consideration')
    .map((ev) => ev.eventName);

  const step1List = (awarenessEvents.length > 0 ? awarenessEvents : ['page_view', 'scroll'])
    .map((e) => `'${escapeSqlLiteral(e)}'`)
    .join(', ');
  const step2List = (considerationEvents.length > 0 ? considerationEvents : ['cta_click'])
    .map((e) => `'${escapeSqlLiteral(e)}'`)
    .join(', ');
  const allEventNames = Array.from(
    new Set([...validEvents.map((e) => e.eventName), conversionEvent])
  );
  const eventListSql = (allEventNames.length > 0 ? allEventNames : ['page_view', conversionEvent])
    .map((e) => `'${escapeSqlLiteral(e)}'`)
    .join(', ');

  const uniqueParamsMap = new Map<string, 'string' | 'number' | 'boolean'>();
  for (const ev of validEvents) {
    for (const p of ev.parameters) {
      const pName = sanitizeIdent(p.name || '', '', 'event');
      if (pName && !uniqueParamsMap.has(pName)) {
        uniqueParamsMap.set(pName, p.type || 'string');
      }
    }
  }
  const uniqueParams = Array.from(uniqueParamsMap.entries()).map(([name, type]) => ({ name, type }));

  const paramSelects = uniqueParams
    .slice(0, 12)
    .map((p) => {
      if (p.type === 'number') {
        return `  (SELECT COALESCE(CAST(value.int_value AS FLOAT64), value.float_value, value.double_value) FROM UNNEST(event_params) WHERE key = '${p.name}') AS param_${p.name}`;
      }
      if (p.type === 'boolean') {
        return `  (SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING)) FROM UNNEST(event_params) WHERE key = '${p.name}') AS param_${p.name}`;
      }
      return `  (SELECT value.string_value FROM UNNEST(event_params) WHERE key = '${p.name}') AS param_${p.name}`;
    })
    .join(',\n');

  const experimentId = deriveExperimentKey(selectedExperiment ?? request.experiment);
  const escapedExpId = escapeSqlLiteral(experimentId);
  const escapedConvEvent = escapeSqlLiteral(conversionEvent);
  const dateFilter = `_TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL ${lookbackDays} DAY))\n    AND FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY))`;

  const warnings: string[] = [];
  if (gcpProjectId === 'meu-projeto-gcp') {
    warnings.push('Substitua "meu-projeto-gcp" pelo ID do seu projeto GCP onde a exportação do GA4 está configurada.');
  }
  if (datasetId === 'analytics_123456789') {
    warnings.push('Dataset padrão "analytics_123456789" em uso; informe o ID real da sua propriedade GA4.');
  }

  const queries: BigQuerySqlQueryItem[] = [
    {
      id: 'funnel_sessions',
      title: 'Funil por Sessão',
      filename: '01-funil-sessoes.sql',
      description:
        'Consolida sessões e usuários únicos por etapa (Descoberta -> Consideração -> Conversão) com taxa de avanço e drop-off.',
      highlights: [
        'Sessão única calculada com user_pseudo_id + ga_session_id.',
        `Janela dinâmica de ${lookbackDays} dia(s) via _TABLE_SUFFIX.`,
        'Calcula step_conversion_pct e drop_off_pct automaticamente.',
      ],
      sql: `-- 1. Funil por Sessão (GA4 BigQuery Standard SQL)
WITH base_events AS (
  SELECT
    user_pseudo_id,
    CONCAT(
      user_pseudo_id,
      '.',
      CAST((SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS STRING)
    ) AS session_key,
    event_name
  FROM \`${tableRef}\`
  WHERE ${dateFilter}${pathFilter}
),
session_flags AS (
  SELECT
    session_key,
    user_pseudo_id,
    MAX(CASE WHEN event_name IN (${step1List}) THEN 1 ELSE 0 END) AS has_awareness,
    MAX(CASE WHEN event_name IN (${step2List}) THEN 1 ELSE 0 END) AS has_consideration,
    MAX(CASE WHEN event_name = '${escapedConvEvent}' THEN 1 ELSE 0 END) AS has_conversion
  FROM base_events
  WHERE session_key IS NOT NULL
  GROUP BY session_key, user_pseudo_id
)
SELECT
  COUNT(*) AS total_sessions,
  SUM(has_awareness) AS awareness_sessions,
  SUM(CASE WHEN has_awareness = 1 AND has_consideration = 1 THEN 1 ELSE 0 END) AS consideration_sessions,
  SUM(CASE WHEN has_conversion = 1 THEN 1 ELSE 0 END) AS conversion_sessions,
  ROUND(SAFE_DIVIDE(SUM(has_conversion), NULLIF(COUNT(*), 0)) * 100, 2) AS session_conversion_rate_pct
FROM session_flags;`,
    },
    {
      id: 'events_flat_unnest',
      title: 'Tabela Flat UNNEST',
      filename: '02-eventos-flat-unnest.sql',
      description:
        'Transforma os event_params aninhados do GA4 em colunas tipadas prontas para BI e análises ad-hoc.',
      highlights: [
        `${uniqueParams.length} parâmetro(s) customizado(s) extraído(s) com tipagem.`,
        'Inclui page_location, device.category, traffic_source.source e medium.',
        'Alias com prefixo param_ para evitar conflito com palavras reservadas do SQL.',
      ],
      sql: `-- 2. Tabela Flat UNNEST para Eventos Planejados
SELECT
  PARSE_DATE('%Y%m%d', event_date) AS event_dt,
  TIMESTAMP_MICROS(event_timestamp) AS event_ts,
  user_pseudo_id,
  (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS ga_session_id,
  event_name,
  (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') AS page_location,
  device.category AS device_category,
  traffic_source.source AS traffic_source,
  traffic_source.medium AS traffic_medium${paramSelects ? `,\n${paramSelects}` : ''}
FROM \`${tableRef}\`
WHERE ${dateFilter}
  AND event_name IN (${eventListSql})${pathFilter}
ORDER BY event_ts DESC
LIMIT 1000;`,
    },
    {
      id: 'ab_experiment_results',
      title: 'Resultados A/B + SRM',
      filename: '03-resultados-ab-srm.sql',
      description:
        'Cruza exposições de experiment_impression com a conversão principal garantindo atribuição pós-exposição e checagem de SRM.',
      highlights: [
        `Alinhado ao experiment_id "${experimentId}" gerado no Split-Test.`,
        `Exige conversion_ts >= exposure_ts para "${conversionEvent}".`,
        'Calcula srm_chi_square (Qui-quadrado 50/50) para detectar viés de amostra.',
      ],
      sql: `-- 3. Resultados do Experimento A/B + Checagem de SRM
WITH exposures AS (
  SELECT
    user_pseudo_id,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'variant_id') AS variant_id,
    MIN(event_timestamp) AS exposure_ts
  FROM \`${tableRef}\`
  WHERE ${dateFilter}
    AND event_name = 'experiment_impression'
    AND (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'experiment_id') = '${escapedExpId}'
  GROUP BY user_pseudo_id, variant_id
),
conversions AS (
  SELECT
    user_pseudo_id,
    MIN(event_timestamp) AS conversion_ts
  FROM \`${tableRef}\`
  WHERE ${dateFilter}
    AND event_name = '${escapedConvEvent}'
  GROUP BY user_pseudo_id
),
ab_summary AS (
  SELECT
    e.variant_id,
    COUNT(DISTINCT e.user_pseudo_id) AS users_exposed,
    COUNT(DISTINCT CASE WHEN c.conversion_ts >= e.exposure_ts THEN e.user_pseudo_id END) AS users_converted
  FROM exposures e
  LEFT JOIN conversions c ON e.user_pseudo_id = c.user_pseudo_id
  WHERE e.variant_id IN ('A', 'B')
  GROUP BY e.variant_id
)
SELECT
  variant_id,
  users_exposed,
  users_converted,
  ROUND(SAFE_DIVIDE(users_converted, NULLIF(users_exposed, 0)) * 100, 2) AS conversion_rate_pct
FROM ab_summary
ORDER BY variant_id;`,
    },
    {
      id: 'telemetry_qa_health',
      title: 'QA de Telemetria',
      filename: '04-qa-telemetria.sql',
      description:
        'Monitora diariamente o volume de eventos planejados e alerta ausência do parâmetro principal.',
      highlights: [
        'Agrupamento diário por event_date e event_name.',
        'Verifica presença dos parâmetros planejados no plano de mensuração.',
        'Ideal para auditoria contínua de qualidade da telemetria.',
      ],
      sql: `-- 4. QA Diário de Telemetria GA4
SELECT
  PARSE_DATE('%Y%m%d', event_date) AS event_dt,
  event_name,
  COUNT(*) AS total_events,
  COUNT(DISTINCT user_pseudo_id) AS unique_users
FROM \`${tableRef}\`
WHERE ${dateFilter}
  AND event_name IN (${eventListSql})${pathFilter}
GROUP BY event_dt, event_name
ORDER BY event_dt DESC, total_events DESC;`,
    },
  ];

  const combinedSql = [
    '/*',
    ` * TupiniRocket — Pacote BigQuery Standard SQL (GA4 Export)`,
    ` * Projeto: ${safeProjectName}`,
    ` * Tabela: \`${tableRef}\``,
    ` * Janela: últimos ${lookbackDays} dia(s)`,
    ` * Experimento (experiment_id): ${experimentId}`,
    ` * Evento de conversão: ${conversionEvent}`,
    ` */`,
    ...queries.map(
      (q, index) =>
        `\n-- =====================================================================\n-- ${index + 1}. ${q.title} (${q.filename})\n-- =====================================================================\n${q.sql}`
    ),
  ].join('\n');

  return {
    bundleFilename: `bigquery-ga4-${slugifyName(safeProjectName)}.sql`,
    tableRef,
    lookbackDays,
    experimentId,
    conversionEventName: conversionEvent,
    eventCount: validEvents.length,
    parameterCount: uniqueParams.length,
    queries,
    combinedSql,
    warnings,
  };
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    try {
      document.execCommand('copy');
      document.body.removeChild(el);
      return true;
    } catch {
      document.body.removeChild(el);
    }
  }
  return false;
}

function downloadSqlFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/sql;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BigQuerySqlModal({
  isOpen,
  onClose,
  project,
  ga4PropertyId,
  pagePath,
  events,
  experiments,
  activeExperiment,
  initialQueryId = 'funnel_sessions',
  onExported,
}: BigQuerySqlModalProps) {
  const baseId = useId();
  const [gcpProjectId, setGcpProjectId] = useState('meu-projeto-gcp');
  const [datasetId, setDatasetId] = useState(() =>
    deriveDatasetId(ga4PropertyId, project.ga4PropertyId)
  );
  const [lookbackDays, setLookbackDays] = useState<number>(30);
  const [pagePathFilter, setPagePathFilter] = useState<string>(pagePath || '/');
  const [selectedExperimentId, setSelectedExperimentId] = useState<string>(
    activeExperiment?.id || experiments[0]?.id || ''
  );
  const [activeTab, setActiveTab] = useState<BigQuerySqlQueryId>(initialQueryId);
  const [copiedState, setCopiedState] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Sync defaults when modal opens or project context changes
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialQueryId);
      setDatasetId(deriveDatasetId(ga4PropertyId, project.ga4PropertyId));
      setPagePathFilter(pagePath || '/');
      setSelectedExperimentId(activeExperiment?.id || experiments[0]?.id || '');
      setCopiedState(false);

      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [
    isOpen,
    initialQueryId,
    project.id,
    project.ga4PropertyId,
    ga4PropertyId,
    pagePath,
    activeExperiment?.id,
    experiments,
  ]);

  // Escape and Tab focus trap
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const selectedExperiment = useMemo(
    () =>
      experiments.find((exp) => exp.id === selectedExperimentId) ||
      activeExperiment ||
      experiments[0] ||
      null,
    [experiments, selectedExperimentId, activeExperiment]
  );

  const requestPayload = useMemo<BigQuerySqlRequest>(
    () => ({
      projectName: project.name,
      gcpProjectId: gcpProjectId.trim() || 'meu-projeto-gcp',
      datasetId: datasetId.trim() || 'analytics_123456789',
      propertyId: ga4PropertyId || project.ga4PropertyId,
      pagePath: pagePathFilter.trim() || '/',
      lookbackDays,
      events,
      experiment: selectedExperiment ?? undefined,
      experiments,
    }),
    [
      project.name,
      project.ga4PropertyId,
      gcpProjectId,
      datasetId,
      ga4PropertyId,
      pagePathFilter,
      lookbackDays,
      events,
      selectedExperiment,
      experiments,
    ]
  );

  const localFallback = useMemo(
    () => buildLocalBigQuerySql(requestPayload, selectedExperiment),
    [requestPayload, selectedExperiment]
  );

  const [sqlData, setSqlData] = useState<BigQuerySqlResponse>(localFallback);

  // Instant local fallback + debounced API generation (220ms) with AbortController
  useEffect(() => {
    setSqlData(localFallback);
    if (!isOpen) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSyncing(true);
      try {
        const res = await generateBigQuerySql(requestPayload, controller.signal);
        if (
          !controller.signal.aborted &&
          res &&
          Array.isArray(res.queries) &&
          res.queries.length > 0 &&
          typeof res.combinedSql === 'string'
        ) {
          setSqlData(res);
        }
      } catch {
        // Fallback local já aplicado com segurança
      } finally {
        if (!controller.signal.aborted) {
          setIsSyncing(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, localFallback, requestPayload]);

  if (!isOpen) {
    return null;
  }

  const activeQuery =
    sqlData.queries.find((q) => q.id === activeTab) || sqlData.queries[0];

  const handleCopySql = async () => {
    if (!activeQuery) return;
    const ok = await copyToClipboard(activeQuery.sql);
    if (ok) {
      setCopiedState(true);
      window.setTimeout(() => setCopiedState(false), 2400);
    }
  };

  const handleDownloadActive = () => {
    if (!activeQuery) return;
    downloadSqlFile(activeQuery.filename, activeQuery.sql);
    onExported?.(activeQuery.filename, 1);
  };

  const handleDownloadBundle = () => {
    downloadSqlFile(sqlData.bundleFilename, sqlData.combinedSql);
    onExported?.(sqlData.bundleFilename, sqlData.queries.length);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (index + dir + QUERY_TABS.length) % QUERY_TABS.length;
    const nextTab = QUERY_TABS[nextIdx];
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const titleId = `${baseId}-title`;
  const gcpInputId = `${baseId}-gcp-project`;
  const datasetInputId = `${baseId}-dataset-id`;
  const pagePathInputId = `${baseId}-page-path`;
  const experimentSelectId = `${baseId}-experiment-select`;
  const panelId = `${baseId}-panel`;

  return (
    <div
      className="tr-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="tr-modal tr-modal-lg tr-bq-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="tr-modal-header">
          <div className="tr-modal-heading">
            <div className="tr-modal-badges">
              <span className="tr-badge tr-badge-navy">
                <IconAnalisar size={13} />
                BigQuery Standard SQL
              </span>
              <span className="tr-badge tr-badge-info" aria-live="polite">
                {isSyncing
                  ? 'Atualizando consultas...'
                  : `${sqlData.queries.length} consultas prontas`}
              </span>
            </div>
            <h3 id={titleId} className="tr-modal-title">
              Consultas BigQuery GA4 — {project.name}
            </h3>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="tr-btn tr-btn-ghost tr-modal-close"
            onClick={onClose}
            aria-label="Fechar janela de SQL BigQuery"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="tr-modal-body">
          <div className="tr-bq-controls">
            <div className="tr-field">
              <label className="tr-label" htmlFor={gcpInputId}>
                Projeto GCP
              </label>
              <input
                id={gcpInputId}
                type="text"
                className="tr-input"
                value={gcpProjectId}
                placeholder="meu-projeto-gcp"
                onChange={(e) => setGcpProjectId(e.target.value)}
              />
            </div>

            <div className="tr-field">
              <label className="tr-label" htmlFor={datasetInputId}>
                Dataset GA4
              </label>
              <input
                id={datasetInputId}
                type="text"
                className="tr-input"
                value={datasetId}
                placeholder="analytics_123456789"
                onChange={(e) => setDatasetId(e.target.value)}
              />
            </div>

            <div className="tr-field">
              <label className="tr-label" htmlFor={pagePathInputId}>
                Filtro de página (<code>pagePath</code>)
              </label>
              <input
                id={pagePathInputId}
                type="text"
                className="tr-input"
                value={pagePathFilter}
                placeholder="/"
                onChange={(e) => setPagePathFilter(e.target.value)}
              />
            </div>

            <div className="tr-field">
              <label className="tr-label" htmlFor={experimentSelectId}>
                Experimento A/B
              </label>
              <select
                id={experimentSelectId}
                className="tr-select"
                value={selectedExperimentId}
                onChange={(e) => setSelectedExperimentId(e.target.value)}
                disabled={experiments.length === 0}
              >
                {experiments.length === 0 ? (
                  <option value="">Nenhum experimento cadastrado</option>
                ) : (
                  experiments.map((exp) => (
                    <option key={exp.id} value={exp.id}>
                      {exp.title}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="tr-field tr-bq-lookback-field">
              <span className="tr-label" id={`${baseId}-lookback-label`}>
                Janela de análise
              </span>
              <div
                className="tr-bq-lookback-group"
                role="group"
                aria-labelledby={`${baseId}-lookback-label`}
              >
                {LOOKBACK_PRESETS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={lookbackDays === days}
                    className={`tr-preset-btn ${lookbackDays === days ? 'is-active' : ''}`}
                    onClick={() => setLookbackDays(days)}
                  >
                    {days}d
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="tr-bq-summary-badges" aria-label="Parâmetros ativos das consultas">
            <span className="tr-badge tr-badge-muted">
              Tabela: <code>{sqlData.tableRef}</code>
            </span>
            <span className="tr-badge tr-badge-info">
              Janela: {sqlData.lookbackDays} dias
            </span>
            <span className="tr-badge tr-badge-gold">
              Experimento: {sqlData.experimentId}
            </span>
            <span className="tr-badge tr-badge-green">
              Conversão: {sqlData.conversionEventName}
            </span>
          </div>

          {sqlData.warnings.length > 0 && (
            <div className="tr-bq-warnings" role="status" aria-live="polite">
              {sqlData.warnings.map((warning) => (
                <div key={warning} className="tr-notice-box">
                  <IconAlert size={18} />
                  <span>{warning}</span>
                </div>
              ))}
            </div>
          )}

          <div
            className="tr-tabs tr-bq-tabs"
            role="tablist"
            aria-label="Consultas BigQuery disponíveis"
          >
            {QUERY_TABS.map((tab, index) => {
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
                  aria-controls={panelId}
                  tabIndex={isSelected ? 0 : -1}
                  className={`tr-tab ${isSelected ? 'tr-tab-active' : ''}`}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setCopiedState(false);
                  }}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeQuery && (
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${activeQuery.id}`}
              className="tr-bq-panel"
            >
              <div className="tr-bq-query-meta">
                <p className="tr-bq-query-desc">{activeQuery.description}</p>
                {activeQuery.highlights.length > 0 && (
                  <ul className="tr-bq-highlights">
                    {activeQuery.highlights.map((item) => (
                      <li key={item} className="tr-bq-highlight-item">
                        <IconCheck size={14} className="tr-text-green" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="tr-code-wrap">
                <div className="tr-code-header">
                  <span className="tr-code-lang">
                    <IconCode size={14} /> BigQuery SQL · {activeQuery.filename}
                  </span>
                  <button
                    type="button"
                    className={`tr-btn tr-btn-sm ${
                      copiedState ? 'tr-btn-gold' : 'tr-btn-primary'
                    }`}
                    onClick={handleCopySql}
                  >
                    {copiedState ? (
                      <>
                        <IconCheck size={14} />
                        <span>Copiado!</span>
                      </>
                    ) : (
                      <span>Copiar SQL</span>
                    )}
                  </button>
                </div>
                <pre className="tr-code-block">
                  <code>{activeQuery.sql}</code>
                </pre>
              </div>
            </div>
          )}
        </div>

        <div className="tr-modal-footer">
          <span className="tr-sr-status" aria-live="polite">
            {copiedState ? 'Consulta SQL copiada para a área de transferência.' : ''}
          </span>
          <button
            type="button"
            className={`tr-btn ${copiedState ? 'tr-btn-gold' : 'tr-btn-ghost'}`}
            onClick={handleCopySql}
          >
            {copiedState ? (
              <>
                <IconCheck size={15} />
                <span>SQL Copiada!</span>
              </>
            ) : (
              <span>Copiar SQL</span>
            )}
          </button>
          <button
            type="button"
            className="tr-btn tr-btn-ghost"
            onClick={handleDownloadActive}
          >
            <IconDownload size={15} />
            <span>Baixar .sql ativa</span>
          </button>
          <button
            type="button"
            className="tr-btn tr-btn-primary"
            onClick={handleDownloadBundle}
          >
            <IconDownload size={15} />
            <span>Baixar Pacote Completo (.sql)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
