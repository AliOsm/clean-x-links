(function () {
  "use strict";

  const INSTALL_FLAG = Symbol.for("clean_x_links.installed.v1");
  if (window[INSTALL_FLAG]) return;
  try {
    Object.defineProperty(window, INSTALL_FLAG, {
      value: true,
      configurable: false,
      enumerable: false,
      writable: false,
    });
  } catch {
    window[INSTALL_FLAG] = true;
  }

  // __CLEAN_X_LINKS_INLINE_CLEANER__

  const {
    DEFAULT_SETTINGS,
    normalizeSettings,
    cleanUrl,
    cleanClipboardText,
    cleanHtmlLink,
  } = __CLEAN_X_LINKS_SCOPE__.CleanXLinks;

  const EVENT_CONFIG = "clean-x-links:config";
  const EVENT_READY = "clean-x-links:ready";
  const EVENT_CLEANED = "clean-x-links:cleaned";

  let currentSettings = normalizeSettings(DEFAULT_SETTINGS);
  let hasLoadedSettings = false;

  function notifyCleaned(source, removedParams) {
    try {
      window.dispatchEvent(
        new CustomEvent(EVENT_CLEANED, {
          detail: JSON.stringify({
            source,
            removedCount: Array.isArray(removedParams) ? removedParams.length : 0,
          }),
        })
      );
    } catch {
      // Never interfere with page execution.
    }
  }

  // ---- Navigation / SPA History Cleaning ----

  const origPushState =
    typeof History !== "undefined" && History.prototype ? History.prototype.pushState : null;
  const origReplaceState =
    typeof History !== "undefined" && History.prototype ? History.prototype.replaceState : null;

  function computeCleanedRelativeUrl(rawUrl) {
    if (!currentSettings.enabled || !currentSettings.cleanNavigation) {
      return null;
    }
    let resolved;
    try {
      resolved = new URL(String(rawUrl), window.location.href);
    } catch {
      return null;
    }

    const res = cleanUrl(resolved.href, currentSettings);
    if (!res.changed) return null;

    let cleaned;
    try {
      cleaned = new URL(res.url);
    } catch {
      return null;
    }

    if (cleaned.origin !== window.location.origin) {
      return null;
    }

    return {
      relativeUrl: cleaned.pathname + cleaned.search + cleaned.hash,
      removedParams: res.removedParams,
    };
  }

  function cleanCurrentLocation() {
    if (!hasLoadedSettings || !origReplaceState) return;
    const cleaned = computeCleanedRelativeUrl(window.location.href);
    if (!cleaned) return;
    try {
      origReplaceState.call(window.history, window.history.state, "", cleaned.relativeUrl);
      notifyCleaned("navigation", cleaned.removedParams);
    } catch {
      // Ignore History API errors on restricted origins.
    }
  }

  if (origPushState) {
    try {
      History.prototype.pushState = function pushState(state, unused, url) {
        if (url !== undefined && url !== null && url !== "") {
          const cleaned = computeCleanedRelativeUrl(url);
          if (cleaned) {
            notifyCleaned("navigation", cleaned.removedParams);
            return origPushState.call(this, state, unused, cleaned.relativeUrl);
          }
        }
        return origPushState.apply(this, arguments);
      };
    } catch {
      // Ignore non-writable prototype properties.
    }
  }

  if (origReplaceState) {
    try {
      History.prototype.replaceState = function replaceState(state, unused, url) {
        if (url !== undefined && url !== null && url !== "") {
          const cleaned = computeCleanedRelativeUrl(url);
          if (cleaned) {
            notifyCleaned("navigation", cleaned.removedParams);
            return origReplaceState.call(this, state, unused, cleaned.relativeUrl);
          }
        }
        return origReplaceState.apply(this, arguments);
      };
    } catch {
      // Ignore non-writable prototype properties.
    }
  }

  window.addEventListener("popstate", () => {
    cleanCurrentLocation();
  });

  // ---- Clipboard API: writeText & write ----

  function wrapWriteTextFn(origFn) {
    return function writeText(data) {
      if (typeof data === "string") {
        const res = cleanClipboardText(data, currentSettings);
        if (res.changed) {
          notifyCleaned("clipboard", res.removedParams);
          return origFn.call(this, res.text);
        }
      }
      return origFn.call(this, data);
    };
  }

  function wrapClipboardItemSync(item) {
    if (!item || !Array.isArray(item.types)) return item;
    const hasPlain = item.types.includes("text/plain");
    const hasHtml = item.types.includes("text/html");
    if (!hasPlain && !hasHtml) return item;

    const nextData = {};
    for (const type of item.types) {
      if (type === "text/plain") {
        nextData[type] = item.getType(type).then(async (blob) => {
          const text = await blob.text();
          const res = cleanClipboardText(text, currentSettings);
          if (res.changed) {
            notifyCleaned("clipboard", res.removedParams);
            return new Blob([res.text], { type: blob.type || "text/plain" });
          }
          return blob;
        });
      } else if (type === "text/html") {
        nextData[type] = item.getType(type).then(async (blob) => {
          const html = await blob.text();
          const res = cleanHtmlLink(html, currentSettings);
          if (res.changed) {
            if (!hasPlain) {
              notifyCleaned("clipboard", res.removedParams);
            }
            return new Blob([res.html], { type: blob.type || "text/html" });
          }
          return blob;
        });
      } else {
        nextData[type] = item.getType(type);
      }
    }

    const opts =
      item.presentationStyle && item.presentationStyle !== "unspecified"
        ? { presentationStyle: item.presentationStyle }
        : undefined;
    return opts ? new ClipboardItem(nextData, opts) : new ClipboardItem(nextData);
  }

  async function wrapClipboardItemAsync(item) {
    if (!item || !Array.isArray(item.types)) return item;
    const hasPlain = item.types.includes("text/plain");
    const hasHtml = item.types.includes("text/html");
    if (!hasPlain && !hasHtml) return item;

    const nextData = {};
    for (const type of item.types) {
      const blob = await item.getType(type);
      if (type === "text/plain") {
        const text = await blob.text();
        const res = cleanClipboardText(text, currentSettings);
        if (res.changed) {
          notifyCleaned("clipboard", res.removedParams);
          nextData[type] = new Blob([res.text], { type: blob.type || "text/plain" });
        } else {
          nextData[type] = blob;
        }
      } else if (type === "text/html") {
        const html = await blob.text();
        const res = cleanHtmlLink(html, currentSettings);
        if (res.changed) {
          if (!hasPlain) {
            notifyCleaned("clipboard", res.removedParams);
          }
          nextData[type] = new Blob([res.html], { type: blob.type || "text/html" });
        } else {
          nextData[type] = blob;
        }
      } else {
        nextData[type] = blob;
      }
    }

    const opts =
      item.presentationStyle && item.presentationStyle !== "unspecified"
        ? { presentationStyle: item.presentationStyle }
        : undefined;
    return opts ? new ClipboardItem(nextData, opts) : new ClipboardItem(nextData);
  }

  function wrapWriteFn(origFn) {
    return function write(items) {
      if (
        currentSettings.enabled &&
        Array.isArray(items) &&
        typeof ClipboardItem === "function"
      ) {
        try {
          const wrapped = items.map((item) => wrapClipboardItemSync(item));
          return origFn.call(this, wrapped);
        } catch {
          return Promise.all(items.map((item) => wrapClipboardItemAsync(item))).then(
            (resolved) => origFn.call(this, resolved)
          );
        }
      }
      return origFn.call(this, items);
    };
  }

  try {
    if (typeof Clipboard !== "undefined" && Clipboard.prototype) {
      if (typeof Clipboard.prototype.writeText === "function") {
        Clipboard.prototype.writeText = wrapWriteTextFn(Clipboard.prototype.writeText);
      }
      if (typeof Clipboard.prototype.write === "function") {
        Clipboard.prototype.write = wrapWriteFn(Clipboard.prototype.write);
      }
    }
    if (navigator.clipboard) {
      if (
        Object.prototype.hasOwnProperty.call(navigator.clipboard, "writeText") &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        navigator.clipboard.writeText = wrapWriteTextFn(navigator.clipboard.writeText);
      }
      if (
        Object.prototype.hasOwnProperty.call(navigator.clipboard, "write") &&
        typeof navigator.clipboard.write === "function"
      ) {
        navigator.clipboard.write = wrapWriteFn(navigator.clipboard.write);
      }
    }
  } catch {
    // Ignore restricted clipboard prototypes.
  }

  // ---- Legacy Copy Event & DataTransfer.setData ----

  let copyEventDepth = 0;

  window.addEventListener(
    "copy",
    () => {
      copyEventDepth++;
      Promise.resolve().then(() => {
        if (copyEventDepth > 0) copyEventDepth--;
      });
    },
    true
  );

  const origSetData =
    typeof DataTransfer !== "undefined" && DataTransfer.prototype
      ? DataTransfer.prototype.setData
      : null;

  if (origSetData) {
    try {
      DataTransfer.prototype.setData = function setData(format, data) {
        if (copyEventDepth > 0 && typeof format === "string" && typeof data === "string") {
          const lower = format.toLowerCase();
          if (lower === "text/plain" || lower === "text" || lower === "text/uri-list") {
            const res = cleanClipboardText(data, currentSettings);
            if (res.changed) {
              notifyCleaned("clipboard", res.removedParams);
              return origSetData.call(this, format, res.text);
            }
          } else if (lower === "text/html") {
            const res = cleanHtmlLink(data, currentSettings);
            if (res.changed) {
              return origSetData.call(this, format, res.html);
            }
          }
        }
        return origSetData.call(this, format, data);
      };
    } catch {
      // Ignore non-writable DataTransfer.
    }
  }

  function getSelectedText() {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === "TEXTAREA" ||
        (active.tagName === "INPUT" &&
          typeof active.selectionStart === "number" &&
          typeof active.selectionEnd === "number"))
    ) {
      const start = active.selectionStart;
      const end = active.selectionEnd;
      if (typeof start === "number" && typeof end === "number" && end > start) {
        return active.value.slice(start, end);
      }
    }

    const selection = window.getSelection ? window.getSelection() : null;
    return selection ? selection.toString() : "";
  }

  window.addEventListener(
    "copy",
    (event) => {
      if (event.defaultPrevented || !currentSettings.enabled || !event.clipboardData) {
        return;
      }
      const selected = getSelectedText();
      if (!selected) return;

      const res = cleanClipboardText(selected, currentSettings);
      if (res.changed && origSetData) {
        event.preventDefault();
        origSetData.call(event.clipboardData, "text/plain", res.text);
        notifyCleaned("clipboard", res.removedParams);
      }
    },
    false
  );

  // ---- Web Share API (Safari / Mobile) ----

  try {
    if (typeof Navigator !== "undefined" && Navigator.prototype && typeof Navigator.prototype.share === "function") {
      const origShare = Navigator.prototype.share;
      Navigator.prototype.share = function share(data) {
        if (currentSettings.enabled && data && typeof data === "object") {
          const cloned = Object.assign({}, data);
          let changed = false;
          let removed = [];
          if (typeof cloned.url === "string") {
            const urlRes = cleanUrl(cloned.url, currentSettings);
            if (urlRes.changed) {
              cloned.url = urlRes.url;
              changed = true;
              removed = removed.concat(urlRes.removedParams);
            }
          }
          if (typeof cloned.text === "string") {
            const textRes = cleanClipboardText(cloned.text, currentSettings);
            if (textRes.changed) {
              cloned.text = textRes.text;
              changed = true;
              removed = removed.concat(textRes.removedParams);
            }
          }
          if (changed) {
            notifyCleaned("share", removed);
            return origShare.call(this, cloned);
          }
        }
        return origShare.call(this, data);
      };
    }
  } catch {
    // Ignore restricted navigator.share.
  }

  // ---- Sync Settings From Isolated Bridge ----

  window.addEventListener(EVENT_CONFIG, (event) => {
    if (!event || typeof event.detail !== "string") return;
    try {
      const parsed = JSON.parse(event.detail);
      currentSettings = normalizeSettings(parsed);
      hasLoadedSettings = true;
      cleanCurrentLocation();
    } catch {
      // Keep current settings if payload is invalid.
    }
  });

  window.dispatchEvent(new CustomEvent(EVENT_READY));
})();
