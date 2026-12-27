import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { optionalAuth } from './server/auth.js';
import { auditPage } from './server/crawler.js';
import { buildSandboxGa4Report, fetchGa4Report } from './server/ga4.js';
import { generateGrowthRecommendations } from './server/ai.js';
import { calculateSampleSize, evaluateAbResults } from './server/stats.js';
import { buildGtmContainer } from './server/gtm.js';
import { auditGa4Taxonomy } from './server/taxonomy.js';
import { buildBigQuerySqlPack } from './server/bigquery.js';
import { buildSplitTestSnippet } from './server/splittest.js';
import {
  createRateLimiter,
  requestContextMiddleware,
  securityHeadersMiddleware,
} from './server/middleware.js';
import { buildOpenApiSpec, renderApiDocsHtml } from './server/openapi.js';
import { comparePages } from './server/competitive.js';
import {
  buildSandboxExperimentResults,
  fetchGa4ExperimentResults,
} from './server/ga4Experiments.js';
import { fetchPageSpeedCwv } from './server/pagespeed.js';
import { generateCopyVariations } from './server/copyLab.js';
import { listGa4Properties } from './server/ga4Admin.js';
import {
  evaluateGuardrailMatrix,
  evaluateMultiVariant,
  evaluateSequentialTest,
} from './server/statsAdvanced.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, 'dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');

const DEFAULT_OPENAPI_BASE_URL = 'https://tupinirocket.cloud.run';
const SAFE_HOST_REGEX = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;
const RATE_LIMIT_EXEMPT_PATHS = new Set(['/health', '/openapi.json', '/docs']);

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function extractBearerHeader(req) {
  const raw = req.headers?.authorization;
  if (typeof raw !== 'string') return '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function resolveOpenApiBaseUrl(req) {
  const rawHost = typeof req.get === 'function' ? req.get('host') : '';
  const host = typeof rawHost === 'string' ? rawHost.trim() : '';
  if (!host || !SAFE_HOST_REGEX.test(host)) {
    return DEFAULT_OPENAPI_BASE_URL;
  }

  let protocol = req.protocol === 'https' ? 'https' : 'http';
  if (process.env.K_SERVICE) {
    const forwardedProto = req.headers?.['x-forwarded-proto'];
    const firstProto =
      typeof forwardedProto === 'string'
        ? forwardedProto.split(',')[0].trim().toLowerCase()
        : '';
    if (firstProto === 'https' || firstProto === 'http') {
      protocol = firstProto;
    }
  }

  return `${protocol}://${host}`;
}

function hasRawAbCounts(obj) {
  return (
    isPlainObject(obj) &&
    obj.controlVisitors !== undefined &&
    obj.controlConversions !== undefined &&
    obj.variantVisitors !== undefined &&
    obj.variantConversions !== undefined
  );
}

function normalizeGuardrailPayload(rawBody) {
  if (!isPlainObject(rawBody)) return rawBody;

  let primary = rawBody.primary;
  if (!isPlainObject(primary) && hasRawAbCounts(rawBody)) {
    const ab = evaluateAbResults({
      controlVisitors: rawBody.controlVisitors,
      controlConversions: rawBody.controlConversions,
      variantVisitors: rawBody.variantVisitors,
      variantConversions: rawBody.variantConversions,
      confidenceLevel: rawBody.confidenceLevel,
    });
    primary = {
      name: rawBody.primaryName || rawBody.name || 'Métrica primária',
      controlRatePct: ab.controlRatePct,
      variantRatePct: ab.variantRatePct,
      pValue: ab.pValue,
      isSignificant: ab.isSignificant,
      ...(rawBody.minDesiredLiftPct !== undefined
        ? { minDesiredLiftPct: rawBody.minDesiredLiftPct }
        : {}),
    };
  } else if (
    isPlainObject(primary) &&
    primary.controlRatePct === undefined &&
    primary.variantRatePct === undefined &&
    hasRawAbCounts(primary)
  ) {
    const ab = evaluateAbResults({
      controlVisitors: primary.controlVisitors,
      controlConversions: primary.controlConversions,
      variantVisitors: primary.variantVisitors,
      variantConversions: primary.variantConversions,
      confidenceLevel: primary.confidenceLevel ?? rawBody.confidenceLevel,
    });
    primary = {
      ...primary,
      controlRatePct: ab.controlRatePct,
      variantRatePct: ab.variantRatePct,
      pValue: primary.pValue ?? ab.pValue,
      isSignificant: primary.isSignificant ?? ab.isSignificant,
    };
  }

  const guardrails = Array.isArray(rawBody.guardrails)
    ? rawBody.guardrails.map((item) => {
        if (!isPlainObject(item)) return item;
        const normalized = { ...item };
        if (
          normalized.maxAllowedDegradationPct === undefined &&
          normalized.maxDegradationPct !== undefined
        ) {
          normalized.maxAllowedDegradationPct = normalized.maxDegradationPct;
        }
        if (
          normalized.controlValue === undefined &&
          normalized.variantValue === undefined &&
          normalized.controlVisitors !== undefined &&
          normalized.controlEvents !== undefined &&
          normalized.variantVisitors !== undefined &&
          normalized.variantEvents !== undefined
        ) {
          const grAb = evaluateAbResults({
            controlVisitors: normalized.controlVisitors,
            controlConversions: normalized.controlEvents,
            variantVisitors: normalized.variantVisitors,
            variantConversions: normalized.variantEvents,
          });
          normalized.controlValue = grAb.controlRatePct;
          normalized.variantValue = grAb.variantRatePct;
          if (normalized.pValue === undefined) {
            normalized.pValue = grAb.pValue;
          }
          if (!normalized.unit) {
            normalized.unit = '%';
          }
        }
        return normalized;
      })
    : rawBody.guardrails;

  return {
    ...rawBody,
    primary,
    guardrails,
  };
}

function handleApiError(res, err, fallbackMessage) {
  const status =
    Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
      ? err.status
      : 500;
  const code = typeof err?.code === 'string' ? err.code : 'INTERNAL_ERROR';
  const message =
    status < 500 && err?.message ? err.message : fallbackMessage;
  return res.status(status).json({ error: message, code });
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // Cabeçalhos de segurança HTTP (CSP, COOP, HSTS condicional e hardening padrão).
  app.use(securityHeadersMiddleware);

  // Correlação (X-Request-Id) e observabilidade estruturada.
  app.use(requestContextMiddleware);

  // Limiters sliding-window em memória por grupo de rotas.
  const crawlerLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    routeGroup: 'crawler',
  });
  const aiLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 15,
    routeGroup: 'ai',
  });
  const defaultApiLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 120,
    routeGroup: 'api',
  });

  app.use('/api', (req, res, next) => {
    const normalizedPath =
      req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
    if (RATE_LIMIT_EXEMPT_PATHS.has(normalizedPath)) {
      return next();
    }
    return defaultApiLimiter(req, res, next);
  });

  app.use(express.json({ limit: '1mb' }));

  // Tratamento limpo para JSON malformado ou acima de 1 MB.
  app.use((err, _req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'O corpo da requisição excede o limite de 1 MB.',
        code: 'PAYLOAD_TOO_LARGE',
      });
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        error: 'JSON inválido na requisição.',
        code: 'INVALID_JSON',
      });
    }
    return next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'TupiniRocket',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/openapi.json', (req, res) => {
    const baseUrl = resolveOpenApiBaseUrl(req);
    return res.json(buildOpenApiSpec({ baseUrl }));
  });

  app.get('/api/docs', (_req, res) => {
    return res.type('html').send(renderApiDocsHtml());
  });

  app.post('/api/audit-url', crawlerLimiter, optionalAuth, async (req, res) => {
    try {
      const { url, rawHtml, goal } = req.body || {};
      const result = await auditPage({ url, rawHtml, goal });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível auditar a página no momento. Tente novamente ou cole o HTML diretamente.',
      );
    }
  });

  app.post('/api/compare-urls', crawlerLimiter, optionalAuth, async (req, res) => {
    try {
      const payload = isPlainObject(req.body) ? req.body : {};
      const psiApiKeyHeader =
        typeof req.headers['x-psi-api-key'] === 'string'
          ? req.headers['x-psi-api-key'].trim()
          : '';
      const result = await comparePages({
        ...payload,
        includeLiveCwv: payload.includeLiveCwv === true,
        psiApiKey: psiApiKeyHeader || process.env.PSI_API_KEY,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível comparar as páginas no momento. Verifique as URLs ou cole o HTML diretamente.',
      );
    }
  });

  app.post('/api/pagespeed/cwv', crawlerLimiter, optionalAuth, async (req, res) => {
    try {
      const { url, strategy } = isPlainObject(req.body) ? req.body : {};
      const apiKeyHeader =
        typeof req.headers['x-psi-api-key'] === 'string'
          ? req.headers['x-psi-api-key'].trim()
          : '';
      const apiKey = apiKeyHeader || process.env.PSI_API_KEY;
      const result = await fetchPageSpeedCwv({ url, strategy, apiKey });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível medir Core Web Vitals para esta URL.',
      );
    }
  });

  app.post('/api/ga4/report', async (req, res) => {
    try {
      const {
        propertyId,
        pagePath,
        goal,
        monthlyVisitors,
        baselineConversionRate,
        useSandbox,
      } = req.body || {};

      const headerToken =
        typeof req.headers['x-ga4-access-token'] === 'string'
          ? req.headers['x-ga4-access-token'].trim()
          : '';
      const accessToken = headerToken || extractBearerHeader(req);

      const shouldUseSandbox =
        useSandbox === true || !propertyId || !accessToken;

      if (shouldUseSandbox) {
        const report = buildSandboxGa4Report({
          goal,
          pagePath,
          propertyId,
          monthlyVisitors,
          baselineConversionRate,
        });
        return res.json(report);
      }

      const report = await fetchGa4Report({
        propertyId,
        accessToken,
        pagePath,
        goal,
        monthlyVisitors,
        baselineConversionRate,
      });
      return res.json(report);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Falha ao consultar o relatório do Google Analytics 4.',
      );
    }
  });

  app.post('/api/ga4/properties', optionalAuth, async (req, res) => {
    try {
      const body = isPlainObject(req.body) ? req.body : {};
      // Usa EXCLUSIVAMENTE o header dedicado x-ga4-access-token para evitar
      // confundir o Firebase ID Token de Authorization: Bearer com token OAuth do GA4.
      const accessToken =
        typeof req.headers['x-ga4-access-token'] === 'string'
          ? req.headers['x-ga4-access-token'].trim()
          : '';

      const result = await listGa4Properties({
        accessToken,
        useSandbox: body.useSandbox === true,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Falha ao listar as propriedades do Google Analytics 4.',
      );
    }
  });

  app.post('/api/ga4/experiments', async (req, res) => {
    try {
      const {
        propertyId,
        experimentKey,
        conversionEvent,
        goal,
        pagePath,
        guardrailEvents,
        useSandbox,
      } = isPlainObject(req.body) ? req.body : {};

      const headerToken =
        typeof req.headers['x-ga4-access-token'] === 'string'
          ? req.headers['x-ga4-access-token'].trim()
          : '';
      const accessToken = headerToken || extractBearerHeader(req);

      const shouldUseSandbox =
        useSandbox === true || !propertyId || !accessToken;

      if (shouldUseSandbox) {
        const result = buildSandboxExperimentResults({
          experimentKey,
          conversionEvent,
          goal,
          pagePath,
        });
        return res.json(result);
      }

      const result = await fetchGa4ExperimentResults({
        propertyId,
        accessToken,
        experimentKey,
        conversionEvent,
        pagePath,
        guardrailEvents,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível consultar resultados do experimento no GA4.',
      );
    }
  });

  app.post('/api/ai/recommend', aiLimiter, optionalAuth, async (req, res) => {
    try {
      const { project, audit, ga4 } = req.body || {};
      const providerHeader =
        typeof req.headers['x-ai-provider'] === 'string'
          ? req.headers['x-ai-provider'].trim()
          : '';
      const apiKeyHeader =
        typeof req.headers['x-ai-api-key'] === 'string'
          ? req.headers['x-ai-api-key'].trim()
          : '';

      const result = await generateGrowthRecommendations({
        project: project && typeof project === 'object' ? project : {},
        audit: audit && typeof audit === 'object' ? audit : {},
        ga4: ga4 && typeof ga4 === 'object' ? ga4 : {},
        provider: providerHeader || 'local',
        apiKey: apiKeyHeader,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível gerar recomendações de mensuração e experimentação.',
      );
    }
  });

  app.post('/api/ai/copy-lab', aiLimiter, optionalAuth, async (req, res) => {
    try {
      const body = isPlainObject(req.body) ? req.body : {};
      const providerHeader =
        typeof req.headers['x-ai-provider'] === 'string'
          ? req.headers['x-ai-provider'].trim()
          : '';
      const apiKeyHeader =
        typeof req.headers['x-ai-api-key'] === 'string'
          ? req.headers['x-ai-api-key'].trim()
          : '';

      const rawProject = isPlainObject(body.project) ? body.project : {};
      const project =
        !rawProject.goal && typeof body.goal === 'string' && body.goal.trim()
          ? { ...rawProject, goal: body.goal.trim() }
          : rawProject;

      const rawExperiment = isPlainObject(body.experiment) ? body.experiment : {};
      const experiment =
        Object.keys(rawExperiment).length > 0
          ? rawExperiment
          : {
              ...(typeof body.currentHeadline === 'string' &&
              body.currentHeadline.trim()
                ? {
                    controlCopy: body.currentHeadline.trim(),
                    elementTarget: 'Headline principal (H1)',
                  }
                : typeof body.currentCta === 'string' && body.currentCta.trim()
                  ? {
                      controlCopy: body.currentCta.trim(),
                      elementTarget: 'CTA principal',
                    }
                  : {}),
            };

      const audit = isPlainObject(body.audit) ? body.audit : {};

      const result = await generateCopyVariations({
        project,
        experiment,
        audit,
        provider: providerHeader || 'local',
        apiKey: apiKeyHeader,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível gerar variações de copy para este experimento.',
      );
    }
  });

  app.post('/api/stats/ab', (req, res) => {
    try {
      const body = req.body || {};
      const rawMode =
        typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : '';

      let mode = rawMode;
      if (!mode) {
        mode =
          body.controlVisitors !== undefined ||
          body.variantVisitors !== undefined ||
          body.controlConversions !== undefined ||
          body.variantConversions !== undefined
            ? 'results'
            : 'sample';
      }

      if (mode === 'sample' || mode === 'sample_size') {
        return res.json(calculateSampleSize(body));
      }
      if (mode === 'results' || mode === 'significance') {
        return res.json(evaluateAbResults(body));
      }

      return res.status(400).json({
        error: 'Modo inválido. Utilize "sample" (tamanho amostral) ou "results" (avaliação A/B).',
        code: 'INVALID_STATS_MODE',
      });
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível calcular as estatísticas do experimento A/B.',
      );
    }
  });

  app.post('/api/stats/sequential', optionalAuth, (req, res) => {
    try {
      return res.json(evaluateSequentialTest(req.body || {}));
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível calcular o teste sequencial mSPRT.',
      );
    }
  });

  app.post('/api/stats/multivariant', optionalAuth, (req, res) => {
    try {
      const body = req.body || {};
      const payload =
        isPlainObject(body) &&
        !Array.isArray(body.variants) &&
        Array.isArray(body.arms)
          ? { ...body, variants: body.arms }
          : body;
      return res.json(evaluateMultiVariant(payload));
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível calcular a análise multi-variante (A/B/C/n).',
      );
    }
  });

  app.post('/api/stats/guardrails', optionalAuth, (req, res) => {
    try {
      const payload = normalizeGuardrailPayload(req.body || {});
      return res.json(evaluateGuardrailMatrix(payload));
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível avaliar a matriz de decisão e guardrails.',
      );
    }
  });

  app.post('/api/gtm/export', optionalAuth, (req, res) => {
    try {
      const { projectName, measurementId, containerPublicId, events } =
        req.body || {};
      const result = buildGtmContainer({
        projectName,
        measurementId,
        containerPublicId,
        events,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível gerar o contêiner JSON do Google Tag Manager.',
      );
    }
  });

  app.post('/api/ga4/taxonomy', optionalAuth, (req, res) => {
    try {
      const { existingEvents, plannedEvents, missingKeyGaps, goal } =
        req.body || {};
      const result = auditGa4Taxonomy({
        existingEvents,
        plannedEvents,
        missingKeyGaps,
        goal,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível auditar a taxonomia de eventos do GA4.',
      );
    }
  });

  app.post('/api/bigquery/sql', optionalAuth, (req, res) => {
    try {
      const {
        projectName,
        gcpProjectId,
        datasetId,
        propertyId,
        pagePath,
        lookbackDays,
        events,
        experiment,
        experiments,
      } = req.body || {};
      const result = buildBigQuerySqlPack({
        projectName,
        gcpProjectId,
        datasetId,
        propertyId,
        pagePath,
        lookbackDays,
        events,
        experiment,
        experiments,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível gerar as queries SQL para o BigQuery.',
      );
    }
  });

  app.post('/api/experiments/snippet', optionalAuth, (req, res) => {
    try {
      const {
        projectName,
        pageUrl,
        experiment,
        experimentKey,
        cssSelector,
        trafficSplitVariantPct,
        cookieDays,
        conversionEvent,
        includeAntiFlicker,
      } = req.body || {};
      const result = buildSplitTestSnippet({
        projectName,
        pageUrl,
        experiment,
        experimentKey,
        cssSelector,
        trafficSplitVariantPct,
        cookieDays,
        conversionEvent,
        includeAntiFlicker,
      });
      return res.json(result);
    } catch (err) {
      return handleApiError(
        res,
        err,
        'Não foi possível gerar o snippet de Split-Test para este experimento.',
      );
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({
      error: 'Rota de API não encontrada.',
      code: 'NOT_FOUND',
    });
  });

  // Entrega de arquivos estáticos do frontend compilado (dist/).
  app.use(express.static(DIST_DIR, { index: false }));

  app.get('*', (_req, res) => {
    if (fs.existsSync(INDEX_HTML)) {
      return res.sendFile(INDEX_HTML);
    }
    return res.status(503).json({
      error: 'Frontend ainda não foi compilado. Execute "npm run build".',
      code: 'FRONTEND_NOT_BUILT',
    });
  });

  // Middleware final de erro (sem expor stack trace ao cliente).
  app.use((err, _req, res, _next) => {
    const status =
      Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
        ? err.status
        : 500;
    res.status(status).json({
      error: status < 500 && err?.message ? err.message : 'Erro interno do servidor.',
      code: typeof err?.code === 'string' ? err.code : 'INTERNAL_ERROR',
    });
  });

  return app;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const app = createApp();
  const port = Number(process.env.PORT || 8080);
  const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
  app.listen(port, host, () => {
    console.log(`TupiniRocket rodando em http://localhost:${port}`);
  });
}
