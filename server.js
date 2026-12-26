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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, 'dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');

const app = express();
app.disable('x-powered-by');

// Cabeçalhos básicos de segurança HTTP.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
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

function extractBearerHeader(req) {
  const raw = req.headers?.authorization;
  if (typeof raw !== 'string') return '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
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

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'TupiniRocket',
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/audit-url', optionalAuth, async (req, res) => {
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

app.post('/api/ai/recommend', optionalAuth, async (req, res) => {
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

const port = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`TupiniRocket rodando em http://localhost:${port}`);
});
