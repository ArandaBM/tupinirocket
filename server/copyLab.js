import crypto from 'node:crypto';

const COPY_AI_TIMEOUT_MS = 12000;

const FRAMEWORKS = [
  {
    key: 'social_proof',
    label: 'Prova Social',
    defaultTrigger: 'Validação social & confiança coletiva',
  },
  {
    key: 'risk_reversal',
    label: 'Redução de Risco & Fricção',
    defaultTrigger: 'Aversão à perda & segurança na decisão',
  },
  {
    key: 'urgency_clarity',
    label: 'Urgência & Clareza de Valor',
    defaultTrigger: 'Especificidade & custo de adiar a ação',
  },
];

const FRAMEWORK_MAP = new Map(FRAMEWORKS.map((item) => [item.key, item]));

function clip(value, maxLen, fallback = '') {
  const text = String(value ?? fallback)
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return fallback;
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trim()}…` : text;
}

function clampFloat(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num * 10) / 10));
}

function makeCopyId() {
  return `cpy_${crypto.randomUUID().slice(0, 8)}`;
}

function detectElementMode(elementTarget) {
  const target = String(elementTarget || '').toLowerCase();
  if (/(cta|bot[ãa]o|button|link de a[çc][ãa]o|chamada)/.test(target)) return 'cta';
  if (/(form|formul[áa]rio|cadastro|campo|checkout)/.test(target)) return 'form';
  return 'headline';
}

function extractProofSnippet(audit = {}) {
  const list = Array.isArray(audit?.socialProofSignals) ? audit.socialProofSignals : [];
  const first = list.find((s) => typeof s === 'string' && s.trim().length >= 8);
  return first ? clip(first, 95) : '';
}

function getGoalPhrases(goal) {
  switch (goal) {
    case 'saas_trial':
      return {
        actionShort: 'Começar teste grátis',
        benefit: 'ganhar previsibilidade no funil ainda na primeira semana',
        riskFree: '14 dias grátis, sem cartão e cancelamento em 1 clique',
        urgency: 'ative em menos de 60 segundos e veja os primeiros dados hoje',
        audienceFallback: 'times de produto e crescimento',
      };
    case 'checkout':
      return {
        actionShort: 'Finalizar compra segura',
        benefit: 'receber seu pedido rápido com total transparência',
        riskFree: 'troca grátis em 30 dias e aprovação imediata no Pix',
        urgency: 'garanta seu pedido agora com envio prioritário e frete claro',
        audienceFallback: 'clientes que já compraram com entrega garantida',
      };
    case 'demo_booking':
      return {
        actionShort: 'Agendar demo de 20 min',
        benefit: 'mapear oportunidades reais de receita para o seu funil',
        riskFree: 'sem compromisso comercial — direto com especialista',
        urgency: 'reserve um horário ainda esta semana e receba o diagnóstico na hora',
        audienceFallback: 'operações B2B que buscam acelerar vendas',
      };
    case 'engagement':
      return {
        actionShort: 'Receber guia grátis',
        benefit: 'aplicar templates e playbooks prontos ainda hoje',
        riskFree: '100% gratuito, 1 envio por semana e saída em 1 clique',
        urgency: 'acesse a edição desta semana antes do próximo fechamento',
        audienceFallback: 'gestores, POs e profissionais de dados',
      };
    default:
      return {
        actionShort: 'Solicitar diagnóstico grátis',
        benefit: 'destravar mais leads qualificados com foco no que gera retorno',
        riskFree: 'sem compromisso, dados protegidos pela LGPD',
        urgency: 'receba um plano prático em até 24h úteis',
        audienceFallback: 'empresas que aceleram aquisição e conversão',
      };
  }
}

function buildLocalVariations(project = {}, experiment = {}, audit = {}, meta = {}) {
  const goal = typeof project?.goal === 'string' && project.goal.trim() ? project.goal.trim() : 'leads';
  const industryRaw = clip(project?.industry || '', 60);
  const industrySuffix = industryRaw ? ` em ${industryRaw}` : '';
  const elementTarget = clip(experiment?.elementTarget || 'Dobra principal (Hero)', 120);
  const controlCopy = clip(experiment?.controlCopy || '', 220);
  const variantHint = clip(experiment?.variantCopy || '', 180);
  const elementMode = detectElementMode(elementTarget);
  const proofSnippet = extractProofSnippet(audit);
  const gp = getGoalPhrases(goal);

  const audienceText = industryRaw
    ? `operações de ${industryRaw}`
    : gp.audienceFallback;
  const controlRef = controlCopy ? ` Frente à versão atual ("${clip(controlCopy, 90)}"),` : '';
  const variantRef = variantHint ? ` Complementa o teste planejado ("${clip(variantHint, 70)}").` : '';

  let socialHeadline;
  let riskHeadline;
  let urgencyHeadline;
  let socialSub;
  let riskSub;
  let urgencySub;

  if (elementMode === 'cta') {
    socialHeadline = proofSnippet
      ? `${gp.actionShort} — escolha validada`
      : `${gp.actionShort} com quem já converte`;
    socialSub = proofSnippet
      ? `Exiba logo abaixo: "${proofSnippet}"`
      : `Microtexto sugerido: "Recomendado por ${audienceText}"`;

    riskHeadline = `${gp.actionShort} (sem compromisso)`;
    riskSub = `Microtexto sugerido: "${gp.riskFree}"`;

    urgencyHeadline = `${gp.actionShort} agora`;
    urgencySub = `Microtexto sugerido: "Leva menos de 1 minuto • ${gp.urgency}"`;
  } else if (elementMode === 'form') {
    socialHeadline = proofSnippet
      ? `Preencha apenas o essencial — ${proofSnippet}`
      : `Passo rápido usado por ${audienceText} para ${gp.benefit}`;
    socialSub = 'Reduza campos visíveis ao essencial e posicione nota ou selo de clientes ao lado do botão.';

    riskHeadline = `Comece em 2 passos rápidos (${gp.riskFree})`;
    riskSub = 'Peça apenas Nome e E-mail no passo 1; adie campos sensíveis para a confirmação.';

    urgencyHeadline = `Conclua em menos de 45 segundos e ${gp.urgency}`;
    urgencySub = 'Use indicador de etapa "Passo 1 de 2" com barra de progresso curta.';
  } else {
    socialHeadline = proofSnippet
      ? `${proofSnippet}: veja como ${audienceText} conseguem ${gp.benefit}`
      : `A escolha de ${audienceText} para ${gp.benefit}`;
    socialSub = proofSnippet
      ? 'Reforce o dado real da auditoria com logotipo de cliente ou cargo do avaliador.'
      : `Combine uma métrica concreta de clientes${industrySuffix} com garantia próxima ao CTA.`;

    riskHeadline = `Conquiste mais resultado${industrySuffix} com risco zero: ${gp.riskFree}`;
    riskSub = `Elimine objeções financeiras e de privacidade já na primeira dobra (${elementTarget}).`;

    urgencyHeadline = `Pare de perder conversão${industrySuffix}: ${gp.urgency}`;
    urgencySub = 'Deixe o prazo de resultado explícito no subtítulo para acelerar a decisão imediata.';
  }

  const variations = [
    {
      id: makeCopyId(),
      framework: 'social_proof',
      frameworkLabel: 'Prova Social',
      headlineOrCopy: clip(socialHeadline, 400),
      subcopyHint: clip(socialSub, 260),
      psychologicalTrigger: 'Validação social & confiança coletiva',
      rationale: clip(
        `${controlRef || 'Nesta variação,'} ancora a decisão em evidência real${proofSnippet ? ` ("${proofSnippet}")` : ` voltada a ${audienceText}`}, reduzindo ceticismo antes do clique.${variantRef}`,
        500,
      ),
      estimatedLiftPct: proofSnippet ? 13.5 : 10.5,
    },
    {
      id: makeCopyId(),
      framework: 'risk_reversal',
      frameworkLabel: 'Redução de Risco & Fricção',
      headlineOrCopy: clip(riskHeadline, 400),
      subcopyHint: clip(riskSub, 260),
      psychologicalTrigger: 'Aversão à perda & segurança na decisão',
      rationale: clip(
        `${controlRef || 'Nesta variação,'} remove a principal barreira de hesitação em ${elementTarget} ao explicitar "${gp.riskFree}" antes da ação.${variantRef}`,
        500,
      ),
      estimatedLiftPct: 14.0,
    },
    {
      id: makeCopyId(),
      framework: 'urgency_clarity',
      frameworkLabel: 'Urgência & Clareza de Valor',
      headlineOrCopy: clip(urgencyHeadline, 400),
      subcopyHint: clip(urgencySub, 260),
      psychologicalTrigger: 'Especificidade & custo de adiar a ação',
      rationale: clip(
        `${controlRef || 'Nesta variação,'} troca promessas amplas por benefício direto + prazo objetivo (${gp.urgency}), estimulando ação imediata sem apelo artificial.${variantRef}`,
        500,
      ),
      estimatedLiftPct: 11.5,
    },
  ];

  return {
    source: meta.source || 'heuristic_local',
    modelLabel: meta.modelLabel || 'Copy Lab Heurístico TupiniRocket (local)',
    ...(meta.warning ? { warning: meta.warning } : {}),
    variations,
    generatedAt: new Date().toISOString(),
  };
}

function buildCopyPrompt(project = {}, experiment = {}, audit = {}) {
  const safeContext = {
    project: {
      name: clip(project?.name || '', 120),
      goal: clip(project?.goal || 'leads', 40),
      industry: clip(project?.industry || '', 80),
    },
    experiment: {
      title: clip(experiment?.title || '', 160),
      elementTarget: clip(experiment?.elementTarget || 'Dobra principal (Hero)', 120),
      controlCopy: clip(experiment?.controlCopy || '', 400),
      variantCopy: clip(experiment?.variantCopy || '', 400),
      hypothesis: clip(experiment?.hypothesis || '', 400),
    },
    audit: {
      h1: clip(audit?.h1s?.[0] || '', 180),
      heroCta: clip(
        audit?.ctas?.find?.((c) => c.position === 'hero')?.text || audit?.ctas?.[0]?.text || '',
        90,
      ),
      socialProofSignals: (Array.isArray(audit?.socialProofSignals) ? audit.socialProofSignals : []).slice(0, 5),
    },
  };

  return `Você é um copywriter sênior especialista em CRO da plataforma TupiniRocket.
Escreva EXATAMENTE 3 variações distintas de copy em português do Brasil natural e persuasivo (sem exageros ou clichês), respondendo EXCLUSIVAMENTE em JSON válido.

Use exatamente estes 3 valores no campo "framework" (um de cada):
1. "social_proof" (Prova Social)
2. "risk_reversal" (Redução de Risco & Fricção)
3. "urgency_clarity" (Urgência & Clareza de Valor)

Formato obrigatório:
{
  "variations": [
    {
      "framework": "social_proof",
      "headlineOrCopy": "texto pronto para teste (máx. 400 caracteres)",
      "subcopyHint": "microcopy complementar ou dica de apoio (máx. 260 caracteres)",
      "psychologicalTrigger": "gatilho mental principal (máx. 120 caracteres)",
      "rationale": "por que esta variação deve superar o controle (máx. 500 caracteres)",
      "estimatedLiftPct": 12.5
    }
  ]
}

Contexto real do experimento:
${JSON.stringify(safeContext, null, 2)}`;
}

function parseJsonFromLlm(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('EMPTY_LLM_RESPONSE');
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
    signal: AbortSignal.timeout(COPY_AI_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.65,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const err = new Error('UPSTREAM_HTTP_ERROR');
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  return parseJsonFromLlm(text);
}

async function callOpenAi(apiKey, prompt) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(COPY_AI_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.65,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Você é um especialista sênior em copywriting para CRO. Responda apenas JSON válido em português do Brasil.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!response.ok) {
    const err = new Error('UPSTREAM_HTTP_ERROR');
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  return parseJsonFromLlm(text);
}

function normalizeLlmVariations(parsed, source, modelLabel) {
  const rawList = Array.isArray(parsed?.variations) ? parsed.variations : [];
  const byFramework = new Map();

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const fw = typeof item.framework === 'string' ? item.framework.trim().toLowerCase() : '';
    if (!FRAMEWORK_MAP.has(fw) || byFramework.has(fw)) continue;

    const headlineOrCopy = clip(item.headlineOrCopy, 400);
    if (!headlineOrCopy) continue;

    const fwDef = FRAMEWORK_MAP.get(fw);
    byFramework.set(fw, {
      id: makeCopyId(),
      framework: fwDef.key,
      frameworkLabel: fwDef.label,
      headlineOrCopy,
      subcopyHint: clip(item.subcopyHint, 260, 'Teste junto à dobra principal com contraste claro.'),
      psychologicalTrigger: clip(item.psychologicalTrigger, 120, fwDef.defaultTrigger),
      rationale: clip(
        item.rationale,
        500,
        'Variação gerada para contrastar o ângulo persuasivo frente à versão controle.',
      ),
      estimatedLiftPct: clampFloat(item.estimatedLiftPct, 0, 100, 11),
    });
  }

  // Exige as 3 variações obrigatórias; caso contrário aciona fallback seguro.
  if (byFramework.size !== FRAMEWORKS.length) {
    throw new Error('INCOMPLETE_VARIATIONS');
  }

  const variations = FRAMEWORKS.map((fw) => byFramework.get(fw.key));
  return {
    source,
    modelLabel,
    variations,
    generatedAt: new Date().toISOString(),
  };
}

function classifyErrorReason(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return 'tempo limite de 12s excedido';
  }
  if (err?.status === 401 || err?.status === 403) {
    return 'chave inválida ou acesso recusado pelo provedor';
  }
  if (err?.message === 'INCOMPLETE_VARIATIONS' || err?.message === 'EMPTY_LLM_RESPONSE' || err instanceof SyntaxError) {
    return 'resposta incompleta ou fora do formato esperado';
  }
  return 'falha na comunicação com o provedor configurado';
}

export async function generateCopyVariations({
  project = {},
  experiment = {},
  audit = {},
  provider = 'local',
  apiKey = '',
} = {}) {
  const cleanProvider = String(provider || 'local').trim().toLowerCase();
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';

  if (cleanProvider !== 'gemini' && cleanProvider !== 'openai') {
    return buildLocalVariations(project, experiment, audit, {
      source: 'heuristic_local',
      modelLabel: 'Copy Lab Heurístico TupiniRocket (local)',
    });
  }

  const providerLabel = cleanProvider === 'gemini' ? 'Gemini' : 'OpenAI';

  if (!cleanKey) {
    return buildLocalVariations(project, experiment, audit, {
      source: 'heuristic_fallback',
      modelLabel: 'Copy Lab Heurístico TupiniRocket (fallback)',
      warning: `Chave de API ausente para ${providerLabel}. Exibindo 3 variações contextuais geradas localmente.`,
    });
  }

  const prompt = buildCopyPrompt(project, experiment, audit);

  try {
    if (cleanProvider === 'gemini') {
      const parsed = await callGemini(cleanKey, prompt);
      return normalizeLlmVariations(parsed, 'gemini', 'Gemini 2.5 Flash');
    }

    const parsed = await callOpenAi(cleanKey, prompt);
    return normalizeLlmVariations(parsed, 'openai', 'OpenAI GPT-4o mini');
  } catch (err) {
    // Nunca loga ou devolve a chave de API nem stack traces.
    const reason = classifyErrorReason(err);
    return buildLocalVariations(project, experiment, audit, {
      source: 'heuristic_fallback',
      modelLabel: 'Copy Lab Heurístico TupiniRocket (fallback)',
      warning: `Não foi possível gerar variações via ${providerLabel} (${reason}). Exibindo 3 variações contextuais locais.`,
    });
  }
}
