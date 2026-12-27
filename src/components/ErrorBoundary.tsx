import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  sectionName?: string;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

function summarizeErrorMessage(error: Error | null): string {
  const raw = error?.message?.trim();
  if (!raw) {
    return 'Erro inesperado durante a renderização da interface.';
  }
  return raw.length > 240 ? `${raw.slice(0, 237)}...` : raw;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      error,
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    const context = this.props.sectionName || 'aplicação';
    console.error('[TupiniRocket ErrorBoundary]', {
      section: context,
      name: error?.name || 'Error',
      message: summarizeErrorMessage(error),
      hasComponentStack: Boolean(info?.componentStack),
    });
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { sectionName, compact = false } = this.props;
    const technicalMessage = summarizeErrorMessage(this.state.error);
    const headingText = sectionName
      ? `Não foi possível exibir ${sectionName}`
      : 'Algo deu errado ao exibir esta tela';
    const descriptionText = sectionName
      ? `Ocorreu uma falha inesperada na seção "${sectionName}". Tente recarregar este módulo sem perder o restante da análise.`
      : 'Ocorreu uma falha inesperada ao renderizar a interface. Tente novamente ou recarregue a página.';

    const containerClass = compact
      ? 'tr-error-boundary tr-error-boundary-compact'
      : 'tr-error-boundary';

    return (
      <div
        className={containerClass}
        role="alert"
        aria-live="assertive"
        style={{
          color: 'var(--tr-navy, #082137)',
          backgroundColor: 'var(--tr-white, #FFFFFF)',
          borderColor: 'var(--tr-alert-border, #e5baba)',
        }}
      >
        {!compact && (
          <div className="tr-error-boundary-brand">
            <img
              src="/brand/logos/logo-horizontal-claro.svg"
              alt="TupiniRocket"
              width="220"
              height="58"
              style={{ maxWidth: '100%', height: 'auto' }}
            />
          </div>
        )}

        <div className="tr-error-boundary-content">
          <div className="tr-error-boundary-head">
            <span
              className="tr-error-boundary-icon"
              aria-hidden="true"
              style={{ color: 'var(--tr-alert, #9e2a2b)' }}
            >
              <svg
                width={compact ? 18 : 22}
                height={compact ? 18 : 22}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </span>

            <div>
              {sectionName ? (
                <span className="tr-error-boundary-eyebrow">
                  Recuperação de seção · {sectionName}
                </span>
              ) : null}
              {compact ? (
                <h3 className="tr-error-boundary-title">{headingText}</h3>
              ) : (
                <h2 className="tr-error-boundary-title">{headingText}</h2>
              )}
            </div>
          </div>

          <p
            className="tr-error-boundary-desc"
            style={{ color: 'var(--tr-muted, #516273)' }}
          >
            {descriptionText}
          </p>

          <div className="tr-error-boundary-actions">
            <button
              type="button"
              className="tr-btn tr-btn-primary"
              onClick={this.handleReset}
            >
              Tentar novamente
            </button>
            {!compact && (
              <button
                type="button"
                className="tr-btn tr-btn-ghost"
                onClick={this.handleReload}
              >
                Recarregar página
              </button>
            )}
          </div>

          <details className="tr-error-boundary-details">
            <summary>Detalhes técnicos</summary>
            <p className="tr-error-boundary-message">{technicalMessage}</p>
          </details>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
