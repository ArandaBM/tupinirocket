import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AbCalculator } from '../../src/components/AbCalculator';
import { CrescerView } from '../../src/components/CrescerView';
import { AdvancedStatsLab } from '../../src/components/AdvancedStatsLab';
import type {
  ExperimentProposal,
  Ga4ReportResult,
  GuardrailMatrixResult,
  MultiVariantResult,
  PageAuditResult,
  ProjectRecord,
  SequentialTestResult,
  TrackingEventProposal,
} from '../../src/types/growth';

const BASE_PROJECT: ProjectRecord = {
  id: 'proj-1',
  isDemo: false,
  name: 'Loja Tupini',
  url: 'https://exemplo.com.br',
  goal: 'checkout',
  industry: 'E-commerce',
  monthlyVisitors: 0,
  baselineConversionRate: 0,
  avgOrderValue: 0,
  auditScore: 72,
  auditSummary: 'Resumo de auditoria da página.',
};

const BASE_AUDIT: PageAuditResult = {
  url: 'https://exemplo.com.br',
  mode: 'demo_snapshot',
  title: 'Loja Tupini',
  metaDescription: 'Produtos brasileiros',
  h1s: ['Oferta principal'],
  h2s: ['Benefícios'],
  ctas: [{ text: 'Comprar agora', tag: 'button', position: 'hero' }],
  forms: [],
  socialProofSignals: ['4.9 estrelas'],
  detectedTrackers: ['GA4'],
  wordCount: 420,
  auditScore: 72,
  auditSummary: 'Página com boa clareza e oportunidade no checkout.',
  findings: [],
  fetchedAt: '2026-12-26T00:00:00.000Z',
};

const BASE_GA4: Ga4ReportResult = {
  source: 'sandbox_demo',
  propertyId: '',
  pagePath: '/',
  dateRangeLabel: 'Últimos 30 dias',
  sessions: 0,
  users: 0,
  conversions: 0,
  conversionRate: 0,
  engagementRate: 58.2,
  avgEngagementSeconds: 94,
  bounceRate: 41.8,
  dailySeries: [],
  funnel: [],
  existingEvents: [],
  missingKeyGaps: [],
};

const BASE_EVENTS: TrackingEventProposal[] = [
  {
    id: 'ev-1',
    projectId: 'proj-1',
    eventName: 'begin_checkout',
    funnelStage: 'consideration',
    priority: 'alta',
    trigger: 'Clique no botão finalizar compra',
    rationale: 'Medir início do checkout',
    parameters: [],
    parametersJson: '[]',
    status: 'implemented',
  },
];

const BASE_EXPERIMENT: ExperimentProposal = {
  id: 'exp-1',
  projectId: 'proj-1',
  title: 'Simplificar botão do checkout',
  hypothesis: 'Destacar o CTA principal aumenta a conversão.',
  elementTarget: 'Botão principal',
  controlCopy: 'Continuar',
  variantCopy: 'Finalizar pedido com segurança',
  primaryMetric: 'Taxa de conversão do checkout',
  guardrailMetric: 'Taxa de erro no pagamento',
  impact: 9,
  confidence: 8,
  ease: 7,
  iceScore: 504,
  expectedLiftPct: 15,
  status: 'running',
  controlVisitors: 1800,
  controlConversions: 72,
  variantVisitors: 1820,
  variantConversions: 91,
  learningNote: '',
};

const MOCK_SEQUENTIAL_RESULT: SequentialTestResult = {
  controlRatePct: 4.0,
  variantRatePct: 5.0,
  absoluteLiftPct: 1.0,
  relativeLiftPct: 25.0,
  likelihoodRatio: 6.4,
  alwaysValidPValue: 0.08,
  naivePValue: 0.03,
  peekingTrapDetected: true,
  ciLowPct: -0.2,
  ciHighPct: 2.2,
  alpha: 0.05,
  tau: 0.01,
  verdict: 'continue_collecting',
  verdictLabel: 'Continuar coletando',
  verdictSummary: 'O teste ainda não atingiu evidência sequencial suficiente.',
};

const MOCK_MULTIVARIANT_RESULT: MultiVariantResult = {
  controlId: 'arm-a',
  totalVisitors: 5420,
  totalConversions: 245,
  alpha: 0.05,
  omnibusChiSquare: 2.31,
  omnibusPValue: 0.315,
  omnibusSignificant: false,
  srm: {
    chiSquare: 0.14,
    pValue: 0.93,
    detected: false,
    severity: 'ok',
    label: 'Saudável',
    message: 'Distribuição compatível com o esperado.',
  },
  arms: [
    {
      id: 'arm-a',
      name: 'Controle A',
      isControl: true,
      visitors: 1800,
      conversions: 72,
      ratePct: 4.0,
      expectedTrafficPct: 33.33,
      observedTrafficPct: 33.21,
      relativeLiftPct: 0,
      zScore: 0,
      rawPValue: 1,
      pHolm: 1,
      qFdr: 1,
      probBestPct: 14.2,
      significantHolm: false,
      significantFdr: false,
    },
    {
      id: 'arm-b',
      name: 'Variante B',
      isControl: false,
      visitors: 1820,
      conversions: 91,
      ratePct: 5.0,
      expectedTrafficPct: 33.33,
      observedTrafficPct: 33.58,
      relativeLiftPct: 25,
      zScore: 1.45,
      rawPValue: 0.147,
      pHolm: 0.294,
      qFdr: 0.294,
      probBestPct: 56.1,
      significantHolm: false,
      significantFdr: false,
    },
    {
      id: 'arm-c',
      name: 'Variante C',
      isControl: false,
      visitors: 1800,
      conversions: 82,
      ratePct: 4.56,
      expectedTrafficPct: 33.34,
      observedTrafficPct: 33.21,
      relativeLiftPct: 14,
      zScore: 0.82,
      rawPValue: 0.412,
      pHolm: 0.412,
      qFdr: 0.412,
      probBestPct: 29.7,
      significantHolm: false,
      significantFdr: false,
    },
  ],
  winnerVariantId: null,
  summary: 'Nenhuma variante superou o controle após correção para múltiplas comparações.',
};

const MOCK_GUARDRAIL_RESULT: GuardrailMatrixResult = {
  decision: 'iterate',
  decisionLabel: 'Iterar',
  headline: 'Ganho promissor, mas há ponto de atenção nos guardrails.',
  rationale: 'A latência variou acima do ideal; valide otimização técnica antes de escalar.',
  primarySummary: {
    name: 'Taxa de conversão do checkout',
    controlRatePct: 4.0,
    variantRatePct: 5.0,
    absoluteDiffPp: 1.0,
    relativeLiftPct: 25.0,
    pValue: 0.04,
    isSignificant: true,
    minDesiredLiftPct: 10,
    meetsMinDesiredLift: true,
  },
  evaluatedGuardrails: [
    {
      id: 'gr-1',
      name: 'Taxa de erro no pagamento',
      unit: '%',
      controlValue: 18.4,
      variantValue: 18.7,
      direction: 'lower_is_better',
      maxAllowedDegradationPct: 5,
      deltaAbs: 0.3,
      deltaRelPct: 1.63,
      degradationPct: 1.63,
      status: 'ok',
      statusLabel: 'Aprovado',
      note: 'Dentro da margem tolerada.',
    },
    {
      id: 'gr-2',
      name: 'Latência / Tempo de carregamento',
      unit: 'ms',
      controlValue: 420,
      variantValue: 448,
      direction: 'lower_is_better',
      maxAllowedDegradationPct: 10,
      deltaAbs: 28,
      deltaRelPct: 6.67,
      degradationPct: 6.67,
      status: 'warning',
      statusLabel: 'Atenção',
      note: 'Próximo do limite máximo de degradação.',
    },
  ],
  nextActions: ['Reduzir payload JS da variante antes do rollout total.'],
};

describe('Views integration-first', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({}),
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('AbCalculator', () => {
    it('bloqueia métricas manuais em integration_required e abre integrações pelo CTA', () => {
      const onOpenIntegrations = vi.fn();
      const { container } = render(
        <AbCalculator
          initialDailyVisitors={0}
          initialBaselineRatePct={0}
          dataSourceMode="integration_required"
          onOpenIntegrations={onOpenIntegrations}
        />
      );

      expect(
        screen.getByRole('heading', { name: /Conecte o GA4 para planejar o tamanho de amostra/i })
      ).toBeInTheDocument();
      expect(container.querySelectorAll('input[type="number"]')).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Conectar Google Analytics 4' }));
      expect(onOpenIntegrations).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('tab', { name: 'Analisar Resultados' }));
      expect(
        screen.getByRole('heading', { name: /Conecte o GA4 para avaliar os resultados A\/B/i })
      ).toBeInTheDocument();
      expect(container.querySelectorAll('input[type="number"]')).toHaveLength(0);
    });

    it('exibe métricas observadas apenas em leitura no modo demo_readonly', () => {
      const { container } = render(
        <AbCalculator
          initialDailyVisitors={1200}
          initialBaselineRatePct={3.5}
          initialControlVisitors={1500}
          initialControlConversions={52}
          initialVariantVisitors={1510}
          initialVariantConversions={70}
          dataSourceMode="demo_readonly"
          onOpenIntegrations={vi.fn()}
        />
      );

      expect(screen.getByText('Dados de demonstração')).toBeInTheDocument();
      expect(screen.getByText('Visitantes diários')).toBeInTheDocument();
      expect(screen.getByText('Conversão base (%)')).toBeInTheDocument();
      expect(screen.queryByLabelText(/Visitantes diários/i)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Conversão base/i)).not.toBeInTheDocument();

      // Único input numérico na aba Planejar Amostra é o parâmetro de planejamento MDE
      const sampleNumberInputs = container.querySelectorAll('input[type="number"]');
      expect(sampleNumberInputs).toHaveLength(1);
      expect(sampleNumberInputs[0]).toHaveAttribute('id', expect.stringContaining('mde'));

      fireEvent.click(screen.getByRole('tab', { name: 'Analisar Resultados' }));
      expect(screen.getByText('Visitantes (A)')).toBeInTheDocument();
      expect(screen.getByText('Conversões (A)')).toBeInTheDocument();
      expect(screen.getByText('Visitantes (B)')).toBeInTheDocument();
      expect(screen.getByText('Conversões (B)')).toBeInTheDocument();
      expect(container.querySelectorAll('input[type="number"]')).toHaveLength(0);
    });
  });

  describe('CrescerView', () => {
    it('exibe gate de integração e nenhum input manual de baseline em integration_required', () => {
      const onOpenIntegrations = vi.fn();
      const { container } = render(
        <CrescerView
          project={BASE_PROJECT}
          audit={BASE_AUDIT}
          ga4={BASE_GA4}
          events={BASE_EVENTS}
          experiments={[BASE_EXPERIMENT]}
          dataSourceMode="integration_required"
          onOpenIntegrations={onOpenIntegrations}
          onOpenExperiment={vi.fn()}
          onNotify={vi.fn()}
        />
      );

      expect(screen.getByText('Integração GA4 necessária')).toBeInTheDocument();
      expect(
        screen.getByRole('heading', {
          name: /Conecte o Google Analytics 4 para simular receita incremental/i,
        })
      ).toBeInTheDocument();

      // Sem input manual para visitantes, taxa de conversão ou ticket médio
      expect(container.querySelectorAll('input')).toHaveLength(0);
      expect(screen.queryByLabelText(/Visitantes/i)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Conversão base/i)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Ticket médio/i)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Conectar Google Analytics 4' }));
      expect(onOpenIntegrations).toHaveBeenCalledTimes(1);
    });
  });

  describe('AdvancedStatsLab', () => {
    it('navega pelas 3 abas em demo_readonly (incluindo Matriz de Guardrails com primarySummary objeto) sem erro e sem inputs de métricas observadas', async () => {
      const onEvaluateSequential = vi.fn().mockResolvedValue(MOCK_SEQUENTIAL_RESULT);
      const onEvaluateMultiVariant = vi.fn().mockResolvedValue(MOCK_MULTIVARIANT_RESULT);
      const onEvaluateGuardrails = vi.fn().mockResolvedValue(MOCK_GUARDRAIL_RESULT);

      const { container } = render(
        <AdvancedStatsLab
          experiment={BASE_EXPERIMENT}
          baselineRatePct={4.0}
          dataSourceMode="demo_readonly"
          onOpenIntegrations={vi.fn()}
          onEvaluateSequential={onEvaluateSequential}
          onEvaluateMultiVariant={onEvaluateMultiVariant}
          onEvaluateGuardrails={onEvaluateGuardrails}
        />
      );

      // Aba 1: Sequencial (mSPRT)
      expect(screen.getByText('Dados de demonstração')).toBeInTheDocument();
      expect(screen.getByText('Visitantes Controle (A)')).toBeInTheDocument();
      expect(screen.getByText('Conversões Variante (B)')).toBeInTheDocument();
      const seqInputs = container.querySelectorAll('input[type="number"]');
      expect(seqInputs).toHaveLength(1);
      expect(seqInputs[0]).toHaveAttribute('id', expect.stringContaining('seq-tau'));
      expect(
        await screen.findByText(/Armadilha de peeking detectada!/i)
      ).toBeInTheDocument();
      expect(onEvaluateSequential).toHaveBeenCalledTimes(1);

      // Aba 2: Multi-Variantes
      fireEvent.click(screen.getByRole('tab', { name: /Multi-Variantes/i }));
      expect(screen.getByText('Dados de demonstração')).toBeInTheDocument();
      const mvInputs = Array.from(container.querySelectorAll('input[type="number"]'));
      expect(mvInputs.length).toBeGreaterThan(0);
      mvInputs.forEach((input) => {
        expect(input).toHaveAttribute('id', expect.stringContaining('arm-pct-'));
      });
      expect(
        await screen.findByText(/Teste Omnibus Qui-quadrado/i)
      ).toBeInTheDocument();
      expect(onEvaluateMultiVariant).toHaveBeenCalledTimes(1);

      // Aba 3: Guardrails / Matriz de Guardrails (regressão do objeto primarySummary)
      fireEvent.click(screen.getByRole('tab', { name: /Guardrails/i }));
      expect(screen.getByText('Dados de demonstração')).toBeInTheDocument();
      expect(screen.getByText('Métrica Primária de Sucesso')).toBeInTheDocument();
      expect(screen.getByText('Métricas de Guardrail (2)')).toBeInTheDocument();

      const grInputs = Array.from(container.querySelectorAll('input[type="number"]'));
      expect(grInputs).toHaveLength(3); // minDesiredLiftPct + maxAllowedDegradationPct x 2
      grInputs.forEach((input) => {
        expect(input.id).toMatch(/gr-(pri-mde|max-\d+)/);
      });

      expect(
        await screen.findByText(/Ganho promissor, mas há ponto de atenção nos guardrails\./i)
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Taxa de conversão do checkout: 4,00% → 5,00%/i)
      ).toBeInTheDocument();
      expect(screen.getByText('Diagnóstico por Guardrail')).toBeInTheDocument();
      expect(onEvaluateGuardrails).toHaveBeenCalledTimes(1);
    });
  });
});
