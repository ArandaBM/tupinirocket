import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { generateSplitTestSnippet } from '../lib/api';
import type {
  ExperimentProposal,
  SplitTestSnippetRequest,
  SplitTestSnippetResponse,
  TrackingEventProposal,
} from '../types/growth';
import {
  IconAlert,
  IconCheck,
  IconCode,
  IconDownload,
  IconExperimentar,
} from './BrandIcons';

export interface SplitTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  pageUrl: string;
  experiment: ExperimentProposal | null;
  events: TrackingEventProposal[];
  onExported?: (filename: string, experimentKey: string) => void;
}

type SplitTab = 'standalone' | 'gtm' | 'qa';
type PreviewCopyTarget = 'control' | 'variant' | 'reset';

const TRAFFIC_PRESETS: Array<{ label: string; controlPct: number; variantPct: number }> = [
  { label: 'Controle A 50% / Variante B 50%', controlPct: 50, variantPct: 50 },
  { label: 'Controle A 60% / Variante B 40%', controlPct: 60, variantPct: 40 },
  { label: 'Controle A 70% / Variante B 30%', controlPct: 70, variantPct: 30 },
  { label: 'Controle A 80% / Variante B 20%', controlPct: 80, variantPct: 20 },
  { label: 'Controle A 90% / Variante B 10%', controlPct: 90, variantPct: 10 },
];

const COOKIE_PRESETS = [7, 14, 30, 60] as const;

const SPLIT_TABS: Array<{ id: SplitTab; label: string }> = [
  { id: 'standalone', label: 'Script Client-Side' },
  { id: 'gtm', label: 'GTM Custom HTML (ES5)' },
  { id: 'qa', label: 'QA & Preview URLs' },
];

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function buildExperimentKeyFromProposal(experiment: ExperimentProposal | null): string {
  const source =
    (experiment?.title && experiment.title.trim()) ||
    (experiment?.id && experiment.id.trim()) ||
    '';
  if (!source) return 'exp_tupinirocket_ab';
  const cleaned = stripAccents(source)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^exp_/, '');
  if (!cleaned) return 'exp_tupinirocket_ab';
  const candidate = `exp_${cleaned}`.slice(0, 40).replace(/_+$/g, '');
  return /^[a-z][a-z0-9_]{2,39}$/.test(candidate) ? candidate : 'exp_tupinirocket_ab';
}

function inferCssSelectorFromTarget(elementTarget?: string): string {
  const normalized = stripAccents(elementTarget || '').trim().toLowerCase();
  if (!normalized) return '[data-tr-target="experiment-target"], h1';
  if (/(headline|titulo|\bh1\b)/.test(normalized)) {
    return 'h1, [data-tr-target="headline"]';
  }
  if (/(\bctas?\b|botao|button)/.test(normalized)) {
    return 'a.cta, button.cta, [data-tr-target="primary-cta"]';
  }
  if (/(formulario|\bforms?\b|form[-_]|checkout)/.test(normalized)) {
    return 'form button[type="submit"], [data-tr-target="form-submit"]';
  }
  if (/(precos?|\bplanos?\b|pricing)/.test(normalized)) {
    return '.pricing-cta, [data-tr-target="pricing"]';
  }
  return '[data-tr-target="experiment-target"], h1';
}

function sanitizeKeyInput(rawKey: string, experiment: ExperimentProposal | null): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return buildExperimentKeyFromProposal(experiment);
  if (/^[a-z][a-z0-9_]{2,39}$/.test(trimmed)) return trimmed;
  const cleaned = stripAccents(trimmed)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return buildExperimentKeyFromProposal(experiment);
  const prefixed = /^[a-z]/.test(cleaned) ? cleaned : `exp_${cleaned}`;
  const candidate = prefixed.slice(0, 40).replace(/_+$/g, '');
  return /^[a-z][a-z0-9_]{2,39}$/.test(candidate)
    ? candidate
    : buildExperimentKeyFromProposal(experiment);
}

function buildSafePreviewUrls(pageUrl: string, experimentKey: string): {
  control: string;
  variant: string;
  reset: string;
} {
  let base: URL;
  try {
    const parsed = new URL((pageUrl || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Protocolo inválido');
    }
    base = parsed;
  } catch {
    base = new URL('https://exemplo.com.br/');
  }

  const param = `tr_preview_${experimentKey}`;
  const makeUrl = (val: string) => {
    const u = new URL(base.toString());
    u.searchParams.set(param, val);
    return u.toString();
  };

  return {
    control: makeUrl('A'),
    variant: makeUrl('B'),
    reset: makeUrl('reset'),
  };
}

function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<\/style/gi, '<\\/style')
    .replace(/<!--/g, '<\\!--')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildLocalSplitTestSnippet(
  request: SplitTestSnippetRequest,
  experiment: ExperimentProposal | null
): SplitTestSnippetResponse {
  const warnings: string[] = [];
  const experimentKey = sanitizeKeyInput(request.experimentKey || '', experiment);
  const cookieName = `tr_ab_${experimentKey}`;
  const cssSelector =
    (request.cssSelector || '').replace(/<\/style|<\/script|[;{}]/gi, '').trim() ||
    inferCssSelectorFromTarget(experiment?.elementTarget);
  const variantPct = Math.min(
    95,
    Math.max(5, Math.round(Number(request.trafficSplitVariantPct) || 50))
  );
  const controlPct = 100 - variantPct;
  const cookieDays = Math.min(90, Math.max(1, Math.round(Number(request.cookieDays) || 30)));
  const conversionEvent = (request.conversionEvent || 'generate_lead').trim() || 'generate_lead';
  const includeAntiFlicker = request.includeAntiFlicker !== false;
  const variantCopy = (experiment?.variantCopy || '').trim();
  const experimentName = (experiment?.title || experimentKey).trim();
  const previewUrls = buildSafePreviewUrls(request.pageUrl || '', experimentKey);

  if (!includeAntiFlicker) {
    warnings.push(
      'Anti-flicker desativado: visitantes da Variante B podem perceber uma breve troca visual no carregamento.'
    );
  }
  if (!variantCopy) {
    warnings.push(
      'A copy da Variante B está vazia: o script fará o sorteio e enviará experiment_impression sem alterar o texto.'
    );
  }

  const configObj = {
    experimentKey: experimentKey,
    experimentName: experimentName,
    cookieName: cookieName,
    cssSelector: cssSelector,
    trafficSplitVariantPct: variantPct,
    cookieDays: cookieDays,
    conversionEvent: conversionEvent,
    includeAntiFlicker: includeAntiFlicker,
    antiFlickerTimeoutMs: 1500,
    variantCopy: variantCopy,
  };

  const safeCfg = safeJsonForInlineScript(configObj);
  const styleBlock = includeAntiFlicker
    ? `<style id="tr-ab-style-${experimentKey}">\n  html.tr-ab-pending-${experimentKey} ${cssSelector} {\n    opacity: 0 !important;\n    visibility: hidden !important;\n  }\n</style>\n`
    : '';

  const standaloneScript = `${styleBlock}<script>
(function () {
  var cfg = ${safeCfg};
  var root = document.documentElement;
  var pendingClass = 'tr-ab-pending-' + cfg.experimentKey;
  var previewParam = 'tr_preview_' + cfg.experimentKey;
  var unlocked = false;

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    if (cfg.includeAntiFlicker && root && root.classList) {
      root.classList.remove(pendingClass);
    }
  }

  if (cfg.includeAntiFlicker && root && root.classList) {
    root.classList.add(pendingClass);
    window.setTimeout(unlock, cfg.antiFlickerTimeoutMs);
  }

  function readCookie(name) {
    var cookies = document.cookie ? document.cookie.split(';') : [];
    var prefix = name + '=';
    for (var i = 0; i < cookies.length; i += 1) {
      var part = cookies[i].replace(/^\\s+/, '');
      if (part.indexOf(prefix) === 0) {
        return decodeURIComponent(part.slice(prefix.length));
      }
    }
    return '';
  }

  function writeCookie(name, value, days) {
    var maxAge = Math.max(1, days) * 86400;
    var secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = name + '=' + encodeURIComponent(value) + '; path=/; max-age=' + maxAge + '; SameSite=Lax' + secure;
  }

  function getPreview() {
    var q = window.location.search || '';
    var match = q.match(new RegExp('[?&]' + previewParam + '=([^&]+)'));
    return match ? decodeURIComponent(match[1]).toLowerCase() : '';
  }

  var override = getPreview();
  if (override === 'reset') {
    document.cookie = cfg.cookieName + '=; path=/; max-age=0; SameSite=Lax';
    try { window.localStorage.removeItem(cfg.cookieName); } catch (_e) {}
    unlock();
    return;
  }

  var variant = override === 'a' ? 'A' : override === 'b' ? 'B' : '';
  if (!variant) {
    var saved = readCookie(cfg.cookieName);
    if (saved === 'A' || saved === 'B') {
      variant = saved;
    } else {
      variant = Math.random() * 100 < cfg.trafficSplitVariantPct ? 'B' : 'A';
      writeCookie(cfg.cookieName, variant, cfg.cookieDays);
    }
  }

  function applyDom() {
    if (variant !== 'B' || !cfg.variantCopy) {
      unlock();
      return;
    }
    var nodes = document.querySelectorAll(cfg.cssSelector);
    for (var i = 0; i < nodes.length; i += 1) {
      nodes[i].textContent = cfg.variantCopy;
    }
    unlock();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyDom);
  } else {
    applyDom();
  }

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: 'experiment_impression',
    experiment_id: cfg.experimentKey,
    experiment_name: cfg.experimentName,
    variant_id: variant,
    variant_name: variant === 'B' ? 'Variante (B)' : 'Controle (A)'
  });
})();
</script>`;

  // Strict ES5 GTM Custom HTML (compatible with Google Tag Manager parser)
  const gtmCustomHtml = `<script>
(function () {
  var cfg = ${safeCfg};
  var previewParam = 'tr_preview_' + cfg.experimentKey;
  var search = window.location.search || '';

  function getQueryParam(key) {
    var idx = search.indexOf(key + '=');
    if (idx === -1) return '';
    var sub = search.slice(idx + key.length + 1);
    var amp = sub.indexOf('&');
    return decodeURIComponent(amp === -1 ? sub : sub.slice(0, amp));
  }

  function readCookie(name) {
    var list = document.cookie ? document.cookie.split(';') : [];
    var prefix = name + '=';
    for (var i = 0; i < list.length; i++) {
      var item = list[i].replace(/^\\s+/, '');
      if (item.indexOf(prefix) === 0) {
        return decodeURIComponent(item.slice(prefix.length));
      }
    }
    return '';
  }

  function writeCookie(name, val, days) {
    var maxAge = days * 86400;
    document.cookie = name + '=' + encodeURIComponent(val) + '; path=/; max-age=' + maxAge + '; SameSite=Lax';
  }

  var override = getQueryParam(previewParam).toLowerCase();
  if (override === 'reset') {
    document.cookie = cfg.cookieName + '=; path=/; max-age=0; SameSite=Lax';
    try { window.localStorage.removeItem(cfg.cookieName); } catch (e) {}
    return;
  }

  var variant = override === 'a' ? 'A' : (override === 'b' ? 'B' : '');
  if (!variant) {
    var existing = readCookie(cfg.cookieName);
    if (existing === 'A' || existing === 'B') {
      variant = existing;
    } else {
      variant = Math.random() * 100 < cfg.trafficSplitVariantPct ? 'B' : 'A';
      writeCookie(cfg.cookieName, variant, cfg.cookieDays);
    }
  }

  if (variant === 'B' && cfg.variantCopy) {
    var els = document.querySelectorAll(cfg.cssSelector);
    for (var j = 0; j < els.length; j++) {
      els[j].textContent = cfg.variantCopy;
    }
  }

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: 'experiment_impression',
    experiment_id: cfg.experimentKey,
    experiment_name: cfg.experimentName,
    variant_id: variant,
    variant_name: variant === 'B' ? 'Variante (B)' : 'Controle (A)'
  });
})();
</script>`;

  const qaChecklist = [
    `Abrir a URL de preview do Controle (?tr_preview_${experimentKey}=A) em aba anônima e confirmar que o elemento original permanece inalterado.`,
    `Abrir a URL de preview da Variante (?tr_preview_${experimentKey}=B) e validar que o seletor "${cssSelector}" recebeu o novo texto sem quebrar o layout.`,
    `Abrir a URL de reset (?tr_preview_${experimentKey}=reset) para limpar o cookie "${cookieName}" e repetir o sorteio.`,
    `Confirmar no GA4 DebugView ou GTM Preview o disparo de "experiment_impression" com experiment_id="${experimentKey}" e variant_id ("A" ou "B").`,
    `Validar que o evento de conversão "${conversionEvent}" dispara após a exposição para atribuição correta.`,
  ];

  return {
    experimentKey,
    cookieName,
    cssSelector,
    trafficSplitControlPct: controlPct,
    trafficSplitVariantPct: variantPct,
    cookieDays,
    conversionEvent,
    previewUrls,
    standaloneScript,
    gtmCustomHtml,
    qaChecklist,
    warnings,
    filename: `split-test-${experimentKey}.html`,
  };
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    try {
      document.execCommand('copy');
      document.body.removeChild(el);
      return true;
    } catch {
      document.body.removeChild(el);
    }
  }
  return false;
}

function downloadHtmlFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SplitTestModal({
  isOpen,
  onClose,
  projectName,
  pageUrl,
  experiment,
  events,
  onExported,
}: SplitTestModalProps) {
  const baseId = useId();
  const [experimentKey, setExperimentKey] = useState<string>('');
  const [cssSelector, setCssSelector] = useState<string>('');
  const [trafficSplitVariantPct, setTrafficSplitVariantPct] = useState<number>(50);
  const [cookieDays, setCookieDays] = useState<number>(30);
  const [conversionEvent, setConversionEvent] = useState<string>('generate_lead');
  const [includeAntiFlicker, setIncludeAntiFlicker] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<SplitTab>('standalone');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [copiedUrlTarget, setCopiedUrlTarget] = useState<PreviewCopyTarget | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const conversionEventOptions = useMemo(() => {
    const conversionStageEvents = events.filter((ev) => ev.funnelStage === 'conversion');
    const otherEvents = events.filter((ev) => ev.funnelStage !== 'conversion');
    const ordered = [...conversionStageEvents, ...otherEvents];
    const seen = new Set<string>();
    const options: Array<{ value: string; label: string }> = [];

    for (const ev of ordered) {
      const name = (ev.eventName || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      options.push({
        value: name,
        label:
          ev.funnelStage === 'conversion' ? `${name} (Conversão)` : name,
      });
    }

    if (!seen.has('generate_lead')) {
      options.push({
        value: 'generate_lead',
        label: 'generate_lead (Padrão GA4)',
      });
    }

    return options;
  }, [events]);

  // Reset form defaults and focus management when modal opens / experiment changes
  useEffect(() => {
    if (isOpen && experiment) {
      setExperimentKey(buildExperimentKeyFromProposal(experiment));
      setCssSelector(inferCssSelectorFromTarget(experiment.elementTarget));
      setTrafficSplitVariantPct(50);
      setCookieDays(30);
      setIncludeAntiFlicker(true);
      setConversionEvent(conversionEventOptions[0]?.value || 'generate_lead');
      setActiveTab('standalone');
      setCopiedCode(false);
      setCopiedUrlTarget(null);

      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else if (!isOpen && previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [isOpen, experiment, conversionEventOptions]);

  // Escape & Tab focus trap
  useEffect(() => {
    if (!isOpen || !experiment) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
  }, [isOpen, experiment, onClose]);

  const requestPayload = useMemo<SplitTestSnippetRequest>(
    () => ({
      projectName,
      pageUrl,
      experiment: experiment ?? undefined,
      experimentKey: experimentKey.trim() || undefined,
      cssSelector: cssSelector.trim() || undefined,
      trafficSplitVariantPct,
      cookieDays,
      conversionEvent,
      includeAntiFlicker,
    }),
    [
      projectName,
      pageUrl,
      experiment,
      experimentKey,
      cssSelector,
      trafficSplitVariantPct,
      cookieDays,
      conversionEvent,
      includeAntiFlicker,
    ]
  );

  const localFallback = useMemo(
    () => buildLocalSplitTestSnippet(requestPayload, experiment),
    [requestPayload, experiment]
  );

  const [snippetData, setSnippetData] =
    useState<SplitTestSnippetResponse>(localFallback);

  // Instant local fallback + debounced POST /api/experiments/snippet (220ms)
  useEffect(() => {
    setSnippetData(localFallback);
    if (!isOpen || !experiment) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSyncing(true);
      try {
        const res = await generateSplitTestSnippet(
          requestPayload,
          controller.signal
        );
        if (
          !controller.signal.aborted &&
          res &&
          typeof res.standaloneScript === 'string' &&
          typeof res.gtmCustomHtml === 'string'
        ) {
          setSnippetData(res);
        }
      } catch {
        // Fallback local seguro já aplicado
      } finally {
        if (!controller.signal.aborted) {
          setIsSyncing(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, experiment, localFallback, requestPayload]);

  if (!isOpen || !experiment) {
    return null;
  }

  const handleCopyCode = async (code: string) => {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2400);
    }
  };

  const handleDownloadHtml = () => {
    const htmlDocument = [
      `<!DOCTYPE html>`,
      `<!-- TupiniRocket — Snippet de Split-Test A/B (${snippetData.experimentKey}) -->`,
      `<!-- Cole o bloco <style> + <script> abaixo no <head> da página de destino -->`,
      snippetData.standaloneScript,
      '',
    ].join('\n');
    downloadHtmlFile(snippetData.filename, htmlDocument);
    onExported?.(snippetData.filename, snippetData.experimentKey);
  };

  const handleCopyPreviewUrl = async (target: PreviewCopyTarget, url: string) => {
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedUrlTarget(target);
      window.setTimeout(() => {
        setCopiedUrlTarget((prev) => (prev === target ? null : prev));
      }, 2400);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (index + dir + SPLIT_TABS.length) % SPLIT_TABS.length;
    const nextTab = SPLIT_TABS[nextIdx];
    setActiveTab(nextTab.id);
    setCopiedCode(false);
    tabRefs.current[nextTab.id]?.focus();
  };

  const titleId = `${baseId}-title`;
  const keyInputId = `${baseId}-exp-key`;
  const selectorInputId = `${baseId}-css-selector`;
  const convEventId = `${baseId}-conv-event`;
  const antiFlickerId = `${baseId}-anti-flicker`;
  const panelId = `${baseId}-panel`;

  return (
    <div
      className="tr-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="tr-modal tr-modal-lg tr-split-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="tr-modal-header">
          <div className="tr-modal-heading">
            <div className="tr-modal-badges">
              <span className="tr-badge tr-badge-navy">
                <IconExperimentar size={13} />
                Split-Test A/B
              </span>
              <span className="tr-badge tr-badge-info" aria-live="polite">
                {isSyncing
                  ? 'Atualizando snippet...'
                  : `Controle ${snippetData.trafficSplitControlPct}% / Variante ${snippetData.trafficSplitVariantPct}%`}
              </span>
            </div>
            <h3 id={titleId} className="tr-modal-title">
              Implementar Experimento — {experiment.title}
            </h3>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="tr-btn tr-btn-ghost tr-modal-close"
            onClick={onClose}
            aria-label="Fechar janela de implementação do teste A/B"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="tr-modal-body">
          <div className="tr-split-controls">
            <div className="tr-field">
              <label className="tr-label" htmlFor={keyInputId}>
                Chave do experimento (<code>snake_case</code>)
              </label>
              <input
                id={keyInputId}
                type="text"
                className="tr-input"
                value={experimentKey}
                placeholder="exp_meu_experimento"
                onChange={(e) => setExperimentKey(e.target.value)}
              />
            </div>

            <div className="tr-field">
              <label className="tr-label" htmlFor={selectorInputId}>
                Seletor CSS alvo
              </label>
              <input
                id={selectorInputId}
                type="text"
                className="tr-input"
                value={cssSelector}
                placeholder="h1, [data-tr-target='headline']"
                onChange={(e) => setCssSelector(e.target.value)}
              />
            </div>

            <div className="tr-field">
              <label className="tr-label" htmlFor={convEventId}>
                Evento de conversão
              </label>
              <select
                id={convEventId}
                className="tr-select"
                value={conversionEvent}
                onChange={(e) => setConversionEvent(e.target.value)}
              >
                {conversionEventOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="tr-field tr-split-toggle-field">
              <span className="tr-label">Proteção visual</span>
              <label className="tr-split-checkbox-label" htmlFor={antiFlickerId}>
                <input
                  id={antiFlickerId}
                  type="checkbox"
                  checked={includeAntiFlicker}
                  onChange={(e) => setIncludeAntiFlicker(e.target.checked)}
                />
                <span>Anti-flicker (1,5s failsafe)</span>
              </label>
              <span className="tr-helper-text">
                Evita piscamento da copy original antes da troca para Variante B.
              </span>
            </div>

            <div className="tr-field tr-split-full-row">
              <span className="tr-label" id={`${baseId}-split-label`}>
                Split de tráfego (Controle A / Variante B)
              </span>
              <div
                className="tr-preset-row"
                role="group"
                aria-labelledby={`${baseId}-split-label`}
              >
                {TRAFFIC_PRESETS.map((preset) => {
                  const isActive = trafficSplitVariantPct === preset.variantPct;
                  return (
                    <button
                      key={preset.variantPct}
                      type="button"
                      aria-pressed={isActive}
                      className={`tr-preset-btn ${isActive ? 'is-active' : ''}`}
                      onClick={() => setTrafficSplitVariantPct(preset.variantPct)}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="tr-field tr-split-full-row">
              <span className="tr-label" id={`${baseId}-cookie-label`}>
                Persistência do cookie
              </span>
              <div
                className="tr-preset-row"
                role="group"
                aria-labelledby={`${baseId}-cookie-label`}
              >
                {COOKIE_PRESETS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={cookieDays === days}
                    className={`tr-preset-btn ${cookieDays === days ? 'is-active' : ''}`}
                    onClick={() => setCookieDays(days)}
                  >
                    {days} dias
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="tr-split-summary-bar" aria-label="Resumo técnico do experimento">
            <span className="tr-badge tr-badge-muted">
              Chave: <code>{snippetData.experimentKey}</code>
            </span>
            <span className="tr-badge tr-badge-muted">
              Cookie: <code>{snippetData.cookieName}</code>
            </span>
            <span className="tr-badge tr-badge-info">
              Tráfego: {snippetData.trafficSplitControlPct}% A /{' '}
              {snippetData.trafficSplitVariantPct}% B
            </span>
          </div>

          {snippetData.warnings.length > 0 && (
            <div className="tr-split-warnings" role="status" aria-live="polite">
              {snippetData.warnings.map((warning) => (
                <div key={warning} className="tr-notice-box">
                  <IconAlert size={18} />
                  <span>{warning}</span>
                </div>
              ))}
            </div>
          )}

          <div
            className="tr-tabs tr-split-tabs"
            role="tablist"
            aria-label="Formas de implementação do Split-Test"
          >
            {SPLIT_TABS.map((tab, index) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  id={`${baseId}-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={panelId}
                  tabIndex={isSelected ? 0 : -1}
                  className={`tr-tab ${isSelected ? 'tr-tab-active' : ''}`}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setCopiedCode(false);
                  }}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'standalone' && (
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-standalone`}
              className="tr-split-panel"
            >
              <div className="tr-code-wrap">
                <div className="tr-code-header">
                  <span className="tr-code-lang">
                    <IconCode size={14} /> Script Client-Side · {snippetData.filename}
                  </span>
                  <button
                    type="button"
                    className={`tr-btn tr-btn-sm ${
                      copiedCode ? 'tr-btn-gold' : 'tr-btn-primary'
                    }`}
                    onClick={() => handleCopyCode(snippetData.standaloneScript)}
                  >
                    {copiedCode ? (
                      <>
                        <IconCheck size={14} />
                        <span>Copiado!</span>
                      </>
                    ) : (
                      <span>Copiar script</span>
                    )}
                  </button>
                </div>
                <pre className="tr-code-block">
                  <code>{snippetData.standaloneScript}</code>
                </pre>
              </div>
            </div>
          )}

          {activeTab === 'gtm' && (
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-gtm`}
              className="tr-split-panel"
            >
              <div className="tr-split-gtm-guide">
                <span className="tr-badge tr-badge-green">
                  <IconCheck size={13} />
                  ES5 Compatível GTM
                </span>
                <p className="tr-muted-sm">
                  No Google Tag Manager, crie uma tag do tipo{' '}
                  <strong>HTML personalizado (Custom HTML)</strong>, cole o código
                  abaixo e acione no gatilho <strong>All Pages</strong> (ou apenas na
                  página do experimento).
                </p>
              </div>

              <div className="tr-code-wrap">
                <div className="tr-code-header">
                  <span className="tr-code-lang">
                    <IconCode size={14} /> GTM Custom HTML (ES5)
                  </span>
                  <button
                    type="button"
                    className={`tr-btn tr-btn-sm ${
                      copiedCode ? 'tr-btn-gold' : 'tr-btn-primary'
                    }`}
                    onClick={() => handleCopyCode(snippetData.gtmCustomHtml)}
                  >
                    {copiedCode ? (
                      <>
                        <IconCheck size={14} />
                        <span>Copiado!</span>
                      </>
                    ) : (
                      <span>Copiar tag GTM</span>
                    )}
                  </button>
                </div>
                <pre className="tr-code-block">
                  <code>{snippetData.gtmCustomHtml}</code>
                </pre>
              </div>
            </div>
          )}

          {activeTab === 'qa' && (
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-qa`}
              className="tr-split-panel tr-split-qa-panel"
            >
              <div className="tr-split-preview-list">
                <div className="tr-split-preview-card">
                  <div className="tr-split-preview-meta">
                    <span className="tr-badge tr-badge-blue">Controle A</span>
                    <code className="tr-split-preview-url">
                      {snippetData.previewUrls.control}
                    </code>
                  </div>
                  <button
                    type="button"
                    className={`tr-btn tr-btn-sm ${
                      copiedUrlTarget === 'control'
                        ? 'tr-btn-gold'
                        : 'tr-btn-ghost'
                    }`}
                    onClick={() =>
                      handleCopyPreviewUrl('control', snippetData.previewUrls.control)
                    }
                  >
                    {copiedUrlTarget === 'control' ? (
                      <>
                        <IconCheck size={14} />
                        <span>Copiada!</span>
                      </>
                    ) : (
                      <span>Copiar URL</span>
                    )}
                  </button>
                </div>

                <div className="tr-split-preview-card">
                  <div className="tr-split-preview-meta">
                    <span className="tr-badge tr-badge-green">Variante B</span>
                    <code className="tr-split-preview-url">
                      {snippetData.previewUrls.variant}
                    </code>
                  </div>
                  <button
                    type="button"
                    className={`tr-btn tr-btn-sm ${
                      copiedUrlTarget === 'variant'
                        ? 'tr-btn-gold'
                        : 'tr-btn-ghost'
                    }`}
                    onClick={() =>
                      handleCopyPreviewUrl('variant', snippetData.previewUrls.variant)
                    }
                  >
                    {copiedUrlTarget === 'variant' ? (
                      <>
                        <IconCheck size={14} />
                        <span>Copiada!</span>
                      </>
                    ) : (
                      <span>Copiar URL</span>
                    )}
                  </button>
                </div>

                <div className="tr-split-preview-card">
                  <div className="tr-split-preview-meta">
                    <span className="tr-badge tr-badge-muted">
                      Reset de Cookie/Storage
                    </span>
                    <code className="tr-split-preview-url">
                      {snippetData.previewUrls.reset}
                    </code>
                  </div>
                  <button
                    type="button"
                    className={`tr-btn tr-btn-sm ${
                      copiedUrlTarget === 'reset'
                        ? 'tr-btn-gold'
                        : 'tr-btn-ghost'
                    }`}
                    onClick={() =>
                      handleCopyPreviewUrl('reset', snippetData.previewUrls.reset)
                    }
                  >
                    {copiedUrlTarget === 'reset' ? (
                      <>
                        <IconCheck size={14} />
                        <span>Copiada!</span>
                      </>
                    ) : (
                      <span>Copiar URL</span>
                    )}
                  </button>
                </div>
              </div>

              <div className="tr-split-checklist-wrap">
                <h4 className="tr-split-checklist-title">
                  Checklist de QA antes da publicação
                </h4>
                <ul className="tr-split-checklist">
                  {snippetData.qaChecklist.map((step) => (
                    <li key={step} className="tr-split-checklist-item">
                      <IconCheck size={16} className="tr-text-green" />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>

        <div className="tr-modal-footer">
          <span className="tr-sr-status" aria-live="polite">
            {copiedCode
              ? 'Código copiado para a área de transferência.'
              : copiedUrlTarget
                ? 'URL de preview copiada para a área de transferência.'
                : ''}
          </span>
          <button
            type="button"
            className="tr-btn tr-btn-ghost"
            onClick={onClose}
          >
            Fechar
          </button>
          {activeTab === 'standalone' && (
            <>
              <button
                type="button"
                className={`tr-btn ${copiedCode ? 'tr-btn-gold' : 'tr-btn-ghost'}`}
                onClick={() => handleCopyCode(snippetData.standaloneScript)}
              >
                {copiedCode ? (
                  <>
                    <IconCheck size={15} />
                    <span>Script Copiado!</span>
                  </>
                ) : (
                  <span>Copiar script</span>
                )}
              </button>
              <button
                type="button"
                className="tr-btn tr-btn-primary"
                onClick={handleDownloadHtml}
              >
                <IconDownload size={15} />
                <span>Baixar .html</span>
              </button>
            </>
          )}
          {activeTab === 'gtm' && (
            <button
              type="button"
              className={`tr-btn ${copiedCode ? 'tr-btn-gold' : 'tr-btn-primary'}`}
              onClick={() => handleCopyCode(snippetData.gtmCustomHtml)}
            >
              {copiedCode ? (
                <>
                  <IconCheck size={15} />
                  <span>Tag GTM Copiada!</span>
                </>
              ) : (
                <span>Copiar tag GTM</span>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
