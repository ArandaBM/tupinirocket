import { useEffect, useMemo, useState } from 'react';
import {
  EXPERIMENT_STATUS_LABELS,
  FUNNEL_STAGE_LABELS,
  GOAL_LABELS,
  PRIORITY_LABELS,
  type BusinessGoal,
  type EventPriority,
  type ExperimentStatus,
  type FunnelStage,
  type TrackingEventStatus,
} from '../types/growth';
import type { SharedReportPayload, SharedReportRecord } from '../types/pack6';
import { getSharedReportBySlug } from '../lib/pack6Firestore';
import {
  IconAlert,
  IconArrowRight,
  IconCrescer,
  IconGlobe,
} from './BrandIcons';
import '../styles/pack6.css';

export interface SharedReportViewProps {
  slug?: string;
  initialPayload?: SharedReportPayload | null;
  onExitToApp: () => void;
}

const EVENT_STATUS_LABELS: Record<TrackingEventStatus, string> = {
  proposed: 'Proposto',
  approved: 'Aprovado',
  implemented: 'Implementado',
};

const MAX_COLLAPSED_EVENTS = 12;

function formatBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

function formatPct(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(decimals).replace('.', ',')}%`;
}

function toTimestamp(value: string | number | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const asNum = Number(value);
    if (Number.isFinite(asNum) && value.trim() !== '') return asNum;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function formatPtDate(value: string | number | undefined): string {
  const ts = toTimestamp(value);
  if (!ts) return 'Data não informada';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function formatShortDate(value: string | number | undefined): string {
  const ts = toTimestamp(value);
  if (!ts) return 'Marco';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatSignedDelta(delta: number, suffix: string, decimals = 0): string {
  const fixed = Number(delta.toFixed(decimals));
  const absFormatted =
    decimals > 0
      ? Math.abs(fixed).toFixed(decimals).replace('.', ',')
      : String(Math.abs(Math.round(fixed)));
  if (fixed > 0) return `+${absFormatted} ${suffix}`;
  if (fixed < 0) return `-${absFormatted} ${suffix}`;
  return `${absFormatted} ${suffix}`;
}

export function SharedReportView({
  slug,
  initialPayload,
  onExitToApp,
}: SharedReportViewProps) {
  const [payload, setPayload] = useState<SharedReportPayload | null>(
    initialPayload ?? null
  );
  const [recordMeta, setRecordMeta] = useState<SharedReportRecord | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(
    !initialPayload && Boolean(slug)
  );
  const [hasError, setHasError] = useState<boolean>(false);
  const [showAllEvents, setShowAllEvents] = useState<boolean>(false);

  useEffect(() => {
    if (initialPayload) {
      setPayload(initialPayload);
      setRecordMeta(null);
      setIsLoading(false);
      setHasError(false);
      return;
    }

    if (!slug || !slug.trim()) {
      setPayload(null);
      setRecordMeta(null);
      setIsLoading(false);
      setHasError(true);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setHasError(false);

    getSharedReportBySlug(slug.trim())
      .then((res) => {
        if (cancelled) return;
        if (!res || !res.payload) {
          setPayload(null);
          setRecordMeta(null);
          setHasError(true);
          return;
        }
        setRecordMeta(res.record);
        setPayload(res.payload);
        setHasError(false);
      })
      .catch(() => {
        if (cancelled) return;
        setPayload(null);
        setRecordMeta(null);
        setHasError(true);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug, initialPayload]);

  const computed = useMemo(() => {
    if (!payload) return null;

    const currentRevenue =
      payload.simulation.visitors *
      (payload.simulation.baseRate / 100) *
      payload.simulation.ticket;
    const projectedRate =
      payload.simulation.baseRate * (1 + payload.simulation.liftPct / 100);
    const projectedRevenue = Math.max(
      currentRevenue + payload.kpis.incrementalMonthly,
      payload.simulation.visitors *
        (projectedRate / 100) *
        payload.simulation.ticket
    );
    const currentBarPct = Math.max(
      8,
      Math.min(100, Math.round((currentRevenue / Math.max(projectedRevenue, 1)) * 100))
    );

    const orderedSnapshots = [...(payload.snapshots ?? [])].sort(
      (a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt)
    );
    const firstSnap = orderedSnapshots[0];
    const lastSnap = orderedSnapshots[orderedSnapshots.length - 1];

    const rankedExperiments = [...(payload.experiments ?? [])].sort(
      (a, b) => b.iceScore - a.iceScore
    );

    const events = payload.events ?? [];
    const visibleEvents =
      showAllEvents || events.length <= MAX_COLLAPSED_EVENTS
        ? events
        : events.slice(0, MAX_COLLAPSED_EVENTS);

    return {
      currentRevenue,
      projectedRate,
      projectedRevenue,
      currentBarPct,
      orderedSnapshots,
      firstSnap,
      lastSnap,
      rankedExperiments,
      events,
      visibleEvents,
    };
  }, [payload, showAllEvents]);

  if (isLoading) {
    return (
      <div className="tr-shared-shell">
        <header className="tr-shared-topbar">
          <div className="tr-shared-topbar-inner">
            <span className="tr-badge tr-badge-gold">Estudo de Caso Somente Leitura</span>
            <button
              type="button"
              className="tr-btn tr-btn-gold tr-btn-sm"
              onClick={onExitToApp}
            >
              <span>Abrir plataforma TupiniRocket</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        </header>

        <main className="tr-shared-main">
          <div className="tr-card tr-shared-state-card" role="status" aria-live="polite">
            <span className="tr-badge tr-badge-blue">Carregando estudo de caso</span>
            <h1>Buscando relatório público TupiniRocket...</h1>
            <p className="tr-muted-sm">
              Estamos preparando os indicadores executivos, projeções e planos de mensuração.
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (hasError || !payload || !computed) {
    return (
      <div className="tr-shared-shell">
        <header className="tr-shared-topbar">
          <div className="tr-shared-topbar-inner">
            <span className="tr-badge tr-badge-navy">TupiniRocket</span>
            <button
              type="button"
              className="tr-btn tr-btn-gold tr-btn-sm"
              onClick={onExitToApp}
            >
              <span>Abrir plataforma TupiniRocket</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        </header>

        <main className="tr-shared-main">
          <article className="tr-card tr-shared-state-card" role="alert">
            <div className="tr-shared-state-icon">
              <IconAlert size={24} />
            </div>
            <span className="tr-badge tr-badge-alert">Link inválido ou revogado</span>
            <h1>Este estudo de caso não está mais disponível</h1>
            <p className="tr-muted-sm">
              O link compartilhado pode ter sido revogado pela equipe responsável ou o código
              informado não corresponde a uma publicação ativa.
            </p>
            <div className="tr-shared-state-actions">
              <button type="button" className="tr-btn tr-btn-gold" onClick={onExitToApp}>
                <span>Abrir plataforma TupiniRocket</span>
                <IconArrowRight size={16} />
              </button>
            </div>
          </article>
        </main>
      </div>
    );
  }

  const displayTitle =
    recordMeta?.title && recordMeta.title.trim().length > 0
      ? recordMeta.title
      : payload.project.name;

  const isLocalPreview = Boolean(initialPayload && !slug);

  return (
    <div className="tr-shared-shell">
      <header className="tr-shared-topbar">
        <div className="tr-shared-topbar-inner">
          <div className="tr-inline-badges">
            <span className="tr-badge tr-badge-gold">Estudo de Caso Somente Leitura</span>
            {isLocalPreview && (
              <span className="tr-badge tr-badge-muted">Pré-visualização local</span>
            )}
          </div>
          <button
            type="button"
            className="tr-btn tr-btn-gold tr-btn-sm"
            onClick={onExitToApp}
          >
            <span>Abrir plataforma TupiniRocket</span>
            <IconArrowRight size={14} />
          </button>
        </div>
      </header>

      <main className="tr-shared-main">
        <article
          className="tr-shared-sheet"
          aria-label={`Estudo de caso público de ${payload.project.name}`}
        >
          {/* Capa Marinho Editorial */}
          <header className="tr-shared-cover">
            <div className="tr-shared-cover-top">
              <div className="tr-shared-logo-wrap">
                <img
                  src="/brand/logos/logo-horizontal-escuro.svg"
                  alt="TupiniRocket"
                  width={220}
                  height={58}
                  className="tr-shared-logo"
                />
              </div>
              <div className="tr-shared-cover-badges">
                <span className="tr-badge tr-badge-gold">
                  Estudo de Caso Somente Leitura
                </span>
                <span className="tr-badge tr-badge-green">
                  Saúde da Página: {Math.round(payload.project.auditScore)}/100
                </span>
              </div>
            </div>

            <div className="tr-shared-accent-line" aria-hidden="true" />

            <div className="tr-shared-cover-heading">
              <p className="tr-shared-eyebrow">FROM DATA TO GROWTH</p>
              <h1 className="tr-shared-title">{displayTitle}</h1>
              {displayTitle !== payload.project.name && (
                <p className="tr-shared-project-sub">Projeto: {payload.project.name}</p>
              )}
              <p className="tr-shared-cover-summary">{payload.project.auditSummary}</p>
            </div>

            <dl className="tr-shared-meta-grid">
              <div className="tr-shared-meta-item">
                <dt>URL analisada</dt>
                <dd className="tr-shared-url">
                  <IconGlobe size={14} />
                  <span>{payload.project.url}</span>
                </dd>
              </div>
              <div className="tr-shared-meta-item">
                <dt>Objetivo principal</dt>
                <dd>
                  {GOAL_LABELS[payload.project.goal as BusinessGoal] ??
                    payload.project.goal}
                </dd>
              </div>
              <div className="tr-shared-meta-item">
                <dt>Segmento</dt>
                <dd>{payload.project.industry || 'Digital'}</dd>
              </div>
              <div className="tr-shared-meta-item">
                <dt>Data de emissão</dt>
                <dd>{formatPtDate(payload.exportedAt)}</dd>
              </div>
            </dl>
          </header>

          <div className="tr-shared-content">
            {/* 4 KPI Cards Executivos */}
            <section className="tr-shared-section" aria-label="Indicadores executivos">
              <div className="tr-shared-section-head">
                <h2>1. Indicadores Executivos</h2>
                <span className="tr-shared-section-tag">Visão consolidada</span>
              </div>

              <div className="tr-shared-kpi-grid">
                <div className="tr-shared-kpi-card">
                  <span className="tr-shared-kpi-label">Sessões analisadas</span>
                  <strong className="tr-shared-kpi-value">
                    {payload.kpis.sessions.toLocaleString('pt-BR')}
                  </strong>
                  <span className="tr-shared-kpi-sub">
                    Engajamento de {formatPct(payload.kpis.engagementRate, 1)}
                  </span>
                </div>

                <div className="tr-shared-kpi-card">
                  <span className="tr-shared-kpi-label">Conversão atual</span>
                  <strong className="tr-shared-kpi-value">
                    {formatPct(payload.kpis.conversionRate)}
                  </strong>
                  <span className="tr-shared-kpi-sub">
                    Saúde da Página {Math.round(payload.project.auditScore)}/100
                  </span>
                </div>

                <div className="tr-shared-kpi-card">
                  <span className="tr-shared-kpi-label">Maturidade GA4</span>
                  <strong className="tr-shared-kpi-value">
                    {Math.round(payload.kpis.maturityScore)}/100
                  </strong>
                  <span className="tr-shared-kpi-sub">
                    Cobertura do plano em {Math.round(payload.kpis.coveragePct)}%
                  </span>
                </div>

                <div className="tr-shared-kpi-card is-highlight">
                  <span className="tr-shared-kpi-label">Ganho anual projetado</span>
                  <strong className="tr-shared-kpi-value">
                    {formatBRL(payload.kpis.incrementalAnnual)}
                  </strong>
                  <span className="tr-shared-kpi-sub">
                    +{formatBRL(payload.kpis.incrementalMonthly)}/mês · Lift +{payload.simulation.liftPct}%
                  </span>
                </div>
              </div>
            </section>

            {/* Projeção Financeira */}
            <section className="tr-shared-section" aria-label="Projeção financeira">
              <div className="tr-shared-section-head">
                <h2>2. Projeção Financeira</h2>
                <span className="tr-shared-section-tag">
                  Cenário simulado +{payload.simulation.liftPct}% de lift
                </span>
              </div>

              <div className="tr-shared-sim-grid">
                <dl className="tr-shared-sim-metrics">
                  <div>
                    <dt>Tráfego mensal</dt>
                    <dd>{payload.simulation.visitors.toLocaleString('pt-BR')} visitantes</dd>
                  </div>
                  <div>
                    <dt>Conversão base → projetada</dt>
                    <dd>
                      {formatPct(payload.simulation.baseRate)} →{' '}
                      {formatPct(computed.projectedRate)}
                    </dd>
                  </div>
                  <div>
                    <dt>Ticket médio</dt>
                    <dd>{formatBRL(payload.simulation.ticket)}</dd>
                  </div>
                  <div>
                    <dt>Receita incremental mensal</dt>
                    <dd>+{formatBRL(payload.kpis.incrementalMonthly)}</dd>
                  </div>
                  <div>
                    <dt>Receita incremental anual</dt>
                    <dd>+{formatBRL(payload.kpis.incrementalAnnual)}</dd>
                  </div>
                </dl>

                <div className="tr-shared-sim-bars">
                  <div className="tr-shared-bar-row">
                    <div className="tr-shared-bar-meta">
                      <span>Cenário atual</span>
                      <strong>{formatBRL(computed.currentRevenue)} / mês</strong>
                    </div>
                    <div className="tr-shared-bar-track">
                      <div
                        className="tr-shared-bar-fill is-blue"
                        style={{ width: `${computed.currentBarPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="tr-shared-bar-row">
                    <div className="tr-shared-bar-meta">
                      <span>Cenário projetado (+{payload.simulation.liftPct}%)</span>
                      <strong className="tr-text-green">
                        {formatBRL(computed.projectedRevenue)} / mês
                      </strong>
                    </div>
                    <div className="tr-shared-bar-track">
                      <div
                        className="tr-shared-bar-fill is-green"
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Resumo da evolução dos snapshots */}
            {computed.orderedSnapshots.length > 0 && (
              <section
                className="tr-shared-section"
                aria-label="Evolução histórica dos snapshots"
              >
                <div className="tr-shared-section-head">
                  <h2>3. Evolução Histórica</h2>
                  <span className="tr-shared-section-tag">
                    {computed.orderedSnapshots.length} snapshot(s) registrado(s)
                  </span>
                </div>

                {computed.orderedSnapshots.length >= 2 &&
                  computed.firstSnap &&
                  computed.lastSnap && (
                    <div className="tr-shared-evo-deltas">
                      <span className="tr-badge tr-badge-blue">
                        <IconCrescer size={13} />
                        <span>
                          Saúde da Página{' '}
                          {formatSignedDelta(
                            computed.lastSnap.auditScore - computed.firstSnap.auditScore,
                            'pts'
                          )}
                        </span>
                      </span>
                      <span className="tr-badge tr-badge-green">
                        <IconCrescer size={13} />
                        <span>
                          Maturidade GA4{' '}
                          {formatSignedDelta(
                            computed.lastSnap.maturityScore -
                              computed.firstSnap.maturityScore,
                            'pts'
                          )}
                        </span>
                      </span>
                      <span className="tr-badge tr-badge-gold">
                        <span>
                          Conversão{' '}
                          {formatSignedDelta(
                            computed.lastSnap.conversionRate -
                              computed.firstSnap.conversionRate,
                            'p.p.',
                            2
                          )}
                        </span>
                      </span>
                    </div>
                  )}

                <div className="tr-table-wrap">
                  <table className="tr-table tr-table-responsive tr-shared-table">
                    <thead>
                      <tr>
                        <th>Marco</th>
                        <th>Data</th>
                        <th>Saúde</th>
                        <th>Maturidade GA4</th>
                        <th>Conversão</th>
                      </tr>
                    </thead>
                    <tbody>
                      {computed.orderedSnapshots.map((snap, idx) => (
                        <tr key={`${snap.label}-${idx}`}>
                          <td data-label="Marco">
                            <strong>{snap.label}</strong>
                          </td>
                          <td data-label="Data">{formatShortDate(snap.createdAt)}</td>
                          <td data-label="Saúde">
                            <strong>{Math.round(snap.auditScore)}</strong>/100
                          </td>
                          <td data-label="Maturidade GA4">
                            <strong>{Math.round(snap.maturityScore)}</strong>/100
                          </td>
                          <td data-label="Conversão">{formatPct(snap.conversionRate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Roadmap ICE */}
            <section className="tr-shared-section" aria-label="Roadmap ICE de experimentos">
              <div className="tr-shared-section-head">
                <h2>
                  {computed.orderedSnapshots.length > 0 ? '4.' : '3.'} Roadmap de Experimentos
                  (ICE)
                </h2>
                <span className="tr-shared-section-tag">
                  {computed.rankedExperiments.length} experimento(s)
                </span>
              </div>

              {computed.rankedExperiments.length === 0 ? (
                <p className="tr-muted-sm">Nenhum experimento registrado neste estudo de caso.</p>
              ) : (
                <div className="tr-table-wrap">
                  <table className="tr-table tr-table-responsive tr-shared-table">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Experimento</th>
                        <th>Status</th>
                        <th>Lift est.</th>
                        <th>ICE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {computed.rankedExperiments.map((exp, idx) => {
                        const statusLabel =
                          EXPERIMENT_STATUS_LABELS[exp.status as ExperimentStatus] ??
                          exp.status;
                        return (
                          <tr key={`${exp.title}-${idx}`}>
                            <td data-label="Rank">
                              <strong>#{idx + 1}</strong>
                            </td>
                            <td data-label="Experimento">
                              <strong className="tr-row-title">{exp.title}</strong>
                              <span className="tr-shared-cell-sub">
                                Métrica: {exp.primaryMetric}
                              </span>
                              {exp.learningNote.trim().length > 0 && (
                                <span className="tr-shared-learning-note">
                                  Aprendizado: {exp.learningNote}
                                </span>
                              )}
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
                                {statusLabel}
                              </span>
                            </td>
                            <td data-label="Lift est.">+{exp.expectedLiftPct}%</td>
                            <td data-label="ICE">
                              <strong>{exp.iceScore}</strong>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Plano GA4 */}
            <section className="tr-shared-section" aria-label="Plano de mensuração GA4">
              <div className="tr-shared-section-head">
                <h2>
                  {computed.orderedSnapshots.length > 0 ? '5.' : '4.'} Plano de Eventos GA4
                </h2>
                <span className="tr-shared-section-tag">
                  {computed.events.length} evento(s) mapeado(s)
                </span>
              </div>

              {computed.events.length === 0 ? (
                <p className="tr-muted-sm">Nenhum evento mapeado neste estudo de caso.</p>
              ) : (
                <>
                  <div className="tr-table-wrap">
                    <table className="tr-table tr-table-responsive tr-shared-table">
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
                        {computed.visibleEvents.map((ev, idx) => {
                          const stageLabel =
                            FUNNEL_STAGE_LABELS[ev.funnelStage as FunnelStage] ??
                            ev.funnelStage;
                          const priorityLabel =
                            PRIORITY_LABELS[ev.priority as EventPriority] ?? ev.priority;
                          const statusLabel =
                            EVENT_STATUS_LABELS[ev.status as TrackingEventStatus] ??
                            ev.status;

                          return (
                            <tr key={`${ev.eventName}-${idx}`}>
                              <td data-label="event_name">
                                <code className="tr-shared-code">{ev.eventName}</code>
                              </td>
                              <td data-label="Etapa">{stageLabel}</td>
                              <td data-label="Prioridade">{priorityLabel}</td>
                              <td data-label="Status">
                                <span
                                  className={`tr-badge ${
                                    ev.status === 'implemented'
                                      ? 'tr-badge-green'
                                      : ev.status === 'approved'
                                        ? 'tr-badge-blue'
                                        : 'tr-badge-gold'
                                  }`}
                                >
                                  {statusLabel}
                                </span>
                              </td>
                              <td data-label="Gatilho">{ev.trigger}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {computed.events.length > MAX_COLLAPSED_EVENTS && (
                    <div className="tr-shared-events-toggle">
                      <button
                        type="button"
                        className="tr-btn tr-btn-ghost tr-btn-sm"
                        onClick={() => setShowAllEvents((prev) => !prev)}
                      >
                        {showAllEvents
                          ? `Mostrar resumo (${MAX_COLLAPSED_EVENTS} eventos)`
                          : `Exibir todos os ${computed.events.length} eventos`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>

          {/* Rodapé Editorial */}
          <footer className="tr-shared-footer">
            <div className="tr-shared-footer-brand">
              <strong>TupiniRocket — FROM DATA TO GROWTH</strong>
              <span>
                Estudo de caso público somente leitura. Dados pessoais, chaves de IA e tokens de
                integração não são incluídos neste documento.
              </span>
            </div>
            <button type="button" className="tr-btn tr-btn-gold" onClick={onExitToApp}>
              <span>Abrir plataforma TupiniRocket</span>
              <IconArrowRight size={16} />
            </button>
          </footer>
        </article>
      </main>
    </div>
  );
}
