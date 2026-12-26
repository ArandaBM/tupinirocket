import { useMemo, useState, type FormEvent } from 'react';
import {
  FUNNEL_STAGE_LABELS,
  PRIORITY_LABELS,
  type AiRecommendationResponse,
  type EventPriority,
  type ExperimentProposal,
  type FunnelStage,
  type TrackingEventProposal,
  type TrackingEventStatus,
} from '../types/growth';
import { sanitizeEventName } from '../lib/firestore';
import {
  IconAlert,
  IconArrowRight,
  IconCode,
  IconDatabase,
  IconDownload,
  IconHipotetizar,
  IconPlus,
  IconSave,
  IconSpark,
  IconTrash,
} from './BrandIcons';

export interface HipotetizarViewProps {
  projectName: string;
  events: TrackingEventProposal[];
  experiments: ExperimentProposal[];
  aiMeta: {
    source: AiRecommendationResponse['source'] | null;
    modelLabel: string;
    executiveSummary: string;
    warning?: string;
  };
  isGeneratingAi: boolean;
  busyEventId: string | null;
  busyExperimentId: string | null;
  onGenerateAi: () => Promise<void>;
  onOpenSnippet: (event: TrackingEventProposal) => void;
  onOpenGtmExport?: () => void;
  onOpenBigQuerySql?: () => void;
  onSaveEvent: (event: TrackingEventProposal, nextStatus?: TrackingEventStatus) => Promise<void>;
  onChangeEventStatus: (event: TrackingEventProposal, status: TrackingEventStatus) => Promise<void>;
  onDeleteEvent: (event: TrackingEventProposal) => Promise<void>;
  onCreateCustomEvent: (
    event: Omit<TrackingEventProposal, 'id' | 'ownerId' | 'projectId' | 'persisted' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateExperimentScores: (
    experimentId: string,
    impact: number,
    confidence: number,
    ease: number
  ) => void;
  onSaveExperiment: (experiment: ExperimentProposal) => Promise<void>;
  onPromoteToExperiment: (experiment: ExperimentProposal) => void;
  onDeleteExperiment: (experiment: ExperimentProposal) => Promise<void>;
  onCreateCustomExperiment: (draft: {
    title: string;
    hypothesis: string;
    elementTarget: string;
    controlCopy: string;
    variantCopy: string;
    primaryMetric: string;
    guardrailMetric: string;
    expectedLiftPct: number;
    impact: number;
    confidence: number;
    ease: number;
  }) => Promise<void>;
}

const SOURCE_LABELS: Record<AiRecommendationResponse['source'], { text: string; badgeClass: string }> = {
  heuristic_local: { text: 'Inteligência Local', badgeClass: 'tr-badge-blue' },
  gemini: { text: 'Gemini', badgeClass: 'tr-badge-green' },
  openai: { text: 'OpenAI', badgeClass: 'tr-badge-green' },
  heuristic_fallback: { text: 'Fallback Local', badgeClass: 'tr-badge-gold' },
};

const EVENT_STATUS_LABELS: Record<TrackingEventStatus, string> = {
  proposed: 'Proposto',
  approved: 'Aprovado',
  implemented: 'Implementado',
};

export function HipotetizarView({
  projectName,
  events,
  experiments,
  aiMeta,
  isGeneratingAi,
  busyEventId,
  busyExperimentId,
  onGenerateAi,
  onOpenSnippet,
  onOpenGtmExport,
  onOpenBigQuerySql,
  onSaveEvent,
  onChangeEventStatus,
  onDeleteEvent,
  onCreateCustomEvent,
  onUpdateExperimentScores,
  onSaveExperiment,
  onPromoteToExperiment,
  onDeleteExperiment,
  onCreateCustomExperiment,
}: HipotetizarViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | TrackingEventStatus>('all');
  const [showNewEventForm, setShowNewEventForm] = useState(false);
  const [showNewExpForm, setShowNewExpForm] = useState(false);

  // Novo evento manual
  const [evName, setEvName] = useState('');
  const [evStage, setEvStage] = useState<FunnelStage>('consideration');
  const [evPriority, setEvPriority] = useState<EventPriority>('alta');
  const [evTrigger, setEvTrigger] = useState('');
  const [evRationale, setEvRationale] = useState('');

  // Nova hipótese manual
  const [expTitle, setExpTitle] = useState('');
  const [expHypothesis, setExpHypothesis] = useState('');
  const [expTarget, setExpTarget] = useState('');
  const [expControl, setExpControl] = useState('');
  const [expVariant, setExpVariant] = useState('');
  const [expMetric, setExpMetric] = useState('Taxa de conversão principal');
  const [expGuardrail, setExpGuardrail] = useState('Taxa de rejeição');
  const [expLift, setExpLift] = useState('15');
  const [expImpact, setExpImpact] = useState(8);
  const [expConfidence, setExpConfidence] = useState(7);
  const [expEase, setExpEase] = useState(8);

  const filteredEvents = useMemo(() => {
    if (statusFilter === 'all') return events;
    return events.filter((ev) => ev.status === statusFilter);
  }, [events, statusFilter]);

  const sortedExperiments = useMemo(
    () => [...experiments].sort((a, b) => b.iceScore - a.iceScore),
    [experiments]
  );

  const handleSubmitEvent = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeEventName(evName);
    const params = [
      {
        name: 'page_section',
        type: 'string' as const,
        example: 'hero',
        description: 'Bloco da interface onde a interação ocorreu',
      },
    ];
    await onCreateCustomEvent({
      eventName: cleanName,
      funnelStage: evStage,
      priority: evPriority,
      trigger: evTrigger.trim() || 'Interação principal do visitante',
      rationale: evRationale.trim() || 'Acompanhamento de etapa crítica do funil.',
      parameters: params,
      parametersJson: JSON.stringify(params),
      status: 'approved',
    });
    setEvName('');
    setEvTrigger('');
    setEvRationale('');
    setShowNewEventForm(false);
  };

  const handleSubmitExperiment = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateCustomExperiment({
      title: expTitle.trim() || 'Nova hipótese de conversão',
      hypothesis: expHypothesis.trim() || 'Se alterarmos o elemento alvo, aumentaremos a conversão.',
      elementTarget: expTarget.trim() || 'Seção principal',
      controlCopy: expControl.trim() || 'Versão atual (A)',
      variantCopy: expVariant.trim() || 'Versão proposta (B)',
      primaryMetric: expMetric.trim() || 'Taxa de conversão',
      guardrailMetric: expGuardrail.trim() || 'Taxa de rejeição',
      expectedLiftPct: Math.max(1, Math.min(200, Number(expLift) || 12)),
      impact: expImpact,
      confidence: expConfidence,
      ease: expEase,
    });
    setExpTitle('');
    setExpHypothesis('');
    setExpTarget('');
    setExpControl('');
    setExpVariant('');
    setShowNewExpForm(false);
  };

  const sourceInfo = aiMeta.source ? SOURCE_LABELS[aiMeta.source] : null;

  return (
    <section className="tr-view" aria-labelledby="hipotetizar-heading">
      <div className="tr-view-intro">
        <div className="tr-view-title-group">
          <div className="tr-pillar-badge">
            <span className="tr-pillar-icon-wrap">
              <IconHipotetizar size={22} />
            </span>
            <span className="tr-pillar-eyebrow">Pilar 2 · Mensuração &amp; Priorização ICE</span>
          </div>
          <h1 id="hipotetizar-heading" className="tr-view-title">
            Hipotetizar eventos e experimentos para {projectName}
          </h1>
          <p className="tr-view-subtitle">
            Estruture o plano de mensuração em Google Analytics 4 e priorize hipóteses de teste com
            pontuação ICE ao vivo.
          </p>
        </div>

        <div className="tr-view-actions">
          <button
            type="button"
            className="tr-btn tr-btn-gold"
            onClick={() => onGenerateAi()}
            disabled={isGeneratingAi}
          >
            <IconSpark size={18} />
            {isGeneratingAi ? 'Gerando recomendações...' : 'Gerar recomendações com IA'}
          </button>
        </div>
      </div>

      {/* Síntese da recomendação + fonte */}
      <div className="tr-card tr-ai-summary-bar" role="status" aria-live="polite">
        <div className="tr-ai-summary-top">
          <div className="tr-inline-badges">
            {sourceInfo ? (
              <span className={`tr-badge ${sourceInfo.badgeClass}`}>Fonte: {sourceInfo.text}</span>
            ) : (
              <span className="tr-badge tr-badge-muted">Cenário inicial pronto</span>
            )}
            {aiMeta.modelLabel ? (
              <span className="tr-muted-sm">{aiMeta.modelLabel}</span>
            ) : null}
          </div>
          <span className="tr-muted-sm">
            {events.length} evento{events.length === 1 ? '' : 's'} · {experiments.length} hipótese
            {experiments.length === 1 ? '' : 's'}
          </span>
        </div>
        <p className="tr-body-text">
          {aiMeta.executiveSummary ||
            'Clique em "Gerar recomendações com IA" para criar novos eventos GA4 e hipóteses personalizadas a partir do diagnóstico atual.'}
        </p>
        {aiMeta.warning ? (
          <div className="tr-note-banner tr-mt-3">
            <IconAlert size={16} />
            <span>{aiMeta.warning}</span>
          </div>
        ) : null}
      </div>

      {/* Seção 1: Plano de eventos GA4 */}
      <article className="tr-card">
        <div className="tr-card-header">
          <div>
            <h2 className="tr-card-title">Plano de eventos Google Analytics 4</h2>
            <p className="tr-card-desc">
              Nomes padronizados em <code>snake_case</code> com snippet pronto para copiar ou
              aprovar no seu espaço de trabalho.
            </p>
          </div>

          <div className="tr-inline-actions">
            <div className="tr-tabs" role="tablist" aria-label="Filtrar eventos por status">
              {(['all', 'proposed', 'approved', 'implemented'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === st}
                  className={`tr-tab ${statusFilter === st ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === 'all' ? 'Todos' : EVENT_STATUS_LABELS[st]}
                </button>
              ))}
            </div>
            {onOpenGtmExport ? (
              <button
                type="button"
                className="tr-btn tr-btn-ghost"
                onClick={onOpenGtmExport}
              >
                <IconDownload size={16} />
                Container GTM (.json)
              </button>
            ) : null}
            {onOpenBigQuerySql ? (
              <button
                type="button"
                className="tr-btn tr-btn-ghost tr-btn-sm"
                onClick={onOpenBigQuerySql}
              >
                <IconDatabase size={15} />
                SQL BigQuery
              </button>
            ) : null}
            <button
              type="button"
              className="tr-btn tr-btn-ghost"
              onClick={() => setShowNewEventForm((v) => !v)}
            >
              <IconPlus size={16} />
              Novo evento
            </button>
          </div>
        </div>

        {showNewEventForm ? (
          <form className="tr-inline-form" onSubmit={handleSubmitEvent}>
            <div className="tr-form-grid">
              <div className="tr-field">
                <label htmlFor="new-ev-name" className="tr-label">
                  Nome do evento (snake_case)
                </label>
                <input
                  id="new-ev-name"
                  type="text"
                  className="tr-input"
                  value={evName}
                  onChange={(e) => setEvName(e.target.value)}
                  placeholder="Ex.: pricing_compare_click"
                  maxLength={40}
                  required
                />
                {evName ? (
                  <span className="tr-helper-text">
                    Salvo como: <code>{sanitizeEventName(evName)}</code>
                  </span>
                ) : null}
              </div>

              <div className="tr-field">
                <label htmlFor="new-ev-stage" className="tr-label">
                  Etapa do funil
                </label>
                <select
                  id="new-ev-stage"
                  className="tr-select"
                  value={evStage}
                  onChange={(e) => setEvStage(e.target.value as FunnelStage)}
                >
                  {(Object.keys(FUNNEL_STAGE_LABELS) as FunnelStage[]).map((k) => (
                    <option key={k} value={k}>
                      {FUNNEL_STAGE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="tr-field">
                <label htmlFor="new-ev-priority" className="tr-label">
                  Prioridade
                </label>
                <select
                  id="new-ev-priority"
                  className="tr-select"
                  value={evPriority}
                  onChange={(e) => setEvPriority(e.target.value as EventPriority)}
                >
                  {(Object.keys(PRIORITY_LABELS) as EventPriority[]).map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="tr-field">
                <label htmlFor="new-ev-trigger" className="tr-label">
                  Gatilho na interface
                </label>
                <input
                  id="new-ev-trigger"
                  type="text"
                  className="tr-input"
                  value={evTrigger}
                  onChange={(e) => setEvTrigger(e.target.value)}
                  placeholder="Ex.: Clique no botão comparar planos"
                  maxLength={240}
                  required
                />
              </div>
            </div>

            <div className="tr-field tr-mt-3">
              <label htmlFor="new-ev-rationale" className="tr-label">
                Justificativa analítica
              </label>
              <input
                id="new-ev-rationale"
                type="text"
                className="tr-input"
                value={evRationale}
                onChange={(e) => setEvRationale(e.target.value)}
                placeholder="Como esse evento apoia a decisão de negócio?"
                maxLength={600}
              />
            </div>

            <div className="tr-form-footer">
              <span className="tr-muted-sm">Ao adicionar, você poderá copiar o snippet imediatamente.</span>
              <div className="tr-inline-actions">
                <button
                  type="button"
                  className="tr-btn tr-btn-ghost"
                  onClick={() => setShowNewEventForm(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="tr-btn tr-btn-primary">
                  Adicionar e salvar
                </button>
              </div>
            </div>
          </form>
        ) : null}

        <div className="tr-table-wrap">
          <table className="tr-table tr-table-responsive">
            <thead>
              <tr>
                <th>Evento</th>
                <th>Etapa</th>
                <th>Prioridade</th>
                <th>Gatilho &amp; justificativa</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="tr-empty-cell tr-td-empty">
                    Nenhum evento neste filtro. Altere o filtro ou clique em &ldquo;Gerar
                    recomendações com IA&rdquo;.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((ev) => {
                  const isBusy = busyEventId === ev.id;
                  return (
                    <tr key={ev.id}>
                      <td data-label="Evento">
                        <div className="tr-ev-name-cell">
                          <code className="tr-inline-code">{ev.eventName}</code>
                          <span className="tr-muted-xs">
                            {ev.parameters.length} parâmetro
                            {ev.parameters.length === 1 ? '' : 's'}
                            {ev.persisted ? ' · Salvo' : ''}
                          </span>
                        </div>
                      </td>
                      <td data-label="Etapa">
                        <span className="tr-badge tr-badge-muted">
                          {FUNNEL_STAGE_LABELS[ev.funnelStage]}
                        </span>
                      </td>
                      <td data-label="Prioridade">
                        <span
                          className={`tr-badge ${
                            ev.priority === 'alta'
                              ? 'tr-badge-alert'
                              : ev.priority === 'media'
                                ? 'tr-badge-gold'
                                : 'tr-badge-blue'
                          }`}
                        >
                          {PRIORITY_LABELS[ev.priority]}
                        </span>
                      </td>
                      <td className="tr-td-wide" data-label="Gatilho">
                        <strong className="tr-row-title">{ev.trigger}</strong>
                        <p className="tr-row-desc">{ev.rationale}</p>
                      </td>
                      <td data-label="Status">
                        <label htmlFor={`status-${ev.id}`} className="sr-only">
                          Status do evento {ev.eventName}
                        </label>
                        <select
                          id={`status-${ev.id}`}
                          className={`tr-status-select is-${ev.status}`}
                          value={ev.status}
                          disabled={isBusy}
                          onChange={(e) =>
                            onChangeEventStatus(ev, e.target.value as TrackingEventStatus)
                          }
                        >
                          <option value="proposed">Proposto</option>
                          <option value="approved">Aprovado</option>
                          <option value="implemented">Implementado</option>
                        </select>
                      </td>
                      <td className="tr-td-actions" data-label="Ações">
                        <div className="tr-row-actions">
                          <button
                            type="button"
                            className="tr-btn tr-btn-ghost tr-btn-sm"
                            onClick={() => onOpenSnippet(ev)}
                          >
                            <IconCode size={14} />
                            Ver snippet
                          </button>
                          {!ev.persisted ? (
                            <button
                              type="button"
                              className="tr-btn tr-btn-primary tr-btn-sm"
                              disabled={isBusy}
                              onClick={() => onSaveEvent(ev, ev.status === 'proposed' ? 'approved' : ev.status)}
                            >
                              <IconSave size={14} />
                              {isBusy ? 'Salvando...' : 'Aprovar & Salvar'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="tr-btn tr-btn-danger tr-btn-sm"
                              disabled={isBusy}
                              aria-label={`Remover evento ${ev.eventName}`}
                              onClick={() => onDeleteEvent(ev)}
                            >
                              <IconTrash size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </article>

      {/* Seção 2: Backlog de hipóteses com ICE ao vivo */}
      <article className="tr-card">
        <div className="tr-card-header">
          <div>
            <h2 className="tr-card-title">Hipóteses priorizadas por ICE Score</h2>
            <p className="tr-card-desc">
              Ajuste os controles de <strong>Impacto × Confiança × Facilidade</strong> para
              reordenar o backlog em tempo real (escala 1 a 1.000).
            </p>
          </div>
          <button
            type="button"
            className="tr-btn tr-btn-ghost"
            onClick={() => setShowNewExpForm((v) => !v)}
          >
            <IconPlus size={16} />
            Nova hipótese
          </button>
        </div>

        {showNewExpForm ? (
          <form className="tr-inline-form" onSubmit={handleSubmitExperiment}>
            <div className="tr-form-grid">
              <div className="tr-field">
                <label htmlFor="new-exp-title" className="tr-label">
                  Título do experimento
                </label>
                <input
                  id="new-exp-title"
                  type="text"
                  className="tr-input"
                  maxLength={160}
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder="Ex.: Simplificar formulário para 3 campos"
                  required
                />
              </div>

              <div className="tr-field">
                <label htmlFor="new-exp-target" className="tr-label">
                  Elemento alvo
                </label>
                <input
                  id="new-exp-target"
                  type="text"
                  className="tr-input"
                  maxLength={120}
                  value={expTarget}
                  onChange={(e) => setExpTarget(e.target.value)}
                  placeholder="Ex.: CTA do topo"
                />
              </div>

              <div className="tr-field">
                <label htmlFor="new-exp-lift" className="tr-label">
                  Lift esperado (%)
                </label>
                <input
                  id="new-exp-lift"
                  type="number"
                  min={1}
                  max={200}
                  className="tr-input"
                  value={expLift}
                  onChange={(e) => setExpLift(e.target.value)}
                />
              </div>

              <div className="tr-field">
                <label htmlFor="new-exp-metric" className="tr-label">
                  Métrica primária
                </label>
                <input
                  id="new-exp-metric"
                  type="text"
                  className="tr-input"
                  maxLength={100}
                  value={expMetric}
                  onChange={(e) => setExpMetric(e.target.value)}
                />
              </div>
            </div>

            <div className="tr-field tr-mt-3">
              <label htmlFor="new-exp-hyp" className="tr-label">
                Hipótese estruturada (Se fizermos X, então Y, porque Z)
              </label>
              <textarea
                id="new-exp-hyp"
                className="tr-textarea"
                rows={2}
                maxLength={800}
                value={expHypothesis}
                onChange={(e) => setExpHypothesis(e.target.value)}
                required
              />
            </div>

            <div className="tr-form-grid tr-mt-3">
              <div className="tr-field">
                <label htmlFor="new-exp-control" className="tr-label">
                  Texto / estado Controle (A)
                </label>
                <input
                  id="new-exp-control"
                  type="text"
                  className="tr-input"
                  maxLength={400}
                  value={expControl}
                  onChange={(e) => setExpControl(e.target.value)}
                />
              </div>
              <div className="tr-field">
                <label htmlFor="new-exp-variant" className="tr-label">
                  Texto / estado Variante (B)
                </label>
                <input
                  id="new-exp-variant"
                  type="text"
                  className="tr-input"
                  maxLength={400}
                  value={expVariant}
                  onChange={(e) => setExpVariant(e.target.value)}
                />
              </div>
              <div className="tr-field">
                <label htmlFor="new-exp-guard" className="tr-label">
                  Métrica de proteção (guardrail)
                </label>
                <input
                  id="new-exp-guard"
                  type="text"
                  className="tr-input"
                  maxLength={100}
                  value={expGuardrail}
                  onChange={(e) => setExpGuardrail(e.target.value)}
                />
              </div>
            </div>

            <div className="tr-slider-row-3 tr-mt-3">
              <label className="tr-slider-label">
                <span>Impacto: <strong>{expImpact}</strong></span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={expImpact}
                  onChange={(e) => setExpImpact(Number(e.target.value))}
                />
              </label>
              <label className="tr-slider-label">
                <span>Confiança: <strong>{expConfidence}</strong></span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={expConfidence}
                  onChange={(e) => setExpConfidence(Number(e.target.value))}
                />
              </label>
              <label className="tr-slider-label">
                <span>Facilidade: <strong>{expEase}</strong></span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={expEase}
                  onChange={(e) => setExpEase(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="tr-form-footer">
              <span className="tr-muted-sm">
                ICE inicial: <strong>{expImpact * expConfidence * expEase}</strong> / 1000
              </span>
              <div className="tr-inline-actions">
                <button
                  type="button"
                  className="tr-btn tr-btn-ghost"
                  onClick={() => setShowNewExpForm(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="tr-btn tr-btn-primary">
                  Criar e salvar hipótese
                </button>
              </div>
            </div>
          </form>
        ) : null}

        <div className="tr-hyp-list">
          {sortedExperiments.map((exp, idx) => {
            const isBusy = busyExperimentId === exp.id;
            const icePct = Math.min(100, (exp.iceScore / 1000) * 100);
            return (
              <div key={exp.id} className="tr-hyp-row">
                <div className="tr-hyp-main">
                  <div className="tr-hyp-top">
                    <span className="tr-rank-num">#{idx + 1}</span>
                    <strong className="tr-hyp-title">{exp.title}</strong>
                    <span className="tr-badge tr-badge-blue">
                      +{exp.expectedLiftPct}% lift est.
                    </span>
                    {exp.persisted ? (
                      <span className="tr-badge tr-badge-green">Salvo</span>
                    ) : (
                      <span className="tr-badge tr-badge-muted">Rascunho</span>
                    )}
                  </div>
                  <p className="tr-hyp-desc">{exp.hypothesis}</p>
                  <div className="tr-hyp-meta">
                    <span>
                      <strong>Alvo:</strong> {exp.elementTarget}
                    </span>
                    <span>
                      <strong>Métrica:</strong> {exp.primaryMetric}
                    </span>
                  </div>
                </div>

                <div className="tr-hyp-ice-panel">
                  <div className="tr-ice-score-head">
                    <span className="tr-muted-xs">ICE Score</span>
                    <strong className="tr-ice-value">{exp.iceScore}</strong>
                  </div>
                  <div className="tr-bar-track" aria-hidden="true">
                    <div
                      className="tr-bar-fill"
                      style={{
                        width: `${icePct}%`,
                        background:
                          exp.iceScore >= 500
                            ? 'var(--tr-green)'
                            : exp.iceScore >= 300
                              ? 'var(--tr-blue)'
                              : 'var(--tr-gold)',
                      }}
                    />
                  </div>

                  <div className="tr-ice-sliders">
                    <label className="tr-mini-slider">
                      <span>I: {exp.impact}</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        aria-label={`Impacto de ${exp.title}`}
                        value={exp.impact}
                        onChange={(e) =>
                          onUpdateExperimentScores(
                            exp.id,
                            Number(e.target.value),
                            exp.confidence,
                            exp.ease
                          )
                        }
                      />
                    </label>
                    <label className="tr-mini-slider">
                      <span>C: {exp.confidence}</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        aria-label={`Confiança de ${exp.title}`}
                        value={exp.confidence}
                        onChange={(e) =>
                          onUpdateExperimentScores(
                            exp.id,
                            exp.impact,
                            Number(e.target.value),
                            exp.ease
                          )
                        }
                      />
                    </label>
                    <label className="tr-mini-slider">
                      <span>E: {exp.ease}</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        aria-label={`Facilidade de ${exp.title}`}
                        value={exp.ease}
                        onChange={(e) =>
                          onUpdateExperimentScores(
                            exp.id,
                            exp.impact,
                            exp.confidence,
                            Number(e.target.value)
                          )
                        }
                      />
                    </label>
                  </div>

                  <div className="tr-hyp-actions">
                    <button
                      type="button"
                      className="tr-btn tr-btn-primary tr-btn-sm"
                      onClick={() => onPromoteToExperiment(exp)}
                    >
                      Promover para Teste A/B
                      <IconArrowRight size={14} />
                    </button>
                    <button
                      type="button"
                      className="tr-btn tr-btn-ghost tr-btn-sm"
                      disabled={isBusy}
                      onClick={() => onSaveExperiment(exp)}
                    >
                      <IconSave size={14} />
                      {isBusy ? 'Salvando...' : exp.persisted ? 'Salvar ICE' : 'Salvar'}
                    </button>
                    {exp.persisted ? (
                      <button
                        type="button"
                        className="tr-btn tr-btn-danger tr-btn-sm"
                        disabled={isBusy}
                        aria-label={`Excluir hipótese ${exp.title}`}
                        onClick={() => onDeleteExperiment(exp)}
                      >
                        <IconTrash size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </article>
    </section>
  );
}
