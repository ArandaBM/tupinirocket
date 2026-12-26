const GA4_ADMIN_TIMEOUT_MS = 8000;
const GA4_ADMIN_ENDPOINT =
  'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=50';
const ANALYTICS_READONLY_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';

export class Ga4AdminError extends Error {
  constructor(message, code = 'GA4_ADMIN_ERROR', status = 400) {
    super(message);
    this.name = 'Ga4AdminError';
    this.code = code;
    this.status = status;
  }
}

const SANDBOX_PROPERTIES = [
  {
    propertyId: '412893011',
    displayName: 'PulseCRM Web',
    accountName: 'PulseCRM Brasil',
    propertyType: 'PROPERTY_TYPE_ORDINARY',
  },
  {
    propertyId: '509218442',
    displayName: 'VerdeCasa E-commerce',
    accountName: 'Grupo VerdeCasa',
    propertyType: 'PROPERTY_TYPE_ORDINARY',
  },
  {
    propertyId: '631445908',
    displayName: 'FalaPro B2B',
    accountName: 'FalaPro Tecnologia',
    propertyType: 'PROPERTY_TYPE_ORDINARY',
  },
  {
    propertyId: '745210389',
    displayName: 'GuiaFinanças Portal',
    accountName: 'GuiaFinanças Mídia',
    propertyType: 'PROPERTY_TYPE_ORDINARY',
  },
];

function sanitizeErrorDetail(rawText, token) {
  if (!rawText) return '';
  let text = String(rawText);
  if (token) {
    text = text.split(token).join('[REDIGIDO]');
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 180);
}

/**
 * Retorna uma lista realista de propriedades GA4 em modo sandbox para uso imediato sem OAuth.
 */
export function buildSandboxGa4Properties() {
  return {
    source: 'sandbox_demo',
    properties: SANDBOX_PROPERTIES.map((prop) => ({ ...prop })),
    note: `Propriedades demonstrativas do modo sandbox. Para listar suas propriedades reais do Google Analytics 4, conecte um token OAuth com o escopo ${ANALYTICS_READONLY_SCOPE}.`,
  };
}

/**
 * Lista propriedades GA4 acessíveis via Google Analytics Admin API v1beta (accountSummaries).
 * Nunca registra, armazena ou devolve o accessToken em logs, respostas ou mensagens de erro.
 */
export async function listGa4Properties({ accessToken = '', useSandbox = false } = {}) {
  const token = typeof accessToken === 'string' ? accessToken.trim() : '';

  if (useSandbox === true || !token) {
    return buildSandboxGa4Properties();
  }

  if (/[\r\n]/.test(token)) {
    throw new Ga4AdminError(
      'Formato de token OAuth inválido. Remova quebras de linha e tente novamente.',
      'GA4_ADMIN_INVALID_TOKEN',
      400,
    );
  }

  let response;
  try {
    response = await fetch(GA4_ADMIN_ENDPOINT, {
      method: 'GET',
      signal: AbortSignal.timeout(GA4_ADMIN_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Ga4AdminError(
        'Tempo limite de 8 segundos excedido ao listar propriedades na API Admin do GA4.',
        'GA4_ADMIN_TIMEOUT',
        504,
      );
    }
    throw new Ga4AdminError(
      'Falha de rede ao consultar o Google Analytics Admin API.',
      'GA4_ADMIN_NETWORK_ERROR',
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
      throw new Ga4AdminError(
        `Token OAuth inválido ou expirado para listar propriedades GA4. Gere um novo token incluindo o escopo ${ANALYTICS_READONLY_SCOPE}.`,
        'GA4_ADMIN_UNAUTHORIZED',
        401,
      );
    }

    if (response.status === 403) {
      throw new Ga4AdminError(
        `Sem permissão para listar propriedades na API Admin do GA4. Inclua o escopo ${ANALYTICS_READONLY_SCOPE} no token OAuth e confirme se a Google Analytics Admin API está habilitada para a conta.`,
        'GA4_ADMIN_FORBIDDEN',
        403,
      );
    }

    if (response.status === 404) {
      throw new Ga4AdminError(
        'Endpoint de listagem de propriedades do Google Analytics Admin API não encontrado.',
        'GA4_ADMIN_NOT_FOUND',
        404,
      );
    }

    const detail = sanitizeErrorDetail(apiMessage, token);
    const suffix = detail ? ` (${detail})` : '';
    throw new Ga4AdminError(
      `O Google Analytics Admin API retornou erro HTTP ${response.status}${suffix}.`,
      'GA4_ADMIN_API_ERROR',
      response.status >= 400 && response.status < 500 ? 400 : 502,
    );
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Ga4AdminError(
      'Resposta inválida recebida do Google Analytics Admin API.',
      'GA4_ADMIN_INVALID_RESPONSE',
      502,
    );
  }

  const summaries = Array.isArray(data?.accountSummaries) ? data.accountSummaries : [];
  const seenIds = new Set();
  const properties = [];

  for (const accountSummary of summaries) {
    const accountName = String(
      accountSummary?.displayName || accountSummary?.account || 'Conta GA4',
    ).trim();
    const propertySummaries = Array.isArray(accountSummary?.propertySummaries)
      ? accountSummary.propertySummaries
      : [];

    for (const prop of propertySummaries) {
      const rawProperty = String(prop?.property || '').trim();
      const propertyId = rawProperty.replace(/^properties\//, '').trim();
      if (!propertyId || seenIds.has(propertyId)) continue;

      seenIds.add(propertyId);
      properties.push({
        propertyId,
        displayName: String(prop?.displayName || `Propriedade ${propertyId}`).trim(),
        accountName,
        propertyType: String(prop?.propertyType || 'PROPERTY_TYPE_ORDINARY').trim(),
      });
    }
  }

  const note =
    properties.length === 0
      ? `Nenhuma propriedade GA4 encontrada para esta conta. Verifique se a conta possui acesso de Leitor e se o token inclui o escopo ${ANALYTICS_READONLY_SCOPE}.`
      : `${properties.length} ${properties.length === 1 ? 'propriedade GA4 carregada' : 'propriedades GA4 carregadas'} ao vivo via Google Analytics Admin API.`;

  return {
    source: 'ga4_admin_live',
    properties,
    note,
  };
}
