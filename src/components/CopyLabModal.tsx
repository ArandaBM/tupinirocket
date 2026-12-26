import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import type {
  AiConfigSession,
  ExperimentProposal,
  PageAuditResult,
  ProjectRecord,
} from '../types/growth';
import type {
  CopyLabFramework,
  CopyLabRequest,
  CopyLabResponse,
  CopyLabVariation,
} from '../types/pack5';
import {
  IconAlert,
  IconCheck,
  IconCrescer,
  IconHipotetizar,
  IconRefresh,
  IconSpark,
} from './BrandIcons';

export interface CopyLabModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectRecord;
  experiment: ExperimentProposal | null;
  audit?: PageAuditResult;
  aiConfig: AiConfigSession;
  onGenerate: (req: CopyLabRequest) => Promise<CopyLabResponse>;
  onApplyVariation: (variantCopy: string, frameworkLabel: string) => void;
}

const FRAMEWORK_LABELS: Record<CopyLabFramework, string> = {
  social_proof: 'Prova Social',
  risk_reversal: 'Redução de Risco & Fricção',
  urgency_clarity: 'Urgência & Clareza de Valor',
};

function buildLocalFallbackVariations(
  project: ProjectRecord,
  experiment: ExperimentProposal
): CopyLabVariation[] {
  const baseCopy = (experiment.controlCopy || experiment.title || 'Começar agora').trim();
  const target = (experiment.elementTarget || 'elemento principal').trim();

  return [
    {
      id: `${experiment.id}-fallback-social-proof`,
      framework: 'social_proof',
      frameworkLabel: FRAMEWORK_LABELS.social_proof,
      headlineOrCopy: `${baseCopy} — escolha de equipes de alta performance`,
      subcopyHint: `Apoio sugerido para ${target}: destaque volume de clientes ativos ou nota média de satisfação.`,
      psychologicalTrigger: 'Validação social e redução de incerteza',
      rationale:
        'Visitantes em dúvida tendem a avançar quando percebem adoção comprovada por pares do mesmo mercado.',
      estimatedLiftPct: 12,
    },
    {
      id: `${experiment.id}-fallback-risk-reversal`,
      framework: 'risk_reversal',
      frameworkLabel: FRAMEWORK_LABELS.risk_reversal,
      headlineOrCopy: `${baseCopy} sem compromisso e em menos de 2 minutos`,
      subcopyHint:
        'Apoio sugerido: reforce ausência de cartão obrigatório, cancelamento simples ou garantia clara.',
      psychologicalTrigger: 'Reversão de risco e menor esforço percebido',
      rationale:
        'Remover barreiras percebidas junto à chamada principal reduz hesitação no momento do clique.',
      estimatedLiftPct: 14,
    },
    {
      id: `${experiment.id}-fallback-urgency-clarity`,
      framework: 'urgency_clarity',
      frameworkLabel: FRAMEWORK_LABELS.urgency_clarity,
      headlineOrCopy: `Desbloqueie ${project.name} hoje: ${baseCopy}`,
      subcopyHint:
        'Apoio sugerido: explicite o benefício imediato obtido logo após a ação principal.',
      psychologicalTrigger: 'Clareza de valor imediato e foco em ação',
      rationale:
        'Trocar comandos genéricos por resultado concreto no curto prazo eleva a taxa de cliques qualificados.',
      estimatedLiftPct: 11,
    },
  ];
}

export function CopyLabModal({
  isOpen,
  onClose,
  project,
  experiment,
  audit,
  aiConfig,
  onGenerate,
  onApplyVariation,
}: CopyLabModalProps) {
  const baseId = useId();
  const [isLoading, setIsLoading] = useState(false);
  const [response, setResponse] = useState<CopyLabResponse | null>(null);
  const [fallbackWarning, setFallbackWarning] = useState<string | null>(null);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState('');

  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const requestSeqRef = useRef(0);
  const onGenerateRef = useRef(onGenerate);
  onGenerateRef.current = onGenerate;

  const runGeneration = useCallback(async () => {
    if (!experiment) return;
    const seq = ++requestSeqRef.current;
    setIsLoading(true);
    setFallbackWarning(null);
    setAppliedId(null);
    setLiveStatus('Gerando variações de copy CRO...');

    try {
      const res = await onGenerateRef.current({
        project,
        experiment,
        audit,
      });
      if (seq !== requestSeqRef.current) return;
      setResponse(res);
      setLiveStatus('Três variações de copy CRO geradas com sucesso.');
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      const reason =
        err instanceof Error && err.message ? ` (${err.message})` : '';
      setFallbackWarning(
        `Não foi possível obter novas variações externas no momento${reason}. Exibindo sugestões locais de referência para você continuar editando ou tentar novamente.`
      );
      setResponse({
        source: 'heuristic_fallback',
        modelLabel: 'Sugestões locais de contingência',
        variations: buildLocalFallbackVariations(project, experiment),
        generatedAt: new Date().toISOString(),
      });
      setLiveStatus('Sugestões locais de contingência carregadas.');
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [audit, experiment, project]);

  // Trigger automatic generation when modal opens with an experiment
  useEffect(() => {
    if (isOpen && experiment) {
      void runGeneration();
    } else if (!isOpen) {
      requestSeqRef.current += 1;
      setIsLoading(false);
    }
  }, [isOpen, experiment?.id, runGeneration]);

  // Manage focus entry & restoration
  useEffect(() => {
    if (isOpen) {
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

  if (!isOpen || !experiment) {
    return null;
  }

  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const variations = response?.variations ?? [];
  const hasRemoteAi =
    aiConfig.provider !== 'local' && aiConfig.apiKey.trim().length > 0;

  const handleApply = (variation: CopyLabVariation) => {
    const label =
      variation.frameworkLabel ||
      FRAMEWORK_LABELS[variation.framework] ||
      'Variação CRO';
    setAppliedId(variation.id);
    setLiveStatus(`Copy "${label}" aplicada na Variante B.`);
    onApplyVariation(variation.headlineOrCopy, label);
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
        className="tr-modal tr-modal-lg tr-copylab-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="tr-modal-header">
          <div className="tr-modal-heading">
            <div className="tr-modal-badges">
              <span className="tr-badge tr-badge-navy">
                <IconSpark size={13} />
                <span>Copy Lab CRO</span>
              </span>
              <span className="tr-badge tr-badge-info">
                {project.name}
              </span>
              <span className="tr-badge tr-badge-gold">
                {response?.modelLabel ||
                  (hasRemoteAi ? 'IA Generativa ativa' : 'Motor CRO local')}
              </span>
            </div>

            <h3 id={titleId} className="tr-modal-title">
              Laboratório de Copy para &ldquo;{experiment.title}&rdquo;
            </h3>
            <p id={descId} className="tr-muted-sm">
              Três variações estruturadas em frameworks de conversão prontas para testar na Variante B.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="tr-btn tr-btn-ghost tr-modal-close"
            onClick={onClose}
            aria-label="Fechar laboratório de copy"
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

        <div className="tr-modal-body tr-copylab-body">
          {/* Referência do Controle A */}
          <section
            className="tr-copylab-control-card"
            aria-label="Copy atual do Controle A"
          >
            <div className="tr-copylab-control-head">
              <span className="tr-badge tr-badge-muted">Controle (A) atual</span>
              <span className="tr-muted-xs">
                Alvo: <strong>{experiment.elementTarget || 'Não especificado'}</strong>
              </span>
            </div>
            <p className="tr-copylab-control-copy">
              {experiment.controlCopy || 'Nenhuma copy de controle informada.'}
            </p>
            {experiment.hypothesis && (
              <p className="tr-muted-xs">
                <strong>Hipótese:</strong> {experiment.hypothesis}
              </p>
            )}
          </section>

          {(fallbackWarning || response?.warning) && (
            <div className="tr-notice-box tr-copylab-notice" role="status">
              <IconAlert size={18} />
              <span>{fallbackWarning || response?.warning}</span>
            </div>
          )}

          {isLoading ? (
            <div
              className="tr-copylab-loading"
              aria-busy="true"
              aria-live="polite"
            >
              <IconRefresh size={22} />
              <div>
                <strong>Gerando 3 variações de copy CRO...</strong>
                <p className="tr-muted-sm">
                  Aplicando Prova Social, Redução de Risco &amp; Fricção e Urgência &amp; Clareza de Valor ao contexto da sua página.
                </p>
              </div>
            </div>
          ) : variations.length === 0 ? (
            <div className="tr-copylab-empty">
              <IconHipotetizar size={22} />
              <div>
                <strong>Nenhuma variação disponível ainda</strong>
                <p className="tr-muted-sm">
                  Clique em &ldquo;Regenerar variações&rdquo; para criar 3 alternativas de copy para a Variante B.
                </p>
              </div>
              <button
                type="button"
                className="tr-btn tr-btn-primary"
                onClick={() => void runGeneration()}
              >
                <IconRefresh size={16} />
                <span>Regenerar variações</span>
              </button>
            </div>
          ) : (
            <div className="tr-copylab-grid">
              {variations.map((variation) => {
                const frameworkLabel =
                  variation.frameworkLabel ||
                  FRAMEWORK_LABELS[variation.framework] ||
                  variation.framework;
                const isApplied = appliedId === variation.id;

                return (
                  <article key={variation.id} className="tr-copylab-card">
                    <div className="tr-copylab-card-head">
                      <span className="tr-badge tr-badge-navy">
                        {frameworkLabel}
                      </span>
                      <span className="tr-badge tr-badge-green">
                        <IconCrescer size={12} />
                        <span>+{variation.estimatedLiftPct}% lift est.</span>
                      </span>
                    </div>

                    <div className="tr-copylab-copy-box">
                      <span className="tr-copylab-copy-label">
                        Sugestão para Variante B
                      </span>
                      <p className="tr-copylab-copy-main">
                        {variation.headlineOrCopy}
                      </p>
                    </div>

                    <div className="tr-copylab-details">
                      <div className="tr-copylab-detail-item">
                        <span className="tr-copylab-detail-label">
                          Microcopy / apoio sugerido
                        </span>
                        <p className="tr-copylab-detail-text">
                          {variation.subcopyHint}
                        </p>
                      </div>

                      <div className="tr-copylab-detail-item">
                        <span className="tr-copylab-detail-label">
                          Gatilho psicológico
                        </span>
                        <p className="tr-copylab-detail-text">
                          <strong>{variation.psychologicalTrigger}</strong>
                        </p>
                      </div>

                      <div className="tr-copylab-detail-item">
                        <span className="tr-copylab-detail-label">
                          Por que tende a converter melhor
                        </span>
                        <p className="tr-copylab-detail-text">
                          {variation.rationale}
                        </p>
                      </div>
                    </div>

                    <div className="tr-copylab-card-footer">
                      <button
                        type="button"
                        className={`tr-btn tr-copylab-apply-btn ${
                          isApplied ? 'tr-btn-green' : 'tr-btn-primary'
                        }`}
                        onClick={() => handleApply(variation)}
                      >
                        {isApplied ? (
                          <>
                            <IconCheck size={15} />
                            <span>Aplicada na Variante B</span>
                          </>
                        ) : (
                          <>
                            <IconSpark size={15} />
                            <span>Aplicar na Variante B</span>
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="tr-modal-footer tr-copylab-footer">
          <span className="tr-sr-status" aria-live="polite">
            {liveStatus}
          </span>

          <button
            type="button"
            className="tr-btn tr-btn-gold"
            onClick={() => void runGeneration()}
            disabled={isLoading}
          >
            <IconRefresh size={16} />
            <span>
              {isLoading ? 'Regenerando...' : 'Regenerar variações'}
            </span>
          </button>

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
