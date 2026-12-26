import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  EXPERIMENT_STATUS_LABELS,
  FUNNEL_STAGE_LABELS,
  GOAL_LABELS,
  PRIORITY_LABELS,
  type ExperimentProposal,
  type ExecutiveReportSimulation,
  type Ga4ReportResult,
  type PageAuditResult,
  type ProjectRecord,
  type TaxonomyAuditResult,
  type TrackingEventProposal,
  type TrackingEventStatus,
} from '../types/growth';
import { IconCheck, IconCrescer, IconDownload } from './BrandIcons';

export interface ExecutiveReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectRecord;
  audit: PageAuditResult;
  ga4: Ga4ReportResult;
  taxonomy: TaxonomyAuditResult | null;
  events: TrackingEventProposal[];
  experiments: ExperimentProposal[];
  simulation: ExecutiveReportSimulation;
  onExported?: (mode: 'print' | 'html', filename?: string) => void;
}

interface ReportSectionsState {
  diagnostics: boolean;
  financial: boolean;
  roadmap: boolean;
  taxonomy: boolean;
  learnings: boolean;
}

const SECTION_TOGGLES: Array<{ key: keyof ReportSectionsState; label: string }> = [
  { key: 'diagnostics', label: 'Diagnóstico & KPIs' },
  { key: 'financial', label: 'Projeção Financeira' },
  { key: 'roadmap', label: 'Roadmap ICE' },
  { key: 'taxonomy', label: 'Plano GA4 & Taxonomia' },
  { key: 'learnings', label: 'Aprendizados' },
];

const EVENT_STATUS_LABELS: Record<TrackingEventStatus, string> = {
  proposed: 'Proposto',
  approved: 'Aprovado',
  implemented: 'Implementado',
};

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

function formatPct(value: number, decimals = 2): string {
  return `${value.toFixed(decimals).replace('.', ',')}%`;
}

function slugifyFile(raw: string): string {
  const slug = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug || 'tupinirocket';
}

function escapeHtml(raw: string | number | undefined | null): string {
  const str = raw === undefined || raw === null ? '' : String(raw);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatObservedAb(exp: ExperimentProposal): string {
  if (exp.controlVisitors <= 0 && exp.variantVisitors <= 0) {
    return 'Aguardando coleta';
  }
  const ctrlRate =
    exp.controlVisitors > 0 ? (exp.controlConversions / exp.controlVisitors) * 100 : 0;
  const varRate =
    exp.variantVisitors > 0 ? (exp.variantConversions / exp.variantVisitors) * 100 : 0;
  return `A: ${formatPct(ctrlRate)} (${exp.controlVisitors.toLocaleString('pt-BR')}) · B: ${formatPct(varRate)} (${exp.variantVisitors.toLocaleString('pt-BR')})`;
}

interface ReportComputedData {
  dateLabel: string;
  coveragePct: number;
  implementedCount: number;
  currentBarPct: number;
  projectedRate: number;
  topFindings: PageAuditResult['findings'];
  rankedExperiments: ExperimentProposal[];
  learnings: ExperimentProposal[];
  recommendations: string[];
}

function computeReportData(
  audit: PageAuditResult,
  taxonomy: TaxonomyAuditResult | null,
  events: TrackingEventProposal[],
  experiments: ExperimentProposal[],
  simulation: ExecutiveReportSimulation
): ReportComputedData {
  const implementedCount = events.filter((e) => e.status === 'implemented').length;
  const coveragePct =
    events.length > 0 ? Math.round((implementedCount / events.length) * 100) : 0;
  const maxRev = Math.max(simulation.projectedRevenue, 1);
  const currentBarPct = Math.max(
    8,
    Math.min(100, Math.round((simulation.currentRevenue / maxRev) * 100))
  );
  const projectedRate = simulation.baseRate * (1 + simulation.liftPct / 100);
  const rankedExperiments = [...experiments].sort((a, b) => b.iceScore - a.iceScore);
  const learnings = experiments.filter(
    (e) =>
      e.learningNote.trim().length > 0 ||
      e.status === 'won' ||
      e.status === 'inconclusive'
  );

  return {
    dateLabel: new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }),
    coveragePct,
    implementedCount,
    currentBarPct,
    projectedRate,
    topFindings: audit.findings.slice(0, 4),
    rankedExperiments,
    learnings,
    recommendations: taxonomy?.recommendations ?? [],
  };
}

interface ReportSheetProps {
  project: ProjectRecord;
  audit: PageAuditResult;
  ga4: Ga4ReportResult;
  taxonomy: TaxonomyAuditResult | null;
  events: TrackingEventProposal[];
  simulation: ExecutiveReportSimulation;
  sections: ReportSectionsState;
  computed: ReportComputedData;
}

function ReportSheet({
  project,
  audit,
  ga4,
  taxonomy,
  events,
  simulation,
  sections,
  computed,
}: ReportSheetProps) {
  return (
    <article className="tr-report-sheet" aria-label={`Relatório executivo de ${project.name}`}>
      <header className="tr-report-cover">
        <div className="tr-report-cover-top">
          <img
            src="/brand/logos/logo-horizontal-escuro.svg"
            alt="TupiniRocket"
            width={220}
            height={58}
            className="tr-report-logo"
          />
          <div className="tr-report-cover-badges">
            <span className="tr-badge tr-badge-gold">
              Saúde da Página: {audit.auditScore}/100
            </span>
            {taxonomy && (
              <span className="tr-badge tr-badge-green">
                Maturidade GA4: {taxonomy.maturityScore}/100
              </span>
            )}
          </div>
        </div>

        <div className="tr-report-accent-line" aria-hidden="true" />

        <p className="tr-report-eyebrow">FROM DATA TO GROWTH</p>
        <h1 className="tr-report-title">{project.name}</h1>

        <dl className="tr-report-meta-grid">
          <div className="tr-report-meta-item">
            <dt>URL analisada</dt>
            <dd>{project.url}</dd>
          </div>
          <div className="tr-report-meta-item">
            <dt>Objetivo principal</dt>
            <dd>{GOAL_LABELS[project.goal]}</dd>
          </div>
          <div className="tr-report-meta-item">
            <dt>Segmento</dt>
            <dd>{project.industry || 'Não informado'}</dd>
          </div>
          <div className="tr-report-meta-item">
            <dt>Data de emissão</dt>
            <dd>{computed.dateLabel}</dd>
          </div>
        </dl>
      </header>

      <div className="tr-report-content">
        {sections.diagnostics && (
          <section className="tr-report-section">
            <div className="tr-report-section-head">
              <h2 className="tr-report-section-title">1. Diagnóstico & KPIs</h2>
              <span className="tr-report-section-tag">
                {ga4.dateRangeLabel || 'Período analisado'}
              </span>
            </div>

            <div className="tr-report-kpi-grid">
              <div className="tr-report-kpi-card">
                <span className="tr-report-kpi-label">Sessões analisadas</span>
                <strong className="tr-report-kpi-value">
                  {ga4.sessions.toLocaleString('pt-BR')}
                </strong>
                <span className="tr-report-kpi-sub">
                  {ga4.users.toLocaleString('pt-BR')} usuários
                </span>
              </div>

              <div className="tr-report-kpi-card">
                <span className="tr-report-kpi-label">Conversão atual</span>
                <strong className="tr-report-kpi-value">
                  {formatPct(ga4.conversionRate)}
                </strong>
                <span className="tr-report-kpi-sub">
                  Engajamento {formatPct(ga4.engagementRate, 1)}
                </span>
              </div>

              <div className="tr-report-kpi-card">
                <span className="tr-report-kpi-label">Cobertura GA4</span>
                <strong className="tr-report-kpi-value">
                  {computed.coveragePct}%
                </strong>
                <span className="tr-report-kpi-sub">
                  {computed.implementedCount}/{events.length} implementados
                </span>
              </div>

              <div className="tr-report-kpi-card tr-report-kpi-highlight">
                <span className="tr-report-kpi-label">Ganho anual projetado</span>
                <strong className="tr-report-kpi-value">
                  {formatBRL(simulation.incrementalAnnual)}
                </strong>
                <span className="tr-report-kpi-sub">
                  Lift simulado de +{simulation.liftPct}%
                </span>
              </div>
            </div>

            <div className="tr-report-summary-box">
              <p>{audit.auditSummary}</p>
              <p className="tr-report-trackers">
                <strong>Rastreadores detectados:</strong>{' '}
                {audit.detectedTrackers.length > 0
                  ? audit.detectedTrackers.join(', ')
                  : 'Nenhum rastreador detectado na página'}
              </p>
            </div>

            {computed.topFindings.length > 0 && (
              <div className="tr-report-findings">
                <h3 className="tr-report-subheading">Principais achados da auditoria</h3>
                <ul className="tr-report-findings-list">
                  {computed.topFindings.map((finding) => (
                    <li key={finding.id} className="tr-report-finding-item">
                      <span className="tr-badge tr-badge-muted">
                        {finding.severity.toUpperCase()} · {finding.category}
                      </span>
                      <div>
                        <strong>{finding.title}</strong>
                        <p>{finding.description}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {sections.financial && (
          <section className="tr-report-section">
            <div className="tr-report-section-head">
              <h2 className="tr-report-section-title">2. Projeção Financeira</h2>
              <span className="tr-report-section-tag">
                Cenário +{simulation.liftPct}% de lift relativo
              </span>
            </div>

            <div className="tr-report-sim-grid">
              <dl className="tr-report-sim-metrics">
                <div>
                  <dt>Tráfego mensal considerado</dt>
                  <dd>{simulation.visitors.toLocaleString('pt-BR')} visitantes</dd>
                </div>
                <div>
                  <dt>Conversão base → projetada</dt>
                  <dd>
                    {formatPct(simulation.baseRate)} → {formatPct(computed.projectedRate)}
                  </dd>
                </div>
                <div>
                  <dt>Ticket médio</dt>
                  <dd>{formatBRL(simulation.ticket)}</dd>
                </div>
                <div>
                  <dt>Conversões extras / mês</dt>
                  <dd>+{Math.round(simulation.extraConversions).toLocaleString('pt-BR')}</dd>
                </div>
                <div>
                  <dt>Receita incremental mensal</dt>
                  <dd>{formatBRL(simulation.incrementalMonthly)}</dd>
                </div>
                <div>
                  <dt>Receita incremental anual</dt>
                  <dd>{formatBRL(simulation.incrementalAnnual)}</dd>
                </div>
              </dl>

              <div className="tr-report-sim-bars">
                <div className="tr-report-bar-row">
                  <div className="tr-report-bar-meta">
                    <span>Cenário atual</span>
                    <strong>{formatBRL(simulation.currentRevenue)} / mês</strong>
                  </div>
                  <div className="tr-report-bar-track">
                    <div
                      className="tr-report-bar-fill is-current"
                      style={{ width: `${computed.currentBarPct}%` }}
                    />
                  </div>
                </div>

                <div className="tr-report-bar-row">
                  <div className="tr-report-bar-meta">
                    <span>Cenário projetado (+{simulation.liftPct}%)</span>
                    <strong>{formatBRL(simulation.projectedRevenue)} / mês</strong>
                  </div>
                  <div className="tr-report-bar-track">
                    <div
                      className="tr-report-bar-fill is-projected"
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {sections.roadmap && (
          <section className="tr-report-section">
            <div className="tr-report-section-head">
              <h2 className="tr-report-section-title">3. Roadmap de Experimentos (ICE)</h2>
              <span className="tr-report-section-tag">
                {computed.rankedExperiments.length} experimento(s) priorizado(s)
              </span>
            </div>

            {computed.rankedExperiments.length > 0 ? (
              <div className="tr-table-wrap">
                <table className="tr-table tr-report-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Experimento</th>
                      <th>Status</th>
                      <th>Lift est.</th>
                      <th>ICE</th>
                      <th>Resultado A/B observado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {computed.rankedExperiments.map((exp, idx) => (
                      <tr key={exp.id}>
                        <td>#{idx + 1}</td>
                        <td>
                          <strong>{exp.title}</strong>
                          <span className="tr-report-cell-sub">{exp.primaryMetric}</span>
                        </td>
                        <td>{EXPERIMENT_STATUS_LABELS[exp.status]}</td>
                        <td>+{exp.expectedLiftPct}%</td>
                        <td>
                          <strong>{exp.iceScore}</strong>
                        </td>
                        <td>{formatObservedAb(exp)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="tr-muted-sm">Nenhum experimento cadastrado neste projeto.</p>
            )}
          </section>
        )}

        {sections.taxonomy && (
          <section className="tr-report-section">
            <div className="tr-report-section-head">
              <h2 className="tr-report-section-title">4. Plano GA4 & Taxonomia</h2>
              <span className="tr-report-section-tag">
                {events.length} evento(s) no plano
              </span>
            </div>

            {taxonomy && (
              <div className="tr-report-taxonomy-summary">
                <div className="tr-report-taxonomy-pills">
                  <span className="tr-badge tr-badge-navy">
                    Nível: {taxonomy.maturityTier} ({taxonomy.maturityScore}/100)
                  </span>
                  <span className="tr-badge tr-badge-info">
                    Higiene snake_case: {taxonomy.namingHygienePct}%
                  </span>
                  <span className="tr-badge tr-badge-green">
                    Ativos no GA4: {taxonomy.matchedCount}/{taxonomy.plannedTotal}
                  </span>
                </div>

                {taxonomy.stageBreakdown.length > 0 && (
                  <div className="tr-report-stage-grid">
                    {taxonomy.stageBreakdown.map((stage) => (
                      <div key={stage.stage} className="tr-report-stage-item">
                        <div className="tr-report-stage-meta">
                          <span>{stage.label}</span>
                          <span>
                            {stage.activeCount}/{stage.plannedCount} ({stage.coveragePct}%)
                          </span>
                        </div>
                        <div className="tr-report-bar-track">
                          <div
                            className="tr-report-bar-fill is-current"
                            style={{ width: `${Math.min(100, Math.max(0, stage.coveragePct))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {events.length > 0 ? (
              <div className="tr-table-wrap">
                <table className="tr-table tr-report-table">
                  <thead>
                    <tr>
                      <th>event_name</th>
                      <th>Etapa</th>
                      <th>Prioridade</th>
                      <th>Status</th>
                      <th>Gatilho</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => (
                      <tr key={ev.id}>
                        <td>
                          <code>{ev.eventName}</code>
                        </td>
                        <td>{FUNNEL_STAGE_LABELS[ev.funnelStage]}</td>
                        <td>{PRIORITY_LABELS[ev.priority]}</td>
                        <td>{EVENT_STATUS_LABELS[ev.status]}</td>
                        <td>{ev.trigger}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="tr-muted-sm">Nenhum evento planejado no plano de mensuração.</p>
            )}
          </section>
        )}

        {sections.learnings && (
          <section className="tr-report-section">
            <div className="tr-report-section-head">
              <h2 className="tr-report-section-title">5. Aprendizados & Próximos Passos</h2>
              <span className="tr-report-section-tag">Governança de crescimento</span>
            </div>

            {computed.learnings.length > 0 ? (
              <ul className="tr-report-learnings-list">
                {computed.learnings.map((item) => (
                  <li key={item.id} className="tr-report-learning-item">
                    <div className="tr-report-learning-head">
                      <strong>{item.title}</strong>
                      <span className="tr-badge tr-badge-muted">
                        {EXPERIMENT_STATUS_LABELS[item.status]}
                      </span>
                    </div>
                    <p>{item.learningNote || 'Nota de aprendizado ainda não registrada.'}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tr-muted-sm">
                Registre notas de aprendizado nos experimentos concluídos para consolidar o histórico do time.
              </p>
            )}

            {computed.recommendations.length > 0 && (
              <div className="tr-report-recs-box">
                <h3 className="tr-report-subheading">Recomendações prioritárias de telemetria</h3>
                <ul className="tr-report-recs-list">
                  {computed.recommendations.map((rec) => (
                    <li key={rec}>
                      <IconCheck size={14} className="tr-text-green" />
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>

      <footer className="tr-report-footer">
        <strong>TupiniRocket — FROM DATA TO GROWTH</strong>
        <span>
          Documento executivo gerado a partir dos dados auditados do projeto e simulações de impacto. Revise metas e aprovações antes da implantação em produção.
        </span>
      </footer>
    </article>
  );
}

function buildStandaloneHtmlReport(params: {
  project: ProjectRecord;
  audit: PageAuditResult;
  ga4: Ga4ReportResult;
  taxonomy: TaxonomyAuditResult | null;
  events: TrackingEventProposal[];
  simulation: ExecutiveReportSimulation;
  sections: ReportSectionsState;
  computed: ReportComputedData;
  logoUrl: string;
}): string {
  const { project, audit, ga4, taxonomy, events, simulation, sections, computed, logoUrl } =
    params;

  const diagnosticsHtml = sections.diagnostics
    ? `
      <section class="tr-section">
        <div class="tr-section-head">
          <h2>1. Diagnóstico &amp; KPIs</h2>
          <span class="tr-tag">${escapeHtml(ga4.dateRangeLabel || 'Período analisado')}</span>
        </div>
        <div class="tr-kpi-grid">
          <div class="tr-kpi">
            <span class="tr-kpi-label">Sessões analisadas</span>
            <strong class="tr-kpi-val">${escapeHtml(ga4.sessions.toLocaleString('pt-BR'))}</strong>
            <span class="tr-kpi-sub">${escapeHtml(ga4.users.toLocaleString('pt-BR'))} usuários</span>
          </div>
          <div class="tr-kpi">
            <span class="tr-kpi-label">Conversão atual</span>
            <strong class="tr-kpi-val">${escapeHtml(formatPct(ga4.conversionRate))}</strong>
            <span class="tr-kpi-sub">Engajamento ${escapeHtml(formatPct(ga4.engagementRate, 1))}</span>
          </div>
          <div class="tr-kpi">
            <span class="tr-kpi-label">Cobertura GA4</span>
            <strong class="tr-kpi-val">${escapeHtml(computed.coveragePct)}%</strong>
            <span class="tr-kpi-sub">${escapeHtml(computed.implementedCount)}/${escapeHtml(events.length)} implementados</span>
          </div>
          <div class="tr-kpi tr-kpi-accent">
            <span class="tr-kpi-label">Ganho anual projetado</span>
            <strong class="tr-kpi-val">${escapeHtml(formatBRL(simulation.incrementalAnnual))}</strong>
            <span class="tr-kpi-sub">Lift simulado de +${escapeHtml(simulation.liftPct)}%</span>
          </div>
        </div>
        <div class="tr-summary-box">
          <p>${escapeHtml(audit.auditSummary)}</p>
          <p class="tr-trackers"><strong>Rastreadores detectados:</strong> ${escapeHtml(
            audit.detectedTrackers.length > 0
              ? audit.detectedTrackers.join(', ')
              : 'Nenhum rastreador detectado na página'
          )}</p>
        </div>
        ${
          computed.topFindings.length > 0
            ? `<h3 class="tr-subheading">Principais achados da auditoria</h3>
               <ul class="tr-findings">
                 ${computed.topFindings
                   .map(
                     (f) => `<li>
                       <span class="tr-pill">${escapeHtml(f.severity.toUpperCase())} · ${escapeHtml(f.category)}</span>
                       <div><strong>${escapeHtml(f.title)}</strong><p>${escapeHtml(f.description)}</p></div>
                     </li>`
                   )
                   .join('')}
               </ul>`
            : ''
        }
      </section>`
    : '';

  const financialHtml = sections.financial
    ? `
      <section class="tr-section">
        <div class="tr-section-head">
          <h2>2. Projeção Financeira</h2>
          <span class="tr-tag">Cenário +${escapeHtml(simulation.liftPct)}% de lift relativo</span>
        </div>
        <div class="tr-sim-grid">
          <dl class="tr-sim-dl">
            <div><dt>Tráfego mensal</dt><dd>${escapeHtml(simulation.visitors.toLocaleString('pt-BR'))} visitantes</dd></div>
            <div><dt>Conversão base → projetada</dt><dd>${escapeHtml(formatPct(simulation.baseRate))} → ${escapeHtml(formatPct(computed.projectedRate))}</dd></div>
            <div><dt>Ticket médio</dt><dd>${escapeHtml(formatBRL(simulation.ticket))}</dd></div>
            <div><dt>Conversões extras / mês</dt><dd>+${escapeHtml(Math.round(simulation.extraConversions).toLocaleString('pt-BR'))}</dd></div>
            <div><dt>Incremental mensal</dt><dd>${escapeHtml(formatBRL(simulation.incrementalMonthly))}</dd></div>
            <div><dt>Incremental anual</dt><dd>${escapeHtml(formatBRL(simulation.incrementalAnnual))}</dd></div>
          </dl>
          <div class="tr-bars">
            <div class="tr-bar-item">
              <div class="tr-bar-meta"><span>Cenário atual</span><strong>${escapeHtml(formatBRL(simulation.currentRevenue))} / mês</strong></div>
              <div class="tr-bar-track"><div class="tr-bar-fill is-blue" style="width:${computed.currentBarPct}%"></div></div>
            </div>
            <div class="tr-bar-item">
              <div class="tr-bar-meta"><span>Cenário projetado (+${escapeHtml(simulation.liftPct)}%)</span><strong>${escapeHtml(formatBRL(simulation.projectedRevenue))} / mês</strong></div>
              <div class="tr-bar-track"><div class="tr-bar-fill is-green" style="width:100%"></div></div>
            </div>
          </div>
        </div>
      </section>`
    : '';

  const roadmapHtml = sections.roadmap
    ? `
      <section class="tr-section">
        <div class="tr-section-head">
          <h2>3. Roadmap de Experimentos (ICE)</h2>
          <span class="tr-tag">${escapeHtml(computed.rankedExperiments.length)} experimento(s)</span>
        </div>
        ${
          computed.rankedExperiments.length > 0
            ? `<table>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Experimento</th>
                    <th>Status</th>
                    <th>Lift est.</th>
                    <th>ICE</th>
                    <th>Resultado A/B observado</th>
                  </tr>
                </thead>
                <tbody>
                  ${computed.rankedExperiments
                    .map(
                      (exp, idx) => `<tr>
                        <td>#${idx + 1}</td>
                        <td><strong>${escapeHtml(exp.title)}</strong><div class="tr-cell-sub">${escapeHtml(exp.primaryMetric)}</div></td>
                        <td>${escapeHtml(EXPERIMENT_STATUS_LABELS[exp.status])}</td>
                        <td>+${escapeHtml(exp.expectedLiftPct)}%</td>
                        <td><strong>${escapeHtml(exp.iceScore)}</strong></td>
                        <td>${escapeHtml(formatObservedAb(exp))}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
            : '<p class="tr-empty">Nenhum experimento cadastrado neste projeto.</p>'
        }
      </section>`
    : '';

  const taxonomyHtml = sections.taxonomy
    ? `
      <section class="tr-section">
        <div class="tr-section-head">
          <h2>4. Plano GA4 &amp; Taxonomia</h2>
          <span class="tr-tag">${escapeHtml(events.length)} evento(s) no plano</span>
        </div>
        ${
          taxonomy
            ? `<div class="tr-tax-pills">
                <span class="tr-badge-navy">Nível: ${escapeHtml(taxonomy.maturityTier)} (${escapeHtml(taxonomy.maturityScore)}/100)</span>
                <span class="tr-badge-blue">Higiene snake_case: ${escapeHtml(taxonomy.namingHygienePct)}%</span>
                <span class="tr-badge-green">Ativos no GA4: ${escapeHtml(taxonomy.matchedCount)}/${escapeHtml(taxonomy.plannedTotal)}</span>
              </div>
              <div class="tr-stage-grid">
                ${taxonomy.stageBreakdown
                  .map(
                    (s) => `<div class="tr-stage-item">
                      <div class="tr-bar-meta"><span>${escapeHtml(s.label)}</span><span>${escapeHtml(s.activeCount)}/${escapeHtml(s.plannedCount)} (${escapeHtml(s.coveragePct)}%)</span></div>
                      <div class="tr-bar-track"><div class="tr-bar-fill is-blue" style="width:${Math.min(100, Math.max(0, s.coveragePct))}%"></div></div>
                    </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        ${
          events.length > 0
            ? `<table>
                <thead>
                  <tr>
                    <th>event_name</th>
                    <th>Etapa</th>
                    <th>Prioridade</th>
                    <th>Status</th>
                    <th>Gatilho</th>
                  </tr>
                </thead>
                <tbody>
                  ${events
                    .map(
                      (ev) => `<tr>
                        <td><code>${escapeHtml(ev.eventName)}</code></td>
                        <td>${escapeHtml(FUNNEL_STAGE_LABELS[ev.funnelStage])}</td>
                        <td>${escapeHtml(PRIORITY_LABELS[ev.priority])}</td>
                        <td>${escapeHtml(EVENT_STATUS_LABELS[ev.status])}</td>
                        <td>${escapeHtml(ev.trigger)}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
            : '<p class="tr-empty">Nenhum evento planejado no plano de mensuração.</p>'
        }
      </section>`
    : '';

  const learningsHtml = sections.learnings
    ? `
      <section class="tr-section">
        <div class="tr-section-head">
          <h2>5. Aprendizados &amp; Próximos Passos</h2>
          <span class="tr-tag">Governança de crescimento</span>
        </div>
        ${
          computed.learnings.length > 0
            ? `<ul class="tr-learnings">
                ${computed.learnings
                  .map(
                    (l) => `<li>
                      <div class="tr-learn-head"><strong>${escapeHtml(l.title)}</strong><span class="tr-pill">${escapeHtml(EXPERIMENT_STATUS_LABELS[l.status])}</span></div>
                      <p>${escapeHtml(l.learningNote || 'Nota de aprendizado ainda não registrada.')}</p>
                    </li>`
                  )
                  .join('')}
              </ul>`
            : '<p class="tr-empty">Nenhuma nota de aprendizado registrada até o momento.</p>'
        }
        ${
          computed.recommendations.length > 0
            ? `<div class="tr-recs">
                <h3 class="tr-subheading">Recomendações prioritárias de telemetria</h3>
                <ul>
                  ${computed.recommendations.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
                </ul>
              </div>`
            : ''
        }
      </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Relatório Executivo — ${escapeHtml(project.name)} | TupiniRocket</title>
  <style>
    :root {
      --tr-navy: #082137;
      --tr-blue: #1565AA;
      --tr-gold: #FFB511;
      --tr-green: #2D6237;
      --tr-cream: #FBF2E6;
      --tr-white: #FFFFFF;
      --tr-muted: #516273;
      --tr-border: #D7DEE3;
    }
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--tr-cream);
      color: var(--tr-navy);
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    .tr-sheet {
      max-width: 900px;
      margin: 24px auto;
      background: var(--tr-white);
      border: 1px solid var(--tr-border);
      border-radius: 14px;
      overflow: hidden;
    }
    .tr-cover {
      background: var(--tr-navy);
      color: var(--tr-white);
      padding: 28px 32px;
    }
    .tr-cover-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 16px;
    }
    .tr-cover-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .tr-logo-fallback {
      font-size: 22px;
      font-weight: 800;
      font-style: italic;
      color: var(--tr-white);
      letter-spacing: -0.02em;
      align-items: center;
      gap: 8px;
    }
    .tr-accent-line {
      height: 3px;
      background: var(--tr-gold);
      margin: 18px 0 14px;
      border-radius: 999px;
    }
    .tr-eyebrow {
      margin: 0 0 6px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: var(--tr-gold);
    }
    .tr-cover h1 {
      margin: 0 0 16px;
      font-size: 26px;
      line-height: 1.2;
      color: var(--tr-white);
    }
    .tr-meta-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
      margin: 0;
    }
    .tr-meta-grid dt {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: rgba(255, 255, 255, 0.72);
    }
    .tr-meta-grid dd {
      margin: 2px 0 0;
      font-size: 13px;
      font-weight: 600;
      color: var(--tr-white);
      word-break: break-word;
    }
    .tr-badge-gold {
      background: var(--tr-gold);
      color: var(--tr-navy);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
    }
    .tr-badge-green {
      background: var(--tr-green);
      color: var(--tr-white);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .tr-badge-navy {
      background: var(--tr-navy);
      color: var(--tr-white);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .tr-badge-blue {
      background: #e9f2fa;
      color: var(--tr-blue);
      border: 1px solid #b6d1e8;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .tr-content { padding: 24px 32px; display: flex; flex-direction: column; gap: 24px; }
    .tr-section { break-inside: avoid; page-break-inside: avoid; display: flex; flex-direction: column; gap: 14px; }
    .tr-section-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 8px;
      border-bottom: 2px solid var(--tr-navy);
    }
    .tr-section-head h2 { margin: 0; font-size: 17px; color: var(--tr-navy); }
    .tr-tag { font-size: 12px; color: var(--tr-muted); font-weight: 600; }
    .tr-kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
    .tr-kpi {
      border: 1px solid var(--tr-border);
      border-radius: 10px;
      padding: 12px;
      background: var(--tr-white);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .tr-kpi-accent { background: #e9f2eb; border-color: #b7d1bc; }
    .tr-kpi-label { font-size: 11px; text-transform: uppercase; color: var(--tr-muted); font-weight: 600; }
    .tr-kpi-val { font-size: 20px; font-weight: 700; color: var(--tr-navy); }
    .tr-kpi-sub { font-size: 12px; color: var(--tr-muted); }
    .tr-summary-box {
      background: var(--tr-cream);
      border-left: 3px solid var(--tr-gold);
      padding: 12px 14px;
      border-radius: 0 8px 8px 0;
    }
    .tr-summary-box p { margin: 0 0 6px; }
    .tr-summary-box p:last-child { margin-bottom: 0; }
    .tr-trackers { font-size: 12.5px; color: var(--tr-muted); }
    .tr-subheading { margin: 4px 0 0; font-size: 13.5px; font-weight: 700; color: var(--tr-navy); }
    .tr-findings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .tr-findings li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 8px 0;
      border-bottom: 1px solid var(--tr-border);
    }
    .tr-findings li:last-child { border-bottom: none; }
    .tr-findings li p { margin: 2px 0 0; font-size: 12.5px; color: var(--tr-muted); }
    .tr-pill {
      display: inline-block;
      background: #e8edf2;
      color: var(--tr-navy);
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .tr-sim-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; align-items: center; }
    .tr-sim-dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; }
    .tr-sim-dl dt { font-size: 11.5px; color: var(--tr-muted); }
    .tr-sim-dl dd { margin: 2px 0 0; font-weight: 600; color: var(--tr-navy); }
    .tr-bars { display: flex; flex-direction: column; gap: 12px; }
    .tr-bar-meta { display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 4px; }
    .tr-bar-track { height: 10px; background: #e8edf2; border-radius: 999px; overflow: hidden; }
    .tr-bar-fill { height: 100%; border-radius: 999px; }
    .tr-bar-fill.is-blue { background: var(--tr-blue); }
    .tr-bar-fill.is-green { background: var(--tr-green); }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th {
      text-align: left;
      font-size: 11px;
      text-transform: uppercase;
      color: var(--tr-muted);
      padding: 8px 10px;
      border-bottom: 1px solid var(--tr-border);
    }
    td { padding: 8px 10px; border-bottom: 1px solid var(--tr-border); vertical-align: top; }
    tbody tr:last-child td { border-bottom: none; }
    .tr-cell-sub { font-size: 11.5px; color: var(--tr-muted); }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: #e8edf2;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 12px;
    }
    .tr-tax-pills { display: flex; flex-wrap: wrap; gap: 8px; }
    .tr-stage-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
    .tr-learnings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .tr-learnings li { padding: 10px 12px; border: 1px solid var(--tr-border); border-radius: 8px; }
    .tr-learn-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
    .tr-learnings p { margin: 0; font-size: 13px; color: var(--tr-muted); }
    .tr-recs { background: #e9f2eb; border-left: 3px solid var(--tr-green); padding: 12px 14px; border-radius: 0 8px 8px 0; }
    .tr-recs ul { margin: 6px 0 0; padding-left: 18px; }
    .tr-recs li { font-size: 13px; margin-bottom: 4px; }
    .tr-empty { color: var(--tr-muted); font-size: 13px; margin: 0; }
    .tr-footer {
      border-top: 1px solid var(--tr-border);
      background: var(--tr-cream);
      padding: 14px 32px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12px;
      color: var(--tr-muted);
    }
    .tr-footer strong { color: var(--tr-navy); letter-spacing: 0.06em; }
    @media print {
      body { background: var(--tr-white); }
      .tr-sheet { margin: 0; border: none; border-radius: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <article class="tr-sheet">
    <header class="tr-cover">
      <div class="tr-cover-top">
        <div>
          <img src="${escapeHtml(logoUrl)}" alt="TupiniRocket" width="220" height="58" onerror="this.style.display='none';if(this.nextElementSibling){this.nextElementSibling.style.display='inline-flex';}" />
          <span class="tr-logo-fallback" style="display:none">TupiniRocket</span>
        </div>
        <div class="tr-cover-badges">
          <span class="tr-badge-gold">Saúde da Página: ${escapeHtml(audit.auditScore)}/100</span>
          ${taxonomy ? `<span class="tr-badge-green">Maturidade GA4: ${escapeHtml(taxonomy.maturityScore)}/100</span>` : ''}
        </div>
      </div>
      <div class="tr-accent-line"></div>
      <p class="tr-eyebrow">FROM DATA TO GROWTH</p>
      <h1>${escapeHtml(project.name)}</h1>
      <dl class="tr-meta-grid">
        <div><dt>URL analisada</dt><dd>${escapeHtml(project.url)}</dd></div>
        <div><dt>Objetivo principal</dt><dd>${escapeHtml(GOAL_LABELS[project.goal])}</dd></div>
        <div><dt>Segmento</dt><dd>${escapeHtml(project.industry || 'Não informado')}</dd></div>
        <div><dt>Data de emissão</dt><dd>${escapeHtml(computed.dateLabel)}</dd></div>
      </dl>
    </header>
    <div class="tr-content">
      ${diagnosticsHtml}
      ${financialHtml}
      ${roadmapHtml}
      ${taxonomyHtml}
      ${learningsHtml}
    </div>
    <footer class="tr-footer">
      <strong>TupiniRocket — FROM DATA TO GROWTH</strong>
      <span>Documento executivo gerado a partir dos dados auditados do projeto e simulações de impacto.</span>
    </footer>
  </article>
</body>
</html>`;
}

export function ExecutiveReportModal({
  isOpen,
  onClose,
  project,
  audit,
  ga4,
  taxonomy,
  events,
  experiments,
  simulation,
  onExported,
}: ExecutiveReportModalProps) {
  const baseId = useId();
  const [sections, setSections] = useState<ReportSectionsState>({
    diagnostics: true,
    financial: true,
    roadmap: true,
    taxonomy: true,
    learnings: true,
  });

  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const printTimerRef = useRef<number | null>(null);

  const computed = useMemo(
    () => computeReportData(audit, taxonomy, events, experiments, simulation),
    [audit, taxonomy, events, experiments, simulation]
  );

  // Focus restoration on open/close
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

  // Escape & Tab focus trap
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

  // Cleanup print body class on unmount or close
  useEffect(() => {
    return () => {
      if (printTimerRef.current !== null) {
        window.clearTimeout(printTimerRef.current);
        printTimerRef.current = null;
      }
      if (typeof document !== 'undefined') {
        document.body.classList.remove('tr-printing-report');
      }
    };
  }, []);

  if (!isOpen) {
    return null;
  }

  const toggleSection = (key: keyof ReportSectionsState) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handlePrintPdf = () => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    document.body.classList.add('tr-printing-report');

    const handleAfterPrint = () => {
      document.body.classList.remove('tr-printing-report');
      window.removeEventListener('afterprint', handleAfterPrint);
    };
    window.addEventListener('afterprint', handleAfterPrint);

    if (printTimerRef.current !== null) {
      window.clearTimeout(printTimerRef.current);
    }

    printTimerRef.current = window.setTimeout(() => {
      window.print();
      onExported?.('print');
    }, 60);
  };

  const handleDownloadHtml = () => {
    const filename = `relatorio-executivo-${slugifyFile(project.name)}.html`;
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    const logoUrl = `${origin}/brand/logos/logo-horizontal-escuro.svg`;

    const html = buildStandaloneHtmlReport({
      project,
      audit,
      ga4,
      taxonomy,
      events,
      simulation,
      sections,
      computed,
      logoUrl,
    });

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onExported?.('html', filename);
  };

  const titleId = `${baseId}-title`;

  return (
    <>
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
          className="tr-modal tr-modal-lg tr-report-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div className="tr-modal-header">
            <div className="tr-modal-heading">
              <div className="tr-modal-badges">
                <span className="tr-badge tr-badge-navy">
                  <IconCrescer size={13} />
                  Relatório Editorial A4
                </span>
                <span className="tr-badge tr-badge-gold">
                  Saúde {audit.auditScore}/100
                </span>
              </div>
              <h3 id={titleId} className="tr-modal-title">
                Relatório Executivo — {project.name}
              </h3>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              className="tr-btn tr-btn-ghost tr-modal-close"
              onClick={onClose}
              aria-label="Fechar prévia do relatório executivo"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          <div className="tr-modal-body">
            <div className="tr-report-controls">
              <span className="tr-label" id={`${baseId}-sections-label`}>
                Seções incluídas no relatório
              </span>
              <div
                className="tr-report-toggle-row"
                role="group"
                aria-labelledby={`${baseId}-sections-label`}
              >
                {SECTION_TOGGLES.map((item) => {
                  const isActive = sections[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={isActive}
                      className={`tr-preset-btn tr-report-toggle-btn ${
                        isActive ? 'is-active' : ''
                      }`}
                      onClick={() => toggleSection(item.key)}
                    >
                      {isActive && <IconCheck size={13} />}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="tr-report-preview-wrap">
              <ReportSheet
                project={project}
                audit={audit}
                ga4={ga4}
                taxonomy={taxonomy}
                events={events}
                simulation={simulation}
                sections={sections}
                computed={computed}
              />
            </div>
          </div>

          <div className="tr-modal-footer">
            <button
              type="button"
              className="tr-btn tr-btn-ghost"
              onClick={onClose}
            >
              Fechar
            </button>
            <button
              type="button"
              className="tr-btn tr-btn-ghost"
              onClick={handleDownloadHtml}
            >
              <IconDownload size={15} />
              <span>Baixar HTML Imprimível</span>
            </button>
            <button
              type="button"
              className="tr-btn tr-btn-gold"
              onClick={handlePrintPdf}
            >
              <IconDownload size={15} />
              <span>Imprimir / Salvar PDF</span>
            </button>
          </div>
        </div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <div className="tr-print-portal" aria-hidden="true">
            <ReportSheet
              project={project}
              audit={audit}
              ga4={ga4}
              taxonomy={taxonomy}
              events={events}
              simulation={simulation}
              sections={sections}
              computed={computed}
            />
          </div>,
          document.body
        )}
    </>
  );
}
