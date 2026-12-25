import React, { useMemo, useState } from 'react';
import {
  FUNNEL_STAGE_LABELS,
  PRIORITY_LABELS,
  type FunnelStage,
  type TaxonomyAuditResult,
  type TaxonomyItemStatus,
} from '../types/growth';

export interface TaxonomyAuditCardProps {
  taxonomy: TaxonomyAuditResult;
  isLoading?: boolean;
  onImportEvent?: (eventName: string) => void;
  onOpenGtmExport?: () => void;
  onGoToHipotetizar?: () => void;
}

type TaxonomyFilter = 'all' | 'pending' | 'active' | 'untracked';

const CANONICAL_STAGES: FunnelStage[] = [
  'awareness',
  'consideration',
  'conversion',
  'friction',
];

function getTierBadgeClass(
  tier: TaxonomyAuditResult['maturityTier']
): string {
  if (tier === 'Orientado a Dados') return 'tr-badge tr-badge-green';
  if (tier === 'Avançado') return 'tr-badge tr-badge-navy';
  if (tier === 'Em Estruturação') return 'tr-badge tr-badge-info';
  return 'tr-badge tr-badge-gold';
}

function getStatusMeta(status: TaxonomyItemStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'matched':
      return {
        label: 'Ativo no plano',
        badgeClass: 'tr-badge tr-badge-green',
      };
    case 'missing_in_ga4':
      return {
        label: 'Pendente no GA4',
        badgeClass: 'tr-badge tr-badge-gold',
      };
    case 'untracked_in_plan':
      return {
        label: 'Fora do plano',
        badgeClass: 'tr-badge tr-badge-info',
      };
    case 'standard_ga4':
    default:
      return {
        label: 'Padrão GA4',
        badgeClass: 'tr-badge tr-badge-muted',
      };
  }
}

function StatusIcon({ status }: { status: TaxonomyItemStatus }) {
  if (status === 'matched') {
    return (
      <svg
        width="13"
        height="13"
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
    );
  }
  if (status === 'missing_in_ga4') {
    return (
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    );
  }
  if (status === 'untracked_in_plan') {
    return (
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="16" />
        <line x1="8" y1="12" x2="16" y2="12" />
      </svg>
    );
  }
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

export function TaxonomyAuditCard({
  taxonomy,
  isLoading = false,
  onImportEvent,
  onOpenGtmExport,
  onGoToHipotetizar,
}: TaxonomyAuditCardProps) {
  const [activeFilter, setActiveFilter] = useState<TaxonomyFilter>('all');

  const clampedScore = Math.min(100, Math.max(0, Math.round(taxonomy.maturityScore)));
  const clampedHygiene = Math.min(
    100,
    Math.max(0, Math.round(taxonomy.namingHygienePct))
  );

  const stageRows = useMemo(() => {
    const byStage = new Map(
      (taxonomy.stageBreakdown ?? []).map((entry) => [entry.stage, entry])
    );
    return CANONICAL_STAGES.map((stage) => {
      const existing = byStage.get(stage);
      const plannedCount = existing?.plannedCount ?? 0;
      const activeCount = existing?.activeCount ?? 0;
      const coveragePct = Math.min(
        100,
        Math.max(0, Math.round(existing?.coveragePct ?? 0))
      );
      return {
        stage,
        label: FUNNEL_STAGE_LABELS[stage],
        plannedCount,
        activeCount,
        coveragePct,
      };
    });
  }, [taxonomy.stageBreakdown]);

  const filterCounts = useMemo(() => {
    const items = taxonomy.items ?? [];
    return {
      all: items.length,
      pending: items.filter((item) => item.status === 'missing_in_ga4').length,
      active: items.filter(
        (item) => item.status === 'matched' || item.status === 'standard_ga4'
      ).length,
      untracked: items.filter((item) => item.status === 'untracked_in_plan')
        .length,
    };
  }, [taxonomy.items]);

  const filteredItems = useMemo(() => {
    const items = taxonomy.items ?? [];
    if (activeFilter === 'pending') {
      return items.filter((item) => item.status === 'missing_in_ga4');
    }
    if (activeFilter === 'active') {
      return items.filter(
        (item) => item.status === 'matched' || item.status === 'standard_ga4'
      );
    }
    if (activeFilter === 'untracked') {
      return items.filter((item) => item.status === 'untracked_in_plan');
    }
    return items;
  }, [taxonomy.items, activeFilter]);

  return (
    <section
      className="tr-card tr-taxonomy-card"
      aria-label="Auditoria de taxonomia GA4"
      aria-busy={isLoading}
    >
      <div className="tr-card-header">
        <div className="tr-taxonomy-header-main">
          <div className="tr-inline-badges">
            <h3 className="tr-card-title">Auditoria de taxonomia GA4</h3>
            <span className={getTierBadgeClass(taxonomy.maturityTier)}>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              <span>{taxonomy.maturityTier}</span>
            </span>
            {isLoading && (
              <span className="tr-badge tr-badge-info" aria-live="polite">
                Atualizando auditoria...
              </span>
            )}
          </div>
          <p className="tr-card-desc">
            Cruzamento entre o plano de eventos do projeto, os eventos recebidos
            no GA4 e a padronização em <code>snake_case</code>.
          </p>
        </div>

        {(onOpenGtmExport || onGoToHipotetizar) && (
          <div className="tr-taxonomy-header-actions">
            {onOpenGtmExport && (
              <button
                type="button"
                className="tr-btn tr-btn-sm tr-btn-primary"
                onClick={onOpenGtmExport}
              >
                Exportar GTM (.json)
              </button>
            )}
            {onGoToHipotetizar && (
              <button
                type="button"
                className="tr-btn tr-btn-sm tr-btn-ghost"
                onClick={onGoToHipotetizar}
              >
                Revisar plano
              </button>
            )}
          </div>
        )}
      </div>

      {/* Barra de Maturidade */}
      <div className="tr-taxonomy-progress-wrap">
        <div className="tr-taxonomy-progress-meta">
          <span className="tr-taxonomy-section-title">
            Maturidade da mensuração
          </span>
          <strong>{clampedScore}%</strong>
        </div>
        <div
          className="tr-taxonomy-progress-track"
          role="progressbar"
          aria-label="Índice de maturidade da taxonomia GA4"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={clampedScore}
        >
          <div
            className="tr-taxonomy-progress-fill"
            style={{ width: `${clampedScore}%` }}
          />
        </div>
      </div>

      {/* 4 KPIs Compactos */}
      <div className="tr-taxonomy-kpi-grid">
        <div className="tr-taxonomy-kpi-card">
          <span className="tr-taxonomy-kpi-label">Ativos no plano</span>
          <strong className="tr-taxonomy-kpi-value">
            {taxonomy.matchedCount}
          </strong>
          <span className="tr-taxonomy-kpi-hint">
            de {taxonomy.plannedTotal}{' '}
            {taxonomy.plannedTotal === 1 ? 'planejado' : 'planejados'}
          </span>
        </div>

        <div className="tr-taxonomy-kpi-card">
          <span className="tr-taxonomy-kpi-label">Pendentes no GA4</span>
          <strong className="tr-taxonomy-kpi-value">
            {taxonomy.missingInGa4Count}
          </strong>
          <span className="tr-taxonomy-kpi-hint">sem disparo detectado</span>
        </div>

        <div className="tr-taxonomy-kpi-card">
          <span className="tr-taxonomy-kpi-label">Fora do plano</span>
          <strong className="tr-taxonomy-kpi-value">
            {taxonomy.undocumentedActiveCount}
          </strong>
          <span className="tr-taxonomy-kpi-hint">ativos sem documentação</span>
        </div>

        <div className="tr-taxonomy-kpi-card">
          <span className="tr-taxonomy-kpi-label">Higiene snake_case</span>
          <strong className="tr-taxonomy-kpi-value">{clampedHygiene}%</strong>
          <span className="tr-taxonomy-kpi-hint">
            {taxonomy.namingIssues.length === 0
              ? 'nomes padronizados'
              : `${taxonomy.namingIssues.length} ${
                  taxonomy.namingIssues.length === 1 ? 'ajuste' : 'ajustes'
                }`}
          </span>
        </div>
      </div>

      {/* Cobertura por etapa do funil */}
      <div className="tr-taxonomy-section">
        <h4 className="tr-taxonomy-section-title">
          Cobertura por etapa do funil
        </h4>
        <div className="tr-taxonomy-stages">
          {stageRows.map((row) => (
            <div key={row.stage} className="tr-taxonomy-stage-row">
              <div className="tr-taxonomy-stage-meta">
                <span>{row.label}</span>
                <span>
                  {row.activeCount}/{row.plannedCount} ativos ({row.coveragePct}
                  %)
                </span>
              </div>
              <div className="tr-taxonomy-stage-track">
                <div
                  className="tr-taxonomy-stage-fill"
                  style={{ width: `${row.coveragePct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Alertas de nomenclatura fora do snake_case */}
      {taxonomy.namingIssues.length > 0 && (
        <div
          className="tr-notice-box tr-taxonomy-naming-alert"
          role="status"
          aria-live="polite"
        >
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
          <div>
            <strong>
              Atenção à nomenclatura ({taxonomy.namingIssues.length}{' '}
              {taxonomy.namingIssues.length === 1 ? 'evento' : 'eventos'} fora
              do padrão snake_case):
            </strong>
            <ul className="tr-taxonomy-naming-list">
              {taxonomy.namingIssues.map((issue) => (
                <li
                  key={`${issue.eventName}-${issue.reason}`}
                  className="tr-taxonomy-naming-item"
                >
                  <code>{issue.eventName}</code> — {issue.reason}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Lista filtrável de eventos */}
      <div className="tr-taxonomy-section">
        <div className="tr-taxonomy-toolbar">
          <h4 className="tr-taxonomy-section-title">
            Inventário de eventos ({filteredItems.length})
          </h4>

          <div
            className="tr-taxonomy-filter-row"
            role="group"
            aria-label="Filtrar eventos da auditoria de taxonomia"
          >
            <button
              type="button"
              aria-pressed={activeFilter === 'all'}
              className={`tr-taxonomy-filter-btn ${
                activeFilter === 'all' ? 'is-active' : ''
              }`}
              onClick={() => setActiveFilter('all')}
            >
              Todos ({filterCounts.all})
            </button>
            <button
              type="button"
              aria-pressed={activeFilter === 'pending'}
              className={`tr-taxonomy-filter-btn ${
                activeFilter === 'pending' ? 'is-active' : ''
              }`}
              onClick={() => setActiveFilter('pending')}
            >
              Pendentes ({filterCounts.pending})
            </button>
            <button
              type="button"
              aria-pressed={activeFilter === 'active'}
              className={`tr-taxonomy-filter-btn ${
                activeFilter === 'active' ? 'is-active' : ''
              }`}
              onClick={() => setActiveFilter('active')}
            >
              Ativos ({filterCounts.active})
            </button>
            <button
              type="button"
              aria-pressed={activeFilter === 'untracked'}
              className={`tr-taxonomy-filter-btn ${
                activeFilter === 'untracked' ? 'is-active' : ''
              }`}
              onClick={() => setActiveFilter('untracked')}
            >
              Fora do plano ({filterCounts.untracked})
            </button>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <p className="tr-taxonomy-empty">
            Nenhum evento encontrado para este filtro.
          </p>
        ) : (
          <ul className="tr-taxonomy-item-list">
            {filteredItems.map((item) => {
              const statusMeta = getStatusMeta(item.status);
              return (
                <li
                  key={`${item.status}-${item.eventName}`}
                  className="tr-taxonomy-item"
                >
                  <div className="tr-taxonomy-item-main">
                    <div className="tr-taxonomy-item-head">
                      <code className="tr-inline-code">{item.eventName}</code>
                      <span className={statusMeta.badgeClass}>
                        <StatusIcon status={item.status} />
                        <span>{statusMeta.label}</span>
                      </span>
                      {item.isKeyEvent && (
                        <span className="tr-badge tr-badge-navy">
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
                          </svg>
                          <span>Evento-chave</span>
                        </span>
                      )}
                      {!item.namingValid && (
                        <span className="tr-badge tr-badge-alert">
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <circle cx="12" cy="12" r="10" />
                            <line x1="12" y1="8" x2="12" y2="12" />
                            <line x1="12" y1="16" x2="12.01" y2="16" />
                          </svg>
                          <span>Fora do snake_case</span>
                        </span>
                      )}
                    </div>

                    <div className="tr-taxonomy-item-meta">
                      {item.funnelStage && (
                        <span>
                          Etapa:{' '}
                          <strong>
                            {FUNNEL_STAGE_LABELS[item.funnelStage]}
                          </strong>
                        </span>
                      )}
                      {item.priority && (
                        <span>
                          Prioridade:{' '}
                          <strong>{PRIORITY_LABELS[item.priority]}</strong>
                        </span>
                      )}
                      <span>
                        Disparos:{' '}
                        <strong>
                          {item.ga4Count.toLocaleString('pt-BR')}
                        </strong>
                      </span>
                      <span>
                        Usuários:{' '}
                        <strong>
                          {item.ga4Users.toLocaleString('pt-BR')}
                        </strong>
                      </span>
                    </div>

                    {!item.namingValid && item.namingIssue && (
                      <p className="tr-taxonomy-item-issue">
                        {item.namingIssue}
                      </p>
                    )}
                  </div>

                  {item.status === 'untracked_in_plan' && (
                    <div className="tr-taxonomy-item-actions">
                      <button
                        type="button"
                        className="tr-btn tr-btn-sm tr-btn-gold"
                        onClick={() => onImportEvent?.(item.eventName)}
                      >
                        Documentar
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Próximos passos */}
      {taxonomy.recommendations && taxonomy.recommendations.length > 0 && (
        <div className="tr-taxonomy-recs">
          <h4 className="tr-taxonomy-section-title">Próximos passos</h4>
          <ul className="tr-taxonomy-recs-list">
            {taxonomy.recommendations.map((rec) => (
              <li key={rec} className="tr-taxonomy-recs-item">
                {rec}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
