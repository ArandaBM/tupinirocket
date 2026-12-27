import { erfc } from './stats.js';

const GA4_TIMEOUT_MS = 10000;
const PROPERTY_ID_REGEX = /^\d{4,15}$/;
const EVENT_NAME_REGEX = /^[a-z][a-z0-9_]{1,39}$/;

const DEFAULT_CONVERSION_BY_GOAL = {
  checkout: 'purchase',
  saas_trial: 'sign_up',
  demo_booking: 'demo_booked',
  leads: 'generate_lead',
  engagement: 'newsletter_signup',
};

const GOAL_BASELINE_CR = {
  checkout: 0.022,
  saas_trial: 0.036,
  demo_booking: 0.027,
  leads: 0.044,
  engagement: 0.086,
};

const CUSTOM_DIMENSION_SETUP_INSTRUCTIONS = [
  'Acesse o Google Analytics 4 e abra Admin (ícone de engrenagem no canto inferior esquerdo).',
  'Em Exibição de dados, clique em Definições personalizadas e selecione Criar dimensão personalizada.',
  'Crie a dimensão "Experiment ID" com escopo "Evento" e parâmetro do evento exatamente igual a "experiment_id".',
  'Crie a dimensão "Variant ID" com escopo "Evento" e parâmetro do evento exatamente igual a "variant_id".',
  'Confirme se o disparo do evento "experiment_impression" e do evento de conversão enviam os parâmetros experiment_id e variant_id.',
  'Aguarde de 24 a 48 horas após o registro para o GA4 processar e disponibilizar os dados na API.',
];

class Ga4ExperimentsError extends Error {
  constructor(message, code = 'GA4_EXPERIMENTS_ERROR', status = 400) {
    super(message);
    this.name = 'Ga4ExperimentsError';
    this.code = code;
    this.status = status;
  }
}

function round(value, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function roundPValue(value) {
  if (!Number.isFinite(value)) return 1;
  const clamped = Math.min(1, Math.max(0, value));
  if (clamped === 0 || clamped >= 1e-4) {
    return round(clamped, 4);
  }
  return Number(clamped.toPrecision(4));
}

function hashSeed(input) {
  let hash = 2166136261;
  const str = String(input || 'tupinirocket-experiments');
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createMulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizePagePath(pagePath) {
  if (typeof pagePath !== 'string' || !pagePath.trim()) {
    return '/';
  }
  const clean = pagePath.trim().split('?')[0].split('#')[0];
  return clean.startsWith('/') ? clean : `/${clean}`;
}

function sanitizeEventName(rawEvent, fallback = 'generate_lead') {
  const clean = typeof rawEvent === 'string' ? rawEvent.trim().toLowerCase() : '';
  return EVENT_NAME_REGEX.test(clean) ? clean : fallback;
}

function sanitizeExperimentKey(rawKey) {
  const clean = typeof rawKey === 'string' ? rawKey.trim() : '';
  return clean ? clean.slice(0, 80) : '';
}

function sanitizeErrorDetail(rawText, token) {
  if (!rawText) return '';
  let text = String(rawText);
  if (token) {
    text = text.split(token).join('[REDIGIDO]');
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 220);
}

function computeProportionPValue(countA, totalA, countB, totalB) {
  if (totalA <= 0 || totalB <= 0) return 1;
  const pA = Math.min(1, Math.max(0, countA / totalA));
  const pB = Math.min(1, Math.max(0, countB / totalB));
  const pPool = (countA + countB) / (totalA + totalB);
  const se = Math.sqrt(pPool * (1 - pPool) * (1 / totalA + 1 / totalB));
  if (se <= 0) return 1;
  const z = Math.abs(pB - pA) / se;
  return roundPValue(erfc(z / Math.SQRT2));
}

function computeContinuousApproxPValue(meanA, nA, meanB, nB, cv = 0.85) {
  if (nA <= 0 || nB <= 0) return 1;
  const sdA = Math.max(0.01, Math.abs(meanA) * cv);
  const sdB = Math.max(0.01, Math.abs(meanB) * cv);
  const se = Math.sqrt((sdA * sdA) / nA + (sdB * sdB) / nB);
  if (se <= 0) return 1;
  const z = Math.abs(meanB - meanA) / se;
  return roundPValue(erfc(z / Math.SQRT2));
}

function isControlVariantId(variantId) {
  const clean = String(variantId || '').trim().toLowerCase();
  return clean === 'a' || clean === '0' || clean === 'control' || clean === 'controle';
}

function formatVariantLabel(variantId, index) {
  const clean = String(variantId || '').trim();
  const lower = clean.toLowerCase();
  if (isControlVariantId(clean) || (index === 0 && !/^[bcde]$/i.test(clean))) {
    return lower === 'a' || lower === 'control' || lower === 'controle'
      ? 'Controle (A)'
      : `Controle (${clean || 'A'})`;
  }
  if (/^[a-z]$/i.test(clean)) {
    return `Variante ${clean.toUpperCase()}`;
  }
  return `Variante ${clean}`;
}

function getMetricNum(row, index) {
  const raw = row?.metricValues?.[index]?.value;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getDimValue(row, index) {
  return String(row?.dimensionValues?.[index]?.value || '').trim();
}

function isMissingCustomDimensionError(status, apiMessage) {
  if (status !== 400) return false;
  const msg = String(apiMessage || '');
  if (!msg) return false;
  const mentionsExperimentDim =
    /customEvent:(experiment_id|variant_id)/i.test(msg) ||
    /\b(experiment_id|variant_id)\b/i.test(msg);
  const mentionsInvalidDimension =
    /not a valid dimension|unknown dimension|invalid dimension|invalid field|is invalid|not found|not available|does not exist|not registered|did you mean|custom dimension/i.test(
      msg,
    );
  return mentionsExperimentDim && mentionsInvalidDimension;
}

function buildMissingDimensionsResponse(propertyId, experimentKey, conversionEvent) {
  return {
    source: 'ga4_dimensions_missing',
    propertyId,
    experimentKey: experimentKey || 'todos',
    conversionEvent,
    dateRangeLabel: 'Últimos 30 dias (GA4 ao vivo)',
    arms: [],
    control: { visitors: 0, conversions: 0 },
    variant: { visitors: 0, conversions: 0 },
    guardrails: [],
    setupInstructions: [...CUSTOM_DIMENSION_SETUP_INSTRUCTIONS],
    note: `As dimensões personalizadas "customEvent:experiment_id" e/ou "customEvent:variant_id" ainda não existem na propriedade GA4 ${propertyId}. Cadastre-as em Admin → Definições personalizadas seguindo as instruções abaixo.`,
  };
}

function buildDimensionFilter({ experimentKey, pagePath, eventNames }) {
  const expressions = [];

  if (Array.isArray(eventNames) && eventNames.length > 0) {
    expressions.push({
      filter: {
        fieldName: 'eventName',
        inListFilter: {
          values: eventNames,
          caseSensitive: true,
        },
      },
    });
  }

  if (experimentKey) {
    expressions.push({
      filter: {
        fieldName: 'customEvent:experiment_id',
        stringFilter: {
          matchType: 'EXACT',
          value: experimentKey,
          caseSensitive: true,
        },
      },
    });
  }

  if (pagePath && pagePath !== '/') {
    expressions.push({
      filter: {
        fieldName: 'pagePath',
        stringFilter: {
          matchType: 'CONTAINS',
          value: pagePath,
          caseSensitive: false,
        },
      },
    });
  }

  if (expressions.length === 0) return undefined;
  if (expressions.length === 1) return expressions[0];
  return { andGroup: { expressions } };
}

async function runGa4DataReport(propertyId, accessToken, body) {
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  let response;

  try {
    response = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(GA4_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Ga4ExperimentsError(
        'Tempo limite de 10 segundos excedido ao consultar resultados de experimentos no GA4.',
        'GA4_EXPERIMENTS_TIMEOUT',
        504,
      );
    }
    throw new Ga4ExperimentsError(
      'Falha de rede ao consultar resultados de experimentos no Google Analytics Data API.',
      'GA4_EXPERIMENTS_NETWORK_ERROR',
      502,
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    let apiMessage = '';
    try {
      const parsed = JSON.parse(errText);
      apiMessage = parsed?.error?.message || '';
    } catch {
      apiMessage = '';
    }

    if (isMissingCustomDimensionError(response.status, apiMessage)) {
      const missingErr = new Ga4ExperimentsError(
        'Dimensões personalizadas experiment_id ou variant_id ausentes no GA4.',
        'GA4_DIMENSIONS_MISSING',
        400,
      );
      missingErr.isMissingDimensions = true;
      throw missingErr;
    }

    if (response.status === 401) {
      throw new Ga4ExperimentsError(
        'Token OAuth do GA4 inválido ou expirado. Gere um novo token com escopo analytics.readonly.',
        'GA4_EXPERIMENTS_UNAUTHORIZED',
        401,
      );
    }
    if (response.status === 403) {
      throw new Ga4ExperimentsError(
        'Sem permissão para ler experimentos nesta propriedade GA4. Verifique o acesso de Leitor.',
        'GA4_EXPERIMENTS_FORBIDDEN',
        403,
      );
    }
    if (response.status === 404) {
      throw new Ga4ExperimentsError(
        `Propriedade GA4 ${propertyId} não encontrada. Confirme o ID numérico.`,
        'GA4_EXPERIMENTS_NOT_FOUND',
        404,
      );
    }

    const detail = sanitizeErrorDetail(apiMessage, accessToken);
    const suffix = detail ? ` (${detail})` : '';
    throw new Ga4ExperimentsError(
      `O GA4 retornou erro HTTP ${response.status} ao consultar experimentos${suffix}.`,
      'GA4_EXPERIMENTS_API_ERROR',
      response.status >= 400 && response.status < 500 ? 400 : 502,
    );
  }

  try {
    return await response.json();
  } catch {
    throw new Ga4ExperimentsError(
      'Resposta inválida recebida do Google Analytics Data API ao consultar experimentos.',
      'GA4_EXPERIMENTS_INVALID_RESPONSE',
      502,
    );
  }
}

function buildGuardrailsFromGa4Rows(guardrailData, controlVariantId, variantVariantId) {
  const rows = Array.isArray(guardrailData?.rows) ? guardrailData.rows : [];
  if (!controlVariantId || !variantVariantId || rows.length === 0) {
    return [];
  }

  const byVariant = new Map();
  for (const row of rows) {
    const vid = getDimValue(row, 0);
    if (!vid || vid === '(not set)') continue;
    byVariant.set(vid, {
      bounceRate: Math.min(1, Math.max(0, getMetricNum(row, 0))),
      engagementRate: Math.min(1, Math.max(0, getMetricNum(row, 1))),
      totalEngagementDuration: Math.max(0, getMetricNum(row, 2)),
      totalUsers: Math.max(0, Math.round(getMetricNum(row, 3))),
    });
  }

  const ctrl = byVariant.get(controlVariantId);
  const vari = byVariant.get(variantVariantId);
  if (!ctrl || !vari || ctrl.totalUsers === 0 || vari.totalUsers === 0) {
    return [];
  }

  const ctrlBounceUsers = Math.round(ctrl.bounceRate * ctrl.totalUsers);
  const variBounceUsers = Math.round(vari.bounceRate * vari.totalUsers);
  const ctrlEngageUsers = Math.round(ctrl.engagementRate * ctrl.totalUsers);
  const variEngageUsers = Math.round(vari.engagementRate * vari.totalUsers);
  const ctrlAvgSec = ctrl.totalEngagementDuration / ctrl.totalUsers;
  const variAvgSec = vari.totalEngagementDuration / vari.totalUsers;

  return [
    {
      id: 'bounce_rate',
      name: 'Taxa de Rejeição',
      unit: '%',
      direction: 'lower_is_better',
      controlValue: round(ctrl.bounceRate * 100, 1),
      variantValue: round(vari.bounceRate * 100, 1),
      pValue: computeProportionPValue(ctrlBounceUsers, ctrl.totalUsers, variBounceUsers, vari.totalUsers),
      maxAllowedDegradationPct: 5,
    },
    {
      id: 'engagement_rate',
      name: 'Taxa de Engajamento',
      unit: '%',
      direction: 'higher_is_better',
      controlValue: round(ctrl.engagementRate * 100, 1),
      variantValue: round(vari.engagementRate * 100, 1),
      pValue: computeProportionPValue(ctrlEngageUsers, ctrl.totalUsers, variEngageUsers, vari.totalUsers),
      maxAllowedDegradationPct: 5,
    },
    {
      id: 'avg_engagement_time',
      name: 'Tempo Médio de Engajamento',
      unit: 's',
      direction: 'higher_is_better',
      controlValue: round(ctrlAvgSec, 1),
      variantValue: round(variAvgSec, 1),
      pValue: computeContinuousApproxPValue(ctrlAvgSec, ctrl.totalUsers, variAvgSec, vari.totalUsers),
      maxAllowedDegradationPct: 10,
    },
  ];
}

function appendGuardrailEventMetric(guardrails, eventData, controlArm, variantArm, sanitizedEvents) {
  if (!eventData?.rows?.length || !controlArm || !variantArm || sanitizedEvents.length === 0) {
    return guardrails;
  }
  if (guardrails.length >= 4) {
    return guardrails;
  }

  const usersByVariantEvent = new Map();
  for (const row of eventData.rows) {
    const vid = getDimValue(row, 0);
    const evName = getDimValue(row, 1);
    if (!vid || !evName) continue;
    usersByVariantEvent.set(`${vid}::${evName}`, Math.max(0, Math.round(getMetricNum(row, 0))));
  }

  const result = [...guardrails];
  for (const evName of sanitizedEvents) {
    if (result.length >= 4) break;
    const ctrlUsers = Math.min(controlArm.visitors, usersByVariantEvent.get(`${controlArm.variantId}::${evName}`) || 0);
    const variUsers = Math.min(variantArm.visitors, usersByVariantEvent.get(`${variantArm.variantId}::${evName}`) || 0);
    if (ctrlUsers === 0 && variUsers === 0) continue;

    const isNegativeSignal = /(error|erro|fail|cancel|refund|churn|bounce|abandon)/i.test(evName);
    const ctrlPct = controlArm.visitors > 0 ? round((ctrlUsers / controlArm.visitors) * 100, 2) : 0;
    const variPct = variantArm.visitors > 0 ? round((variUsers / variantArm.visitors) * 100, 2) : 0;

    result.push({
      id: evName,
      name: `Taxa de ${evName}`,
      unit: '%',
      direction: isNegativeSignal ? 'lower_is_better' : 'higher_is_better',
      controlValue: ctrlPct,
      variantValue: variPct,
      pValue: computeProportionPValue(ctrlUsers, controlArm.visitors, variUsers, variantArm.visitors),
      maxAllowedDegradationPct: 10,
    });
  }

  return result;
}

/**
 * Gera resultados determinísticos de experimento A/B (ou A/B/C) em modo sandbox.
 */
export function buildSandboxExperimentResults({
  experimentKey = 'exp_hero_cta',
  conversionEvent,
  goal = 'leads',
  pagePath = '/',
} = {}) {
  const safeGoal = DEFAULT_CONVERSION_BY_GOAL[goal] ? goal : 'leads';
  const safeExperimentKey = sanitizeExperimentKey(experimentKey) || 'exp_hero_cta';
  const safeConversionEvent = sanitizeEventName(
    conversionEvent,
    DEFAULT_CONVERSION_BY_GOAL[safeGoal],
  );
  const safePath = normalizePagePath(pagePath);

  const rng = createMulberry32(
    hashSeed(`${safeExperimentKey}|${safeConversionEvent}|${safeGoal}|${safePath}`),
  );

  const baseVisitors = 2200 + Math.round(rng() * 3400);
  const baseCr = (GOAL_BASELINE_CR[safeGoal] || 0.04) * (0.9 + rng() * 0.2);

  const includeVariantC =
    /(multi|abc|tri|3_arms|variant_c|variante_c)/i.test(safeExperimentKey) || rng() > 0.68;

  const ctrlVisitors = baseVisitors;
  const ctrlConversions = Math.max(
    1,
    Math.min(ctrlVisitors, Math.round(ctrlVisitors * baseCr)),
  );

  const jitterB = 0.985 + rng() * 0.03;
  const liftB = 0.04 + rng() * 0.22; // +4% a +26% para demonstrar cenários realistas
  const varBVisitors = Math.round(baseVisitors * jitterB);
  const varBConversions = Math.max(
    1,
    Math.min(varBVisitors, Math.round(varBVisitors * baseCr * (1 + liftB))),
  );

  const arms = [
    {
      variantId: 'A',
      label: 'Controle (A)',
      visitors: ctrlVisitors,
      conversions: ctrlConversions,
      conversionRatePct: round((ctrlConversions / ctrlVisitors) * 100, 2),
    },
    {
      variantId: 'B',
      label: 'Variante B',
      visitors: varBVisitors,
      conversions: varBConversions,
      conversionRatePct: round((varBConversions / varBVisitors) * 100, 2),
    },
  ];

  if (includeVariantC) {
    const jitterC = 0.98 + rng() * 0.04;
    const liftC = -0.06 + rng() * 0.22;
    const varCVisitors = Math.round(baseVisitors * jitterC);
    const varCConversions = Math.max(
      1,
      Math.min(varCVisitors, Math.round(varCVisitors * baseCr * (1 + liftC))),
    );
    arms.push({
      variantId: 'C',
      label: 'Variante C',
      visitors: varCVisitors,
      conversions: varCConversions,
      conversionRatePct: round((varCConversions / varCVisitors) * 100, 2),
    });
  }

  const ctrlEngageRate = Math.min(0.88, Math.max(0.38, 0.56 + (rng() - 0.5) * 0.14));
  const engageDelta = (rng() - 0.35) * 0.045;
  const variEngageRate = Math.min(0.92, Math.max(0.34, ctrlEngageRate + engageDelta));
  const ctrlBounceRate = 1 - ctrlEngageRate;
  const variBounceRate = 1 - variEngageRate;

  const ctrlEngageUsers = Math.round(ctrlEngageRate * ctrlVisitors);
  const variEngageUsers = Math.round(variEngageRate * varBVisitors);
  const ctrlBounceUsers = ctrlVisitors - ctrlEngageUsers;
  const variBounceUsers = varBVisitors - variEngageUsers;

  const ctrlAvgSec = round(92 + rng() * 58, 1);
  const variAvgSec = round(Math.max(30, ctrlAvgSec * (0.94 + rng() * 0.14)), 1);

  const guardrails = [
    {
      id: 'bounce_rate',
      name: 'Taxa de Rejeição',
      unit: '%',
      direction: 'lower_is_better',
      controlValue: round(ctrlBounceRate * 100, 1),
      variantValue: round(variBounceRate * 100, 1),
      pValue: computeProportionPValue(ctrlBounceUsers, ctrlVisitors, variBounceUsers, varBVisitors),
      maxAllowedDegradationPct: 5,
    },
    {
      id: 'engagement_rate',
      name: 'Taxa de Engajamento',
      unit: '%',
      direction: 'higher_is_better',
      controlValue: round(ctrlEngageRate * 100, 1),
      variantValue: round(variEngageRate * 100, 1),
      pValue: computeProportionPValue(ctrlEngageUsers, ctrlVisitors, variEngageUsers, varBVisitors),
      maxAllowedDegradationPct: 5,
    },
    {
      id: 'avg_engagement_time',
      name: 'Tempo Médio de Engajamento',
      unit: 's',
      direction: 'higher_is_better',
      controlValue: ctrlAvgSec,
      variantValue: variAvgSec,
      pValue: computeContinuousApproxPValue(ctrlAvgSec, ctrlVisitors, variAvgSec, varBVisitors),
      maxAllowedDegradationPct: 10,
    },
  ];

  return {
    source: 'sandbox_demo',
    propertyId: 'sandbox-demo',
    experimentKey: safeExperimentKey,
    conversionEvent: safeConversionEvent,
    dateRangeLabel: 'Últimos 30 dias (Sandbox simulado)',
    arms,
    control: {
      visitors: ctrlVisitors,
      conversions: ctrlConversions,
    },
    variant: {
      visitors: varBVisitors,
      conversions: varBConversions,
    },
    guardrails,
    note: `Resultados simulados para "${safeExperimentKey}" (${safeConversionEvent}) no ambiente sandbox. Conecte Property ID e token OAuth do GA4 para leitura real por experiment_id e variant_id.`,
  };
}

/**
 * Consulta resultados reais de um experimento A/B no GA4 Data API v1beta.
 * Degrada sem erro 500 para source: 'ga4_dimensions_missing' se as dimensões customizadas não existirem.
 */
export async function fetchGa4ExperimentResults({
  propertyId,
  accessToken,
  experimentKey,
  conversionEvent,
  pagePath = '/',
  guardrailEvents,
} = {}) {
  const cleanPropertyId = String(propertyId || '').trim();
  const cleanToken = String(accessToken || '').trim();
  const safeExperimentKey = sanitizeExperimentKey(experimentKey);
  const safeConversionEvent = sanitizeEventName(conversionEvent, 'generate_lead');
  const safePath = normalizePagePath(pagePath);

  if (!cleanPropertyId || !cleanToken) {
    return buildSandboxExperimentResults({
      experimentKey: safeExperimentKey || 'exp_hero_cta',
      conversionEvent: safeConversionEvent,
      pagePath: safePath,
    });
  }

  if (!PROPERTY_ID_REGEX.test(cleanPropertyId)) {
    throw new Ga4ExperimentsError(
      'Property ID do GA4 inválido. Use apenas números (4 a 15 dígitos), sem o prefixo "properties/".',
      'INVALID_PROPERTY_ID',
      400,
    );
  }

  if (/[\r\n]/.test(cleanToken)) {
    throw new Ga4ExperimentsError(
      'Formato de token OAuth inválido. Remova quebras de linha e tente novamente.',
      'GA4_EXPERIMENTS_INVALID_TOKEN',
      400,
    );
  }

  const primaryFilter = buildDimensionFilter({
    experimentKey: safeExperimentKey,
    pagePath: safePath,
    eventNames: Array.from(new Set(['experiment_impression', safeConversionEvent])),
  });

  const guardrailFilter = buildDimensionFilter({
    experimentKey: safeExperimentKey,
    pagePath: safePath,
    eventNames: [],
  });

  const sanitizedGuardrailEvents = Array.isArray(guardrailEvents)
    ? Array.from(
        new Set(
          guardrailEvents
            .map((ev) => (typeof ev === 'string' ? ev.trim().toLowerCase() : ''))
            .filter((ev) => EVENT_NAME_REGEX.test(ev)),
        ),
      ).slice(0, 3)
    : [];

  let primaryData;
  let guardrailData;
  let guardrailEventsData = null;

  try {
    const guardrailPromise = runGa4DataReport(cleanPropertyId, cleanToken, {
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'customEvent:variant_id' }],
      metrics: [
        { name: 'bounceRate' },
        { name: 'engagementRate' },
        { name: 'userEngagementDuration' },
        { name: 'totalUsers' },
      ],
      limit: 20,
      ...(guardrailFilter ? { dimensionFilter: guardrailFilter } : {}),
    }).catch(() => null);

    const guardrailEventsPromise =
      sanitizedGuardrailEvents.length > 0
        ? runGa4DataReport(cleanPropertyId, cleanToken, {
            dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
            dimensions: [{ name: 'customEvent:variant_id' }, { name: 'eventName' }],
            metrics: [{ name: 'totalUsers' }],
            limit: 50,
            dimensionFilter: buildDimensionFilter({
              experimentKey: safeExperimentKey,
              pagePath: safePath,
              eventNames: sanitizedGuardrailEvents,
            }),
          }).catch(() => null)
        : Promise.resolve(null);

    [primaryData, guardrailData, guardrailEventsData] = await Promise.all([
      runGa4DataReport(cleanPropertyId, cleanToken, {
        dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
        dimensions: [
          { name: 'customEvent:experiment_id' },
          { name: 'customEvent:variant_id' },
          { name: 'eventName' },
        ],
        metrics: [{ name: 'totalUsers' }, { name: 'eventCount' }],
        limit: 100,
        ...(primaryFilter ? { dimensionFilter: primaryFilter } : {}),
      }),
      guardrailPromise,
      guardrailEventsPromise,
    ]);
  } catch (err) {
    if (err?.isMissingDimensions || err?.code === 'GA4_DIMENSIONS_MISSING') {
      return buildMissingDimensionsResponse(
        cleanPropertyId,
        safeExperimentKey,
        safeConversionEvent,
      );
    }
    throw err;
  }

  const armMap = new Map();
  let detectedExperimentKey = safeExperimentKey;

  for (const row of primaryData?.rows || []) {
    const expId = getDimValue(row, 0);
    const variantId = getDimValue(row, 1);
    const eventName = getDimValue(row, 2);
    const totalUsers = Math.max(0, Math.round(getMetricNum(row, 0)));

    if (!variantId || variantId === '(not set)') continue;
    if (!detectedExperimentKey && expId && expId !== '(not set)') {
      detectedExperimentKey = expId;
    }

    if (!armMap.has(variantId)) {
      armMap.set(variantId, {
        variantId,
        visitors: 0,
        conversions: 0,
      });
    }

    const entry = armMap.get(variantId);
    if (eventName === 'experiment_impression') {
      entry.visitors += totalUsers;
    } else if (eventName === safeConversionEvent) {
      entry.conversions += totalUsers;
    }
  }

  const sortedRawArms = Array.from(armMap.values()).sort((a, b) => {
    const aCtrl = isControlVariantId(a.variantId) ? 0 : 1;
    const bCtrl = isControlVariantId(b.variantId) ? 0 : 1;
    if (aCtrl !== bCtrl) return aCtrl - bCtrl;
    return a.variantId.localeCompare(b.variantId);
  });

  const arms = sortedRawArms.map((item, idx) => {
    const visitors = Math.max(item.visitors, item.conversions);
    const conversions = Math.min(visitors, item.conversions);
    return {
      variantId: item.variantId,
      label: formatVariantLabel(item.variantId, idx),
      visitors,
      conversions,
      conversionRatePct: visitors > 0 ? round((conversions / visitors) * 100, 2) : 0,
    };
  });

  const controlArm = arms[0] || null;
  const variantArm = arms[1] || null;

  let guardrails = buildGuardrailsFromGa4Rows(
    guardrailData,
    controlArm?.variantId || '',
    variantArm?.variantId || '',
  );
  guardrails = appendGuardrailEventMetric(
    guardrails,
    guardrailEventsData,
    controlArm,
    variantArm,
    sanitizedGuardrailEvents,
  );

  const finalExperimentKey = detectedExperimentKey || 'todos';
  const note =
    arms.length === 0
      ? `Nenhuma exposição ("experiment_impression") ou conversão ("${safeConversionEvent}") encontrada nos últimos 30 dias para o experimento "${finalExperimentKey}" na propriedade ${cleanPropertyId}.`
      : `Leitura ao vivo concluída na propriedade ${cleanPropertyId}: ${arms.length} braço(s) encontrado(s) para "${finalExperimentKey}" (conversão: ${safeConversionEvent}).`;

  return {
    source: 'ga4_live',
    propertyId: cleanPropertyId,
    experimentKey: finalExperimentKey,
    conversionEvent: safeConversionEvent,
    dateRangeLabel: 'Últimos 30 dias (GA4 ao vivo)',
    arms,
    control: {
      visitors: controlArm ? controlArm.visitors : 0,
      conversions: controlArm ? controlArm.conversions : 0,
    },
    variant: {
      visitors: variantArm ? variantArm.visitors : 0,
      conversions: variantArm ? variantArm.conversions : 0,
    },
    guardrails,
    note,
  };
}
