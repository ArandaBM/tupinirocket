const EXPERIMENT_KEY_REGEX = /^[a-z][a-z0-9_]{2,39}$/;
const CONVERSION_EVENT_REGEX = /^[a-z][a-z0-9_]{1,39}$/;
const DEFAULT_EXPERIMENT_KEY = 'exp_tupinirocket_ab';
const DEFAULT_CONVERSION_EVENT = 'conversion';
const DEFAULT_PAGE_URL = 'https://exemplo.com.br/';
const DEFAULT_SELECTOR = '[data-tr-target="experiment-target"], h1';
const ANTI_FLICKER_TIMEOUT_MS = 1500;
const OBSERVER_TIMEOUT_MS = 4000;

function stripAccents(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function safeJsonForScript(value) {
  return JSON.stringify(value)
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<\/style/gi, '<\\/style')
    .replace(/<!--/g, '<\\!--')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function clampInteger(raw, min, max, fallback) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

function sanitizeKeyCandidate(raw) {
  if (typeof raw !== 'string') return '';
  let normalized = stripAccents(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!normalized) return '';
  normalized = normalized.replace(/^exp_/, '');
  if (!normalized) return '';

  const candidate = `exp_${normalized}`.slice(0, 40).replace(/_+$/g, '');
  return EXPERIMENT_KEY_REGEX.test(candidate) ? candidate : '';
}

/**
 * Gera uma chave determinística snake_case no padrão /^[a-z][a-z0-9_]{2,39}$/
 * com prefixo "exp_", derivada de experiment.title ou experiment.id.
 */
export function buildExperimentKey(experiment) {
  const rawSource =
    typeof experiment === 'string'
      ? experiment
      : typeof experiment?.title === 'string' && experiment.title.trim()
        ? experiment.title
        : typeof experiment?.id === 'string' && experiment.id.trim()
          ? experiment.id
          : '';

  return sanitizeKeyCandidate(rawSource) || DEFAULT_EXPERIMENT_KEY;
}

/**
 * Infere um seletor CSS prático a partir da descrição do elemento alvo.
 */
export function inferCssSelector(elementTarget) {
  const normalized = stripAccents(
    typeof elementTarget === 'string' ? elementTarget : '',
  )
    .trim()
    .toLowerCase();

  if (!normalized) {
    return DEFAULT_SELECTOR;
  }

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

  return DEFAULT_SELECTOR;
}

function sanitizeExperimentKey(rawKey, experiment, warnings) {
  if (typeof rawKey === 'string' && rawKey.trim()) {
    const trimmed = rawKey.trim();
    if (EXPERIMENT_KEY_REGEX.test(trimmed)) {
      return trimmed;
    }

    const sanitized = stripAccents(trimmed)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    const withPrefix = sanitized
      ? /^[a-z]/.test(sanitized)
        ? sanitized
        : `exp_${sanitized}`
      : '';
    const finalKey = withPrefix.slice(0, 40).replace(/_+$/g, '');

    if (EXPERIMENT_KEY_REGEX.test(finalKey)) {
      warnings.push(
        `A chave "${trimmed}" foi ajustada para "${finalKey}" para seguir o padrão snake_case (/^[a-z][a-z0-9_]{2,39}$/).`,
      );
      return finalKey;
    }

    const fallback = buildExperimentKey(experiment);
    warnings.push(
      `A chave "${trimmed}" era inválida; foi usada a chave automática "${fallback}".`,
    );
    return fallback;
  }

  return buildExperimentKey(experiment);
}

function sanitizeConversionEvent(rawEvent, warnings) {
  if (typeof rawEvent !== 'string' || !rawEvent.trim()) {
    return DEFAULT_CONVERSION_EVENT;
  }

  const trimmed = rawEvent.trim();
  if (CONVERSION_EVENT_REGEX.test(trimmed)) {
    return trimmed;
  }

  const normalized = stripAccents(trimmed)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/g, '');

  if (CONVERSION_EVENT_REGEX.test(normalized)) {
    warnings.push(
      `O evento de conversão "${trimmed}" foi normalizado para "${normalized}" (padrão GA4 snake_case).`,
    );
    return normalized;
  }

  warnings.push(
    `O evento de conversão "${trimmed}" não segue o padrão GA4; foi usado "${DEFAULT_CONVERSION_EVENT}" como fallback.`,
  );
  return DEFAULT_CONVERSION_EVENT;
}

function sanitizeCssSelector(rawSelector, experiment, warnings) {
  const inferred = inferCssSelector(experiment?.elementTarget);
  if (typeof rawSelector !== 'string' || !rawSelector.trim()) {
    return inferred;
  }

  const cleaned = rawSelector
    .replace(/<\/style/gi, '')
    .replace(/<\/script/gi, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[;{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);

  if (!cleaned) {
    warnings.push(
      `O seletor CSS informado ficou vazio após sanitização; foi usado "${inferred}".`,
    );
    return inferred;
  }

  if (cleaned !== rawSelector.trim()) {
    warnings.push(
      'O seletor CSS teve caracteres potencialmente inseguros removidos para proteger a tag <style>.',
    );
  }

  return cleaned;
}

function buildPreviewUrls(pageUrl, experimentKey, warnings) {
  let baseUrl;
  const raw = typeof pageUrl === 'string' ? pageUrl.trim() : '';

  if (!raw) {
    warnings.push(
      `URL da página não informada; links de preview gerados com base em "${DEFAULT_PAGE_URL}".`,
    );
    baseUrl = new URL(DEFAULT_PAGE_URL);
  } else {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Protocolo inválido');
      }
      baseUrl = parsed;
    } catch {
      warnings.push(
        `A URL "${raw}" é inválida ou não usa http/https; links de preview gerados com base em "${DEFAULT_PAGE_URL}".`,
      );
      baseUrl = new URL(DEFAULT_PAGE_URL);
    }
  }

  const param = `tr_preview_${experimentKey}`;
  const makeUrl = (value) => {
    const u = new URL(baseUrl.toString());
    u.searchParams.set(param, value);
    return u.toString();
  };

  return {
    control: makeUrl('A'),
    variant: makeUrl('B'),
    reset: makeUrl('reset'),
  };
}

function sanitizeCopyText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 1000);
}

function buildStandaloneScript(config) {
  const safeConfigJson = safeJsonForScript(config);
  const styleBlock = config.includeAntiFlicker
    ? `<style id="tr-ab-style-${config.experimentKey}">\n  html.tr-ab-pending-${config.experimentKey} ${config.cssSelector} {\n    opacity: 0 !important;\n    visibility: hidden !important;\n  }\n</style>\n`
    : '';

  return `${styleBlock}<script>
(function () {
  var cfg = ${safeConfigJson};
  var root = document.documentElement;
  var pendingClass = 'tr-ab-pending-' + cfg.experimentKey;
  var previewParam = 'tr_preview_' + cfg.experimentKey;
  var unlocked = false;
  var observer = null;
  var safetyTimer = null;
  var flickerTimer = null;

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    if (cfg.includeAntiFlicker && root && root.classList) {
      root.classList.remove(pendingClass);
    }
    if (flickerTimer) {
      window.clearTimeout(flickerTimer);
      flickerTimer = null;
    }
  }

  if (cfg.includeAntiFlicker && root && root.classList) {
    root.classList.add(pendingClass);
    flickerTimer = window.setTimeout(unlock, cfg.antiFlickerTimeoutMs);
  }

  function readCookie(name) {
    var cookies = document.cookie ? document.cookie.split(';') : [];
    var prefix = name + '=';
    for (var i = 0; i < cookies.length; i += 1) {
      var part = cookies[i].replace(/^\\s+/, '');
      if (part.indexOf(prefix) === 0) {
        try {
          return decodeURIComponent(part.slice(prefix.length));
        } catch (_e) {
          return part.slice(prefix.length);
        }
      }
    }
    return '';
  }

  function writeCookie(name, value, days) {
    var maxAge = Math.max(1, days) * 86400;
    var secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie =
      name +
      '=' +
      encodeURIComponent(value) +
      '; path=/; max-age=' +
      maxAge +
      '; SameSite=Lax' +
      secureFlag;
  }

  function clearCookie(name) {
    var secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = name + '=; path=/; max-age=0; SameSite=Lax' + secureFlag;
  }

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch (_e) {
      return '';
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_e) {
      // Armazenamento indisponível em modo restrito.
    }
  }

  function clearStorage(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (_e) {
      // Armazenamento indisponível em modo restrito.
    }
  }

  function normalizeVariant(value) {
    if (!value) return '';
    var upper = String(value).trim().toUpperCase();
    return upper === 'A' || upper === 'B' ? upper : '';
  }

  function readPreviewOverride() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var raw = params.get(previewParam);
      if (!raw) return '';
      var lowered = raw.trim().toLowerCase();
      if (lowered === 'reset') return 'reset';
      return normalizeVariant(lowered);
    } catch (_e) {
      return '';
    }
  }

  function trackImpression(variantId, isPreview) {
    var store = window.__trTrackedExperiments || {};
    window.__trTrackedExperiments = store;
    if (store[cfg.experimentKey]) return;
    store[cfg.experimentKey] = variantId;

    var variantName = variantId === 'B' ? 'Variante (B)' : 'Controle (A)';
    var payload = {
      event: 'experiment_impression',
      experiment_id: cfg.experimentKey,
      experiment_name: cfg.experimentName,
      variant_id: variantId,
      variant_name: variantName
    };
    if (isPreview) {
      payload.preview_mode = true;
      payload.debug_mode = true;
    }

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);

    if (typeof window.gtag === 'function') {
      var gtagParams = {
        experiment_id: cfg.experimentKey,
        experiment_name: cfg.experimentName,
        variant_id: variantId,
        variant_name: variantName
      };
      if (isPreview) {
        gtagParams.preview_mode = true;
        gtagParams.debug_mode = true;
      }
      window.gtag('event', 'experiment_impression', gtagParams);
    }
  }

  function applyVariantDom() {
    if (!cfg.variantCopy) return true;
    var nodes;
    try {
      nodes = document.querySelectorAll(cfg.cssSelector);
    } catch (_e) {
      return true;
    }
    if (!nodes || nodes.length === 0) return false;
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].textContent !== cfg.variantCopy) {
        nodes[i].textContent = cfg.variantCopy;
      }
    }
    return true;
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (safetyTimer) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
  }

  var override = readPreviewOverride();
  if (override === 'reset') {
    clearCookie(cfg.cookieName);
    clearStorage(cfg.cookieName);
    unlock();
    return;
  }

  var variantId = '';
  var isPreview = false;

  if (override === 'A' || override === 'B') {
    variantId = override;
    isPreview = true;
  } else {
    var cookieVal = normalizeVariant(readCookie(cfg.cookieName));
    var storageVal = normalizeVariant(readStorage(cfg.cookieName));
    variantId = cookieVal || storageVal;
    if (!variantId) {
      variantId = Math.random() * 100 < cfg.trafficSplitVariantPct ? 'B' : 'A';
    }
    writeCookie(cfg.cookieName, variantId, cfg.cookieDays);
    writeStorage(cfg.cookieName, variantId);
  }

  if (variantId === 'A') {
    unlock();
    trackImpression('A', isPreview);
    return;
  }

  function runVariant() {
    var applied = applyVariantDom();
    if (applied) {
      unlock();
      stopObserver();
    }
    return applied;
  }

  trackImpression('B', isPreview);

  if (runVariant()) {
    return;
  }

  if (typeof window.MutationObserver === 'function' && root) {
    observer = new window.MutationObserver(function () {
      runVariant();
    });
    observer.observe(root, { childList: true, subtree: true });
    safetyTimer = window.setTimeout(function () {
      stopObserver();
      unlock();
    }, cfg.observerTimeoutMs);
  } else {
    safetyTimer = window.setTimeout(function () {
      runVariant();
      unlock();
    }, 300);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      runVariant();
    });
  }
})();
</script>`;
}

function buildGtmCustomHtml(config) {
  const safeConfigJson = safeJsonForScript(config);
  const styleBlock = config.includeAntiFlicker
    ? `<style id="tr-ab-style-${config.experimentKey}">\n  html.tr-ab-pending-${config.experimentKey} ${config.cssSelector} {\n    opacity: 0 !important;\n    visibility: hidden !important;\n  }\n</style>\n`
    : '';

  // Estritamente compatível com ES5 (somente var e function) para o compilador do GTM.
  return `${styleBlock}<script>
(function () {
  var cfg = ${safeConfigJson};
  var root = document.documentElement;
  var pendingClass = 'tr-ab-pending-' + cfg.experimentKey;
  var previewParam = 'tr_preview_' + cfg.experimentKey;
  var unlocked = false;
  var observer = null;
  var safetyTimer = null;
  var flickerTimer = null;

  function addPendingClass() {
    if (!cfg.includeAntiFlicker || !root) return;
    var current = root.className || '';
    var pattern = new RegExp('(^|\\\\s)' + pendingClass + '(\\\\s|$)');
    if (!pattern.test(current)) {
      root.className = current ? current + ' ' + pendingClass : pendingClass;
    }
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    if (cfg.includeAntiFlicker && root) {
      var current = root.className || '';
      var pattern = new RegExp('(^|\\\\s)' + pendingClass + '(\\\\s|$)', 'g');
      root.className = current.replace(pattern, ' ').replace(/\\s+/g, ' ').replace(/^\\s+|\\s+$/g, '');
    }
    if (flickerTimer) {
      window.clearTimeout(flickerTimer);
      flickerTimer = null;
    }
  }

  if (cfg.includeAntiFlicker) {
    addPendingClass();
    flickerTimer = window.setTimeout(unlock, cfg.antiFlickerTimeoutMs);
  }

  function getQueryParam(name) {
    var search = window.location.search || '';
    if (!search || search.length < 2) return '';
    var query = search.charAt(0) === '?' ? search.substring(1) : search;
    var pairs = query.split('&');
    for (var i = 0; i < pairs.length; i += 1) {
      var pair = pairs[i];
      if (!pair) continue;
      var eqIndex = pair.indexOf('=');
      var rawKey = eqIndex >= 0 ? pair.substring(0, eqIndex) : pair;
      var rawVal = eqIndex >= 0 ? pair.substring(eqIndex + 1) : '';
      var key = '';
      var val = '';
      try {
        key = decodeURIComponent(rawKey.replace(/\\+/g, ' '));
        val = decodeURIComponent(rawVal.replace(/\\+/g, ' '));
      } catch (err) {
        continue;
      }
      if (key === name) {
        return val;
      }
    }
    return '';
  }

  function readCookie(name) {
    var raw = document.cookie || '';
    if (!raw) return '';
    var parts = raw.split(';');
    var prefix = name + '=';
    for (var i = 0; i < parts.length; i += 1) {
      var part = parts[i].replace(/^\\s+/, '');
      if (part.indexOf(prefix) === 0) {
        var val = part.substring(prefix.length);
        try {
          return decodeURIComponent(val);
        } catch (err) {
          return val;
        }
      }
    }
    return '';
  }

  function writeCookie(name, value, days) {
    var maxAge = (days > 0 ? days : 1) * 86400;
    var secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie =
      name +
      '=' +
      encodeURIComponent(value) +
      '; path=/; max-age=' +
      maxAge +
      '; SameSite=Lax' +
      secureFlag;
  }

  function clearCookie(name) {
    var secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = name + '=; path=/; max-age=0; SameSite=Lax' + secureFlag;
  }

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch (err) {
      return '';
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (err) {
      return;
    }
  }

  function clearStorage(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (err) {
      return;
    }
  }

  function normalizeVariant(value) {
    if (!value) return '';
    var upper = String(value).replace(/^\\s+|\\s+$/g, '').toUpperCase();
    return upper === 'A' || upper === 'B' ? upper : '';
  }

  function trackImpression(variantId, isPreview) {
    if (!window.__trTrackedExperiments) {
      window.__trTrackedExperiments = {};
    }
    if (window.__trTrackedExperiments[cfg.experimentKey]) return;
    window.__trTrackedExperiments[cfg.experimentKey] = variantId;

    var variantName = variantId === 'B' ? 'Variante (B)' : 'Controle (A)';
    var payload = {
      event: 'experiment_impression',
      experiment_id: cfg.experimentKey,
      experiment_name: cfg.experimentName,
      variant_id: variantId,
      variant_name: variantName
    };
    if (isPreview) {
      payload.preview_mode = true;
      payload.debug_mode = true;
    }

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
  }

  function applyVariantDom() {
    if (!cfg.variantCopy) return true;
    var nodes;
    try {
      nodes = document.querySelectorAll(cfg.cssSelector);
    } catch (err) {
      return true;
    }
    if (!nodes || nodes.length === 0) return false;
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].textContent !== cfg.variantCopy) {
        nodes[i].textContent = cfg.variantCopy;
      }
    }
    return true;
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (safetyTimer) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
  }

  var rawPreview = getQueryParam(previewParam);
  var lowerPreview = rawPreview ? rawPreview.replace(/^\\s+|\\s+$/g, '').toLowerCase() : '';
  if (lowerPreview === 'reset') {
    clearCookie(cfg.cookieName);
    clearStorage(cfg.cookieName);
    unlock();
    return;
  }

  var previewVariant = normalizeVariant(lowerPreview);
  var variantId = '';
  var isPreview = false;

  if (previewVariant) {
    variantId = previewVariant;
    isPreview = true;
  } else {
    var fromCookie = normalizeVariant(readCookie(cfg.cookieName));
    var fromStorage = normalizeVariant(readStorage(cfg.cookieName));
    variantId = fromCookie || fromStorage;
    if (!variantId) {
      variantId = Math.random() * 100 < cfg.trafficSplitVariantPct ? 'B' : 'A';
    }
    writeCookie(cfg.cookieName, variantId, cfg.cookieDays);
    writeStorage(cfg.cookieName, variantId);
  }

  if (variantId === 'A') {
    unlock();
    trackImpression('A', isPreview);
    return;
  }

  function runVariant() {
    var applied = applyVariantDom();
    if (applied) {
      unlock();
      stopObserver();
    }
    return applied;
  }

  trackImpression('B', isPreview);

  if (runVariant()) {
    return;
  }

  if (typeof window.MutationObserver === 'function' && root) {
    observer = new window.MutationObserver(function () {
      runVariant();
    });
    observer.observe(root, { childList: true, subtree: true });
    safetyTimer = window.setTimeout(function () {
      stopObserver();
      unlock();
    }, cfg.observerTimeoutMs);
  } else {
    safetyTimer = window.setTimeout(function () {
      runVariant();
      unlock();
    }, 300);
  }

  if (document.addEventListener && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      runVariant();
    });
  }
})();
</script>`;
}

/**
 * Gera os snippets prontos para execução de um teste A/B (script standalone e HTML
 * customizado ES5 para Google Tag Manager), com sticky bucketing, override de preview,
 * troca segura via textContent, anti-flicker opcional e telemetria deduplicada.
 */
export function buildSplitTestSnippet({
  projectName = '',
  pageUrl = '',
  experiment = {},
  experimentKey = '',
  cssSelector = '',
  trafficSplitVariantPct = 50,
  cookieDays = 30,
  conversionEvent = 'conversion',
  includeAntiFlicker = true,
} = {}) {
  const warnings = [];
  const safeExperiment =
    experiment && typeof experiment === 'object' ? experiment : {};

  const safeProjectName =
    typeof projectName === 'string' && projectName.trim()
      ? projectName.trim().slice(0, 120)
      : 'Projeto';

  const safeExperimentKey = sanitizeExperimentKey(
    experimentKey,
    safeExperiment,
    warnings,
  );
  const cookieName = `tr_ab_${safeExperimentKey}`;

  const safeSplitVariant = clampInteger(trafficSplitVariantPct, 10, 90, 50);
  if (
    trafficSplitVariantPct !== undefined &&
    Number.isFinite(Number(trafficSplitVariantPct)) &&
    Math.round(Number(trafficSplitVariantPct)) !== safeSplitVariant
  ) {
    warnings.push(
      `A divisão de tráfego para a Variante B foi ajustada para ${safeSplitVariant}% (limite permitido: 10% a 90%).`,
    );
  }
  const safeSplitControl = 100 - safeSplitVariant;

  const safeCookieDays = clampInteger(cookieDays, 1, 90, 30);
  if (
    cookieDays !== undefined &&
    Number.isFinite(Number(cookieDays)) &&
    Math.round(Number(cookieDays)) !== safeCookieDays
  ) {
    warnings.push(
      `A duração do cookie foi ajustada para ${safeCookieDays} dia(s) (limite permitido: 1 a 90 dias).`,
    );
  }

  const safeIncludeAntiFlicker =
    typeof includeAntiFlicker === 'boolean' ? includeAntiFlicker : true;
  if (!safeIncludeAntiFlicker) {
    warnings.push(
      'Anti-flicker desativado: visitantes da Variante B podem perceber uma breve troca visual (FOOC) no carregamento.',
    );
  }

  const safeConversionEvent = sanitizeConversionEvent(conversionEvent, warnings);
  const safeCssSelector = sanitizeCssSelector(
    cssSelector,
    safeExperiment,
    warnings,
  );

  if (
    safeCssSelector === DEFAULT_SELECTOR ||
    safeCssSelector.includes('data-tr-target="experiment-target"')
  ) {
    warnings.push(
      'Seletor CSS genérico detectado. Adicione um atributo data-tr-target específico ou informe o seletor exato do elemento no HTML antes de publicar.',
    );
  }

  const controlCopy = sanitizeCopyText(safeExperiment.controlCopy);
  const variantCopy = sanitizeCopyText(safeExperiment.variantCopy);

  if (!variantCopy) {
    warnings.push(
      'A copy da Variante B está vazia: o script fará o sorteio e enviará experiment_impression, mas não alterará o texto da página até você preencher variantCopy.',
    );
  } else if (
    controlCopy &&
    controlCopy.toLowerCase() === variantCopy.toLowerCase()
  ) {
    warnings.push(
      'A copy do Controle (A) e da Variante (B) são idênticas. Ajuste a variação antes de iniciar o experimento para evitar resultado inconclusivo.',
    );
  }

  const previewUrls = buildPreviewUrls(pageUrl, safeExperimentKey, warnings);
  const experimentName =
    typeof safeExperiment.title === 'string' && safeExperiment.title.trim()
      ? safeExperiment.title.trim().slice(0, 120)
      : safeExperimentKey;

  const clientConfig = {
    projectName: safeProjectName,
    experimentKey: safeExperimentKey,
    experimentName,
    cookieName,
    cssSelector: safeCssSelector,
    trafficSplitVariantPct: safeSplitVariant,
    cookieDays: safeCookieDays,
    conversionEvent: safeConversionEvent,
    includeAntiFlicker: safeIncludeAntiFlicker,
    antiFlickerTimeoutMs: ANTI_FLICKER_TIMEOUT_MS,
    observerTimeoutMs: OBSERVER_TIMEOUT_MS,
    variantCopy,
  };

  const standaloneScript = buildStandaloneScript(clientConfig);
  const gtmCustomHtml = buildGtmCustomHtml(clientConfig);

  const qaChecklist = [
    `Abrir a URL de preview do Controle (?tr_preview_${safeExperimentKey}=A) em aba anônima e confirmar que o elemento original não foi alterado e que nenhum cookie de produção foi gravado.`,
    `Abrir a URL de preview da Variante (?tr_preview_${safeExperimentKey}=B) e validar que o seletor "${safeCssSelector}" recebeu o novo texto sem quebrar layout no desktop e no mobile.`,
    `Abrir a URL de reset (?tr_preview_${safeExperimentKey}=reset) e confirmar no DevTools que o cookie "${cookieName}" e a chave homônima no localStorage foram limpos.`,
    `No GTM Preview ou GA4 DebugView, confirmar o disparo único do evento "experiment_impression" com experiment_id="${safeExperimentKey}" e variant_id ("A" ou "B").`,
    `Simular a ação de conversão e validar que o evento "${safeConversionEvent}" dispara após a exposição para garantir atribuição correta no BigQuery.`,
    `Após atingir pelo menos 100 usuários por variante, conferir se a divisão real está próxima de ${safeSplitControl}% / ${safeSplitVariant}% e rodar o teste de SRM na aba Estatística.`,
  ];

  return {
    experimentKey: safeExperimentKey,
    cookieName,
    cssSelector: safeCssSelector,
    trafficSplitControlPct: safeSplitControl,
    trafficSplitVariantPct: safeSplitVariant,
    cookieDays: safeCookieDays,
    conversionEvent: safeConversionEvent,
    previewUrls,
    standaloneScript,
    gtmCustomHtml,
    qaChecklist,
    warnings,
    filename: `split-test-${safeExperimentKey}.html`,
  };
}
