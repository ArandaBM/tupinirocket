import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';

function ThrowingChild({ shouldThrow, message }: { shouldThrow: boolean; message?: string }) {
  if (shouldThrow) {
    throw new Error(message ?? 'Falha simulada ao renderizar componente');
  }
  return <div data-testid="healthy-child">Conteúdo carregado com sucesso</div>;
}

describe('ErrorBoundary', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('renderiza os componentes filhos normalmente quando não há erro', () => {
    render(
      <ErrorBoundary sectionName="Analisar">
        <ThrowingChild shouldThrow={false} />
      </ErrorBoundary>
    );

    expect(screen.getByTestId('healthy-child')).toHaveTextContent(
      'Conteúdo carregado com sucesso'
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('captura erros com role="alert", exibe sectionName, logo e detalhes técnicos no modo completo', () => {
    render(
      <ErrorBoundary sectionName="Matriz de Guardrails">
        <ThrowingChild shouldThrow message="primarySummary não pode ser objeto React" />
      </ErrorBoundary>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(alert).toHaveClass('tr-error-boundary');
    expect(alert).not.toHaveClass('tr-error-boundary-compact');

    expect(
      screen.getByRole('heading', { name: /Não foi possível exibir Matriz de Guardrails/i })
    ).toBeInTheDocument();

    const logo = screen.getByRole('img', { name: 'TupiniRocket' });
    expect(logo).toHaveAttribute('src', '/brand/logos/logo-horizontal-claro.svg');
    expect(logo).toHaveAttribute('width', '220');
    expect(logo).toHaveAttribute('height', '58');

    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recarregar página' })).toBeInTheDocument();

    const summary = screen.getByText('Detalhes técnicos');
    const details = summary.closest('details');
    expect(details).toBeInTheDocument();
    expect(details).not.toHaveAttribute('open');

    fireEvent.click(summary);
    expect(screen.getByText('primarySummary não pode ser objeto React')).toBeInTheDocument();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('renderiza fallback compacto sem logo horizontal e permite recuperar ao clicar em "Tentar novamente"', () => {
    let shouldThrow = true;

    function Recoverable() {
      return <ThrowingChild shouldThrow={shouldThrow} message="Erro temporário na seção" />;
    }

    render(
      <ErrorBoundary sectionName="Laboratório Estatístico" compact>
        <Recoverable />
      </ErrorBoundary>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass('tr-error-boundary', 'tr-error-boundary-compact');
    expect(screen.queryByRole('img', { name: 'TupiniRocket' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Não foi possível exibir Laboratório Estatístico/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recarregar página' })).not.toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('healthy-child')).toBeInTheDocument();
  });

  it('exibe mensagem segura quando o erro não possui descrição', () => {
    function EmptyErrorChild(): never {
      throw new Error('   ');
    }

    render(
      <ErrorBoundary>
        <EmptyErrorChild />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Algo deu errado ao exibir esta tela/i })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('Detalhes técnicos'));
    expect(
      screen.getByText('Erro inesperado durante a renderização da interface.')
    ).toBeInTheDocument();
  });
});
