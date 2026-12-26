import type { JSX } from 'react';
import { IconCheck, IconDatabase } from './BrandIcons';

export type DataSourceMode = 'ga4_live' | 'demo_readonly' | 'integration_required';

export function resolveDataSourceMode(
  isDemo: boolean | undefined,
  hasLiveGa4: boolean
): DataSourceMode {
  if (hasLiveGa4) return 'ga4_live';
  if (isDemo) return 'demo_readonly';
  return 'integration_required';
}

export interface IntegrationSourceBadgeProps {
  mode: DataSourceMode;
  onConnectGa4?: () => void;
  compact?: boolean;
}

export function IntegrationSourceBadge({
  mode,
  onConnectGa4,
  compact = false,
}: IntegrationSourceBadgeProps): JSX.Element {
  const compactClass = compact ? ' is-compact' : '';

  if (mode === 'ga4_live') {
    return (
      <span className={`tr-int-badge is-live${compactClass}`}>
        <IconCheck size={compact ? 12 : 14} />
        <span>Sincronizado com GA4</span>
      </span>
    );
  }

  if (mode === 'demo_readonly') {
    return (
      <span className="tr-int-badge-wrap">
        <span className={`tr-int-badge is-demo${compactClass}`}>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width={compact ? 12 : 14}
            height={compact ? 12 : 14}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
            <circle cx="12" cy="12" r="2.8" />
          </svg>
          <span>Dados de demonstração</span>
        </span>
        {onConnectGa4 ? (
          <button type="button" className="tr-int-link-btn" onClick={onConnectGa4}>
            Conectar GA4
          </button>
        ) : null}
      </span>
    );
  }

  return (
    <span className={`tr-int-badge is-required${compactClass}`}>
      <IconDatabase size={compact ? 12 : 14} />
      <span>Integração GA4 necessária</span>
    </span>
  );
}

export interface IntegrationRequiredCardProps {
  title: string;
  description: string;
  integrationLabel?: string;
  signals?: string[];
  onConnect?: () => void;
  compact?: boolean;
}

export function IntegrationRequiredCard({
  title,
  description,
  integrationLabel = 'Google Analytics 4',
  signals,
  onConnect,
  compact = false,
}: IntegrationRequiredCardProps): JSX.Element {
  return (
    <div
      className={`tr-int-gate${compact ? ' is-compact' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className="tr-int-gate-icon" aria-hidden="true">
        <IconDatabase size={compact ? 20 : 24} />
      </span>

      <div className="tr-int-gate-body">
        <span className="tr-int-gate-eyebrow">Integração · {integrationLabel}</span>
        <h3 className="tr-int-gate-title">{title}</h3>
        <p className="tr-int-gate-desc">{description}</p>

        {signals && signals.length > 0 ? (
          <ul className="tr-int-gate-signals" aria-label="Indicadores obtidos pela integração">
            {signals.map((signal) => (
              <li key={signal} className="tr-int-signal-chip">
                {signal}
              </li>
            ))}
          </ul>
        ) : null}

        {onConnect ? (
          <div className="tr-int-gate-actions">
            <button type="button" className="tr-btn tr-btn-gold" onClick={onConnect}>
              Conectar {integrationLabel}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
