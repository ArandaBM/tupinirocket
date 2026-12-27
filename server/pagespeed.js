import { validatePublicUrl } from './crawler.js';

const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const PSI_TIMEOUT_MS = 12000;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos
const CACHE_MAX_ENTRIES = 100;

const cwvCache = new Map();

class PageSpeedError extends Error {
  constructor(message, code = 'SSRF_BLOCKED', status = 400) {
    super(message);
    this.name = 'PageSpeedError';
    this.code = code;
    this.status = status;
  }
}

function round(value, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeStrategy(strategy) {
  return String(strategy || '').trim().toLowerCase() === 'desktop' ? 'desktop' : 'mobile';
}

function sanitizeMessage(rawText, apiKey) {
  if (!rawText) return '';
  let text = String(rawText);
  if (apiKey) {
    text = text.split(apiKey).join('[REDIGIDO]');
  }
  return text.replace(/([?&]key=)[^&\s]+/gi, '$1[REDIGIDO]').replace(/\s+/g, ' ').trim().slice(0, 220);
}

function toFiniteOrNull(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function classifyGrade({ lcpMs, inpMs, cls, performanceScore }) {
  if (
    (Number.isFinite(lcpMs) && lcpMs > 4000) ||
    (Number.isFinite(cls) && cls > 0.25) ||
    (Number.isFinite(inpMs) && inpMs > 500) ||
    (Number.isFinite(performanceScore) && performanceScore < 50)
  ) {
    return 'Crítico';
  }

  const goodWithScore =
    Number.isFinite(lcpMs) &&
    lcpMs <= 2500 &&
    Number.isFinite(cls) &&
    cls <= 0.1 &&
    Number.isFinite(performanceScore) &&
    performanceScore >= 90;

  const goodWithInp =
    Number.isFinite(lcpMs) &&
    lcpMs <= 2500 &&
    Number.isFinite(inpMs) &&
    inpMs <= 200;

  if (goodWithScore || goodWithInp) {
    return 'Bom';
  }

  return 'Precisa melhorar';
}

function getCachedEntry(cacheKey) {
  const entry = cwvCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
    cwvCache.delete(cacheKey);
    return null;
  }
  return {
    ...entry.value,
    opportunities: Array.isArray(entry.value.opportunities)
      ? entry.value.opportunities.map((op) => ({ ...op }))
      : [],
  };
}

function setCachedEntry(cacheKey, value) {
  if (cwvCache.has(cacheKey)) {
    cwvCache.delete(cacheKey);
  }
  while (cwvCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = cwvCache.keys().next().value;
    if (oldestKey === undefined) break;
    cwvCache.delete(oldestKey);
  }
  cwvCache.set(cacheKey, {
    cachedAt: Date.now(),
    value: {
      ...value,
      opportunities: Array.isArray(value.opportunities)
        ? value.opportunities.map((op) => ({ ...op }))
        : [],
    },
  });
}

function extractOpportunities(audits) {
  if (!audits || typeof audits !== 'object') {
    return [];
  }

  return Object.entries(audits)
    .map(([id, item]) => {
      const savingsMs = Number(item?.details?.overallSavingsMs);
      if (item?.details?.type !== 'opportunity' || !Number.isFinite(savingsMs) || savingsMs <= 0) {
        return null;
      }
      return {
        id: String(id),
        title: String(item?.title || id).replace(/\s+/g, ' ').trim().slice(0, 120),
        savingsMs: Math.round(savingsMs),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.savingsMs - a.savingsMs)
    .slice(0, 3);
}

/**
 * Fallback heurístico de Core Web Vitals quando a API do PageSpeed está indisponível ou sem cota.
 */
export function buildHeuristicCwvFallback({
  url = '',
  audit = null,
  strategy = 'mobile',
  reason = '',
} = {}) {
  const safeStrategy = normalizeStrategy(strategy);
  const safeUrl = typeof url === 'string' ? url.trim().slice(0, 2048) : '';

  const trackers = Array.isArray(audit?.detectedTrackers) ? audit.detectedTrackers : [];
  const wordCount = Number(audit?.wordCount) || 0;
  const formsCount = Array.isArray(audit?.forms) ? audit.forms.length : 0;
  const h1Count = Array.isArray(audit?.h1s) ? audit.h1s.length : 1;

  const isDesktop = safeStrategy === 'desktop';
  const baseLcp = isDesktop ? 2050 : 2850;
  const baseInp = isDesktop ? 120 : 210;
  const baseCls = isDesktop ? 0.08 : 0.11;
  const baseFcp = isDesktop ? 1220 : 1780;
  const baseTtfb = isDesktop ? 460 : 590;

  const hasAuditSignals = Boolean(audit && typeof audit === 'object');
  const lcpMs = clamp(
    Math.round(
      baseLcp +
        (hasAuditSignals ? trackers.length * 145 + Math.min(480, wordCount * 0.25) + formsCount * 70 + (h1Count === 0 ? 220 : 0) : 0),
    ),
    1200,
    5400,
  );
  const inpMs = clamp(
    Math.round(baseInp + (hasAuditSignals ? trackers.length * 32 + formsCount * 15 : 0)),
    60,
    900,
  );
  const cls = round(
    clamp(baseCls + (hasAuditSignals && h1Count === 0 ? 0.05 : 0), 0.01, 0.45),
    3,
  );
  const fcpMs = clamp(Math.round(baseFcp + (hasAuditSignals ? trackers.length * 80 : 0)), 700, 4200);
  const ttfbMs = clamp(Math.round(baseTtfb + (hasAuditSignals ? Math.min(250, trackers.length * 20) : 0)), 180, 1800);

  let perfScore = isDesktop ? 84 : 72;
  if (lcpMs > 4000) perfScore -= 24;
  else if (lcpMs > 2500) perfScore -= 10;
  if (inpMs > 500) perfScore -= 16;
  else if (inpMs > 200) perfScore -= 6;
  if (cls > 0.25) perfScore -= 16;
  else if (cls > 0.1) perfScore -= 6;
  if (hasAuditSignals && trackers.length >= 4) perfScore -= 6;
  const performanceScore = clamp(Math.round(perfScore), 15, 99);

  const grade = classifyGrade({ lcpMs, inpMs, cls, performanceScore });

  const opportunities = [];
  if (lcpMs > 2500) {
    opportunities.push({
      id: 'optimize-lcp-hero',
      title: 'Priorizar carregamento da imagem/headline principal (LCP)',
      savingsMs: Math.round((lcpMs - 2200) * 0.6),
    });
  }
  if (!hasAuditSignals || trackers.length >= 2) {
    opportunities.push({
      id: 'defer-third-party-scripts',
      title: 'Adiar scripts de terceiros e tags de marketing não críticas',
      savingsMs: Math.max(180, trackers.length * 110),
    });
  }
  if (opportunities.length < 3) {
    opportunities.push({
      id: 'reduce-render-blocking',
      title: 'Reduzir CSS e JavaScript bloqueantes na primeira dobra',
      savingsMs: isDesktop ? 220 : 340,
    });
  }

  const safeReason = sanitizeMessage(reason, '');
  const reasonSuffix = safeReason ? ` Motivo: ${safeReason}` : '';

  return {
    url: safeUrl,
    strategy: safeStrategy,
    source: 'heuristic_fallback',
    performanceScore,
    lcpMs,
    inpMs,
    cls,
    fcpMs,
    ttfbMs,
    grade,
    opportunities: opportunities.slice(0, 3),
    fetchedAt: new Date().toISOString(),
    note: `Estimativa heurística local de Core Web Vitals (${safeStrategy}) — dados reais do PageSpeed/CrUX indisponíveis no momento.${reasonSuffix}`,
  };
}

/**
 * Consulta Core Web Vitals via Google PageSpeed Insights v5 (CrUX de campo com fallback Lighthouse lab).
 * Valida obrigatoriamente a URL via validatePublicUrl (anti-SSRF) antes de acessar cache ou rede.
 */
export async function fetchPageSpeedCwv({ url, strategy = 'mobile', apiKey } = {}) {
  const safeStrategy = normalizeStrategy(strategy);

  // Validação anti-SSRF obrigatória ANTES de qualquer lookup de cache ou fetch externo.
  let validated;
  try {
    validated = await validatePublicUrl(url);
  } catch (err) {
    const rawCode = String(err?.code || '');
    const code = rawCode.startsWith('SSRF_BLOCKED') ? 'SSRF_BLOCKED' : rawCode || 'SSRF_BLOCKED';
    const message =
      err?.message ||
      'URL bloqueada pela política de segurança anti-SSRF (apenas endereços públicos HTTP/HTTPS são permitidos).';
    throw new PageSpeedError(message, code, 400);
  }

  validated.url.hash = '';
  const normalizedUrl = validated.url.toString();
  const cacheKey = `${safeStrategy}:${normalizedUrl}`;

  const cached = getCachedEntry(cacheKey);
  if (cached) {
    return cached;
  }

  const effectiveKey = String(apiKey || process.env.PSI_API_KEY || '').trim();
  const endpoint = new URL(PSI_ENDPOINT);
  endpoint.searchParams.set('url', normalizedUrl);
  endpoint.searchParams.set('strategy', safeStrategy);
  endpoint.searchParams.set('category', 'performance');
  if (effectiveKey) {
    endpoint.searchParams.set('key', effectiveKey);
  }

  let response;
  try {
    response = await fetch(endpoint.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(PSI_TIMEOUT_MS),
      headers: {
        Accept: 'application/json',
      },
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return buildHeuristicCwvFallback({
        url: normalizedUrl,
        strategy: safeStrategy,
        reason: 'Tempo limite de 12 segundos excedido no PageSpeed Insights.',
      });
    }
    return buildHeuristicCwvFallback({
      url: normalizedUrl,
      strategy: safeStrategy,
      reason: 'Falha de rede ao consultar o PageSpeed Insights.',
    });
  }

  if (!response.ok) {
    const reason =
      response.status === 429
        ? 'Cota gratuita da API PageSpeed Insights atingida (HTTP 429). Configure PSI_API_KEY para maior limite.'
        : `PageSpeed Insights retornou HTTP ${response.status}.`;
    return buildHeuristicCwvFallback({
      url: normalizedUrl,
      strategy: safeStrategy,
      reason,
    });
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return buildHeuristicCwvFallback({
      url: normalizedUrl,
      strategy: safeStrategy,
      reason: 'Resposta JSON inválida recebida do PageSpeed Insights.',
    });
  }

  const cruxMetrics = data?.loadingExperience?.metrics || {};
  const audits = data?.lighthouseResult?.audits || {};
  const rawPerfScore = data?.lighthouseResult?.categories?.performance?.score;
  const performanceScore =
    Number.isFinite(Number(rawPerfScore)) && Number(rawPerfScore) >= 0
      ? clamp(Math.round(Number(rawPerfScore) * 100), 0, 100)
      : null;

  const cruxLcp = toFiniteOrNull(cruxMetrics?.LARGEST_CONTENTFUL_PAINT_MS?.percentile);
  const cruxInp = toFiniteOrNull(cruxMetrics?.INTERACTION_TO_NEXT_PAINT?.percentile);
  const cruxClsRaw = toFiniteOrNull(cruxMetrics?.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile);
  const cruxCls = cruxClsRaw !== null ? round(cruxClsRaw / 100, 3) : null;
  const cruxFcp = toFiniteOrNull(cruxMetrics?.FIRST_CONTENTFUL_PAINT_MS?.percentile);
  const cruxTtfb = toFiniteOrNull(cruxMetrics?.EXPERIMENTAL_TIME_TO_FIRST_BYTE?.percentile);

  const labLcp = toFiniteOrNull(audits?.['largest-contentful-paint']?.numericValue);
  const labInp =
    toFiniteOrNull(audits?.['interaction-to-next-paint']?.numericValue) ??
    toFiniteOrNull(audits?.['max-potential-fid']?.numericValue) ??
    toFiniteOrNull(audits?.['total-blocking-time']?.numericValue);
  const labClsRaw = toFiniteOrNull(audits?.['cumulative-layout-shift']?.numericValue);
  const labCls = labClsRaw !== null ? round(labClsRaw, 3) : null;
  const labFcp = toFiniteOrNull(audits?.['first-contentful-paint']?.numericValue);
  const labTtfb = toFiniteOrNull(audits?.['server-response-time']?.numericValue);

  const hasCruxFieldData = cruxLcp !== null || cruxInp !== null || cruxCls !== null;
  const hasLabData = labLcp !== null || labInp !== null || labCls !== null || performanceScore !== null;

  if (!hasCruxFieldData && !hasLabData) {
    return buildHeuristicCwvFallback({
      url: normalizedUrl,
      strategy: safeStrategy,
      reason: 'A resposta do PageSpeed Insights não trouxe métricas de Core Web Vitals.',
    });
  }

  const source = hasCruxFieldData ? 'crux_field' : 'lighthouse_lab';
  const lcpMs =
    cruxLcp !== null ? Math.round(cruxLcp) : labLcp !== null ? Math.round(labLcp) : null;
  const inpMs =
    cruxInp !== null ? Math.round(cruxInp) : labInp !== null ? Math.round(labInp) : null;
  const cls = cruxCls !== null ? cruxCls : labCls;
  const fcpMs =
    cruxFcp !== null ? Math.round(cruxFcp) : labFcp !== null ? Math.round(labFcp) : null;
  const ttfbMs =
    cruxTtfb !== null ? Math.round(cruxTtfb) : labTtfb !== null ? Math.round(labTtfb) : null;

  const grade = classifyGrade({ lcpMs, inpMs, cls, performanceScore });
  const opportunities = extractOpportunities(audits);
  const fetchedAt = new Date().toISOString();

  const sourceLabel =
    source === 'crux_field'
      ? 'Dados reais de usuários (CrUX Field)'
      : 'Dados sintéticos de laboratório (Lighthouse Lab)';
  const lcpLabel = lcpMs !== null ? `LCP ${(lcpMs / 1000).toFixed(2)}s` : 'LCP n/d';
  const inpLabel = inpMs !== null ? `INP ${inpMs}ms` : 'INP n/d';
  const clsLabel = cls !== null ? `CLS ${cls.toFixed(2)}` : 'CLS n/d';
  const scoreLabel = performanceScore !== null ? `Score ${performanceScore}/100` : 'Score n/d';

  const result = {
    url: normalizedUrl,
    strategy: safeStrategy,
    source,
    performanceScore,
    lcpMs,
    inpMs,
    cls,
    fcpMs,
    ttfbMs,
    grade,
    opportunities,
    fetchedAt,
    note: sanitizeMessage(
      `${sourceLabel} (${safeStrategy}): ${lcpLabel}, ${inpLabel}, ${clsLabel}, ${scoreLabel} — classificação "${grade}".`,
      effectiveKey,
    ),
  };

  setCachedEntry(cacheKey, result);
  return result;
}
