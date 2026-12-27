import crypto from 'node:crypto';
import { auditPage } from './crawler.js';
import { fetchPageSpeedCwv } from './pagespeed.js';

const VALID_GOALS = new Set(['saas_trial', 'checkout', 'leads', 'demo_booking', 'engagement']);
const GENERIC_CTA_REGEX = /^(clique aqui|saiba mais|enviar|submit|ok|mais|ver mais|continuar)$/i;

const TRACKER_LATENCY_MS = {
  dataLayer: 25,
  ga4: 120,
  gtag: 140,
  GTM: 240,
  clarity: 210,
  meta_pixel: 310,
  hotjar: 340,
};

function clip(value, maxLen, fallback = '') {
  const text = String(value ?? fallback)
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return fallback;
  return text.length > maxLen ? `${text.slice(0, maxLen - 1).trim()}…` : text;
}

function normalizeGoal(goal) {
  const clean = typeof goal === 'string' ? goal.trim().toLowerCase() : '';
  return VALID_GOALS.has(clean) ? clean : 'leads';
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function makeShortId(prefix) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function isValidAuditResult(candidate) {
  return Boolean(
    candidate &&
      typeof candidate === 'object' &&
      Array.isArray(candidate.ctas) &&
      Array.isArray(candidate.forms) &&
      Array.isArray(candidate.socialProofSignals) &&
      Array.isArray(candidate.detectedTrackers) &&
      Number.isFinite(Number(candidate.auditScore)),
  );
}

function normalizeAuditResult(audit, fallbackUrl = 'https://sua-empresa.com.br') {
  const safeUrl =
    typeof audit.url === 'string' && audit.url.trim()
      ? audit.url.trim().slice(0, 2048)
      : fallbackUrl;
  const ctas = Array.isArray(audit.ctas) ? audit.ctas : [];
  const forms = Array.isArray(audit.forms) ? audit.forms : [];
  const socialProofSignals = Array.isArray(audit.socialProofSignals)
    ? audit.socialProofSignals
    : [];
  const detectedTrackers = Array.from(
    new Set(
      (Array.isArray(audit.detectedTrackers) ? audit.detectedTrackers : [])
        .map((t) => String(t || '').trim())
        .filter(Boolean),
    ),
  );
  const h1s = Array.isArray(audit.h1s) ? audit.h1s : [];
  const h2s = Array.isArray(audit.h2s) ? audit.h2s : [];
  const findings = Array.isArray(audit.findings) ? audit.findings : [];

  return {
    url: safeUrl,
    mode: typeof audit.mode === 'string' && audit.mode.trim() ? audit.mode.trim() : 'cached_audit',
    title: clip(audit.title, 180),
    metaDescription: clip(audit.metaDescription, 300),
    h1s,
    h2s,
    ctas,
    forms,
    socialProofSignals,
    detectedTrackers,
    wordCount: Number.isFinite(Number(audit.wordCount)) ? Math.max(0, Math.round(Number(audit.wordCount))) : 0,
    auditScore: clampInt(audit.auditScore, 0, 100, 0),
    auditSummary: clip(audit.auditSummary, 600),
    findings,
    fetchedAt:
      typeof audit.fetchedAt === 'string' && audit.fetchedAt.trim()
        ? audit.fetchedAt
        : new Date().toISOString(),
  };
}

function deriveCompetitorName(rawName, competitorAudit) {
  if (typeof rawName === 'string' && rawName.trim()) {
    return clip(rawName, 120);
  }
  if (competitorAudit?.competitorName) {
    return clip(competitorAudit.competitorName, 120);
  }
  if (competitorAudit?.url) {
    try {
      const host = new URL(competitorAudit.url).hostname.replace(/^www\./i, '');
      if (host && host !== 'pagina-colada.local') {
        return clip(host, 120);
      }
    } catch {
      // Mantém fallback abaixo quando a URL não é parseável.
    }
  }
  return clip(competitorAudit?.title, 120, 'Concorrente analisado');
}

export function buildDemoCompetitorSnapshot(
  goal = 'leads',
  primaryUrl = 'https://sua-empresa.com.br',
) {
  const safeGoal = normalizeGoal(goal);
  const safePrimary =
    typeof primaryUrl === 'string' && /^https?:\/\//i.test(primaryUrl.trim())
      ? primaryUrl.trim().slice(0, 240)
      : 'https://sua-empresa.com.br';
  const fetchedAt = new Date().toISOString();

  const presets = {
    saas_trial: {
      competitorName: 'Benchmark Líder SaaS',
      url: 'https://benchmark-saas.exemplo.com.br/trial',
      title: 'Plataforma de Growth e Analytics | Teste grátis de 14 dias',
      metaDescription:
        'Acompanhe funis, eventos e experimentos A/B em tempo real. Ative seu teste gratuito de 14 dias sem cartão de crédito.',
      h1s: ['Aumente sua conversão em 30 dias com dados acionáveis e zero planilhas'],
      h2s: [
        'Integre GA4 e CRM em menos de 5 minutos',
        'Mais de 1.200 equipes de produto escalam crescimento conosco',
        'Planos transparentes sem fidelidade',
      ],
      ctas: [
        { text: 'Testar grátis por 14 dias', tag: 'a', href: '#trial', position: 'hero' },
        { text: 'Ver planos e preços', tag: 'a', href: '#precos', position: 'hero' },
        { text: 'Criar conta sem cartão', tag: 'button', position: 'body' },
      ],
      forms: [
        {
          id: 'trial_signup',
          fieldCount: 2,
          requiredCount: 2,
          hasPhoneOrCpf: false,
          submitText: 'Ativar meu teste grátis',
        },
      ],
      socialProofSignals: [
        '+1.200 empresas de tecnologia já utilizam diariamente',
        'Avaliação média 4,9/5 com mais de 420 reviews verificados',
        'Sem cartão de crédito • Cancelamento em 1 clique',
        'Conformidade LGPD e certificação ISO 27001',
      ],
      detectedTrackers: ['GTM', 'dataLayer', 'ga4', 'clarity'],
      wordCount: 410,
      auditScore: 91,
      findings: [
        {
          id: 'bench_strength_trial',
          severity: 'baixa',
          category: 'conversao',
          title: 'Cadastro progressivo de baixíssima fricção',
          description:
            'Solicita apenas e-mail corporativo e nome no primeiro passo, reduzindo hesitação no topo do funil.',
        },
        {
          id: 'bench_strength_proof',
          severity: 'baixa',
          category: 'confianca',
          title: 'Prova social posicionada junto ao CTA principal',
          description:
            'Combina volume de clientes, nota verificada e garantia sem cartão na primeira dobra.',
        },
      ],
    },
    checkout: {
      competitorName: 'Benchmark Líder E-commerce',
      url: 'https://benchmark-loja.exemplo.com.br/checkout',
      title: 'Finalizar Pedido | Frete rápido e 5% off no Pix',
      metaDescription:
        'Compre com segurança, aprovação imediata via Pix, frete expresso para todo o Brasil e troca garantida em até 30 dias.',
      h1s: ['Finalize seu pedido em 45 segundos com frete transparente e garantia total'],
      h2s: [
        'Resumo do carrinho sem taxas escondidas',
        'Pix com 5% de desconto ou até 10x sem juros',
        'Compra protegida e primeira troca grátis',
      ],
      ctas: [
        { text: 'Finalizar compra com segurança', tag: 'button', position: 'hero' },
        { text: 'Pagar agora com Pix (-5%)', tag: 'button', position: 'body' },
      ],
      forms: [
        {
          id: 'express_checkout',
          fieldCount: 4,
          requiredCount: 4,
          hasPhoneOrCpf: true,
          submitText: 'Confirmar pedido seguro',
        },
      ],
      socialProofSignals: [
        '+18.000 pedidos entregues nos últimos 12 meses',
        'Nota 4,8/5 no Reclame Aqui e selo de compra segura',
        'Primeira troca grátis em até 30 dias',
        'Ambiente criptografado e adequado à LGPD',
      ],
      detectedTrackers: ['GTM', 'dataLayer', 'ga4', 'meta_pixel'],
      wordCount: 310,
      auditScore: 88,
      findings: [
        {
          id: 'bench_strength_checkout',
          severity: 'baixa',
          category: 'conversao',
          title: 'Transparência de frete e Pix antes do pagamento',
          description:
            'Reduz abandono de carrinho ao exibir custo final, prazo de entrega e vantagem no Pix logo no resumo.',
        },
        {
          id: 'bench_note_pixel',
          severity: 'media',
          category: 'mensuracao',
          title: 'Script de mídia paga pode elevar LCP mobile',
          description:
            'O uso de Meta Pixel exige acompanhamento contínuo de Core Web Vitals para não atrasar o botão de pagar.',
        },
      ],
    },
    demo_booking: {
      competitorName: 'Benchmark Líder B2B Enterprise',
      url: 'https://benchmark-b2b.exemplo.com.br/demo',
      title: 'Agende uma demonstração executiva personalizada | 20 min',
      metaDescription:
        'Descubra como reduzir o CAC e acelerar o pipeline comercial com uma demonstração guiada para o seu cenário.',
      h1s: ['Veja em 20 minutos como líderes B2B aumentam receita sem inflar mídia paga'],
      h2s: [
        'Roteiro focado no seu funil atual',
        'Resultados comprovados em mais de 340 operações',
        'Escolha o melhor horário direto na agenda',
      ],
      ctas: [
        { text: 'Agendar demo de 20 min', tag: 'button', position: 'hero' },
        { text: 'Ver cases do meu setor', tag: 'a', href: '#cases', position: 'hero' },
        { text: 'Escolher horário agora', tag: 'button', position: 'body' },
      ],
      forms: [
        {
          id: 'demo_scheduler',
          fieldCount: 3,
          requiredCount: 3,
          hasPhoneOrCpf: false,
          submitText: 'Confirmar horário da demo',
        },
      ],
      socialProofSignals: [
        'Mais de 340 operações B2B atendidas no Brasil',
        'Case verificado: +31% de conversão de SQL em 60 dias',
        'Atendimento consultivo sem compromisso comercial',
        'Segurança de dados e conformidade LGPD',
      ],
      detectedTrackers: ['GTM', 'dataLayer', 'ga4', 'clarity'],
      wordCount: 380,
      auditScore: 90,
      findings: [
        {
          id: 'bench_strength_calendar',
          severity: 'baixa',
          category: 'ux',
          title: 'Agendamento sem coleta prematura de telefone',
          description:
            'Exige apenas nome, e-mail corporativo e porte estimado antes de abrir a agenda em tempo real.',
        },
      ],
    },
    engagement: {
      competitorName: 'Benchmark Líder Conteúdo & Mídia',
      url: 'https://benchmark-media.exemplo.com.br/guia',
      title: 'Guia Prático de Crescimento | Templates e Checklists Gratuitos',
      metaDescription:
        'Receba playbooks aplicados, benchmarks atualizados e templates prontos toda semana em menos de 3 minutos de leitura.',
      h1s: ['Os frameworks práticos que times de growth aplicam para dobrar conversão'],
      h2s: [
        'Checklist interativo para baixar em PDF',
        'Lido por mais de 24 mil gestores e analistas',
        'Resumos diretos sem spam toda terça-feira',
      ],
      ctas: [
        { text: 'Baixar guia completo grátis', tag: 'a', href: '#guia', position: 'hero' },
        { text: 'Assinar newsletter semanal', tag: 'button', position: 'body' },
      ],
      forms: [
        {
          id: 'newsletter_box',
          fieldCount: 1,
          requiredCount: 1,
          hasPhoneOrCpf: false,
          submitText: 'Receber agora grátis',
        },
      ],
      socialProofSignals: [
        '+24 mil profissionais de produto e dados inscritos',
        'Avaliação 4,9/5 dos leitores sobre aplicabilidade',
        '100% gratuito • Cancele quando quiser com 1 clique',
      ],
      detectedTrackers: ['GTM', 'dataLayer', 'ga4', 'gtag'],
      wordCount: 680,
      auditScore: 87,
      findings: [
        {
          id: 'bench_strength_editorial',
          severity: 'baixa',
          category: 'copy',
          title: 'Captura de 1 campo com benefício imediato',
          description:
            'Oferece entregável tangível (PDF/template) e promete baixa frequência de envio.',
        },
      ],
    },
    leads: {
      competitorName: 'Benchmark Líder Geração de Leads',
      url: 'https://benchmark-leads.exemplo.com.br/diagnostico',
      title: 'Diagnóstico Gratuito de Conversão em 24h | Especialistas CRO',
      metaDescription:
        'Receba um plano prático com oportunidades imediatas de ganho no seu funil, sem compromisso e pronto para priorizar.',
      h1s: ['Descubra onde sua página perde leads e receba um plano prático em até 24h'],
      h2s: [
        'Auditoria personalizada em menos de 1 dia útil',
        'Mais de 650 empresas otimizaram seus funis',
        'Sem reunião obrigatória para receber o relatório',
      ],
      ctas: [
        { text: 'Solicitar diagnóstico gratuito', tag: 'button', position: 'hero' },
        { text: 'Ver exemplo de relatório', tag: 'a', href: '#exemplo', position: 'hero' },
        { text: 'Quero meu plano em 24h', tag: 'button', position: 'body' },
      ],
      forms: [
        {
          id: 'lead_fast_form',
          fieldCount: 3,
          requiredCount: 2,
          hasPhoneOrCpf: false,
          submitText: 'Receber diagnóstico grátis',
        },
      ],
      socialProofSignals: [
        '+650 empresas já receberam diagnósticos de conversão',
        'Nota 4,9/5 em satisfação de clientes B2B e SaaS',
        'Resposta garantida em até 24h úteis • Sem compromisso',
        'Dados protegidos conforme LGPD',
      ],
      detectedTrackers: ['GTM', 'dataLayer', 'ga4', 'clarity'],
      wordCount: 360,
      auditScore: 89,
      findings: [
        {
          id: 'bench_strength_lead_form',
          severity: 'baixa',
          category: 'conversao',
          title: 'Formulário curto orientado a retorno rápido',
          description:
            'Mantém 3 campos sem pedir telefone obrigatório na entrada e reforça prazo de entrega (24h).',
        },
      ],
    },
  };

  const preset = presets[safeGoal] || presets.leads;
  const auditSummary = clip(
    `Snapshot ilustrativo de referência (${preset.competitorName}) para o objetivo ${safeGoal}, comparado em relação a ${safePrimary}. Pontuação ${preset.auditScore}/100, ${preset.ctas.length} CTA(s), formulário com ${preset.forms[0].fieldCount} campo(s) e ${preset.socialProofSignals.length} sinais de prova social.`,
    600,
  );

  return {
    competitorName: preset.competitorName,
    url: preset.url,
    mode: 'demo_snapshot',
    title: preset.title,
    metaDescription: preset.metaDescription,
    h1s: preset.h1s,
    h2s: preset.h2s,
    ctas: preset.ctas,
    forms: preset.forms,
    socialProofSignals: preset.socialProofSignals,
    detectedTrackers: preset.detectedTrackers,
    wordCount: preset.wordCount,
    auditScore: preset.auditScore,
    auditSummary,
    findings: preset.findings,
    fetchedAt,
  };
}

function estimateCwvHealth(audit, rawHtml = '') {
  const hasRawHtml = typeof rawHtml === 'string' && rawHtml.trim().length > 0;
  const trackers = Array.isArray(audit.detectedTrackers) ? audit.detectedTrackers : [];
  const trackerWeightCount = trackers.length;
  const forms = Array.isArray(audit.forms) ? audit.forms : [];
  const ctas = Array.isArray(audit.ctas) ? audit.ctas : [];
  const h1s = Array.isArray(audit.h1s) ? audit.h1s : [];
  const h2s = Array.isArray(audit.h2s) ? audit.h2s : [];
  const wordCount = Number(audit.wordCount) || 0;

  const htmlWeightKb = hasRawHtml
    ? round1(Math.max(0.5, Buffer.byteLength(rawHtml, 'utf8') / 1024))
    : round1(
        Math.max(
          16,
          28 + wordCount * 0.085 + trackerWeightCount * 6.5 + forms.length * 5.2 + ctas.length * 1.5 + h2s.length * 1.2,
        ),
      );

  const trackerLatency = Math.min(
    1500,
    trackers.reduce((sum, name) => sum + (TRACKER_LATENCY_MS[name] ?? 110), 0),
  );

  let scriptTags = 0;
  let imageTags = 0;
  let hasViewportMeta = null;

  if (hasRawHtml) {
    scriptTags = (rawHtml.match(/<script\b/gi) || []).length;
    imageTags = (rawHtml.match(/<img\b/gi) || []).length;
    hasViewportMeta = /<meta\b[^>]*name\s*=\s*["']?viewport["']?/i.test(rawHtml);
  }

  const extraScriptPenalty = hasRawHtml
    ? Math.min(350, Math.max(0, scriptTags - trackerWeightCount) * 55)
    : 0;
  const imagePenalty = hasRawHtml ? Math.min(280, Math.max(0, imageTags - 2) * 45) : 0;
  const contentPenalty = Math.min(420, Math.max(0, (wordCount - 280) * 0.35));
  const structurePenalty = (h1s.length === 0 ? 260 : 0) + (!audit.metaDescription ? 120 : 0);

  const rawLcp =
    1480 +
    Math.min(1250, htmlWeightKb * 6.8) +
    trackerLatency +
    extraScriptPenalty +
    imagePenalty +
    contentPenalty +
    structurePenalty;
  const estimatedLcpMs = clamp(Math.round(rawLcp), 1400, 5200);

  const perfGrade =
    estimatedLcpMs <= 2500
      ? 'Bom'
      : estimatedLcpMs <= 4000
        ? 'Precisa melhorar'
        : 'Crítico';

  let mobileScore = 88;
  if (hasViewportMeta === true) {
    mobileScore += 6;
  } else if (hasViewportMeta === false) {
    mobileScore -= 20;
  }
  if (estimatedLcpMs > 4000) {
    mobileScore -= 22;
  } else if (estimatedLcpMs > 2500) {
    mobileScore -= 10;
  }
  if (trackerWeightCount >= 6) {
    mobileScore -= 10;
  } else if (trackerWeightCount >= 4) {
    mobileScore -= 5;
  }

  const maxFields = forms.reduce((max, f) => Math.max(max, Number(f.fieldCount) || 0), 0);
  if (maxFields > 6) {
    mobileScore -= 12;
  } else if (maxFields > 4) {
    mobileScore -= 6;
  }

  if (h1s.length === 1) {
    mobileScore += 4;
  } else if (h1s.length === 0) {
    mobileScore -= 6;
  }
  const hasHeroCta = ctas.some((c) => c.position === 'hero');
  if (!hasHeroCta) {
    mobileScore -= 6;
  }
  const mobileReadinessScore = clamp(Math.round(mobileScore), 0, 100);

  const viewportNote =
    hasViewportMeta === false
      ? 'Meta viewport ausente — risco alto de layout ruim em celulares.'
      : hasViewportMeta === true
        ? 'Meta viewport configurada para telas móveis.'
        : 'Estimativa proxy sem HTML bruto completo.';

  const cwvNote = clip(
    `LCP estimado em ${(estimatedLcpMs / 1000).toFixed(2)}s (${perfGrade}), peso HTML proxy de ${htmlWeightKb} KB e ${trackerWeightCount} tracker(s) detectado(s). ${viewportNote}`,
    280,
  );

  return {
    estimatedLcpMs,
    htmlWeightKb,
    trackerWeightCount,
    mobileReadinessScore,
    perfGrade,
    cwvNote,
  };
}

function isEligibleForLiveCwv(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url.trim())) {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (!host) return false;
    if (host === 'pagina-colada.local' || host.endsWith('.local')) return false;
    if (host === 'exemplo.com.br' || host.endsWith('.exemplo.com.br')) return false;
    return true;
  } catch {
    return false;
  }
}

function mergeLiveCwv(proxyCwv, settledResult) {
  if (!settledResult || settledResult.status !== 'fulfilled' || !settledResult.value) {
    return proxyCwv;
  }
  const live = settledResult.value;
  const isReal = live.source === 'crux_field' || live.source === 'lighthouse_lab';

  const merged = {
    ...proxyCwv,
    source: live.source,
    ...(live.inpMs !== null && live.inpMs !== undefined ? { inpMs: live.inpMs } : {}),
    ...(live.cls !== null && live.cls !== undefined ? { cls: live.cls } : {}),
    ...(live.performanceScore !== null && live.performanceScore !== undefined
      ? { performanceScore: live.performanceScore }
      : {}),
  };

  if (isReal) {
    if (Number.isFinite(live.lcpMs) && live.lcpMs > 0) {
      merged.estimatedLcpMs = Math.round(live.lcpMs);
    }
    if (live.grade) {
      merged.perfGrade = live.grade;
    }
    const sourceLabel = live.source === 'crux_field' ? 'CrUX (campo real)' : 'Lighthouse (lab)';
    const lcpText = `${(merged.estimatedLcpMs / 1000).toFixed(2)}s`;
    const inpText = Number.isFinite(live.inpMs) ? `, INP ${live.inpMs}ms` : '';
    const clsText = Number.isFinite(live.cls) ? `, CLS ${live.cls.toFixed(2)}` : '';
    const scoreText = Number.isFinite(live.performanceScore)
      ? `, score ${live.performanceScore}/100`
      : '';
    merged.cwvNote = clip(
      `${sourceLabel}: LCP ${lcpText}${inpText}${clsText}${scoreText} (${merged.perfGrade}). Peso HTML proxy de ${proxyCwv.htmlWeightKb} KB e ${proxyCwv.trackerWeightCount} tracker(s).`,
      280,
    );
  }

  return merged;
}

function scoreValueProp(audit) {
  let score = 0;
  if (audit.title) score += 15;
  if (audit.metaDescription) score += 15;
  if (audit.h1s.length === 1) score += 35;
  else if (audit.h1s.length > 1) score += 22;

  if (audit.h2s.length >= 2) score += 15;
  else if (audit.h2s.length === 1) score += 10;

  if (audit.wordCount >= 250) score += 20;
  else if (audit.wordCount >= 120) score += 14;
  else if (audit.wordCount >= 50) score += 8;
  else if (audit.wordCount > 0) score += 3;

  return clamp(Math.round(score), 0, 100);
}

function scoreCtaConversion(audit) {
  const ctas = audit.ctas;
  if (ctas.length === 0) return 10;

  let score = 30;
  const hasHeroCta = ctas.some((c) => c.position === 'hero');
  if (hasHeroCta) score += 30;

  const nonGenericCount = ctas.filter((c) => !GENERIC_CTA_REGEX.test(String(c.text || '').trim())).length;
  if (nonGenericCount >= 2) score += 30;
  else if (nonGenericCount === 1) score += 22;

  if (ctas.length >= 2) score += 10;
  else score += 4;

  return clamp(Math.round(score), 0, 100);
}

function scoreFormFriction(audit, goal) {
  const forms = audit.forms;
  if (forms.length === 0) {
    return goal === 'leads' || goal === 'demo_booking' ? 58 : 78;
  }

  const maxFields = forms.reduce((max, f) => Math.max(max, Number(f.fieldCount) || 0), 0);
  const maxRequired = forms.reduce((max, f) => Math.max(max, Number(f.requiredCount) || 0), 0);
  const anyPhoneOrCpf = forms.some((f) => Boolean(f.hasPhoneOrCpf));
  const hasClearSubmit = forms.some(
    (f) => f.submitText && !GENERIC_CTA_REGEX.test(String(f.submitText).trim()),
  );

  let score;
  if (maxFields <= 2) score = 96;
  else if (maxFields <= 4) score = 84;
  else if (maxFields <= 6) score = 60;
  else if (maxFields <= 8) score = 40;
  else score = 24;

  if (anyPhoneOrCpf && goal !== 'checkout') {
    score -= 14;
  }
  if (maxRequired >= 5) score -= 8;
  else if (maxRequired >= 4) score -= 4;

  if (hasClearSubmit) score += 4;

  return clamp(Math.round(score), 0, 100);
}

function scoreSocialProof(audit) {
  const count = audit.socialProofSignals.length;
  let score = 15;
  if (count === 1) score = 45;
  else if (count === 2) score = 68;
  else if (count === 3) score = 82;
  else if (count === 4) score = 92;
  else if (count >= 5) score = 98;

  if (typeof audit.url === 'string' && audit.url.startsWith('https://')) {
    score += 2;
  }
  return clamp(Math.round(score), 0, 100);
}

function scoreMartechPerformance(audit, cwv) {
  const trackers = audit.detectedTrackers;
  const hasCore = trackers.some((t) => ['GTM', 'ga4', 'gtag'].includes(t));
  const hasGtmAndGa4 = trackers.includes('GTM') && trackers.includes('ga4');
  const hasDataLayer = trackers.includes('dataLayer');
  const hasBehaviorOrAds = trackers.some((t) => ['clarity', 'hotjar', 'meta_pixel'].includes(t));

  let trackingScore = 0;
  if (hasCore) trackingScore += 25;
  if (hasGtmAndGa4) trackingScore += 5;
  if (hasDataLayer) trackingScore += 15;
  if (hasBehaviorOrAds) trackingScore += 10;

  let perfScore = 8;
  if (cwv.estimatedLcpMs <= 2500) perfScore = 45;
  else if (cwv.estimatedLcpMs <= 3200) perfScore = 36;
  else if (cwv.estimatedLcpMs <= 4000) perfScore = 27;
  else if (cwv.estimatedLcpMs <= 4700) perfScore = 16;

  if (cwv.trackerWeightCount >= 6) {
    perfScore -= 5;
  }

  return clamp(Math.round(trackingScore + perfScore), 0, 100);
}

function resolveWinner(delta) {
  if (delta > 0) return 'primary';
  if (delta < 0) return 'competitor';
  return 'tie';
}

function buildAxes(primary, competitor, primaryCwv, competitorCwv, goal, compName) {
  const pVal = scoreValueProp(primary);
  const cVal = scoreValueProp(competitor);
  const pCta = scoreCtaConversion(primary);
  const cCta = scoreCtaConversion(competitor);
  const pForm = scoreFormFriction(primary, goal);
  const cForm = scoreFormFriction(competitor, goal);
  const pProof = scoreSocialProof(primary);
  const cProof = scoreSocialProof(competitor);
  const pMartech = scoreMartechPerformance(primary, primaryCwv);
  const cMartech = scoreMartechPerformance(competitor, competitorCwv);

  const pMaxFields = primary.forms.reduce((m, f) => Math.max(m, Number(f.fieldCount) || 0), 0);
  const cMaxFields = competitor.forms.reduce((m, f) => Math.max(m, Number(f.fieldCount) || 0), 0);

  const items = [
    {
      axis: 'value_prop',
      label: 'Proposta de Valor',
      primaryScore: pVal,
      competitorScore: cVal,
      insight:
        pVal >= cVal
          ? `Estrutura semântica competitiva (${primary.h1s.length} H1, ${primary.h2s.length} H2 e ${primary.wordCount} palavras) frente a ${compName}.`
          : `${compName} comunica a proposta com maior clareza estrutural (${competitor.h1s.length} H1, ${competitor.h2s.length} H2 e ${competitor.wordCount} palavras vs. ${primary.wordCount} na sua página).`,
    },
    {
      axis: 'cta_conversion',
      label: 'Clareza de CTA',
      primaryScore: pCta,
      competitorScore: cCta,
      insight:
        pCta >= cCta
          ? `Sua página mantém boa cobertura de chamadas para ação (${primary.ctas.length} CTA(s)) em comparação a ${compName} (${competitor.ctas.length}).`
          : `${compName} apresenta ${competitor.ctas.length} CTA(s) mais diretos/posicionados no topo, enquanto sua página exibe ${primary.ctas.length}.`,
    },
    {
      axis: 'form_friction',
      label: 'Baixa Fricção de Formulário',
      primaryScore: pForm,
      competitorScore: cForm,
      insight:
        pForm >= cForm
          ? `Atrito controlado no preenchimento (máx. ${pMaxFields} campo(s) vs. ${cMaxFields} em ${compName}).`
          : `Seu formulário principal exige mais esforço percebido (máx. ${pMaxFields} campo(s)${primary.forms.some((f) => f.hasPhoneOrCpf) ? ' com telefone/CPF' : ''}) ante ${cMaxFields} campo(s) em ${compName}.`,
    },
    {
      axis: 'social_proof',
      label: 'Prova Social & Confiança',
      primaryScore: pProof,
      competitorScore: cProof,
      insight:
        pProof >= cProof
          ? `Boa densidade de evidências de confiança (${primary.socialProofSignals.length} sinal(is) vs. ${competitor.socialProofSignals.length} em ${compName}).`
          : `Lacuna clara de confiança: sua página expõe ${primary.socialProofSignals.length} sinal(is) de prova social contra ${competitor.socialProofSignals.length} em ${compName}.`,
    },
    {
      axis: 'martech_performance',
      label: 'Martech & Performance',
      primaryScore: pMartech,
      competitorScore: cMartech,
      insight:
        pMartech >= cMartech
          ? `Equilíbrio favorável entre trackers (${primary.detectedTrackers.length}) e LCP estimado (${(primaryCwv.estimatedLcpMs / 1000).toFixed(2)}s).`
          : `${compName} combina stack de dados (${competitor.detectedTrackers.length} tracker(s)) e performance proxy (${competitorCwv.perfGrade}, ${(competitorCwv.estimatedLcpMs / 1000).toFixed(2)}s) superiores à sua página (${primaryCwv.perfGrade}, ${(primaryCwv.estimatedLcpMs / 1000).toFixed(2)}s).`,
    },
  ];

  return items.map((item) => {
    const delta = item.primaryScore - item.competitorScore;
    return {
      ...item,
      delta,
      winner: resolveWinner(delta),
      insight: clip(item.insight, 280),
    };
  });
}

function computeMartechDiff(primaryTrackers, competitorTrackers) {
  const pSet = new Set(primaryTrackers);
  const cSet = new Set(competitorTrackers);

  const shared = Array.from(pSet).filter((t) => cSet.has(t)).sort();
  const onlyPrimary = Array.from(pSet).filter((t) => !cSet.has(t)).sort();
  const onlyCompetitor = Array.from(cSet).filter((t) => !pSet.has(t)).sort();

  return { onlyPrimary, onlyCompetitor, shared };
}

function buildHypothesisForAxis(axisItem, primary, competitor, primaryCwv, competitorCwv, martechDiff, compName) {
  const pHeroCta = primary.ctas.find((c) => c.position === 'hero')?.text || primary.ctas[0]?.text || '';
  const cHeroCta =
    competitor.ctas.find((c) => c.position === 'hero')?.text || competitor.ctas[0]?.text || '';
  const pH1 = primary.h1s[0] || '';
  const cH1 = competitor.h1s[0] || '';
  const pMaxFields = primary.forms.reduce((m, f) => Math.max(m, Number(f.fieldCount) || 0), 0);
  const cMaxFields = competitor.forms.reduce((m, f) => Math.max(m, Number(f.fieldCount) || 0), 0);
  const pHasSensitive = primary.forms.some((f) => f.hasPhoneOrCpf);
  const gapMagnitude = Math.max(0, -axisItem.delta);

  const baseConfidence = gapMagnitude >= 20 ? 8 : gapMagnitude >= 8 ? 7 : 6;

  switch (axisItem.axis) {
    case 'value_prop': {
      const impact = gapMagnitude >= 15 ? 8 : 7;
      const confidence = baseConfidence;
      const ease = 9;
      return {
        id: makeShortId('gap'),
        sourceAxis: 'value_prop',
        title: clip(
          gapMagnitude > 0
            ? `Reforçar proposta de valor do H1 frente a ${compName}`
            : 'Testar headline quantificada para ampliar distância competitiva',
          160,
        ),
        hypothesis: clip(
          `Se alinharmos o título principal a um benefício mensurável e prazo claro (como pratica ${compName}), então aumentaremos o engajamento na primeira dobra e a taxa de conversão, porque o visitante compreende o valor nos primeiros segundos.`,
          800,
        ),
        elementTarget: clip('Headline principal (H1) e subtítulo da Hero', 120),
        controlCopy: clip(pH1 || 'Headline atual sem proposta quantificada', 400),
        variantCopy: clip(
          cH1
            ? `Adaptar estrutura de clareza orientada a resultado (ex.: "${clip(cH1, 140)}") com promessa original da marca.`
            : 'Substituir por promessa direta de ganho + redução de risco na primeira dobra.',
          400,
        ),
        primaryMetric: clip('Taxa de clique no CTA principal', 100),
        guardrailMetric: clip('Taxa de rejeição na primeira dobra', 100),
        expectedLiftPct: round1(gapMagnitude >= 20 ? 15.5 : 11.0),
        impact,
        confidence,
        ease,
        iceScore: impact * confidence * ease,
      };
    }

    case 'cta_conversion': {
      const impact = gapMagnitude >= 15 ? 8 : 7;
      const confidence = clampInt(baseConfidence + 1, 1, 10, 8);
      const ease = 9;
      return {
        id: makeShortId('gap'),
        sourceAxis: 'cta_conversion',
        title: clip(
          gapMagnitude > 0
            ? 'Reposicionar e reescrever CTA principal na primeira dobra'
            : 'Validar microcopy de valor abaixo do CTA principal',
          160,
        ),
        hypothesis: clip(
          `Se tornarmos o CTA principal mais específico e orientado ao benefício imediato (com microtexto de segurança), então elevaremos o avanço para o funil de conversão, porque eliminamos ambiguidade no clique.`,
          800,
        ),
        elementTarget: clip('CTA principal (Hero)', 120),
        controlCopy: clip(pHeroCta || 'Sem CTA específico destacado no topo', 400),
        variantCopy: clip(
          cHeroCta
            ? `Testar chamada específica com verbo de ação inspirada no padrão "${cHeroCta}" + microcopy "Rápido e sem compromisso".`
            : 'Testar botão primário de alto contraste na hero com microtexto de baixo risco.',
          400,
        ),
        primaryMetric: clip('CTR do CTA principal (hero)', 100),
        guardrailMetric: clip('Taxa de conclusão após o clique', 100),
        expectedLiftPct: round1(gapMagnitude >= 15 ? 14.0 : 9.5),
        impact,
        confidence,
        ease,
        iceScore: impact * confidence * ease,
      };
    }

    case 'form_friction': {
      const impact = gapMagnitude >= 15 ? 9 : 8;
      const confidence = baseConfidence;
      const ease = 7;
      return {
        id: makeShortId('gap'),
        sourceAxis: 'form_friction',
        title: clip(
          pMaxFields > 4 || pHasSensitive
            ? 'Reduzir fricção do formulário inspirando captura enxuta'
            : 'Testar captura progressiva em 2 etapas no formulário',
          160,
        ),
        hypothesis: clip(
          `Se reduzirmos o esforço inicial do formulário (${pMaxFields || 0} campo(s) atuais${pHasSensitive ? ', com telefone/CPF' : ''} vs. ${cMaxFields || 0} em ${compName}), então aumentaremos a taxa de envio concluído, porque diminuímos a barreira de entrada.`,
          800,
        ),
        elementTarget: clip('Formulário principal de conversão', 120),
        controlCopy: clip(
          primary.forms[0]
            ? `Formulário com ${pMaxFields} campo(s)${pHasSensitive ? ' exigindo telefone/CPF' : ''}${primary.forms[0].submitText ? ` e botão "${primary.forms[0].submitText}"` : ''}.`
            : 'Fluxo de captura exige etapa adicional fora da dobra inicial.',
          400,
        ),
        variantCopy: clip(
          `Limitar o passo 1 a ${Math.max(2, Math.min(3, cMaxFields || 2))} campo(s) essenciais (Nome e E-mail) e mover dados sensíveis para a etapa de boas-vindas.`,
          400,
        ),
        primaryMetric: clip('Taxa de envio do formulário', 100),
        guardrailMetric: clip('Qualidade do lead / erro de validação', 100),
        expectedLiftPct: round1(gapMagnitude >= 20 ? 18.5 : 12.5),
        impact,
        confidence,
        ease,
        iceScore: impact * confidence * ease,
      };
    }

    case 'social_proof': {
      const impact = gapMagnitude >= 20 ? 8 : 7;
      const confidence = baseConfidence;
      const ease = 8;
      const sampleProof = competitor.socialProofSignals[0] || '';
      return {
        id: makeShortId('gap'),
        sourceAxis: 'social_proof',
        title: clip('Aproximar prova social verificável e garantia do ponto de decisão', 160),
        hypothesis: clip(
          `Se adicionarmos sinais concretos de confiança ao lado do CTA (${primary.socialProofSignals.length} sinal(is) hoje vs. ${competitor.socialProofSignals.length} em ${compName}), então reduziremos a objeção de risco e aumentaremos a conversão.`,
          800,
        ),
        elementTarget: clip('Bloco adjacente ao CTA principal / oferta', 120),
        controlCopy: clip(
          primary.socialProofSignals[0]
            ? `${primary.socialProofSignals.length} sinal(is) detectado(s), como "${primary.socialProofSignals[0]}".`
            : 'Ausência de depoimentos, métricas de clientes ou selos visíveis junto ao CTA.',
          400,
        ),
        variantCopy: clip(
          sampleProof
            ? `Incluir faixa compacta de prova social (ex.: referência "${clip(sampleProof, 90)}") com nota média, clientes ativos e política LGPD/garantia.`
            : 'Exibir logos de clientes, nota média verificada e selo de cancelamento/troca fácil logo abaixo do CTA.',
          400,
        ),
        primaryMetric: clip('Taxa de conversão principal', 100),
        guardrailMetric: clip('Tempo de carregamento (LCP)', 100),
        expectedLiftPct: round1(gapMagnitude >= 20 ? 14.5 : 10.0),
        impact,
        confidence,
        ease,
        iceScore: impact * confidence * ease,
      };
    }

    default: {
      const missingTrackers = martechDiff.onlyCompetitor;
      const impact = primaryCwv.estimatedLcpMs > 4000 ? 9 : 7;
      const confidence = 7;
      const ease = 6;
      return {
        id: makeShortId('gap'),
        sourceAxis: 'martech_performance',
        title: clip(
          missingTrackers.length > 0
            ? 'Fechar lacuna de mensuração e otimizar carregamento (LCP)'
            : 'Reduzir peso de scripts para melhorar LCP e conversão mobile',
          160,
        ),
        hypothesis: clip(
          `Se ${missingTrackers.length > 0 ? `instrumentarmos ${missingTrackers.slice(0, 3).join(', ')} e ` : ''}otimizarmos o carregamento inicial (${(primaryCwv.estimatedLcpMs / 1000).toFixed(2)}s vs. ${(competitorCwv.estimatedLcpMs / 1000).toFixed(2)}s em ${compName}), então teremos atribuição confiável e menor abandono mobile.`,
          800,
        ),
        elementTarget: clip('Camada de dados (dataLayer) e scripts críticos', 120),
        controlCopy: clip(
          `Trackers atuais: ${primary.detectedTrackers.length > 0 ? primary.detectedTrackers.join(', ') : 'nenhum'} • LCP estimado ${(primaryCwv.estimatedLcpMs / 1000).toFixed(2)}s (${primaryCwv.perfGrade}).`,
          400,
        ),
        variantCopy: clip(
          missingTrackers.length > 0
            ? `Ativar ${missingTrackers.slice(0, 3).join(', ')} com carregamento assíncrono/defer e priorizar imagem/CSS da primeira dobra.`
            : 'Carregar scripts de terceiros de forma assíncrona após interação e reduzir CSS/JS bloqueante na hero.',
          400,
        ),
        primaryMetric: clip('Taxa de conversão mobile / LCP', 100),
        guardrailMetric: clip('Integridade do disparo de eventos GA4', 100),
        expectedLiftPct: round1(primaryCwv.estimatedLcpMs > 3500 ? 11.5 : 7.5),
        impact,
        confidence,
        ease,
        iceScore: impact * confidence * ease,
      };
    }
  }
}

function buildGapHypotheses(axes, primary, competitor, primaryCwv, competitorCwv, martechDiff, compName) {
  // Prioriza os eixos onde o concorrente está à frente (menor delta primeiro).
  const ordered = [...axes].sort((a, b) => a.delta - b.delta);
  const weakCount = ordered.filter((a) => a.delta < 0).length;
  const targetCount = weakCount >= 4 ? 4 : 3;

  return ordered
    .slice(0, targetCount)
    .map((axisItem) =>
      buildHypothesisForAxis(
        axisItem,
        primary,
        competitor,
        primaryCwv,
        competitorCwv,
        martechDiff,
        compName,
      ),
    )
    .sort((a, b) => b.iceScore - a.iceScore);
}

export async function comparePages({
  primaryUrl,
  primaryHtml,
  primaryAudit,
  competitorUrl,
  competitorHtml,
  competitorName,
  goal = 'leads',
  useDemoCompetitor = false,
  includeLiveCwv = false,
  psiApiKey,
} = {}) {
  const safeGoal = normalizeGoal(goal);
  const hasPrimaryHtml = typeof primaryHtml === 'string' && primaryHtml.trim().length > 0;
  const hasPrimaryUrl = typeof primaryUrl === 'string' && primaryUrl.trim().length > 0;
  const hasCompetitorHtml = typeof competitorHtml === 'string' && competitorHtml.trim().length > 0;
  const hasCompetitorUrl = typeof competitorUrl === 'string' && competitorUrl.trim().length > 0;

  let primary;
  if (hasPrimaryHtml) {
    primary = normalizeAuditResult(
      await auditPage({
        url: hasPrimaryUrl ? primaryUrl.trim() : undefined,
        rawHtml: primaryHtml,
        goal: safeGoal,
      }),
    );
  } else if (isValidAuditResult(primaryAudit)) {
    primary = normalizeAuditResult(
      primaryAudit,
      hasPrimaryUrl ? primaryUrl.trim() : 'https://sua-empresa.com.br',
    );
  } else if (hasPrimaryUrl) {
    primary = normalizeAuditResult(
      await auditPage({
        url: primaryUrl.trim(),
        goal: safeGoal,
      }),
    );
  } else {
    const err = new Error(
      'Informe primaryUrl, primaryHtml ou primaryAudit válido para iniciar a comparação.',
    );
    err.code = 'PRIMARY_INPUT_REQUIRED';
    err.status = 400;
    throw err;
  }

  let competitorRaw;
  let compMode;
  if (useDemoCompetitor === true || (!hasCompetitorUrl && !hasCompetitorHtml)) {
    competitorRaw = buildDemoCompetitorSnapshot(safeGoal, primary.url);
    compMode = 'demo_snapshot';
  } else {
    // Mantém integralmente a validação anti-SSRF de auditPage para URLs de concorrentes.
    competitorRaw = await auditPage({
      url: hasCompetitorUrl ? competitorUrl.trim() : undefined,
      rawHtml: hasCompetitorHtml ? competitorHtml : undefined,
      goal: safeGoal,
    });
    compMode = competitorRaw.mode || (hasCompetitorHtml ? 'raw_html' : 'live_url');
  }

  const competitor = normalizeAuditResult(competitorRaw, 'https://concorrente.exemplo.com.br');
  competitor.mode = compMode;
  const resolvedCompetitorName = deriveCompetitorName(competitorName, competitorRaw);

  let primaryCwv = estimateCwvHealth(primary, hasPrimaryHtml ? primaryHtml : '');
  let competitorCwv = estimateCwvHealth(competitor, hasCompetitorHtml ? competitorHtml : '');

  if (includeLiveCwv === true) {
    const primaryTarget = isEligibleForLiveCwv(primary.url) ? primary.url : null;
    const competitorTarget =
      competitor.mode !== 'demo_snapshot' && isEligibleForLiveCwv(competitor.url)
        ? competitor.url
        : null;

    const [primaryLive, competitorLive] = await Promise.allSettled([
      primaryTarget
        ? fetchPageSpeedCwv({ url: primaryTarget, strategy: 'mobile', apiKey: psiApiKey })
        : Promise.resolve(null),
      competitorTarget
        ? fetchPageSpeedCwv({ url: competitorTarget, strategy: 'mobile', apiKey: psiApiKey })
        : Promise.resolve(null),
    ]);

    primaryCwv = mergeLiveCwv(primaryCwv, primaryLive);
    competitorCwv = mergeLiveCwv(competitorCwv, competitorLive);
  }

  const axes = buildAxes(
    primary,
    competitor,
    primaryCwv,
    competitorCwv,
    safeGoal,
    resolvedCompetitorName,
  );
  const martechDiff = computeMartechDiff(primary.detectedTrackers, competitor.detectedTrackers);
  const gapHypotheses = buildGapHypotheses(
    axes,
    primary,
    competitor,
    primaryCwv,
    competitorCwv,
    martechDiff,
    resolvedCompetitorName,
  );

  const overallDelta = Math.round(axes.reduce((sum, a) => sum + a.delta, 0) / axes.length);
  const overallWinner = resolveWinner(overallDelta);
  const weakestAxis = [...axes].sort((a, b) => a.delta - b.delta)[0];
  const strongestAxis = [...axes].sort((a, b) => b.delta - a.delta)[0];
  const signedDelta = overallDelta > 0 ? `+${overallDelta}` : `${overallDelta}`;

  const summary = clip(
    overallWinner === 'primary'
      ? `Sua página (${primary.auditScore}/100) supera ${resolvedCompetitorName} (${competitor.auditScore}/100) com saldo médio de ${signedDelta} pts nos 5 eixos. Maior destaque: ${strongestAxis.label}. Priorize ${weakestAxis.label} para ampliar a vantagem.`
      : overallWinner === 'competitor'
        ? `${resolvedCompetitorName} (${competitor.auditScore}/100) lidera frente à sua página (${primary.auditScore}/100), com saldo médio de ${signedDelta} pts nos 5 eixos. O maior gap está em ${weakestAxis.label} (${weakestAxis.delta} pts).`
        : `Empate técnico nos 5 eixos (saldo médio 0 pts; sua página ${primary.auditScore}/100 vs. ${resolvedCompetitorName} ${competitor.auditScore}/100). Foque em ${weakestAxis.label} para destravar conversão.`,
    600,
  );

  return {
    primary: {
      url: primary.url,
      title: primary.title,
      auditScore: primary.auditScore,
      detectedTrackers: primary.detectedTrackers,
      cwv: primaryCwv,
      ctaCount: primary.ctas.length,
      formCount: primary.forms.length,
      socialProofCount: primary.socialProofSignals.length,
    },
    competitor: {
      name: resolvedCompetitorName,
      url: competitor.url,
      mode: competitor.mode,
      title: competitor.title,
      auditScore: competitor.auditScore,
      detectedTrackers: competitor.detectedTrackers,
      cwv: competitorCwv,
      ctaCount: competitor.ctas.length,
      formCount: competitor.forms.length,
      socialProofCount: competitor.socialProofSignals.length,
    },
    overallDelta,
    overallWinner,
    summary,
    axes,
    martechDiff,
    gapHypotheses,
    comparedAt: new Date().toISOString(),
  };
}
