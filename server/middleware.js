import crypto from 'node:crypto';

const REQUEST_ID_REGEX = /^[A-Za-z0-9-]{1,64}$/;
const IP_CHARS_REGEX = /^[0-9a-fA-F:.]{2,64}$/;
const ROUTE_GROUP_REGEX = /^[A-Za-z0-9_-]{1,40}$/;

function resolveRequestId(req) {
  const raw = req.headers?.['x-request-id'];
  if (typeof raw === 'string' && REQUEST_ID_REGEX.test(raw)) {
    return raw;
  }
  return crypto.randomUUID();
}

function resolveRequestPath(req) {
  const rawUrl =
    typeof req.originalUrl === 'string' && req.originalUrl.length > 0
      ? req.originalUrl
      : typeof req.path === 'string'
        ? req.path
        : '/';
  const withoutQuery = rawUrl.split('?')[0];
  return withoutQuery || '/';
}

function extractClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : '';

  if (typeof firstForwarded === 'string') {
    const candidate = firstForwarded.trim();
    if (IP_CHARS_REGEX.test(candidate)) {
      return candidate;
    }
  }

  const fallback = req.ip || req.socket?.remoteAddress || 'unknown';
  const cleaned = String(fallback)
    .replace(/[\r\n\t\0]/g, '')
    .trim()
    .slice(0, 64);
  return cleaned || 'unknown';
}

function roundLatencyMs(elapsedNs) {
  const ms = Number(elapsedNs) / 1e6;
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return Math.round((ms + Number.EPSILON) * 100) / 100;
}

/**
 * Middleware de contexto e observabilidade estruturada (Cloud Logging).
 * - Propaga ou gera `X-Request-Id` seguro (alfanumérico/hífen, <= 64 chars).
 * - Mede latência com relógio monotônico (`process.hrtime.bigint`).
 * - Emite 1 linha JSON estruturada por requisição `/api/*` (ou qualquer resposta >= 400).
 * - Nunca registra query strings, cookies, tokens ou chaves de API.
 */
export function requestContextMiddleware(req, res, next) {
  const requestId = resolveRequestId(req);
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = process.hrtime.bigint();
  let logged = false;

  res.on('finish', () => {
    if (logged) return;
    logged = true;

    if (process.env.TR_QUIET_LOGS === '1') {
      return;
    }

    const requestPath = resolveRequestPath(req);
    const status = Number(res.statusCode || 200);

    // Silencia arquivos estáticos em respostas saudáveis (< 400).
    if (!requestPath.startsWith('/api/') && status < 400) {
      return;
    }

    const severity =
      status >= 500 ? 'ERROR' : status >= 400 ? 'WARNING' : 'INFO';
    const latencyMs = roundLatencyMs(process.hrtime.bigint() - start);

    const logEntry = {
      severity,
      service: 'TupiniRocket',
      requestId,
      method: String(req.method || 'GET').toUpperCase(),
      path: requestPath,
      status,
      latencyMs,
      timestamp: new Date().toISOString(),
    };

    console.log(JSON.stringify(logEntry));
  });

  next();
}

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://*.firebaseapp.com https://www.gstatic.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.googleusercontent.com https://lh3.googleusercontent.com; font-src 'self' data:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss://*.firebaseio.com; frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://apis.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self'";

function isHttpsRequest(req) {
  if (req?.secure) return true;
  if (process.env.K_SERVICE) return true;
  const rawProto = req?.headers?.['x-forwarded-proto'];
  const protoHeader = Array.isArray(rawProto) ? rawProto[0] : rawProto;
  if (typeof protoHeader === 'string') {
    const firstProto = protoHeader.split(',')[0].trim().toLowerCase();
    if (firstProto === 'https') return true;
  }
  return false;
}

/**
 * Middleware de cabeçalhos de segurança HTTP (hardening compatível com Firebase Auth e Cloud Run).
 * - Define COOP `same-origin-allow-popups` para preservar o fluxo `signInWithPopup`.
 * - Ativa HSTS somente em requisições HTTPS ou quando executando no Cloud Run (`K_SERVICE`).
 */
export function securityHeadersMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), interest-cohort=()'
  );
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains'
    );
  }
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);

  return next();
}

/**
 * Cria middleware de rate limiting sliding-window em memória por IP.
 * - Limita crescimento do Map usando `maxKeys`: poda entradas expiradas e,
 *   se ainda cheio, descarta a chave mais antiga (FIFO).
 * - Define cabeçalhos `X-RateLimit-*` em todas as respostas.
 * - Permite bypass em testes via `TR_DISABLE_RATE_LIMIT=1` somente quando
 *   `bypassable !== false`.
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 30,
  routeGroup = 'api',
  maxKeys = 5_000,
  bypassable = true,
} = {}) {
  const safeWindowMs =
    Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 60_000;
  const safeMax =
    Number.isFinite(max) && max >= 1 ? Math.floor(max) : 30;
  const safeMaxKeys =
    Number.isFinite(maxKeys) && maxKeys >= 1 ? Math.floor(maxKeys) : 5_000;
  const safeRouteGroup =
    typeof routeGroup === 'string' && ROUTE_GROUP_REGEX.test(routeGroup.trim())
      ? routeGroup.trim()
      : 'api';
  const canBypass = bypassable !== false;
  const windowSeconds = Math.max(1, Math.ceil(safeWindowMs / 1000));
  const policyHeader = `${safeRouteGroup};w=${windowSeconds};q=${safeMax}`;

  /** @type {Map<string, number[]>} */
  const buckets = new Map();

  function pruneExpired(now) {
    const cutoff = now - safeWindowMs;
    for (const [key, hits] of buckets.entries()) {
      let firstValid = 0;
      while (firstValid < hits.length && hits[firstValid] <= cutoff) {
        firstValid += 1;
      }
      if (firstValid >= hits.length) {
        buckets.delete(key);
      } else if (firstValid > 0) {
        hits.splice(0, firstValid);
      }
    }
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const cutoff = now - safeWindowMs;
    const key = extractClientIp(req);

    let hits = buckets.get(key);
    if (hits) {
      let firstValid = 0;
      while (firstValid < hits.length && hits[firstValid] <= cutoff) {
        firstValid += 1;
      }
      if (firstValid > 0) {
        hits.splice(0, firstValid);
      }
      if (hits.length === 0) {
        buckets.delete(key);
        hits = undefined;
      }
    }

    const bypass = canBypass && process.env.TR_DISABLE_RATE_LIMIT === '1';
    const currentCount = hits ? hits.length : 0;

    res.setHeader('X-RateLimit-Limit', String(safeMax));
    res.setHeader('X-RateLimit-Policy', policyHeader);

    if (!bypass && currentCount >= safeMax) {
      const oldestHit = hits[0];
      const resetMs = oldestHit + safeWindowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));
      const resetEpochSeconds = Math.ceil(resetMs / 1000);

      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('X-RateLimit-Reset', String(resetEpochSeconds));
      res.setHeader('Retry-After', String(retryAfterSeconds));

      return res.status(429).json({
        error:
          'Muitas requisições neste intervalo. Aguarde alguns segundos e tente novamente.',
        code: 'RATE_LIMIT_EXCEEDED',
        routeGroup: safeRouteGroup,
        retryAfterSeconds,
      });
    }

    if (!hits) {
      if (buckets.size >= safeMaxKeys) {
        pruneExpired(now);
      }
      while (buckets.size >= safeMaxKeys) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
      hits = [];
      buckets.set(key, hits);
    }

    // Em modo bypass, impede crescimento ilimitado do array por IP acima de `safeMax`.
    if (hits.length < safeMax) {
      hits.push(now);
    }

    const resetMs = (hits.length > 0 ? hits[0] : now) + safeWindowMs;
    const resetEpochSeconds = Math.ceil(resetMs / 1000);
    const remaining = Math.max(0, safeMax - hits.length);

    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetEpochSeconds));

    return next();
  };
}
