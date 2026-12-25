import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  FUNNEL_STAGE_LABELS,
  PRIORITY_LABELS,
  type TrackingEventParameter,
  type TrackingEventProposal,
} from '../types/growth';

export interface SnippetModalProps {
  event: TrackingEventProposal | null;
  isOpen: boolean;
  onClose: () => void;
}

type SnippetTab = 'gtag' | 'gtm' | 'json';

function formatParamLiteral(param: TrackingEventParameter): string {
  const raw = (param.example ?? '').trim();
  if (param.type === 'number') {
    const num = Number(raw.replace(',', '.'));
    return Number.isFinite(num) && raw !== '' ? String(num) : '0';
  }
  if (param.type === 'boolean') {
    return raw.toLowerCase() === 'false' ? 'false' : 'true';
  }
  return JSON.stringify(raw || `exemplo_${param.name}`);
}

function buildGtagSnippet(event: TrackingEventProposal): string {
  const params = event.parameters ?? [];
  const lines = params.map(
    (p) =>
      `  ${JSON.stringify(p.name)}: ${formatParamLiteral(p)}, // ${p.description} (${p.type})`
  );

  const payloadBlock =
    lines.length > 0 ? `{\n${lines.join('\n')}\n}` : `{}`;

  return [
    `// TupiniRocket — Google Tag / GA4`,
    `// Evento: ${event.eventName}`,
    `// Gatilho: ${event.trigger}`,
    `gtag('event', ${JSON.stringify(event.eventName)}, ${payloadBlock});`,
  ].join('\n');
}

function buildGtmSnippet(event: TrackingEventProposal): string {
  const params = event.parameters ?? [];
  const stageLabel = FUNNEL_STAGE_LABELS[event.funnelStage] ?? event.funnelStage;
  const priorityLabel = PRIORITY_LABELS[event.priority] ?? event.priority;

  const paramLines = params.map(
    (p) =>
      `  ${JSON.stringify(p.name)}: ${formatParamLiteral(p)}, // ${p.description} (${p.type})`
  );

  const fields = [
    `  event: ${JSON.stringify(event.eventName)},`,
    ...paramLines,
  ].join('\n');

  return [
    `// TupiniRocket — Google Tag Manager (GTM)`,
    `// Etapa: ${stageLabel} | Prioridade: ${priorityLabel}`,
    `// Gatilho: ${event.trigger}`,
    `window.dataLayer = window.dataLayer || [];`,
    `window.dataLayer.push({`,
    fields,
    `});`,
  ].join('\n');
}

function buildJsonSpec(event: TrackingEventProposal): string {
  return JSON.stringify(
    {
      eventName: event.eventName,
      funnelStage: event.funnelStage,
      priority: event.priority,
      trigger: event.trigger,
      rationale: event.rationale,
      parameters: event.parameters ?? [],
    },
    null,
    2
  );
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

export function SnippetModal({ event, isOpen, onClose }: SnippetModalProps) {
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<SnippetTab>('gtag');
  const [copiedTab, setCopiedTab] = useState<SnippetTab | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Reset tab and copy state whenever a new event modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab('gtag');
      setCopiedTab(null);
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
  }, [isOpen, event?.id]);

  // Close on Escape and trap Tab inside modal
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

  const snippets = useMemo(() => {
    if (!event) {
      return { gtag: '', gtm: '', json: '' };
    }
    return {
      gtag: buildGtagSnippet(event),
      gtm: buildGtmSnippet(event),
      json: buildJsonSpec(event),
    };
  }, [event]);

  if (!isOpen || !event) {
    return null;
  }

  const currentCode = snippets[activeTab];
  const isCopied = copiedTab === activeTab;

  const handleCopy = async () => {
    await copyToClipboard(currentCode);
    setCopiedTab(activeTab);
    window.setTimeout(() => {
      setCopiedTab((prev) => (prev === activeTab ? null : prev));
    }, 2400);
  };

  const titleId = `${baseId}-title`;
  const tabGtagId = `${baseId}-tab-gtag`;
  const tabGtmId = `${baseId}-tab-gtm`;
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
        className="tr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="tr-modal-header">
          <div className="tr-modal-heading">
            <div className="tr-modal-badges">
              <span className="tr-badge tr-badge-navy">
                {FUNNEL_STAGE_LABELS[event.funnelStage] ?? event.funnelStage}
              </span>
              <span className="tr-badge tr-badge-gold">
                Prioridade {PRIORITY_LABELS[event.priority] ?? event.priority}
              </span>
            </div>
            <h3 id={titleId} className="tr-modal-title">
              Implementação do evento <code>{event.eventName}</code>
            </h3>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="tr-btn tr-btn-ghost tr-modal-close"
            onClick={onClose}
            aria-label="Fechar janela de implementação"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="tr-modal-body">
          <div className="tr-modal-meta">
            <p className="tr-modal-meta-row">
              <strong>Gatilho recomendado:</strong> {event.trigger}
            </p>
            <p className="tr-modal-meta-row">
              <strong>Racional de crescimento:</strong> {event.rationale}
            </p>
          </div>

          <div
            className="tr-tabs"
            role="tablist"
            aria-label="Formatos de implementação do evento"
          >
            <button
              id={tabGtagId}
              type="button"
              role="tab"
              aria-selected={activeTab === 'gtag'}
              aria-controls={panelId}
              className={`tr-tab ${activeTab === 'gtag' ? 'tr-tab-active' : ''}`}
              onClick={() => setActiveTab('gtag')}
            >
              gtag(&apos;event&apos;)
            </button>
            <button
              id={tabGtmId}
              type="button"
              role="tab"
              aria-selected={activeTab === 'gtm'}
              aria-controls={panelId}
              className={`tr-tab ${activeTab === 'gtm' ? 'tr-tab-active' : ''}`}
              onClick={() => setActiveTab('gtm')}
            >
              dataLayer.push (GTM)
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
              Especificação JSON
            </button>
          </div>

          <div
            id={panelId}
            role="tabpanel"
            aria-labelledby={
              activeTab === 'gtag'
                ? tabGtagId
                : activeTab === 'gtm'
                  ? tabGtmId
                  : tabJsonId
            }
            className="tr-code-wrap"
          >
            <div className="tr-code-header">
              <span className="tr-code-lang">
                {activeTab === 'json'
                  ? 'Schema JSON'
                  : activeTab === 'gtm'
                    ? 'GTM · dataLayer'
                    : 'GA4 · gtag'}
              </span>

              <button
                type="button"
                className={`tr-btn ${isCopied ? 'tr-btn-gold' : 'tr-btn-primary'}`}
                onClick={handleCopy}
              >
                {isCopied ? (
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
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    <span>Copiar código</span>
                  </>
                )}
              </button>
            </div>

            <pre className="tr-code-block">
              <code>{currentCode}</code>
            </pre>
          </div>

          {event.parameters && event.parameters.length > 0 && (
            <div className="tr-param-section">
              <h4 className="tr-param-title">Parâmetros esperados</h4>
              <ul className="tr-param-list">
                {event.parameters.map((param) => (
                  <li key={param.name} className="tr-param-item">
                    <div className="tr-param-head">
                      <code className="tr-param-name">{param.name}</code>
                      <span className="tr-badge tr-badge-info">{param.type}</span>
                    </div>
                    <p className="tr-param-desc">{param.description}</p>
                    <span className="tr-param-example">
                      Exemplo: <code>{param.example}</code>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="tr-modal-footer">
          <span className="tr-sr-status" aria-live="polite">
            {isCopied ? 'Trecho copiado para a área de transferência.' : ''}
          </span>
          <button
            type="button"
            className="tr-btn tr-btn-ghost"
            onClick={onClose}
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
