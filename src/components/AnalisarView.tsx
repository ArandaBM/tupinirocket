import { lazy, Suspense, useMemo, useState, type FormEvent } from 'react';
import {
  GOAL_LABELS,
  type BusinessGoal,
  type CompetitiveCompareRequest,
  type CompetitiveCompareResult,
  type CompetitiveGapHypothesis,
  type Ga4ReportResult,
  type PageAuditResult,
  type PageSpeedCwvResult,
  type ProjectRecord,
  type TaxonomyAuditResult,
} from '../types/growth';
import {
  IconAlert,
  IconAnalisar,
  IconArrowRight,
  IconCheck,
  IconGlobe,
  IconRefresh,
  IconSave,
  IconTrash,
} from './BrandIcons';
import { TaxonomyAuditCard } from './TaxonomyAuditCard';
import {
  IntegrationRequiredCard,
  IntegrationSourceBadge,
  resolveDataSourceMode,
  type DataSourceMode,
} from './IntegrationGateBanner';

import { ErrorBoundary } from './ErrorBoundary';

const PageSpeedCwvCard = lazy(() =>
  import('./PageSpeedCwvCard').then((m) => ({ default: m.PageSpeedCwvCard }))
);
const CompetitorComparePanel = lazy(() =>
  import('./CompetitorComparePanel').then((m) => ({ default: m.CompetitorComparePanel }))
);

export interface AuditFormValues {
  name: string;
  url: string;
  rawHtml: string;
  mode: 'url' | 'html';
  goal: BusinessGoal;
  industry: string;
}

export interface AnalisarViewProps {
  demoScenarios: { id: string; shortLabel: string; segmentTag: string; project: ProjectRecord }[];
  savedProjects: ProjectRecord[];
  activeProject: ProjectRecord;
  audit: PageAuditResult;
  ga4: Ga4ReportResult;
  isAuditing: boolean;
  isRefreshingGa4: boolean;
  isSavingProject: boolean;
  hasLiveGa4: boolean;
  dataSourceMode?: DataSourceMode;
  taxonomy?: TaxonomyAuditResult;
  onSelectProject: (projectId: string, isDemo: boolean) => void;
  onRunAudit: (values: AuditFormValues) => Promise<void>;
  onSaveProject: (values?: Partial<AuditFormValues>) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onRefreshGa4: () => Promise<void>;
  onGoToHipotetizar: () => void;
  onOpenIntegrations: () => void;
  onOpenGtmExport?: () => void;
  onImportUndocumentedEvent?: (eventName: string) => void;
  onCompareUrls?: (req: CompetitiveCompareRequest) => Promise<CompetitiveCompareResult>;
  onPromoteGapToExperiment?: (gap: CompetitiveGapHypothesis) => Promise<void> | void;
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  cwvResult?: PageSpeedCwvResult | null;
  cwvStrategy?: 'mobile' | 'desktop';
  isMeasuringCwv?: boolean;
  cwvError?: string | null;
  onChangeCwvStrategy?: (strategy: 'mobile' | 'desktop') => void;
  onMeasureCwv?: (strategy?: 'mobile' | 'desktop') => Promise<void> | void;
}

function getScoreMeta(score: number): { label: string; className: string; color: string } {
  if (score >= 80) return { label: 'Saudável', className: 'tr-badge-green', color: '#2D6237' };
  if (score >= 65) return { label: 'Bom com lacunas', className: 'tr-badge-blue', color: '#1565AA' };
  if (score >= 45) return { label: 'Atenção prioritária', className: 'tr-badge-gold', color: '#FFB511' };
  return { label: 'Crítico', className: 'tr-badge-alert', color: '#9E2A2B' };
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const min = Math.floor(safe / 60);
  const sec = safe % 60;
  return `${min}m ${String(sec).padStart(2, '0')}s`;
}

function formatCurrencyBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

const SEVERITY_LABELS = {
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
} as const;

const CATEGORY_LABELS = {
  mensuracao: 'Mensuração',
  ux: 'Experiência',
  copy: 'Mensagem',
  conversao: 'Conversão',
  confianca: 'Confiança',
} as const;

export function AnalisarView({
  demoScenarios,
  savedProjects,
  activeProject,
  audit,
  ga4,
  isAuditing,
  isRefreshingGa4,
  isSavingProject,
  hasLiveGa4,
  dataSourceMode,
  taxonomy,
  onSelectProject,
  onRunAudit,
  onSaveProject,
  onDeleteProject,
  onRefreshGa4,
  onGoToHipotetizar,
  onOpenIntegrations,
  onOpenGtmExport,
  onImportUndocumentedEvent,
  onCompareUrls,
  onPromoteGapToExperiment,
  onNotify,
  cwvResult = null,
  cwvStrategy = 'mobile',
  isMeasuringCwv = false,
  cwvError = null,
  onChangeCwvStrategy,
  onMeasureCwv,
}: AnalisarViewProps) {
  const [showAuditForm, setShowAuditForm] = useState(false);
  const [mode, setMode] = useState<'url' | 'html'>('url');
  const [name, setName] = useState(activeProject.name);
  const [url, setUrl] = useState(activeProject.url);
  const [rawHtml, setRawHtml] = useState('');
  const [goal, setGoal] = useState<BusinessGoal>(activeProject.goal);
  const [industry, setIndustry] = useState(activeProject.industry);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);

  const effectiveMode: DataSourceMode =
    dataSourceMode ??
    resolveDataSourceMode(activeProject.isDemo, hasLiveGa4 && ga4.source === 'ga4_live');

  const displayMonthlyVisitors =
    effectiveMode === 'ga4_live' && ga4.sessions > 0
      ? ga4.sessions
      : activeProject.monthlyVisitors;

  const openEditorForNew = () => {
    setMode('url');
    setName('');
    setUrl('https://');
    setRawHtml('');
    setGoal('leads');
    setIndustry('');
    setShowAuditForm(true);
  };

  const openEditorForCurrent = () => {
    setMode('url');
    setName(activeProject.name);
    setUrl(activeProject.url);
    setRawHtml('');
    setGoal(activeProject.goal);
    setIndustry(activeProject.industry);
    setShowAuditForm(true);
  };

  const handleSubmitAudit = async (e: FormEvent) => {
    e.preventDefault();
    await onRunAudit({
      name: name.trim() || 'Nova Página Analisada',
      url: url.trim() || 'https://exemplo.com.br',
      rawHtml: rawHtml.trim(),
      mode,
      goal,
      industry: industry.trim() || 'Digital',
    });
    setShowAuditForm(false);
  };

  const scoreMeta = getScoreMeta(audit.auditScore);
  const ringRadius = 54;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (Math.max(0, Math.min(100, audit.auditScore)) / 100) * ringCircumference;

  const chartStats = useMemo(() => {
    const series = ga4.dailySeries;
    const maxSessions = Math.max(...series.map((d) => d.sessions), 1);
    const maxConversions = Math.max(...series.map((d) => d.conversions), 1);
    return { series, maxSessions, maxConversions };
  }, [ga4.dailySeries]);

  const activePoint = hoveredDay !== null ? chartStats.series[hoveredDay] : null;

  return (
    <section className="tr-view" aria-labelledby="analisar-heading">
      <div className="tr-view-intro">
        <div className="tr-view-title-group">
          <div className="tr-pillar-badge">
            <span className="tr-pillar-icon-wrap">
              <IconAnalisar size={22} />
            </span>
            <span className="tr-pillar-eyebrow">Pilar 1 · Diagnóstico &amp; Dados</span>
          </div>
          <h1 id="analisar-heading" className="tr-view-title">
            Analisar página, funil e lacunas de mensuração
          </h1>
          <p className="tr-view-subtitle">
            Explore cenários reais prontos ou audite qualquer página para descobrir onde sua
            conversão escapa antes de priorizar hipóteses.
          </p>
        </div>

        <div className="tr-view-actions">
          <button
            type="button"
            className="tr-btn tr-btn-ghost"
            onClick={showAuditForm ? () => setShowAuditForm(false) : openEditorForNew}
          >
            <IconGlobe size={16} />
            {showAuditForm ? 'Fechar auditoria' : 'Auditar nova URL'}
          </button>
          <button
            type="button"
            className="tr-btn tr-btn-primary"
            onClick={() => onSaveProject()}
            disabled={isSavingProject}
          >
            <IconSave size={16} />
            {isSavingProject
              ? 'Salvando...'
              : activeProject.isDemo
                ? 'Salvar projeto'
                : 'Atualizar projeto'}
          </button>
        </div>
      </div>

      {/* Seletor de cenários demo + projetos salvos */}
      <div className="tr-selector-bar" role="region" aria-label="Projetos e cenários de demonstração">
        <div className="tr-selector-group">
          <span className="tr-selector-label">Cenários prontos</span>
          <div className="tr-pill-row">
            {demoScenarios.map((sc) => {
              const selected = activeProject.id === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  className={`tr-scenario-pill ${selected ? 'is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => onSelectProject(sc.id, true)}
                >
                  <strong>{sc.shortLabel}</strong>
                  <span>{sc.segmentTag}</span>
                </button>
              );
            })}
          </div>
        </div>

        {savedProjects.length > 0 ? (
          <div className="tr-selector-group">
            <span className="tr-selector-label">Seus projetos salvos</span>
            <div className="tr-pill-row">
              {savedProjects.map((proj) => {
                const selected = activeProject.id === proj.id;
                return (
                  <button
                    key={proj.id}
                    type="button"
                    className={`tr-scenario-pill is-saved ${selected ? 'is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => onSelectProject(proj.id, false)}
                  >
                    <strong>{proj.name}</strong>
                    <span>Score {proj.auditScore}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Formulário expansível de auditoria real de URL ou HTML */}
      {showAuditForm ? (
        <form className="tr-card tr-audit-form" onSubmit={handleSubmitAudit}>
          <div className="tr-card-header">
            <div>
              <h2 className="tr-card-title">Nova auditoria de página</h2>
              <p className="tr-card-desc">
                Informe a URL pública ou cole o código HTML completo para gerar diagnóstico de
                experiência, copy, formulários e rastreamento.
              </p>
            </div>
            <div className="tr-tabs" role="tablist" aria-label="Modo de auditoria">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'url'}
                className={`tr-tab ${mode === 'url' ? 'is-active' : ''}`}
                onClick={() => setMode('url')}
              >
                URL ao vivo
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'html'}
                className={`tr-tab ${mode === 'html' ? 'is-active' : ''}`}
                onClick={() => setMode('html')}
              >
                HTML colado
              </button>
            </div>
          </div>

          <div className="tr-form-grid">
            <div className="tr-field">
              <label htmlFor="audit-name" className="tr-label">
                Nome do projeto
              </label>
              <input
                id="audit-name"
                type="text"
                className="tr-input"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Landing Black Friday"
                required
              />
            </div>

            <div className="tr-field">
              <label htmlFor="audit-url" className="tr-label">
                URL da página
              </label>
              <input
                id="audit-url"
                type="url"
                className="tr-input"
                maxLength={2048}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://suaempresa.com.br/pagina"
                required={mode === 'url'}
              />
            </div>

            <div className="tr-field">
              <label htmlFor="audit-goal" className="tr-label">
                Objetivo principal
              </label>
              <select
                id="audit-goal"
                className="tr-select"
                value={goal}
                onChange={(e) => setGoal(e.target.value as BusinessGoal)}
              >
                {(Object.keys(GOAL_LABELS) as BusinessGoal[]).map((g) => (
                  <option key={g} value={g}>
                    {GOAL_LABELS[g]}
                  </option>
                ))}
              </select>
            </div>

            <div className="tr-field">
              <label htmlFor="audit-industry" className="tr-label">
                Segmento
              </label>
              <input
                id="audit-industry"
                type="text"
                className="tr-input"
                maxLength={80}
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="Ex.: SaaS B2B, Varejo, Educação"
              />
            </div>

          </div>

          <div
            className={`tr-int-form-note${hasLiveGa4 ? ' is-live' : ''}`}
            role="note"
          >
            {hasLiveGa4 ? (
              <>
                <IntegrationSourceBadge mode="ga4_live" compact />
                <span>
                  Visitantes e taxa de conversão serão sincronizados automaticamente da propriedade
                  GA4 conectada após a auditoria.
                </span>
              </>
            ) : (
              <>
                <span>
                  <strong>Dados vindos da integração:</strong> visitantes, conversão base e ticket
                  médio são carregados automaticamente do <strong>Google Analytics 4</strong> (sem
                  digitação manual).
                </span>
                <button
                  type="button"
                  className="tr-btn tr-btn-ghost tr-btn-sm"
                  onClick={onOpenIntegrations}
                >
                  Conectar GA4
                </button>
              </>
            )}
          </div>

          {mode === 'html' ? (
            <div className="tr-field tr-mt-4">
              <label htmlFor="audit-raw-html" className="tr-label">
                Código HTML da página
              </label>
              <textarea
                id="audit-raw-html"
                className="tr-textarea"
                rows={6}
                value={rawHtml}
                onChange={(e) => setRawHtml(e.target.value)}
                placeholder="Cole aqui o HTML renderizado da página para análise sem precisar de acesso público..."
                required
              />
            </div>
          ) : null}

          <div className="tr-form-footer">
            <span className="tr-muted-sm">
              O diagnóstico inspeciona títulos, CTAs, formulários, provas sociais e sinais de
              mensuração.
            </span>
            <div className="tr-inline-actions">
              <button
                type="button"
                className="tr-btn tr-btn-ghost"
                onClick={() => setShowAuditForm(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="tr-btn tr-btn-primary" disabled={isAuditing}>
                {isAuditing ? 'Analisando página...' : 'Executar auditoria'}
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {/* Resumo do projeto ativo + Health Score */}
      <div className="tr-grid-hero">
        <article className="tr-card tr-project-hero">
          <div className="tr-project-meta-row">
            <span className={`tr-badge ${activeProject.isDemo ? 'tr-badge-gold' : 'tr-badge-green'}`}>
              {activeProject.isDemo ? 'Cenário de demonstração' : 'Projeto auditado'}
            </span>
            <span className="tr-badge tr-badge-navy">{activeProject.industry}</span>
            <IntegrationSourceBadge mode={effectiveMode} compact />
          </div>

          <h2 className="tr-project-name">{activeProject.name}</h2>
          <p className="tr-project-url">
            <IconGlobe size={15} />
            <a href={activeProject.url} target="_blank" rel="noopener noreferrer">
              {activeProject.url}
            </a>
          </p>
          <p className="tr-body-text">{audit.auditSummary}</p>

          <dl className="tr-inline-specs">
            <div>
              <dt>Objetivo</dt>
              <dd>{GOAL_LABELS[activeProject.goal]}</dd>
            </div>
            <div>
              <dt>Tráfego mensal</dt>
              <dd>
                {effectiveMode === 'integration_required' || displayMonthlyVisitors <= 0
                  ? 'Via GA4'
                  : `${displayMonthlyVisitors.toLocaleString('pt-BR')} vis.`}
              </dd>
            </div>
            <div>
              <dt>Ticket médio</dt>
              <dd>
                {effectiveMode === 'integration_required' || activeProject.avgOrderValue <= 0
                  ? 'Via GA4 Ecommerce'
                  : formatCurrencyBRL(activeProject.avgOrderValue)}
              </dd>
            </div>
            <div>
              <dt>Palavras na página</dt>
              <dd>{audit.wordCount.toLocaleString('pt-BR')}</dd>
            </div>
          </dl>

          <div className="tr-project-hero-actions">
            <button type="button" className="tr-btn tr-btn-gold" onClick={onGoToHipotetizar}>
              <span>Ir para Hipotetizar</span>
              <IconArrowRight size={16} />
            </button>
            <button type="button" className="tr-btn tr-btn-ghost" onClick={openEditorForCurrent}>
              Editar página
            </button>
            {hasLiveGa4 ? (
              <button
                type="button"
                className="tr-btn tr-btn-ghost"
                onClick={() => onRefreshGa4()}
                disabled={isRefreshingGa4}
              >
                <IconRefresh size={15} />
                {isRefreshingGa4 ? 'Atualizando GA4...' : 'Sincronizar GA4'}
              </button>
            ) : (
              <button type="button" className="tr-btn tr-btn-ghost" onClick={onOpenIntegrations}>
                Conectar GA4 real
              </button>
            )}
            {!activeProject.isDemo ? (
              <button
                type="button"
                className="tr-btn tr-btn-danger"
                onClick={() => onDeleteProject(activeProject.id)}
              >
                <IconTrash size={15} />
                Excluir
              </button>
            ) : null}
          </div>
        </article>

        <article className="tr-card tr-score-card" aria-label={`Saúde da página: ${audit.auditScore} de 100`}>
          <div className="tr-score-ring-wrap">
            <svg width="136" height="136" viewBox="0 0 136 136" role="img" aria-label={`${audit.auditScore} pontos de 100`}>
              <circle
                cx="68"
                cy="68"
                r={ringRadius}
                fill="none"
                stroke="#E8EDF2"
                strokeWidth="12"
              />
              <circle
                cx="68"
                cy="68"
                r={ringRadius}
                fill="none"
                stroke={scoreMeta.color}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                transform="rotate(-90 68 68)"
                style={{ transition: 'stroke-dashoffset 0.5s ease' }}
              />
              <text
                x="68"
                y="65"
                textAnchor="middle"
                fill="#082137"
                fontSize="32"
                fontWeight="700"
              >
                {audit.auditScore}
              </text>
              <text
                x="68"
                y="86"
                textAnchor="middle"
                fill="#516273"
                fontSize="12"
                fontWeight="500"
              >
                de 100
              </text>
            </svg>
          </div>
          <span className={`tr-badge ${scoreMeta.className}`}>{scoreMeta.label}</span>
          <h3 className="tr-score-title">Saúde de conversão</h3>
          <p className="tr-muted-sm">
            {audit.findings.length} diagnóstico{audit.findings.length === 1 ? '' : 's'} levantado
            {audit.findings.length === 1 ? '' : 's'}
            {effectiveMode === 'integration_required'
              ? ' · conecte o GA4 para auditar lacunas.'
              : ` · ${ga4.missingKeyGaps.length} lacuna${ga4.missingKeyGaps.length === 1 ? '' : 's'} de rastreamento.`}
          </p>
        </article>
      </div>

      {effectiveMode === 'integration_required' ? (
        <>
          <IntegrationRequiredCard
            title="Conecte o Google Analytics 4 para carregar telemetria e funil"
            description="Sessões, usuários, taxa de conversão, tendência diária, funil por etapa e lacunas de mensuração vêm diretamente da sua propriedade GA4. Nenhum número é digitado manualmente ou estimado."
            integrationLabel="Google Analytics 4"
            signals={[
              'Sessões & usuários',
              'Taxa de conversão',
              'Tendência de 14 dias',
              'Funil por etapa',
              'Eventos ativos e lacunas',
            ]}
            onConnect={onOpenIntegrations}
          />

          <article className="tr-card">
            <div className="tr-card-header">
              <div>
                <h2 className="tr-card-title">Diagnósticos da auditoria técnica</h2>
                <p className="tr-card-desc">
                  Achados reais da inspeção da página, priorizados por severidade para apoiar
                  hipóteses de alto impacto.
                </p>
              </div>
              <button
                type="button"
                className="tr-btn tr-btn-ghost tr-btn-sm"
                onClick={onGoToHipotetizar}
              >
                Gerar especificações de eventos
                <IconArrowRight size={15} />
              </button>
            </div>

            {audit.findings.length === 0 ? (
              <p className="tr-muted-sm">
                Nenhum achado crítico adicional encontrado nesta inspeção da página.
              </p>
            ) : (
              <ul className="tr-findings-list">
                {audit.findings.map((finding) => (
                  <li key={finding.id} className="tr-finding-item">
                    <div className="tr-finding-head">
                      <span
                        className={`tr-badge ${
                          finding.severity === 'alta'
                            ? 'tr-badge-alert'
                            : finding.severity === 'media'
                              ? 'tr-badge-gold'
                              : 'tr-badge-blue'
                        }`}
                      >
                        {SEVERITY_LABELS[finding.severity]}
                      </span>
                      <span className="tr-badge tr-badge-muted">
                        {CATEGORY_LABELS[finding.category]}
                      </span>
                    </div>
                    <strong className="tr-finding-title">{finding.title}</strong>
                    <p className="tr-finding-desc">{finding.description}</p>
                  </li>
                ))}
              </ul>
            )}

            <div className="tr-audit-footnote">
              <span>
                <strong>{audit.ctas.length}</strong> CTAs identificados
              </span>
              <span>
                <strong>{audit.forms.length}</strong> formulário
                {audit.forms.length === 1 ? '' : 's'}
              </span>
              <span>
                <strong>{audit.detectedTrackers.length}</strong> rastreador
                {audit.detectedTrackers.length === 1 ? '' : 'es'} detectado
                {audit.detectedTrackers.length === 1 ? '' : 's'}
              </span>
            </div>

            {audit.detectedTrackers.length > 0 ? (
              <div className="tr-inline-badges tr-mt-3" aria-label="Rastreadores detectados no HTML">
                {audit.detectedTrackers.map((tracker) => (
                  <span key={tracker} className="tr-badge tr-badge-info">
                    {tracker}
                  </span>
                ))}
              </div>
            ) : null}
          </article>
        </>
      ) : (
        <>
          <div className="tr-int-section-bar">
            <h2 className="tr-card-title">Telemetria &amp; funil do período</h2>
            <IntegrationSourceBadge
              mode={effectiveMode}
              onConnectGa4={onOpenIntegrations}
            />
          </div>

          {/* KPIs GA4 */}
          <div className="tr-kpi-grid" role="region" aria-label="Indicadores principais do período">
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">
                Sessões ({ga4.dateRangeLabel.split(' ')[0]} {ga4.dateRangeLabel.split(' ')[1]})
              </span>
              <strong className="tr-kpi-value">{ga4.sessions.toLocaleString('pt-BR')}</strong>
              <span className="tr-kpi-meta">{ga4.users.toLocaleString('pt-BR')} usuários únicos</span>
            </div>
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Taxa de conversão</span>
              <strong className="tr-kpi-value">
                {ga4.conversionRate.toFixed(2).replace('.', ',')}%
              </strong>
              <span className="tr-kpi-meta">
                {ga4.conversions.toLocaleString('pt-BR')} conversões no período
              </span>
            </div>
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Taxa de engajamento</span>
              <strong className="tr-kpi-value">
                {ga4.engagementRate.toFixed(1).replace('.', ',')}%
              </strong>
              <span className="tr-kpi-meta">
                Rejeição de {ga4.bounceRate.toFixed(1).replace('.', ',')}%
              </span>
            </div>
            <div className="tr-kpi-card">
              <span className="tr-kpi-label">Tempo médio engajado</span>
              <strong className="tr-kpi-value">{formatDuration(ga4.avgEngagementSeconds)}</strong>
              <span className="tr-kpi-meta">Caminho {ga4.pagePath}</span>
            </div>
          </div>

          {ga4.note ? (
            <div className="tr-note-banner" role="note">
              <IconAlert size={16} />
              <span>{ga4.note}</span>
            </div>
          ) : null}

          {/* Gráfico de tendência 14 dias + Funil de conversão */}
          <div className="tr-grid-2">
            <article className="tr-card">
              <div className="tr-card-header">
                <div>
                  <h2 className="tr-card-title">Tendência diária (14 dias)</h2>
                  <p className="tr-card-desc">
                    Sessões diárias (barras azuis) e conversões (linha verde).
                  </p>
                </div>
                <div className="tr-legend">
                  <span className="tr-legend-item">
                    <i style={{ background: 'var(--tr-blue)' }} /> Sessões
                  </span>
                  <span className="tr-legend-item">
                    <i style={{ background: 'var(--tr-green)' }} /> Conversões
                  </span>
                </div>
              </div>

              <div className="tr-chart-wrap">
                <svg
                  viewBox="0 0 600 220"
                  className="tr-trend-svg"
                  role="img"
                  aria-label="Gráfico de tendência de sessões e conversões nos últimos 14 dias"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const y = 20 + (1 - t) * 155;
                    return (
                      <g key={t}>
                        <line
                          x1="50"
                          y1={y}
                          x2="588"
                          y2={y}
                          stroke="#E8EDF2"
                          strokeWidth="1"
                        />
                        <text
                          x="44"
                          y={y + 4}
                          textAnchor="end"
                          fill="#516273"
                          fontSize="12"
                        >
                          {Math.round(chartStats.maxSessions * t)}
                        </text>
                      </g>
                    );
                  })}

                  {chartStats.series.map((pt, idx) => {
                    const step = 534 / Math.max(chartStats.series.length, 1);
                    const barW = Math.max(12, step * 0.56);
                    const x = 52 + idx * step + (step - barW) / 2;
                    const h = Math.max(4, (pt.sessions / chartStats.maxSessions) * 155);
                    const y = 175 - h;
                    const isActive = hoveredDay === idx;
                    const showDateLabel = (chartStats.series.length - 1 - idx) % 2 === 0;
                    return (
                      <g
                        key={pt.date}
                        onMouseEnter={() => setHoveredDay(idx)}
                        onMouseLeave={() => setHoveredDay(null)}
                        onClick={() => setHoveredDay(idx)}
                        style={{ cursor: 'pointer' }}
                      >
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx="4"
                          fill={isActive ? '#FFB511' : '#1565AA'}
                          opacity={isActive ? 1 : 0.85}
                        />
                        {showDateLabel ? (
                          <text
                            x={x + barW / 2}
                            y="200"
                            textAnchor="middle"
                            fill="#516273"
                            fontSize="12"
                          >
                            {pt.date}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}

                  <polyline
                    fill="none"
                    stroke="#2D6237"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chartStats.series
                      .map((pt, idx) => {
                        const step = 534 / Math.max(chartStats.series.length, 1);
                        const cx = 52 + idx * step + step / 2;
                        const cy = 175 - (pt.conversions / chartStats.maxConversions) * 130;
                        return `${cx},${cy}`;
                      })
                      .join(' ')}
                  />

                  {chartStats.series.map((pt, idx) => {
                    const step = 534 / Math.max(chartStats.series.length, 1);
                    const cx = 52 + idx * step + step / 2;
                    const cy = 175 - (pt.conversions / chartStats.maxConversions) * 130;
                    return (
                      <circle
                        key={`c-${pt.date}`}
                        cx={cx}
                        cy={cy}
                        r={hoveredDay === idx ? 5 : 3.2}
                        fill="#FFFFFF"
                        stroke="#2D6237"
                        strokeWidth="2.2"
                      />
                    );
                  })}
                </svg>

                <div className="tr-chart-readout" aria-live="polite">
                  {activePoint ? (
                    <>
                      <strong>{activePoint.date}</strong> ·{' '}
                      {activePoint.sessions.toLocaleString('pt-BR')} sessões ·{' '}
                      {activePoint.conversions} conversões ·{' '}
                      {activePoint.engagementRate.toFixed(1).replace('.', ',')}% engajamento
                    </>
                  ) : (
                    <span>Passe o cursor ou toque em um dia para ver o detalhamento exato.</span>
                  )}
                </div>
              </div>
            </article>

            <article className="tr-card">
              <div className="tr-card-header">
                <div>
                  <h2 className="tr-card-title">Funil de conversão e quedas</h2>
                  <p className="tr-card-desc">
                    Proporção de usuários que avançam em cada etapa monitorada.
                  </p>
                </div>
              </div>

              <div className="tr-funnel-list">
                {ga4.funnel.map((step, index) => (
                  <div key={step.eventName} className="tr-funnel-row">
                    <div className="tr-funnel-top">
                      <div>
                        <span className="tr-funnel-step-num">{index + 1}</span>
                        <strong className="tr-funnel-step-name">{step.step}</strong>
                        <code className="tr-inline-code">{step.eventName}</code>
                      </div>
                      <div className="tr-funnel-metrics">
                        <strong>{step.users.toLocaleString('pt-BR')}</strong>
                        <span className="tr-muted-sm">
                          ({step.rateFromStart.toFixed(1).replace('.', ',')}%)
                        </span>
                      </div>
                    </div>
                    <div className="tr-bar-track" aria-hidden="true">
                      <div
                        className="tr-bar-fill"
                        style={{
                          width: `${Math.max(4, Math.min(100, step.rateFromStart))}%`,
                          background:
                            index === ga4.funnel.length - 1 ? 'var(--tr-green)' : 'var(--tr-blue)',
                        }}
                      />
                    </div>
                    {index > 0 ? (
                      <p className="tr-funnel-drop">
                        Queda nesta passagem:{' '}
                        <strong className={step.dropOffPct >= 60 ? 'tr-text-alert' : ''}>
                          -{step.dropOffPct.toFixed(1).replace('.', ',')}%
                        </strong>
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </article>
          </div>

          {/* Eventos detectados vs. Lacunas */}
          <div className="tr-grid-2">
            <article className="tr-card">
              <div className="tr-card-header">
                <div>
                  <h2 className="tr-card-title">Eventos já detectados vs. lacunas</h2>
                  <p className="tr-card-desc">
                    Compare o que já é coletado com os sinais críticos que faltam para otimizar o
                    funil.
                  </p>
                </div>
              </div>

              <div className="tr-split-columns">
                <div>
                  <h3 className="tr-mini-heading">
                    <IconCheck size={15} className="tr-text-green" /> Detectados agora
                  </h3>
                  <ul className="tr-plain-list">
                    {ga4.existingEvents.map((ev) => (
                      <li key={ev.eventName} className="tr-list-row">
                        <div>
                          <code className="tr-inline-code">{ev.eventName}</code>
                          {ev.isKeyEvent ? (
                            <span className="tr-badge tr-badge-green">Chave</span>
                          ) : null}
                        </div>
                        <span className="tr-muted-sm">
                          {ev.count.toLocaleString('pt-BR')} disp.
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="tr-mini-heading">
                    <IconAlert size={15} className="tr-text-alert" /> Lacunas recomendadas
                  </h3>
                  {ga4.missingKeyGaps.length === 0 ? (
                    <p className="tr-muted-sm">Nenhuma lacuna crítica detectada neste momento.</p>
                  ) : (
                    <ul className="tr-plain-list">
                      {ga4.missingKeyGaps.map((gap) => (
                        <li key={gap} className="tr-list-row">
                          <code className="tr-inline-code is-gap">{gap}</code>
                          <span className="tr-badge tr-badge-gold">Falta medir</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    className="tr-btn tr-btn-ghost tr-mt-3"
                    onClick={onGoToHipotetizar}
                  >
                    Gerar especificações de eventos
                    <IconArrowRight size={15} />
                  </button>
                </div>
              </div>
            </article>

            <article className="tr-card">
              <div className="tr-card-header">
                <div>
                  <h2 className="tr-card-title">Diagnósticos da auditoria</h2>
                  <p className="tr-card-desc">
                    Achados priorizados por severidade para apoiar hipóteses de alto impacto.
                  </p>
                </div>
              </div>

              <ul className="tr-findings-list">
                {audit.findings.map((finding) => (
                  <li key={finding.id} className="tr-finding-item">
                    <div className="tr-finding-head">
                      <span
                        className={`tr-badge ${
                          finding.severity === 'alta'
                            ? 'tr-badge-alert'
                            : finding.severity === 'media'
                              ? 'tr-badge-gold'
                              : 'tr-badge-blue'
                        }`}
                      >
                        {SEVERITY_LABELS[finding.severity]}
                      </span>
                      <span className="tr-badge tr-badge-muted">
                        {CATEGORY_LABELS[finding.category]}
                      </span>
                    </div>
                    <strong className="tr-finding-title">{finding.title}</strong>
                    <p className="tr-finding-desc">{finding.description}</p>
                  </li>
                ))}
              </ul>

              <div className="tr-audit-footnote">
                <span>
                  <strong>{audit.ctas.length}</strong> CTAs identificados
                </span>
                <span>
                  <strong>{audit.forms.length}</strong> formulário
                  {audit.forms.length === 1 ? '' : 's'}
                </span>
                <span>
                  <strong>{audit.detectedTrackers.length}</strong> rastreador
                  {audit.detectedTrackers.length === 1 ? '' : 'es'} ativo
                  {audit.detectedTrackers.length === 1 ? '' : 's'}
                </span>
              </div>
            </article>
          </div>
        </>
      )}

      {onMeasureCwv && onChangeCwvStrategy ? (
        <ErrorBoundary compact sectionName="Core Web Vitals">
          <Suspense
            fallback={
              <div className="tr-card tr-loading-card" role="status">
                Carregando diagnóstico de Core Web Vitals...
              </div>
            }
          >
            <PageSpeedCwvCard
              url={audit.url || activeProject.url}
              cwv={cwvResult}
              isLoading={isMeasuringCwv}
              error={cwvError}
              strategy={cwvStrategy}
              onChangeStrategy={onChangeCwvStrategy}
              onMeasure={() => onMeasureCwv(cwvStrategy)}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}

      {effectiveMode === 'integration_required' ? (
        <IntegrationRequiredCard
          compact
          title="Auditoria de taxonomia aguardando GA4"
          description="A auditoria de taxonomia compara o plano de eventos do projeto com os eventos reais recebidos na sua propriedade GA4. Conecte a integração para medir maturidade, cobertura e higiene snake_case."
          integrationLabel="Google Analytics 4"
          signals={['Cobertura por etapa', 'Higiene snake_case', 'Eventos fora do plano']}
          onConnect={onOpenIntegrations}
        />
      ) : taxonomy ? (
        <TaxonomyAuditCard
          taxonomy={taxonomy}
          onImportEvent={onImportUndocumentedEvent}
          onOpenGtmExport={onOpenGtmExport}
          onGoToHipotetizar={onGoToHipotetizar}
        />
      ) : null}

      {onCompareUrls ? (
        <ErrorBoundary compact sectionName="Comparador de Concorrentes">
          <Suspense
            fallback={
              <div className="tr-card tr-loading-card" role="status">
                Carregando comparativo competitivo...
              </div>
            }
          >
            <CompetitorComparePanel
              project={activeProject}
              primaryAudit={audit}
              onCompare={onCompareUrls}
              onPromoteGapToExperiment={onPromoteGapToExperiment ?? (() => {})}
              onNotify={onNotify ?? (() => {})}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </section>
  );
}
