import crypto from 'node:crypto';

const AI_TIMEOUT_MS = 20000;
const VALID_STAGES = new Set(['awareness', 'consideration', 'conversion', 'friction']);
const VALID_PRIORITIES = new Set(['alta', 'media', 'baixa']);
const VALID_PARAM_TYPES = new Set(['string', 'number', 'boolean']);
const EVENT_NAME_REGEX = /^[a-z][a-z0-9_]{1,39}$/;

function clip(value, maxLen, fallback = '') {
  const text = String(value ?? fallback)
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return fallback;
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trim()}…` : text;
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampFloat(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num * 10) / 10));
}

function toSnakeCase(input, fallbackPrefix = 'evento_custom') {
  let clean = String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!clean) {
    clean = fallbackPrefix;
  }
  if (!/^[a-z]/.test(clean)) {
    clean = `ev_${clean}`;
  }
  if (clean.length > 40) {
    clean = clean.slice(0, 40).replace(/_+$/g, '');
  }
  if (clean.length < 2) {
    clean = fallbackPrefix;
  }
  return clean;
}

function makeShortId(prefix) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function normalizeParameters(rawParams) {
  const source = Array.isArray(rawParams) ? rawParams : [];
  const list = [];

  for (const param of source.slice(0, 8)) {
    if (!param || typeof param !== 'object') continue;
    const name = toSnakeCase(param.name, 'parametro');
    const type = VALID_PARAM_TYPES.has(param.type) ? param.type : 'string';
    const example = clip(param.example, 60, type === 'number' ? '1' : type === 'boolean' ? 'true' : 'valor');
    const description = clip(param.description, 160, 'Contexto adicional para segmentação no GA4.');
    list.push({ name, type, example, description });
  }

  // Garante compatibilidade estrita com o limite de 2000 caracteres do Firestore.
  while (list.length > 1 && JSON.stringify(list).length > 1950) {
    list.pop();
  }

  return list;
}

function normalizeEvent(raw, projectId, usedNames, idx) {
  if (!raw || typeof raw !== 'object') return null;

  let eventName = toSnakeCase(raw.eventName || raw.name, `evento_${idx + 1}`);
  if (usedNames.has(eventName)) {
    const suffix = `_${idx + 1}`;
    eventName = `${eventName.slice(0, 40 - suffix.length)}${suffix}`;
  }
  if (!EVENT_NAME_REGEX.test(eventName)) {
    eventName = `evento_growth_${idx + 1}`;
  }
  usedNames.add(eventName);

  const funnelStage = VALID_STAGES.has(raw.funnelStage) ? raw.funnelStage : 'consideration';
  const priority = VALID_PRIORITIES.has(raw.priority) ? raw.priority : 'media';
  const parameters = normalizeParameters(raw.parameters);
  let parametersJson = JSON.stringify(parameters);
  if (parametersJson.length > 2000) {
    parametersJson = '[]';
  }

  return {
    id: makeShortId('evt'),
    projectId: clip(projectId, 120, 'local-project'),
    eventName,
    funnelStage,
    priority,
    trigger: clip(
      raw.trigger,
      240,
      'Disparar quando o usuário concluir a interação principal no elemento mapeado.',
    ),
    rationale: clip(
      raw.rationale,
      600,
      'Permite isolar gargalos do funil e acompanhar o impacto real de experimentos A/B no GA4.',
    ),
    parameters,
    parametersJson,
    status: 'proposed',
  };
}

function normalizeExperiment(raw, projectId) {
  if (!raw || typeof raw !== 'object') return null;

  const impact = clampInt(raw.impact, 1, 10, 7);
  const confidence = clampInt(raw.confidence, 1, 10, 7);
  const ease = clampInt(raw.ease, 1, 10, 7);
  const iceScore = impact * confidence * ease;

  return {
    id: makeShortId('exp'),
    projectId: clip(projectId, 120, 'local-project'),
    title: clip(raw.title, 160, 'Experimento de conversão'),
    hypothesis: clip(
      raw.hypothesis,
      800,
      'Se otimizarmos o ponto de fricção identificado, então a taxa de conversão aumentará porque reduzimos a hesitação na decisão.',
    ),
    elementTarget: clip(raw.elementTarget, 120, 'Dobra principal (Hero)'),
    controlCopy: clip(raw.controlCopy, 400, 'Versão atual em produção'),
    variantCopy: clip(raw.variantCopy, 400, 'Versão otimizada com proposta de valor direta'),
    primaryMetric: clip(raw.primaryMetric, 100, 'Taxa de conversão principal'),
    guardrailMetric: clip(raw.guardrailMetric, 100, 'Taxa de rejeição / abandono'),
    impact,
    confidence,
    ease,
    iceScore,
    expectedLiftPct: clampFloat(raw.expectedLiftPct, 0, 200, 12),
    status: 'backlog',
    controlVisitors: 0,
    controlConversions: 0,
    variantVisitors: 0,
    variantConversions: 0,
    learningNote: '',
  };
}

function extractContextSignals(project = {}, audit = {}, ga4 = {}) {
  const goal = project.goal || 'leads';
  const name = clip(project.name || 'Página monitorada', 120);
  const url = clip(project.url || audit?.url || 'https://seusite.com.br', 240);
  const firstH1 = audit?.h1s?.[0] ? clip(audit.h1s[0], 180) : '';
  const heroCta =
    audit?.ctas?.find((c) => c.position === 'hero') || audit?.ctas?.[0] || null;
  const primaryForm = audit?.forms?.[0] || null;
  const maxFields = Math.max(
    0,
    ...((Array.isArray(audit?.forms) ? audit.forms : []).map((f) => Number(f.fieldCount) || 0)),
  );
  const hasPhoneOrCpf = Boolean(
    Array.isArray(audit?.forms) && audit.forms.some((f) => f.hasPhoneOrCpf),
  );
  const trackers = Array.isArray(audit?.detectedTrackers) ? audit.detectedTrackers : [];
  const hasGa4OrGtm = trackers.some((t) => ['GTM', 'ga4', 'gtag'].includes(t));
  const proofCount = Array.isArray(audit?.socialProofSignals)
    ? audit.socialProofSignals.length
    : 0;
  const missingGaps = Array.isArray(ga4?.missingKeyGaps) ? ga4.missingKeyGaps : [];

  return {
    projectId: clip(project.id || 'local-project', 120, 'local-project'),
    goal,
    name,
    url,
    industry: clip(project.industry || 'Digital', 80),
    auditScore: Number.isFinite(Number(audit?.auditScore)) ? Number(audit.auditScore) : 0,
    firstH1,
    heroCtaText: heroCta?.text ? clip(heroCta.text, 90) : '',
    primaryForm,
    maxFields,
    hasPhoneOrCpf,
    trackers,
    hasGa4OrGtm,
    proofCount,
    missingGaps,
    convRate: Number.isFinite(Number(ga4?.conversionRate))
      ? Number(ga4.conversionRate)
      : Number(project.baselineConversionRate) || 2.5,
  };
}

function buildGoalCopyVariant(goal, firstH1) {
  const baseLabel = firstH1 ? `em vez de "${clip(firstH1, 70)}"` : 'na abertura da página';
  switch (goal) {
    case 'saas_trial':
      return `Título focado em resultado e risco zero: "Ative seu teste grátis de 14 dias sem cartão e ganhe previsibilidade na primeira semana" (${baseLabel}).`;
    case 'checkout':
      return `Título reforçando segurança e rapidez: "Finalize seu pedido em menos de 1 minuto com frete transparente e garantia de troca" (${baseLabel}).`;
    case 'demo_booking':
      return `Título executivo orientado a ROI: "Veja em 20 minutos como acelerar suas vendas com uma demonstração guiada para o seu cenário" (${baseLabel}).`;
    case 'engagement':
      return `Título de promessa prática: "Guia direto ao ponto com templates e exemplos aplicáveis ainda hoje" (${baseLabel}).`;
    default:
      return `Título direto de valor + prazo: "Receba um diagnóstico personalizado em até 24h sem compromisso" (${baseLabel}).`;
  }
}

function buildCtaVariant(goal, currentCta) {
  const current = currentCta ? `"${currentCta}"` : 'CTA atual';
  switch (goal) {
    case 'saas_trial':
      return `Trocar ${current} por "Criar conta grátis (sem cartão)" com microtexto "Leva menos de 60 segundos".`;
    case 'checkout':
      return `Trocar ${current} por "Concluir compra com segurança" acompanhado de ícones de Pix/cartão e garantia.`;
    case 'demo_booking':
      return `Trocar ${current} por "Agendar demo de 20 min" com microtexto "Escolha o melhor horário agora".`;
    case 'engagement':
      return `Trocar ${current} por "Quero receber o material completo" com aviso "Grátis • 1 e-mail por semana".`;
    default:
      return `Trocar ${current} por "Solicitar diagnóstico gratuito" com microtexto "Resposta em até 1 dia útil".`;
  }
}

function buildHeuristicRecommendations(project = {}, audit = {}, ga4 = {}, meta = {}) {
  const ctx = extractContextSignals(project, audit, ga4);
  const usedNames = new Set();
  const eventsRaw = [];

  const goalPrimaryEvent = {
    saas_trial: {
      eventName: 'sign_up_start',
      funnelStage: 'consideration',
      trigger: 'Primeiro foco ou clique no formulário de criação de conta trial.',
      rationale: 'Mede a intenção real antes do envio e revela abandono no cadastro.',
      parameters: [
        { name: 'entry_point', type: 'string', example: ctx.heroCtaText || 'hero_cta', description: 'Origem do clique que abriu o cadastro.' },
        { name: 'plan_selected', type: 'string', example: 'pro_mensal', description: 'Plano pré-selecionado, se houver.' },
      ],
    },
    checkout: {
      eventName: 'add_payment_info',
      funnelStage: 'conversion',
      trigger: 'Seleção do método de pagamento (Pix, cartão ou boleto) no checkout.',
      rationale: 'Isola desistências causadas por taxa, parcela ou confiança no pagamento.',
      parameters: [
        { name: 'payment_type', type: 'string', example: 'pix', description: 'Meio de pagamento escolhido.' },
        { name: 'value', type: 'number', example: '199.90', description: 'Valor total do carrinho em reais.' },
      ],
    },
    demo_booking: {
      eventName: 'calendar_open',
      funnelStage: 'consideration',
      trigger: 'Abertura da agenda ou modal de escolha de horário para demonstração.',
      rationale: 'Diferencia curiosos de leads prontos para falar com o time comercial.',
      parameters: [
        { name: 'cta_location', type: 'string', example: 'hero', description: 'Seção da página que abriu o calendário.' },
        { name: 'team_size', type: 'string', example: '11_50', description: 'Porte declarado antes da agenda.' },
      ],
    },
    engagement: {
      eventName: 'scroll_90',
      funnelStage: 'consideration',
      trigger: 'Quando o leitor atinge 90% da profundidade vertical do conteúdo.',
      rationale: 'Identifica quais páginas realmente retêm leitura até o convite final.',
      parameters: [
        { name: 'content_group', type: 'string', example: 'guia_pratico', description: 'Categoria editorial do conteúdo.' },
        { name: 'reading_time_sec', type: 'number', example: '145', description: 'Tempo decorrido em segundos.' },
      ],
    },
    leads: {
      eventName: 'form_start',
      funnelStage: 'consideration',
      trigger: 'Primeiro foco em qualquer campo do formulário principal de captura.',
      rationale: 'Separa falta de interesse na oferta de atrito real no preenchimento.',
      parameters: [
        { name: 'form_id', type: 'string', example: ctx.primaryForm?.id || 'lead_principal', description: 'Identificador do formulário.' },
        { name: 'field_count', type: 'number', example: String(ctx.maxFields || 4), description: 'Quantidade de campos exibidos.' },
      ],
    },
  };

  // 1. Evento de CTA na primeira dobra (ancorado no texto real extraído da página).
  eventsRaw.push({
    eventName: ctx.missingGaps.includes('cta_demo_click') ? 'cta_demo_click' : 'cta_hero_click',
    funnelStage: 'awareness',
    priority: 'alta',
    trigger: ctx.heroCtaText
      ? `Clique no CTA principal "${ctx.heroCtaText}" ou em botões da primeira dobra.`
      : 'Clique no botão de ação principal visível no topo (hero) da página.',
    rationale: ctx.hasGa4OrGtm
      ? 'Comprova quantos visitantes avançam da promessa inicial para a etapa de decisão.'
      : 'Trackers GTM/GA4 não apareceram no HTML inicial; mapear o CTA principal deve ser o primeiro marco de mensuração.',
    parameters: [
      { name: 'cta_text', type: 'string', example: ctx.heroCtaText || 'Comecar agora', description: 'Texto exato exibido no botão clicado.' },
      { name: 'cta_position', type: 'string', example: 'hero', description: 'Posição estrutural na página (hero, body, footer).' },
    ],
  });

  // 2. Evento prioritário específico do objetivo.
  eventsRaw.push({
    ...goalPrimaryEvent[ctx.goal] || goalPrimaryEvent.leads,
    priority: 'alta',
  });

  // 3. Evento de fricção / erro baseado no formulário real ou lacuna do GA4.
  const errorEventName = ctx.goal === 'checkout' ? 'checkout_error' : 'form_error';
  eventsRaw.push({
    eventName: errorEventName,
    funnelStage: 'friction',
    priority: 'alta',
    trigger:
      ctx.hasPhoneOrCpf
        ? 'Erro de validação ao preencher campos sensíveis (telefone/CPF) ou ao tentar enviar o formulário.'
        : 'Qualquer erro de validação front-end ou falha de envio retornada pelo formulário/checkout.',
    rationale:
      ctx.maxFields >= 5
        ? `Formulário com ${ctx.maxFields} campos tende a gerar erros silenciosos que explicam abandono antes da conversão.`
        : 'Medir erros de validação revela perdas imediatas que não aparecem em visualizações de página.',
    parameters: [
      { name: 'field_name', type: 'string', example: ctx.hasPhoneOrCpf ? 'telefone' : 'email', description: 'Campo onde ocorreu a falha.' },
      { name: 'error_type', type: 'string', example: 'formato_invalido', description: 'Código padronizado do erro exibido.' },
    ],
  });

  // 4. Evento secundário a partir de gaps reais do GA4.
  if (ctx.missingGaps.includes('pricing_view')) {
    eventsRaw.push({
      eventName: 'pricing_view',
      funnelStage: 'consideration',
      priority: 'alta',
      trigger: 'Quando a seção ou página de planos/preços fica 50% visível na tela por 2 segundos.',
      rationale: 'Lacuna detectada no GA4: sem esse evento não dá para separar quem desistiu antes ou depois de ver o preço.',
      parameters: [
        { name: 'billing_cycle', type: 'string', example: 'mensal', description: 'Ciclo exibido por padrão ao visitante.' },
        { name: 'scroll_depth_pct', type: 'number', example: '55', description: 'Profundidade aproximada da página.' },
      ],
    });
  } else if (ctx.goal === 'checkout' && ctx.missingGaps.includes('add_shipping_info')) {
    eventsRaw.push({
      eventName: 'add_shipping_info',
      funnelStage: 'consideration',
      priority: 'alta',
      trigger: 'Após o cálculo de frete ou seleção da modalidade de entrega no checkout.',
      rationale: 'Lacuna detectada no GA4: frete inesperado costuma ser um dos maiores motivos de abandono de carrinho.',
      parameters: [
        { name: 'shipping_tier', type: 'string', example: 'expresso', description: 'Modalidade de entrega escolhida.' },
        { name: 'shipping_value', type: 'number', example: '19.90', description: 'Valor do frete cotado.' },
      ],
    });
  } else {
    eventsRaw.push({
      eventName: ctx.goal === 'leads' ? 'whatsapp_click' : 'scroll_50',
      funnelStage: 'consideration',
      priority: 'media',
      trigger:
        ctx.goal === 'leads'
          ? 'Clique em link, botão flutuante ou atalho para WhatsApp comercial.'
          : 'Quando o visitante alcança 50% da altura útil da página.',
      rationale:
        ctx.goal === 'leads'
          ? 'Evita perder atribuição de conversões que saem da landing page para atendimento direto.'
          : 'Distingue visitantes que consumiram a proposta de valor daqueles que apenas abriram a página.',
      parameters: [
        { name: 'section_name', type: 'string', example: 'beneficios', description: 'Seção de origem da interação.' },
        { name: 'device_category', type: 'string', example: 'mobile', description: 'Categoria do dispositivo.' },
      ],
    });
  }

  // 5. Evento de interação com prova social / objeções.
  eventsRaw.push({
    eventName: 'social_proof_view',
    funnelStage: 'consideration',
    priority: ctx.proofCount < 2 ? 'alta' : 'media',
    trigger: 'Visualização da seção de depoimentos, cases, avaliações ou garantias por ao menos 2 segundos.',
    rationale:
      ctx.proofCount < 2
        ? 'A auditoria detectou poucos sinais de prova social; medir exposição permite validar o ganho ao reforçá-los.'
        : 'Permite correlacionar exposição a depoimentos com aumento na taxa de conversão final.',
    parameters: [
      { name: 'proof_type', type: 'string', example: 'depoimento_cliente', description: 'Tipo de evidência visualizada.' },
      { name: 'visible_signals', type: 'number', example: String(ctx.proofCount || 1), description: 'Quantidade de elementos visíveis.' },
    ],
  });

  // 6. Evento de conversão final consolidado (para garantir key event consistente).
  const finalConvMap = {
    saas_trial: 'sign_up',
    checkout: 'purchase',
    demo_booking: 'demo_booked',
    engagement: 'newsletter_signup',
    leads: 'generate_lead',
  };
  const finalEvent = finalConvMap[ctx.goal] || 'generate_lead';
  eventsRaw.push({
    eventName: finalEvent,
    funnelStage: 'conversion',
    priority: 'alta',
    trigger: 'Exclusivamente na confirmação bem-sucedida da ação principal (ex.: página/estado de obrigado).',
    rationale: 'Garante métrica-chave confiável para atribuir receita, mídia paga e vitória estatística nos testes A/B.',
    parameters: [
      { name: 'value', type: 'number', example: String(Number(project.avgOrderValue) || 120), description: 'Valor estimado da conversão em reais.' },
      { name: 'currency', type: 'string', example: 'BRL', description: 'Moeda padrão da operação.' },
    ],
  });

  const events = eventsRaw
    .map((ev, idx) => normalizeEvent(ev, ctx.projectId, usedNames, idx))
    .filter(Boolean);

  // Hipóteses de experimentos A/B ancoradas nos elementos reais da página.
  const experimentsRaw = [
    {
      title: 'Reforçar clareza e risco zero na proposta de valor (Hero H1)',
      hypothesis: `Se substituirmos o título principal atual por uma promessa orientada a resultado e baixo risco, então a taxa de clique no CTA e de conversão aumentará, porque o visitante entende o benefício nos primeiros 5 segundos.`,
      elementTarget: 'Headline principal (H1)',
      controlCopy: ctx.firstH1 || 'Título principal atual sem proposta quantificada',
      variantCopy: buildGoalCopyVariant(ctx.goal, ctx.firstH1),
      primaryMetric: ctx.goal === 'checkout' ? 'Taxa de adição ao carrinho' : 'Taxa de conversão principal',
      guardrailMetric: 'Taxa de rejeição na primeira dobra',
      impact: 8,
      confidence: 8,
      ease: 9,
      expectedLiftPct: 14,
    },
    {
      title: 'Otimizar copy do CTA principal com redução de ansiedade',
      hypothesis: `Se trocarmos a chamada ${ctx.heroCtaText ? `"${ctx.heroCtaText}"` : 'do botão principal'} por um texto orientado ao benefício com microcopy de segurança, então mais visitantes avançarão para o próximo passo do funil, porque reduzimos a hesitação no clique.`,
      elementTarget: 'CTA principal (Hero)',
      controlCopy: ctx.heroCtaText || 'Botão de ação principal atual',
      variantCopy: buildCtaVariant(ctx.goal, ctx.heroCtaText),
      primaryMetric: 'Taxa de clique no CTA principal',
      guardrailMetric: 'Taxa de conclusão após o clique',
      impact: 7,
      confidence: 8,
      ease: 9,
      expectedLiftPct: 11,
    },
    {
      title:
        ctx.maxFields >= 4 || ctx.hasPhoneOrCpf
          ? 'Reduzir fricção do formulário removendo campos sensíveis iniciais'
          : 'Simplificar o primeiro passo de conversão (captura progressiva)',
      hypothesis:
        ctx.maxFields >= 4 || ctx.hasPhoneOrCpf
          ? `Se reduzirmos os ${ctx.maxFields || 5} campos atuais${ctx.hasPhoneOrCpf ? ' (adiando telefone/CPF)' : ''} para um passo inicial enxuto, então a conclusão do envio aumentará, porque diminuímos o esforço percebido.`
          : 'Se introduzirmos uma etapa inicial com apenas 1 a 2 campos essenciais (e-mail ou objetivo), então aumentaremos os inícios e envios de conversão, porque a barreira de entrada fica menor.',
      elementTarget: ctx.primaryForm ? 'Formulário principal de conversão' : 'Fluxo de captura inicial',
      controlCopy: ctx.primaryForm
        ? `Formulário com ${ctx.maxFields} campo(s)${ctx.hasPhoneOrCpf ? ', exigindo telefone/CPF' : ''}${ctx.primaryForm.submitText ? ` e botão "${ctx.primaryForm.submitText}"` : ''}.`
        : 'Entrada atual exigindo múltiplos cliques antes da captura.',
      variantCopy:
        ctx.hasPhoneOrCpf
          ? 'Solicitar apenas Nome e E-mail corporativo no passo 1; deixar telefone/WhatsApp opcional no passo 2 de boas-vindas.'
          : 'Exibir no máximo 3 campos obrigatórios com validação em tempo real e resumo claro do próximo passo.',
      primaryMetric: 'Taxa de envio concluído',
      guardrailMetric: 'Qualidade / taxa de erro do lead',
      impact: 9,
      confidence: 8,
      ease: 6,
      expectedLiftPct: 18,
    },
    {
      title: 'Posicionar prova social e garantias ao lado do ponto de decisão',
      hypothesis: `Se adicionarmos prova social específica próxima ao CTA principal (${ctx.proofCount} sinal(is) detectado(s) hoje), então a conversão aumentará, porque reduzimos objeções de confiança antes da ação.`,
      elementTarget: 'Bloco adjacente ao CTA / seção de oferta',
      controlCopy:
        ctx.proofCount > 0
          ? `${ctx.proofCount} sinal(is) de prova social dispersos ao longo da página.`
          : 'Ausência de depoimentos, métricas de clientes ou selos visíveis junto ao CTA.',
      variantCopy:
        'Exibir faixa compacta logo abaixo do CTA: "Mais de 450 times ativos • Nota 4,9/5 • LGPD e cancelamento simples".',
      primaryMetric: 'Taxa de conversão principal',
      guardrailMetric: 'Tempo de carregamento / LCP',
      impact: 8,
      confidence: 7,
      ease: 8,
      expectedLiftPct: 12,
    },
    {
      title:
        ctx.goal === 'checkout'
          ? 'Destacar transparência de frete e Pix antes da etapa de pagamento'
          : 'Adicionar barra fixa mobile com CTA contextual após rolagem',
      hypothesis:
        ctx.goal === 'checkout'
          ? 'Se mostrarmos prazo de entrega e desconto no Pix já na primeira dobra do carrinho, então menos usuários abandonarão ao iniciar o checkout, porque eliminamos surpresas de custo.'
          : 'Se ativarmos uma barra fixa discreta no mobile após 40% de scroll, então aumentaremos os cliques no CTA de visitantes engajados, porque a ação permanece acessível durante a leitura.',
      elementTarget: ctx.goal === 'checkout' ? 'Resumo do carrinho / checkout' : 'Rodapé fixo (Mobile)',
      controlCopy:
        ctx.goal === 'checkout'
          ? 'Informações de frete e condição de pagamento reveladas apenas nas etapas finais.'
          : 'CTA visível apenas no topo e no final da página.',
      variantCopy:
        ctx.goal === 'checkout'
          ? 'Bloco compacto com simulador de frete rápido, selo "Pix com aprovação imediata" e política de troca fácil.'
          : 'Barra fixa mobile exibida após rolagem com resumo da oferta e botão direto para conversão.',
      primaryMetric: ctx.goal === 'checkout' ? 'Taxa de conclusão de checkout' : 'Taxa de conversão mobile',
      guardrailMetric: 'Taxa de saída imediata (mobile)',
      impact: 7,
      confidence: 7,
      ease: 7,
      expectedLiftPct: 10,
    },
  ];

  const experiments = experimentsRaw
    .map((exp) => normalizeExperiment(exp, ctx.projectId))
    .filter(Boolean)
    .sort((a, b) => b.iceScore - a.iceScore);

  const gapText =
    ctx.missingGaps.length > 0
      ? `Lacunas prioritárias no GA4: ${ctx.missingGaps.slice(0, 4).join(', ')}.`
      : 'Cobertura básica do GA4 detectada; foco em microconversões e qualidade de parâmetros.';

  const executiveSummary = clip(
    `Diagnóstico de "${ctx.name}" (${ctx.auditScore}/100, conversão base de ${ctx.convRate}%). ${gapText} Priorizamos ${events.length} eventos GA4 em snake_case e ${experiments.length} experimentos A/B ordenados por ICE com base nos elementos reais da página${ctx.heroCtaText ? ` (CTA "${ctx.heroCtaText}")` : ''}.`,
    700,
  );

  return {
    source: meta.source || 'heuristic_local',
    modelLabel: meta.modelLabel || 'Motor Heurístico TupiniRocket (local)',
    executiveSummary,
    ...(meta.warning ? { warning: meta.warning } : {}),
    events,
    experiments,
    generatedAt: new Date().toISOString(),
  };
}

function buildPrompt(project = {}, audit = {}, ga4 = {}) {
  const safeContext = {
    project: {
      name: project.name || '',
      url: project.url || audit?.url || '',
      goal: project.goal || 'leads',
      industry: project.industry || '',
      monthlyVisitors: Number(project.monthlyVisitors) || 0,
      baselineConversionRate: Number(project.baselineConversionRate) || 0,
      avgOrderValue: Number(project.avgOrderValue) || 0,
    },
    audit: {
      auditScore: audit?.auditScore,
      title: audit?.title,
      metaDescription: audit?.metaDescription,
      h1s: (audit?.h1s || []).slice(0, 3),
      h2s: (audit?.h2s || []).slice(0, 6),
      ctas: (audit?.ctas || []).slice(0, 6),
      forms: (audit?.forms || []).slice(0, 4),
      socialProofSignals: (audit?.socialProofSignals || []).slice(0, 5),
      detectedTrackers: audit?.detectedTrackers || [],
      findings: (audit?.findings || []).slice(0, 6),
    },
    ga4: {
      source: ga4?.source,
      sessions: ga4?.sessions,
      conversionRate: ga4?.conversionRate,
      engagementRate: ga4?.engagementRate,
      bounceRate: ga4?.bounceRate,
      existingEvents: (ga4?.existingEvents || []).slice(0, 10),
      missingKeyGaps: ga4?.missingKeyGaps || [],
      funnel: (ga4?.funnel || []).slice(0, 5),
    },
  };

  return `Você é um especialista sênior em Growth Analytics, mensuração GA4 e experimentação A/B da plataforma TupiniRocket.
Analise os dados reais abaixo da página e responda EXCLUSIVAMENTE em JSON válido em português do Brasil claro para gestores, POs e profissionais de dados.

Regras obrigatórias:
- "executiveSummary": resumo executivo de 2 a 3 frases objetivas.
- "events": de 5 a 7 eventos GA4 recomendados. Cada item deve ter:
  - "eventName": snake_case estrito (regex ^[a-z][a-z0-9_]{1,39}$)
  - "funnelStage": "awareness" | "consideration" | "conversion" | "friction"
  - "priority": "alta" | "media" | "baixa"
  - "trigger": regra clara de disparo (máx. 240 chars)
  - "rationale": justificativa analítica ligada ao objetivo e lacunas (máx. 600 chars)
  - "parameters": array com 2 a 4 objetos { "name", "type" ("string"|"number"|"boolean"), "example", "description" }
- "experiments": de 4 a 5 hipóteses de teste A/B. Cite os textos reais (H1, CTA, formulário) encontrados na auditoria em "controlCopy". Cada item deve ter:
  - "title" (máx. 160 chars)
  - "hypothesis": no formato "Se fizermos X, então Y, porque Z" (máx. 800 chars)
  - "elementTarget" (máx. 120 chars)
  - "controlCopy" (máx. 400 chars)
  - "variantCopy" (máx. 400 chars)
  - "primaryMetric" (máx. 100 chars)
  - "guardrailMetric" (máx. 100 chars)
  - "impact": inteiro 1..10
  - "confidence": inteiro 1..10
  - "ease": inteiro 1..10
  - "expectedLiftPct": número 0..200

Dados de contexto:
${JSON.stringify(safeContext, null, 2)}`;
}

function parseJsonFromLlm(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Resposta vazia do provedor de IA.');
  }
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

async function callGemini(apiKey, prompt) {
  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
  const response = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini retornou HTTP ${response.status}.`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  return parseJsonFromLlm(text);
}

async function callOpenAi(apiKey, prompt) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Você é um especialista sênior em CRO, GA4 e experimentação A/B. Responda apenas JSON válido em português do Brasil.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`OpenAI retornou HTTP ${response.status}.`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  return parseJsonFromLlm(text);
}

function normalizeLlmResponse(parsed, projectId, source, modelLabel) {
  const usedNames = new Set();
  const events = (Array.isArray(parsed?.events) ? parsed.events : [])
    .slice(0, 7)
    .map((ev, idx) => normalizeEvent(ev, projectId, usedNames, idx))
    .filter(Boolean);

  const experiments = (Array.isArray(parsed?.experiments) ? parsed.experiments : [])
    .slice(0, 5)
    .map((exp) => normalizeExperiment(exp, projectId))
    .filter(Boolean)
    .sort((a, b) => b.iceScore - a.iceScore);

  if (events.length === 0 || experiments.length === 0) {
    throw new Error('O JSON retornado pela IA não contém eventos e experimentos válidos.');
  }

  return {
    source,
    modelLabel,
    executiveSummary: clip(
      parsed.executiveSummary,
      700,
      'Plano de mensuração GA4 e experimentos A/B gerados com base na auditoria da página e nos dados do funil.',
    ),
    events,
    experiments,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateGrowthRecommendations({
  project = {},
  audit = {},
  ga4 = {},
  provider = 'local',
  apiKey = '',
} = {}) {
  const cleanProvider = String(provider || 'local').trim().toLowerCase();
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  const projectId = clip(project?.id || 'local-project', 120, 'local-project');

  if (!cleanKey || (cleanProvider !== 'gemini' && cleanProvider !== 'openai')) {
    return buildHeuristicRecommendations(project, audit, ga4, {
      source: 'heuristic_local',
      modelLabel: 'Motor Heurístico TupiniRocket (local)',
    });
  }

  const prompt = buildPrompt(project, audit, ga4);

  try {
    if (cleanProvider === 'gemini') {
      const parsed = await callGemini(cleanKey, prompt);
      return normalizeLlmResponse(parsed, projectId, 'gemini', 'Gemini 2.5 Flash');
    }

    const parsed = await callOpenAi(cleanKey, prompt);
    return normalizeLlmResponse(parsed, projectId, 'openai', 'OpenAI GPT-4o mini');
  } catch (err) {
    // Nunca inclui chaves de API ou stack traces no aviso retornado.
    const reason =
      err?.name === 'TimeoutError' || err?.name === 'AbortError'
        ? 'tempo limite de 20s excedido'
        : 'falha na resposta do provedor configurado';
    return buildHeuristicRecommendations(project, audit, ga4, {
      source: 'heuristic_fallback',
      modelLabel: 'Motor Heurístico TupiniRocket (fallback)',
      warning: `Não foi possível concluir a geração via ${cleanProvider === 'gemini' ? 'Gemini' : 'OpenAI'} (${reason}). Exibindo recomendações contextuais locais.`,
    });
  }
}
