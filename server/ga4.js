const GA4_TIMEOUT_MS = 10000;
const PROPERTY_ID_REGEX = /^\d{4,15}$/;

class Ga4Error extends Error {
  constructor(message, code = 'GA4_ERROR', status = 400) {
    super(message);
    this.name = 'Ga4Error';
    this.code = code;
    this.status = status;
  }
}

const GOAL_BLUEPRINTS = {
  saas_trial: {
    defaultMonthlyVisitors: 24000,
    defaultConversionRate: 3.4,
    engagementBase: 61,
    avgSeconds: 118,
    expectedEvents: [
      'page_view',
      'scroll',
      'cta_hero_click',
      'pricing_view',
      'sign_up_start',
      'sign_up',
      'form_error',
    ],
    funnelSteps: [
      { step: 'Visita à página', eventName: 'page_view', ratio: 1.0 },
      { step: 'Clique no CTA principal', eventName: 'cta_hero_click', ratio: 0.28 },
      { step: 'Visualizou planos/preços', eventName: 'pricing_view', ratio: 0.16 },
      { step: 'Iniciou cadastro', eventName: 'sign_up_start', ratio: 0.085 },
      { step: 'Conta criada (Trial)', eventName: 'sign_up', ratio: null },
    ],
    presentEvents: [
      { eventName: 'page_view', factor: 1.85, userRatio: 1.0, isKeyEvent: false },
      { eventName: 'scroll', factor: 1.12, userRatio: 0.62, isKeyEvent: false },
      { eventName: 'cta_hero_click', factor: 0.34, userRatio: 0.28, isKeyEvent: false },
      { eventName: 'sign_up', factor: 0.036, userRatio: null, isKeyEvent: true },
    ],
  },
  checkout: {
    defaultMonthlyVisitors: 42000,
    defaultConversionRate: 2.1,
    engagementBase: 58,
    avgSeconds: 142,
    expectedEvents: [
      'page_view',
      'view_item',
      'add_to_cart',
      'begin_checkout',
      'add_shipping_info',
      'add_payment_info',
      'purchase',
      'checkout_error',
    ],
    funnelSteps: [
      { step: 'Visualizou produto', eventName: 'view_item', ratio: 1.0 },
      { step: 'Adicionou ao carrinho', eventName: 'add_to_cart', ratio: 0.21 },
      { step: 'Iniciou checkout', eventName: 'begin_checkout', ratio: 0.095 },
      { step: 'Preencheu pagamento', eventName: 'add_payment_info', ratio: 0.048 },
      { step: 'Compra concluída', eventName: 'purchase', ratio: null },
    ],
    presentEvents: [
      { eventName: 'page_view', factor: 2.4, userRatio: 1.0, isKeyEvent: false },
      { eventName: 'view_item', factor: 1.6, userRatio: 0.86, isKeyEvent: false },
      { eventName: 'add_to_cart', factor: 0.28, userRatio: 0.21, isKeyEvent: false },
      { eventName: 'begin_checkout', factor: 0.11, userRatio: 0.095, isKeyEvent: false },
      { eventName: 'purchase', factor: 0.022, userRatio: null, isKeyEvent: true },
    ],
  },
  leads: {
    defaultMonthlyVisitors: 18000,
    defaultConversionRate: 4.2,
    engagementBase: 54,
    avgSeconds: 94,
    expectedEvents: [
      'page_view',
      'scroll',
      'cta_hero_click',
      'form_start',
      'generate_lead',
      'whatsapp_click',
      'form_error',
    ],
    funnelSteps: [
      { step: 'Visita à landing page', eventName: 'page_view', ratio: 1.0 },
      { step: 'Engajou na oferta (Scroll)', eventName: 'scroll', ratio: 0.57 },
      { step: 'Clicou no CTA', eventName: 'cta_hero_click', ratio: 0.24 },
      { step: 'Iniciou formulário', eventName: 'form_start', ratio: 0.115 },
      { step: 'Lead enviado', eventName: 'generate_lead', ratio: null },
    ],
    presentEvents: [
      { eventName: 'page_view', factor: 1.45, userRatio: 1.0, isKeyEvent: false },
      { eventName: 'scroll', factor: 0.88, userRatio: 0.57, isKeyEvent: false },
      { eventName: 'form_start', factor: 0.14, userRatio: 0.115, isKeyEvent: false },
      { eventName: 'generate_lead', factor: 0.044, userRatio: null, isKeyEvent: true },
    ],
  },
  demo_booking: {
    defaultMonthlyVisitors: 12000,
    defaultConversionRate: 2.6,
    engagementBase: 63,
    avgSeconds: 132,
    expectedEvents: [
      'page_view',
      'scroll',
      'pricing_view',
      'cta_demo_click',
      'calendar_open',
      'demo_booked',
      'form_error',
    ],
    funnelSteps: [
      { step: 'Visita à página comercial', eventName: 'page_view', ratio: 1.0 },
      { step: 'Avaliou soluções/preços', eventName: 'pricing_view', ratio: 0.34 },
      { step: 'Clicou em agendar demo', eventName: 'cta_demo_click', ratio: 0.14 },
      { step: 'Abriu agenda', eventName: 'calendar_open', ratio: 0.072 },
      { step: 'Demo agendada', eventName: 'demo_booked', ratio: null },
    ],
    presentEvents: [
      { eventName: 'page_view', factor: 1.62, userRatio: 1.0, isKeyEvent: false },
      { eventName: 'scroll', factor: 0.96, userRatio: 0.64, isKeyEvent: false },
      { eventName: 'cta_demo_click', factor: 0.16, userRatio: 0.14, isKeyEvent: false },
      { eventName: 'demo_booked', factor: 0.027, userRatio: null, isKeyEvent: true },
    ],
  },
  engagement: {
    defaultMonthlyVisitors: 36000,
    defaultConversionRate: 8.5,
    engagementBase: 69,
    avgSeconds: 165,
    expectedEvents: [
      'page_view',
      'scroll_50',
      'scroll_90',
      'video_start',
      'video_complete',
      'share',
      'newsletter_signup',
    ],
    funnelSteps: [
      { step: 'Abriu conteúdo', eventName: 'page_view', ratio: 1.0 },
      { step: 'Leu até 50%', eventName: 'scroll_50', ratio: 0.54 },
      { step: 'Leu até 90%', eventName: 'scroll_90', ratio: 0.26 },
      { step: 'Compartilhou ou interagiu', eventName: 'share', ratio: 0.12 },
      { step: 'Inscreveu na newsletter', eventName: 'newsletter_signup', ratio: null },
    ],
    presentEvents: [
      { eventName: 'page_view', factor: 2.1, userRatio: 1.0, isKeyEvent: false },
      { eventName: 'scroll_50', factor: 0.92, userRatio: 0.54, isKeyEvent: false },
      { eventName: 'video_start', factor: 0.31, userRatio: 0.22, isKeyEvent: false },
      { eventName: 'newsletter_signup', factor: 0.088, userRatio: null, isKeyEvent: true },
    ],
  },
};

const STEP_LABELS = {
  page_view: 'Visualizações da página',
  view_item: 'Visualizou produto',
  scroll: 'Engajamento (scroll)',
  scroll_50: 'Leitura até 50%',
  scroll_90: 'Leitura até 90%',
  cta_hero_click: 'Clique no CTA principal',
  cta_demo_click: 'Clique em agendar demo',
  pricing_view: 'Visualizou preços',
  add_to_cart: 'Adicionou ao carrinho',
  begin_checkout: 'Iniciou checkout',
  add_shipping_info: 'Informou entrega',
  add_payment_info: 'Informou pagamento',
  form_start: 'Iniciou formulário',
  sign_up_start: 'Iniciou cadastro',
  calendar_open: 'Abriu calendário',
  video_start: 'Iniciou vídeo',
  share: 'Compartilhou conteúdo',
  generate_lead: 'Lead gerado',
  sign_up: 'Cadastro concluído',
  purchase: 'Compra concluída',
  demo_booked: 'Demo agendada',
  newsletter_signup: 'Newsletter assinada',
};

const ECOMMERCE_PROFILES = {
  checkout: { orderRatioMin: 1, orderRatioMax: 1, ticketMin: 279, ticketMax: 419 },
  saas_trial: { orderRatioMin: 0.18, orderRatioMax: 0.26, ticketMin: 449, ticketMax: 689 },
  demo_booking: { orderRatioMin: 0.14, orderRatioMax: 0.22, ticketMin: 2490, ticketMax: 3890 },
  leads: { orderRatioMin: 0.08, orderRatioMax: 0.14, ticketMin: 980, ticketMax: 1580 },
  engagement: { orderRatioMin: 0.025, orderRatioMax: 0.05, ticketMin: 79, ticketMax: 139 },
};

function sanitizeErrorDetail(rawText, token) {
  if (!rawText) return '';
  let text = String(rawText);
  if (token) {
    text = text.split(token).join('[REDIGIDO]');
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 180);
}

function round(value, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function hashSeed(input) {
  let hash = 2166136261;
  const str = String(input || 'tupinirocket');
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRng(seed) {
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

function getBlueprint(goal) {
  return GOAL_BLUEPRINTS[goal] || GOAL_BLUEPRINTS.leads;
}

function formatIsoDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatGa4Date(yyyymmdd) {
  if (typeof yyyymmdd === 'string' && /^\d{8}$/.test(yyyymmdd)) {
    return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
  }
  return String(yyyymmdd || '');
}

function computeFunnelDrops(steps) {
  const startUsers = steps.length > 0 ? Math.max(1, steps[0].users) : 1;
  return steps.map((step, idx) => {
    const prevUsers = idx === 0 ? step.users : Math.max(0, steps[idx - 1].users);
    const rateFromStart = round(Math.min(100, (step.users / startUsers) * 100), 1);
    const dropOffPct =
      idx === 0 || prevUsers <= 0
        ? 0
        : round(Math.max(0, ((prevUsers - step.users) / prevUsers) * 100), 1);
    return {
      step: step.step,
      eventName: step.eventName,
      users: Math.max(0, Math.round(step.users)),
      rateFromStart,
      dropOffPct,
    };
  });
}

export function buildSandboxGa4Report({
  goal = 'leads',
  pagePath = '/',
  propertyId = 'sandbox-demo',
  monthlyVisitors,
  baselineConversionRate,
} = {}) {
  const safeGoal = GOAL_BLUEPRINTS[goal] ? goal : 'leads';
  const blueprint = getBlueprint(safeGoal);
  const safePath = normalizePagePath(pagePath);
  const rng = createSeededRng(hashSeed(`${safeGoal}|${safePath}|${propertyId}`));

  const parsedVisitors = Number(monthlyVisitors);
  const sessions =
    Number.isFinite(parsedVisitors) && parsedVisitors >= 100
      ? Math.round(parsedVisitors)
      : blueprint.defaultMonthlyVisitors;

  const parsedRate = Number(baselineConversionRate);
  const conversionRate =
    Number.isFinite(parsedRate) && parsedRate > 0 && parsedRate < 100
      ? round(parsedRate, 2)
      : blueprint.defaultConversionRate;

  const users = Math.max(1, Math.round(sessions * (0.81 + rng() * 0.08)));
  const conversions = Math.max(1, Math.round(sessions * (conversionRate / 100)));
  const engagementRate = round(
    Math.min(92, Math.max(32, blueprint.engagementBase + (rng() - 0.5) * 8)),
    1,
  );
  const bounceRate = round(100 - engagementRate, 1);
  const avgEngagementSeconds = Math.round(blueprint.avgSeconds * (0.9 + rng() * 0.2));

  // Série diária dos últimos 14 dias com sazonalidade realista de dias úteis vs fim de semana.
  const dailySeries = [];
  const today = new Date();
  const baseDailySessions = sessions / 30;
  for (let i = 13; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const dayOfWeek = dt.getUTCDay();
    const weekendFactor = dayOfWeek === 0 || dayOfWeek === 6 ? 0.68 : 1.09;
    const noise = 0.88 + rng() * 0.24;
    const daySessions = Math.max(10, Math.round(baseDailySessions * weekendFactor * noise));
    const convNoise = 0.82 + rng() * 0.36;
    const dayConversions = Math.max(
      0,
      Math.round(daySessions * (conversionRate / 100) * convNoise),
    );
    const dayEngagement = round(
      Math.min(95, Math.max(28, engagementRate + (rng() - 0.5) * 9)),
      1,
    );

    dailySeries.push({
      date: formatIsoDate(dt),
      sessions: daySessions,
      conversions: dayConversions,
      engagementRate: dayEngagement,
    });
  }

  const funnelRaw = blueprint.funnelSteps.map((step) => ({
    step: step.step,
    eventName: step.eventName,
    users:
      step.ratio === null
        ? Math.min(users, conversions)
        : Math.max(conversions, Math.round(users * step.ratio)),
  }));
  const funnel = computeFunnelDrops(funnelRaw);

  const existingEvents = blueprint.presentEvents.map((ev) => {
    const evUsers =
      ev.userRatio === null
        ? Math.min(users, conversions)
        : Math.max(1, Math.round(users * ev.userRatio));
    const evCount =
      ev.isKeyEvent
        ? Math.max(evUsers, Math.round(conversions * (1 + rng() * 0.08)))
        : Math.max(evUsers, Math.round(sessions * ev.factor));
    return {
      eventName: ev.eventName,
      count: evCount,
      users: evUsers,
      isKeyEvent: ev.isKeyEvent,
    };
  });

  const existingSet = new Set(existingEvents.map((e) => e.eventName));
  const missingKeyGaps = blueprint.expectedEvents.filter((name) => !existingSet.has(name));

  const ecomProfile = ECOMMERCE_PROFILES[safeGoal] || ECOMMERCE_PROFILES.leads;
  const orderRatio =
    ecomProfile.orderRatioMin + rng() * (ecomProfile.orderRatioMax - ecomProfile.orderRatioMin);
  const transactions = Math.max(1, Math.round(conversions * orderRatio));
  const baseTicket =
    ecomProfile.ticketMin + rng() * (ecomProfile.ticketMax - ecomProfile.ticketMin);
  const purchaseRevenue = round(transactions * baseTicket, 2);
  const avgOrderValue = transactions > 0 ? round(purchaseRevenue / transactions, 2) : 0;

  return {
    source: 'sandbox_demo',
    propertyId: propertyId && String(propertyId).trim() ? String(propertyId).trim() : 'sandbox-demo',
    pagePath: safePath,
    dateRangeLabel: 'Últimos 30 dias (Sandbox simulado)',
    sessions,
    users,
    conversions,
    conversionRate: round((conversions / sessions) * 100, 2),
    engagementRate,
    avgEngagementSeconds,
    bounceRate,
    ecommerce: {
      currency: 'BRL',
      purchaseRevenue,
      transactions,
      avgOrderValue,
    },
    dailySeries,
    funnel,
    existingEvents,
    missingKeyGaps,
    note: 'Dados simulados do ambiente sandbox para diagnóstico imediato. Conecte um Property ID e token OAuth do Google Analytics Data API para leitura ao vivo.',
  };
}

async function runGa4ApiQuery(propertyId, accessToken, body) {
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
      throw new Ga4Error(
        'Tempo limite de 10 segundos excedido ao consultar a API do GA4.',
        'GA4_TIMEOUT',
        504,
      );
    }
    throw new Ga4Error(
      'Falha de rede ao consultar o Google Analytics Data API.',
      'GA4_NETWORK_ERROR',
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

    if (response.status === 401) {
      throw new Ga4Error(
        'Token OAuth do GA4 inválido ou expirado. Gere um novo token com escopo analytics.readonly.',
        'GA4_UNAUTHORIZED',
        401,
      );
    }
    if (response.status === 403) {
      throw new Ga4Error(
        'Sem permissão para acessar esta propriedade GA4. Verifique se a conta possui acesso de Leitor.',
        'GA4_FORBIDDEN',
        403,
      );
    }
    if (response.status === 404) {
      throw new Ga4Error(
        `Propriedade GA4 ${propertyId} não encontrada. Confirme o ID numérico.`,
        'GA4_NOT_FOUND',
        404,
      );
    }
    const safeDetail = sanitizeErrorDetail(apiMessage, accessToken);
    const detail = safeDetail ? ` (${safeDetail})` : '';
    throw new Ga4Error(
      `O GA4 retornou erro HTTP ${response.status}${detail}.`,
      'GA4_API_ERROR',
      response.status >= 400 && response.status < 500 ? 400 : 502,
    );
  }

  return response.json();
}

function getMetricNum(row, index) {
  const raw = row?.metricValues?.[index]?.value;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getDimValue(row, index) {
  return String(row?.dimensionValues?.[index]?.value || '');
}

async function runWithMetricFallback(propertyId, accessToken, buildBody) {
  try {
    return await runGa4ApiQuery(propertyId, accessToken, buildBody('keyEvents'));
  } catch (err) {
    if (err instanceof Ga4Error && err.status === 400 && /keyEvents/i.test(err.message)) {
      return runGa4ApiQuery(propertyId, accessToken, buildBody('conversions'));
    }
    throw err;
  }
}

export async function fetchGa4Report({
  propertyId,
  accessToken,
  pagePath = '/',
  goal = 'leads',
  monthlyVisitors,
  baselineConversionRate,
} = {}) {
  const cleanPropertyId = String(propertyId || '').trim();
  const cleanToken = String(accessToken || '').trim();
  const safePath = normalizePagePath(pagePath);
  const safeGoal = GOAL_BLUEPRINTS[goal] ? goal : 'leads';

  if (!cleanPropertyId || !cleanToken) {
    return buildSandboxGa4Report({
      goal: safeGoal,
      pagePath: safePath,
      propertyId: cleanPropertyId || 'sandbox-demo',
      monthlyVisitors,
      baselineConversionRate,
    });
  }

  if (!PROPERTY_ID_REGEX.test(cleanPropertyId)) {
    throw new Ga4Error(
      'Property ID do GA4 inválido. Use apenas números (4 a 15 dígitos), sem o prefixo "properties/".',
      'INVALID_PROPERTY_ID',
      400,
    );
  }

  if (/[\r\n]/.test(cleanToken)) {
    throw new Ga4Error(
      'Formato de token OAuth inválido. Remova quebras de linha e tente novamente.',
      'GA4_INVALID_TOKEN',
      400,
    );
  }

  const dimensionFilter =
    safePath !== '/'
      ? {
          filter: {
            fieldName: 'pagePath',
            stringFilter: {
              matchType: 'CONTAINS',
              value: safePath,
              caseSensitive: false,
            },
          },
        }
      : undefined;

  // 4 consultas paralelas à GA4 Data API v1beta (agregados 30d, série diária 14d, eventos 30d e e-commerce resiliente).
  const [summaryData, dailyData, eventsData, ecommerceData] = await Promise.all([
    runWithMetricFallback(cleanPropertyId, cleanToken, (convMetric) => ({
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      metrics: [
        { name: 'sessions' },
        { name: 'totalUsers' },
        { name: convMetric },
        { name: 'engagementRate' },
        { name: 'userEngagementDuration' },
        { name: 'bounceRate' },
      ],
      ...(dimensionFilter ? { dimensionFilter } : {}),
    })),
    runWithMetricFallback(cleanPropertyId, cleanToken, (convMetric) => ({
      dateRanges: [{ startDate: '13daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'date' }],
      metrics: [
        { name: 'sessions' },
        { name: convMetric },
        { name: 'engagementRate' },
      ],
      orderBys: [{ dimension: { dimensionName: 'date' } }],
      ...(dimensionFilter ? { dimensionFilter } : {}),
    })),
    runWithMetricFallback(cleanPropertyId, cleanToken, (convMetric) => ({
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'eventName' }],
      metrics: [
        { name: 'eventCount' },
        { name: 'totalUsers' },
        { name: convMetric },
      ],
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 30,
      ...(dimensionFilter ? { dimensionFilter } : {}),
    })),
    runGa4ApiQuery(cleanPropertyId, cleanToken, {
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      metrics: [
        { name: 'purchaseRevenue' },
        { name: 'transactions' },
        { name: 'averagePurchaseRevenue' },
      ],
      ...(dimensionFilter ? { dimensionFilter } : {}),
    }).catch(() => null),
  ]);

  const summaryRow = summaryData?.rows?.[0];
  const sessions = Math.round(getMetricNum(summaryRow, 0));
  const users = Math.round(getMetricNum(summaryRow, 1));
  const conversions = Math.round(getMetricNum(summaryRow, 2));
  const engagementRate = round(getMetricNum(summaryRow, 3) * 100, 1);
  const totalEngagementSec = getMetricNum(summaryRow, 4);
  const bounceRate = round(getMetricNum(summaryRow, 5) * 100, 1);
  const avgEngagementSeconds = users > 0 ? Math.round(totalEngagementSec / users) : 0;
  const conversionRate = sessions > 0 ? round((conversions / sessions) * 100, 2) : 0;

  const dailySeries = (dailyData?.rows || []).map((row) => ({
    date: formatGa4Date(getDimValue(row, 0)),
    sessions: Math.round(getMetricNum(row, 0)),
    conversions: Math.round(getMetricNum(row, 1)),
    engagementRate: round(getMetricNum(row, 2) * 100, 1),
  }));

  const existingEvents = (eventsData?.rows || [])
    .map((row) => ({
      eventName: getDimValue(row, 0),
      count: Math.round(getMetricNum(row, 0)),
      users: Math.round(getMetricNum(row, 1)),
      isKeyEvent: getMetricNum(row, 2) > 0,
    }))
    .filter((ev) => Boolean(ev.eventName));

  const blueprint = getBlueprint(safeGoal);
  const eventMap = new Map(existingEvents.map((ev) => [ev.eventName, ev]));
  const missingKeyGaps = blueprint.expectedEvents.filter((name) => !eventMap.has(name));

  // Constrói o funil usando eventos realmente observados no GA4; se nenhum evento intermediário existir, mantém linha base limpa.
  const funnelCandidates = blueprint.expectedEvents
    .filter((name) => name !== 'form_error' && name !== 'checkout_error' && eventMap.has(name))
    .slice(0, 5)
    .map((name) => ({
      step: STEP_LABELS[name] || name,
      eventName: name,
      users: eventMap.get(name).users,
    }));

  const funnel =
    funnelCandidates.length >= 2
      ? computeFunnelDrops(funnelCandidates)
      : computeFunnelDrops([
          { step: 'Usuários ativos (30d)', eventName: 'page_view', users },
          {
            step: 'Eventos-chave registrados',
            eventName: blueprint.expectedEvents.find((e) => !e.includes('error')) || 'conversion',
            users: Math.min(users, conversions),
          },
        ]);

  const ecommerceRow = ecommerceData?.rows?.[0];
  const rawCurrency =
    typeof ecommerceData?.metadata?.currencyCode === 'string'
      ? ecommerceData.metadata.currencyCode.trim().toUpperCase()
      : '';
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'BRL';
  const purchaseRevenue = round(Math.max(0, getMetricNum(ecommerceRow, 0)), 2);
  const transactions = Math.max(0, Math.round(getMetricNum(ecommerceRow, 1)));
  const rawAvgOrderValue = round(Math.max(0, getMetricNum(ecommerceRow, 2)), 2);
  const avgOrderValue =
    rawAvgOrderValue > 0
      ? rawAvgOrderValue
      : transactions > 0
        ? round(purchaseRevenue / transactions, 2)
        : 0;

  return {
    source: 'ga4_live',
    propertyId: cleanPropertyId,
    pagePath: safePath,
    dateRangeLabel: 'Últimos 30 dias (GA4 ao vivo)',
    sessions,
    users,
    conversions,
    conversionRate,
    engagementRate,
    avgEngagementSeconds,
    bounceRate,
    ecommerce: {
      currency,
      purchaseRevenue,
      transactions,
      avgOrderValue,
    },
    dailySeries,
    funnel,
    existingEvents,
    missingKeyGaps,
    note: `Consulta ao vivo concluída para a propriedade ${cleanPropertyId}${safePath !== '/' ? ` filtrada por "${safePath}"` : ''}.`,
  };
}
