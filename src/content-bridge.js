(function () {
  "use strict";

  const ext = globalThis.browser ?? globalThis.chrome;
  const { DEFAULT_SETTINGS, normalizeSettings } = globalThis.CleanXLinks;

  const SETTINGS_KEY = "settings";
  const EVENT_CONFIG = "clean-x-links:config";
  const EVENT_READY = "clean-x-links:ready";
  const EVENT_CLEANED = "clean-x-links:cleaned";

  let currentSettings = normalizeSettings(DEFAULT_SETTINGS);
  let loaded = false;

  function pushConfigToMain(settings) {
    // Serialize as a JSON string so Firefox's XrayWrapper never blocks MAIN world access.
    window.dispatchEvent(
      new CustomEvent(EVENT_CONFIG, {
        detail: JSON.stringify(settings),
      })
    );
  }

  function storageGet(area, key) {
    if (!area) return Promise.resolve({});
    try {
      const result = area.get(key);
      if (result && typeof result.then === "function") {
        return result.then((res) => res || {});
      }
    } catch {
      // Fall back to callback-style call if required.
    }
    return new Promise((resolve, reject) => {
      try {
        area.get(key, (result) => {
          const err = ext.runtime && ext.runtime.lastError;
          if (err) reject(new Error(err.message));
          else resolve(result || {});
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function loadSettings() {
    try {
      if (ext.storage && ext.storage.sync) {
        const synced = await storageGet(ext.storage.sync, SETTINGS_KEY);
        if (synced && synced[SETTINGS_KEY]) {
          return normalizeSettings(synced[SETTINGS_KEY]);
        }
      }
    } catch {
      // Fall back to storage.local.
    }

    try {
      if (ext.storage && ext.storage.local) {
        const local = await storageGet(ext.storage.local, SETTINGS_KEY);
        if (local && local[SETTINGS_KEY]) {
          return normalizeSettings(local[SETTINGS_KEY]);
        }
      }
    } catch {
      // Use default settings.
    }

    return normalizeSettings(DEFAULT_SETTINGS);
  }

  window.addEventListener(EVENT_READY, () => {
    if (loaded) {
      pushConfigToMain(currentSettings);
    }
  });

  window.addEventListener(EVENT_CLEANED, (event) => {
    if (!event || typeof event.detail !== "string") return;
    try {
      const payload = JSON.parse(event.detail);
      if (!payload || typeof payload.source !== "string") return;
      if (ext.runtime && typeof ext.runtime.sendMessage === "function") {
        const maybePromise = ext.runtime.sendMessage({
          type: "INCREMENT_CLEANED",
          count: 1,
        });
        if (maybePromise && typeof maybePromise.catch === "function") {
          maybePromise.catch(() => {});
        }
      }
    } catch {
      // Ignore malformed payloads.
    }
  });

  if (ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes, areaName) => {
      if ((areaName === "sync" || areaName === "local") && changes[SETTINGS_KEY]) {
        currentSettings = normalizeSettings(changes[SETTINGS_KEY].newValue);
        loaded = true;
        pushConfigToMain(currentSettings);
      }
    });
  }

  loadSettings().then((settings) => {
    currentSettings = settings;
    loaded = true;
    pushConfigToMain(currentSettings);
  });
})();
