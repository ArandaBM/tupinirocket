import React, { useMemo, useState } from 'react';
import { EXPERIMENT_STATUS_LABELS, type ExperimentProposal } from '../types/growth';

export interface VariantPreviewProps {
  experiment: ExperimentProposal;
  pageUrl?: string;
  onCopySpec?: (text: string) => void;
}

type PreviewMode = 'split' | 'control' | 'variant';

function extractDomain(rawUrl?: string): string {
  if (!rawUrl || !rawUrl.trim()) {
    return 'pagina-analisada.com.br';
  }
  try {
    const normalized = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    const parsed = new URL(normalized);
    return parsed.hostname + (parsed.pathname !== '/' ? parsed.pathname : '');
  } catch {
    return rawUrl.replace(/^https?:\/\//, '');
  }
}

function isButtonLikeTarget(target: string): boolean {
  const lower = target.toLowerCase();
  return (
    lower.includes('cta') ||
    lower.includes('botão') ||
    lower.includes('botao') ||
    lower.includes('button') ||
    lower.includes('submit') ||
    lower.includes('link')
  );
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      document.body.removeChild(textarea);
      return true;
    } catch {
      document.body.removeChild(textarea);
    }
  }
  return false;
}

export function VariantPreview({
  experiment,
  pageUrl,
  onCopySpec,
}: VariantPreviewProps) {
  const [viewMode, setViewMode] = useState<PreviewMode>('split');
  const [copied, setCopied] = useState<boolean>(false);

  const domain = useMemo(() => extractDomain(pageUrl), [pageUrl]);
  const ctaTarget = useMemo(
    () => isButtonLikeTarget(experiment.elementTarget),
    [experiment.elementTarget]
  );

  const markdownSpec = useMemo(() => {
    return [
      `# Especificação de Experimento A/B — TupiniRocket`,
      ``,
      `**Experimento:** ${experiment.title}`,
      `**Status:** ${EXPERIMENT_STATUS_LABELS[experiment.status] ?? experiment.status}`,
      `**Página alvo:** ${pageUrl || domain}`,
      `**Elemento alvo:** ${experiment.elementTarget}`,
      `**Score ICE:** ${experiment.iceScore} (Impacto ${experiment.impact}/10 • Confiança ${experiment.confidence}/10 • Facilidade ${experiment.ease}/10)`,
      ``,
      `## Hipótese`,
      experiment.hypothesis,
      ``,
      `## Comparativo de Copy`,
      `- **Controle (A):** ${experiment.controlCopy}`,
      `- **Variante (B):** ${experiment.variantCopy}`,
      ``,
      `## Métricas`,
      `- **Métrica principal:** ${experiment.primaryMetric}`,
      `- **Métrica de proteção (guardrail):** ${experiment.guardrailMetric}`,
      `- **Lift esperado:** +${experiment.expectedLiftPct}%`,
    ].join('\n');
  }, [experiment, pageUrl, domain]);

  const handleCopySpec = async () => {
    await copyTextSafe(markdownSpec);
    onCopySpec?.(markdownSpec);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };

  const renderMockupPane = (kind: 'control' | 'variant') => {
    const isVariant = kind === 'variant';
    const copyText = isVariant ? experiment.variantCopy : experiment.controlCopy;

    return (
      <div
        className={`tr-preview-pane ${
          isVariant ? 'tr-preview-pane-variant' : 'tr-preview-pane-control'
        }`}
      >
        <div className="tr-preview-pane-header">
          <span
            className={`tr-badge ${
              isVariant ? 'tr-badge-gold' : 'tr-badge-navy'
            }`}
          >
            {isVariant ? (
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                <polyline points="17 6 23 6 23 12" />
              </svg>
            ) : (
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="18" height="18" rx="3" />
              </svg>
            )}
            <span>{isVariant ? 'Variante (B) — Alteração proposta' : 'Controle (A) — Original'}</span>
          </span>

          {isVariant && (
            <span className="tr-badge tr-badge-green">
              +{experiment.expectedLiftPct}% lift esperado
            </span>
          )}
        </div>

        <div className="tr-preview-browser">
          {/* Simplified browser top bar */}
          <div className="tr-preview-browser-bar">
            <div className="tr-preview-dots" aria-hidden="true">
              <span className="tr-preview-dot" />
              <span className="tr-preview-dot" />
              <span className="tr-preview-dot" />
            </div>
            <div className="tr-preview-url-pill" title={domain}>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span className="tr-preview-domain">{domain}</span>
            </div>
          </div>

          {/* Mini mockup page section */}
          <div className="tr-preview-stage">
            <div className="tr-preview-skeleton-nav" aria-hidden="true">
              <span className="tr-preview-skeleton-logo" />
              <div className="tr-preview-skeleton-links">
                <span className="tr-preview-skeleton-line" />
                <span className="tr-preview-skeleton-line" />
              </div>
            </div>

            <div
              className={`tr-preview-target-block ${
                isVariant ? 'tr-preview-target-changed' : ''
              }`}
            >
              <div className="tr-preview-target-tag">
                <span>Alvo: {experiment.elementTarget}</span>
                {isVariant && (
                  <span className="tr-preview-change-chip">Texto atualizado</span>
                )}
              </div>

              {ctaTarget ? (
                <div className="tr-preview-cta-stage">
                  <div className="tr-preview-skeleton-heading" aria-hidden="true" />
                  <div className="tr-preview-skeleton-sub" aria-hidden="true" />
                  <div
                    className={`tr-preview-mock-cta ${
                      isVariant ? 'tr-preview-mock-cta-variant' : ''
                    }`}
                  >
                    {copyText}
                  </div>
                </div>
              ) : (
                <div className="tr-preview-copy-stage">
                  <p className="tr-preview-mock-headline">{copyText}</p>
                  <div className="tr-preview-skeleton-sub" aria-hidden="true" />
                  <div className="tr-preview-mock-cta tr-preview-mock-cta-muted" aria-hidden="true">
                    Continuar
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      className="tr-card tr-preview-shell"
      aria-label={`Pré-visualização do experimento ${experiment.title}`}
    >
      <div className="tr-preview-toolbar">
        <div className="tr-preview-heading">
          <h3 className="tr-preview-title">{experiment.title}</h3>
          <p className="tr-preview-hypothesis">{experiment.hypothesis}</p>
        </div>

        <div className="tr-preview-actions">
          <div
            className="tr-preview-toggle"
            role="group"
            aria-label="Modo de exibição da prévia"
          >
            <button
              type="button"
              className={`tr-tab ${viewMode === 'split' ? 'tr-tab-active' : ''}`}
              aria-pressed={viewMode === 'split'}
              onClick={() => setViewMode('split')}
            >
              Lado a lado
            </button>
            <button
              type="button"
              className={`tr-tab ${viewMode === 'control' ? 'tr-tab-active' : ''}`}
              aria-pressed={viewMode === 'control'}
              aria-label="Exibir somente Controle (A)"
              onClick={() => setViewMode('control')}
            >
              Controle (A)
            </button>
            <button
              type="button"
              className={`tr-tab ${viewMode === 'variant' ? 'tr-tab-active' : ''}`}
              aria-pressed={viewMode === 'variant'}
              aria-label="Exibir somente Variante (B)"
              onClick={() => setViewMode('variant')}
            >
              Variante (B)
            </button>
          </div>

          <button
            type="button"
            className="tr-btn tr-btn-primary"
            onClick={handleCopySpec}
          >
            {copied ? (
              <>
                <svg
                  width="16"
                  height="16"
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
                <span>Especificação copiada!</span>
              </>
            ) : (
              <>
                <svg
                  width="16"
                  height="16"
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
                <span>Copiar especificação A/B</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div
        className={`tr-preview-grid ${
          viewMode === 'split' ? 'tr-preview-grid-split' : 'tr-preview-grid-single'
        }`}
      >
        {(viewMode === 'split' || viewMode === 'control') &&
          renderMockupPane('control')}
        {(viewMode === 'split' || viewMode === 'variant') &&
          renderMockupPane('variant')}
      </div>

      <div className="tr-preview-metrics">
        <div className="tr-preview-metric-item">
          <span className="tr-preview-metric-label">Métrica principal</span>
          <strong className="tr-preview-metric-value">
            {experiment.primaryMetric}
          </strong>
        </div>
        <div className="tr-preview-metric-item">
          <span className="tr-preview-metric-label">Métrica de proteção (Guardrail)</span>
          <strong className="tr-preview-metric-value">
            {experiment.guardrailMetric}
          </strong>
        </div>
        <div className="tr-preview-metric-item">
          <span className="tr-preview-metric-label">Lift esperado</span>
          <strong className="tr-preview-metric-value tr-preview-metric-lift">
            +{experiment.expectedLiftPct}%
          </strong>
        </div>
      </div>
    </section>
  );
}
