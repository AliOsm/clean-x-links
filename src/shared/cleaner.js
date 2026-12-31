(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else if (root) {
    root.CleanXLinks = api;
  }
})(typeof __CLEAN_X_LINKS_SCOPE__ !== "undefined" ? __CLEAN_X_LINKS_SCOPE__ : globalThis, function () {
  "use strict";

  const X_HOSTS = new Set([
    "x.com",
    "www.x.com",
    "mobile.x.com",
    "twitter.com",
    "www.twitter.com",
    "mobile.twitter.com",
    "m.twitter.com",
  ]);

  const DEFAULT_PARAMS = Object.freeze([
    "OR",
    "s",
    "t",
    "a",
    "ref_src",
    "ref_url",
    "cxt",
    "cn",
    "twclid",
    "fbclid",
    "gclid",
    "utm_*",
  ]);

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    stripAllOnStatus: true,
    stripRotatingTokens: true,
    cleanNavigation: true,
    params: DEFAULT_PARAMS,
  });

  // Functional short query keys legitimately used by X routes (search, intents, embeds, etc.).
  const SAFE_SHORT_KEYS = new Set([
    "q",
    "f",
    "src",
    "pf",
    "lf",
    "lang",
    "tab",
    "id",
    "mx",
    "url",
    "text",
    "via",
    "type",
    "page",
    "mode",
    "view",
    "list",
    "name",
    "code",
    "user",
    "sort",
  ]);

  const OPAQUE_KEY_RE = /^[A-Za-z0-9]{1,4}$/;
  const OPAQUE_TOKEN_VAL_RE = /^[A-Za-z0-9_-]{12,64}$/;

  // Never strip parameters from auth/login/OAuth routes.
  const AUTH_PATH_RE =
    /^\/(i\/flow|oauth|oauth2|login|logout|account\/access|account\/login_verification|sessions)(\/|$)/i;

  // Shareable entity URLs where query parameters are purely tracking.
  const STATUS_LIKE_PATH_RE =
    /^\/(([^/]+\/status(es)?|i\/(web\/)?status|[^/]+\/article|i\/article|i\/spaces|i\/broadcasts|i\/lists|i\/communities)\/[^/?#]+)(\/.*)?$/i;

  const VALID_PARAM_RE = /^[A-Za-z0-9_.*-]+$/;

  function isXHost(hostname) {
    if (typeof hostname !== "string") return false;
    return X_HOSTS.has(hostname.toLowerCase());
  }

  function isAuthPath(pathname) {
    if (typeof pathname !== "string") return false;
    return AUTH_PATH_RE.test(pathname);
  }

  function isStatusLikePath(pathname) {
    if (typeof pathname !== "string") return false;
    return STATUS_LIKE_PATH_RE.test(pathname);
  }

  function sanitizeParamPattern(raw) {
    if (typeof raw !== "string") return null;
    let cleaned = raw.trim();
    if (!cleaned) return null;

    // Allow users to paste "?s=20", "&OR=1", or "utm_source=x" and normalize cleanly.
    cleaned = cleaned.replace(/^[?&]+/, "");
    const eqIndex = cleaned.indexOf("=");
    if (eqIndex !== -1) {
      cleaned = cleaned.slice(0, eqIndex);
    }
    cleaned = cleaned.trim();

    if (!cleaned || !VALID_PARAM_RE.test(cleaned)) {
      return null;
    }

    // Disallow a bare "*" wildcard that would wipe every query param globally.
    if (/^\*+$/.test(cleaned)) {
      return null;
    }

    return cleaned;
  }

  function normalizeParamList(list) {
    if (!Array.isArray(list)) {
      return [...DEFAULT_PARAMS];
    }
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const sanitized = sanitizeParamPattern(item);
      if (!sanitized) continue;
      const key = sanitized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(sanitized);
    }
    return out;
  }

  function isHighEntropyToken(value) {
    if (typeof value !== "string" || !OPAQUE_TOKEN_VAL_RE.test(value)) {
      return false;
    }
    const hasLower = /[a-z]/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    const hasDigit = /[0-9]/.test(value);
    const hasSymbol = /[-_]/.test(value);
    const classes =
      (hasLower ? 1 : 0) + (hasUpper ? 1 : 0) + (hasDigit ? 1 : 0) + (hasSymbol ? 1 : 0);

    if (classes >= 3) return true;
    if (hasUpper && hasLower) return true;
    if (hasDigit && (hasUpper || hasLower)) return true;
    return false;
  }

  // Detects X's rotating share tracking parameters where the key itself is randomized
  // (e.g. ?I9=2vypKhOBB4giZgdcY1g, ?Ow=BkUyzrtjQsmkQ6Hd1BU, ?R5=K-msHkSJhg4RpRs2O9A).
  function isRotatingTrackingParam(key, value) {
    if (typeof key !== "string" || typeof value !== "string") return false;
    if (!OPAQUE_KEY_RE.test(key)) return false;
    if (SAFE_SHORT_KEYS.has(key.toLowerCase())) return false;
    return isHighEntropyToken(value);
  }

  function normalizeSettings(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    return {
      enabled: typeof source.enabled === "boolean" ? source.enabled : DEFAULT_SETTINGS.enabled,
      stripAllOnStatus:
        typeof source.stripAllOnStatus === "boolean"
          ? source.stripAllOnStatus
          : DEFAULT_SETTINGS.stripAllOnStatus,
      stripRotatingTokens:
        typeof source.stripRotatingTokens === "boolean"
          ? source.stripRotatingTokens
          : DEFAULT_SETTINGS.stripRotatingTokens,
      cleanNavigation:
        typeof source.cleanNavigation === "boolean"
          ? source.cleanNavigation
          : DEFAULT_SETTINGS.cleanNavigation,
      params: Array.isArray(source.params)
        ? normalizeParamList(source.params)
        : [...DEFAULT_PARAMS],
    };
  }

  function escapeRegex(str) {
    return str.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }

  function compileParamMatcher(params) {
    const exact = new Set();
    const wildcards = [];

    for (const pattern of params) {
      if (pattern.includes("*")) {
        const regexBody = pattern.split("*").map(escapeRegex).join(".*");
        wildcards.push(new RegExp("^" + regexBody + "$", "i"));
      } else {
        exact.add(pattern.toLowerCase());
      }
    }

    return function matchesParam(key) {
      const lower = key.toLowerCase();
      if (exact.has(lower)) return true;
      for (let i = 0; i < wildcards.length; i++) {
        if (wildcards[i].test(key)) return true;
      }
      return false;
    };
  }

  function stripEmptyQuestionMark(urlString) {
    // URL.prototype.toString() preserves a trailing "?" when the original input had an empty query.
    return urlString.replace(/\?(?=#|$)/, "");
  }

  function cleanUrl(input, rawSettings) {
    if (typeof input !== "string" || !input) {
      return { url: input, changed: false, removedParams: [] };
    }

    const settings = normalizeSettings(rawSettings);
    if (!settings.enabled) {
      return { url: input, changed: false, removedParams: [] };
    }

    let parsed;
    try {
      parsed = new URL(input);
    } catch {
      return { url: input, changed: false, removedParams: [] };
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { url: input, changed: false, removedParams: [] };
    }

    if (!isXHost(parsed.hostname) || isAuthPath(parsed.pathname)) {
      return { url: input, changed: false, removedParams: [] };
    }

    const hadQuestionMark = input.includes("?");
    if (!hadQuestionMark) {
      return { url: input, changed: false, removedParams: [] };
    }

    if (settings.stripAllOnStatus && isStatusLikePath(parsed.pathname)) {
      const removedParams = [];
      for (const [key] of parsed.searchParams.entries()) {
        removedParams.push(key);
      }
      parsed.search = "";
      const cleaned = stripEmptyQuestionMark(parsed.toString());
      return {
        url: cleaned,
        changed: cleaned !== input,
        removedParams,
      };
    }

    const matchesParam = compileParamMatcher(settings.params);
    const removedParams = [];
    const kept = [];

    for (const [key, value] of parsed.searchParams.entries()) {
      if (
        matchesParam(key) ||
        (settings.stripRotatingTokens && isRotatingTrackingParam(key, value))
      ) {
        removedParams.push(key);
      } else {
        kept.push([key, value]);
      }
    }

    if (removedParams.length === 0) {
      return { url: input, changed: false, removedParams: [] };
    }

    if (kept.length === 0) {
      parsed.search = "";
    } else {
      const nextParams = new URLSearchParams();
      for (const [key, value] of kept) {
        nextParams.append(key, value);
      }
      parsed.search = nextParams.toString();
    }

    const cleaned = stripEmptyQuestionMark(parsed.toString());
    return {
      url: cleaned,
      changed: cleaned !== input,
      removedParams,
    };
  }

  function cleanClipboardText(text, rawSettings) {
    if (typeof text !== "string" || !text) {
      return { text, changed: false, removedParams: [] };
    }

    // Only clean single-URL payloads (optionally surrounded by whitespace)
    // so copying prose or code snippets from posts is never altered.
    const match = text.match(/^(\s*)(\S+)(\s*)$/);
    if (!match) {
      return { text, changed: false, removedParams: [] };
    }

    const result = cleanUrl(match[2], rawSettings);
    if (!result.changed) {
      return { text, changed: false, removedParams: [] };
    }

    return {
      text: match[1] + result.url + match[3],
      changed: true,
      removedParams: result.removedParams,
    };
  }

  function cleanHtmlLink(html, rawSettings) {
    if (typeof html !== "string" || !html) {
      return { html, changed: false, removedParams: [] };
    }

    let changed = false;
    const removedParams = [];
    const updated = html.replace(
      /(href\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi,
      function (full, prefix, quote, rawHref) {
        // Decode &amp; before parsing URL, then re-encode if needed.
        const decoded = rawHref.replace(/&amp;/g, "&");
        const result = cleanUrl(decoded, rawSettings);
        if (!result.changed) return full;
        changed = true;
        removedParams.push(...result.removedParams);
        const encoded = result.url.replace(/&/g, "&amp;");
        return prefix + quote + encoded + quote;
      }
    );

    return { html: updated, changed, removedParams };
  }

  return {
    X_HOSTS,
    DEFAULT_PARAMS,
    DEFAULT_SETTINGS,
    AUTH_PATH_RE,
    STATUS_LIKE_PATH_RE,
    isXHost,
    isAuthPath,
    isStatusLikePath,
    isHighEntropyToken,
    isRotatingTrackingParam,
    sanitizeParamPattern,
    normalizeParamList,
    normalizeSettings,
    compileParamMatcher,
    cleanUrl,
    cleanClipboardText,
    cleanHtmlLink,
  };
});
