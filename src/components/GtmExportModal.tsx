import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  GtmExportRequest,
  GtmExportResponse,
  TrackingEventProposal,
} from '../types/growth';

export interface GtmExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  events: TrackingEventProposal[];
  onExported?: (filename: string, tagCount: number) => void;
}

type ExportScope = 'approved_implemented' | 'all';
type ModalTab = 'resources' | 'json';

function slugifyProjectName(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'projeto';
}

function buildLocalGtmExport(request: GtmExportRequest): GtmExportResponse {
  const safeMeasurementId = request.measurementId.trim() || 'G-XXXXXXXXXX';
  const safeContainerId =
    (request.containerPublicId ?? '').trim() || 'GTM-XXXXXXX';
  const safeProjectName = request.projectName.trim() || 'Projeto TupiniRocket';
  const events = request.events ?? [];

  const warnings: string[] = [];
  if (
    safeMeasurementId === 'G-XXXXXXXXXX' ||
    !/^G-[A-Z0-9]{6,}$/i.test(safeMeasurementId)
  ) {
    warnings.push(
      'Substitua o GA4 Measurement ID padrão (G-XXXXXXXXXX) pelo ID real da sua propriedade antes de publicar no GTM.'
    );
  }
  if (
    safeContainerId === 'GTM-XXXXXXX' ||
    !/^GTM-[A-Z0-9]{5,}$/i.test(safeContainerId)
  ) {
    warnings.push(
      'Informe o GTM Container ID da sua conta (ex.: GTM-ABC1234) para facilitar a conferência ao importar.'
    );
  }
  if (events.length === 0) {
    warnings.push(
      'Nenhum evento selecionado neste escopo; apenas a tag base de configuração GA4 será exportada.'
    );
  }

  const variableNameSet = new Set<string>();
  for (const ev of events) {
    for (const param of ev.parameters ?? []) {
      if (param.name?.trim()) {
        variableNameSet.add(param.name.trim());
      }
    }
  }
  const variableNames = Array.from(variableNameSet).sort((a, b) =>
    a.localeCompare(b)
  );

  const variables = variableNames.map((paramName, idx) => ({
    accountId: '0',
    containerId: '0',
    variableId: String(100 + idx + 1),
    name: `dlv - ${paramName}`,
    type: 'v',
    parameter: [
      {
        type: 'INTEGER',
        key: 'dataLayerVersion',
        value: '2',
      },
      {
        type: 'BOOLEAN',
        key: 'setDefaultValue',
        value: 'false',
      },
      {
        type: 'TEMPLATE',
        key: 'name',
        value: paramName,
      },
    ],
  }));

  const triggers = events.map((ev, idx) => ({
    accountId: '0',
    containerId: '0',
    triggerId: String(200 + idx + 1),
    name: `TRG - ${ev.eventName}`,
    type: 'CUSTOM_EVENT',
    customEventFilter: [
      {
        type: 'EQUALS',
        parameter: [
          {
            type: 'TEMPLATE',
            key: 'arg0',
            value: '{{_event}}',
          },
          {
            type: 'TEMPLATE',
            key: 'arg1',
            value: ev.eventName,
          },
        ],
      },
    ],
  }));

  const configTag = {
    accountId: '0',
    containerId: '0',
    tagId: '1',
    name: `GA4 - Config (${safeMeasurementId})`,
    type: 'googtag',
    parameter: [
      {
        type: 'TEMPLATE',
        key: 'tagId',
        value: safeMeasurementId,
      },
    ],
    firingTriggerId: ['2147479553'],
    tagFiringOption: 'ONCE_PER_EVENT',
  };

  const eventTags = events.map((ev, idx) => {
    const triggerId = String(200 + idx + 1);
    const paramRows = (ev.parameters ?? [])
      .filter((p) => p.name?.trim())
      .map((p) => ({
        type: 'MAP',
        map: [
          {
            type: 'TEMPLATE',
            key: 'name',
            value: p.name.trim(),
          },
          {
            type: 'TEMPLATE',
            key: 'value',
            value: `{{dlv - ${p.name.trim()}}}`,
          },
        ],
      }));

    const tagParameters: Record<string, unknown>[] = [
      {
        type: 'TEMPLATE',
        key: 'eventName',
        value: ev.eventName,
      },
      {
        type: 'TEMPLATE',
        key: 'measurementIdOverride',
        value: safeMeasurementId,
      },
    ];

    if (paramRows.length > 0) {
      tagParameters.push({
        type: 'LIST',
        key: 'eventSettingsTable',
        list: paramRows,
      });
    }

    return {
      accountId: '0',
      containerId: '0',
      tagId: String(idx + 2),
      name: `GA4 - ${ev.eventName}`,
      type: 'gaawe',
      parameter: tagParameters,
      firingTriggerId: [triggerId],
      tagFiringOption: 'ONCE_PER_EVENT',
    };
  });

  const tags = [configTag, ...eventTags];
  const exportDate = new Date().toISOString().slice(0, 10);
  const filename = `tupinirocket-gtm-${slugifyProjectName(safeProjectName)}-${exportDate}.json`;

  const containerJson: Record<string, unknown> = {
    exportFormatVersion: 2,
    exportTime: new Date().toISOString().replace('T', ' ').slice(0, 19),
    containerVersion: {
      path: 'accounts/0/containers/0/versions/0',
      accountId: '0',
      containerId: '0',
      containerVersionId: '0',
      name: `TupiniRocket — ${safeProjectName}`,
      description: `Plano de mensuração GA4 exportado pelo TupiniRocket (${events.length} eventos).`,
      container: {
        path: 'accounts/0/containers/0',
        accountId: '0',
        containerId: '0',
        name: safeProjectName,
        publicId: safeContainerId,
        usageContext: ['WEB'],
        tagManagerUrl: 'https://tagmanager.google.com/',
      },
      tag: tags,
      trigger: triggers,
      variable: variables,
      builtInVariable: [
        { accountId: '0', containerId: '0', type: 'EVENT', name: 'Event' },
        { accountId: '0', containerId: '0', type: 'PAGE_URL', name: 'Page URL' },
        {
          accountId: '0',
          containerId: '0',
          type: 'PAGE_HOSTNAME',
          name: 'Page Hostname',
        },
        { accountId: '0', containerId: '0', type: 'PAGE_PATH', name: 'Page Path' },
      ],
    },
  };

  return {
    filename,
    summary: {
      tagCount: tags.length,
      triggerCount: triggers.length,
      variableCount: variables.length,
      eventCount: events.length,
      measurementId: safeMeasurementId,
      containerPublicId: safeContainerId,
      eventsIncluded: events.map((ev) => ev.eventName),
      variableNames: variableNames.map((v) => `dlv - ${v}`),
      warnings,
    },
    containerJson,
  };
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    try {
      document.execCommand('copy');
      document.body.removeChild(el);
      return true;
    } catch {
      document.body.removeChild(el);
    }
  }
  return false;
}

export function GtmExportModal({
  isOpen,
  onClose,
  projectName,
  events,
  onExported,
}: GtmExportModalProps) {
  const baseId = useId();
  const [measurementId, setMeasurementId] = useState<string>('G-XXXXXXXXXX');
  const [containerPublicId, setContainerPublicId] =
    useState<string>('GTM-XXXXXXX');
  const [scope, setScope] = useState<ExportScope>('approved_implemented');
  const [activeTab, setActiveTab] = useState<ModalTab>('resources');
  const [copiedJson, setCopiedJson] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const approvedEvents = useMemo(
    () =>
      events.filter(
        (ev) => ev.status === 'approved' || ev.status === 'implemented'
      ),
    [events]
  );

  const hasApprovedOrImplemented = approvedEvents.length > 0;
  const effectiveScope: ExportScope = hasApprovedOrImplemented ? scope : 'all';

  const scopedEvents = useMemo(
    () => (effectiveScope === 'approved_implemented' ? approvedEvents : events),
    [effectiveScope, approvedEvents, events]
  );

  // Automatic fallback to "all" when there are no approved/implemented events
  useEffect(() => {
    if (!hasApprovedOrImplemented && scope === 'approved_implemented') {
      setScope('all');
    }
  }, [hasApprovedOrImplemented, scope]);

  // Reset UI feedback and manage focus restoration when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      setActiveTab('resources');
      setCopiedJson(false);
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [isOpen]);

  // Escape closes and Tab/Shift+Tab traps focus inside modal
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const requestPayload = useMemo<GtmExportRequest>(
    () => ({
      projectName,
      measurementId: measurementId.trim() || 'G-XXXXXXXXXX',
      containerPublicId: containerPublicId.trim() || 'GTM-XXXXXXX',
      events: scopedEvents,
    }),
    [projectName, measurementId, containerPublicId, scopedEvents]
  );

  const localExportData = useMemo(
    () => buildLocalGtmExport(requestPayload),
    [requestPayload]
  );

  const [exportData, setExportData] =
    useState<GtmExportResponse>(localExportData);

  // Instant local fallback + debounced POST /api/gtm/export
  useEffect(() => {
    setExportData(localExportData);
    if (!isOpen) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSyncing(true);
      try {
        const res = await fetch('/api/gtm/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(requestPayload),
        });
        if (!res.ok) return;
        const data = await res.json();
        const candidate = data?.export ?? data?.result ?? data;
        if (
          candidate &&
          typeof candidate.filename === 'string' &&
          candidate.summary &&
          typeof candidate.summary.tagCount === 'number' &&
          candidate.containerJson &&
          typeof candidate.containerJson === 'object'
        ) {
          setExportData(candidate as GtmExportResponse);
        }
      } catch {
        // Fallback local completo já aplicado
      } finally {
        if (!controller.signal.aborted) {
          setIsSyncing(false);
        }
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, localExportData, requestPayload]);

  const formattedJson = useMemo(
    () => JSON.stringify(exportData.containerJson, null, 2),
    [exportData.containerJson]
  );

  const resourceLists = useMemo(() => {
    const cv = (exportData.containerJson?.containerVersion ?? {}) as {
      tag?: Array<{ name?: string; type?: string }>;
      trigger?: Array<{ name?: string; type?: string }>;
      variable?: Array<{ name?: string; type?: string }>;
    };

    const tags = Array.isArray(cv.tag)
      ? cv.tag.map((t) => t.name).filter((n): n is string => Boolean(n))
      : [
          `GA4 - Config (${exportData.summary.measurementId})`,
          ...exportData.summary.eventsIncluded.map((ev) => `GA4 - ${ev}`),
        ];

    const triggers = Array.isArray(cv.trigger)
      ? cv.trigger.map((t) => t.name).filter((n): n is string => Boolean(n))
      : exportData.summary.eventsIncluded.map((ev) => `TRG - ${ev}`);

    const variables = Array.isArray(cv.variable)
      ? cv.variable.map((v) => v.name).filter((n): n is string => Boolean(n))
      : exportData.summary.variableNames;

    return { tags, triggers, variables };
  }, [exportData]);

  if (!isOpen) {
    return null;
  }

  const handleCopyJson = async () => {
    await copyToClipboard(formattedJson);
    setCopiedJson(true);
    window.setTimeout(() => {
      setCopiedJson(false);
    }, 2400);
  };

  const handleDownload = () => {
    const blob = new Blob([formattedJson], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exportData.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onExported?.(exportData.filename, exportData.summary.tagCount);
  };

  const titleId = `${baseId}-title`;
  const measurementInputId = `${baseId}-measurement-id`;
  const containerInputId = `${baseId}-container-id`;
  const tabResourcesId = `${baseId}-tab-resources`;
  const tabJsonId = `${baseId}-tab-json`;
  const panelId = `${baseId}-panel`;

  return (
    <div
      className="tr-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="tr-modal tr-gtm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="tr-modal-header">
          <div className="tr-modal-heading">
            <div className="tr-modal-badges">
              <span className="tr-badge tr-badge-navy">GTM JSON v2</span>
              <span className="tr-badge tr-badge-info" aria-live="polite">
                {isSyncing
                  ? 'Atualizando contêiner...'
                  : `${exportData.summary.eventCount} ${
                      exportData.summary.eventCount === 1 ? 'evento' : 'eventos'
                    } no pacote`}
              </span>
            </div>
            <h3 id={titleId} className="tr-modal-title">
              Exportar Contêiner GTM — {projectName}
            </h3>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="tr-btn tr-btn-ghost tr-modal-close"
            onClick={onClose}
            aria-label="Fechar janela de exportação GTM"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="tr-modal-body">
          <div className="tr-gtm-controls">
            <div className="tr-field">
              <label className="tr-label" htmlFor={measurementInputId}>
                GA4 Measurement ID
              </label>
              <input
                id={measurementInputId}
                className="tr-input"
                type="text"
                value={measurementId}
                placeholder="G-XXXXXXXXXX"
                onChange={(e) => setMeasurementId(e.target.value)}
              />
              <span className="tr-helper-text">
                ID da propriedade GA4 que receberá as tags exportadas.
              </span>
            </div>

            <div className="tr-field">
              <label className="tr-label" htmlFor={containerInputId}>
                GTM Container ID
              </label>
              <input
                id={containerInputId}
                className="tr-input"
                type="text"
                value={containerPublicId}
                placeholder="GTM-XXXXXXX"
                onChange={(e) => setContainerPublicId(e.target.value)}
              />
              <span className="tr-helper-text">
                Identificador público do contêiner no Google Tag Manager.
              </span>
            </div>

            <div className="tr-field tr-gtm-scope-field">
              <span className="tr-label" id={`${baseId}-scope-label`}>
                Escopo de exportação
              </span>
              <div
                className="tr-gtm-scope-group"
                role="group"
                aria-labelledby={`${baseId}-scope-label`}
              >
                <button
                  type="button"
                  disabled={!hasApprovedOrImplemented}
                  aria-pressed={effectiveScope === 'approved_implemented'}
                  className={`tr-gtm-scope-btn ${
                    effectiveScope === 'approved_implemented' ? 'is-active' : ''
                  }`}
                  onClick={() => setScope('approved_implemented')}
                >
                  Aprovados e implementados ({approvedEvents.length})
                </button>
                <button
                  type="button"
                  aria-pressed={effectiveScope === 'all'}
                  className={`tr-gtm-scope-btn ${
                    effectiveScope === 'all' ? 'is-active' : ''
                  }`}
                  onClick={() => setScope('all')}
                >
                  Todos os eventos do plano ({events.length})
                </button>
              </div>
              {!hasApprovedOrImplemented && (
                <span className="tr-helper-text">
                  Nenhum evento aprovado ou implementado no momento — fallback
                  automático para todos os eventos do plano.
                </span>
              )}
            </div>
          </div>

          <div className="tr-gtm-kpi-grid" aria-label="Resumo do contêiner GTM">
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Tags GA4</span>
              <strong className="tr-kpi-value">
                {exportData.summary.tagCount}
              </strong>
              <span className="tr-kpi-hint">1 config + eventos</span>
            </div>

            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Triggers</span>
              <strong className="tr-kpi-value">
                {exportData.summary.triggerCount}
              </strong>
              <span className="tr-kpi-hint">eventos personalizados</span>
            </div>

            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Variáveis Data Layer</span>
              <strong className="tr-kpi-value">
                {exportData.summary.variableCount}
              </strong>
              <span className="tr-kpi-hint">parâmetros mapeados</span>
            </div>
          </div>

          {exportData.summary.warnings.length > 0 && (
            <div className="tr-gtm-warnings" role="status" aria-live="polite">
              {exportData.summary.warnings.map((warning) => (
                <div key={warning} className="tr-notice-box">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                  <span>{warning}</span>
                </div>
              ))}
            </div>
          )}

          <div
            className="tr-tabs"
            role="tablist"
            aria-label="Visualizações do contêiner GTM"
          >
            <button
              id={tabResourcesId}
              type="button"
              role="tab"
              aria-selected={activeTab === 'resources'}
              aria-controls={panelId}
              className={`tr-tab ${
                activeTab === 'resources' ? 'tr-tab-active' : ''
              }`}
              onClick={() => setActiveTab('resources')}
            >
              Recursos do Container
            </button>
            <button
              id={tabJsonId}
              type="button"
              role="tab"
              aria-selected={activeTab === 'json'}
              aria-controls={panelId}
              className={`tr-tab ${activeTab === 'json' ? 'tr-tab-active' : ''}`}
              onClick={() => setActiveTab('json')}
            >
              Prévia JSON
            </button>
          </div>

          {activeTab === 'resources' ? (
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={tabResourcesId}
              className="tr-gtm-resources"
            >
              <div className="tr-gtm-steps-box">
                <h4 className="tr-gtm-steps-title">
                  Como importar no Google Tag Manager
                </h4>
                <ol className="tr-gtm-steps-list">
                  <li>
                    Acesse <strong>GTM → Admin → Importar contêiner</strong>
                  </li>
                  <li>
                    Clique em <strong>Escolher arquivo</strong> e selecione{' '}
                    <code>{exportData.filename}</code>
                  </li>
                  <li>
                    Escolha <strong>Espaço de trabalho existente</strong> e
                    marque <strong>Mesclar</strong> para preservar suas tags
                    atuais
                  </li>
                </ol>
              </div>

              <div className="tr-gtm-resource-group">
                <h4 className="tr-gtm-resource-title">
                  Tags GA4 ({resourceLists.tags.length})
                </h4>
                <ul className="tr-gtm-resource-list">
                  {resourceLists.tags.map((tagName) => (
                    <li key={tagName} className="tr-gtm-resource-item">
                      <code>{tagName}</code>
                      <span className="tr-gtm-resource-meta">Tag GA4</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="tr-gtm-resource-group">
                <h4 className="tr-gtm-resource-title">
                  Triggers ({resourceLists.triggers.length})
                </h4>
                {resourceLists.triggers.length > 0 ? (
                  <ul className="tr-gtm-resource-list">
                    {resourceLists.triggers.map((triggerName) => (
                      <li key={triggerName} className="tr-gtm-resource-item">
                        <code>{triggerName}</code>
                        <span className="tr-gtm-resource-meta">
                          Evento personalizado
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="tr-helper-text">
                    Nenhum trigger de evento personalizado neste escopo.
                  </p>
                )}
              </div>

              <div className="tr-gtm-resource-group">
                <h4 className="tr-gtm-resource-title">
                  Variáveis Data Layer ({resourceLists.variables.length})
                </h4>
                {resourceLists.variables.length > 0 ? (
                  <ul className="tr-gtm-resource-list">
                    {resourceLists.variables.map((varName) => (
                      <li key={varName} className="tr-gtm-resource-item">
                        <code>{varName}</code>
                        <span className="tr-gtm-resource-meta">
                          Data Layer v2
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="tr-helper-text">
                    Nenhum parâmetro adicional mapeado nos eventos selecionados.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={tabJsonId}
              className="tr-code-wrap"
            >
              <div className="tr-code-header">
                <span className="tr-code-lang">GTM JSON v2</span>
                <button
                  type="button"
                  className={`tr-btn ${
                    copiedJson ? 'tr-btn-gold' : 'tr-btn-primary'
                  }`}
                  onClick={handleCopyJson}
                >
                  {copiedJson ? (
                    <>
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      <span>Copiado!</span>
                    </>
                  ) : (
                    <>
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect
                          x="9"
                          y="9"
                          width="13"
                          height="13"
                          rx="2"
                          ry="2"
                        />
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
                      <span>Copiar JSON</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="tr-code-block">
                <code>{formattedJson}</code>
              </pre>
            </div>
          )}
        </div>

        <div className="tr-modal-footer">
          <span className="tr-sr-status" aria-live="polite">
            {copiedJson ? 'JSON do contêiner copiado para a área de transferência.' : ''}
          </span>
          <button
            type="button"
            className="tr-btn tr-btn-ghost"
            onClick={onClose}
          >
            Fechar
          </button>
          <button
            type="button"
            className="tr-btn tr-btn-primary"
            onClick={handleDownload}
          >
            Baixar Container GTM (.json)
          </button>
        </div>
      </div>
    </div>
  );
}
