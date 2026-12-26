import { useId, useMemo, useState, type FormEvent } from 'react';
import type { AuditSnapshotRecord } from '../types/pack6';
import { IconCheck, IconCrescer, IconPlus, IconTrash } from './BrandIcons';
import '../styles/pack6.css';

export interface EvolutionTimelineCardProps {
  projectName: string;
  snapshots: AuditSnapshotRecord[];
  currentAuditScore: number;
  currentMaturityScore: number;
  currentConversionRate: number;
  isSavingSnapshot: boolean;
  onCaptureSnapshot: (label: string) => Promise<void> | void;
  onDeleteSnapshot?: (id: string) => Promise<void> | void;
}

interface TimelinePoint {
  id: string;
  label: string;
  auditScore: number;
  maturityScore: number;
  conversionRate: number;
  implementedEventsCount: number;
  totalEventsCount: number;
  createdAt: string | number;
  isDemo?: boolean;
  isSyntheticCurrent?: boolean;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 220;
const PAD_LEFT = 46;
const PAD_RIGHT = 24;
const PAD_TOP = 18;
const PAD_BOTTOM = 42;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

function toTimestamp(value: string | number | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber) && value.trim() !== '') {
      return asNumber;
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return 0;
}

function formatShortDate(value: string | number | undefined): string {
  const ts = toTimestamp(value);
  if (!ts) return 'Atual';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  });
}

function formatFullDate(value: string | number | undefined): string {
  const ts = toTimestamp(value);
  if (!ts) return 'Agora';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatPct(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(2).replace('.', ',')}%`;
}

function formatSignedPoints(delta: number, unit: string): string {
  const rounded = Math.round(delta);
  if (rounded > 0) return `+${rounded} ${unit}`;
  if (rounded < 0) return `${rounded} ${unit}`;
  return `0 ${unit}`;
}

function formatSignedPp(delta: number): string {
  const fixed = Number(delta.toFixed(2));
  const formatted = Math.abs(fixed).toFixed(2).replace('.', ',');
  if (fixed > 0) return `+${formatted} p.p.`;
  if (fixed < 0) return `-${formatted} p.p.`;
  return '0,00 p.p.';
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function truncateLabel(text: string, max = 12): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function TrendArrowIcon({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  if (direction === 'up') {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M7 17L17 7M9 7h8v8" />
      </svg>
    );
  }
  if (direction === 'down') {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M7 7l10 10M17 9v8H9" />
      </svg>
    );
  }
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
    </svg>
  );
}

export function EvolutionTimelineCard({
  projectName,
  snapshots,
  currentAuditScore,
  currentMaturityScore,
  currentConversionRate,
  isSavingSnapshot,
  onCaptureSnapshot,
  onDeleteSnapshot,
}: EvolutionTimelineCardProps) {
  const labelInputId = useId();
  const [label, setLabel] = useState('');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const chronological = useMemo<TimelinePoint[]>(() => {
    const sorted = [...snapshots].sort(
      (a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt)
    );
    if (sorted.length === 0) {
      return [
        {
          id: 'current-baseline',
          label: 'Estado atual',
          auditScore: clampScore(currentAuditScore),
          maturityScore: clampScore(currentMaturityScore),
          conversionRate: Math.max(0, currentConversionRate),
          implementedEventsCount: 0,
          totalEventsCount: 0,
          createdAt: Date.now(),
          isSyntheticCurrent: true,
        },
      ];
    }
    return sorted.map((snap) => ({
      id: snap.id,
      label: snap.label,
      auditScore: clampScore(snap.auditScore),
      maturityScore: clampScore(snap.maturityScore),
      conversionRate: Math.max(0, snap.conversionRate),
      implementedEventsCount: snap.implementedEventsCount,
      totalEventsCount: snap.totalEventsCount,
      createdAt: snap.createdAt,
      isDemo: snap.isDemo,
    }));
  }, [snapshots, currentAuditScore, currentMaturityScore, currentConversionRate]);

  const newestFirst = useMemo(
    () =>
      [...snapshots].sort(
        (a, b) => toTimestamp(b.createdAt) - toTimestamp(a.createdAt)
      ),
    [snapshots]
  );

  const deltas = useMemo(() => {
    const baseline = chronological[0];
    const hasHistory = snapshots.length > 0;
    const baseAudit = hasHistory ? baseline.auditScore : clampScore(currentAuditScore);
    const baseMaturity = hasHistory
      ? baseline.maturityScore
      : clampScore(currentMaturityScore);
    const baseConv = hasHistory
      ? baseline.conversionRate
      : Math.max(0, currentConversionRate);

    const auditDiff = Math.round(clampScore(currentAuditScore) - baseAudit);
    const maturityDiff = Math.round(clampScore(currentMaturityScore) - baseMaturity);
    const convDiff = Number(
      (Math.max(0, currentConversionRate) - baseConv).toFixed(2)
    );

    return {
      hasHistory,
      baselineLabel: baseline.label,
      baseAudit: Math.round(baseAudit),
      nowAudit: Math.round(clampScore(currentAuditScore)),
      auditDiff,
      baseMaturity: Math.round(baseMaturity),
      nowMaturity: Math.round(clampScore(currentMaturityScore)),
      maturityDiff,
      baseConv,
      nowConv: Math.max(0, currentConversionRate),
      convDiff,
    };
  }, [
    chronological,
    snapshots.length,
    currentAuditScore,
    currentMaturityScore,
    currentConversionRate,
  ]);

  const chartGeometry = useMemo(() => {
    const total = chronological.length;
    const coords = chronological.map((pt, idx) => {
      const x =
        total <= 1
          ? PAD_LEFT + PLOT_WIDTH / 2
          : PAD_LEFT + (idx / (total - 1)) * PLOT_WIDTH;
      const yAudit = PAD_TOP + (1 - pt.auditScore / 100) * PLOT_HEIGHT;
      const yMaturity = PAD_TOP + (1 - pt.maturityScore / 100) * PLOT_HEIGHT;
      return {
        ...pt,
        x,
        yAudit,
        yMaturity,
      };
    });

    const auditPolyline = coords
      .map((c) => `${c.x.toFixed(1)},${c.yAudit.toFixed(1)}`)
      .join(' ');
    const maturityPolyline = coords
      .map((c) => `${c.x.toFixed(1)},${c.yMaturity.toFixed(1)}`)
      .join(' ');

    return { coords, auditPolyline, maturityPolyline };
  }, [chronological]);

  const selectedPoint =
    activeIndex !== null && chartGeometry.coords[activeIndex]
      ? chartGeometry.coords[activeIndex]
      : chartGeometry.coords[chartGeometry.coords.length - 1];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned =
      label.trim() ||
      `Checkpoint ${new Date().toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
      })}`;
    await onCaptureSnapshot(cleaned);
    setLabel('');
  };

  const handleDelete = async (id: string) => {
    if (!onDeleteSnapshot) return;
    setDeletingId(id);
    try {
      await onDeleteSnapshot(id);
    } finally {
      setDeletingId((prev) => (prev === id ? null : prev));
    }
  };

  const getTone = (val: number): 'up' | 'down' | 'flat' => {
    if (val > 0) return 'up';
    if (val < 0) return 'down';
    return 'flat';
  };

  const labelStep =
    chartGeometry.coords.length > 6
      ? Math.ceil(chartGeometry.coords.length / 5)
      : 1;

  return (
    <section
      className="tr-card tr-evo-card"
      aria-label={`Evolução histórica de ${projectName}`}
    >
      <div className="tr-card-header">
        <div>
          <div className="tr-inline-badges">
            <h2 className="tr-card-title">Evolução Histórica (Antes → Agora)</h2>
            <span className="tr-badge tr-badge-navy">
              <IconCrescer size={13} />
              <span>{snapshots.length} marco(s)</span>
            </span>
          </div>
          <p className="tr-card-desc">
            Acompanhe a evolução da saúde da página, maturidade de mensuração GA4 e taxa de
            conversão ao longo dos ciclos de melhoria de <strong>{projectName}</strong>.
          </p>
        </div>

        <div className="tr-evo-legend" aria-label="Legenda do gráfico de evolução">
          <span className="tr-evo-legend-item">
            <span className="tr-evo-swatch is-blue" aria-hidden="true" />
            <span>Saúde da Página</span>
          </span>
          <span className="tr-evo-legend-item">
            <span className="tr-evo-swatch is-green" aria-hidden="true" />
            <span>Maturidade GA4</span>
          </span>
        </div>
      </div>

      {/* Badges Antes → Agora com deltas */}
      <div className="tr-evo-delta-grid" role="region" aria-label="Comparativo Antes e Agora">
        <div className="tr-evo-delta-card">
          <div className="tr-evo-delta-top">
            <span className="tr-evo-delta-label">Saúde da Página</span>
            <span className={`tr-evo-delta-pill is-${getTone(deltas.auditDiff)}`}>
              <TrendArrowIcon direction={getTone(deltas.auditDiff)} />
              <span>Saúde da Página {formatSignedPoints(deltas.auditDiff, 'pts')}</span>
            </span>
          </div>
          <div className="tr-evo-delta-values">
            <span>Antes: {deltas.baseAudit}/100</span>
            <span aria-hidden="true">→</span>
            <strong>Agora: {deltas.nowAudit}/100</strong>
          </div>
        </div>

        <div className="tr-evo-delta-card">
          <div className="tr-evo-delta-top">
            <span className="tr-evo-delta-label">Maturidade GA4</span>
            <span className={`tr-evo-delta-pill is-${getTone(deltas.maturityDiff)}`}>
              <TrendArrowIcon direction={getTone(deltas.maturityDiff)} />
              <span>Maturidade GA4 {formatSignedPoints(deltas.maturityDiff, 'pts')}</span>
            </span>
          </div>
          <div className="tr-evo-delta-values">
            <span>Antes: {deltas.baseMaturity}/100</span>
            <span aria-hidden="true">→</span>
            <strong>Agora: {deltas.nowMaturity}/100</strong>
          </div>
        </div>

        <div className="tr-evo-delta-card">
          <div className="tr-evo-delta-top">
            <span className="tr-evo-delta-label">Taxa de Conversão</span>
            <span className={`tr-evo-delta-pill is-${getTone(deltas.convDiff)}`}>
              <TrendArrowIcon direction={getTone(deltas.convDiff)} />
              <span>Conversão {formatSignedPp(deltas.convDiff)}</span>
            </span>
          </div>
          <div className="tr-evo-delta-values">
            <span>Antes: {formatPct(deltas.baseConv)}</span>
            <span aria-hidden="true">→</span>
            <strong>Agora: {formatPct(deltas.nowConv)}</strong>
          </div>
        </div>
      </div>

      {/* Gráfico SVG responsivo de linha dupla */}
      <div className="tr-evo-chart-box">
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="tr-evo-svg"
          role="img"
          aria-label={`Gráfico de evolução de Saúde da Página e Maturidade GA4 de ${projectName} com ${chartGeometry.coords.length} ponto(s)`}
        >
          {/* Grid horizontal leve */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = PAD_TOP + (1 - tick / 100) * PLOT_HEIGHT;
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={SVG_WIDTH - PAD_RIGHT}
                  y2={y}
                  stroke="var(--tr-border)"
                  strokeWidth="1"
                  strokeDasharray={tick === 0 ? undefined : '3 4'}
                />
                <text
                  x={PAD_LEFT - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--tr-muted)"
                  fontSize="11"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Linhas das séries */}
          {chartGeometry.coords.length > 1 && (
            <>
              <polyline
                points={chartGeometry.auditPolyline}
                fill="none"
                stroke="var(--tr-blue)"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={chartGeometry.maturityPolyline}
                fill="none"
                stroke="var(--tr-green)"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          {/* Pontos interativos */}
          {chartGeometry.coords.map((pt, idx) => {
            const isSelected = selectedPoint?.id === pt.id;
            const showXLabel =
              idx === 0 ||
              idx === chartGeometry.coords.length - 1 ||
              idx % labelStep === 0;
            const dateShort = pt.isSyntheticCurrent
              ? 'Agora'
              : formatShortDate(pt.createdAt);
            const pointTitle = `${pt.label} (${dateShort}) — Saúde da Página: ${Math.round(
              pt.auditScore
            )}/100 · Maturidade GA4: ${Math.round(pt.maturityScore)}/100 · Conversão: ${formatPct(
              pt.conversionRate
            )}`;

            return (
              <g
                key={pt.id}
                className="tr-evo-point-group"
                tabIndex={0}
                role="button"
                aria-label={pointTitle}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(idx)}
                onBlur={() => setActiveIndex(null)}
                onClick={() => setActiveIndex(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveIndex(idx);
                  }
                }}
              >
                <title>{pointTitle}</title>
                {isSelected && (
                  <line
                    x1={pt.x}
                    y1={PAD_TOP}
                    x2={pt.x}
                    y2={PAD_TOP + PLOT_HEIGHT}
                    stroke="var(--tr-gold)"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                  />
                )}
                <circle
                  cx={pt.x}
                  cy={pt.yAudit}
                  r={isSelected ? 6 : 4.5}
                  fill="var(--tr-white)"
                  stroke="var(--tr-blue)"
                  strokeWidth="2.5"
                />
                <circle
                  cx={pt.x}
                  cy={pt.yMaturity}
                  r={isSelected ? 6 : 4.5}
                  fill="var(--tr-white)"
                  stroke="var(--tr-green)"
                  strokeWidth="2.5"
                />
                {/* Área clicável confortável */}
                <rect
                  x={pt.x - 16}
                  y={PAD_TOP}
                  width="32"
                  height={PLOT_HEIGHT}
                  fill="transparent"
                />
                {showXLabel && (
                  <text
                    x={pt.x}
                    y={SVG_HEIGHT - 12}
                    textAnchor="middle"
                    fill={isSelected ? 'var(--tr-navy)' : 'var(--tr-muted)'}
                    fontWeight={isSelected ? '700' : '500'}
                    fontSize="11"
                  >
                    {truncateLabel(
                      pt.isSyntheticCurrent ? 'Agora' : `${dateShort} · ${pt.label}`,
                      16
                    )}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {selectedPoint && (
          <div className="tr-evo-readout" aria-live="polite">
            <div className="tr-evo-readout-main">
              <strong>{selectedPoint.label}</strong>
              <span className="tr-muted-xs">
                {selectedPoint.isSyntheticCurrent
                  ? 'Snapshot inicial ainda não registrado'
                  : formatFullDate(selectedPoint.createdAt)}
              </span>
            </div>
            <div className="tr-evo-readout-metrics">
              <span className="tr-badge tr-badge-blue">
                Saúde: {Math.round(selectedPoint.auditScore)}/100
              </span>
              <span className="tr-badge tr-badge-green">
                Maturidade GA4: {Math.round(selectedPoint.maturityScore)}/100
              </span>
              <span className="tr-badge tr-badge-muted">
                Conversão: {formatPct(selectedPoint.conversionRate)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Formulário compacto para capturar snapshot */}
      <form className="tr-evo-form" onSubmit={handleSubmit}>
        <div className="tr-evo-form-field">
          <label htmlFor={labelInputId} className="tr-label">
            Registrar novo marco de evolução
          </label>
          <input
            id={labelInputId}
            type="text"
            className="tr-input"
            placeholder="Ex.: Pós-sprint de checkout"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={80}
            disabled={isSavingSnapshot}
          />
        </div>
        <button
          type="submit"
          className="tr-btn tr-btn-primary tr-evo-submit-btn"
          disabled={isSavingSnapshot}
        >
          <IconPlus size={16} />
          <span>{isSavingSnapshot ? 'Registrando...' : 'Registrar Snapshot'}</span>
        </button>
      </form>

      {/* Lista / tabela responsiva de snapshots */}
      <div className="tr-evo-list-section">
        <div className="tr-evo-list-head">
          <h3 className="tr-evo-list-title">Histórico de snapshots registrados</h3>
          <span className="tr-muted-xs">
            {snapshots.length === 0
              ? 'Nenhum snapshot salvo ainda'
              : `${snapshots.length} registro(s) ordenados do mais recente`}
          </span>
        </div>

        {newestFirst.length === 0 ? (
          <div className="tr-evo-empty">
            <IconCheck size={16} className="tr-text-green" />
            <span>
              Capture seu primeiro snapshot acima para registrar a linha de base de Saúde da Página,
              Maturidade GA4 e Conversão.
            </span>
          </div>
        ) : (
          <div className="tr-table-wrap">
            <table className="tr-table tr-table-responsive tr-evo-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Marco</th>
                  <th>Saúde</th>
                  <th>Maturidade GA4</th>
                  <th>Conversão</th>
                  <th>Eventos</th>
                  {onDeleteSnapshot ? (
                    <th>
                      <span className="sr-only">Ações</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {newestFirst.map((snap) => {
                  const isDeleting = deletingId === snap.id;
                  return (
                    <tr key={snap.id}>
                      <td data-label="Data">{formatFullDate(snap.createdAt)}</td>
                      <td data-label="Marco">
                        <div className="tr-evo-snap-label">
                          <strong className="tr-row-title">{snap.label}</strong>
                          <span
                            className={`tr-badge ${
                              snap.isDemo ? 'tr-badge-gold' : 'tr-badge-muted'
                            }`}
                          >
                            {snap.isDemo ? 'Cenário demo' : 'Salvo'}
                          </span>
                        </div>
                      </td>
                      <td data-label="Saúde">
                        <strong>{Math.round(snap.auditScore)}</strong>/100
                      </td>
                      <td data-label="Maturidade GA4">
                        <strong>{Math.round(snap.maturityScore)}</strong>/100
                      </td>
                      <td data-label="Conversão">{formatPct(snap.conversionRate)}</td>
                      <td data-label="Eventos">
                        {snap.implementedEventsCount}/{snap.totalEventsCount}
                      </td>
                      {onDeleteSnapshot ? (
                        <td data-label="Ações" className="tr-td-actions">
                          {!snap.isDemo ? (
                            <button
                              type="button"
                              className="tr-btn tr-btn-danger tr-btn-sm"
                              onClick={() => handleDelete(snap.id)}
                              disabled={isDeleting}
                              aria-label={`Remover snapshot ${snap.label}`}
                            >
                              <IconTrash size={14} />
                              <span>{isDeleting ? 'Removendo...' : 'Remover'}</span>
                            </button>
                          ) : (
                            <span className="tr-muted-xs">Base fixa</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
