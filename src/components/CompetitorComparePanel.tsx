import React, { useEffect, useId, useState } from 'react';
import {
  GOAL_LABELS,
  type PageAuditResult,
  type ProjectRecord,
} from '../types/growth';
import type {
  CompetitiveAxisId,
  CompetitiveAxisScore,
  CompetitiveCompareRequest,
  CompetitiveCompareResult,
  CompetitiveGapHypothesis,
  CompetitivePageSummary,
  CwvHealthEstimate,
} from '../types/pack5';
import {
  IconAlert,
  IconArrowRight,
  IconCheck,
  IconCrescer,
  IconGlobe,
  IconHipotetizar,
  IconPlus,
  IconRefresh,
  IconSpark,
} from './BrandIcons';

export interface CompetitorComparePanelProps {
  project: ProjectRecord;
  primaryAudit: PageAuditResult;
  onCompare: (req: CompetitiveCompareRequest) => Promise<CompetitiveCompareResult>;
  onPromoteGapToExperiment: (gap: CompetitiveGapHypothesis) => Promise<void> | void;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

const AXIS_LABELS: Record<CompetitiveAxisId, string> = {
  value_prop: 'Proposta de Valor',
  cta_conversion: 'CTAs & Conversão',
  form_friction: 'Fricção de Formulário',
  social_proof: 'Prova Social & Confiança',
  martech_performance: 'Martech & Performance',
};

function normalizeCompetitorUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function formatLcpSeconds(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  return `${(safeMs / 1000).toFixed(2).replace('.', ',')} s`;
}

function formatKb(kb: number): string {
  const safeKb = Number.isFinite(kb) ? Math.max(0, kb) : 0;
  return `${safeKb.toFixed(1).replace('.', ',')} KB`;
}

function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta} pts`;
  if (delta < 0) return `${delta} pts`;
  return '0 pts';
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

type ExtendedCwvSource = 'crux_field' | 'lighthouse_lab' | 'heuristic_fallback';

type ExtendedCwvHealth = CwvHealthEstimate & {
  source?: ExtendedCwvSource;
  performanceScore?: number;
  inpMs?: number;
  cls?: number;
};

function getCwvBadgeClass(grade: CwvHealthEstimate['perfGrade']): string {
  if (grade === 'Bom') return 'tr-badge tr-badge-green';
  if (grade === 'Precisa melhorar') return 'tr-badge tr-badge-gold';
  return 'tr-badge tr-badge-alert';
}

function getCwvSourceBadge(source?: ExtendedCwvSource): {
  label: string;
  className: string;
} | null {
  if (source === 'crux_field') {
    return { label: 'CrUX (Campo Real)', className: 'tr-badge tr-badge-green' };
  }
  if (source === 'lighthouse_lab') {
    return { label: 'Lighthouse (Lab)', className: 'tr-badge tr-badge-blue' };
  }
  if (source === 'heuristic_fallback') {
    return { label: 'Estimativa HTML', className: 'tr-badge tr-badge-gold' };
  }
  return null;
}

function getWinnerBadge(winner: 'primary' | 'competitor' | 'tie') {
  if (winner === 'primary') {
    return {
      className: 'tr-badge tr-badge-green',
      text: 'Você lidera',
    };
  }
  if (winner === 'competitor') {
    return {
      className: 'tr-badge tr-badge-gold',
      text: 'Concorrente lidera',
    };
  }
  return {
    className: 'tr-badge tr-badge-muted',
    text: 'Empate técnico',
  };
}

function renderSummaryCard(
  page: CompetitivePageSummary,
  roleLabel: string,
  isPrimary: boolean,
  isWinner: boolean,
  isTie: boolean
) {
  return (
    <article
      className={`tr-comp-score-card ${isPrimary ? 'is-primary' : 'is-competitor'} ${
        isWinner ? 'is-winner' : ''
      }`}
    >
      <div className="tr-comp-score-card-top">
        <div className="tr-comp-score-role">
          <span
            className={`tr-badge ${isPrimary ? 'tr-badge-blue' : 'tr-badge-navy'}`}
          >
            {roleLabel}
          </span>
          {isWinner && (
            <span className="tr-badge tr-badge-green">
              <IconCheck size={13} />
              <span>Melhor nota</span>
            </span>
          )}
          {!isWinner && isTie && (
            <span className="tr-badge tr-badge-muted">
              <span>Empate</span>
            </span>
          )}
        </div>

        <div className="tr-comp-score-number-wrap">
          <span className="tr-comp-score-number">{page.auditScore}</span>
          <span className="tr-comp-score-scale">/100</span>
        </div>
      </div>

      <div className="tr-comp-score-identity">
        <h4 className="tr-comp-score-title">
          {page.name || page.title || roleLabel}
        </h4>
        <p className="tr-comp-score-url">
          <IconGlobe size={14} />
          <span>{page.url}</span>
        </p>
      </div>

      <dl className="tr-comp-mini-stats">
        <div className="tr-comp-mini-stat">
          <dt>CTAs</dt>
          <dd>{page.ctaCount}</dd>
        </div>
        <div className="tr-comp-mini-stat">
          <dt>Formulários</dt>
          <dd>{page.formCount}</dd>
        </div>
        <div className="tr-comp-mini-stat">
          <dt>Prova social</dt>
          <dd>{page.socialProofCount}</dd>
        </div>
      </dl>
    </article>
  );
}

function renderCwvCard(page: CompetitivePageSummary, roleLabel: string, isPrimary: boolean) {
  const cwv = page.cwv as ExtendedCwvHealth;
  const badgeClass = getCwvBadgeClass(cwv.perfGrade);
  const sourceBadge = getCwvSourceBadge(cwv.source);
  const hasScore =
    typeof cwv.performanceScore === 'number' &&
    Number.isFinite(cwv.performanceScore);
  const hasInp = typeof cwv.inpMs === 'number' && Number.isFinite(cwv.inpMs);
  const hasCls = typeof cwv.cls === 'number' && Number.isFinite(cwv.cls);
  const isLiveLcp =
    cwv.source === 'crux_field' || cwv.source === 'lighthouse_lab';

  return (
    <article className="tr-comp-cwv-card">
      <div className="tr-comp-cwv-head">
        <div>
          <div className="tr-comp-cwv-badges">
            <span className={`tr-badge ${isPrimary ? 'tr-badge-blue' : 'tr-badge-navy'}`}>
              {roleLabel}
            </span>
            {sourceBadge && (
              <span className={sourceBadge.className}>{sourceBadge.label}</span>
            )}
          </div>
          <h4 className="tr-comp-cwv-title">{page.name || page.title || roleLabel}</h4>
        </div>

        <span className={badgeClass}>
          {cwv.perfGrade === 'Bom' ? <IconCheck size={13} /> : <IconAlert size={13} />}
          <span>{cwv.perfGrade}</span>
        </span>
      </div>

      <dl className="tr-comp-cwv-metrics">
        <div className="tr-comp-cwv-metric">
          <dt>{isLiveLcp ? 'LCP' : 'LCP estimado'}</dt>
          <dd>{formatLcpSeconds(cwv.estimatedLcpMs)}</dd>
        </div>
        {hasScore && (
          <div className="tr-comp-cwv-metric">
            <dt>Score PSI</dt>
            <dd>{Math.round(cwv.performanceScore!)}/100</dd>
          </div>
        )}
        {hasInp && (
          <div className="tr-comp-cwv-metric">
            <dt>INP</dt>
            <dd>{Math.round(Math.max(0, cwv.inpMs!))} ms</dd>
          </div>
        )}
        {hasCls && (
          <div className="tr-comp-cwv-metric">
            <dt>CLS</dt>
            <dd>{Math.max(0, cwv.cls!).toFixed(2).replace('.', ',')}</dd>
          </div>
        )}
        <div className="tr-comp-cwv-metric">
          <dt>Peso HTML</dt>
          <dd>{formatKb(cwv.htmlWeightKb)}</dd>
        </div>
        <div className="tr-comp-cwv-metric">
          <dt>Trackers</dt>
          <dd>{cwv.trackerWeightCount}</dd>
        </div>
        <div className="tr-comp-cwv-metric">
          <dt>Nota Mobile</dt>
          <dd>{cwv.mobileReadinessScore}/100</dd>
        </div>
      </dl>

      <p className="tr-comp-cwv-note">{cwv.cwvNote}</p>
    </article>
  );
}

export function CompetitorComparePanel({
  project,
  primaryAudit,
  onCompare,
  onPromoteGapToExperiment,
  onNotify,
}: CompetitorComparePanelProps) {
  const baseId = useId();
  const [competitorUrl, setCompetitorUrl] = useState('');
  const [competitorName, setCompetitorName] = useState('');
  const [competitorHtml, setCompetitorHtml] = useState('');
  const [showHtmlInput, setShowHtmlInput] = useState(false);
  const [includeLiveCwv, setIncludeLiveCwv] = useState(false);

  const [loadingMode, setLoadingMode] = useState<'url' | 'demo' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<CompetitiveCompareResult | null>(null);

  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [promotedIds, setPromotedIds] = useState<Record<string, boolean>>({});
  const [liveStatus, setLiveStatus] = useState('');

  useEffect(() => {
    setResult(null);
    setErrorMessage(null);
    setPromotedIds({});
    setPromotingId(null);
    setLiveStatus('');
  }, [project.id]);

  const urlInputId = `${baseId}-competitor-url`;
  const nameInputId = `${baseId}-competitor-name`;
  const htmlInputId = `${baseId}-competitor-html`;
  const htmlPanelId = `${baseId}-html-panel`;
  const liveCwvToggleId = `${baseId}-live-cwv-toggle`;

  const isLoading = loadingMode !== null;

  const handleCompareUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    const normalizedUrl = normalizeCompetitorUrl(competitorUrl);
    const trimmedHtml = showHtmlInput ? competitorHtml.trim() : '';

    if (!normalizedUrl && !trimmedHtml) {
      const msg =
        'Informe a URL do concorrente ou cole o HTML da página para iniciar a comparação.';
      setErrorMessage(msg);
      onNotify(msg, 'error');
      return;
    }

    setErrorMessage(null);
    setLoadingMode('url');

    try {
      const requestPayload = {
        primaryUrl: primaryAudit.url || project.url,
        primaryAudit,
        competitorUrl: normalizedUrl || undefined,
        competitorHtml: trimmedHtml || undefined,
        competitorName: competitorName.trim() || undefined,
        goal: project.goal,
        useDemoCompetitor: false,
        includeLiveCwv,
      } as CompetitiveCompareRequest & { includeLiveCwv?: boolean };
      const response = await onCompare(requestPayload);
      setResult(response);
      setPromotedIds({});
      setLiveStatus('Comparação competitiva concluída.');
      onNotify('Comparação competitiva concluída.', 'success');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível analisar a página concorrente. Verifique a URL ou cole o HTML.';
      setErrorMessage(msg);
      onNotify(msg, 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleBenchmarkDemo = async () => {
    if (isLoading) return;
    setErrorMessage(null);
    setLoadingMode('demo');

    try {
      const requestPayload = {
        primaryUrl: primaryAudit.url || project.url,
        primaryAudit,
        goal: project.goal,
        useDemoCompetitor: true,
        includeLiveCwv,
      } as CompetitiveCompareRequest & { includeLiveCwv?: boolean };
      const response = await onCompare(requestPayload);
      setResult(response);
      setPromotedIds({});
      setLiveStatus('Benchmark do segmento gerado com sucesso.');
      onNotify('Benchmark do segmento carregado com sucesso.', 'success');
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível gerar o benchmark do segmento agora.';
      setErrorMessage(msg);
      onNotify(msg, 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handlePromoteGap = async (gap: CompetitiveGapHypothesis) => {
    if (promotedIds[gap.id] || promotingId === gap.id) return;
    setPromotingId(gap.id);
    try {
      await onPromoteGapToExperiment(gap);
      setPromotedIds((prev) => ({ ...prev, [gap.id]: true }));
      setLiveStatus(`Hipótese "${gap.title}" adicionada aos experimentos.`);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível criar a hipótese A/B a partir deste gap.';
      onNotify(msg, 'error');
    } finally {
      setPromotingId((prev) => (prev === gap.id ? null : prev));
    }
  };

  return (
    <section
      className="tr-card tr-comp-panel"
      aria-labelledby={`${baseId}-heading`}
    >
      <div className="tr-card-header tr-comp-header">
        <div>
          <div className="tr-comp-eyebrow-row">
            <span className="tr-badge tr-badge-navy">
              <IconCrescer size={13} />
              <span>Inteligência Competitiva CRO</span>
            </span>
            <span className="tr-badge tr-badge-info">
              {GOAL_LABELS[project.goal] ?? project.goal}
            </span>
          </div>
          <h3 id={`${baseId}-heading`} className="tr-card-title tr-comp-title">
            Comparativo Competitivo &amp; Saúde de Página
          </h3>
          <p className="tr-card-desc">
            Compare sua página com um concorrente direto ou com o benchmark do segmento em 5 eixos de conversão, Core Web Vitals estimado, stack de trackers e hipóteses A/B prontas.
          </p>
        </div>
      </div>

      <form className="tr-comp-form" onSubmit={handleCompareUrl} noValidate>
        <div className="tr-comp-form-row">
          <div className="tr-field tr-comp-url-field">
            <label htmlFor={urlInputId} className="tr-label">
              URL do concorrente
            </label>
            <input
              id={urlInputId}
              type="url"
              className="tr-input"
              placeholder="https://concorrente.com.br/oferta"
              value={competitorUrl}
              onChange={(e) => setCompetitorUrl(e.target.value)}
              disabled={isLoading}
            />
          </div>

          <div className="tr-comp-form-actions">
            <button
              type="submit"
              className="tr-btn tr-btn-primary"
              disabled={isLoading}
            >
              {loadingMode === 'url' ? (
                <>
                  <IconRefresh size={16} />
                  <span>Comparando URL...</span>
                </>
              ) : (
                <>
                  <IconGlobe size={16} />
                  <span>Comparar URL</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="tr-btn tr-btn-gold"
              onClick={handleBenchmarkDemo}
              disabled={isLoading}
            >
              {loadingMode === 'demo' ? (
                <>
                  <IconRefresh size={16} />
                  <span>Gerando benchmark...</span>
                </>
              ) : (
                <>
                  <IconSpark size={16} />
                  <span>Benchmark do Segmento</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="tr-comp-cwv-toggle">
          <label className="tr-comp-cwv-toggle-label" htmlFor={liveCwvToggleId}>
            <input
              id={liveCwvToggleId}
              type="checkbox"
              className="tr-comp-cwv-checkbox"
              checked={includeLiveCwv}
              onChange={(e) => setIncludeLiveCwv(e.target.checked)}
              disabled={isLoading}
            />
            <span>Incluir Core Web Vitals reais (PageSpeed / CrUX)</span>
          </label>
          <span className="tr-muted-xs">
            Desativado por padrão para comparação instantânea; ative para consultar CrUX/PageSpeed ao vivo.
          </span>
        </div>

        <div className="tr-comp-html-toggle-row">
          <button
            type="button"
            className="tr-comp-toggle-btn"
            aria-expanded={showHtmlInput}
            aria-controls={htmlPanelId}
            onClick={() => setShowHtmlInput((prev) => !prev)}
            disabled={isLoading}
          >
            <span>
              {showHtmlInput
                ? 'Ocultar HTML manual do concorrente'
                : 'Colar HTML do concorrente (opcional)'}
            </span>
          </button>
          <span className="tr-muted-xs">
            Útil se a página do concorrente exigir renderização no navegador ou bloquear leitura direta.
          </span>
        </div>

        {showHtmlInput && (
          <div id={htmlPanelId} className="tr-comp-html-box">
            <div className="tr-field">
              <label htmlFor={nameInputId} className="tr-label">
                Nome do concorrente (opcional)
              </label>
              <input
                id={nameInputId}
                type="text"
                className="tr-input"
                placeholder="Ex.: Líder de Mercado"
                value={competitorName}
                onChange={(e) => setCompetitorName(e.target.value)}
                disabled={isLoading}
              />
            </div>

            <div className="tr-field">
              <label htmlFor={htmlInputId} className="tr-label">
                HTML da página concorrente
              </label>
              <textarea
                id={htmlInputId}
                className="tr-textarea"
                rows={4}
                placeholder="Cole aqui o código HTML inspecionado da página concorrente..."
                value={competitorHtml}
                onChange={(e) => setCompetitorHtml(e.target.value)}
                disabled={isLoading}
              />
            </div>
          </div>
        )}
      </form>

      {errorMessage && (
        <div className="tr-comp-error" role="alert">
          <IconAlert size={18} />
          <span>{errorMessage}</span>
        </div>
      )}

      {isLoading && (
        <div className="tr-comp-loading" aria-busy="true" aria-live="polite">
          <IconRefresh size={20} />
          <div>
            <strong>Processando inteligência competitiva...</strong>
            <p className="tr-muted-sm">
              Avaliando proposta de valor, CTAs, formulários, sinais de confiança, trackers e Core Web Vitals estimado.
            </p>
          </div>
        </div>
      )}

      {!result && !isLoading && (
        <div className="tr-comp-empty">
          <div className="tr-comp-empty-copy">
            <h4 className="tr-comp-empty-title">
              Descubra onde sua página ganha ou perde conversão
            </h4>
            <p className="tr-muted-sm">
              Informe a URL de um concorrente acima para análise em tempo real ou rode o Benchmark do Segmento em 1 clique para comparar imediatamente com uma referência de alta conversão.
            </p>
          </div>
          <button
            type="button"
            className="tr-btn tr-btn-gold"
            onClick={handleBenchmarkDemo}
          >
            <IconSpark size={16} />
            <span>Rodar Benchmark em 1 clique</span>
          </button>
        </div>
      )}

      {result && !isLoading && (
        <div className="tr-comp-results">
          {/* Placar Geral Lado a Lado */}
          <div className="tr-comp-section">
            <div className="tr-comp-section-head">
              <h4 className="tr-comp-section-title">Placar Geral de Conversão</h4>
              <div className="tr-comp-delta-pill">
                <span
                  className={
                    result.overallWinner === 'primary'
                      ? 'tr-badge tr-badge-green'
                      : result.overallWinner === 'competitor'
                        ? 'tr-badge tr-badge-gold'
                        : 'tr-badge tr-badge-muted'
                  }
                >
                  {result.overallWinner === 'primary'
                    ? 'Vantagem sua'
                    : result.overallWinner === 'competitor'
                      ? 'Vantagem do concorrente'
                      : 'Empate técnico'}
                  {' · '}
                  {formatDelta(result.overallDelta)}
                </span>
              </div>
            </div>

            <div className="tr-comp-scoreboard">
              {renderSummaryCard(
                result.primary,
                'Sua página',
                true,
                result.overallWinner === 'primary',
                result.overallWinner === 'tie'
              )}
              {renderSummaryCard(
                result.competitor,
                'Concorrente',
                false,
                result.overallWinner === 'competitor',
                result.overallWinner === 'tie'
              )}
            </div>

            <div className="tr-notice-box tr-comp-summary-box">
              <IconHipotetizar size={18} />
              <span>{result.summary}</span>
            </div>
          </div>

          {/* 5 Eixos Comparativos */}
          <div className="tr-comp-section">
            <div className="tr-comp-section-head">
              <h4 className="tr-comp-section-title">
                Comparativo nos 5 Eixos de CRO
              </h4>
              <div className="tr-comp-legend" aria-label="Legenda das barras">
                <span className="tr-comp-legend-item">
                  <span className="tr-comp-swatch is-primary" aria-hidden="true" />
                  <span>Sua página</span>
                </span>
                <span className="tr-comp-legend-item">
                  <span className="tr-comp-swatch is-competitor" aria-hidden="true" />
                  <span>Concorrente</span>
                </span>
              </div>
            </div>

            <div className="tr-comp-axes-list">
              {result.axes.map((axis: CompetitiveAxisScore) => {
                const winnerBadge = getWinnerBadge(axis.winner);
                const primaryPct = clampPct(axis.primaryScore);
                const competitorPct = clampPct(axis.competitorScore);
                const axisLabel = axis.label || AXIS_LABELS[axis.axis] || axis.axis;

                return (
                  <article key={axis.axis} className="tr-comp-axis-card">
                    <div className="tr-comp-axis-top">
                      <h5 className="tr-comp-axis-name">{axisLabel}</h5>
                      <div className="tr-comp-axis-badges">
                        <span className={winnerBadge.className}>
                          {axis.winner === 'primary' && <IconCheck size={12} />}
                          {axis.winner === 'competitor' && <IconAlert size={12} />}
                          <span>{winnerBadge.text}</span>
                        </span>
                        <span className="tr-badge tr-badge-muted">
                          {formatDelta(axis.delta)}
                        </span>
                      </div>
                    </div>

                    <div className="tr-comp-bars">
                      <div className="tr-comp-bar-row">
                        <div className="tr-comp-bar-meta">
                          <span>Sua página</span>
                          <strong>{primaryPct}/100</strong>
                        </div>
                        <div
                          className="tr-comp-bar-track"
                          role="progressbar"
                          aria-label={`${axisLabel} - Sua página`}
                          aria-valuenow={primaryPct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="tr-comp-bar-fill is-primary"
                            style={{ width: `${primaryPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="tr-comp-bar-row">
                        <div className="tr-comp-bar-meta">
                          <span>Concorrente</span>
                          <strong>{competitorPct}/100</strong>
                        </div>
                        <div
                          className="tr-comp-bar-track"
                          role="progressbar"
                          aria-label={`${axisLabel} - Concorrente`}
                          aria-valuenow={competitorPct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="tr-comp-bar-fill is-competitor"
                            style={{ width: `${competitorPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <p className="tr-comp-axis-insight">{axis.insight}</p>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Saúde de Performance & Core Web Vitals */}
          <div className="tr-comp-section">
            <div className="tr-comp-section-head">
              <h4 className="tr-comp-section-title">
                {(result.primary.cwv as ExtendedCwvHealth).source === 'crux_field' ||
                (result.primary.cwv as ExtendedCwvHealth).source === 'lighthouse_lab' ||
                (result.competitor.cwv as ExtendedCwvHealth).source === 'crux_field' ||
                (result.competitor.cwv as ExtendedCwvHealth).source === 'lighthouse_lab'
                  ? 'Saúde de Performance & Core Web Vitals'
                  : 'Saúde de Performance & Core Web Vitals (Estimado)'}
              </h4>
            </div>

            <div className="tr-comp-cwv-grid">
              {renderCwvCard(result.primary, 'Sua página', true)}
              {renderCwvCard(result.competitor, 'Concorrente', false)}
            </div>
          </div>

          {/* Diferença de Martech / Trackers */}
          <div className="tr-comp-section">
            <div className="tr-comp-section-head">
              <h4 className="tr-comp-section-title">
                Diferença de Martech &amp; Trackers
              </h4>
            </div>

            <div className="tr-comp-martech-grid">
              <div className="tr-comp-martech-group">
                <h5 className="tr-comp-martech-title">
                  Apenas você ({result.martechDiff.onlyPrimary.length})
                </h5>
                {result.martechDiff.onlyPrimary.length > 0 ? (
                  <div className="tr-comp-chip-list">
                    {result.martechDiff.onlyPrimary.map((tracker) => (
                      <span key={tracker} className="tr-badge tr-badge-blue">
                        {tracker}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="tr-muted-xs">Nenhum tracker exclusivo detectado.</p>
                )}
              </div>

              <div className="tr-comp-martech-group">
                <h5 className="tr-comp-martech-title">
                  Apenas concorrente ({result.martechDiff.onlyCompetitor.length})
                </h5>
                {result.martechDiff.onlyCompetitor.length > 0 ? (
                  <div className="tr-comp-chip-list">
                    {result.martechDiff.onlyCompetitor.map((tracker) => (
                      <span key={tracker} className="tr-badge tr-badge-gold">
                        {tracker}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="tr-muted-xs">Nenhum tracker exclusivo do concorrente.</p>
                )}
              </div>

              <div className="tr-comp-martech-group">
                <h5 className="tr-comp-martech-title">
                  Em comum ({result.martechDiff.shared.length})
                </h5>
                {result.martechDiff.shared.length > 0 ? (
                  <div className="tr-comp-chip-list">
                    {result.martechDiff.shared.map((tracker) => (
                      <span key={tracker} className="tr-badge tr-badge-green">
                        {tracker}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="tr-muted-xs">Nenhum tracker em comum identificado.</p>
                )}
              </div>
            </div>
          </div>

          {/* Gaps Prioritários -> Hipóteses A/B */}
          <div className="tr-comp-section">
            <div className="tr-comp-section-head">
              <h4 className="tr-comp-section-title">
                Gaps Prioritários → Hipóteses A/B
              </h4>
              <span className="tr-muted-xs">
                Converta lacunas competitivas em experimentos priorizados por ICE.
              </span>
            </div>

            {result.gapHypotheses.length === 0 ? (
              <div className="tr-notice-box">
                <IconCheck size={18} />
                <span>
                  Sua página superou ou empatou nos principais critérios avaliados. Experimente comparar com outro concorrente para descobrir novas alavancas.
                </span>
              </div>
            ) : (
              <div className="tr-comp-gaps-list">
                {result.gapHypotheses.map((gap) => {
                  const isAdded = Boolean(promotedIds[gap.id]);
                  const isPromoting = promotingId === gap.id;
                  const axisLabel = AXIS_LABELS[gap.sourceAxis] || gap.sourceAxis;

                  return (
                    <article key={gap.id} className="tr-comp-gap-card">
                      <div className="tr-comp-gap-header">
                        <div className="tr-comp-gap-badges">
                          <span className="tr-badge tr-badge-navy">{axisLabel}</span>
                          <span className="tr-badge tr-badge-gold">
                            ICE {gap.iceScore}
                          </span>
                          <span className="tr-badge tr-badge-green">
                            +{gap.expectedLiftPct}% lift est.
                          </span>
                        </div>

                        <button
                          type="button"
                          className={`tr-btn ${isAdded ? 'tr-btn-green' : 'tr-btn-primary'}`}
                          onClick={() => handlePromoteGap(gap)}
                          disabled={isAdded || isPromoting}
                        >
                          {isAdded ? (
                            <>
                              <IconCheck size={15} />
                              <span>Adicionada</span>
                            </>
                          ) : isPromoting ? (
                            <>
                              <IconRefresh size={15} />
                              <span>Criando...</span>
                            </>
                          ) : (
                            <>
                              <IconPlus size={15} />
                              <span>Criar Hipótese A/B</span>
                            </>
                          )}
                        </button>
                      </div>

                      <h5 className="tr-comp-gap-title">{gap.title}</h5>
                      <p className="tr-comp-gap-hypothesis">{gap.hypothesis}</p>

                      <div className="tr-comp-gap-meta">
                        <span>
                          <strong>Elemento alvo:</strong> {gap.elementTarget}
                        </span>
                        <span>
                          <strong>Métrica primária:</strong> {gap.primaryMetric}
                        </span>
                        <span>
                          <strong>Guardrail:</strong> {gap.guardrailMetric}
                        </span>
                        <span>
                          <strong>ICE:</strong> I {gap.impact} · C {gap.confidence} · E {gap.ease}
                        </span>
                      </div>

                      <div className="tr-comp-copy-diff">
                        <div className="tr-comp-copy-box is-control">
                          <span className="tr-comp-copy-label">Controle (A)</span>
                          <p className="tr-comp-copy-text">{gap.controlCopy}</p>
                        </div>
                        <div className="tr-comp-copy-arrow" aria-hidden="true">
                          <IconArrowRight size={16} />
                        </div>
                        <div className="tr-comp-copy-box is-variant">
                          <span className="tr-comp-copy-label">Variante sugerida (B)</span>
                          <p className="tr-comp-copy-text">{gap.variantCopy}</p>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <span className="tr-sr-status" aria-live="polite">
        {liveStatus}
      </span>
    </section>
  );
}
