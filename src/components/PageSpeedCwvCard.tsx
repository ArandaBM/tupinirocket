import { useId } from 'react';
import {
  IconAlert,
  IconCheck,
  IconCrescer,
  IconGlobe,
  IconRefresh,
} from './BrandIcons';

export type PageSpeedCwvSource =
  | 'crux_field'
  | 'lighthouse_lab'
  | 'heuristic_fallback';

export interface PageSpeedCwvOpportunity {
  id: string;
  title: string;
  savingsMs: number;
}

export interface PageSpeedCwvResult {
  url: string;
  strategy: 'mobile' | 'desktop';
  source: PageSpeedCwvSource;
  performanceScore: number;
  lcpMs: number;
  inpMs: number;
  cls: number;
  fcpMs: number;
  ttfbMs: number;
  grade: 'Bom' | 'Precisa melhorar' | 'Crítico';
  opportunities: PageSpeedCwvOpportunity[];
  fetchedAt: string;
  note: string;
}

export interface PageSpeedCwvCardProps {
  url: string;
  cwv: PageSpeedCwvResult | null;
  isLoading: boolean;
  error: string | null;
  strategy: 'mobile' | 'desktop';
  onChangeStrategy: (s: 'mobile' | 'desktop') => void;
  onMeasure: () => void;
}

type MetricGrade = 'Bom' | 'Precisa melhorar' | 'Crítico';

function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getSourceBadge(source: PageSpeedCwvSource): {
  label: string;
  className: string;
} {
  switch (source) {
    case 'crux_field':
      return {
        label: 'CrUX (Campo Real)',
        className: 'tr-badge tr-badge-green',
      };
    case 'lighthouse_lab':
      return {
        label: 'Lighthouse (Lab)',
        className: 'tr-badge tr-badge-blue',
      };
    case 'heuristic_fallback':
    default:
      return {
        label: 'Estimativa HTML',
        className: 'tr-badge tr-badge-gold',
      };
  }
}

function getGradeBadgeClass(grade: MetricGrade): string {
  if (grade === 'Bom') return 'tr-badge tr-badge-green';
  if (grade === 'Precisa melhorar') return 'tr-badge tr-badge-gold';
  return 'tr-badge tr-badge-alert';
}

function evaluateMetricGrade(
  value: number,
  goodMax: number,
  needsImprovementMax: number
): MetricGrade {
  if (!Number.isFinite(value) || value <= goodMax) return 'Bom';
  if (value <= needsImprovementMax) return 'Precisa melhorar';
  return 'Crítico';
}

function formatDurationMs(ms: number): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(2).replace('.', ',')} s`;
  }
  return `${Math.round(safe)} ms`;
}

function formatCls(cls: number): string {
  const safe = Number.isFinite(cls) ? Math.max(0, cls) : 0;
  return safe.toFixed(2).replace('.', ',');
}

function formatTimestampPtBr(iso: string): string {
  if (!iso) return 'Agora mesmo';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function PageSpeedCwvCard({
  url,
  cwv,
  isLoading,
  error,
  strategy,
  onChangeStrategy,
  onMeasure,
}: PageSpeedCwvCardProps) {
  const baseId = useId();
  const hasValidUrl = isValidHttpUrl(url);
  const canMeasure = hasValidUrl && !isLoading;

  const sourceBadge = cwv ? getSourceBadge(cwv.source) : null;
  const topOpportunities = cwv?.opportunities?.slice(0, 3) ?? [];

  const metricItems: Array<{
    key: string;
    acronym: string;
    name: string;
    formattedValue: string;
    grade: MetricGrade;
    targetHint: string;
  }> = cwv
    ? [
        {
          key: 'lcp',
          acronym: 'LCP',
          name: 'Largest Contentful Paint',
          formattedValue: formatDurationMs(cwv.lcpMs),
          grade: evaluateMetricGrade(cwv.lcpMs, 2500, 4000),
          targetHint: 'Meta ≤ 2,5 s',
        },
        {
          key: 'inp',
          acronym: 'INP',
          name: 'Interaction to Next Paint',
          formattedValue: `${Math.round(Math.max(0, cwv.inpMs))} ms`,
          grade: evaluateMetricGrade(cwv.inpMs, 200, 500),
          targetHint: 'Meta ≤ 200 ms',
        },
        {
          key: 'cls',
          acronym: 'CLS',
          name: 'Cumulative Layout Shift',
          formattedValue: formatCls(cwv.cls),
          grade: evaluateMetricGrade(cwv.cls, 0.1, 0.25),
          targetHint: 'Meta ≤ 0,10',
        },
        {
          key: 'fcp',
          acronym: 'FCP',
          name: 'First Contentful Paint',
          formattedValue: formatDurationMs(cwv.fcpMs),
          grade: evaluateMetricGrade(cwv.fcpMs, 1800, 3000),
          targetHint: 'Meta ≤ 1,8 s',
        },
        {
          key: 'ttfb',
          acronym: 'TTFB',
          name: 'Time to First Byte',
          formattedValue: formatDurationMs(cwv.ttfbMs),
          grade: evaluateMetricGrade(cwv.ttfbMs, 800, 1800),
          targetHint: 'Meta ≤ 800 ms',
        },
      ]
    : [];

  return (
    <section
      className="tr-card tr-cwv-card"
      aria-labelledby={`${baseId}-heading`}
    >
      <div className="tr-cwv-header">
        <div className="tr-cwv-title-group">
          <div className="tr-cwv-title-row">
            <h3 id={`${baseId}-heading`} className="tr-card-title">
              Core Web Vitals (PageSpeed / CrUX)
            </h3>
            {sourceBadge && (
              <span className={sourceBadge.className}>{sourceBadge.label}</span>
            )}
          </div>
          <p className="tr-card-desc">
            {hasValidUrl ? (
              <span className="tr-cwv-target-url">
                <IconGlobe size={14} />
                <span>{url.trim()}</span>
              </span>
            ) : (
              'Informe uma URL pública iniciada por http:// ou https:// na auditoria para medir a velocidade real da página.'
            )}
          </p>
        </div>

        <div className="tr-cwv-controls">
          <div
            className="tr-cwv-strategy-group"
            role="group"
            aria-label="Dispositivo para medição"
          >
            <button
              type="button"
              className={`tr-cwv-strategy-btn ${
                strategy === 'mobile' ? 'is-active' : ''
              }`}
              aria-pressed={strategy === 'mobile'}
              disabled={isLoading}
              onClick={() => onChangeStrategy('mobile')}
            >
              Mobile
            </button>
            <button
              type="button"
              className={`tr-cwv-strategy-btn ${
                strategy === 'desktop' ? 'is-active' : ''
              }`}
              aria-pressed={strategy === 'desktop'}
              disabled={isLoading}
              onClick={() => onChangeStrategy('desktop')}
            >
              Desktop
            </button>
          </div>

          <button
            type="button"
            className="tr-btn tr-btn-primary tr-cwv-measure-btn"
            disabled={!canMeasure}
            aria-busy={isLoading}
            onClick={onMeasure}
          >
            <IconRefresh size={16} />
            <span>
              {isLoading ? 'Medindo Core Web Vitals...' : 'Medir Core Web Vitals'}
            </span>
          </button>
        </div>
      </div>

      {error && !isLoading && (
        <div className="tr-status-banner tr-status-warn tr-cwv-error" role="alert">
          <IconAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      {isLoading && (
        <div className="tr-cwv-loading" aria-busy="true" aria-live="polite">
          <IconRefresh size={20} />
          <div>
            <strong>Coletando Core Web Vitals ({strategy === 'mobile' ? 'Mobile' : 'Desktop'})...</strong>
            <p className="tr-muted-sm">
              Consultando métricas de campo (CrUX) e análise PageSpeed/Lighthouse para a página informada.
            </p>
          </div>
        </div>
      )}

      {!cwv && !isLoading && !error && (
        <div className="tr-cwv-empty">
          <div className="tr-cwv-empty-copy">
            <strong>Diagnóstico de velocidade pronto para executar</strong>
            <p className="tr-muted-sm">
              Avalie LCP, INP, CLS, FCP e TTFB em {strategy === 'mobile' ? 'Mobile' : 'Desktop'} e receba as principais oportunidades de ganho de velocidade que reduzem abandono no funil.
            </p>
          </div>
        </div>
      )}

      {cwv && !isLoading && (
        <div className="tr-cwv-results">
          <div className="tr-cwv-score-banner">
            <div className="tr-cwv-score-main">
              <div className="tr-cwv-score-box" aria-label={`Performance Score ${clampScore(cwv.performanceScore)} de 100`}>
                <span className="tr-cwv-score-value">
                  {clampScore(cwv.performanceScore)}
                </span>
                <span className="tr-cwv-score-scale">/100</span>
              </div>
              <div className="tr-cwv-score-meta">
                <span className="tr-cwv-score-label">Performance Score</span>
                <div className="tr-cwv-score-badges">
                  <span className={getGradeBadgeClass(cwv.grade)}>
                    {cwv.grade === 'Bom' ? (
                      <IconCheck size={13} />
                    ) : (
                      <IconAlert size={13} />
                    )}
                    <span>{cwv.grade}</span>
                  </span>
                  <span className="tr-badge tr-badge-navy">
                    {cwv.strategy === 'mobile' ? 'Mobile' : 'Desktop'}
                  </span>
                </div>
              </div>
            </div>

            <div className="tr-cwv-timestamp">
              <IconCrescer size={15} />
              <span>Medido em {formatTimestampPtBr(cwv.fetchedAt)}</span>
            </div>
          </div>

          <div className="tr-cwv-grid" role="list" aria-label="Métricas Core Web Vitals">
            {metricItems.map((metric) => (
              <article
                key={metric.key}
                className="tr-cwv-metric-card"
                role="listitem"
              >
                <div className="tr-cwv-metric-head">
                  <span className="tr-cwv-metric-acronym">{metric.acronym}</span>
                  <span className="tr-cwv-metric-hint">{metric.targetHint}</span>
                </div>

                <div className="tr-cwv-metric-value">{metric.formattedValue}</div>

                <div className="tr-cwv-metric-name">{metric.name}</div>

                <div className="tr-cwv-metric-status">
                  <span className={getGradeBadgeClass(metric.grade)}>
                    {metric.grade === 'Bom' ? (
                      <IconCheck size={12} />
                    ) : (
                      <IconAlert size={12} />
                    )}
                    <span>{metric.grade}</span>
                  </span>
                </div>
              </article>
            ))}
          </div>

          <div className="tr-cwv-opportunities">
            <h4 className="tr-cwv-section-title">
              Principais oportunidades de otimização
            </h4>
            {topOpportunities.length === 0 ? (
              <p className="tr-muted-sm">
                Nenhuma oportunidade crítica adicional apontada nesta leitura.
              </p>
            ) : (
              <ul className="tr-cwv-opp-list">
                {topOpportunities.map((opp) => (
                  <li key={opp.id} className="tr-cwv-opp-item">
                    <span className="tr-cwv-opp-title">{opp.title}</span>
                    <span className="tr-badge tr-badge-blue">
                      Economia est.: {formatDurationMs(opp.savingsMs)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="tr-notice-box tr-cwv-note" role="note">
            <IconAlert size={16} />
            <span>{cwv.note}</span>
          </div>
        </div>
      )}
    </section>
  );
}
