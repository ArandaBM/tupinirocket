import { buildExperimentKey } from './splittest.js';

const PROJECT_IDENT_REGEX = /^[a-z][a-z0-9-]{2,62}$/;
const DATASET_IDENT_REGEX = /^[a-zA-Z0-9_]{3,80}$/;
const EVENT_IDENT_REGEX = /^[a-z][a-z0-9_]{0,39}$/;

const DEFAULT_GCP_PROJECT_ID = 'meu-projeto-gcp';
const DEFAULT_DATASET_ID = 'analytics_123456789';
const DEFAULT_CONVERSION_EVENT = 'generate_lead';
const VALID_PARAM_TYPES = new Set(['string', 'number', 'boolean']);
const VALID_STAGES = new Set([
  'awareness',
  'consideration',
  'conversion',
  'friction',
]);

function slugify(value) {
  const raw = typeof value === 'string' ? value : '';
  const slug = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug || 'projeto';
}

function cleanCommentText(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\*\//g, '* /')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Sanitiza identificadores do BigQuery (projeto GCP, dataset ou evento/parâmetro).
 * Rejeita qualquer tentativa de SQL injection ou formato inválido retornando fallback.
 */
export function sanitizeBigQueryIdent(raw, fallback, kind = 'event') {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (kind === 'project') {
    const lowered = trimmed.toLowerCase();
    return PROJECT_IDENT_REGEX.test(lowered) ? lowered : fallback;
  }
  if (kind === 'dataset') {
    return DATASET_IDENT_REGEX.test(trimmed) ? trimmed : fallback;
  }
  const lowered = trimmed.toLowerCase();
  return EVENT_IDENT_REGEX.test(lowered) ? lowered : fallback;
}

/**
 * Escapa literais de string para GoogleSQL (BigQuery Standard SQL).
 */
export function escapeSqlString(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

function extractRawParameters(ev, eventName, warnings) {
  if (Array.isArray(ev?.parameters)) {
    return ev.parameters;
  }
  if (typeof ev?.parametersJson === 'string' && ev.parametersJson.trim()) {
    try {
      const parsed = JSON.parse(ev.parametersJson);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      warnings.push(
        `O campo parametersJson do evento "${eventName}" não é uma lista válida; parâmetros ignorados no SQL.`,
      );
    } catch {
      warnings.push(
        `Não foi possível ler parametersJson do evento "${eventName}"; parâmetros ignorados no SQL.`,
      );
    }
  }
  return [];
}

function clampLookbackDays(raw, warnings) {
  if (raw === undefined || raw === null || raw === '') {
    return 30;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    warnings.push(
      'Janela lookbackDays inválida; foi utilizado o padrão de 30 dias.',
    );
    return 30;
  }
  const rounded = Math.round(num);
  if (rounded < 1) {
    warnings.push(
      'Janela lookbackDays ajustada para o mínimo permitido (1 dia).',
    );
    return 1;
  }
  if (rounded > 365) {
    warnings.push(
      'Janela lookbackDays ajustada para o máximo permitido (365 dias).',
    );
    return 365;
  }
  return rounded;
}

function buildDateFilter(lookbackDays) {
  return `_TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL ${lookbackDays} DAY))\n    AND FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY))`;
}

function buildPagePathClause(escapedPagePath, aliasPrefix = '') {
  if (!escapedPagePath) return '';
  const col = `${aliasPrefix}event_params`;
  return `\n    AND (SELECT value.string_value FROM UNNEST(${col}) WHERE key = 'page_location') LIKE '%${escapedPagePath}%'`;
}

function buildParameterSelectExpression(param) {
  const key = param.name;
  const alias = `param_${key}`;
  if (param.type === 'number') {
    return `  (SELECT COALESCE(CAST(value.int_value AS FLOAT64), value.float_value, value.double_value) FROM UNNEST(event_params) WHERE key = '${key}') AS ${alias}`;
  }
  if (param.type === 'boolean') {
    return `  (SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING)) FROM UNNEST(event_params) WHERE key = '${key}') AS ${alias}`;
  }
  return `  (SELECT value.string_value FROM UNNEST(event_params) WHERE key = '${key}') AS ${alias}`;
}

function sqlStringList(values) {
  return values.map((v) => `'${escapeSqlString(v)}'`).join(', ');
}

function buildFunnelQuery({
  tableRef,
  lookbackDays,
  escapedPagePath,
  normalizedEvents,
  conversionEventName,
}) {
  const awarenessEvents = normalizedEvents
    .filter((ev) => ev.funnelStage === 'awareness')
    .map((ev) => ev.eventName);
  const considerationEvents = normalizedEvents
    .filter((ev) => ev.funnelStage === 'consideration')
    .map((ev) => ev.eventName);
  const conversionEvents = normalizedEvents
    .filter((ev) => ev.funnelStage === 'conversion')
    .map((ev) => ev.eventName);

  const effectiveAwareness =
    awarenessEvents.length > 0 ? awarenessEvents : ['page_view', 'session_start'];
  const effectiveConsideration =
    considerationEvents.length > 0 ? considerationEvents : ['scroll', 'click'];
  const effectiveConversion =
    conversionEvents.length > 0 ? conversionEvents : [conversionEventName];

  const allFunnelEvents = [
    ...new Set([
      ...effectiveAwareness,
      ...effectiveConsideration,
      ...effectiveConversion,
    ]),
  ];

  const dateFilter = buildDateFilter(lookbackDays);
  const pageFilter = buildPagePathClause(escapedPagePath);

  return `-- TupiniRocket | 01 — Funil por Sessão (Descoberta -> Consideração -> Conversão)
WITH base_events AS (
  SELECT
    user_pseudo_id,
    CONCAT(
      user_pseudo_id,
      '-',
      CAST(
        (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id')
        AS STRING
      )
    ) AS session_id,
    event_name,
    CASE
      WHEN event_name IN (${sqlStringList(effectiveAwareness)}) THEN 1
      WHEN event_name IN (${sqlStringList(effectiveConsideration)}) THEN 2
      WHEN event_name IN (${sqlStringList(effectiveConversion)}) THEN 3
      ELSE NULL
    END AS stage_order,
    CASE
      WHEN event_name IN (${sqlStringList(effectiveAwareness)}) THEN '1. Descoberta (awareness)'
      WHEN event_name IN (${sqlStringList(effectiveConsideration)}) THEN '2. Consideração (consideration)'
      WHEN event_name IN (${sqlStringList(effectiveConversion)}) THEN '3. Conversão (conversion)'
      ELSE NULL
    END AS funnel_stage
  FROM \`${tableRef}\`
  WHERE ${dateFilter}
    AND event_name IN (${sqlStringList(allFunnelEvents)})${pageFilter}
),
stage_totals AS (
  SELECT
    stage_order,
    funnel_stage,
    COUNT(DISTINCT session_id) AS sessions,
    COUNT(DISTINCT user_pseudo_id) AS users
  FROM base_events
  WHERE stage_order IS NOT NULL
  GROUP BY stage_order, funnel_stage
)
SELECT
  stage_order,
  funnel_stage,
  sessions,
  users,
  ROUND(
    COALESCE(
      SAFE_DIVIDE(sessions, LAG(sessions) OVER (ORDER BY stage_order)) * 100,
      100
    ),
    2
  ) AS step_conversion_pct,
  ROUND(
    COALESCE(
      (1 - SAFE_DIVIDE(sessions, LAG(sessions) OVER (ORDER BY stage_order))) * 100,
      0
    ),
    2
  ) AS drop_off_pct
FROM stage_totals
ORDER BY stage_order ASC;`;
}

function buildFlatUnnestQuery({
  tableRef,
  lookbackDays,
  escapedPagePath,
  normalizedEvents,
  uniqueParams,
}) {
  const dateFilter = buildDateFilter(lookbackDays);
  const pageFilter = buildPagePathClause(escapedPagePath);
  const eventFilter =
    normalizedEvents.length > 0
      ? `\n    AND event_name IN (${sqlStringList(normalizedEvents.map((e) => e.eventName))})`
      : '';

  const paramLines =
    uniqueParams.length > 0
      ? `,\n${uniqueParams.map(buildParameterSelectExpression).join(',\n')}`
      : '';

  return `-- TupiniRocket | 02 — Tabela Flat de Eventos com UNNEST tipado
SELECT
  PARSE_DATE('%Y%m%d', event_date) AS event_date,
  TIMESTAMP_MICROS(event_timestamp) AS event_timestamp,
  event_name,
  user_pseudo_id,
  CONCAT(
    user_pseudo_id,
    '-',
    CAST(
      (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id')
      AS STRING
    )
  ) AS session_id,
  (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') AS page_location,
  device.category AS device_category,
  traffic_source.source AS traffic_source,
  traffic_source.medium AS traffic_medium${paramLines}
FROM \`${tableRef}\`
WHERE ${dateFilter}${eventFilter}${pageFilter}
ORDER BY event_timestamp DESC
LIMIT 10000;`;
}

function buildAbExperimentQuery({
  tableRef,
  lookbackDays,
  experimentId,
  conversionEventName,
}) {
  const dateFilter = buildDateFilter(lookbackDays);
  const safeExperimentIdLiteral = escapeSqlString(experimentId);
  const safeConversionLiteral = escapeSqlString(conversionEventName);

  return `-- TupiniRocket | 03 — Resultados A/B com atribuição pós-exposição e SRM (50/50)
WITH exposures AS (
  SELECT
    user_pseudo_id,
    MIN(event_timestamp) AS exposure_ts,
    ARRAY_AGG(
      (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'variant_id')
      ORDER BY event_timestamp ASC
      LIMIT 1
    )[OFFSET(0)] AS variant_id
  FROM \`${tableRef}\`
  WHERE ${dateFilter}
    AND event_name = 'experiment_impression'
    AND (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'experiment_id') = '${safeExperimentIdLiteral}'
  GROUP BY user_pseudo_id
),
valid_exposures AS (
  SELECT user_pseudo_id, exposure_ts, variant_id
  FROM exposures
  WHERE variant_id IN ('A', 'B')
),
conversions AS (
  SELECT
    user_pseudo_id,
    event_timestamp AS conversion_ts
  FROM \`${tableRef}\`
  WHERE ${dateFilter}
    AND event_name = '${safeConversionLiteral}'
),
user_outcomes AS (
  SELECT
    e.user_pseudo_id,
    e.variant_id,
    MAX(CASE WHEN c.conversion_ts IS NOT NULL THEN 1 ELSE 0 END) AS converted
  FROM valid_exposures e
  LEFT JOIN conversions c
    ON c.user_pseudo_id = e.user_pseudo_id
   AND c.conversion_ts >= e.exposure_ts
  GROUP BY e.user_pseudo_id, e.variant_id
),
variant_stats AS (
  SELECT
    variant_id,
    COUNT(DISTINCT user_pseudo_id) AS exposed_users,
    SUM(converted) AS converted_users
  FROM user_outcomes
  GROUP BY variant_id
),
totals AS (
  SELECT SUM(exposed_users) AS total_exposed
  FROM variant_stats
),
srm_calc AS (
  SELECT
    ROUND(
      SUM(
        SAFE_DIVIDE(
          POW(vs.exposed_users - (t.total_exposed * 0.5), 2),
          NULLIF(t.total_exposed * 0.5, 0)
        )
      ),
      4
    ) AS srm_chi_square
  FROM variant_stats vs
  CROSS JOIN totals t
)
SELECT
  vs.variant_id,
  vs.exposed_users,
  vs.converted_users,
  ROUND(SAFE_DIVIDE(vs.converted_users, vs.exposed_users) * 100, 2) AS conversion_rate_pct,
  ROUND(SAFE_DIVIDE(vs.exposed_users, NULLIF(t.total_exposed, 0)) * 100, 2) AS traffic_share_pct,
  sc.srm_chi_square,
  CASE
    WHEN sc.srm_chi_square >= 10.8276 THEN 'SRM crítico (p < 0,001)'
    WHEN sc.srm_chi_square >= 6.6349 THEN 'Alerta SRM (p < 0,01)'
    WHEN sc.srm_chi_square >= 3.8415 THEN 'Atenção SRM (p < 0,05)'
    ELSE 'OK (sem SRM relevante)'
  END AS srm_status
FROM variant_stats vs
CROSS JOIN totals t
CROSS JOIN srm_calc sc
ORDER BY vs.variant_id ASC;`;
}

function buildTelemetryQaQuery({
  tableRef,
  lookbackDays,
  escapedPagePath,
  normalizedEvents,
  conversionEventName,
}) {
  const dateFilter = buildDateFilter(lookbackDays);
  const pageFilter = buildPagePathClause(escapedPagePath);

  const monitoredEvents = [...normalizedEvents];
  const existingNames = new Set(monitoredEvents.map((e) => e.eventName));
  if (monitoredEvents.length === 0) {
    monitoredEvents.push(
      { eventName: 'page_view', funnelStage: 'awareness', primaryParam: 'page_location' },
      { eventName: conversionEventName, funnelStage: 'conversion', primaryParam: 'page_location' },
    );
    existingNames.add('page_view');
    existingNames.add(conversionEventName);
  }

  // Garante inclusão de monitoramento de fricção mesmo quando não houver evento dedicado no plano.
  const hasFriction = monitoredEvents.some((e) => e.funnelStage === 'friction');
  const fallbackFriction = ['form_error', 'checkout_error', 'js_error'];
  if (!hasFriction) {
    for (const frictionName of fallbackFriction) {
      if (!existingNames.has(frictionName)) {
        monitoredEvents.push({
          eventName: frictionName,
          funnelStage: 'friction',
          primaryParam: 'page_location',
        });
        existingNames.add(frictionName);
      }
    }
  }

  const primaryParamCases = monitoredEvents.map(
    (ev) =>
      `      WHEN '${escapeSqlString(ev.eventName)}' THEN '${escapeSqlString(ev.primaryParam || 'page_location')}'`,
  );

  return `-- TupiniRocket | 04 — Monitor Diário de QA de Telemetria (inclui fricção)
WITH tracked_events AS (
  SELECT
    PARSE_DATE('%Y%m%d', event_date) AS event_date,
    event_name,
    user_pseudo_id,
    CASE event_name
${primaryParamCases.join('\n')}
      ELSE 'page_location'
    END AS primary_param_key,
    event_params
  FROM \`${tableRef}\`
  WHERE ${dateFilter}
    AND event_name IN (${sqlStringList(monitoredEvents.map((e) => e.eventName))})${pageFilter}
),
evaluated AS (
  SELECT
    event_date,
    event_name,
    user_pseudo_id,
    (
      SELECT COALESCE(
        NULLIF(value.string_value, ''),
        CAST(value.int_value AS STRING),
        CAST(value.float_value AS STRING),
        CAST(value.double_value AS STRING)
      )
      FROM UNNEST(event_params)
      WHERE key = primary_param_key
      LIMIT 1
    ) AS primary_param_value
  FROM tracked_events
)
SELECT
  event_date,
  event_name,
  COUNT(*) AS total_events,
  COUNT(DISTINCT user_pseudo_id) AS distinct_users,
  ROUND(
    SAFE_DIVIDE(
      COUNTIF(primary_param_value IS NULL OR primary_param_value = ''),
      COUNT(*)
    ) * 100,
    2
  ) AS missing_primary_param_pct
FROM evaluated
GROUP BY event_date, event_name
ORDER BY event_date DESC, total_events DESC;`;
}

/**
 * Gera um pacote completo de 4 queries BigQuery Standard SQL (GA4 Export)
 * alinhadas ao plano de mensuração e ao experiment_id do módulo Split-Test.
 */
export function buildBigQuerySqlPack({
  projectName = '',
  gcpProjectId = '',
  datasetId = '',
  propertyId = '',
  pagePath = '',
  lookbackDays = 30,
  events = [],
  experiment,
  experiments = [],
} = {}) {
  const warnings = [];
  const safeProjectName =
    typeof projectName === 'string' && projectName.trim()
      ? cleanCommentText(projectName, 120)
      : 'Projeto';

  const safeGcpProjectId = sanitizeBigQueryIdent(
    gcpProjectId,
    DEFAULT_GCP_PROJECT_ID,
    'project',
  );
  if (!gcpProjectId || !String(gcpProjectId).trim()) {
    warnings.push(
      `Projeto GCP não informado; foi usado o placeholder "${DEFAULT_GCP_PROJECT_ID}". Substitua pelo ID real do seu projeto no BigQuery.`,
    );
  } else if (
    safeGcpProjectId === DEFAULT_GCP_PROJECT_ID &&
    String(gcpProjectId).trim().toLowerCase() !== DEFAULT_GCP_PROJECT_ID
  ) {
    warnings.push(
      `O ID de projeto GCP informado era inválido ou continha caracteres não permitidos; foi aplicado "${DEFAULT_GCP_PROJECT_ID}".`,
    );
  }

  const propertyDigits = String(propertyId || '').replace(/\D/g, '');
  const fallbackDatasetFromProperty =
    propertyDigits.length >= 3
      ? sanitizeBigQueryIdent(
          `analytics_${propertyDigits}`,
          DEFAULT_DATASET_ID,
          'dataset',
        )
      : DEFAULT_DATASET_ID;

  const explicitDataset = sanitizeBigQueryIdent(datasetId, '', 'dataset');
  const safeDatasetId = explicitDataset || fallbackDatasetFromProperty;
  if (!explicitDataset) {
    if (datasetId && String(datasetId).trim()) {
      warnings.push(
        `O datasetId informado era inválido ou continha caracteres não permitidos; foi usado "${safeDatasetId}".`,
      );
    } else if (safeDatasetId === DEFAULT_DATASET_ID) {
      warnings.push(
        `Dataset do GA4 não informado; foi usado o placeholder "${DEFAULT_DATASET_ID}".`,
      );
    } else {
      warnings.push(
        `Dataset inferido automaticamente a partir da propriedade GA4: "${safeDatasetId}". Confirme o nome exato no BigQuery.`,
      );
    }
  }

  const safeLookbackDays = clampLookbackDays(lookbackDays, warnings);
  const tableRef = `${safeGcpProjectId}.${safeDatasetId}.events_*`;

  const cleanPagePath =
    typeof pagePath === 'string'
      ? pagePath
          .replace(/[\u0000-\u001f\u007f]/g, '')
          .trim()
          .slice(0, 200)
      : '';
  const escapedPagePath =
    cleanPagePath && cleanPagePath !== '/' ? escapeSqlString(cleanPagePath) : '';

  const experimentObj =
    experiment && typeof experiment === 'object'
      ? experiment
      : Array.isArray(experiments) &&
          experiments[0] &&
          typeof experiments[0] === 'object'
        ? experiments[0]
        : {};
  const experimentId = buildExperimentKey(experimentObj);

  const safeEventsInput = Array.isArray(events) ? events : [];
  const seenEvents = new Set();
  const normalizedEvents = [];
  const uniqueParamMap = new Map();

  for (let i = 0; i < safeEventsInput.length; i += 1) {
    const rawEv = safeEventsInput[i];
    if (!rawEv || typeof rawEv !== 'object') continue;
    const rawName = typeof rawEv.eventName === 'string' ? rawEv.eventName : '';
    const eventName = sanitizeBigQueryIdent(rawName, '', 'event');

    if (!eventName) {
      if (rawName.trim()) {
        warnings.push(
          `Evento "${cleanCommentText(rawName, 60)}" ignorado no SQL por não seguir o identificador seguro do GA4/BigQuery.`,
        );
      }
      continue;
    }

    if (seenEvents.has(eventName)) continue;
    seenEvents.add(eventName);

    const funnelStage = VALID_STAGES.has(rawEv.funnelStage)
      ? rawEv.funnelStage
      : 'consideration';

    const rawParams = extractRawParameters(rawEv, eventName, warnings);
    let primaryParam = '';

    for (const rawParam of rawParams) {
      const paramNameRaw =
        typeof rawParam === 'string'
          ? rawParam
          : typeof rawParam?.name === 'string'
            ? rawParam.name
            : '';
      const paramName = sanitizeBigQueryIdent(paramNameRaw, '', 'event');
      if (!paramName) {
        if (paramNameRaw.trim()) {
          warnings.push(
            `Parâmetro "${cleanCommentText(paramNameRaw, 60)}" do evento "${eventName}" ignorado por identificador inválido.`,
          );
        }
        continue;
      }

      const paramType =
        rawParam &&
        typeof rawParam === 'object' &&
        VALID_PARAM_TYPES.has(rawParam.type)
          ? rawParam.type
          : 'string';

      if (!primaryParam) {
        primaryParam = paramName;
      }
      if (!uniqueParamMap.has(paramName)) {
        uniqueParamMap.set(paramName, { name: paramName, type: paramType });
      }
    }

    normalizedEvents.push({
      eventName,
      funnelStage,
      primaryParam: primaryParam || 'page_location',
    });
  }

  if (normalizedEvents.length === 0) {
    warnings.push(
      'Nenhum evento válido foi encontrado no plano de mensuração; foram aplicados eventos padrão do GA4 como referência nas queries.',
    );
  }

  const conversionCandidate = normalizedEvents.find(
    (ev) => ev.funnelStage === 'conversion',
  );
  const hasGenerateLead = normalizedEvents.some(
    (ev) => ev.eventName === DEFAULT_CONVERSION_EVENT,
  );
  const conversionEventName = conversionCandidate
    ? conversionCandidate.eventName
    : DEFAULT_CONVERSION_EVENT;

  if (!conversionCandidate && !hasGenerateLead) {
    warnings.push(
      `Nenhum evento de etapa "conversion" foi definido no plano; "${DEFAULT_CONVERSION_EVENT}" foi usado como fallback na query A/B.`,
    );
  }

  const uniqueParams = [...uniqueParamMap.values()];

  const queries = [
    {
      id: 'funnel_sessions',
      title: 'Funil por Sessão',
      filename: '01-funil-sessoes.sql',
      description:
        'Consolida sessões e usuários únicos por etapa (Descoberta -> Consideração -> Conversão) com taxa de avanço e drop-off.',
      highlights: [
        'Sessão única calculada com user_pseudo_id + ga_session_id.',
        `Janela dinâmica de ${safeLookbackDays} dia(s) via _TABLE_SUFFIX.`,
        'Calcula step_conversion_pct e drop_off_pct automaticamente.',
      ],
      sql: buildFunnelQuery({
        tableRef,
        lookbackDays: safeLookbackDays,
        escapedPagePath,
        normalizedEvents,
        conversionEventName,
      }),
    },
    {
      id: 'events_flat_unnest',
      title: 'Tabela Flat UNNEST',
      filename: '02-eventos-flat-unnest.sql',
      description:
        'Transforma os event_params aninhados do GA4 em colunas tipadas prontas para Looker Studio, dbt ou Power BI.',
      highlights: [
        `${uniqueParams.length} parâmetro(s) customizado(s) extraído(s) com tipagem (string, number e boolean).`,
        'Inclui page_location, device.category, traffic_source.source e medium.',
        'Alias com prefixo param_ para evitar conflito com palavras reservadas do SQL.',
      ],
      sql: buildFlatUnnestQuery({
        tableRef,
        lookbackDays: safeLookbackDays,
        escapedPagePath,
        normalizedEvents,
        uniqueParams,
      }),
    },
    {
      id: 'ab_experiment_results',
      title: 'Resultados A/B + SRM',
      filename: '03-resultados-ab-srm.sql',
      description:
        'Cruza exposições de experiment_impression com a conversão principal garantindo atribuição pós-exposição e checagem de SRM.',
      highlights: [
        `Alinhado exatamente ao experiment_id "${experimentId}" gerado no Split-Test.`,
        `Exige conversion_ts >= exposure_ts para "${conversionEventName}" (evita contaminação pré-exposição).`,
        'Calcula srm_chi_square (Qui-quadrado de Pearson 50/50) e status em SQL.',
      ],
      sql: buildAbExperimentQuery({
        tableRef,
        lookbackDays: safeLookbackDays,
        experimentId,
        conversionEventName,
      }),
    },
    {
      id: 'telemetry_qa_health',
      title: 'QA de Telemetria',
      filename: '04-qa-telemetria.sql',
      description:
        'Monitora diariamente o volume de eventos planejados e sinais de fricção, alertando ausência do parâmetro principal.',
      highlights: [
        'Agrupamento diário por event_date e event_name.',
        'Calcula missing_primary_param_pct considerando string, int, float e double.',
        'Inclui monitoramento de eventos de fricção/erro para diagnóstico rápido.',
      ],
      sql: buildTelemetryQaQuery({
        tableRef,
        lookbackDays: safeLookbackDays,
        escapedPagePath,
        normalizedEvents,
        conversionEventName,
      }),
    },
  ];

  const header = [
    '/*',
    ` * TupiniRocket — Pacote BigQuery Standard SQL (GA4 Export)`,
    ` * Projeto: ${safeProjectName}`,
    ` * Tabela: \`${tableRef}\``,
    ` * Janela: últimos ${safeLookbackDays} dia(s)`,
    ` * Experimento (experiment_id): ${experimentId}`,
    ` * Evento de conversão: ${conversionEventName}`,
    ` * Eventos planejados: ${normalizedEvents.length} | Parâmetros únicos: ${uniqueParams.length}`,
    ` * Gerado em: ${new Date().toISOString()}`,
    ' */',
  ].join('\n');

  const combinedSql = [
    header,
    ...queries.map(
      (q, index) =>
        `\n-- =====================================================================\n-- ${index + 1}. ${q.title} (${q.filename})\n-- =====================================================================\n${q.sql}`,
    ),
  ].join('\n');

  return {
    bundleFilename: `bigquery-ga4-${slugify(safeProjectName)}.sql`,
    tableRef,
    lookbackDays: safeLookbackDays,
    experimentId,
    conversionEventName,
    eventCount: normalizedEvents.length,
    parameterCount: uniqueParams.length,
    queries,
    combinedSql,
    warnings,
  };
}
