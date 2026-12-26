import { lazy, Suspense, useState, type FormEvent } from 'react';
import {
  EXPERIMENT_STATUS_LABELS,
  type ExperimentProposal,
  type ExperimentStatus,
  type GuardrailMatrixRequest,
  type GuardrailMatrixResult,
  type MultiVariantRequest,
  type MultiVariantResult,
  type ProjectRecord,
  type SequentialTestRequest,
  type SequentialTestResult,
} from '../types/growth';
import { AbCalculator } from './AbCalculator';
import { VariantPreview } from './VariantPreview';
import {
  IconCheck,
  IconDatabase,
  IconExperimentar,
  IconPlus,
  IconSave,
  IconSplit,
  IconTrash,
  IconWand,
} from './BrandIcons';

const AdvancedStatsLab = lazy(() =>
  import('./AdvancedStatsLab').then((m) => ({ default: m.AdvancedStatsLab }))
);

export interface ExperimentarViewProps {
  project: ProjectRecord;
  experiments: ExperimentProposal[];
  activeExperimentId: string | null;
  busyExperimentId: string | null;
  onSelectExperiment: (experimentId: string) => void;
  onUpdateExperimentLocal: (
    experimentId: string,
    patch: Partial<ExperimentProposal>
  ) => void;
  onSaveExperiment: (experiment: ExperimentProposal) => Promise<void>;
  onDeleteExperiment: (experiment: ExperimentProposal) => Promise<void>;
  onCreateBlankExperiment: (title: string) => Promise<void>;
  onOpenSplitTest?: (experiment: ExperimentProposal) => void;
  onOpenCopyLab?: (experiment: ExperimentProposal) => void;
  onOpenBigQuerySql?: (experimentId: string) => void;
  onEvaluateSequential?: (req: SequentialTestRequest) => Promise<SequentialTestResult>;
  onEvaluateMultiVariant?: (req: MultiVariantRequest) => Promise<MultiVariantResult>;
  onEvaluateGuardrails?: (req: GuardrailMatrixRequest) => Promise<GuardrailMatrixResult>;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

function getStatusBadgeClass(status: ExperimentStatus): string {
  switch (status) {
    case 'won':
      return 'tr-badge-green';
    case 'running':
      return 'tr-badge-blue';
    case 'ready':
      return 'tr-badge-gold';
    case 'inconclusive':
      return 'tr-badge-alert';
    default:
      return 'tr-badge-muted';
  }
}

export function ExperimentarView({
  project,
  experiments,
  activeExperimentId,
  busyExperimentId,
  onSelectExperiment,
  onUpdateExperimentLocal,
  onSaveExperiment,
  onDeleteExperiment,
  onCreateBlankExperiment,
  onOpenSplitTest,
  onOpenCopyLab,
  onOpenBigQuerySql,
  onEvaluateSequential,
  onEvaluateMultiVariant,
  onEvaluateGuardrails,
  onNotify,
}: ExperimentarViewProps) {
  const [newTitle, setNewTitle] = useState('');
  const [showNewInput, setShowNewInput] = useState(false);
  const [samplePlanNote, setSamplePlanNote] = useState<string | null>(null);

  const activeExperiment =
    experiments.find((e) => e.id === activeExperimentId) ?? experiments[0] ?? null;

  const handleCreateQuick = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onCreateBlankExperiment(newTitle.trim());
    setNewTitle('');
    setShowNewInput(false);
  };

  const dailyVisitors = Math.max(20, Math.round(project.monthlyVisitors / 30));

  const controlCr =
    activeExperiment && activeExperiment.controlVisitors > 0
      ? (activeExperiment.controlConversions / activeExperiment.controlVisitors) * 100
      : 0;
  const variantCr =
    activeExperiment && activeExperiment.variantVisitors > 0
      ? (activeExperiment.variantConversions / activeExperiment.variantVisitors) * 100
      : 0;
  const rawLift = controlCr > 0 ? ((variantCr - controlCr) / controlCr) * 100 : 0;

  return (
    <section className="tr-view" aria-labelledby="experimentar-heading">
      <div className="tr-view-intro">
        <div className="tr-view-title-group">
          <div className="tr-pillar-badge">
            <span className="tr-pillar-icon-wrap">
              <IconExperimentar size={22} />
            </span>
            <span className="tr-pillar-eyebrow">Pilar 3 · Validação &amp; Estatística</span>
          </div>
          <h1 id="experimentar-heading" className="tr-view-title">
            Experimentar variantes e validar significância
          </h1>
          <p className="tr-view-subtitle">
            Visualize o antes e depois lado a lado, registre resultados parciais e calcule o tamanho
            de amostra ideal para decidir com rigor.
          </p>
        </div>

        <div className="tr-view-actions">
          <button
            type="button"
            className="tr-btn tr-btn-ghost"
            onClick={() => setShowNewInput((v) => !v)}
          >
            <IconPlus size={16} />
            Novo teste A/B
          </button>
          {activeExperiment ? (
            <button
              type="button"
              className="tr-btn tr-btn-primary"
              disabled={busyExperimentId === activeExperiment.id}
              onClick={() => onSaveExperiment(activeExperiment)}
            >
              <IconSave size={16} />
              {busyExperimentId === activeExperiment.id
                ? 'Salvando...'
                : activeExperiment.persisted
                  ? 'Salvar alterações'
                  : 'Salvar experimento'}
            </button>
          ) : null}
        </div>
      </div>

      {showNewInput ? (
        <form className="tr-card tr-quick-add-card" onSubmit={handleCreateQuick}>
          <label htmlFor="quick-exp-title" className="tr-label">
            Nome do novo teste A/B
          </label>
          <div className="tr-quick-add-row">
            <input
              id="quick-exp-title"
              type="text"
              className="tr-input"
              maxLength={160}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Ex.: Novo texto de garantia no checkout"
              required
            />
            <button type="submit" className="tr-btn tr-btn-primary">
              Criar teste
            </button>
            <button
              type="button"
              className="tr-btn tr-btn-ghost"
              onClick={() => setShowNewInput(false)}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}

      {/* Seletor de experimentos */}
      <div className="tr-selector-bar" role="region" aria-label="Lista de experimentos A/B">
        <div className="tr-selector-group">
          <span className="tr-selector-label">Experimentos do projeto</span>
          <div className="tr-pill-row">
            {experiments.map((exp) => {
              const selected = activeExperiment?.id === exp.id;
              return (
                <button
                  key={exp.id}
                  type="button"
                  className={`tr-scenario-pill ${selected ? 'is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => {
                    onSelectExperiment(exp.id);
                    setSamplePlanNote(null);
                  }}
                >
                  <strong>{exp.title.length > 34 ? `${exp.title.slice(0, 34)}…` : exp.title}</strong>
                  <span>
                    {EXPERIMENT_STATUS_LABELS[exp.status]} · ICE {exp.iceScore}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {!activeExperiment ? (
        <div className="tr-card">
          <p className="tr-body-text">
            Nenhum experimento selecionado ainda. Crie um novo teste A/B acima ou gere hipóteses no
            pilar <strong>Hipotetizar</strong>.
          </p>
        </div>
      ) : (
        <>
          {/* Painel de configuração e prévia A/B */}
          <article className="tr-card">
            <div className="tr-card-header">
              <div>
                <div className="tr-inline-badges tr-mb-2">
                  <span className={`tr-badge ${getStatusBadgeClass(activeExperiment.status)}`}>
                    {EXPERIMENT_STATUS_LABELS[activeExperiment.status]}
                  </span>
                  <span className="tr-badge tr-badge-navy">ICE {activeExperiment.iceScore}</span>
                  <span className="tr-badge tr-badge-muted">
                    +{activeExperiment.expectedLiftPct}% esperado
                  </span>
                </div>
                <h2 className="tr-card-title">{activeExperiment.title}</h2>
                <p className="tr-card-desc">{activeExperiment.hypothesis}</p>
              </div>

              <div className="tr-inline-actions">
                <label htmlFor="exp-status-select" className="sr-only">
                  Status do experimento
                </label>
                <select
                  id="exp-status-select"
                  className="tr-select tr-select-compact"
                  value={activeExperiment.status}
                  onChange={(e) =>
                    onUpdateExperimentLocal(activeExperiment.id, {
                      status: e.target.value as ExperimentStatus,
                    })
                  }
                >
                  {(Object.keys(EXPERIMENT_STATUS_LABELS) as ExperimentStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {EXPERIMENT_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
                {activeExperiment.persisted ? (
                  <button
                    type="button"
                    className="tr-btn tr-btn-danger tr-btn-sm"
                    onClick={() => onDeleteExperiment(activeExperiment)}
                  >
                    <IconTrash size={14} />
                    Excluir
                  </button>
                ) : null}
              </div>
            </div>

            {onOpenSplitTest || onOpenCopyLab || onOpenBigQuerySql ? (
              <div className="tr-exp-tools-row">
                <div className="tr-inline-actions">
                  {onOpenSplitTest ? (
                    <button
                      type="button"
                      className="tr-btn tr-btn-gold tr-btn-sm"
                      onClick={() => onOpenSplitTest(activeExperiment)}
                    >
                      <IconSplit size={15} />
                      Código Split-Test A/B
                    </button>
                  ) : null}
                  {onOpenCopyLab ? (
                    <button
                      type="button"
                      className="tr-btn tr-btn-ghost tr-btn-sm"
                      onClick={() => onOpenCopyLab(activeExperiment)}
                    >
                      <IconWand size={15} />
                      Laboratório de Copy CRO
                    </button>
                  ) : null}
                  {onOpenBigQuerySql ? (
                    <button
                      type="button"
                      className="tr-btn tr-btn-ghost tr-btn-sm"
                      onClick={() => onOpenBigQuerySql(activeExperiment.id)}
                    >
                      <IconDatabase size={15} />
                      SQL do Teste
                    </button>
                  ) : null}
                </div>
                <span className="tr-muted-xs">
                  Implemente o sorteio anti-flicker, gere copies para Variante B ou consulte os resultados com SRM.
                </span>
              </div>
            ) : null}

            {samplePlanNote ? (
              <div className="tr-note-banner is-success tr-mb-4" role="status">
                <IconCheck size={16} />
                <span>{samplePlanNote}</span>
              </div>
            ) : null}

            <div className="tr-form-grid tr-mb-4">
              <div className="tr-field">
                <label htmlFor="exp-control-copy" className="tr-label">
                  Copy / versão Controle (A)
                </label>
                <input
                  id="exp-control-copy"
                  type="text"
                  className="tr-input"
                  maxLength={400}
                  value={activeExperiment.controlCopy}
                  onChange={(e) =>
                    onUpdateExperimentLocal(activeExperiment.id, { controlCopy: e.target.value })
                  }
                />
              </div>
              <div className="tr-field">
                <label htmlFor="exp-variant-copy" className="tr-label">
                  Copy / versão Variante (B)
                </label>
                <input
                  id="exp-variant-copy"
                  type="text"
                  className="tr-input"
                  maxLength={400}
                  value={activeExperiment.variantCopy}
                  onChange={(e) =>
                    onUpdateExperimentLocal(activeExperiment.id, { variantCopy: e.target.value })
                  }
                />
              </div>
            </div>

            <VariantPreview
              experiment={activeExperiment}
              pageUrl={project.url}
              onCopySpec={() => {
                onNotify('Especificação do experimento copiada para a área de transferência.', 'success');
              }}
            />
          </article>

          {/* Registro rápido de resultados + nota de aprendizado */}
          <article className="tr-card">
            <div className="tr-card-header">
              <div>
                <h2 className="tr-card-title">Resultados coletados &amp; aprendizado</h2>
                <p className="tr-card-desc">
                  Atualize os números observados no Controle (A) e na Variante (B). Os valores
                  alimentam automaticamente a calculadora estatística abaixo.
                </p>
              </div>
              {activeExperiment.controlVisitors > 0 && activeExperiment.variantVisitors > 0 ? (
                <span
                  className={`tr-badge ${rawLift >= 0 ? 'tr-badge-green' : 'tr-badge-alert'}`}
                >
                  Lift observado: {rawLift >= 0 ? '+' : ''}
                  {rawLift.toFixed(1).replace('.', ',')}%
                </span>
              ) : null}
            </div>

            <div className="tr-form-grid-4">
              <div className="tr-field">
                <label htmlFor="res-ctrl-vis" className="tr-label">
                  Visitantes A (Controle)
                </label>
                <input
                  id="res-ctrl-vis"
                  type="number"
                  min={0}
                  className="tr-input"
                  value={activeExperiment.controlVisitors}
                  onChange={(e) =>
                    onUpdateExperimentLocal(activeExperiment.id, {
                      controlVisitors: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
              <div className="tr-field">
                <label htmlFor="res-ctrl-conv" className="tr-label">
                  Conversões A ({controlCr.toFixed(2).replace('.', ',')}%)
                </label>
                <input
                  id="res-ctrl-conv"
                  type="number"
                  min={0}
                  className="tr-input"
                  value={activeExperiment.controlConversions}
                  onChange={(e) =>
                    onUpdateExperimentLocal(activeExperiment.id, {
                      controlConversions: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
              <div className="tr-field">
                <label htmlFor="res-var-vis" className="tr-label">
                  Visitantes B (Variante)
                </label>
                <input
                  id="res-var-vis"
                  type="number"
                  min={0}
                  className="tr-input"
                  value={activeExperiment.variantVisitors}
                  onChange={(e) =>
                    onUpdateExperimentLocal(activeExperiment.id, {
                      variantVisitors: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
              <div className="tr-field">
                <label htmlFor="res-var-conv" className="tr-label">
                  Conversões B ({variantCr.toFixed(2).replace('.', ',')}%)
                </label>
                <input
                  id="res-var-conv"
                  type="number"
                  min={0}
                  className="tr-input"
                  value={activeExperiment.variantConversions}
                  onChange={(e) =>
                    onUpdateExperimentLocal(activeExperiment.id, {
                      variantConversions: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
            </div>

            <div className="tr-field tr-mt-4">
              <label htmlFor="exp-learning-note" className="tr-label">
                Nota de aprendizado / decisão
              </label>
              <textarea
                id="exp-learning-note"
                className="tr-textarea"
                rows={3}
                maxLength={1000}
                value={activeExperiment.learningNote}
                onChange={(e) =>
                  onUpdateExperimentLocal(activeExperiment.id, { learningNote: e.target.value })
                }
                placeholder="Registre o que foi observado (ex.: comportamento mobile, impacto nas métricas de proteção, próximo passo)..."
              />
            </div>

            <div className="tr-form-footer">
              <span className="tr-muted-sm">
                Métrica primária: <strong>{activeExperiment.primaryMetric}</strong> · Proteção:{' '}
                <strong>{activeExperiment.guardrailMetric}</strong>
              </span>
              <button
                type="button"
                className="tr-btn tr-btn-primary"
                disabled={busyExperimentId === activeExperiment.id}
                onClick={() => onSaveExperiment(activeExperiment)}
              >
                <IconSave size={15} />
                {busyExperimentId === activeExperiment.id ? 'Salvando...' : 'Salvar resultados'}
              </button>
            </div>
          </article>

          {/* Calculadora estatística A/B */}
          <AbCalculator
            key={`${activeExperiment.id}-${activeExperiment.controlVisitors}-${activeExperiment.controlConversions}-${activeExperiment.variantVisitors}-${activeExperiment.variantConversions}`}
            initialDailyVisitors={dailyVisitors}
            initialBaselineRatePct={project.baselineConversionRate > 0 ? project.baselineConversionRate : 2.5}
            initialControlVisitors={activeExperiment.controlVisitors}
            initialControlConversions={activeExperiment.controlConversions}
            initialVariantVisitors={activeExperiment.variantVisitors}
            initialVariantConversions={activeExperiment.variantConversions}
            initialMdeRelativePct={activeExperiment.expectedLiftPct || 15}
            onUseSampleSize={(samplePerVariant, estimatedDays) => {
              const note = `Meta de amostra definida: ${samplePerVariant.toLocaleString('pt-BR')} visitantes por variante (~${estimatedDays} dias no tráfego atual).`;
              setSamplePlanNote(note);
              onNotify(note, 'info');
            }}
          />

          {onEvaluateSequential && onEvaluateMultiVariant && onEvaluateGuardrails ? (
            <Suspense
              fallback={
                <div className="tr-card tr-loading-card" role="status">
                  Carregando laboratório estatístico avançado...
                </div>
              }
            >
              <AdvancedStatsLab
                experiment={activeExperiment}
                baselineRatePct={
                  project.baselineConversionRate > 0 ? project.baselineConversionRate : 2.5
                }
                onEvaluateSequential={onEvaluateSequential}
                onEvaluateMultiVariant={onEvaluateMultiVariant}
                onEvaluateGuardrails={onEvaluateGuardrails}
              />
            </Suspense>
          ) : null}
        </>
      )}
    </section>
  );
}
