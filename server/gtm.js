const EVENT_NAME_REGEX = /^[a-z][a-z0-9_]{1,39}$/;
const PARAM_NAME_REGEX = /^[a-z][a-z0-9_]{0,39}$/;
const MEASUREMENT_ID_REGEX = /^G-[A-Z0-9]{6,12}$/;
const CONTAINER_PUBLIC_ID_REGEX = /^GTM-[A-Z0-9]{5,10}$/;

const DEFAULT_MEASUREMENT_ID = 'G-XXXXXXXXXX';
const DEFAULT_CONTAINER_PUBLIC_ID = 'GTM-XXXXXXX';
const MAX_GTM_EVENTS = 200;

class GtmExportError extends Error {
  constructor(message, code = 'GTM_EXPORT_ERROR', status = 400) {
    super(message);
    this.name = 'GtmExportError';
    this.code = code;
    this.status = status;
  }
}

function formatGtmExportTime(date = new Date()) {
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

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

function sanitizeEventName(rawName) {
  if (typeof rawName !== 'string') return '';
  const trimmed = rawName.trim();
  if (!trimmed) return '';
  if (EVENT_NAME_REGEX.test(trimmed)) return trimmed;

  const sanitized = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/g, '');

  return EVENT_NAME_REGEX.test(sanitized) ? sanitized : '';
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
        `O campo parametersJson do evento "${eventName}" não é uma lista válida; parâmetros ignorados.`,
      );
    } catch {
      warnings.push(
        `Não foi possível interpretar parametersJson do evento "${eventName}"; parâmetros ignorados.`,
      );
    }
  }
  return [];
}

/**
 * Gera um contêiner oficial Google Tag Manager (exportFormatVersion: 2)
 * contendo pasta, variáveis integradas, constante de Measurement ID,
 * Data Layer Variables deduplicadas, acionadores Custom Event e tags GA4.
 */
export function buildGtmContainer({
  projectName = '',
  measurementId = '',
  containerPublicId = '',
  events = [],
} = {}) {
  const warnings = [];
  const safeProjectName =
    typeof projectName === 'string' && projectName.trim()
      ? projectName.trim().slice(0, 120)
      : 'Projeto';

  const rawMeasurementId =
    typeof measurementId === 'string' ? measurementId.trim().toUpperCase() : '';
  const normalizedMeasurementId = rawMeasurementId || DEFAULT_MEASUREMENT_ID;

  if (!rawMeasurementId) {
    warnings.push(
      `Measurement ID não informado; foi usado o placeholder "${DEFAULT_MEASUREMENT_ID}". Atualize a variável "GA4 - Measurement ID" no GTM antes de publicar.`,
    );
  } else if (!MEASUREMENT_ID_REGEX.test(normalizedMeasurementId)) {
    warnings.push(
      `Measurement ID "${normalizedMeasurementId}" fora do formato padrão do GA4 (ex.: G-ABC1234567). Confira o valor antes de publicar no GTM.`,
    );
  }

  const rawContainerPublicId =
    typeof containerPublicId === 'string'
      ? containerPublicId.trim().toUpperCase()
      : '';
  const normalizedContainerPublicId =
    rawContainerPublicId || DEFAULT_CONTAINER_PUBLIC_ID;

  if (
    rawContainerPublicId &&
    !CONTAINER_PUBLIC_ID_REGEX.test(normalizedContainerPublicId)
  ) {
    warnings.push(
      `ID público do contêiner "${normalizedContainerPublicId}" fora do formato padrão (ex.: GTM-ABC1234).`,
    );
  }

  if (!Array.isArray(events) || events.length === 0) {
    throw new GtmExportError(
      'Nenhum evento foi fornecido para exportação do contêiner GTM.',
      'EMPTY_GTM_EVENTS',
      400,
    );
  }

  const candidateEvents =
    events.length > MAX_GTM_EVENTS ? events.slice(0, MAX_GTM_EVENTS) : events;
  if (events.length > MAX_GTM_EVENTS) {
    warnings.push(
      `A lista excedeu ${MAX_GTM_EVENTS} eventos; apenas os primeiros ${MAX_GTM_EVENTS} foram processados.`,
    );
  }

  const seenEventNames = new Set();
  const normalizedEvents = [];

  for (let i = 0; i < candidateEvents.length; i += 1) {
    const rawEvent = candidateEvents[i];
    if (!rawEvent || typeof rawEvent !== 'object') {
      warnings.push(`Entrada de evento na posição ${i + 1} ignorada por formato inválido.`);
      continue;
    }

    const originalName =
      typeof rawEvent.eventName === 'string' ? rawEvent.eventName.trim() : '';
    if (!originalName) {
      warnings.push(`Evento na posição ${i + 1} ignorado por estar sem eventName.`);
      continue;
    }

    const eventName = sanitizeEventName(originalName);
    if (!eventName) {
      warnings.push(
        `Evento "${originalName}" ignorado: o nome não pôde ser convertido para snake_case válido do GA4 (/^[a-z][a-z0-9_]{1,39}$/).`,
      );
      continue;
    }

    if (eventName !== originalName) {
      warnings.push(
        `Evento "${originalName}" normalizado para "${eventName}" para seguir o padrão snake_case do GA4.`,
      );
    }

    if (seenEventNames.has(eventName)) {
      warnings.push(
        `Evento duplicado "${eventName}" ignorado (já incluído no contêiner).`,
      );
      continue;
    }

    seenEventNames.add(eventName);

    const rawParams = extractRawParameters(rawEvent, eventName, warnings);
    const seenEventParams = new Set();
    const validParamNames = [];

    for (const rawParam of rawParams) {
      const paramName =
        typeof rawParam === 'string'
          ? rawParam.trim()
          : typeof rawParam?.name === 'string'
            ? rawParam.name.trim()
            : '';

      if (!paramName) {
        continue;
      }

      if (!PARAM_NAME_REGEX.test(paramName)) {
        warnings.push(
          `Parâmetro "${paramName}" do evento "${eventName}" ignorado: use snake_case com letras minúsculas, números e underscore (máx. 40 caracteres).`,
        );
        continue;
      }

      if (!seenEventParams.has(paramName)) {
        seenEventParams.add(paramName);
        validParamNames.push(paramName);
      }
    }

    normalizedEvents.push({ eventName, params: validParamNames });
  }

  if (normalizedEvents.length === 0) {
    throw new GtmExportError(
      'Nenhum evento válido em snake_case restou para gerar o contêiner GTM.',
      'EMPTY_GTM_EVENTS',
      400,
    );
  }

  const folder = [
    {
      accountId: '0',
      containerId: '0',
      folderId: '1',
      name: 'TupiniRocket — GA4 Events',
    },
  ];

  const builtInVariable = [
    { accountId: '0', containerId: '0', type: 'PAGE_URL', name: 'Page URL' },
    { accountId: '0', containerId: '0', type: 'PAGE_PATH', name: 'Page Path' },
    { accountId: '0', containerId: '0', type: 'CLICK_TEXT', name: 'Click Text' },
    { accountId: '0', containerId: '0', type: 'EVENT', name: 'Event' },
  ];

  const variable = [
    {
      accountId: '0',
      containerId: '0',
      variableId: '1',
      name: 'GA4 - Measurement ID',
      type: 'c',
      parameter: [
        { type: 'TEMPLATE', key: 'value', value: normalizedMeasurementId },
      ],
      parentFolderId: '1',
    },
  ];

  const createdDlvParams = new Set();
  let nextVariableId = 2;

  for (const ev of normalizedEvents) {
    for (const paramName of ev.params) {
      if (createdDlvParams.has(paramName)) {
        continue;
      }
      createdDlvParams.add(paramName);
      variable.push({
        accountId: '0',
        containerId: '0',
        variableId: String(nextVariableId),
        name: `dlv - ${paramName}`,
        type: 'v',
        parameter: [
          { type: 'INTEGER', key: 'dataLayerVersion', value: '2' },
          { type: 'BOOLEAN', key: 'setDefaultValue', value: 'false' },
          { type: 'TEMPLATE', key: 'name', value: paramName },
        ],
        parentFolderId: '1',
      });
      nextVariableId += 1;
    }
  }

  const trigger = [];
  const tag = [];
  const eventsIncluded = [];

  for (let i = 0; i < normalizedEvents.length; i += 1) {
    const ev = normalizedEvents[i];
    const idStr = String(i + 1);
    eventsIncluded.push(ev.eventName);

    trigger.push({
      accountId: '0',
      containerId: '0',
      triggerId: idStr,
      name: `TRG - ${ev.eventName}`,
      type: 'CUSTOM_EVENT',
      customEventFilter: [
        {
          type: 'EQUALS',
          parameter: [
            { type: 'TEMPLATE', key: 'arg0', value: '{{_event}}' },
            { type: 'TEMPLATE', key: 'arg1', value: ev.eventName },
          ],
        },
      ],
      parentFolderId: '1',
    });

    const tagParameters = [
      { type: 'BOOLEAN', key: 'sendEcommerceData', value: 'false' },
      {
        type: 'TEMPLATE',
        key: 'measurementIdOverride',
        value: '{{GA4 - Measurement ID}}',
      },
      { type: 'TEMPLATE', key: 'eventName', value: ev.eventName },
    ];

    if (ev.params.length > 0) {
      tagParameters.push({
        type: 'LIST',
        key: 'eventSettingsTable',
        list: ev.params.map((paramName) => ({
          type: 'MAP',
          map: [
            { type: 'TEMPLATE', key: 'parameter', value: paramName },
            {
              type: 'TEMPLATE',
              key: 'parameterValue',
              value: `{{dlv - ${paramName}}}`,
            },
          ],
        })),
      });
    }

    tag.push({
      accountId: '0',
      containerId: '0',
      tagId: idStr,
      name: `GA4 - ${ev.eventName}`,
      type: 'gaawe',
      parameter: tagParameters,
      firingTriggerId: [idStr],
      tagFiringOption: 'ONCE_PER_EVENT',
      parentFolderId: '1',
    });
  }

  const containerJson = {
    exportFormatVersion: 2,
    exportTime: formatGtmExportTime(),
    containerVersion: {
      path: 'accounts/0/containers/0/versions/0',
      accountId: '0',
      containerId: '0',
      containerVersionId: '0',
      name: `TupiniRocket — ${safeProjectName}`,
      container: {
        path: 'accounts/0/containers/0',
        accountId: '0',
        containerId: '0',
        name: safeProjectName,
        publicId: normalizedContainerPublicId,
        usageContext: ['WEB'],
      },
      folder,
      builtInVariable,
      variable,
      trigger,
      tag,
    },
  };

  return {
    filename: `gtm-container-${slugify(safeProjectName)}.json`,
    summary: {
      tagCount: tag.length,
      triggerCount: trigger.length,
      variableCount: variable.length,
      eventCount: eventsIncluded.length,
      measurementId: normalizedMeasurementId,
      containerPublicId: normalizedContainerPublicId,
      eventsIncluded,
      variableNames: variable.map((item) => item.name),
      warnings,
    },
    containerJson,
  };
}
