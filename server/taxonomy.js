const EVENT_NAME_REGEX = /^[a-z][a-z0-9_]{1,39}$/;

const STANDARD_GA4_EVENTS = new Set([
  'first_visit',
  'session_start',
  'page_view',
  'user_engagement',
  'scroll',
]);

const FUNNEL_STAGES = [
  { stage: 'awareness', label: 'Descoberta' },
  { stage: 'consideration', label: 'Consideração' },
  { stage: 'conversion', label: 'Conversão' },
  { stage: 'friction', label: 'Fricção / Erro' },
];

const VALID_STAGES = new Set(FUNNEL_STAGES.map((s) => s.stage));

const STATUS_ORDER = {
  missing_in_ga4: 0,
  matched: 1,
  untracked_in_plan: 2,
  standard_ga4: 3,
};

const PRIORITY_ORDER = {
  alta: 0,
  media: 1,
  baixa: 2,
};

const GOAL_KEY_EVENT_HINTS = {
  saas_trial: 'sign_up',
  checkout: 'purchase',
  leads: 'generate_lead',
  demo_booking: 'demo_booked',
  engagement: 'article_complete',
};

function toNonNegativeInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num);
}

function validateEventName(eventName) {
  if (typeof eventName !== 'string' || !eventName.trim()) {
    return { valid: false, reason: 'Nome de evento vazio.' };
  }
  const name = eventName.trim();
  if (EVENT_NAME_REGEX.test(name)) {
    return { valid: true, reason: undefined };
  }

  const reasons = [];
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
    reasons.push('Contém caracteres inválidos; use apenas letras minúsculas, números e underscore (_).');
  }

  return {
    valid: false,
    reason:
      reasons.length > 0
        ? reasons.join(' ')
        : 'Não segue o padrão snake_case do GA4 (/^[a-z][a-z0-9_]{1,39}$/).',
  };
}

function inferFunnelStage(eventName) {
  const lower = String(eventName || '').toLowerCase();
  if (/(error|erro|fail|falha|abandon|friction|timeout|invalid|blocked)/.test(lower)) {
    return 'friction';
  }
  if (/(purchase|generate_lead|sign_up|signup|demo_booked|book_demo|submit|checkout_complete|subscribe|convert|trial_started)/.test(lower) && !/start|begin|open/.test(lower)) {
    return 'conversion';
  }
  if (/(page_view|scroll|view_item|landing|hero|impression|first_visit|session_start)/.test(lower)) {
    return 'awareness';
  }
  return 'consideration';
}

function getMaturityTier(score) {
  if (score < 40) return 'Inicial';
  if (score < 65) return 'Em Estruturação';
  if (score < 85) return 'Avançado';
  return 'Orientado a Dados';
}

/**
 * Cruza o plano de mensuração e lacunas-chave com os eventos ativos no GA4,
 * validando higiene de nomenclatura snake_case, cobertura por etapa do funil
 * e maturidade analítica (0..100).
 */
export function auditGa4Taxonomy({
  existingEvents = [],
  plannedEvents = [],
  missingKeyGaps = [],
  goal = '',
} = {}) {
  const safeExisting = Array.isArray(existingEvents) ? existingEvents : [];
  const safePlanned = Array.isArray(plannedEvents) ? plannedEvents : [];
  const safeGaps = Array.isArray(missingKeyGaps) ? missingKeyGaps : [];

  // Agrega eventos existentes no GA4 por eventName exato (case-sensitive).
  const existingMap = new Map();
  for (const raw of safeExisting) {
    if (!raw || typeof raw !== 'object') continue;
    const eventName = typeof raw.eventName === 'string' ? raw.eventName.trim() : '';
    if (!eventName) continue;

    const count = toNonNegativeInt(raw.count);
    const users = toNonNegativeInt(raw.users);
    const isKeyEvent = Boolean(raw.isKeyEvent);

    const prev = existingMap.get(eventName);
    if (prev) {
      prev.count += count;
      prev.users = Math.max(prev.users, users);
      prev.isKeyEvent = prev.isKeyEvent || isKeyEvent;
    } else {
      existingMap.set(eventName, { eventName, count, users, isKeyEvent });
    }
  }

  // Consolida plano de mensuração e incorpora missingKeyGaps ainda ausentes no plano.
  const plannedMap = new Map();
  for (const raw of safePlanned) {
    if (!raw || typeof raw !== 'object') continue;
    const eventName = typeof raw.eventName === 'string' ? raw.eventName.trim() : '';
    if (!eventName || plannedMap.has(eventName)) continue;

    const funnelStage = VALID_STAGES.has(raw.funnelStage)
      ? raw.funnelStage
      : inferFunnelStage(eventName);
    const priority =
      raw.priority === 'alta' || raw.priority === 'media' || raw.priority === 'baixa'
        ? raw.priority
        : 'media';

    plannedMap.set(eventName, { eventName, funnelStage, priority });
  }

  for (const rawGap of safeGaps) {
    const gapName = typeof rawGap === 'string' ? rawGap.trim() : '';
    if (!gapName || plannedMap.has(gapName)) continue;
    plannedMap.set(gapName, {
      eventName: gapName,
      funnelStage: inferFunnelStage(gapName),
      priority: 'alta',
    });
  }

  const namingIssues = [];
  const namingCache = new Map();

  for (const existing of existingMap.values()) {
    const check = validateEventName(existing.eventName);
    namingCache.set(existing.eventName, check);
    if (!check.valid) {
      namingIssues.push({
        eventName: existing.eventName,
        reason: check.reason,
      });
    }
  }

  const items = [];
  let matchedCount = 0;
  let missingInGa4Count = 0;

  for (const planned of plannedMap.values()) {
    const existing = existingMap.get(planned.eventName);
    const ga4Count = existing ? existing.count : 0;
    const ga4Users = existing ? existing.users : 0;
    const isKeyEvent = existing ? existing.isKeyEvent : false;
    const isMatched = Boolean(existing && ga4Count > 0);
    const status = isMatched ? 'matched' : 'missing_in_ga4';

    if (isMatched) {
      matchedCount += 1;
    } else {
      missingInGa4Count += 1;
    }

    const nameCheck =
      namingCache.get(planned.eventName) || validateEventName(planned.eventName);

    const item = {
      eventName: planned.eventName,
      status,
      funnelStage: planned.funnelStage,
      priority: planned.priority,
      ga4Count,
      ga4Users,
      isKeyEvent,
      namingValid: nameCheck.valid,
    };
    if (!nameCheck.valid && nameCheck.reason) {
      item.namingIssue = nameCheck.reason;
    }
    items.push(item);
  }

  let undocumentedActiveCount = 0;

  for (const existing of existingMap.values()) {
    if (plannedMap.has(existing.eventName)) continue;

    const isStandard = STANDARD_GA4_EVENTS.has(existing.eventName);
    const status = isStandard ? 'standard_ga4' : 'untracked_in_plan';
    if (status === 'untracked_in_plan' && existing.count > 0) {
      undocumentedActiveCount += 1;
    }

    const nameCheck =
      namingCache.get(existing.eventName) || validateEventName(existing.eventName);

    const item = {
      eventName: existing.eventName,
      status,
      ga4Count: existing.count,
      ga4Users: existing.users,
      isKeyEvent: existing.isKeyEvent,
      namingValid: nameCheck.valid,
    };
    if (!nameCheck.valid && nameCheck.reason) {
      item.namingIssue = nameCheck.reason;
    }
    items.push(item);
  }

  items.sort((a, b) => {
    const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    if (a.status === 'missing_in_ga4') {
      const pA = PRIORITY_ORDER[a.priority] ?? 9;
      const pB = PRIORITY_ORDER[b.priority] ?? 9;
      if (pA !== pB) return pA - pB;
    }
    return a.eventName.localeCompare(b.eventName);
  });

  const stageBreakdown = FUNNEL_STAGES.map(({ stage, label }) => {
    let plannedCount = 0;
    let activeCount = 0;

    for (const item of items) {
      if (item.funnelStage !== stage) continue;
      if (item.status === 'matched' || item.status === 'missing_in_ga4') {
        plannedCount += 1;
        if (item.status === 'matched') {
          activeCount += 1;
        }
      }
    }

    const coveragePct =
      plannedCount > 0 ? Math.round((activeCount / plannedCount) * 100) : 0;

    return {
      stage,
      label,
      plannedCount,
      activeCount,
      coveragePct,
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
  const stageCoverageRatio = coveredStages / FUNNEL_STAGES.length;
  const namingRatio = namingHygienePct / 100;
  const hasActiveKeyEvent = [...existingMap.values()].some(
    (ev) => ev.isKeyEvent && ev.count > 0,
  );
  const keyEventRatio = hasActiveKeyEvent ? 1 : 0;

  const maturityScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        planCoverageRatio * 45 +
          stageCoverageRatio * 30 +
          namingRatio * 15 +
          keyEventRatio * 10,
      ),
    ),
  );
  const maturityTier = getMaturityTier(maturityScore);

  const recommendations = [];

  if (missingInGa4Count > 0) {
    const topMissing = items
      .filter((i) => i.status === 'missing_in_ga4')
      .slice(0, 3)
      .map((i) => i.eventName)
      .join(', ');
    recommendations.push(
      `Instrumente os ${missingInGa4Count} evento(s) planejado(s) sem disparo no GA4 (priorize: ${topMissing}) exportando o contêiner JSON para o GTM.`,
    );
  }

  if (namingIssues.length > 0) {
    const sampleBad = namingIssues
      .slice(0, 2)
      .map((i) => i.eventName)
      .join(', ');
    recommendations.push(
      `Padronize ${namingIssues.length} evento(s) fora do formato snake_case (${sampleBad}) para evitar fragmentação de relatórios no GA4 e no BigQuery.`,
    );
  }

  if (!hasActiveKeyEvent) {
    const hint = GOAL_KEY_EVENT_HINTS[goal] || 'o evento principal de conversão';
    recommendations.push(
      `Marque ao menos um evento ativo (ex.: ${hint}) como Evento-chave no GA4 para destravar atribuição, funis de conversão e cálculo de ROI.`,
    );
  }

  const blindStages = stageBreakdown
    .filter((s) => s.activeCount === 0)
    .map((s) => s.label);
  if (blindStages.length > 0) {
    recommendations.push(
      `Feche os pontos cegos nas etapas sem coleta ativa: ${blindStages.join(', ')}. Isso permite diagnosticar onde o usuário abandona antes de testar hipóteses.`,
    );
  }

  if (undocumentedActiveCount > 0) {
    recommendations.push(
      `Documente ou desative os ${undocumentedActiveCount} evento(s) customizado(s) ativo(s) fora do plano para manter governança e clareza entre produto e dados.`,
    );
  }

  if (recommendations.length === 0) {
    recommendations.push(
      'Taxonomia bem estruturada: mantenha auditorias mensais, ative alertas de queda brusca de volume e considere exportar os eventos brutos para o BigQuery.',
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
