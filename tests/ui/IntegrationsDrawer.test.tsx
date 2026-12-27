import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntegrationsDrawer } from '../../src/components/IntegrationsDrawer';
import type {
  AiConfigSession,
  Ga4ConfigSession,
  Ga4PropertiesResponse,
} from '../../src/types/growth';

vi.mock('../../src/lib/firebase', () => ({
  getStandaloneUrl: () => 'http://localhost:8080/',
}));

const DEFAULT_GA4: Ga4ConfigSession = {
  propertyId: '',
  accessToken: '',
  pagePath: '/',
};

const DEFAULT_AI: AiConfigSession = {
  provider: 'local',
  apiKey: '',
};

const MOCK_PROPERTIES_RESPONSE: Ga4PropertiesResponse = {
  source: 'ga4_admin_live',
  properties: [
    {
      propertyId: '384920145',
      displayName: 'TupiniRocket Web',
      accountName: 'Conta Principal',
    },
  ],
  note: '1 propriedade(s) encontrada(s) na sua conta Google Analytics 4.',
};

describe('IntegrationsDrawer', () => {
  it('conecta via Google Analytics (1 clique) e lista propriedades automaticamente com useSandbox=false', async () => {
    const onConnectGa4OAuth = vi.fn().mockResolvedValue({
      ok: true,
      accessToken: 'ya29.token-oauth-teste',
      email: 'po@tupinirocket.com.br',
      showOpenInBrowserLink: false,
      message: 'Conectado como po@tupinirocket.com.br.',
    });
    const onListGa4Properties = vi.fn().mockResolvedValue(MOCK_PROPERTIES_RESPONSE);

    render(
      <IntegrationsDrawer
        isOpen
        onClose={vi.fn()}
        ga4Config={DEFAULT_GA4}
        aiConfig={DEFAULT_AI}
        onSaveGa4={vi.fn()}
        onSaveAi={vi.fn()}
        onConnectGa4OAuth={onConnectGa4OAuth}
        onListGa4Properties={onListGa4Properties}
      />
    );

    const connectBtn = screen.getByRole('button', {
      name: 'Conectar com Google Analytics (1 clique)',
    });
    expect(connectBtn).toBeEnabled();

    fireEvent.click(connectBtn);

    await waitFor(() => {
      expect(onConnectGa4OAuth).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(onListGa4Properties).toHaveBeenCalledTimes(1);
      expect(onListGa4Properties).toHaveBeenCalledWith('ya29.token-oauth-teste', false);
    });

    expect(
      await screen.findByText(/Conta Google conectada \(po@tupinirocket\.com\.br\)/i)
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/TupiniRocket Web \(384920145\) — Conta Principal/i)
    ).toBeInTheDocument();
  });

  it('mantém o token OAuth manual recolhido em <details> até o usuário abrir o modo avançado', () => {
    const onSaveGa4 = vi.fn();
    const { container } = render(
      <IntegrationsDrawer
        isOpen
        onClose={vi.fn()}
        ga4Config={DEFAULT_GA4}
        aiConfig={DEFAULT_AI}
        onSaveGa4={onSaveGa4}
        onSaveAi={vi.fn()}
        onConnectGa4OAuth={vi.fn()}
      />
    );

    const details = container.querySelector('details.tr-advanced-token-box');
    expect(details).toBeInTheDocument();
    expect(details).not.toHaveAttribute('open');

    const summary = screen.getByText('Usar token OAuth manualmente (avançado)');
    expect(summary.tagName.toLowerCase()).toBe('summary');

    fireEvent.click(summary);
    expect(details).toHaveAttribute('open');

    const tokenInput = screen.getByLabelText('OAuth Access Token (opcional)');
    expect(tokenInput).toHaveAttribute('type', 'password');

    fireEvent.change(tokenInput, { target: { value: 'ya29.manual-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar na sessão' }));

    expect(onSaveGa4).toHaveBeenCalledWith({
      propertyId: '',
      accessToken: 'ya29.manual-123',
      pagePath: '/',
    });
  });

  it('exibe alerta com link "Abrir no navegador" quando o popup OAuth falha', async () => {
    const onConnectGa4OAuth = vi.fn().mockResolvedValue({
      ok: false,
      accessToken: null,
      email: null,
      showOpenInBrowserLink: true,
      message: 'A janela de autorização foi bloqueada pelo navegador.',
    });
    const onListGa4Properties = vi.fn();

    render(
      <IntegrationsDrawer
        isOpen
        onClose={vi.fn()}
        ga4Config={DEFAULT_GA4}
        aiConfig={DEFAULT_AI}
        onSaveGa4={vi.fn()}
        onSaveAi={vi.fn()}
        onConnectGa4OAuth={onConnectGa4OAuth}
        onListGa4Properties={onListGa4Properties}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Conectar com Google Analytics (1 clique)' })
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('A janela de autorização foi bloqueada pelo navegador.');
    expect(screen.getByRole('link', { name: 'Abrir no navegador' })).toHaveAttribute(
      'href',
      'http://localhost:8080/'
    );
    expect(onListGa4Properties).not.toHaveBeenCalled();
  });

  it('desabilita o botão 1 clique quando onConnectGa4OAuth não é fornecido', () => {
    render(
      <IntegrationsDrawer
        isOpen
        onClose={vi.fn()}
        ga4Config={DEFAULT_GA4}
        aiConfig={DEFAULT_AI}
        onSaveGa4={vi.fn()}
        onSaveAi={vi.fn()}
      />
    );

    const connectBtn = screen.getByRole('button', {
      name: 'Conectar com Google Analytics (1 clique)',
    });
    expect(connectBtn).toBeDisabled();
    expect(
      screen.getByText(/Conexão em 1 clique indisponível neste contexto/i)
    ).toBeInTheDocument();
  });
});
