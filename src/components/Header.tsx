import type { User } from 'firebase/auth';
import type { PillarId } from '../types/growth';
import {
  IconExternalLink,
  IconLogOut,
  IconSliders,
  PillarIcon,
} from './BrandIcons';

export interface HeaderProps {
  activePillar: PillarId;
  onSelectPillar: (pillar: PillarId) => void;
  onOpenIntegrations: () => void;
  user: User | null;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  showOpenInBrowserLink: boolean;
  standaloneUrl: string;
  hasLiveGa4: boolean;
  hasLiveAi: boolean;
  pendingCount?: {
    events: number;
    experiments: number;
  };
}

const PILLARS: { id: PillarId; label: string; hint: string }[] = [
  { id: 'analisar', label: 'Analisar', hint: 'Auditoria & funil' },
  { id: 'hipotetizar', label: 'Hipotetizar', hint: 'Eventos & ICE' },
  { id: 'experimentar', label: 'Experimentar', hint: 'Testes A/B' },
  { id: 'crescer', label: 'Crescer', hint: 'Impacto & exportação' },
];

export function Header({
  activePillar,
  onSelectPillar,
  onOpenIntegrations,
  user,
  authBusy,
  onSignIn,
  onSignOut,
  showOpenInBrowserLink,
  standaloneUrl,
  hasLiveGa4,
  hasLiveAi,
  pendingCount,
}: HeaderProps) {
  const firstName = user?.displayName?.split(' ')[0] || user?.email?.split('@')[0] || 'Conta';

  return (
    <header className="tr-header" role="banner">
      <div className="tr-header-inner">
        <a
          href="#analisar"
          className="tr-brand-link"
          onClick={(e) => {
            e.preventDefault();
            onSelectPillar('analisar');
          }}
          aria-label="TupiniRocket — Voltar para Analisar"
        >
          <img
            src="/brand/logos/logo-horizontal-escuro.svg"
            alt="TupiniRocket"
            width={224}
            height={59}
            className="tr-brand-logo tr-brand-logo-desktop"
          />
          <img
            src="/brand/logos/wordmark-escuro.svg"
            alt="TupiniRocket"
            width={148}
            height={28}
            className="tr-brand-logo-mobile"
          />
        </a>

        <nav className="tr-nav" aria-label="Pilares de crescimento">
          {PILLARS.map((pillar) => {
            const isActive = activePillar === pillar.id;
            const badgeNum =
              pillar.id === 'hipotetizar'
                ? pendingCount?.events
                : pillar.id === 'experimentar'
                  ? pendingCount?.experiments
                  : 0;
            return (
              <button
                key={pillar.id}
                type="button"
                className={`tr-nav-btn ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectPillar(pillar.id)}
              >
                <span className="tr-nav-icon">
                  <PillarIcon pillar={pillar.id} size={18} />
                </span>
                <span className="tr-nav-text">
                  <span className="tr-nav-label">{pillar.label}</span>
                  <span className="tr-nav-hint">{pillar.hint}</span>
                </span>
                {badgeNum && badgeNum > 0 ? (
                  <span className="tr-nav-count" aria-label={`${badgeNum} itens`}>
                    {badgeNum}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="tr-header-actions">
          <button
            type="button"
            className="tr-header-tool-btn"
            onClick={onOpenIntegrations}
            aria-label={
              hasLiveGa4 || hasLiveAi
                ? 'Abrir configurações de integrações (conexão ativa)'
                : 'Abrir configurações de integrações'
            }
          >
            <IconSliders size={16} />
            <span className="tr-header-tool-label">Integrações</span>
            {hasLiveGa4 || hasLiveAi ? (
              <span className="tr-conn-dot" aria-hidden="true" />
            ) : null}
          </button>

          {user ? (
            <div className="tr-user-chip">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt=""
                  className="tr-user-avatar"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="tr-user-initials" aria-hidden="true">
                  {firstName.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="tr-user-name" title={user.email ?? undefined}>
                {firstName}
              </span>
              <button
                type="button"
                className="tr-user-signout"
                onClick={onSignOut}
                aria-label="Sair da conta Google"
                title="Sair"
              >
                <IconLogOut size={15} />
              </button>
            </div>
          ) : (
            <div className="tr-auth-wrap">
              <button
                type="button"
                className="tr-btn-header-gold"
                onClick={onSignIn}
                disabled={authBusy}
                aria-label={authBusy ? 'Conectando com Google' : 'Entrar com Google'}
              >
                {authBusy ? (
                  'Conectando...'
                ) : (
                  <>
                    <span className="tr-auth-label-desktop">Entrar com Google</span>
                    <span className="tr-auth-label-mobile">Entrar</span>
                  </>
                )}
              </button>
              {showOpenInBrowserLink && standaloneUrl ? (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tr-header-fallback-link"
                >
                  <IconExternalLink size={13} />
                  Abrir no navegador para entrar
                </a>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
