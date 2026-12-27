import React, { useEffect, useId, useRef, useState } from 'react';
import { getStandaloneUrl, type Ga4OAuthResult } from '../lib/firebase';
import type {
  AiConfigSession,
  AiProvider,
  Ga4ConfigSession,
  Ga4PropertiesResponse,
  Ga4PropertySummary,
} from '../types/growth';

export interface IntegrationsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  ga4Config: Ga4ConfigSession;
  aiConfig: AiConfigSession;
  onSaveGa4: (cfg: Ga4ConfigSession) => void;
  onSaveAi: (cfg: AiConfigSession) => void;
  onTestGa4?: (
    cfg: Ga4ConfigSession
  ) => Promise<{ ok: boolean; message: string }>;
  onListGa4Properties?: (
    accessToken: string,
    useSandbox: boolean
  ) => Promise<Ga4PropertiesResponse>;
  onConnectGa4OAuth?: () => Promise<Ga4OAuthResult>;
}

const AI_PROVIDER_OPTIONS: Array<{
  value: AiProvider;
  label: string;
  hint: string;
}> = [
  {
    value: 'local',
    label: 'Modo Inteligente Local',
    hint: 'Gera recomendações de eventos e hipóteses A/B instantaneamente sem necessidade de chave externa.',
  },
  {
    value: 'gemini',
    label: 'Google Gemini',
    hint: 'Utiliza sua própria chave do Google Gemini durante esta sessão.',
  },
  {
    value: 'openai',
    label: 'OpenAI',
    hint: 'Utiliza sua própria chave da OpenAI durante esta sessão.',
  },
];

export function IntegrationsDrawer({
  isOpen,
  onClose,
  ga4Config,
  aiConfig,
  onSaveGa4,
  onSaveAi,
  onTestGa4,
  onListGa4Properties,
  onConnectGa4OAuth,
}: IntegrationsDrawerProps) {
  const baseId = useId();
  const [draftGa4, setDraftGa4] = useState<Ga4ConfigSession>(ga4Config);
  const [draftAi, setDraftAi] = useState<AiConfigSession>(aiConfig);
  const [showGa4Token, setShowGa4Token] = useState<boolean>(false);
  const [showAiKey, setShowAiKey] = useState<boolean>(false);
  const [isTestingGa4, setIsTestingGa4] = useState<boolean>(false);
  const [ga4TestResult, setGa4TestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [isConnectingGa4OAuth, setIsConnectingGa4OAuth] = useState<boolean>(false);
  const [ga4OAuthStatus, setGa4OAuthStatus] = useState<{
    ok: boolean;
    message: string;
    email?: string | null;
    showOpenInBrowserLink?: boolean;
  } | null>(null);
  const [isLoadingGa4Props, setIsLoadingGa4Props] = useState<boolean>(false);
  const [ga4Properties, setGa4Properties] = useState<Ga4PropertySummary[]>([]);
  const [ga4PropertiesMeta, setGa4PropertiesMeta] = useState<{
    source: Ga4PropertiesResponse['source'];
    note: string;
  } | null>(null);
  const [ga4PropertiesError, setGa4PropertiesError] = useState<string | null>(null);

  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Sync draft state from props when drawer opens (memory-only state)
  useEffect(() => {
    if (isOpen) {
      setDraftGa4({ ...ga4Config });
      setDraftAi({ ...aiConfig });
      setShowGa4Token(false);
      setShowAiKey(false);
      setGa4TestResult(null);
      setIsConnectingGa4OAuth(false);
      setGa4OAuthStatus(null);
      setGa4Properties([]);
      setGa4PropertiesMeta(null);
      setGa4PropertiesError(null);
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
  }, [isOpen, ga4Config, aiConfig]);

  // Escape to close & Tab focus containment
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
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

  if (!isOpen) {
    return null;
  }

  const handleTestConnection = async () => {
    if (!onTestGa4) return;
    setIsTestingGa4(true);
    setGa4TestResult(null);
    try {
      const result = await onTestGa4(draftGa4);
      setGa4TestResult(result);
    } catch {
      setGa4TestResult({
        ok: false,
        message: 'Não foi possível validar a conexão neste momento. Verifique os dados informados.',
      });
    } finally {
      setIsTestingGa4(false);
    }
  };

  const runListProperties = async (accessToken: string, useSandbox: boolean) => {
    if (!onListGa4Properties) return;
    setIsLoadingGa4Props(true);
    setGa4PropertiesError(null);
    setGa4PropertiesMeta(null);
    try {
      const response = await onListGa4Properties(accessToken, useSandbox);
      const list = Array.isArray(response.properties) ? response.properties : [];
      setGa4Properties(list);
      setGa4PropertiesMeta({
        source: response.source,
        note:
          response.note ||
          (response.source === 'ga4_admin_live'
            ? `${list.length} propriedade(s) encontrada(s) na sua conta Google Analytics 4.`
            : 'Propriedades demonstrativas carregadas (modo sandbox). Informe um token OAuth para listar suas propriedades reais.'),
      });
    } catch (err) {
      setGa4Properties([]);
      setGa4PropertiesError(
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível listar as propriedades do Google Analytics 4 agora.'
      );
    } finally {
      setIsLoadingGa4Props(false);
    }
  };

  const handleListProperties = async () => {
    const trimmedToken = draftGa4.accessToken.trim();
    const useSandbox = !trimmedToken;
    await runListProperties(trimmedToken, useSandbox);
  };

  const handleConnectGa4OAuth = async () => {
    if (!onConnectGa4OAuth || isConnectingGa4OAuth) return;
    setIsConnectingGa4OAuth(true);
    setGa4OAuthStatus(null);
    setGa4TestResult(null);
    setGa4PropertiesError(null);
    try {
      const result = await onConnectGa4OAuth();
      if (result.ok && result.accessToken) {
        const token = result.accessToken;
        setDraftGa4((prev) => ({
          ...prev,
          accessToken: token,
        }));
        setGa4OAuthStatus({
          ok: true,
          email: result.email,
          message: result.email
            ? `Conta Google conectada (${result.email}). Acesso somente leitura ativo nesta sessão.`
            : result.message,
          showOpenInBrowserLink: false,
        });
        if (onListGa4Properties) {
          await runListProperties(token, false);
        }
      } else {
        setGa4OAuthStatus({
          ok: false,
          email: result.email,
          message:
            result.message ||
            'Não foi possível concluir a autorização com o Google Analytics.',
          showOpenInBrowserLink: result.showOpenInBrowserLink,
        });
      }
    } catch {
      setGa4OAuthStatus({
        ok: false,
        message:
          'Não foi possível abrir o login do Google Analytics agora. Tente novamente ou use o token OAuth manual.',
        showOpenInBrowserLink: false,
      });
    } finally {
      setIsConnectingGa4OAuth(false);
    }
  };

  const handleClearGa4 = () => {
    setDraftGa4({
      propertyId: '',
      accessToken: '',
      pagePath: '/',
    });
    setGa4TestResult(null);
    setGa4OAuthStatus(null);
    setGa4Properties([]);
    setGa4PropertiesMeta(null);
    setGa4PropertiesError(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveGa4({
      propertyId: draftGa4.propertyId.trim(),
      accessToken: draftGa4.accessToken.trim(),
      pagePath: draftGa4.pagePath.trim() || '/',
    });
    onSaveAi({
      provider: draftAi.provider,
      apiKey: draftAi.provider === 'local' ? '' : draftAi.apiKey.trim(),
    });
    onClose();
  };

  const titleId = `${baseId}-title`;
  const selectedProviderMeta =
    AI_PROVIDER_OPTIONS.find((item) => item.value === draftAi.provider) ??
    AI_PROVIDER_OPTIONS[0];

  return (
    <div
      className="tr-drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        ref={drawerRef}
        className="tr-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="tr-drawer-header">
          <div>
            <h2 id={titleId} className="tr-drawer-title">
              Integrações da Sessão
            </h2>
            <p className="tr-drawer-subtitle">
              Conecte seu Google Analytics 4 e escolha o modo do assistente de recomendações.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="tr-btn tr-btn-ghost tr-drawer-close"
            onClick={onClose}
            aria-label="Fechar painel de integrações"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <form className="tr-drawer-form" onSubmit={handleSave}>
          <div className="tr-drawer-body">
            {/* Explicit and reassuring session-only privacy notice */}
            <div className="tr-notice-box" role="note">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
              <div>
                <strong>Apenas na memória da sessão atual</strong>
                <p>
                  Suas chaves de API e tokens permanecem somente na memória desta sessão. Eles nunca são salvos em banco de dados nem no armazenamento do navegador e desaparecem ao recarregar ou fechar a aba.
                </p>
              </div>
            </div>

            {/* Bloco Google Analytics 4 (GA4) */}
            <section className="tr-drawer-section" aria-labelledby={`${baseId}-ga4-heading`}>
              <div className="tr-drawer-section-head">
                <h3 id={`${baseId}-ga4-heading`} className="tr-drawer-section-title">
                  Google Analytics 4 (GA4)
                </h3>
                <span className="tr-badge tr-badge-info">Leitura de funil</span>
              </div>

              <div className="tr-ga4-oauth-cta">
                <div className="tr-ga4-oauth-cta-copy">
                  <strong className="tr-ga4-oauth-cta-title">
                    Conexão rápida com sua conta Google
                  </strong>
                  <p className="tr-ga4-oauth-cta-desc">
                    Autorize acesso somente leitura ao Google Analytics 4 para listar suas propriedades e importar métricas de funil direto na sessão.
                  </p>
                </div>

                <button
                  type="button"
                  className="tr-btn tr-btn-primary tr-ga4-oauth-cta-btn"
                  disabled={!onConnectGa4OAuth || isConnectingGa4OAuth}
                  aria-busy={isConnectingGa4OAuth}
                  onClick={handleConnectGa4OAuth}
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
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" />
                    <line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                  <span>
                    {isConnectingGa4OAuth
                      ? 'Conectando com Google...'
                      : 'Conectar com Google Analytics (1 clique)'}
                  </span>
                </button>

                {!onConnectGa4OAuth && (
                  <span className="tr-field-hint">
                    Conexão em 1 clique indisponível neste contexto. Utilize o token OAuth manual abaixo.
                  </span>
                )}

                {ga4OAuthStatus && (
                  <div
                    className={`tr-status-banner tr-ga4-oauth-status ${
                      ga4OAuthStatus.ok ? 'tr-status-ok' : 'tr-status-warn'
                    }`}
                    role={ga4OAuthStatus.ok ? 'status' : 'alert'}
                    aria-live="polite"
                  >
                    <div className="tr-ga4-oauth-status-body">
                      {ga4OAuthStatus.ok ? (
                        <svg
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                          <polyline points="22 4 12 14.01 9 11.01" />
                        </svg>
                      ) : (
                        <svg
                          width="18"
                          height="18"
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
                      )}
                      <span>{ga4OAuthStatus.message}</span>
                    </div>

                    {ga4OAuthStatus.showOpenInBrowserLink && (
                      <a
                        className="tr-btn tr-btn-gold tr-btn-sm tr-ga4-oauth-open-link"
                        href={getStandaloneUrl()}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Abrir no navegador
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="tr-field">
                <label className="tr-label" htmlFor={`${baseId}-ga4-property`}>
                  Property ID
                </label>
                <input
                  id={`${baseId}-ga4-property`}
                  className="tr-input"
                  type="text"
                  autoComplete="off"
                  placeholder="Ex.: 384920145"
                  value={draftGa4.propertyId}
                  onChange={(e) =>
                    setDraftGa4((prev) => ({ ...prev, propertyId: e.target.value }))
                  }
                />
              </div>

              <details className="tr-advanced-token-box">
                <summary className="tr-advanced-token-summary">
                  Usar token OAuth manualmente (avançado)
                </summary>
                <div className="tr-advanced-token-content">
                  <div className="tr-field">
                    <label className="tr-label" htmlFor={`${baseId}-ga4-token`}>
                      OAuth Access Token (opcional)
                    </label>
                    <div className="tr-input-group">
                      <input
                        id={`${baseId}-ga4-token`}
                        className="tr-input"
                        type={showGa4Token ? 'text' : 'password'}
                        autoComplete="off"
                        placeholder="ya29.a0..."
                        value={draftGa4.accessToken}
                        onChange={(e) =>
                          setDraftGa4((prev) => ({
                            ...prev,
                            accessToken: e.target.value,
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="tr-btn tr-btn-ghost tr-input-toggle"
                        aria-pressed={showGa4Token}
                        aria-label={
                          showGa4Token
                            ? 'Ocultar token OAuth do GA4'
                            : 'Mostrar token OAuth do GA4'
                        }
                        onClick={() => setShowGa4Token((v) => !v)}
                      >
                        {showGa4Token ? 'Ocultar' : 'Mostrar'}
                      </button>
                    </div>
                    <span className="tr-field-hint">
                      Sem token informado, a TupiniRocket utiliza dados de demonstração realistas para o caminho configurado.
                    </span>
                  </div>
                </div>
              </details>

              <div className="tr-field">
                <label className="tr-label" htmlFor={`${baseId}-ga4-path`}>
                  Caminho da página
                </label>
                <input
                  id={`${baseId}-ga4-path`}
                  className="tr-input"
                  type="text"
                  placeholder="Ex.: /pricing"
                  value={draftGa4.pagePath}
                  onChange={(e) =>
                    setDraftGa4((prev) => ({ ...prev, pagePath: e.target.value }))
                  }
                />
              </div>

              <div className="tr-drawer-inline-actions">
                {onListGa4Properties && (
                  <button
                    type="button"
                    className="tr-btn tr-btn-ghost"
                    disabled={isLoadingGa4Props}
                    onClick={handleListProperties}
                  >
                    {isLoadingGa4Props ? 'Listando...' : 'Listar propriedades GA4'}
                  </button>
                )}
                {onTestGa4 && (
                  <button
                    type="button"
                    className="tr-btn tr-btn-primary"
                    disabled={isTestingGa4}
                    onClick={handleTestConnection}
                  >
                    {isTestingGa4 ? 'Testando conexão...' : 'Testar conexão'}
                  </button>
                )}
                <button
                  type="button"
                  className="tr-btn tr-btn-ghost"
                  onClick={handleClearGa4}
                >
                  Limpar
                </button>
              </div>

              {ga4PropertiesError && (
                <div className="tr-status-banner tr-status-warn" role="alert">
                  <span>{ga4PropertiesError}</span>
                </div>
              )}

              {ga4PropertiesMeta && (
                <div
                  className={
                    ga4PropertiesMeta.source === 'ga4_admin_live'
                      ? 'tr-status-banner tr-status-ok'
                      : 'tr-note-banner'
                  }
                  role="status"
                  aria-live="polite"
                >
                  <span>{ga4PropertiesMeta.note}</span>
                </div>
              )}

              {ga4Properties.length > 0 && (
                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-ga4-props-select`}>
                    Selecionar propriedade encontrada
                  </label>
                  <select
                    id={`${baseId}-ga4-props-select`}
                    className="tr-select"
                    value={
                      ga4Properties.some((p) => p.propertyId === draftGa4.propertyId)
                        ? draftGa4.propertyId
                        : ''
                    }
                    onChange={(e) => {
                      const selectedId = e.target.value;
                      if (selectedId) {
                        setDraftGa4((prev) => ({ ...prev, propertyId: selectedId }));
                      }
                    }}
                  >
                    <option value="">Selecione uma propriedade GA4...</option>
                    {ga4Properties.map((prop) => (
                      <option key={prop.propertyId} value={prop.propertyId}>
                        {prop.displayName} ({prop.propertyId}) — {prop.accountName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {ga4TestResult && (
                <div
                  className={`tr-status-banner ${
                    ga4TestResult.ok ? 'tr-status-ok' : 'tr-status-warn'
                  }`}
                  role="status"
                  aria-live="polite"
                >
                  {ga4TestResult.ok ? (
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                      <polyline points="22 4 12 14.01 9 11.01" />
                    </svg>
                  ) : (
                    <svg
                      width="18"
                      height="18"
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
                  )}
                  <span>{ga4TestResult.message}</span>
                </div>
              )}
            </section>

            {/* Bloco Assistente de IA */}
            <section className="tr-drawer-section" aria-labelledby={`${baseId}-ai-heading`}>
              <div className="tr-drawer-section-head">
                <h3 id={`${baseId}-ai-heading`} className="tr-drawer-section-title">
                  Assistente de IA
                </h3>
                <span className="tr-badge tr-badge-gold">
                  {selectedProviderMeta.label}
                </span>
              </div>

              <div className="tr-field">
                <label className="tr-label" htmlFor={`${baseId}-ai-provider`}>
                  Modo de geração de recomendações
                </label>
                <select
                  id={`${baseId}-ai-provider`}
                  className="tr-select"
                  value={draftAi.provider}
                  onChange={(e) => {
                    const provider = e.target.value as AiProvider;
                    setDraftAi((prev) => ({
                      provider,
                      apiKey: provider === 'local' ? '' : prev.apiKey,
                    }));
                  }}
                >
                  {AI_PROVIDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="tr-field-hint">{selectedProviderMeta.hint}</span>
              </div>

              {draftAi.provider !== 'local' && (
                <div className="tr-field">
                  <label className="tr-label" htmlFor={`${baseId}-ai-key`}>
                    API Key ({draftAi.provider === 'gemini' ? 'Google Gemini' : 'OpenAI'})
                  </label>
                  <div className="tr-input-group">
                    <input
                      id={`${baseId}-ai-key`}
                      className="tr-input"
                      type={showAiKey ? 'text' : 'password'}
                      autoComplete="off"
                      placeholder={
                        draftAi.provider === 'gemini'
                          ? 'AIza...'
                          : 'sk-...'
                      }
                      value={draftAi.apiKey}
                      onChange={(e) =>
                        setDraftAi((prev) => ({
                          ...prev,
                          apiKey: e.target.value,
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="tr-btn tr-btn-ghost tr-input-toggle"
                      aria-pressed={showAiKey}
                      aria-label={
                        showAiKey ? 'Ocultar API Key' : 'Mostrar API Key'
                      }
                      onClick={() => setShowAiKey((v) => !v)}
                    >
                      {showAiKey ? 'Ocultar' : 'Mostrar'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>

          <div className="tr-drawer-footer">
            <button
              type="button"
              className="tr-btn tr-btn-ghost"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button type="submit" className="tr-btn tr-btn-primary">
              Salvar na sessão
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
