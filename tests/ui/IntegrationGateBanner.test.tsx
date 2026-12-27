import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  IntegrationRequiredCard,
  IntegrationSourceBadge,
  resolveDataSourceMode,
} from '../../src/components/IntegrationGateBanner';

describe('resolveDataSourceMode', () => {
  it('prioriza ga4_live quando há integração ativa', () => {
    expect(resolveDataSourceMode(false, true)).toBe('ga4_live');
    expect(resolveDataSourceMode(true, true)).toBe('ga4_live');
  });

  it('retorna demo_readonly para projeto demonstrativo sem GA4 ao vivo', () => {
    expect(resolveDataSourceMode(true, false)).toBe('demo_readonly');
  });

  it('retorna integration_required quando não é demo nem possui GA4 ao vivo', () => {
    expect(resolveDataSourceMode(false, false)).toBe('integration_required');
    expect(resolveDataSourceMode(undefined, false)).toBe('integration_required');
  });
});

describe('IntegrationSourceBadge', () => {
  it('exibe estado ga4_live sem botão de conexão', () => {
    render(<IntegrationSourceBadge mode="ga4_live" onConnectGa4={vi.fn()} />);

    const badgeText = screen.getByText('Sincronizado com GA4');
    expect(badgeText.closest('.tr-int-badge')).toHaveClass('is-live');
    expect(screen.queryByRole('button', { name: /Conectar GA4/i })).not.toBeInTheDocument();
  });

  it('exibe estado demo_readonly e dispara onConnectGa4 ao clicar no CTA', () => {
    const onConnectGa4 = vi.fn();
    render(<IntegrationSourceBadge mode="demo_readonly" onConnectGa4={onConnectGa4} compact />);

    const badgeText = screen.getByText('Dados de demonstração');
    expect(badgeText.closest('.tr-int-badge')).toHaveClass('is-demo', 'is-compact');

    const cta = screen.getByRole('button', { name: 'Conectar GA4' });
    fireEvent.click(cta);
    expect(onConnectGa4).toHaveBeenCalledTimes(1);
  });

  it('exibe estado integration_required', () => {
    render(<IntegrationSourceBadge mode="integration_required" />);

    const badgeText = screen.getByText('Integração GA4 necessária');
    expect(badgeText.closest('.tr-int-badge')).toHaveClass('is-required');
  });
});

describe('IntegrationRequiredCard', () => {
  it('renderiza título, descrição, sinais e dispara onConnect no clique do botão', () => {
    const onConnect = vi.fn();
    render(
      <IntegrationRequiredCard
        title="Conecte o GA4 para desbloquear esta análise"
        description="Métricas de conversão e tráfego são importadas automaticamente."
        signals={['Visitantes diários', 'Conversão base (%)']}
        onConnect={onConnect}
      />
    );

    const card = screen.getByRole('status');
    expect(card).toHaveClass('tr-int-gate');
    expect(card).not.toHaveClass('is-compact');

    expect(screen.getByText('Integração · Google Analytics 4')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Conecte o GA4 para desbloquear esta análise' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Métricas de conversão e tráfego são importadas automaticamente.')
    ).toBeInTheDocument();
    expect(screen.getByText('Visitantes diários')).toBeInTheDocument();
    expect(screen.getByText('Conversão base (%)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Conectar Google Analytics 4' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
  });

  it('respeita integrationLabel customizado e modo compact sem onConnect', () => {
    render(
      <IntegrationRequiredCard
        title="Integre o ticket médio"
        description="Conecte seu ecommerce ou CRM."
        integrationLabel="GA4 Ecommerce / CRM"
        compact
      />
    );

    expect(screen.getByRole('status')).toHaveClass('is-compact');
    expect(screen.getByText('Integração · GA4 Ecommerce / CRM')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
