import { lazy, Suspense, useMemo, useState } from 'react';
import {
  EXPERIMENT_STATUS_LABELS,
  FUNNEL_STAGE_LABELS,
  GOAL_LABELS,
  PRIORITY_LABELS,
  type AuditSnapshotRecord,
  type ExperimentProposal,
  type ExecutiveReportSimulation,
  type Ga4ReportResult,
  type PageAuditResult,
  type ProjectRecord,
  type TrackingEventProposal,
} from '../types/growth';
import {
  IconArrowRight,
  IconCode,
  IconCrescer,
  IconDatabase,
  IconDownload,
  IconPrinter,
  IconShare,
} from './BrandIcons';
import { ErrorBoundary } from './ErrorBoundary';
import {
  IntegrationRequiredCard,
  IntegrationSourceBadge,
  resolveDataSourceMode,
  type DataSourceMode,
} from './IntegrationGateBanner';

const EvolutionTimelineCard = lazy(() =>
  import('./EvolutionTimelineCard').then((m) => ({ default: m.EvolutionTimelineCard }))
);

export interface CrescerViewProps {
  project: ProjectRecord;
  audit: PageAuditResult;
  ga4: Ga4ReportResult;
  events: TrackingEventProposal[];
  experiments: ExperimentProposal[];
  snapshots?: AuditSnapshotRecord[];
  taxonomyMaturityScore?: number;
  isSavingSnapshot?: boolean;
  dataSourceMode?: DataSourceMode;
  onOpenIntegrations?: () => void;
  onCaptureSnapshot?: (label: string) => Promise<void> | void;
  onDeleteSnapshot?: (id: string) => Promise<void> | void;
  onOpenExperiment: (experimentId: string) => void;
  onOpenGtmExport?: () => void;
  onOpenBigQuerySql?: () => void;
  onOpenExecutiveReport?: (simulation: ExecutiveReportSimulation) => void;
  onOpenShareReport?: (simulation: ExecutiveReportSimulation) => void;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function slugifyFile(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'tupinirocket';
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export function CrescerView({
  project,
  audit,
  ga4,
  events,
  experiments,
  snapshots,
  taxonomyMaturityScore,
  isSavingSnapshot = false,
  dataSourceMode,
  onOpenIntegrations,
  onCaptureSnapshot,
  onDeleteSnapshot,
  onOpenExperiment,
  onOpenGtmExport,
  onOpenBigQuerySql,
  onOpenExecutiveReport,
  onOpenShareReport,
  onNotify,
}: CrescerViewProps) {
  const effectiveMode: DataSourceMode =
    dataSourceMode ??
    resolveDataSourceMode(project.isDemo, ga4.source === 'ga4_live');

  const baseline = useMemo(() => {
    if (effectiveMode === 'integration_required') {
      return { visitors: 0, baseRate: 0, ticket: 0 };
    }
    const isLive = effectiveMode === 'ga4_live' && ga4.source === 'ga4_live';
    const visitors = isLive
      ? Math.max(0, ga4.sessions || project.monthlyVisitors)
      : Math.max(0, project.monthlyVisitors);
    const baseRate = isLive
      ? Math.max(0, ga4.conversionRate || project.baselineConversionRate)
      : Math.max(0, project.baselineConversionRate);
    const ticket =
      project.avgOrderValue > 0
        ? Math.max(0, project.avgOrderValue)
        : isLive && (ga4.ecommerce?.avgOrderValue ?? 0) > 0
          ? ga4.ecommerce!.avgOrderValue
          : 0;
    return { visitors, baseRate, ticket };
  }, [
    effectiveMode,
    ga4.conversionRate,
    ga4.ecommerce?.avgOrderValue,
    ga4.sessions,
    ga4.source,
    project.avgOrderValue,
    project.baselineConversionRate,
    project.monthlyVisitors,
  ]);

  const simVisitors = baseline.visitors;
  const simBaseRate = baseline.baseRate;
  const simTicket = baseline.ticket;
  const [simLiftPct, setSimLiftPct] = useState(15);

  const missingSimulatorData =
    effectiveMode === 'integration_required' ||
    simVisitors <= 0 ||
    simBaseRate <= 0 ||
    simTicket <= 0;
  const missingOnlyTicket =
    effectiveMode === 'ga4_live' &&
    simVisitors > 0 &&
    simBaseRate > 0 &&
    simTicket <= 0;

  const summary = useMemo(() => {
    const implementedEvents = events.filter((e) => e.status === 'implemented').length;
    const approvedEvents = events.filter((e) => e.status === 'approved').length;
    const coveragePct = events.length > 0 ? Math.round((implementedEvents / events.length) * 100) : 0;

    const runningExps = experiments.filter((e) => e.status === 'running').length;
    const wonExps = experiments.filter((e) => e.status === 'won').length;
    const rankedExps = [...experiments].sort((a, b) => b.iceScore - a.iceScore);
    const learnings = experiments.filter(
      (e) => e.learningNote.trim().length > 0 || e.status === 'won' || e.status === 'inconclusive'
    );
    const topIce = rankedExps[0]?.iceScore ?? 0;

    return {
      implementedEvents,
      approvedEvents,
      coveragePct,
      runningExps,
      wonExps,
      rankedExps,
      learnings,
      topIce,
    };
  }, [events, experiments]);

  const simulation = useMemo(() => {
    const currentConversions = simVisitors * (simBaseRate / 100);
    const projectedRate = simBaseRate * (1 + simLiftPct / 100);
    const projectedConversions = simVisitors * (projectedRate / 100);
    const extraConversions = Math.max(0, projectedConversions - currentConversions);

    const currentRevenue = currentConversions * simTicket;
    const projectedRevenue = projectedConversions * simTicket;
    const incrementalMonthly = Math.max(0, projectedRevenue - currentRevenue);
    const incrementalAnnual = incrementalMonthly * 12;

    const barMax = Math.max(projectedRevenue, 1);
    const currentWidthPct = Math.max(6, (currentRevenue / barMax) * 100);
    const projectedWidthPct = 100;

    return {
      currentConversions,
      projectedRate,
      projectedConversions,
      extraConversions,
      currentRevenue,
      projectedRevenue,
      incrementalMonthly,
      incrementalAnnual,
      currentWidthPct,
      projectedWidthPct,
    };
  }, [simVisitors, simBaseRate, simLiftPct, simTicket]);

  const reportSimulation: ExecutiveReportSimulation = useMemo(
    () => ({
      visitors: simVisitors,
      baseRate: simBaseRate,
      liftPct: simLiftPct,
      ticket: simTicket,
      currentRevenue: simulation.currentRevenue,
      projectedRevenue: simulation.projectedRevenue,
      incrementalMonthly: simulation.incrementalMonthly,
      incrementalAnnual: simulation.incrementalAnnual,
      extraConversions: simulation.extraConversions,
    }),
    [simVisitors, simBaseRate, simLiftPct, simTicket, simulation]
  );

  const handleExportJson = () => {
    const payload = {
      platform: 'TupiniRocket',
      exportedAt: new Date().toISOString(),
      project: {
        name: project.name,
        url: project.url,
        goal: project.goal,
        industry: project.industry,
        auditScore: audit.auditScore,
      },
      trackingPlan: events.map((ev) => ({
        event_name: ev.eventName,
        funnel_stage: ev.funnelStage,
        priority: ev.priority,
        status: ev.status,
        trigger: ev.trigger,
        rationale: ev.rationale,
        parameters: ev.parameters,
      })),
    };
    triggerDownload(
      `plano-ga4-${slugifyFile(project.name)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify('Plano GA4 exportado em JSON.', 'success');
  };

  const handleExportCsv = () => {
    const header = [
      'event_name',
      'etapa_funil',
      'prioridade',
      'status',
      'gatilho',
      'justificativa',
      'parametros',
    ];
    const rows = events.map((ev) => [
      ev.eventName,
      FUNNEL_STAGE_LABELS[ev.funnelStage],
      PRIORITY_LABELS[ev.priority],
      ev.status,
      ev.trigger,
      ev.rationale,
      ev.parameters.map((p) => `${p.name}:${p.type}`).join('; '),
    ]);
    const csv = [header, ...rows]
      .map((line) => line.map((cell) => escapeCsvCell(String(cell))).join(','))
      .join('\n');

    triggerDownload(
      `plano-ga4-${slugifyFile(project.name)}.csv`,
      `\uFEFF${csv}`,
      'text/csv;charset=utf-8'
    );
    onNotify('Plano GA4 exportado em CSV.', 'success');
  };

  const handleExportMarkdown = () => {
    const lines: string[] = [
      `# Relatório Executivo de Crescimento — ${project.name}`,
      '',
      `**Plataforma:** TupiniRocket — FROM DATA TO GROWTH  `,
      `**URL analisada:** ${project.url}  `,
      `**Segmento:** ${project.industry}  `,
      `**Objetivo principal:** ${GOAL_LABELS[project.goal]}  `,
      `**Saúde da página:** ${audit.auditScore}/100  `,
      `**Data do relatório:** ${new Date().toLocaleDateString('pt-BR')}`,
      '',
      '## 1. Diagnóstico executivo',
      audit.auditSummary,
      '',
      `- **Sessões analisadas:** ${ga4.sessions.toLocaleString('pt-BR')}`,
      `- **Taxa de conversão atual:** ${ga4.conversionRate.toFixed(2).replace('.', ',')}%`,
      `- **Taxa de engajamento:** ${ga4.engagementRate.toFixed(1).replace('.', ',')}%`,
      `- **Cobertura do plano GA4:** ${summary.implementedEvents}/${events.length} eventos implementados (${summary.coveragePct}%)`,
      '',
      '## 2. Simulação de receita incremental',
      ...(missingSimulatorData
        ? [
            '- Aguardando integração completa com Google Analytics 4 e GA4 Ecommerce (ticket médio) para projetar impacto financeiro.',
          ]
        : [
            `- **Cenário simulado:** +${simLiftPct}% de lift relativo`,
            `- **Conversão projetada:** ${simulation.projectedRate.toFixed(2).replace('.', ',')}%`,
            `- **Conversões adicionais/mês:** +${Math.round(simulation.extraConversions).toLocaleString('pt-BR')}`,
            `- **Receita incremental mensal:** ${formatBRL(simulation.incrementalMonthly)}`,
            `- **Receita incremental anual:** ${formatBRL(simulation.incrementalAnnual)}`,
          ]),
      '',
      '## 3. Ranking de experimentos (ICE)',
      '| # | Experimento | Status | ICE | Lift est. | Métrica primária |',
      '| --- | --- | --- | --- | --- | --- |',
      ...summary.rankedExps.map(
        (exp, i) =>
          `| ${i + 1} | ${exp.title} | ${EXPERIMENT_STATUS_LABELS[exp.status]} | ${exp.iceScore} | +${exp.expectedLiftPct}% | ${exp.primaryMetric} |`
      ),
      '',
      '## 4. Plano de eventos GA4',
      ...events.map(
        (ev) =>
          `- **\`${ev.eventName}\`** (${FUNNEL_STAGE_LABELS[ev.funnelStage]} · prioridade ${PRIORITY_LABELS[ev.priority]} · status ${ev.status}): ${ev.trigger}`
      ),
    ];

    if (summary.learnings.length > 0) {
      lines.push('', '## 5. Aprendizados documentados');
      summary.learnings.forEach((l) => {
        lines.push(
          `### ${l.title} (${EXPERIMENT_STATUS_LABELS[l.status]})`,
          l.learningNote || 'Sem nota registrada ainda.',
          ''
        );
      });
    }

    triggerDownload(
      `relatorio-executivo-${slugifyFile(project.name)}.md`,
      lines.join('\n'),
      'text/markdown;charset=utf-8'
    );
    onNotify('Relatório Executivo exportado em Markdown.', 'success');
  };

  return (
    <section className="tr-view" aria-labelledby="crescer-heading">
      <div className="tr-view-intro">
        <div className="tr-view-title-group">
          <div className="tr-pillar-badge">
            <span className="tr-pillar-icon-wrap">
              <IconCrescer size={22} />
            </span>
            <span className="tr-pillar-eyebrow">Pilar 4 · Impacto &amp; Governança</span>
          </div>
          <h1 id="crescer-heading" className="tr-view-title">
            Crescer com previsibilidade e documentação executiva
          </h1>
          <p className="tr-view-subtitle">
            Consolide a maturidade de mensuração, simule o retorno financeiro dos experimentos e
            exporte o plano pronto para liderança e implementação.
          </p>
        </div>

        <div className="tr-view-actions">
          {onOpenShareReport ? (
            <button
              type="button"
              className="tr-btn tr-btn-ghost"
              onClick={() => onOpenShareReport(reportSimulation)}
            >
              <IconShare size={15} />
              Compartilhar Case
            </button>
          ) : null}
          <button
            type="button"
            className="tr-btn tr-btn-gold"
            onClick={() =>
              onOpenExecutiveReport
                ? onOpenExecutiveReport(reportSimulation)
                : handleExportMarkdown()
            }
          >
            <IconPrinter size={16} />
            Relatório Executivo (PDF)
          </button>
        </div>
      </div>

      {/* KPIs executivos */}
      <div className="tr-kpi-grid">
        <div className="tr-kpi-card">
          <span className="tr-kpi-label">Cobertura GA4 implementada</span>
          <strong className="tr-kpi-value">{summary.coveragePct}%</strong>
          <span className="tr-kpi-meta">
            {summary.implementedEvents} de {events.length} eventos ativos · {summary.approvedEvents} aprovados
          </span>
        </div>
        <div className="tr-kpi-card">
          <span className="tr-kpi-label">Testes em execução / vencedores</span>
          <strong className="tr-kpi-value">
            {summary.runningExps} / {summary.wonExps}
          </strong>
          <span className="tr-kpi-meta">Total de {experiments.length} experimentos no ciclo</span>
        </div>
        <div className="tr-kpi-card">
          <span className="tr-kpi-label">Aprendizados registrados</span>
          <strong className="tr-kpi-value">{summary.learnings.length}</strong>
          <span className="tr-kpi-meta">Biblioteca pronta para novos ciclos</span>
        </div>
        <div className="tr-kpi-card">
          <span className="tr-kpi-label">Maior prioridade ICE</span>
          <strong className="tr-kpi-value">{summary.topIce}</strong>
          <span className="tr-kpi-meta">Escala máxima de 1.000 pontos</span>
        </div>
      </div>

      {/* Simulador interativo de receita incremental */}
      <article className="tr-card tr-simulator-card">
        <div className="tr-card-header">
          <div>
            <div className="tr-inline-badges tr-mb-2">
              <h2 className="tr-card-title">Simulador de receita incremental</h2>
              <IntegrationSourceBadge
                mode={effectiveMode}
                onConnectGa4={!missingSimulatorData ? onOpenIntegrations : undefined}
                compact
              />
            </div>
            <p className="tr-card-desc">
              Estime o impacto financeiro mensal e anual variando apenas o lift esperado sobre a
              base sincronizada do projeto.
            </p>
          </div>
          {!missingSimulatorData ? (
            <div className="tr-preset-row" aria-label="Cenários rápidos de lift">
              {[
                { label: 'Conservador +8%', val: 8 },
                { label: 'Base +15%', val: 15 },
                { label: 'Otimista +25%', val: 25 },
              ].map((p) => (
                <button
                  key={p.val}
                  type="button"
                  className={`tr-preset-btn ${simLiftPct === p.val ? 'is-active' : ''}`}
                  onClick={() => setSimLiftPct(p.val)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {missingSimulatorData ? (
          <div className="tr-sim-gate-stack">
            {missingOnlyTicket ? (
              <div
                className="tr-int-readonly-grid is-cols-3 tr-mb-4"
                role="region"
                aria-label="Métricas base sincronizadas com GA4"
              >
                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Visitantes mensais</span>
                  <strong className="tr-int-readonly-value">
                    {simVisitors.toLocaleString('pt-BR')}
                  </strong>
                  <span className="tr-int-readonly-sub">Sincronizado com GA4</span>
                </div>
                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Conversão base</span>
                  <strong className="tr-int-readonly-value">
                    {simBaseRate.toFixed(2).replace('.', ',')}%
                  </strong>
                  <span className="tr-int-readonly-sub">Sincronizado com GA4</span>
                </div>
                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Ticket médio (R$)</span>
                  <strong className="tr-int-readonly-value">Pendente</strong>
                  <span className="tr-int-readonly-sub">Via GA4 Ecommerce / CRM</span>
                </div>
              </div>
            ) : null}

            <IntegrationRequiredCard
              title={
                missingOnlyTicket
                  ? 'Integre o ticket médio para calcular receita incremental'
                  : 'Conecte o Google Analytics 4 para simular receita incremental'
              }
              description={
                missingOnlyTicket
                  ? 'Visitantes e taxa de conversão já estão sincronizados com o GA4, mas falta receber a receita e o ticket médio (R$) do GA4 Ecommerce ou CRM. Valores de baseline nunca são digitados manualmente.'
                  : 'Visitantes mensais, taxa de conversão base e ticket médio (R$) vêm diretamente das integrações de Google Analytics 4 e GA4 Ecommerce. Nenhum número é digitado manualmente.'
              }
              integrationLabel={missingOnlyTicket ? 'GA4 Ecommerce / CRM' : 'Google Analytics 4'}
              signals={
                missingOnlyTicket
                  ? ['Ticket médio (R$)', 'Receita por transação', 'Eventos purchase / CRM']
                  : [
                      'Visitantes mensais',
                      'Conversão base (%)',
                      'Ticket médio (R$) via GA4 Ecommerce',
                    ]
              }
              onConnect={onOpenIntegrations}
            />
          </div>
        ) : (
          <div className="tr-sim-grid">
            <div className="tr-sim-controls">
              <div
                className="tr-int-readonly-grid is-cols-3 tr-sim-readonly-row"
                role="region"
                aria-label="Baseline de receita (somente leitura)"
              >
                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Visitantes mensais</span>
                  <strong className="tr-int-readonly-value">
                    {simVisitors.toLocaleString('pt-BR')}
                  </strong>
                  <span className="tr-int-readonly-sub">Somente leitura</span>
                </div>

                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Conversão base</span>
                  <strong className="tr-int-readonly-value">
                    {simBaseRate.toFixed(2).replace('.', ',')}%
                  </strong>
                  <span className="tr-int-readonly-sub">Somente leitura</span>
                </div>

                <div className="tr-int-readonly-cell">
                  <span className="tr-int-readonly-label">Ticket médio</span>
                  <strong className="tr-int-readonly-value">{formatBRL(simTicket)}</strong>
                  <span className="tr-int-readonly-sub">Somente leitura</span>
                </div>
              </div>

              <div className="tr-field tr-sim-lift-field">
                <label htmlFor="sim-lift" className="tr-label">
                  Lift relativo esperado: <strong>+{simLiftPct}%</strong>
                </label>
                <input
                  id="sim-lift"
                  type="range"
                  min={1}
                  max={60}
                  className="tr-range-full"
                  value={simLiftPct}
                  onChange={(e) => setSimLiftPct(Number(e.target.value))}
                />
                <span className="tr-field-hint">
                  Ajuste apenas a hipótese de lift para testar cenários conservador, base ou otimista.
                </span>
              </div>
            </div>

            <div className="tr-sim-output">
              <div className="tr-sim-highlight">
                <span className="tr-sim-eyebrow">Receita incremental estimada / mês</span>
                <strong className="tr-sim-big-number">
                  +{formatBRL(simulation.incrementalMonthly)}
                </strong>
                <span className="tr-sim-sub">
                  <strong>+{formatBRL(simulation.incrementalAnnual)}</strong> acumulados em 12 meses
                </span>
              </div>

              <div className="tr-sim-bars">
                <div className="tr-sim-bar-item">
                  <div className="tr-sim-bar-meta">
                    <span>Cenário atual ({simBaseRate.toFixed(2).replace('.', ',')}%)</span>
                    <strong>{formatBRL(simulation.currentRevenue)}/mês</strong>
                  </div>
                  <div className="tr-bar-track">
                    <div
                      className="tr-bar-fill"
                      style={{
                        width: `${simulation.currentWidthPct}%`,
                        background: 'var(--tr-blue)',
                      }}
                    />
                  </div>
                </div>

                <div className="tr-sim-bar-item">
                  <div className="tr-sim-bar-meta">
                    <span>
                      Projetado ({simulation.projectedRate.toFixed(2).replace('.', ',')}%) · +
                      {Math.round(simulation.extraConversions).toLocaleString('pt-BR')} conv./mês
                    </span>
                    <strong className="tr-text-green">
                      {formatBRL(simulation.projectedRevenue)}/mês
                    </strong>
                  </div>
                  <div className="tr-bar-track">
                    <div
                      className="tr-bar-fill"
                      style={{
                        width: `${simulation.projectedWidthPct}%`,
                        background: 'var(--tr-green)',
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </article>

      {/* Evolução Histórica (Antes → Agora) */}
      {snapshots && onCaptureSnapshot ? (
        <ErrorBoundary compact sectionName="Evolução Histórica">
          <Suspense
            fallback={
              <div className="tr-card tr-loading-card" role="status">
                Carregando linha do tempo de evolução...
              </div>
            }
          >
            <EvolutionTimelineCard
              projectName={project.name}
              snapshots={snapshots}
              currentAuditScore={audit.auditScore}
              currentMaturityScore={taxonomyMaturityScore ?? Math.round(audit.auditScore)}
              currentConversionRate={ga4.conversionRate || project.baselineConversionRate}
              isSavingSnapshot={isSavingSnapshot}
              onCaptureSnapshot={onCaptureSnapshot}
              onDeleteSnapshot={onDeleteSnapshot}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}

      {/* Exportações */}
      <article className="tr-card">
        <div className="tr-card-header">
          <div>
            <h2 className="tr-card-title">Central de exportação</h2>
            <p className="tr-card-desc">
              Baixe os entregáveis prontos para compartilhar com times de produto, análise e
              gestão executiva.
            </p>
          </div>
        </div>

        <div className="tr-export-grid">
          <button
            type="button"
            className="tr-export-tile is-emphasis"
            onClick={() =>
              onOpenExecutiveReport
                ? onOpenExecutiveReport(reportSimulation)
                : handleExportMarkdown()
            }
          >
            <span className="tr-export-icon">
              <IconPrinter size={20} />
            </span>
            <strong>Relatório Executivo (PDF / Impressão)</strong>
            <span>Prévia editorial A4 com diagnóstico, projeção financeira, ICE e taxonomia.</span>
          </button>

          {onOpenBigQuerySql ? (
            <button type="button" className="tr-export-tile is-bigquery" onClick={onOpenBigQuerySql}>
              <span className="tr-export-icon">
                <IconDatabase size={20} />
              </span>
              <strong>Queries BigQuery GA4 (.sql)</strong>
              <span>Pacote SQL com funil por sessão, tabela flat UNNEST, teste A/B + SRM e QA.</span>
            </button>
          ) : null}

          {onOpenGtmExport ? (
            <button type="button" className="tr-export-tile is-gtm" onClick={onOpenGtmExport}>
              <span className="tr-export-icon">
                <IconCode size={20} />
              </span>
              <strong>Exportar Container GTM (.json)</strong>
              <span>Tags GA4, Triggers e Data Layer Variables prontos para importar no Google Tag Manager.</span>
            </button>
          ) : null}

          <button type="button" className="tr-export-tile" onClick={handleExportJson}>
            <span className="tr-export-icon">
              <IconDownload size={20} />
            </span>
            <strong>Exportar Plano GA4 (JSON)</strong>
            <span>Estrutura completa com eventos, gatilhos e parâmetros tipados.</span>
          </button>

          <button type="button" className="tr-export-tile" onClick={handleExportCsv}>
            <span className="tr-export-icon">
              <IconDownload size={20} />
            </span>
            <strong>Exportar Plano GA4 (CSV)</strong>
            <span>Planilha compatível para revisão conjunta e acompanhamento de implantação.</span>
          </button>

          <button type="button" className="tr-export-tile" onClick={handleExportMarkdown}>
            <span className="tr-export-icon">
              <IconDownload size={20} />
            </span>
            <strong>Exportar Relatório Executivo (Markdown)</strong>
            <span>Diagnóstico, projeção financeira, ranking ICE e aprendizados consolidados.</span>
          </button>
        </div>
      </article>

      {/* Ranking ICE + Biblioteca de Aprendizados */}
      <div className="tr-grid-2">
        <article className="tr-card">
          <div className="tr-card-header">
            <div>
              <h2 className="tr-card-title">Ranking ICE do ciclo</h2>
              <p className="tr-card-desc">
                Ordem recomendada de execução pelo potencial composto.
              </p>
            </div>
          </div>
          <div className="tr-table-wrap">
            <table className="tr-table tr-table-responsive">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Experimento</th>
                  <th>Status</th>
                  <th>ICE</th>
                  <th>
                    <span className="sr-only">Ação</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {summary.rankedExps.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="tr-empty-cell tr-td-empty">
                      Nenhum experimento priorizado neste ciclo ainda.
                    </td>
                  </tr>
                ) : (
                  summary.rankedExps.map((exp, idx) => (
                    <tr key={exp.id}>
                      <td data-label="#">
                        <strong>{idx + 1}</strong>
                      </td>
                      <td data-label="Experimento">
                        <strong className="tr-row-title">{exp.title}</strong>
                        <span className="tr-muted-xs">+{exp.expectedLiftPct}% lift estimado</span>
                      </td>
                      <td data-label="Status">
                        <span
                          className={`tr-badge ${
                            exp.status === 'won'
                              ? 'tr-badge-green'
                              : exp.status === 'running'
                                ? 'tr-badge-blue'
                                : exp.status === 'ready'
                                  ? 'tr-badge-gold'
                                  : 'tr-badge-muted'
                          }`}
                        >
                          {EXPERIMENT_STATUS_LABELS[exp.status]}
                        </span>
                      </td>
                      <td data-label="ICE">
                        <strong>{exp.iceScore}</strong>
                      </td>
                      <td className="tr-td-actions" data-label="Ação">
                        <button
                          type="button"
                          className="tr-btn tr-btn-ghost tr-btn-sm"
                          onClick={() => onOpenExperiment(exp.id)}
                        >
                          Abrir
                          <IconArrowRight size={13} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="tr-card">
          <div className="tr-card-header">
            <div>
              <h2 className="tr-card-title">Biblioteca de aprendizados</h2>
              <p className="tr-card-desc">
                Descobertas validadas ou inconclusivas para evitar retrabalho em testes futuros.
              </p>
            </div>
          </div>

          {summary.learnings.length === 0 ? (
            <p className="tr-muted-sm">
              Ainda não há notas de aprendizado registradas. Preencha as conclusões no pilar
              Experimentar.
            </p>
          ) : (
            <ul className="tr-learnings-list">
              {summary.learnings.map((item) => (
                <li key={item.id} className="tr-learning-item">
                  <div className="tr-finding-head">
                    <span
                      className={`tr-badge ${
                        item.status === 'won'
                          ? 'tr-badge-green'
                          : item.status === 'running'
                            ? 'tr-badge-blue'
                            : 'tr-badge-gold'
                      }`}
                    >
                      {EXPERIMENT_STATUS_LABELS[item.status]}
                    </span>
                    <span className="tr-muted-xs">ICE {item.iceScore}</span>
                  </div>
                  <strong className="tr-finding-title">{item.title}</strong>
                  <p className="tr-finding-desc">
                    {item.learningNote || 'Resultado registrado; adicione uma síntese do aprendizado.'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}
