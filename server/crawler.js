import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';

const MAX_HTML_BYTES = 1572864; // 1.5 MB
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const USER_AGENT = 'TupiniRocketAuditor/1.0';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

class CrawlerError extends Error {
  constructor(message, code = 'CRAWLER_ERROR', status = 400) {
    super(message);
    this.name = 'CrawlerError';
    this.code = code;
    this.status = status;
  }
}

function isBlockedIpv4Parts(a, b, c, d) {
  if (
    [a, b, c, d].some(
      (octet) => !Number.isInteger(octet) || octet < 0 || octet > 255,
    )
  ) {
    return true;
  }

  // 0.0.0.0/8 (rede local /unspecified)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC 1918 privada)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local e metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC 1918 privada)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 0) return true;
  // 192.168.0.0/16 (RFC 1918 privada)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/4 (multicast)
  if (a >= 224 && a <= 239) return true;
  // 240.0.0.0/4 (reservada)
  if (a >= 240) return true;

  return false;
}

function expandIpv6(rawIp) {
  let ip = rawIp.toLowerCase();

  // Converte sufixo IPv4 embutido (ex.: ::ffff:127.0.0.1) em dois grupos hexadecimais.
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const ipv4Part = ip.slice(lastColon + 1);
    const octets = ipv4Part.split('.').map((part) => Number(part));
    if (
      octets.length !== 4 ||
      octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)
    ) {
      return null;
    }
    const g1 = ((octets[0] << 8) | octets[1]).toString(16);
    const g2 = ((octets[2] << 8) | octets[3]).toString(16);
    ip = `${ip.slice(0, lastColon)}:${g1}:${g2}`;
  }

  const halves = ip.split('::');
  if (halves.length > 2) {
    return null;
  }

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];

  let groups;
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 0) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    groups = left;
  }

  if (groups.length !== 8) {
    return null;
  }

  const parsed = groups.map((group) => {
    if (!/^[0-9a-f]{1,4}$/.test(group)) {
      return NaN;
    }
    return Number.parseInt(group, 16);
  });

  return parsed.some(Number.isNaN) ? null : parsed;
}

export function isBlockedIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') {
    return true;
  }
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0];
  const family = net.isIP(cleaned);

  if (family === 4) {
    const parts = cleaned.split('.').map((n) => Number(n));
    return isBlockedIpv4Parts(parts[0], parts[1], parts[2], parts[3]);
  }

  if (family === 6) {
    const groups = expandIpv6(cleaned);
    if (!groups) {
      return true;
    }

    // :: (não especificado)
    if (groups.every((g) => g === 0)) {
      return true;
    }

    // ::1 (loopback)
    if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) {
      return true;
    }

    // ::ffff:0:0/96 (IPv4 mapeado) e ::0:0/96 (IPv4 compatível)
    const isIpv4Mapped =
      groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    const isIpv4Compat = groups.slice(0, 6).every((g) => g === 0);
    // 64:ff9b::/96 (NAT64)
    const isNat64 =
      groups[0] === 0x0064 &&
      groups[1] === 0xff9b &&
      groups.slice(2, 6).every((g) => g === 0);

    if (isIpv4Mapped || isIpv4Compat || isNat64) {
      const a = (groups[6] >> 8) & 0xff;
      const b = groups[6] & 0xff;
      const c = (groups[7] >> 8) & 0xff;
      const d = groups[7] & 0xff;
      return isBlockedIpv4Parts(a, b, c, d);
    }

    // fc00::/7 (endereço local único - ULA)
    if ((groups[0] & 0xfe00) === 0xfc00) {
      return true;
    }
    // fe80::/10 (link-local)
    if ((groups[0] & 0xffc0) === 0xfe80) {
      return true;
    }
    // fec0::/10 (site-local obsoleto)
    if ((groups[0] & 0xffc0) === 0xfec0) {
      return true;
    }
    // ff00::/8 (multicast)
    if ((groups[0] & 0xff00) === 0xff00) {
      return true;
    }

    return false;
  }

  return true;
}

function isBlockedHostname(hostname) {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host === 'broadcasthost' ||
    host === '0.0.0.0'
  ) {
    return true;
  }
  return false;
}

export async function validatePublicUrl(urlString) {
  if (typeof urlString !== 'string' || !urlString.trim()) {
    throw new CrawlerError('Informe uma URL válida para auditar.', 'INVALID_URL', 400);
  }

  const trimmed = urlString.trim();
  if (trimmed.length > 2048) {
    throw new CrawlerError('A URL excede o limite máximo de 2048 caracteres.', 'INVALID_URL', 400);
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CrawlerError(
      'URL inválida. Inclua o protocolo completo, por exemplo: https://seusite.com.br.',
      'INVALID_URL',
      400,
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CrawlerError(
      'Apenas URLs com protocolo http:// ou https:// são permitidas.',
      'SSRF_BLOCKED_PROTOCOL',
      400,
    );
  }

  if (parsed.username || parsed.password) {
    throw new CrawlerError(
      'URLs com credenciais embutidas não são permitidas por segurança.',
      'SSRF_BLOCKED_CREDENTIALS',
      400,
    );
  }

  const cleanHostname = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (isBlockedHostname(cleanHostname)) {
    throw new CrawlerError(
      'Endereço bloqueado pela política de segurança anti-SSRF (host local ou interno).',
      'SSRF_BLOCKED_HOST',
      400,
    );
  }

  const literalFamily = net.isIP(cleanHostname);
  if (literalFamily !== 0) {
    if (isBlockedIp(cleanHostname)) {
      throw new CrawlerError(
        'Endereço IP bloqueado pela política de segurança anti-SSRF (rede privada ou reservada).',
        'SSRF_BLOCKED_IP',
        400,
      );
    }
    return {
      url: parsed,
      hostname: cleanHostname,
      resolvedAddresses: [cleanHostname],
    };
  }

  let records;
  try {
    records = await dns.lookup(cleanHostname, { all: true, verbatim: true });
  } catch {
    throw new CrawlerError(
      `Não foi possível resolver o domínio "${cleanHostname}". Verifique se a URL está correta e acessível.`,
      'DNS_LOOKUP_FAILED',
      400,
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new CrawlerError(
      `Nenhum endereço IP público encontrado para "${cleanHostname}".`,
      'DNS_LOOKUP_EMPTY',
      400,
    );
  }

  const resolvedAddresses = [];
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new CrawlerError(
        'O domínio resolve para um endereço IP privado, loopback ou reservado (bloqueado por anti-SSRF).',
        'SSRF_BLOCKED_IP',
        400,
      );
    }
    resolvedAddresses.push(record.address);
  }

  return {
    url: parsed,
    hostname: cleanHostname,
    resolvedAddresses,
  };
}

async function readBodyWithLimit(response, maxBytes = MAX_HTML_BYTES) {
  if (!response.body) {
    return '';
  }

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      const remaining = maxBytes - totalBytes;
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        break;
      }

      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        await reader.cancel().catch(() => {});
        break;
      }

      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock?.();
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

async function fetchHtmlSafely(initialUrl) {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const validated = await validatePublicUrl(currentUrl);
    let response;

    try {
      response = await fetch(validated.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.7',
        },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new CrawlerError(
          'Tempo limite de 8 segundos excedido ao acessar a página informada.',
          'FETCH_TIMEOUT',
          400,
        );
      }
      throw new CrawlerError(
        'Não foi possível conectar à URL informada. Verifique disponibilidade ou cole o HTML diretamente.',
        'FETCH_FAILED',
        400,
      );
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel?.().catch(() => {});

      if (!location) {
        throw new CrawlerError(
          'A página retornou um redirecionamento inválido sem cabeçalho Location.',
          'INVALID_REDIRECT',
          400,
        );
      }
      if (hop >= MAX_REDIRECTS) {
        throw new CrawlerError(
          'Limite máximo de redirecionamentos (3) atingido ao auditar a página.',
          'TOO_MANY_REDIRECTS',
          400,
        );
      }

      try {
        currentUrl = new URL(location, validated.url).toString();
      } catch {
        throw new CrawlerError(
          'O redirecionamento retornou uma URL de destino inválida.',
          'INVALID_REDIRECT',
          400,
        );
      }
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      throw new CrawlerError(
        `A página respondeu com HTTP ${response.status}. Sites com proteção anti-bot podem exigir colar o HTML manualmente.`,
        'UPSTREAM_HTTP_ERROR',
        400,
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml') &&
      !contentType.includes('text/plain')
    ) {
      await response.body?.cancel?.().catch(() => {});
      throw new CrawlerError(
        `Tipo de conteúdo não suportado para auditoria (${contentType.split(';')[0]}). Informe uma página HTML.`,
        'UNSUPPORTED_CONTENT_TYPE',
        400,
      );
    }

    const html = await readBodyWithLimit(response, MAX_HTML_BYTES);
    return {
      finalUrl: validated.url.toString(),
      html,
    };
  }

  throw new CrawlerError(
    'Não foi possível concluir o acesso à URL informada.',
    'FETCH_FAILED',
    400,
  );
}

function cleanText(value, maxLen = 200) {
  const normalized = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen - 1).trim()}…` : normalized;
}

function detectTrackers(rawHtml, $) {
  const detected = new Set();
  const scriptSrcs = [];
  const inlineScripts = [];

  $('script').each((_, el) => {
    const src = $(el).attr('src');
    if (src) scriptSrcs.push(src);
    else inlineScripts.push($(el).html() || '');
  });

  const combined = `${rawHtml.slice(0, 400000)}\n${scriptSrcs.join('\n')}\n${inlineScripts.join('\n')}`;

  if (/googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{4,10}/i.test(combined)) {
    detected.add('GTM');
  }
  if (/window\.dataLayer|dataLayer\.push\s*\(/i.test(combined)) {
    detected.add('dataLayer');
  }
  if (/googletagmanager\.com\/gtag\/js|\bgtag\s*\(/i.test(combined)) {
    detected.add('gtag');
  }
  if (/\bG-[A-Z0-9]{6,12}\b|gtag\s*\(\s*['"]config['"]\s*,\s*['"]G-/i.test(combined)) {
    detected.add('ga4');
  }
  if (/connect\.facebook\.net|fbq\s*\(/i.test(combined)) {
    detected.add('meta_pixel');
  }
  if (/clarity\.ms\/tag|\bclarity\s*\(/i.test(combined)) {
    detected.add('clarity');
  }
  if (/static\.hotjar\.com|\bhj\s*\(\s*['"]/i.test(combined)) {
    detected.add('hotjar');
  }

  return Array.from(detected);
}

const ACTION_VERB_REGEX =
  /\b(testar|come[çc]ar|cadastr|criar conta|comprar|finalizar|agendar|solicitar|baixar|download|falar|conversar|whatsapp|quero|assinar|enviar|ver planos|experiment|demo|gr[áa]tis|free|trial|start|sign ?up|get started|buy|checkout|book|schedule|try|request|contact)\b/i;

const GENERIC_CTA_REGEX = /^(clique aqui|saiba mais|enviar|submit|ok|mais|ver mais|continuar)$/i;

const PHONE_CPF_REGEX =
  /(tel|telefone|whats|whatsapp|celular|fone|phone|mobile|cpf|cnpj|documento|tax_?id)/i;

const SOCIAL_PROOF_REGEX =
  /(\+\s?\d[\d.,]*|\d[\d.,]*\s?\+|\d[\d.,]*\s?(mil|k|clientes?|empresas?|usu[áa]rios?|projetos?|avalia[çc][õo]es|estrelas)|depoimento|avalia[çc][ãa]o|clientes confiam|garantia|sem cart[ãa]o|reclame aqui|lgpd|certificad|selo|nota\s?[45][,.]\d|4[,.][5-9]\s?\/\s?5|5[,.]0\s?\/\s?5|trust|testimonial|review)/i;

function classifyCtaPosition($, el, index) {
  const $el = $(el);
  if ($el.closest('footer').length > 0) {
    return 'footer';
  }
  if (
    $el.closest('header, [class*="hero" i], [id*="hero" i], [class*="banner" i], [class*="above" i]')
      .length > 0
  ) {
    return 'hero';
  }
  return index < 2 ? 'hero' : 'body';
}

function parseHtmlSignals(html, targetUrl, mode, goal) {
  const $ = cheerio.load(html);
  const detectedTrackers = detectTrackers(html, $);

  const title = cleanText($('title').first().text(), 180);
  const metaDescription = cleanText(
    $('meta[name="description"]').attr('content') ||
      $('meta[property="og:description"]').attr('content') ||
      '',
    300,
  );

  const h1s = [];
  $('h1').each((_, el) => {
    const txt = cleanText($(el).text(), 220);
    if (txt && h1s.length < 5 && !h1s.includes(txt)) {
      h1s.push(txt);
    }
  });

  const h2s = [];
  $('h2').each((_, el) => {
    const txt = cleanText($(el).text(), 180);
    if (txt && h2s.length < 10 && !h2s.includes(txt)) {
      h2s.push(txt);
    }
  });

  const ctas = [];
  const seenCtaKeys = new Set();
  let ctaCandidateIndex = 0;

  $('a, button, input[type="submit"], input[type="button"], [role="button"]').each((_, el) => {
    if (ctas.length >= 12) return;
    const tag = el.tagName.toLowerCase();
    const $el = $(el);
    const cls = ($el.attr('class') || '').toLowerCase();
    const rawText =
      tag === 'input'
        ? $el.attr('value') || $el.attr('aria-label') || ''
        : $el.text() || $el.attr('aria-label') || '';
    const text = cleanText(rawText, 90);
    if (!text || text.length < 2) return;

    const isNativeButton =
      tag === 'button' ||
      (tag === 'input' && ['submit', 'button'].includes(($el.attr('type') || '').toLowerCase())) ||
      $el.attr('role') === 'button';
    const hasCtaClass = /\b(btn|button|cta|primary|action|submit|hero-link)\b/.test(cls);
    const hasActionVerb = ACTION_VERB_REGEX.test(text);

    if (!isNativeButton && !hasCtaClass && !hasActionVerb) {
      return;
    }

    const position = classifyCtaPosition($, el, ctaCandidateIndex);
    ctaCandidateIndex += 1;

    const key = `${text.toLowerCase()}|${position}`;
    if (seenCtaKeys.has(key)) return;
    seenCtaKeys.add(key);

    const href = tag === 'a' ? cleanText($el.attr('href') || '', 240) : undefined;
    ctas.push({
      text,
      tag,
      ...(href ? { href } : {}),
      position,
    });
  });

  const forms = [];
  $('form').each((_, el) => {
    if (forms.length >= 10) return;
    const $form = $(el);
    const fields = $form
      .find('input, select, textarea')
      .filter((__, field) => {
        const type = ($(field).attr('type') || 'text').toLowerCase();
        return !['hidden', 'submit', 'button', 'reset', 'image'].includes(type);
      });

    let requiredCount = 0;
    let hasPhoneOrCpf = false;

    fields.each((__, field) => {
      const $field = $(field);
      if ($field.attr('required') !== undefined || $field.attr('aria-required') === 'true') {
        requiredCount += 1;
      }

      const id = $field.attr('id') || '';
      const labelText = id ? $form.find(`label[for="${id.replace(/"/g, '')}"]`).text() : '';
      const haystack = [
        $field.attr('type') || '',
        $field.attr('name') || '',
        id,
        $field.attr('placeholder') || '',
        $field.attr('aria-label') || '',
        labelText,
      ].join(' ');

      if (PHONE_CPF_REGEX.test(haystack)) {
        hasPhoneOrCpf = true;
      }
    });

    const submitEl = $form
      .find('button[type="submit"], button:not([type]), input[type="submit"]')
      .first();
    const submitText = cleanText(
      submitEl.is('input') ? submitEl.attr('value') : submitEl.text(),
      80,
    );

    const formId = cleanText($form.attr('id') || $form.attr('name') || '', 80);
    const action = cleanText($form.attr('action') || '', 200);

    forms.push({
      ...(formId ? { id: formId } : {}),
      ...(action ? { action } : {}),
      fieldCount: fields.length,
      requiredCount,
      hasPhoneOrCpf,
      ...(submitText ? { submitText } : {}),
    });
  });

  // Extrai sinais de prova social e confiança sem incluir scripts/estilos.
  const $clean = cheerio.load(html);
  $clean('script, style, noscript, svg, template').remove();

  const bodyText = cleanText($clean('body').text() || $clean.root().text(), 120000);
  const words = bodyText ? bodyText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  const socialProofSignals = [];
  const seenProof = new Set();
  $clean('p, li, span, div, h2, h3, h4, blockquote, small').each((_, el) => {
    if (socialProofSignals.length >= 8) return;
    if ($clean(el).children('p, div, section, ul, table').length > 0) return;
    const text = cleanText($clean(el).text(), 120);
    if (text.length < 8 || text.length > 120) return;
    if (!SOCIAL_PROOF_REGEX.test(text)) return;
    const lower = text.toLowerCase();
    if (seenProof.has(lower)) return;
    seenProof.add(lower);
    socialProofSignals.push(text);
  });

  // Pontuação transparente (0..100) e diagnósticos acionáveis em português.
  const findings = [];
  let score = 0;

  if (title) {
    score += 5;
  } else {
    findings.push({
      id: 'seo_missing_title',
      severity: 'media',
      category: 'copy',
      title: 'Título da página (<title>) ausente',
      description:
        'A tag <title> ajuda tanto na aquisição orgânica quanto na identificação da página em relatórios de eventos e campanhas.',
    });
  }

  if (metaDescription) {
    score += 5;
  } else {
    findings.push({
      id: 'seo_missing_meta_description',
      severity: 'baixa',
      category: 'copy',
      title: 'Meta description não encontrada',
      description:
        'Adicionar uma meta description clara reforça a promessa de valor antes mesmo do clique vindo de busca ou compartilhamentos.',
    });
  }

  if (h1s.length === 1) {
    score += 10;
  } else if (h1s.length > 1) {
    score += 6;
    findings.push({
      id: 'copy_multiple_h1',
      severity: 'baixa',
      category: 'ux',
      title: `Múltiplos títulos H1 detectados (${h1s.length})`,
      description:
        'Mais de um H1 pode diluir a proposta principal na primeira dobra. Considere manter um único H1 focado no benefício central.',
    });
  } else {
    findings.push({
      id: 'copy_missing_h1',
      severity: 'alta',
      category: 'copy',
      title: 'Página sem título principal (H1)',
      description:
        'Sem um H1 claro, o visitante demora mais para entender o que é oferecido — isso costuma elevar a rejeição logo nos primeiros segundos.',
    });
  }

  if (h2s.length > 0) {
    score += 5;
  } else {
    findings.push({
      id: 'ux_missing_h2',
      severity: 'baixa',
      category: 'ux',
      title: 'Estrutura sem subtítulos H2',
      description:
        'Subtítulos H2 ajudam na escaneabilidade e facilitam medir engajamento por seção (scroll/visibilidade).',
    });
  }

  const heroCta = ctas.find((c) => c.position === 'hero');
  if (ctas.length > 0) {
    score += 10;
    if (heroCta) {
      score += 5;
    } else {
      findings.push({
        id: 'cta_missing_hero',
        severity: 'alta',
        category: 'conversao',
        title: 'Nenhum CTA claro identificado na primeira dobra',
        description:
          'Posicionar um botão de ação principal visível no topo (hero) reduz atrito e acelera o clique de consideração.',
      });
    }

    const nonGeneric = ctas.some((c) => !GENERIC_CTA_REGEX.test(c.text));
    if (nonGeneric) {
      score += 5;
    } else {
      findings.push({
        id: 'copy_generic_cta',
        severity: 'media',
        category: 'copy',
        title: 'Texto de CTA genérico',
        description:
          'Substituir termos vagos como "Saiba mais" ou "Enviar" por promessas orientadas a valor costuma elevar a taxa de clique.',
      });
    }
  } else {
    findings.push({
      id: 'cta_none_detected',
      severity: 'alta',
      category: 'conversao',
      title: 'Nenhum CTA de conversão detectado',
      description:
        'A página não apresenta botões ou links claros com chamada para ação, prejudicando a jornada de conversão.',
    });
  }

  const maxFields = forms.reduce((max, f) => Math.max(max, f.fieldCount), 0);
  const anyPhoneOrCpf = forms.some((f) => f.hasPhoneOrCpf);
  if (forms.length === 0) {
    if (goal === 'leads' || goal === 'demo_booking') {
      score += 6;
      findings.push({
        id: 'form_missing_for_goal',
        severity: 'media',
        category: 'conversao',
        title: 'Formulário não encontrado no HTML inicial',
        description:
          'Para geração de leads ou agendamento, avalie se o formulário carrega via JavaScript ou se o usuário precisa navegar para outra tela.',
      });
    } else {
      score += 12;
    }
  } else if (maxFields <= 4) {
    score += 15;
  } else if (maxFields <= 6) {
    score += 10;
    findings.push({
      id: 'form_medium_friction',
      severity: 'media',
      category: 'ux',
      title: `Formulário com ${maxFields} campos pode gerar atrito`,
      description:
        'Cada campo extra tende a derrubar a taxa de conclusão. Teste mover campos não essenciais para a segunda etapa do funil.',
    });
  } else {
    score += 4;
    findings.push({
      id: 'form_high_friction',
      severity: 'alta',
      category: 'conversao',
      title: `Formulário extenso detectado (${maxFields} campos)`,
      description:
        'Formulários longos aumentam significativamente o abandono antes do envio. Instrumente abandono por campo e teste um formulário curto.',
    });
  }

  if (anyPhoneOrCpf && goal !== 'checkout') {
    score = Math.max(0, score - 2);
    findings.push({
      id: 'form_sensitive_fields',
      severity: 'alta',
      category: 'conversao',
      title: 'Coleta de telefone ou CPF/CNPJ na etapa inicial',
      description:
        'Pedir telefone ou documento logo no primeiro contato eleva a hesitação do visitante. Teste deixar opcional ou solicitar após o cadastro inicial.',
    });
  }

  if (socialProofSignals.length >= 2) {
    score += 15;
  } else if (socialProofSignals.length === 1) {
    score += 9;
    findings.push({
      id: 'trust_limited_social_proof',
      severity: 'media',
      category: 'confianca',
      title: 'Poucos sinais de prova social detectados',
      description:
        'Reforçar depoimentos com resultados reais, números de clientes ou garantia próxima ao CTA costuma reduzir objeções.',
    });
  } else {
    findings.push({
      id: 'trust_missing_social_proof',
      severity: 'alta',
      category: 'confianca',
      title: 'Sem sinais claros de prova social ou confiança',
      description:
        'Não foram identificados depoimentos, avaliações, garantias ou métricas de clientes no HTML analisado.',
    });
  }

  const hasAnalytics = detectedTrackers.some((t) =>
    ['GTM', 'ga4', 'gtag'].includes(t),
  );
  const hasDataLayer = detectedTrackers.includes('dataLayer');

  if (hasAnalytics) {
    score += 10;
    if (hasDataLayer) {
      score += 5;
    } else {
      findings.push({
        id: 'tracking_no_datalayer',
        severity: 'media',
        category: 'mensuracao',
        title: 'dataLayer não detectado no HTML',
        description:
          'Sem uma camada de dados estruturada (dataLayer), fica mais difícil padronizar parâmetros ricos para eventos GA4 e experimentos A/B.',
      });
    }
  } else {
    findings.push({
      id: 'tracking_missing_ga4_gtm',
      severity: 'alta',
      category: 'mensuracao',
      title: 'GTM ou GA4 não detectados no HTML inicial',
      description:
        'Sem mensuração ativa (ou se disparada apenas após interação), não há visibilidade confiável do funil para priorizar testes A/B.',
    });
  }

  if (wordCount >= 150) {
    score += 10;
  } else if (wordCount >= 60) {
    score += 6;
    findings.push({
      id: 'content_thin',
      severity: 'baixa',
      category: 'copy',
      title: `Volume de conteúdo enxuto (${wordCount} palavras)`,
      description:
        'Avalie se há informações suficientes sobre benefícios, funcionamento e quebra de objeções antes da chamada para ação.',
    });
  } else {
    score += 2;
    findings.push({
      id: 'content_very_thin',
      severity: 'media',
      category: 'ux',
      title: `Pouco texto visível no HTML (${wordCount} palavras)`,
      description:
        'Páginas renderizadas fortemente via JavaScript podem parecer vazias ao crawler. Se for SPA, cole o HTML renderizado para auditoria completa.',
    });
  }

  const auditScore = Math.max(0, Math.min(100, Math.round(score)));
  const severityWeight = { alta: 0, media: 1, baixa: 2 };
  findings.sort((a, b) => severityWeight[a.severity] - severityWeight[b.severity]);

  if (findings.length === 0) {
    findings.push({
      id: 'audit_healthy_baseline',
      severity: 'baixa',
      category: 'mensuracao',
      title: 'Boa base estrutural e de mensuração identificada',
      description:
        'A página apresenta estrutura clara, CTAs, prova social e tags de acompanhamento. O próximo passo é aprofundar eventos de microconversão e fricção.',
    });
  }

  const trackerLabel =
    detectedTrackers.length > 0
      ? `Trackers detectados: ${detectedTrackers.join(', ')}.`
      : 'Nenhum tracker de analytics detectado no HTML.';
  const formLabel =
    forms.length > 0
      ? `${forms.length} formulário(s) (máx. ${maxFields} campo(s)${anyPhoneOrCpf ? ', com telefone/CPF' : ''}).`
      : 'Nenhum formulário HTML estático.';

  const auditSummary = cleanText(
    `Pontuação ${auditScore}/100. ${ctas.length} CTA(s) e ${socialProofSignals.length} sinal(is) de prova social encontrados. ${formLabel} ${trackerLabel}`,
    600,
  );

  return {
    url: targetUrl,
    mode,
    title,
    metaDescription,
    h1s,
    h2s,
    ctas,
    forms,
    socialProofSignals,
    detectedTrackers,
    wordCount,
    auditScore,
    auditSummary,
    findings: findings.slice(0, 12),
    fetchedAt: new Date().toISOString(),
  };
}

export async function auditPage({ url, rawHtml, goal = 'leads' } = {}) {
  const safeGoal =
    typeof goal === 'string' && goal.trim() ? goal.trim().slice(0, 40) : 'leads';

  if (typeof rawHtml === 'string' && rawHtml.trim().length > 0) {
    const byteLength = Buffer.byteLength(rawHtml, 'utf8');
    if (byteLength > MAX_HTML_BYTES) {
      throw new CrawlerError(
        'O HTML enviado ultrapassa o limite máximo de 1,5 MB.',
        'HTML_TOO_LARGE',
        400,
      );
    }

    let displayUrl = 'https://pagina-colada.local';
    if (typeof url === 'string' && url.trim()) {
      const candidate = url.trim().slice(0, 2048);
      if (/^https?:\/\//i.test(candidate)) {
        displayUrl = candidate;
      }
    }

    return parseHtmlSignals(rawHtml, displayUrl, 'raw_html', safeGoal);
  }

  const { finalUrl, html } = await fetchHtmlSafely(url);
  return parseHtmlSignals(html, finalUrl, 'live_url', safeGoal);
}
