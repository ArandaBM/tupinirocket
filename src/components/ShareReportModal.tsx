import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type {
  ExperimentProposal,
  ExecutiveReportSimulation,
  Ga4ReportResult,
  PageAuditResult,
  ProjectRecord,
  TaxonomyAuditResult,
  TrackingEventProposal,
} from '../types/growth';
import type { AuditSnapshotRecord, SharedReportRecord } from '../types/pack6';
import { IconCheck, IconExternalLink, IconSpark, IconTrash } from './BrandIcons';
import '../styles/pack6.css';

export interface ShareReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectRecord;
  audit: PageAuditResult;
  ga4: Ga4ReportResult;
  taxonomy: TaxonomyAuditResult | null;
  events: TrackingEventProposal[];
  experiments: ExperimentProposal[];
  snapshots: AuditSnapshotRecord[];
  simulation: ExecutiveReportSimulation;
  userSignedIn: boolean;
  existingLinks: SharedReportRecord[];
  isCreating: boolean;
  onCreateLink: (title: string) => Promise<{ shareSlug: string; url: string } | null>;
  onRevokeLink: (shareSlug: string) => Promise<void>;
  onPreviewOffline: () => void;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

function buildShareUrl(shareSlug: string): string {
  if (typeof window === 'undefined') {
    return `?share=${encodeURIComponent(shareSlug)}`;
  }
  try {
    const nextUrl = new URL(window.location.href);
    nextUrl.search = '';
    nextUrl.hash = '';
    nextUrl.searchParams.set('share', shareSlug);
    return nextUrl.toString();
  } catch {
    return `?share=${encodeURIComponent(shareSlug)}`;
  }
}

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback abaixo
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

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

function formatLinkDate(value: string | number | undefined): string {
  if (value === undefined || value === null || value === '') return '';
  const ts =
    typeof value === 'number'
      ? value
      : Number.isFinite(Number(value))
        ? Number(value)
        : Date.parse(value);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function IconShieldCheck() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}

function IconLink() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function IconCopy() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function IconEye() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function ShareReportModal({
  isOpen,
  onClose,
  project,
  audit,
  ga4,
  taxonomy,
  events,
  experiments,
  snapshots,
  simulation,
  userSignedIn,
  existingLinks,
  isCreating,
  onCreateLink,
  onRevokeLink,
  onPreviewOffline,
  onNotify,
}: ShareReportModalProps) {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const caseTitleInputId = `${baseId}-case-title`;

  const defaultTitle = `Estudo de Caso — ${project.name}`;
  const [caseTitle, setCaseTitle] = useState(defaultTitle);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [revokingSlug, setRevokingSlug] = useState<string | null>(null);
  const [latestLink, setLatestLink] = useState<{ shareSlug: string; url: string } | null>(
    null
  );
  const [liveStatus, setLiveStatus] = useState('');

  const modalRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCaseTitle(`Estudo de Caso — ${project.name}`);
      setCopiedSlug(null);
      setLatestLink(null);
      setLiveStatus('');
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      window.requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [isOpen, project.id, project.name]);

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

  const activeLinks = useMemo(
    () => existingLinks.filter((item) => item.isPublic !== false),
    [existingLinks]
  );

  const implementedCount = useMemo(
    () => events.filter((ev) => ev.status === 'implemented').length,
    [events]
  );

  if (!isOpen) {
    return null;
  }

  const handleCopyLink = async (shareSlug: string, customUrl?: string) => {
    const targetUrl = customUrl || buildShareUrl(shareSlug);
    const ok = await copyText(targetUrl);
    if (ok) {
      setCopiedSlug(shareSlug);
      setLiveStatus('Link público copiado para a área de transferência.');
      onNotify('Link público copiado para a área de transferência.', 'success');
      window.setTimeout(() => {
        setCopiedSlug((prev) => (prev === shareSlug ? null : prev));
      }, 2400);
    } else {
      onNotify('Não foi possível copiar automaticamente. Copie o endereço exibido.', 'info');
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!userSignedIn) {
      onNotify(
        'Faça login com sua conta Google na barra superior para gerar e salvar um link público.',
        'info'
      );
      return;
    }
    const trimmed = caseTitle.trim() || defaultTitle;
    const created = await onCreateLink(trimmed);
    if (created) {
      setLatestLink(created);
      setLiveStatus('Link público gerado com sucesso.');
      await copyText(created.url || buildShareUrl(created.shareSlug));
      setCopiedSlug(created.shareSlug);
      window.setTimeout(() => {
        setCopiedSlug((prev) => (prev === created.shareSlug ? null : prev));
      }, 2400);
    }
  };

  const handleRevoke = async (shareSlug: string) => {
    setRevokingSlug(shareSlug);
    try {
      await onRevokeLink(shareSlug);
      if (latestLink?.shareSlug === shareSlug) {
        setLatestLink(null);
      }
      setLiveStatus('Link público revogado.');
    } finally {
      setRevokingSlug((prev) => (prev === shareSlug ? null : prev));
    }
  };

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
        className="tr-modal tr-share-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="tr-modal-header">
          <div className="tr-modal-heading">
            <div className="tr-modal-badges">
              <span className="tr-badge tr-badge-navy">TupiniRocket</span>
              <span className="tr-badge tr-badge-gold">Estudo de Caso Somente Leitura</span>
            </div>
            <h2 id={titleId} className="tr-modal-title">
              Compartilhar estudo de caso de {project.name}
            </h2>
            <p id={descId} className="tr-muted-sm">
              Gere uma apresentação pública somente leitura para clientes, liderança ou portfólio.
            </p>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            className="tr-btn tr-btn-ghost tr-modal-close"
            onClick={onClose}
            aria-label="Fechar janela de compartilhamento"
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
          {/* Resumo do pacote incluído */}
          <div className="tr-share-snapshot-summary" aria-label="Resumo do conteúdo incluído">
            <span className="tr-badge tr-badge-blue">
              Saúde {audit.auditScore}/100
            </span>
            <span className="tr-badge tr-badge-green">
              Maturidade GA4 {taxonomy ? `${taxonomy.maturityScore}/100` : `${events.length} ev.`}
            </span>
            <span className="tr-badge tr-badge-muted">
              {ga4.sessions.toLocaleString('pt-BR')} sessões · {implementedCount}/{events.length} eventos
            </span>
            <span className="tr-badge tr-badge-muted">
              {experiments.length} experimento(s) · {snapshots.length} snapshot(s)
            </span>
            <span className="tr-badge tr-badge-gold">
              Potencial +{formatBRL(simulation.incrementalAnnual)}/ano
            </span>
          </div>

          {/* Aviso de privacidade */}
          <div className="tr-share-privacy-box" role="note">
            <span className="tr-share-privacy-icon">
              <IconShieldCheck />
            </span>
            <div>
              <strong>Privacidade preservada</strong>
              <p>
                Este compartilhamento publica apenas os resultados consolidados do estudo de caso.
                Nenhum dado pessoal, chave de IA ou token do GA4 é incluído no link.
              </p>
            </div>
          </div>

          {/* Formulário de criação */}
          <form className="tr-share-form" onSubmit={handleCreateSubmit}>
            <div className="tr-field">
              <label htmlFor={caseTitleInputId} className="tr-label">
                Título do estudo de caso compartilhado
              </label>
              <input
                id={caseTitleInputId}
                type="text"
                className="tr-input"
                value={caseTitle}
                onChange={(e) => setCaseTitle(e.target.value)}
                placeholder="Ex.: Estudo de Caso — Redução de Fricção no Checkout"
                maxLength={120}
              />
            </div>

            {!userSignedIn ? (
              <div className="tr-share-auth-callout" role="status">
                <div className="tr-share-auth-text">
                  <strong>Login Google necessário para persistir o link público</strong>
                  <p>
                    Entre com sua conta Google na barra superior para salvar e gerenciar links
                    públicos permanentes. Você já pode explorar a visualização completa agora mesmo:
                  </p>
                </div>
                <div className="tr-share-auth-actions">
                  <button
                    type="button"
                    className="tr-btn tr-btn-gold"
                    onClick={onPreviewOffline}
                  >
                    <IconEye />
                    <span>Pré-visualizar Case Público</span>
                  </button>
                  <button
                    type="submit"
                    className="tr-btn tr-btn-ghost"
                    disabled
                    title="Entre com sua conta Google para gerar um link público persistente"
                  >
                    <IconLink />
                    <span>Gerar Link Público</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="tr-share-form-actions">
                <button
                  type="submit"
                  className="tr-btn tr-btn-gold"
                  disabled={isCreating || !caseTitle.trim()}
                >
                  <IconSpark size={16} />
                  <span>{isCreating ? 'Gerando link...' : 'Gerar Link Público'}</span>
                </button>
                <button
                  type="button"
                  className="tr-btn tr-btn-ghost"
                  onClick={onPreviewOffline}
                >
                  <IconEye />
                  <span>Pré-visualizar Case Público</span>
                </button>
              </div>
            )}
          </form>

          {/* Link recém-gerado */}
          {latestLink && (
            <div className="tr-share-created-banner" role="status">
              <div className="tr-share-created-info">
                <span className="tr-badge tr-badge-green">
                  <IconCheck size={13} />
                  <span>Link ativo pronto</span>
                </span>
                <code className="tr-share-url-code">
                  {latestLink.url || buildShareUrl(latestLink.shareSlug)}
                </code>
              </div>
              <div className="tr-share-link-actions">
                <button
                  type="button"
                  className="tr-btn tr-btn-primary tr-btn-sm"
                  onClick={() => handleCopyLink(latestLink.shareSlug, latestLink.url)}
                >
                  {copiedSlug === latestLink.shareSlug ? <IconCheck size={14} /> : <IconCopy />}
                  <span>
                    {copiedSlug === latestLink.shareSlug ? 'Copiado!' : 'Copiar link'}
                  </span>
                </button>
                <a
                  href={latestLink.url || buildShareUrl(latestLink.shareSlug)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tr-btn tr-btn-ghost tr-btn-sm"
                >
                  <span>Abrir</span>
                  <IconExternalLink size={14} />
                </a>
              </div>
            </div>
          )}

          {/* Links ativos existentes */}
          <section className="tr-share-links-section" aria-label="Links públicos ativos do projeto">
            <div className="tr-share-links-head">
              <h3 className="tr-share-links-title">Links ativos do projeto</h3>
              <span className="tr-badge tr-badge-muted">{activeLinks.length} ativo(s)</span>
            </div>

            {activeLinks.length === 0 ? (
              <p className="tr-muted-sm">
                {userSignedIn
                  ? 'Nenhum link público gerado para este projeto ainda.'
                  : 'Faça login com o Google para listar e gerenciar links públicos deste projeto.'}
              </p>
            ) : (
              <ul className="tr-share-links-list">
                {activeLinks.map((link) => {
                  const fullUrl = buildShareUrl(link.shareSlug);
                  const isCopied = copiedSlug === link.shareSlug;
                  const isRevoking = revokingSlug === link.shareSlug;
                  const dateLabel = formatLinkDate(link.updatedAt ?? link.createdAt);

                  return (
                    <li key={link.shareSlug} className="tr-share-link-item">
                      <div className="tr-share-link-main">
                        <div className="tr-share-link-title-row">
                          <strong>{link.title}</strong>
                          <span className="tr-badge tr-badge-green">Público</span>
                          {dateLabel && <span className="tr-muted-xs">· {dateLabel}</span>}
                        </div>
                        <code className="tr-share-url-code">?share={link.shareSlug}</code>
                      </div>

                      <div className="tr-share-link-actions">
                        <button
                          type="button"
                          className={`tr-btn tr-btn-sm ${
                            isCopied ? 'tr-btn-gold' : 'tr-btn-primary'
                          }`}
                          onClick={() => handleCopyLink(link.shareSlug, fullUrl)}
                        >
                          {isCopied ? <IconCheck size={14} /> : <IconCopy />}
                          <span>{isCopied ? 'Copiado!' : 'Copiar'}</span>
                        </button>

                        <a
                          href={fullUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tr-btn tr-btn-ghost tr-btn-sm"
                          aria-label={`Abrir estudo de caso ${link.title} em nova aba`}
                        >
                          <span>Abrir</span>
                          <IconExternalLink size={14} />
                        </a>

                        <button
                          type="button"
                          className="tr-btn tr-btn-danger tr-btn-sm"
                          onClick={() => handleRevoke(link.shareSlug)}
                          disabled={isRevoking}
                        >
                          <IconTrash size={14} />
                          <span>{isRevoking ? 'Revogando...' : 'Revogar Link'}</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="tr-modal-footer">
          <span className="tr-sr-status" aria-live="polite">
            {liveStatus}
          </span>
          <button type="button" className="tr-btn tr-btn-ghost" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
