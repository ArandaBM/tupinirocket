function sanitizeBaseUrl(baseUrl) {
  const fallback = 'https://tupinirocket.cloud.run';
  if (typeof baseUrl !== 'string') return fallback;
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback;
    }
    return trimmed;
  } catch {
    return fallback;
  }
}

const RATE_LIMIT_RESPONSE_HEADERS = {
  'X-Request-Id': {
    description: 'Identificador único de correlação da requisição.',
    schema: { type: 'string' },
  },
  'X-RateLimit-Limit': {
    description: 'Cota máxima permitida na janela atual.',
    schema: { type: 'string' },
  },
  'X-RateLimit-Remaining': {
    description: 'Requisições restantes na janela atual.',
    schema: { type: 'string' },
  },
  'X-RateLimit-Reset': {
    description: 'Instante (Unix epoch em segundos) de liberação da janela.',
    schema: { type: 'string' },
  },
  'X-RateLimit-Policy': {
    description: 'Política de cota aplicada (grupo;w=janela_s;q=limite).',
    schema: { type: 'string' },
  },
};

function standardErrorResponses({ includePayloadTooLarge = true } = {}) {
  const responses = {
    400: {
      description: 'Entrada inválida, JSON malformado ou regra de negócio violada.',
      headers: RATE_LIMIT_RESPONSE_HEADERS,
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/ApiError' },
          example: {
            error: 'JSON inválido na requisição.',
            code: 'INVALID_JSON',
          },
        },
      },
    },
    429: {
      description: 'Limite de requisições excedido para o IP na janela sliding-window.',
      headers: {
        ...RATE_LIMIT_RESPONSE_HEADERS,
        'Retry-After': {
          description: 'Segundos recomendados de espera antes de tentar novamente.',
          schema: { type: 'string' },
        },
      },
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/RateLimitError' },
          example: {
            error:
              'Muitas requisições neste intervalo. Aguarde alguns segundos e tente novamente.',
            code: 'RATE_LIMIT_EXCEEDED',
            routeGroup: 'api',
            retryAfterSeconds: 18,
          },
        },
      },
    },
    500: {
      description: 'Erro interno controlado (sem exposição de stack trace).',
      headers: RATE_LIMIT_RESPONSE_HEADERS,
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/ApiError' },
          example: {
            error: 'Erro interno do servidor.',
            code: 'INTERNAL_ERROR',
          },
        },
      },
    },
  };

  if (includePayloadTooLarge) {
    responses[413] = {
      description: 'Corpo JSON excedeu o limite de 1 MB.',
      headers: RATE_LIMIT_RESPONSE_HEADERS,
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/ApiError' },
          example: {
            error: 'O corpo da requisição excede o limite de 1 MB.',
            code: 'PAYLOAD_TOO_LARGE',
          },
        },
      },
    };
  }

  return responses;
}

function jsonOkResponse(description, schema, example) {
  return {
    description,
    headers: RATE_LIMIT_RESPONSE_HEADERS,
    content: {
      'application/json': {
        schema,
        example,
      },
    },
  };
}

function jsonRequestBody(description, schema, example) {
  return {
    required: true,
    description,
    content: {
      'application/json': {
        schema,
        example,
      },
    },
  };
}

const HEADER_PARAM_REQUEST_ID = {
  name: 'x-request-id',
  in: 'header',
  required: false,
  description:
    'Identificador opcional de correlação (alfanumérico e hífen, até 64 caracteres).',
  schema: { type: 'string', pattern: '^[A-Za-z0-9-]{1,64}$', maxLength: 64 },
};

const HEADER_PARAM_GA4_TOKEN = {
  name: 'x-ga4-access-token',
  in: 'header',
  required: false,
  description:
    'Token OAuth 2.0 do Google Analytics Data/Admin API (escopo analytics.readonly). Quando ausente, rotas suportam modo sandbox.',
  schema: { type: 'string' },
};

const HEADER_PARAM_AI_PROVIDER = {
  name: 'x-ai-provider',
  in: 'header',
  required: false,
  description: 'Provedor de IA opcional (local, gemini ou openai).',
  schema: { type: 'string', enum: ['local', 'gemini', 'openai'] },
};

const HEADER_PARAM_AI_KEY = {
  name: 'x-ai-api-key',
  in: 'header',
  required: false,
  description:
    'Chave de API do provedor de IA escolhido (nunca registrada em logs nem persistida no servidor).',
  schema: { type: 'string' },
};

const HEADER_PARAM_PSI_API_KEY = {
  name: 'x-psi-api-key',
  in: 'header',
  required: false,
  description:
    'Chave de API opcional do Google PageSpeed Insights v5 para maior cota de Core Web Vitals (nunca registrada em logs nem persistida no servidor).',
  schema: { type: 'string' },
};

/**
 * Gera a especificação OpenAPI 3.1.0 completa com todos os 18 endpoints REST
 * da plataforma TupiniRocket.
 */
export function buildOpenApiSpec({
  baseUrl = 'https://tupinirocket.cloud.run',
} = {}) {
  const cleanBaseUrl = sanitizeBaseUrl(baseUrl);

  return {
    openapi: '3.1.0',
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    info: {
      title: 'TupiniRocket API — FROM DATA TO GROWTH',
      version: '1.0.0',
      summary:
        'API REST de Growth Analytics, auditoria CRO, governança GA4/GTM/BigQuery, IA e experimentação estatística.',
      description:
        'Especificação oficial da plataforma TupiniRocket. Reúne 18 endpoints REST para auditoria técnica anti-SSRF, comparação competitiva de landing pages, medição real de Core Web Vitals via PageSpeed/CrUX, integração GA4 com receita de e-commerce, leitura de experimentos e modo sandbox determinístico, exportação de contêiner GTM, geração de SQL para BigQuery, snippets de Split-Test, geração de hipóteses e copywriting com IA e motor estatístico frequentista, bayesiano, sequencial (mSPRT), multivariante e guardrails.',
    },
    servers: [
      {
        url: cleanBaseUrl,
        description: 'Ambiente publicado (Cloud Run / produção)',
      },
      {
        url: '/',
        description: 'Origem atual (relativa ao host em execução)',
      },
    ],
    tags: [
      {
        name: 'Sistema',
        description: 'Verificação de saúde do serviço e contrato OpenAPI.',
      },
      {
        name: 'Auditoria & CRO',
        description:
          'Crawler seguro anti-SSRF para diagnóstico de páginas e benchmark competitivo.',
      },
      {
        name: 'GA4 & Governança',
        description:
          'Relatórios, descoberta de propriedades e auditoria de taxonomia do Google Analytics 4.',
      },
      {
        name: 'Execução & SQL',
        description:
          'Artefatos prontos para implantação: contêiner GTM JSON, SQL BigQuery e snippet Split-Test.',
      },
      {
        name: 'Inteligência IA',
        description:
          'Recomendações de mensuração, hipóteses priorizadas e laboratório de copywriting.',
      },
      {
        name: 'Experimentação Estatística',
        description:
          'Cálculo amostral, A/B frequentista/bayesiano, testes sequenciais mSPRT, multivariantes e guardrails.',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'Opcional: Firebase ID Token verificado no servidor via Firebase Admin SDK (`getAuth().verifyIdToken`).',
        },
        ga4AccessToken: {
          type: 'apiKey',
          in: 'header',
          name: 'x-ga4-access-token',
          description:
            'Opcional: token OAuth 2.0 com escopo `analytics.readonly` para consultas reais ao GA4.',
        },
        aiApiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'x-ai-api-key',
          description:
            'Opcional: chave de API do provedor de IA informado em `x-ai-provider` (nunca gravada em log).',
        },
        psiApiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'x-psi-api-key',
          description:
            'Opcional: chave de API do Google PageSpeed Insights v5 para medição de Core Web Vitals reais (nunca gravada em log).',
        },
      },
      schemas: {
        ApiError: {
          type: 'object',
          required: ['error', 'code'],
          properties: {
            error: {
              type: 'string',
              description: 'Mensagem clara em português explicando o erro.',
            },
            code: {
              type: 'string',
              description: 'Código estável para tratamento programático.',
            },
          },
        },
        RateLimitError: {
          type: 'object',
          required: ['error', 'code', 'routeGroup', 'retryAfterSeconds'],
          properties: {
            error: { type: 'string' },
            code: { type: 'string', const: 'RATE_LIMIT_EXCEEDED' },
            routeGroup: { type: 'string' },
            retryAfterSeconds: { type: 'integer', minimum: 1 },
          },
        },
        HealthResponse: {
          type: 'object',
          required: ['ok', 'service', 'timestamp'],
          properties: {
            ok: { type: 'boolean' },
            service: { type: 'string' },
            timestamp: { type: 'string', format: 'date-time' },
          },
        },
        EventSpec: {
          type: 'object',
          properties: {
            eventName: { type: 'string', example: 'generate_lead' },
            funnelStage: {
              type: 'string',
              enum: ['awareness', 'consideration', 'conversion', 'friction'],
            },
            trigger: { type: 'string' },
            priority: { type: 'string', enum: ['alta', 'media', 'baixa'] },
            parameters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  type: { type: 'string' },
                  example: { type: 'string' },
                },
              },
            },
          },
        },
        GuardrailMetricInput: {
          type: 'object',
          required: [
            'name',
            'controlVisitors',
            'controlEvents',
            'variantVisitors',
            'variantEvents',
          ],
          properties: {
            name: { type: 'string' },
            direction: {
              type: 'string',
              enum: ['lower_is_better', 'higher_is_better'],
              description:
                'Sentido saudável da métrica (ex.: taxa de erro = lower_is_better).',
            },
            maxDegradationPct: {
              type: 'number',
              description: 'Piora relativa máxima tolerada (%).',
            },
            controlVisitors: { type: 'integer', minimum: 0 },
            controlEvents: { type: 'integer', minimum: 0 },
            variantVisitors: { type: 'integer', minimum: 0 },
            variantEvents: { type: 'integer', minimum: 0 },
          },
        },
      },
    },
    paths: {
      '/api/health': {
        get: {
          tags: ['Sistema'],
          operationId: 'getHealth',
          summary: 'Status de disponibilidade do serviço',
          description:
            'Retorna o indicador de saúde do TupiniRocket para monitoramento e readiness probes no Cloud Run.',
          parameters: [HEADER_PARAM_REQUEST_ID],
          responses: {
            200: jsonOkResponse(
              'Serviço operacional.',
              { $ref: '#/components/schemas/HealthResponse' },
              {
                ok: true,
                service: 'TupiniRocket',
                timestamp: '2026-12-26T15:00:00.000Z',
              },
            ),
            ...standardErrorResponses({ includePayloadTooLarge: false }),
          },
        },
      },
      '/api/openapi.json': {
        get: {
          tags: ['Sistema'],
          operationId: 'getOpenApiSpec',
          summary: 'Especificação OpenAPI 3.1.0 em JSON',
          description:
            'Entrega o documento OpenAPI 3.1.0 atualizado com todos os 18 endpoints REST, esquemas e exemplos.',
          parameters: [HEADER_PARAM_REQUEST_ID],
          responses: {
            200: jsonOkResponse(
              'Documento OpenAPI 3.1.0.',
              { type: 'object' },
              {
                openapi: '3.1.0',
                info: {
                  title: 'TupiniRocket API — FROM DATA TO GROWTH',
                  version: '1.0.0',
                },
                paths: { '/api/health': {} },
              },
            ),
            ...standardErrorResponses({ includePayloadTooLarge: false }),
          },
        },
      },
      '/api/audit-url': {
        post: {
          tags: ['Auditoria & CRO'],
          operationId: 'auditUrl',
          summary: 'Auditoria técnica e de conversão de landing page',
          description:
            'Inspeciona uma URL pública (com proteção anti-SSRF rigorosa, timeout de 8 s e limite de 1,5 MB) ou HTML colado diretamente para extrair sinais de CRO, CTAs, formulários, prova social, tags GA4/GTM e score de prontidão.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Informe `url` pública (http/https) ou `rawHtml`. Se ambos forem enviados, `rawHtml` tem prioridade.',
            {
              type: 'object',
              properties: {
                url: { type: 'string', format: 'uri' },
                rawHtml: { type: 'string', maxLength: 1572864 },
                goal: {
                  type: 'string',
                  enum: [
                    'leads',
                    'saas_trial',
                    'checkout',
                    'demo_booking',
                    'engagement',
                  ],
                  default: 'leads',
                },
              },
            },
            {
              url: 'https://exemplo.com.br/landing-b2b',
              goal: 'leads',
              rawHtml:
                '<!doctype html><html lang="pt-BR"><head><title>Diagnóstico B2B</title></head><body><h1>Aumente seus leads qualificados</h1><form><input name="email" type="email" /><button type="submit">Solicitar diagnóstico</button></form><p>+240 empresas atendidas</p></body></html>',
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Diagnóstico estruturado da página.',
              { type: 'object' },
              {
                url: 'https://exemplo.com.br/landing-b2b',
                source: 'raw_html',
                goal: 'leads',
                croScore: 72,
                signals: {
                  h1: 'Aumente seus leads qualificados',
                  formsCount: 1,
                  ctasCount: 1,
                  hasGa4: false,
                  hasGtm: false,
                },
                opportunities: [
                  'Instalar GA4/GTM para medir submissão do formulário e cliques no CTA principal.',
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/compare-urls': {
        post: {
          tags: ['Auditoria & CRO'],
          operationId: 'compareUrls',
          summary: 'Comparativo competitivo entre duas landing pages',
          description:
            'Audita e compara a página principal frente a um concorrente real ou benchmark demonstrativo (`useDemoCompetitor: true`), destacando lacunas de proposta de valor, prova social, atrito de formulário e prontidão de mensuração. Quando `includeLiveCwv: true`, enriquece URLs públicas elegíveis com Core Web Vitals reais via PageSpeed Insights/CrUX.',
          security: [{}, { bearerAuth: [] }, { psiApiKey: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID, HEADER_PARAM_PSI_API_KEY],
          requestBody: jsonRequestBody(
            'Envie os dados da página principal e opcionalmente do concorrente (URL ou HTML).',
            {
              type: 'object',
              required: ['primaryUrl'],
              properties: {
                primaryUrl: { type: 'string', format: 'uri' },
                primaryHtml: { type: 'string', maxLength: 1572864 },
                competitorUrl: { type: 'string', format: 'uri' },
                competitorHtml: { type: 'string', maxLength: 1572864 },
                competitorName: { type: 'string' },
                goal: {
                  type: 'string',
                  enum: [
                    'leads',
                    'saas_trial',
                    'checkout',
                    'demo_booking',
                    'engagement',
                  ],
                  default: 'leads',
                },
                useDemoCompetitor: { type: 'boolean', default: false },
                includeLiveCwv: {
                  type: 'boolean',
                  default: false,
                  description:
                    'Quando true, consulta Core Web Vitals reais (CrUX/Lighthouse) via PageSpeed Insights para URLs públicas elegíveis.',
                },
              },
            },
            {
              primaryUrl: 'https://exemplo.com.br/landing-b2b',
              primaryHtml:
                '<!doctype html><html lang="pt-BR"><head><title>Minha LP</title></head><body><h1>Mais pipeline em 30 dias</h1><a href="#form">Falar com especialista</a></body></html>',
              competitorName: 'Concorrente Benchmark BR',
              goal: 'leads',
              useDemoCompetitor: true,
              includeLiveCwv: false,
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Comparação lado a lado com gaps acionáveis de CRO.',
              { type: 'object' },
              {
                goal: 'leads',
                primary: {
                  url: 'https://exemplo.com.br/landing-b2b',
                  croScore: 61,
                },
                competitor: {
                  name: 'Concorrente Benchmark BR',
                  mode: 'demo',
                  croScore: 80,
                },
                deltas: {
                  croScore: -19,
                  socialProofGap: true,
                },
                recommendations: [
                  'Adicionar logos de clientes e métricas de resultado acima da dobra.',
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/pagespeed/cwv': {
        post: {
          tags: ['Auditoria & CRO'],
          operationId: 'measurePageSpeedCwv',
          summary: 'Medição de Core Web Vitals reais (CrUX / Lighthouse)',
          description:
            'Consulta Core Web Vitals via Google PageSpeed Insights v5 priorizando dados reais de campo (CrUX) com fallback para Lighthouse lab e estimativa heurística local em indisponibilidade ou HTTP 429. Aplica bloqueio anti-SSRF obrigatório antes de cache ou rede.',
          security: [{}, { bearerAuth: [] }, { psiApiKey: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID, HEADER_PARAM_PSI_API_KEY],
          requestBody: jsonRequestBody(
            'Informe uma URL pública (http/https) e a estratégia desejada (`mobile` ou `desktop`).',
            {
              type: 'object',
              required: ['url'],
              properties: {
                url: { type: 'string', format: 'uri' },
                strategy: {
                  type: 'string',
                  enum: ['mobile', 'desktop'],
                  default: 'mobile',
                },
              },
            },
            {
              url: 'https://exemplo.com.br/landing-b2b',
              strategy: 'mobile',
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Métricas de Core Web Vitals, classificação e oportunidades de melhoria.',
              {
                type: 'object',
                required: [
                  'url',
                  'strategy',
                  'source',
                  'grade',
                  'opportunities',
                  'fetchedAt',
                  'note',
                ],
                properties: {
                  url: { type: 'string', format: 'uri' },
                  strategy: { type: 'string', enum: ['mobile', 'desktop'] },
                  source: {
                    type: 'string',
                    enum: ['crux_field', 'lighthouse_lab', 'heuristic_fallback'],
                  },
                  performanceScore: { type: ['integer', 'null'], minimum: 0, maximum: 100 },
                  lcpMs: { type: ['integer', 'null'], minimum: 0 },
                  inpMs: { type: ['integer', 'null'], minimum: 0 },
                  cls: { type: ['number', 'null'], minimum: 0 },
                  fcpMs: { type: ['integer', 'null'], minimum: 0 },
                  ttfbMs: { type: ['integer', 'null'], minimum: 0 },
                  grade: {
                    type: 'string',
                    enum: ['Bom', 'Precisa melhorar', 'Crítico'],
                  },
                  opportunities: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'string' },
                        title: { type: 'string' },
                        savingsMs: { type: 'integer', minimum: 0 },
                      },
                    },
                  },
                  fetchedAt: { type: 'string', format: 'date-time' },
                  note: { type: 'string' },
                },
              },
              {
                url: 'https://exemplo.com.br/landing-b2b',
                strategy: 'mobile',
                source: 'crux_field',
                performanceScore: 86,
                lcpMs: 2150,
                inpMs: 148,
                cls: 0.04,
                fcpMs: 1320,
                ttfbMs: 410,
                grade: 'Bom',
                opportunities: [
                  {
                    id: 'unused-javascript',
                    title: 'Reduzir JavaScript não utilizado',
                    savingsMs: 420,
                  },
                ],
                fetchedAt: '2026-12-26T15:00:00.000Z',
                note: 'Dados reais de usuários (CrUX Field) (mobile): LCP 2.15s, INP 148ms, CLS 0.04, Score 86/100 — classificação "Bom".',
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/ga4/report': {
        post: {
          tags: ['GA4 & Governança'],
          operationId: 'getGa4Report',
          summary: 'Relatório de funil e eventos do Google Analytics 4',
          description:
            'Consulta métricas reais via GA4 Data API quando `propertyId` e token OAuth (`x-ga4-access-token` ou `Authorization: Bearer`) são informados. Caso contrário ou com `useSandbox: true`, retorna um relatório sandbox realista e determinístico.',
          security: [{}, { bearerAuth: [] }, { ga4AccessToken: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID, HEADER_PARAM_GA4_TOKEN],
          requestBody: jsonRequestBody(
            'Parâmetros do relatório GA4 ou modo sandbox.',
            {
              type: 'object',
              properties: {
                propertyId: { type: 'string' },
                pagePath: { type: 'string', default: '/' },
                goal: {
                  type: 'string',
                  enum: [
                    'leads',
                    'saas_trial',
                    'checkout',
                    'demo_booking',
                    'engagement',
                  ],
                  default: 'leads',
                },
                monthlyVisitors: { type: 'integer', minimum: 1 },
                baselineConversionRate: {
                  type: 'number',
                  minimum: 0,
                  maximum: 100,
                },
                useSandbox: { type: 'boolean', default: true },
              },
            },
            {
              propertyId: 'sandbox-demo',
              pagePath: '/landing-b2b',
              goal: 'leads',
              monthlyVisitors: 45000,
              baselineConversionRate: 3.2,
              useSandbox: true,
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Relatório consolidado de sessões, eventos, funil, receita de e-commerce e taxas de conversão.',
              {
                type: 'object',
                properties: {
                  source: { type: 'string', enum: ['sandbox_demo', 'ga4_live'] },
                  propertyId: { type: 'string' },
                  pagePath: { type: 'string' },
                  sessions: { type: 'integer', minimum: 0 },
                  users: { type: 'integer', minimum: 0 },
                  conversions: { type: 'integer', minimum: 0 },
                  conversionRate: { type: 'number', minimum: 0 },
                  engagementRate: { type: 'number', minimum: 0 },
                  avgEngagementSeconds: { type: 'integer', minimum: 0 },
                  bounceRate: { type: 'number', minimum: 0 },
                  ecommerce: {
                    type: 'object',
                    description: 'Métricas de receita e transações de e-commerce (zeros quando a propriedade não registra compras).',
                    required: [
                      'currency',
                      'purchaseRevenue',
                      'transactions',
                      'avgOrderValue',
                    ],
                    properties: {
                      currency: { type: 'string', example: 'BRL' },
                      purchaseRevenue: { type: 'number', minimum: 0 },
                      transactions: { type: 'integer', minimum: 0 },
                      avgOrderValue: { type: 'number', minimum: 0 },
                    },
                  },
                },
              },
              {
                source: 'sandbox_demo',
                propertyId: 'sandbox-demo',
                pagePath: '/landing-b2b',
                sessions: 45000,
                users: 38250,
                conversions: 1440,
                conversionRate: 3.2,
                engagementRate: 56.4,
                avgEngagementSeconds: 98,
                bounceRate: 43.6,
                ecommerce: {
                  currency: 'BRL',
                  purchaseRevenue: 189420.5,
                  transactions: 144,
                  avgOrderValue: 1315.42,
                },
                existingEvents: [
                  { eventName: 'page_view', count: 65250, users: 38250, isKeyEvent: false },
                  { eventName: 'generate_lead', count: 1480, users: 1440, isKeyEvent: true },
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/ga4/properties': {
        post: {
          tags: ['GA4 & Governança'],
          operationId: 'listGa4Properties',
          summary: 'Listagem de propriedades GA4 acessíveis',
          description:
            'Descobre contas e propriedades GA4 via Google Analytics Admin API usando o header `x-ga4-access-token`. Quando `useSandbox: true` (ou sem credencial em modo demo), devolve propriedades de exemplo para validação rápida.',
          security: [{}, { bearerAuth: [] }, { ga4AccessToken: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID, HEADER_PARAM_GA4_TOKEN],
          requestBody: jsonRequestBody(
            'Ative `useSandbox` para listar propriedades demonstrativas sem token OAuth.',
            {
              type: 'object',
              properties: {
                useSandbox: { type: 'boolean', default: true },
              },
            },
            {
              useSandbox: true,
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Lista de propriedades GA4 disponíveis.',
              { type: 'object' },
              {
                mode: 'sandbox',
                properties: [
                  {
                    propertyId: '384920115',
                    displayName: 'TupiniRocket Web — Produção',
                    accountName: 'TupiniRocket Growth',
                    currencyCode: 'BRL',
                    timeZone: 'America/Sao_Paulo',
                  },
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/ga4/experiments': {
        post: {
          tags: ['GA4 & Governança'],
          operationId: 'getGa4ExperimentResults',
          summary: 'Resultados de experimentos A/B e A/B/C direto do GA4',
          description:
            'Consulta exposições (`experiment_impression`), conversões e guardrails agrupados por `customEvent:experiment_id` e `customEvent:variant_id` na GA4 Data API. Em ausência de dimensões personalizadas, degrada sem erro 500 para `source: "ga4_dimensions_missing"` com instruções de cadastro. Suporta modo sandbox determinístico via `useSandbox: true` ou ausência de credencial.',
          security: [{}, { bearerAuth: [] }, { ga4AccessToken: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID, HEADER_PARAM_GA4_TOKEN],
          requestBody: jsonRequestBody(
            'Identificação da propriedade, experimento, evento de conversão e guardrails opcionais.',
            {
              type: 'object',
              properties: {
                propertyId: { type: 'string' },
                experimentKey: { type: 'string', default: 'exp_hero_cta' },
                conversionEvent: { type: 'string', default: 'generate_lead' },
                goal: {
                  type: 'string',
                  enum: [
                    'leads',
                    'saas_trial',
                    'checkout',
                    'demo_booking',
                    'engagement',
                  ],
                  default: 'leads',
                },
                pagePath: { type: 'string', default: '/' },
                guardrailEvents: {
                  type: 'array',
                  maxItems: 3,
                  items: { type: 'string' },
                },
                useSandbox: { type: 'boolean', default: true },
              },
            },
            {
              propertyId: 'sandbox-demo',
              experimentKey: 'exp_hero_cta',
              conversionEvent: 'generate_lead',
              goal: 'leads',
              pagePath: '/',
              useSandbox: true,
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Braços do experimento, resumo controle/variante, guardrails e instruções caso dimensões customizadas estejam ausentes.',
              {
                type: 'object',
                required: [
                  'source',
                  'propertyId',
                  'experimentKey',
                  'conversionEvent',
                  'arms',
                  'control',
                  'variant',
                  'guardrails',
                  'note',
                ],
                properties: {
                  source: {
                    type: 'string',
                    enum: ['sandbox_demo', 'ga4_live', 'ga4_dimensions_missing'],
                  },
                  propertyId: { type: 'string' },
                  experimentKey: { type: 'string' },
                  conversionEvent: { type: 'string' },
                  dateRangeLabel: { type: 'string' },
                  arms: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        variantId: { type: 'string' },
                        label: { type: 'string' },
                        visitors: { type: 'integer', minimum: 0 },
                        conversions: { type: 'integer', minimum: 0 },
                        conversionRatePct: { type: 'number', minimum: 0 },
                      },
                    },
                  },
                  control: {
                    type: 'object',
                    properties: {
                      visitors: { type: 'integer', minimum: 0 },
                      conversions: { type: 'integer', minimum: 0 },
                    },
                  },
                  variant: {
                    type: 'object',
                    properties: {
                      visitors: { type: 'integer', minimum: 0 },
                      conversions: { type: 'integer', minimum: 0 },
                    },
                  },
                  guardrails: {
                    type: 'array',
                    items: { type: 'object' },
                  },
                  setupInstructions: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  note: { type: 'string' },
                },
              },
              {
                source: 'sandbox_demo',
                propertyId: 'sandbox-demo',
                experimentKey: 'exp_hero_cta',
                conversionEvent: 'generate_lead',
                dateRangeLabel: 'Últimos 30 dias (Sandbox simulado)',
                arms: [
                  {
                    variantId: 'A',
                    label: 'Controle (A)',
                    visitors: 3820,
                    conversions: 168,
                    conversionRatePct: 4.4,
                  },
                  {
                    variantId: 'B',
                    label: 'Variante B',
                    visitors: 3810,
                    conversions: 196,
                    conversionRatePct: 5.14,
                  },
                ],
                control: { visitors: 3820, conversions: 168 },
                variant: { visitors: 3810, conversions: 196 },
                guardrails: [
                  {
                    id: 'bounce_rate',
                    name: 'Taxa de Rejeição',
                    unit: '%',
                    direction: 'lower_is_better',
                    controlValue: 43.2,
                    variantValue: 42.1,
                    pValue: 0.331,
                    maxAllowedDegradationPct: 5,
                  },
                ],
                note: 'Resultados simulados para "exp_hero_cta" (generate_lead) no ambiente sandbox.',
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/ga4/taxonomy': {
        post: {
          tags: ['GA4 & Governança'],
          operationId: 'auditGa4Taxonomy',
          summary: 'Auditoria de taxonomia e governança de eventos GA4',
          description:
            'Cruza eventos já coletados com o plano de mensuração desejado, valida convenção `snake_case` (limite de 40 caracteres do GA4), identifica lacunas de eventos críticos e classifica estágios de funil.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Eventos existentes no GA4, eventos planejados e lacunas conhecidas.',
            {
              type: 'object',
              properties: {
                goal: { type: 'string', default: 'leads' },
                existingEvents: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      count: { type: 'integer', minimum: 0 },
                    },
                  },
                },
                plannedEvents: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/EventSpec' },
                },
                missingKeyGaps: {
                  type: 'array',
                  items: { type: 'string' },
                },
              },
            },
            {
              goal: 'leads',
              existingEvents: [
                { name: 'page_view', count: 18400 },
                { name: 'scroll', count: 9120 },
                { name: 'CliqueCTA', count: 640 },
              ],
              plannedEvents: [
                {
                  eventName: 'generate_lead',
                  funnelStage: 'conversion',
                  priority: 'alta',
                },
                {
                  eventName: 'form_error',
                  funnelStage: 'friction',
                  priority: 'media',
                },
              ],
              missingKeyGaps: ['generate_lead'],
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Diagnóstico de cobertura, desvios de nomenclatura e plano de correção.',
              { type: 'object' },
              {
                healthScore: 54,
                matchedCount: 0,
                missingInGa4Count: 2,
                namingIssues: [
                  {
                    eventName: 'CliqueCTA',
                    reason:
                      'Contém letras maiúsculas; use apenas minúsculas em snake_case.',
                  },
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/gtm/export': {
        post: {
          tags: ['Execução & SQL'],
          operationId: 'exportGtmContainer',
          summary: 'Exportação de contêiner Google Tag Manager (JSON v2)',
          description:
            'Gera um arquivo JSON oficial do GTM (`exportFormatVersion: 2`) pronto para importação, incluindo pasta organizada, constante de Measurement ID, variáveis Data Layer, acionadores e tags GA4.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Dados do projeto, Measurement ID GA4 e lista de eventos planejados.',
            {
              type: 'object',
              properties: {
                projectName: { type: 'string' },
                measurementId: {
                  type: 'string',
                  pattern: '^G-[A-Z0-9]{6,12}$',
                },
                containerPublicId: {
                  type: 'string',
                  pattern: '^GTM-[A-Z0-9]{5,10}$',
                },
                events: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/EventSpec' },
                },
              },
            },
            {
              projectName: 'TupiniRocket Landing B2B',
              measurementId: 'G-TRDEMO2026',
              containerPublicId: 'GTM-TR12345',
              events: [
                {
                  eventName: 'generate_lead',
                  funnelStage: 'conversion',
                  priority: 'alta',
                  parameters: [
                    { name: 'lead_source', type: 'string', example: 'hero_form' },
                  ],
                },
              ],
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Contêiner GTM importável e metadados de validação.',
              { type: 'object' },
              {
                filename: 'gtm-tupinirocket-landing-b2b.json',
                container: {
                  exportFormatVersion: 2,
                  containerVersion: { tag: [], trigger: [], variable: [] },
                },
                warnings: [],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/bigquery/sql': {
        post: {
          tags: ['Execução & SQL'],
          operationId: 'generateBigQuerySql',
          summary: 'Pacote de queries SQL para BigQuery (GA4 Export)',
          description:
            'Produz SQL padronizado e sanitizado contra injeção de identificadores para análise de funil, leitura de eventos e avaliação de experimentos A/B sobre tabelas `events_*` do GA4 no BigQuery.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Configuração do dataset BigQuery, período e eventos/experimentos.',
            {
              type: 'object',
              properties: {
                projectName: { type: 'string' },
                gcpProjectId: { type: 'string' },
                datasetId: { type: 'string' },
                propertyId: { type: 'string' },
                pagePath: { type: 'string' },
                lookbackDays: { type: 'integer', minimum: 1, maximum: 365 },
                events: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/EventSpec' },
                },
                experiment: { type: 'object' },
                experiments: { type: 'array', items: { type: 'object' } },
              },
            },
            {
              projectName: 'TupiniRocket Landing B2B',
              gcpProjectId: 'meu-projeto-gcp',
              datasetId: 'analytics_384920115',
              propertyId: '384920115',
              pagePath: '/landing-b2b',
              lookbackDays: 30,
              events: [{ eventName: 'generate_lead', funnelStage: 'conversion' }],
              experiment: {
                id: 'exp_hero_cta',
                title: 'CTA orientado a valor no Hero',
              },
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Coleção de queries SQL prontas para execução no BigQuery.',
              { type: 'object' },
              {
                queries: [
                  {
                    id: 'funnel_overview',
                    title: 'Visão geral de funil',
                    sql: 'SELECT event_name, COUNT(*) AS total FROM `meu-projeto-gcp.analytics_384920115.events_*` GROUP BY 1;',
                  },
                ],
                warnings: [],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/experiments/snippet': {
        post: {
          tags: ['Execução & SQL'],
          operationId: 'generateSplitTestSnippet',
          summary: 'Geração de snippet JavaScript de Split-Test',
          description:
            'Cria código JavaScript client-side leve com atribuição persistente em cookie, anti-flicker opcional e disparo automático de evento de exposição no `dataLayer` para integração com GA4/GTM.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Configuração do experimento, seletor CSS alvo e divisão de tráfego.',
            {
              type: 'object',
              properties: {
                projectName: { type: 'string' },
                pageUrl: { type: 'string', format: 'uri' },
                experiment: { type: 'object' },
                experimentKey: { type: 'string' },
                cssSelector: { type: 'string' },
                trafficSplitVariantPct: {
                  type: 'number',
                  minimum: 1,
                  maximum: 99,
                  default: 50,
                },
                cookieDays: {
                  type: 'integer',
                  minimum: 1,
                  maximum: 365,
                  default: 30,
                },
                conversionEvent: { type: 'string', default: 'generate_lead' },
                includeAntiFlicker: { type: 'boolean', default: true },
              },
            },
            {
              projectName: 'TupiniRocket Landing B2B',
              pageUrl: 'https://exemplo.com.br/landing-b2b',
              experimentKey: 'hero_cta_valor_v1',
              cssSelector: 'main form button[type="submit"]',
              trafficSplitVariantPct: 50,
              cookieDays: 30,
              conversionEvent: 'generate_lead',
              includeAntiFlicker: true,
              experiment: {
                title: 'CTA orientado a valor',
                variantCopy: 'Receber diagnóstico gratuito',
              },
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Snippet pronto para colar no GTM ou diretamente no site.',
              { type: 'object' },
              {
                experimentKey: 'hero_cta_valor_v1',
                snippet: '/* TupiniRocket Split-Test Snippet */ (function(){ ... })();',
                antiFlickerCss: '/* anti-flicker opcional */',
                notes: [
                  'Configure a tag GA4 no GTM para ouvir o evento experiment_impression.',
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/ai/recommend': {
        post: {
          tags: ['Inteligência IA'],
          operationId: 'generateAiRecommendations',
          summary: 'Plano de mensuração e hipóteses A/B assistido por IA',
          description:
            'Combina contexto do projeto, diagnóstico da página e dados do GA4 para gerar eventos recomendados, lacunas prioritárias e backlog de hipóteses A/B com ICE Score. Suporta motor local determinístico ou provedor externo via headers.',
          security: [{}, { bearerAuth: [] }, { aiApiKey: [] }],
          parameters: [
            HEADER_PARAM_REQUEST_ID,
            HEADER_PARAM_AI_PROVIDER,
            HEADER_PARAM_AI_KEY,
          ],
          requestBody: jsonRequestBody(
            'Contexto do projeto, resultado da auditoria e resumo GA4.',
            {
              type: 'object',
              properties: {
                project: { type: 'object' },
                audit: { type: 'object' },
                ga4: { type: 'object' },
              },
            },
            {
              project: {
                name: 'TupiniRocket Landing B2B',
                goal: 'leads',
                url: 'https://exemplo.com.br/landing-b2b',
              },
              audit: {
                croScore: 68,
                signals: { hasSocialProof: false, formsCount: 1 },
              },
              ga4: {
                mode: 'sandbox',
                summary: { sessions: 45000, conversionRatePct: 3.2 },
              },
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Recomendações priorizadas de mensuração e experimentação.',
              { type: 'object' },
              {
                provider: 'local',
                events: [
                  {
                    eventName: 'generate_lead',
                    funnelStage: 'conversion',
                    priority: 'alta',
                  },
                ],
                hypotheses: [
                  {
                    title: 'Prova social acima da dobra',
                    hypothesis:
                      'Exibir logos e métricas de impacto junto ao CTA reduz incerteza e eleva conversões.',
                    iceScore: 24,
                  },
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/ai/copy-lab': {
        post: {
          tags: ['Inteligência IA'],
          operationId: 'generateAiCopyLab',
          summary: 'Laboratório de copywriting e variantes de teste A/B',
          description:
            'Gera variantes persuasivas de headline, subtítulo, CTA e microcopy alinhadas à hipótese do experimento e aos sinais da auditoria. Funciona no modo local determinístico ou com provedor externo via `x-ai-provider` e `x-ai-api-key`.',
          security: [{}, { bearerAuth: [] }, { aiApiKey: [] }],
          parameters: [
            HEADER_PARAM_REQUEST_ID,
            HEADER_PARAM_AI_PROVIDER,
            HEADER_PARAM_AI_KEY,
          ],
          requestBody: jsonRequestBody(
            'Projeto, experimento alvo e auditoria opcional para geração das variantes de texto.',
            {
              type: 'object',
              required: ['project', 'experiment'],
              properties: {
                project: { type: 'object' },
                experiment: { type: 'object' },
                audit: { type: 'object' },
              },
            },
            {
              project: {
                name: 'TupiniRocket Landing B2B',
                goal: 'leads',
                audience: 'Gestores de Growth e POs',
              },
              experiment: {
                title: 'Reduzir fricção no CTA principal',
                hypothesis:
                  'Trocar o CTA genérico por benefício concreto aumenta cliques e submissões.',
                elementTarget: 'CTA do Hero',
                controlCopy: 'Enviar',
              },
              audit: {
                croScore: 68,
                signals: { h1: 'Aumente seus leads qualificados' },
              },
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Pacote de variantes de copy prontas para teste A/B.',
              { type: 'object' },
              {
                provider: 'local',
                variants: [
                  {
                    label: 'Variante B — Valor direto',
                    headline: 'Transforme dados em crescimento previsível',
                    cta: 'Receber diagnóstico gratuito',
                    rationale:
                      'Explicitou o benefício imediato e reduziu a percepção de compromisso.',
                  },
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/stats/ab': {
        post: {
          tags: ['Experimentação Estatística'],
          operationId: 'evaluateAbOrSampleSize',
          summary: 'Cálculo amostral ou avaliação A/B (Frequentista + Bayesiano)',
          description:
            'Operação dupla: em `mode: "sample"` estima tamanho amostral, duração e curva de sensibilidade (Acklam). Em `mode: "results"` calcula lift, z-score, p-value bilateral (`erfc`), IC 95%, SRM e probabilidade bayesiana determinística P(B > A).',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Envie `mode: "results"` com visitantes/conversões ou `mode: "sample"` com taxa base e MDE.',
            {
              oneOf: [
                {
                  type: 'object',
                  title: 'Avaliação A/B (results)',
                  required: [
                    'controlVisitors',
                    'controlConversions',
                    'variantVisitors',
                    'variantConversions',
                  ],
                  properties: {
                    mode: { type: 'string', const: 'results' },
                    controlVisitors: { type: 'integer', minimum: 0 },
                    controlConversions: { type: 'integer', minimum: 0 },
                    variantVisitors: { type: 'integer', minimum: 0 },
                    variantConversions: { type: 'integer', minimum: 0 },
                    confidenceLevel: { type: 'number', default: 95 },
                  },
                },
                {
                  type: 'object',
                  title: 'Tamanho Amostral (sample)',
                  required: ['baselineRatePct', 'mdeRelativePct'],
                  properties: {
                    mode: { type: 'string', const: 'sample' },
                    baselineRatePct: {
                      type: 'number',
                      exclusiveMinimum: 0,
                      exclusiveMaximum: 100,
                    },
                    mdeRelativePct: { type: 'number', exclusiveMinimum: 0 },
                    confidenceLevel: { type: 'number', default: 95 },
                    power: { type: 'number', default: 0.8 },
                    dailyVisitors: { type: 'integer', minimum: 1 },
                    variants: { type: 'integer', minimum: 2 },
                  },
                },
              ],
            },
            {
              mode: 'results',
              controlVisitors: 12000,
              controlConversions: 384,
              variantVisitors: 12050,
              variantConversions: 446,
              confidenceLevel: 95,
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Resultado estatístico completo (frequentista, bayesiano e checagem SRM).',
              { type: 'object' },
              {
                controlRatePct: 3.2,
                variantRatePct: 3.7,
                relativeLiftPct: 15.67,
                pValue: 0.0324,
                isSignificant: true,
                bayesianProbBBeatsA: 98.4,
                srm: { detected: false, pValue: 0.747 },
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/stats/sequential': {
        post: {
          tags: ['Experimentação Estatística'],
          operationId: 'evaluateSequentialMsprt',
          summary: 'Teste sequencial always-valid (mSPRT)',
          description:
            'Avalia um experimento A/B em andamento usando Mixture Sequential Probability Ratio Test (mSPRT), controlando falso positivo mesmo com múltiplas espiadas (*peeking*) antes do fim da janela planejada.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Contagens acumuladas de A e B, além de `alpha` e variância de mistura `tau` opcionais.',
            {
              type: 'object',
              required: [
                'controlVisitors',
                'controlConversions',
                'variantVisitors',
                'variantConversions',
              ],
              properties: {
                controlVisitors: { type: 'integer', minimum: 1 },
                controlConversions: { type: 'integer', minimum: 0 },
                variantVisitors: { type: 'integer', minimum: 1 },
                variantConversions: { type: 'integer', minimum: 0 },
                alpha: {
                  type: 'number',
                  exclusiveMinimum: 0,
                  exclusiveMaximum: 0.5,
                  default: 0.05,
                },
                tau: {
                  type: 'number',
                  exclusiveMinimum: 0,
                  description: 'Hiperparâmetro de dispersão da mistura (opcional).',
                },
              },
            },
            {
              controlVisitors: 8500,
              controlConversions: 272,
              variantVisitors: 8480,
              variantConversions: 339,
              alpha: 0.05,
              tau: 0.01,
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Estatística de razão de verossimilhança, p-value always-valid e decisão de parada.',
              { type: 'object' },
              {
                method: 'mSPRT',
                lambda: 28.42,
                threshold: 20,
                alwaysValidPValue: 0.0352,
                canStopEarly: true,
                decision: 'Variante B superou o limite sequencial com erro tipo I controlado.',
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/stats/multivariant': {
        post: {
          tags: ['Experimentação Estatística'],
          operationId: 'evaluateMultivariantTest',
          summary: 'Comparação multivariante A/B/C/n com correção múltipla',
          description:
            'Analisa experimentos com controle e múltiplas variantes simultâneas, aplicando correção para comparações múltiplas (ex.: Holm-Bonferroni), verificação global de SRM e probabilidade bayesiana de melhor variante.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Lista de variantes (a primeira é adotada como controle) e nível `alpha` opcional.',
            {
              type: 'object',
              required: ['variants'],
              properties: {
                alpha: {
                  type: 'number',
                  exclusiveMinimum: 0,
                  exclusiveMaximum: 0.5,
                  default: 0.05,
                },
                variants: {
                  type: 'array',
                  minItems: 2,
                  items: {
                    type: 'object',
                    required: ['name', 'visitors', 'conversions'],
                    properties: {
                      name: { type: 'string' },
                      visitors: { type: 'integer', minimum: 1 },
                      conversions: { type: 'integer', minimum: 0 },
                      isControl: { type: 'boolean' },
                    },
                  },
                },
              },
            },
            {
              alpha: 0.05,
              variants: [
                {
                  name: 'Controle (A)',
                  visitors: 10000,
                  conversions: 310,
                  isControl: true,
                },
                { name: 'Variante B — Prova Social', visitors: 9980, conversions: 368 },
                { name: 'Variante C — CTA Curto', visitors: 10020, conversions: 332 },
              ],
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Comparação ajustada entre todas as variantes e indicação da líder.',
              { type: 'object' },
              {
                alpha: 0.05,
                correction: 'Holm-Bonferroni',
                winner: 'Variante B — Prova Social',
                comparisons: [
                  {
                    name: 'Variante B — Prova Social',
                    ratePct: 3.69,
                    relativeLiftPct: 18.95,
                    adjustedPValue: 0.044,
                    isSignificant: true,
                  },
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
      '/api/stats/guardrails': {
        post: {
          tags: ['Experimentação Estatística'],
          operationId: 'evaluateGuardrailMetrics',
          summary: 'Validação de métricas primárias e guardrails de segurança',
          description:
            'Combina o resultado da métrica primária com métricas de proteção (ex.: taxa de erro, cancelamento, bounce, lentidão) para emitir parecer de rollout seguro, alerta ou bloqueio automático.',
          security: [{}, { bearerAuth: [] }],
          parameters: [HEADER_PARAM_REQUEST_ID],
          requestBody: jsonRequestBody(
            'Informe os dados da métrica `primary` e a lista de métricas `guardrails`.',
            {
              type: 'object',
              required: ['primary', 'guardrails'],
              properties: {
                primary: {
                  type: 'object',
                  required: [
                    'controlVisitors',
                    'controlConversions',
                    'variantVisitors',
                    'variantConversions',
                  ],
                  properties: {
                    name: { type: 'string' },
                    controlVisitors: { type: 'integer', minimum: 1 },
                    controlConversions: { type: 'integer', minimum: 0 },
                    variantVisitors: { type: 'integer', minimum: 1 },
                    variantConversions: { type: 'integer', minimum: 0 },
                  },
                },
                guardrails: {
                  type: 'array',
                  minItems: 1,
                  items: { $ref: '#/components/schemas/GuardrailMetricInput' },
                },
              },
            },
            {
              primary: {
                name: 'Taxa de geração de leads',
                controlVisitors: 12000,
                controlConversions: 384,
                variantVisitors: 12050,
                variantConversions: 446,
              },
              guardrails: [
                {
                  name: 'Taxa de erro no formulário',
                  direction: 'lower_is_better',
                  maxDegradationPct: 10,
                  controlVisitors: 12000,
                  controlEvents: 96,
                  variantVisitors: 12050,
                  variantEvents: 99,
                },
                {
                  name: 'Rejeição imediata (bounce)',
                  direction: 'lower_is_better',
                  maxDegradationPct: 5,
                  controlVisitors: 12000,
                  controlEvents: 4800,
                  variantVisitors: 12050,
                  variantEvents: 4720,
                },
              ],
            },
          ),
          responses: {
            200: jsonOkResponse(
              'Parecer consolidado de liberação considerando métricas de proteção.',
              { type: 'object' },
              {
                verdict: 'safe_to_ship',
                recommendation:
                  'Métrica primária com ganho significativo e nenhum guardrail violado.',
                violatedCount: 0,
                guardrails: [
                  {
                    name: 'Taxa de erro no formulário',
                    status: 'ok',
                    relativeChangePct: 2.69,
                  },
                ],
              },
            ),
            ...standardErrorResponses(),
          },
        },
      },
    },
  };
}

/**
 * Renderiza a página interativa de documentação OpenAPI 100% autocontida
 * (sem CDN ou scripts externos), alinhada à identidade visual TupiniRocket.
 * A construção dinâmica do DOM utiliza exclusivamente `createElement` e `textContent`.
 */
export function renderApiDocsHtml() {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TupiniRocket — Documentação &amp; Explorer da API</title>
  <link rel="icon" href="/brand/icons/favicon.ico">
  <link rel="apple-touch-icon" href="/brand/icons/app-180.png">
  <style>
    @font-face {
      font-family: Inter;
      src: url('/brand/fonts/InterVariable.woff2') format('woff2');
      font-style: normal;
      font-weight: 100 900;
      font-display: swap;
    }

    :root {
      --tr-navy: #082137;
      --tr-blue: #1565AA;
      --tr-gold: #FFB511;
      --tr-green: #2D6237;
      --tr-cream: #FBF2E6;
      --tr-white: #FFFFFF;
      --tr-muted: #516273;
      --tr-border: #D7DEE3;
      --tr-font: Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      --tr-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --tr-radius: 12px;
      --tr-radius-sm: 8px;
      --tr-shadow: 0 2px 10px rgba(8, 33, 55, 0.06);
      --tr-danger: #9B1C1C;
      --tr-danger-bg: #FEF2F2;
      --tr-danger-border: #F5C2C7;
    }

    *,
    *::before,
    *::after {
      box-sizing: border-box;
    }

    html,
    body {
      margin: 0;
      padding: 0;
      max-width: 100%;
      overflow-x: clip;
      background-color: var(--tr-cream);
      color: var(--tr-navy);
      font-family: var(--tr-font);
      font-size: 16px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .skip-link {
      position: absolute;
      left: -9999px;
      top: 0;
      background: var(--tr-gold);
      color: var(--tr-navy);
      font-weight: 700;
      padding: 10px 16px;
      z-index: 100;
      border-radius: 0 0 8px 0;
    }

    .skip-link:focus {
      left: 0;
      outline: 3px solid var(--tr-navy);
      outline-offset: 2px;
    }

    .site-header {
      background-color: var(--tr-navy);
      color: var(--tr-white);
      border-bottom: 4px solid var(--tr-gold);
    }

    .header-inner {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 20px 28px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }

    .brand-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }

    .brand-logo-wrap {
      padding: 8px 10px;
      margin: -8px -10px;
      display: inline-flex;
      align-items: center;
      max-width: 100%;
    }

    .brand-logo {
      display: block;
      width: 220px;
      max-width: 100%;
      height: auto;
    }

    .header-tagline {
      margin: 0;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--tr-gold);
    }

    .header-copy {
      min-width: 0;
    }

    .header-copy h1 {
      margin: 6px 0 8px;
      font-size: clamp(1.5rem, 3.2vw, 2.25rem);
      font-weight: 700;
      line-height: 1.2;
      color: var(--tr-white);
      overflow-wrap: anywhere;
    }

    .header-copy p {
      margin: 0;
      max-width: 760px;
      color: #E3ECF3;
      font-size: 15px;
    }

    .header-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 10px 18px;
      border-radius: var(--tr-radius-sm);
      font-family: var(--tr-font);
      font-size: 14px;
      font-weight: 600;
      line-height: 1.2;
      text-decoration: none;
      border: 1px solid transparent;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
    }

    .btn:active {
      transform: translateY(1px);
    }

    .btn-gold {
      background-color: var(--tr-gold);
      color: var(--tr-navy);
    }

    .btn-gold:hover {
      background-color: #F0A600;
    }

    .btn-outline-light {
      background-color: transparent;
      color: var(--tr-white);
      border-color: rgba(255, 255, 255, 0.35);
    }

    .btn-outline-light:hover {
      background-color: rgba(255, 255, 255, 0.1);
      border-color: var(--tr-white);
    }

    .btn-primary {
      background-color: var(--tr-blue);
      color: var(--tr-white);
    }

    .btn-primary:hover {
      background-color: #104F87;
    }

    .btn-secondary {
      background-color: var(--tr-white);
      color: var(--tr-navy);
      border-color: var(--tr-border);
    }

    .btn-secondary:hover {
      background-color: #F3F6F9;
      border-color: var(--tr-navy);
    }

    .site-header :focus-visible {
      outline: 3px solid var(--tr-gold);
      outline-offset: 2px;
    }

    main :focus-visible,
    footer :focus-visible {
      outline: 3px solid var(--tr-blue);
      outline-offset: 2px;
    }

    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 20px 56px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .summary-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
    }

    .stat-card {
      background: var(--tr-white);
      border: 1px solid var(--tr-border);
      border-radius: var(--tr-radius);
      padding: 14px 16px;
      box-shadow: var(--tr-shadow);
      min-width: 0;
    }

    .stat-label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: var(--tr-muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .stat-value {
      display: block;
      margin-top: 4px;
      font-size: 20px;
      font-weight: 700;
      color: var(--tr-navy);
      overflow-wrap: anywhere;
    }

    .panel {
      background: var(--tr-white);
      border: 1px solid var(--tr-border);
      border-radius: var(--tr-radius);
      padding: 18px;
      box-shadow: var(--tr-shadow);
      min-width: 0;
    }

    .panel-title {
      margin: 0 0 6px;
      font-size: 16px;
      font-weight: 700;
      color: var(--tr-navy);
    }

    .panel-desc {
      margin: 0 0 14px;
      font-size: 14px;
      color: var(--tr-muted);
    }

    .headers-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }

    .field label {
      font-size: 13px;
      font-weight: 600;
      color: var(--tr-navy);
    }

    .field input,
    .field select,
    .field textarea {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      border: 1px solid var(--tr-border);
      border-radius: var(--tr-radius-sm);
      padding: 10px 12px;
      font-family: var(--tr-font);
      font-size: 14px;
      color: var(--tr-navy);
      background-color: var(--tr-white);
      min-height: 44px;
    }

    .field textarea {
      font-family: var(--tr-mono);
      font-size: 13px;
      line-height: 1.45;
      min-height: 168px;
      resize: vertical;
    }

    .toolbar {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .filter-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .chip-btn {
      min-height: 36px;
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid var(--tr-border);
      background-color: var(--tr-white);
      color: var(--tr-navy);
      font-family: var(--tr-font);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .chip-btn:hover {
      border-color: var(--tr-blue);
      color: var(--tr-blue);
    }

    .chip-btn[aria-pressed='true'] {
      background-color: var(--tr-navy);
      color: var(--tr-white);
      border-color: var(--tr-navy);
    }

    .tag-section {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }

    .tag-header {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 6px;
      border-bottom: 2px solid var(--tr-border);
    }

    .tag-header h2 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      color: var(--tr-navy);
    }

    .tag-header p {
      margin: 0;
      font-size: 13px;
      color: var(--tr-muted);
    }

    .endpoint-card {
      background: var(--tr-white);
      border: 1px solid var(--tr-border);
      border-radius: var(--tr-radius);
      box-shadow: var(--tr-shadow);
      overflow: hidden;
      min-width: 0;
    }

    .endpoint-card[open] {
      border-color: var(--tr-blue);
    }

    .endpoint-summary {
      list-style: none;
      cursor: pointer;
      padding: 14px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 12px;
      min-width: 0;
    }

    .endpoint-summary::-webkit-details-marker {
      display: none;
    }

    .endpoint-summary:hover {
      background-color: #F7F9FB;
    }

    .method-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 62px;
      padding: 4px 10px;
      border-radius: 6px;
      font-family: var(--tr-mono);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--tr-white);
      flex-shrink: 0;
    }

    .method-get {
      background-color: var(--tr-green);
    }

    .method-post {
      background-color: var(--tr-blue);
    }

    .endpoint-path {
      font-family: var(--tr-mono);
      font-size: 14px;
      font-weight: 700;
      color: var(--tr-navy);
      overflow-wrap: anywhere;
      min-width: 0;
    }

    .endpoint-title {
      flex: 1 1 220px;
      min-width: 0;
      font-size: 14px;
      color: var(--tr-muted);
      overflow-wrap: anywhere;
    }

    .endpoint-toggle {
      font-size: 12px;
      font-weight: 700;
      color: var(--tr-blue);
      margin-left: auto;
      white-space: nowrap;
    }

    .endpoint-body {
      border-top: 1px solid var(--tr-border);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      background-color: #FCFDFE;
      min-width: 0;
    }

    .endpoint-desc {
      margin: 0;
      font-size: 14px;
      color: var(--tr-navy);
      overflow-wrap: anywhere;
    }

    .meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      min-width: 0;
    }

    .meta-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      background-color: var(--tr-cream);
      color: var(--tr-navy);
      border: 1px solid var(--tr-border);
      overflow-wrap: anywhere;
      max-width: 100%;
    }

    .meta-pill-gold {
      background-color: var(--tr-gold);
      color: var(--tr-navy);
      border-color: #E29F00;
    }

    .meta-pill-green {
      background-color: var(--tr-green);
      color: var(--tr-white);
      border-color: var(--tr-green);
    }

    .meta-pill-error {
      background-color: var(--tr-danger-bg);
      color: var(--tr-danger);
      border-color: var(--tr-danger-border);
    }

    .action-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }

    .response-box {
      border: 1px solid var(--tr-border);
      border-radius: var(--tr-radius-sm);
      background-color: var(--tr-white);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }

    .response-box[hidden] {
      display: none;
    }

    .response-pre {
      margin: 0;
      padding: 12px;
      border-radius: var(--tr-radius-sm);
      background-color: var(--tr-navy);
      color: #F4F7FA;
      font-family: var(--tr-mono);
      font-size: 12px;
      line-height: 1.5;
      max-width: 100%;
      max-height: 360px;
      overflow: auto;
      white-space: pre;
    }

    .status-banner {
      padding: 14px 16px;
      border-radius: var(--tr-radius);
      border: 1px solid var(--tr-border);
      background-color: var(--tr-white);
      color: var(--tr-navy);
      font-size: 14px;
    }

    .status-banner-error {
      background-color: var(--tr-danger-bg);
      border-color: var(--tr-danger-border);
      color: var(--tr-danger);
    }

    .site-footer {
      max-width: 1120px;
      margin: 0 auto;
      padding: 0 20px 36px;
      color: var(--tr-muted);
      font-size: 13px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
    }

    @media (max-width: 600px) {
      .header-inner {
        padding: 20px 16px 24px;
      }

      .container {
        padding: 16px 14px 44px;
      }

      .panel,
      .endpoint-body {
        padding: 14px;
      }

      .endpoint-summary {
        padding: 12px 14px;
      }

      .endpoint-toggle {
        margin-left: 0;
      }

      .btn {
        width: 100%;
      }
    }
  </style>
</head>
<body>
  <a class="skip-link" href="#endpoints-root">Ir para os endpoints</a>

  <header class="site-header">
    <div class="header-inner">
      <div class="brand-row">
        <div class="brand-logo-wrap">
          <img
            class="brand-logo"
            src="/brand/logos/logo-horizontal-escuro.svg"
            alt="TupiniRocket"
            width="220"
            height="58"
          >
        </div>
        <p class="header-tagline">FROM DATA TO GROWTH</p>
      </div>

      <div class="header-copy">
        <h1>Documentação &amp; Explorer da API REST</h1>
        <p>
          Contrato oficial OpenAPI 3.1.0 com todos os endpoints de auditoria CRO,
          governança GA4, GTM, BigQuery, Split-Test, IA e experimentação estatística.
          Teste requisições diretamente no navegador com leitura de latência,
          X-Request-Id e cotas de rate limit.
        </p>
      </div>

      <div class="header-actions">
        <a class="btn btn-gold" href="/api/openapi.json" download="tupinirocket-openapi.json">
          Baixar OpenAPI JSON
        </a>
        <a class="btn btn-outline-light" href="/api/openapi.json" target="_blank" rel="noopener">
          Visualizar /api/openapi.json
        </a>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="summary-strip" aria-label="Resumo da API">
      <div class="stat-card">
        <span class="stat-label">Especificação</span>
        <span class="stat-value" id="stat-openapi">OpenAPI 3.1.0</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Endpoints REST</span>
        <span class="stat-value" id="stat-count">—</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Domínios / Tags</span>
        <span class="stat-value" id="stat-tags">—</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Limite JSON</span>
        <span class="stat-value">1 MB</span>
      </div>
    </section>

    <section class="panel" aria-labelledby="headers-heading">
      <h2 class="panel-title" id="headers-heading">Cabeçalhos opcionais para o Explorer</h2>
      <p class="panel-desc">
        Estes valores permanecem apenas em memória nesta aba do navegador e não são salvos em
        localStorage nem registrados em logs do servidor.
      </p>
      <div class="headers-grid">
        <div class="field">
          <label for="hdr-bearer">Authorization (Bearer Firebase ID Token)</label>
          <input id="hdr-bearer" type="password" autocomplete="off" placeholder="Opcional: eyJhbGci...">
        </div>
        <div class="field">
          <label for="hdr-ga4">x-ga4-access-token</label>
          <input id="hdr-ga4" type="password" autocomplete="off" placeholder="Opcional: token OAuth GA4">
        </div>
        <div class="field">
          <label for="hdr-ai-provider">x-ai-provider</label>
          <select id="hdr-ai-provider">
            <option value="">Padrão (local)</option>
            <option value="local">local</option>
            <option value="gemini">gemini</option>
            <option value="openai">openai</option>
          </select>
        </div>
        <div class="field">
          <label for="hdr-ai-key">x-ai-api-key</label>
          <input id="hdr-ai-key" type="password" autocomplete="off" placeholder="Opcional: chave do provedor">
        </div>
      </div>
    </section>

    <section class="panel toolbar" aria-label="Filtros de endpoints">
      <div class="field">
        <label for="search-input">Filtrar por rota, título ou descrição</label>
        <input id="search-input" type="search" placeholder="Ex.: stats, ga4, bigquery, compare-urls">
      </div>
      <div class="filter-chips" id="tag-filters" role="group" aria-label="Filtrar por tag"></div>
    </section>

    <section id="endpoints-root" aria-live="polite">
      <div class="status-banner" id="loading-banner">
        Carregando especificação em /api/openapi.json...
      </div>
    </section>

    <noscript>
      <div class="status-banner status-banner-error">
        Ative o JavaScript para usar o Explorer Interativo ou consulte o contrato bruto em
        <a href="/api/openapi.json">/api/openapi.json</a>.
      </div>
    </noscript>
  </main>

  <footer class="site-footer">
    <span>TupiniRocket • FROM DATA TO GROWTH</span>
    <span>Documentação 100% local e autocontida (zero CDN externo).</span>
  </footer>

  <script>
    (function () {
      'use strict';

      var root = document.getElementById('endpoints-root');
      var filtersEl = document.getElementById('tag-filters');
      var searchInput = document.getElementById('search-input');
      var statCount = document.getElementById('stat-count');
      var statTags = document.getElementById('stat-tags');
      var statOpenApi = document.getElementById('stat-openapi');

      var bearerInput = document.getElementById('hdr-bearer');
      var ga4Input = document.getElementById('hdr-ga4');
      var aiProviderInput = document.getElementById('hdr-ai-provider');
      var aiKeyInput = document.getElementById('hdr-ai-key');

      var state = {
        spec: null,
        operations: [],
        tagDescriptions: {},
        tagOrder: [],
        activeTag: 'ALL',
        query: '',
      };

      function clearNode(node) {
        while (node.firstChild) {
          node.removeChild(node.firstChild);
        }
      }

      function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (typeof text === 'string') node.textContent = text;
        return node;
      }

      function extractExampleJson(operation) {
        var content =
          operation &&
          operation.requestBody &&
          operation.requestBody.content &&
          operation.requestBody.content['application/json'];
        if (!content) return null;
        if (content.example !== undefined) {
          return JSON.stringify(content.example, null, 2);
        }
        return '{}';
      }

      function buildHeadersForRequest(hasBody) {
        var headers = { Accept: 'application/json' };
        if (hasBody) {
          headers['Content-Type'] = 'application/json';
        }
        var bearer = bearerInput.value.trim();
        if (bearer) {
          headers.Authorization = bearer.indexOf('Bearer ') === 0 ? bearer : 'Bearer ' + bearer;
        }
        var ga4Token = ga4Input.value.trim();
        if (ga4Token) {
          headers['x-ga4-access-token'] = ga4Token;
        }
        var aiProvider = aiProviderInput.value.trim();
        if (aiProvider) {
          headers['x-ai-provider'] = aiProvider;
        }
        var aiKey = aiKeyInput.value.trim();
        if (aiKey) {
          headers['x-ai-api-key'] = aiKey;
        }
        return headers;
      }

      function buildMetaChip(label, value, variantClass) {
        var chip = el('span', 'meta-pill' + (variantClass ? ' ' + variantClass : ''));
        chip.textContent = label + ': ' + value;
        return chip;
      }

      function renderEndpointCard(op) {
        var card = el('details', 'endpoint-card');

        var summary = el('summary', 'endpoint-summary');
        var methodLower = op.method.toLowerCase();
        var methodBadge = el(
          'span',
          'method-badge ' + (methodLower === 'get' ? 'method-get' : 'method-post'),
          op.method
        );
        var pathEl = el('code', 'endpoint-path', op.path);
        var titleEl = el('span', 'endpoint-title', op.summary || op.operationId || '');
        var toggleEl = el('span', 'endpoint-toggle', 'Testar Endpoint');

        summary.appendChild(methodBadge);
        summary.appendChild(pathEl);
        summary.appendChild(titleEl);
        summary.appendChild(toggleEl);
        card.appendChild(summary);

        var body = el('div', 'endpoint-body');
        if (op.description) {
          body.appendChild(el('p', 'endpoint-desc', op.description));
        }

        var responseCodes = Object.keys(op.responses || {});
        if (responseCodes.length > 0 || (op.parameters && op.parameters.length > 0)) {
          var metaRow = el('div', 'meta-row');
          responseCodes.forEach(function (code) {
            var variant = '';
            if (code.charAt(0) === '2') variant = 'meta-pill-green';
            else if (code === '429') variant = 'meta-pill-gold';
            else if (code.charAt(0) === '4' || code.charAt(0) === '5') variant = 'meta-pill-error';
            metaRow.appendChild(el('span', 'meta-pill ' + variant, 'HTTP ' + code));
          });
          (op.parameters || []).forEach(function (param) {
            if (param && param.in === 'header' && param.name) {
              metaRow.appendChild(el('span', 'meta-pill', 'Header: ' + param.name));
            }
          });
          body.appendChild(metaRow);
        }

        var exampleText = extractExampleJson(op);
        var textarea = null;
        if (exampleText !== null) {
          var field = el('div', 'field');
          var textareaId = 'payload-' + op.method.toLowerCase() + '-' + op.path.replace(/[^a-zA-Z0-9]+/g, '-');
          var label = el('label', '', 'Payload JSON da requisição');
          label.setAttribute('for', textareaId);
          textarea = el('textarea');
          textarea.id = textareaId;
          textarea.setAttribute('spellcheck', 'false');
          textarea.value = exampleText;
          field.appendChild(label);
          field.appendChild(textarea);
          body.appendChild(field);
        }

        var actionRow = el('div', 'action-row');
        var runBtn = el('button', 'btn btn-primary', 'Executar requisição');
        runBtn.type = 'button';
        actionRow.appendChild(runBtn);

        if (textarea !== null) {
          var resetBtn = el('button', 'btn btn-secondary', 'Restaurar exemplo');
          resetBtn.type = 'button';
          resetBtn.addEventListener('click', function () {
            textarea.value = exampleText;
          });
          actionRow.appendChild(resetBtn);
        }
        body.appendChild(actionRow);

        var responseBox = el('div', 'response-box');
        responseBox.hidden = true;
        var respMeta = el('div', 'meta-row');
        var respPre = el('pre', 'response-pre');
        responseBox.appendChild(respMeta);
        responseBox.appendChild(respPre);
        body.appendChild(responseBox);

        runBtn.addEventListener('click', function () {
          var hasBody = textarea !== null;
          var requestInit = {
            method: op.method,
            headers: buildHeadersForRequest(hasBody),
          };

          clearNode(respMeta);
          responseBox.hidden = false;

          if (hasBody) {
            try {
              var parsed = JSON.parse(textarea.value);
              requestInit.body = JSON.stringify(parsed);
            } catch (jsonErr) {
              respMeta.appendChild(buildMetaChip('Erro', 'JSON inválido no editor', 'meta-pill-error'));
              respPre.textContent = String(jsonErr && jsonErr.message ? jsonErr.message : jsonErr);
              return;
            }
          }

          runBtn.disabled = true;
          runBtn.textContent = 'Executando...';
          var startedAt = performance.now();

          fetch(op.path, requestInit)
            .then(function (res) {
              var latencyMs = Math.round((performance.now() - startedAt) * 100) / 100;
              return res.text().then(function (rawText) {
                var formatted = rawText;
                try {
                  formatted = JSON.stringify(JSON.parse(rawText), null, 2);
                } catch (_ignore) {
                  formatted = rawText || '(resposta vazia)';
                }

                var statusClass =
                  res.status >= 500
                    ? 'meta-pill-error'
                    : res.status >= 400
                      ? 'meta-pill-gold'
                      : 'meta-pill-green';

                respMeta.appendChild(
                  buildMetaChip('Status', res.status + (res.statusText ? ' ' + res.statusText : ''), statusClass)
                );
                respMeta.appendChild(buildMetaChip('Latência', latencyMs + ' ms', ''));
                respMeta.appendChild(
                  buildMetaChip('X-Request-Id', res.headers.get('x-request-id') || '—', '')
                );
                respMeta.appendChild(
                  buildMetaChip(
                    'X-RateLimit-Remaining',
                    res.headers.get('x-ratelimit-remaining') || '—',
                    ''
                  )
                );
                var policy = res.headers.get('x-ratelimit-policy');
                if (policy) {
                  respMeta.appendChild(buildMetaChip('Policy', policy, ''));
                }
                respPre.textContent = formatted;
              });
            })
            .catch(function (err) {
              respMeta.appendChild(buildMetaChip('Erro de rede', 'Falha ao executar fetch', 'meta-pill-error'));
              respPre.textContent = String(err && err.message ? err.message : err);
            })
            .finally(function () {
              runBtn.disabled = false;
              runBtn.textContent = 'Executar requisição';
            });
        });

        card.appendChild(body);
        return card;
      }

      function renderFilterChips() {
        clearNode(filtersEl);

        var allBtn = el('button', 'chip-btn', 'Todas (' + state.operations.length + ')');
        allBtn.type = 'button';
        allBtn.setAttribute('aria-pressed', state.activeTag === 'ALL' ? 'true' : 'false');
        allBtn.addEventListener('click', function () {
          state.activeTag = 'ALL';
          renderFilterChips();
          renderOperations();
        });
        filtersEl.appendChild(allBtn);

        state.tagOrder.forEach(function (tag) {
          var count = state.operations.filter(function (op) {
            return op.tag === tag;
          }).length;
          if (count === 0) return;
          var btn = el('button', 'chip-btn', tag + ' (' + count + ')');
          btn.type = 'button';
          btn.setAttribute('aria-pressed', state.activeTag === tag ? 'true' : 'false');
          btn.addEventListener('click', function () {
            state.activeTag = tag;
            renderFilterChips();
            renderOperations();
          });
          filtersEl.appendChild(btn);
        });
      }

      function renderOperations() {
        clearNode(root);
        var q = state.query.trim().toLowerCase();

        var filtered = state.operations.filter(function (op) {
          if (state.activeTag !== 'ALL' && op.tag !== state.activeTag) {
            return false;
          }
          if (!q) return true;
          var haystack = [op.method, op.path, op.summary, op.description, op.tag]
            .join(' ')
            .toLowerCase();
          return haystack.indexOf(q) !== -1;
        });

        if (filtered.length === 0) {
          root.appendChild(
            el('div', 'status-banner', 'Nenhum endpoint encontrado para o filtro selecionado.')
          );
          return;
        }

        var grouped = {};
        filtered.forEach(function (op) {
          if (!grouped[op.tag]) grouped[op.tag] = [];
          grouped[op.tag].push(op);
        });

        var wrapper = el('div', 'tag-section');
        wrapper.style.gap = '24px';

        state.tagOrder.forEach(function (tag) {
          var list = grouped[tag];
          if (!list || list.length === 0) return;

          var section = el('section', 'tag-section');
          var header = el('div', 'tag-header');
          header.appendChild(el('h2', '', tag));
          if (state.tagDescriptions[tag]) {
            header.appendChild(el('p', '', state.tagDescriptions[tag]));
          }
          section.appendChild(header);

          list.forEach(function (op) {
            section.appendChild(renderEndpointCard(op));
          });

          wrapper.appendChild(section);
        });

        root.appendChild(wrapper);
      }

      searchInput.addEventListener('input', function () {
        state.query = searchInput.value || '';
        renderOperations();
      });

      fetch('/api/openapi.json', { headers: { Accept: 'application/json' } })
        .then(function (res) {
          if (!res.ok) {
            throw new Error('HTTP ' + res.status + ' ao carregar /api/openapi.json');
          }
          return res.json();
        })
        .then(function (spec) {
          state.spec = spec;
          statOpenApi.textContent = 'OpenAPI ' + (spec.openapi || '3.1.0');

          (spec.tags || []).forEach(function (t) {
            if (t && t.name) {
              state.tagOrder.push(t.name);
              state.tagDescriptions[t.name] = t.description || '';
            }
          });

          var paths = spec.paths || {};
          Object.keys(paths).forEach(function (pathKey) {
            var item = paths[pathKey] || {};
            ['get', 'post', 'put', 'patch', 'delete'].forEach(function (method) {
              var op = item[method];
              if (!op) return;
              var tag =
                Array.isArray(op.tags) && op.tags.length > 0 ? op.tags[0] : 'Outros';
              if (state.tagOrder.indexOf(tag) === -1) {
                state.tagOrder.push(tag);
              }
              state.operations.push({
                method: method.toUpperCase(),
                path: pathKey,
                tag: tag,
                operationId: op.operationId || '',
                summary: op.summary || '',
                description: op.description || '',
                parameters: Array.isArray(op.parameters) ? op.parameters : [],
                requestBody: op.requestBody || null,
                responses: op.responses || {},
              });
            });
          });

          statCount.textContent = String(state.operations.length);
          statTags.textContent = String(
            state.tagOrder.filter(function (tag) {
              return state.operations.some(function (op) {
                return op.tag === tag;
              });
            }).length
          );

          renderFilterChips();
          renderOperations();
        })
        .catch(function (err) {
          clearNode(root);
          var box = el(
            'div',
            'status-banner status-banner-error',
            'Não foi possível carregar a especificação OpenAPI: ' +
              String(err && err.message ? err.message : err)
          );
          root.appendChild(box);
        });
    })();
  </script>
</body>
</html>
`;
}
