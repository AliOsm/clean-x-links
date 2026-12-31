(function () {
  "use strict";

  const ext = globalThis.browser ?? globalThis.chrome;
  const {
    DEFAULT_PARAMS,
    DEFAULT_SETTINGS,
    normalizeSettings,
    sanitizeParamPattern,
  } = globalThis.CleanXLinks;

  const SETTINGS_KEY = "settings";
  const COUNT_KEY = "cleanedCount";

  const els = {
    enabled: document.getElementById("toggle-enabled"),
    stripStatus: document.getElementById("toggle-strip-status"),
    stripRotating: document.getElementById("toggle-strip-rotating"),
    cleanNav: document.getElementById("toggle-clean-nav"),
    statusLabel: document.getElementById("status-label"),
    cleanedCount: document.getElementById("cleaned-count"),
    cleanedLabel: document.getElementById("cleaned-label"),
    btnResetCount: document.getElementById("btn-reset-count"),
    btnResetParams: document.getElementById("btn-reset-params"),
    addParamForm: document.getElementById("add-param-form"),
    inputParam: document.getElementById("input-param"),
    paramError: document.getElementById("param-error"),
    paramList: document.getElementById("param-list"),
    settingsPanel: document.getElementById("settings-panel"),
    paramsPanel: document.getElementById("params-panel"),
  };

  let currentSettings = normalizeSettings(DEFAULT_SETTINGS);

  function storageGet(area, key) {
    if (!area) return Promise.resolve({});
    try {
      const result = area.get(key);
      if (result && typeof result.then === "function") {
        return result.then((res) => res || {});
      }
    } catch {
      // Fall back to callback style if needed.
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

  function storageSet(area, items) {
    if (!area) return Promise.resolve();
    try {
      const result = area.set(items);
      if (result && typeof result.then === "function") {
        return result;
      }
    } catch {
      // Fall back to callback style if needed.
    }
    return new Promise((resolve, reject) => {
      try {
        area.set(items, () => {
          const err = ext.runtime && ext.runtime.lastError;
          if (err) reject(new Error(err.message));
          else resolve();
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
      // Use defaults.
    }

    return normalizeSettings(DEFAULT_SETTINGS);
  }

  async function saveSettings(next) {
    const normalized = normalizeSettings(next);
    currentSettings = normalized;
    render();

    let saved = false;
    try {
      if (ext.storage && ext.storage.sync) {
        await storageSet(ext.storage.sync, { [SETTINGS_KEY]: normalized });
        saved = true;
      }
    } catch {
      // Fall back to storage.local.
    }

    if (!saved) {
      try {
        if (ext.storage && ext.storage.local) {
          await storageSet(ext.storage.local, { [SETTINGS_KEY]: normalized });
        }
      } catch {
        // Ignore storage errors.
      }
    }

    try {
      if (ext.runtime && typeof ext.runtime.sendMessage === "function") {
        await ext.runtime.sendMessage({
          type: "SYNC_DNR_RULES",
          settings: normalized,
        });
      }
    } catch {
      // Background storage.onChanged will also sync rules.
    }
  }

  async function loadCount() {
    try {
      if (ext.storage && ext.storage.local) {
        const data = await storageGet(ext.storage.local, COUNT_KEY);
        return typeof data[COUNT_KEY] === "number" && data[COUNT_KEY] >= 0 ? data[COUNT_KEY] : 0;
      }
    } catch {
      // Ignore.
    }
    return 0;
  }

  function renderCount(count) {
    els.cleanedCount.textContent = String(count);
    els.cleanedLabel.textContent = count === 1 ? "link cleaned" : "links cleaned";
  }

  function setError(message) {
    if (!message) {
      els.paramError.hidden = true;
      els.paramError.textContent = "";
    } else {
      els.paramError.hidden = false;
      els.paramError.textContent = message;
    }
  }

  function render() {
    els.enabled.checked = currentSettings.enabled;
    els.stripStatus.checked = currentSettings.stripAllOnStatus;
    els.stripRotating.checked = currentSettings.stripRotatingTokens;
    els.cleanNav.checked = currentSettings.cleanNavigation;

    els.statusLabel.textContent = currentSettings.enabled
      ? "Active on x.com & twitter.com"
      : "Paused";

    els.settingsPanel.classList.toggle("is-disabled", !currentSettings.enabled);
    els.paramsPanel.classList.toggle("is-disabled", !currentSettings.enabled);

    els.paramList.textContent = "";

    if (currentSettings.params.length === 0) {
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = "No parameters configured.";
      els.paramList.appendChild(empty);
      return;
    }

    for (const param of currentSettings.params) {
      const li = document.createElement("li");
      li.className = "chip";
      li.dataset.param = param;

      const label = document.createElement("span");
      label.textContent = param;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "chip-remove";
      removeBtn.textContent = "×";
      removeBtn.setAttribute("aria-label", "Remove " + param);
      removeBtn.addEventListener("click", () => {
        const nextParams = currentSettings.params.filter(
          (item) => item.toLowerCase() !== param.toLowerCase()
        );
        saveSettings({ ...currentSettings, params: nextParams });
      });

      li.appendChild(label);
      li.appendChild(removeBtn);
      els.paramList.appendChild(li);
    }
  }

  els.enabled.addEventListener("change", () => {
    saveSettings({ ...currentSettings, enabled: els.enabled.checked });
  });

  els.stripStatus.addEventListener("change", () => {
    saveSettings({ ...currentSettings, stripAllOnStatus: els.stripStatus.checked });
  });

  els.stripRotating.addEventListener("change", () => {
    saveSettings({ ...currentSettings, stripRotatingTokens: els.stripRotating.checked });
  });

  els.cleanNav.addEventListener("change", () => {
    saveSettings({ ...currentSettings, cleanNavigation: els.cleanNav.checked });
  });

  els.addParamForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const raw = els.inputParam.value.trim();
    if (!raw) {
      setError("Enter a parameter name (e.g. OR, s, or utm_*).");
      return;
    }

    const tokens = raw.split(/[\s,]+/).filter(Boolean);
    const toAdd = [];
    const invalid = [];

    for (const token of tokens) {
      const sanitized = sanitizeParamPattern(token);
      if (sanitized) {
        toAdd.push(sanitized);
      } else {
        invalid.push(token);
      }
    }

    if (invalid.length > 0 && toAdd.length === 0) {
      setError("Invalid parameter name. Use letters, digits, _, -, ., or *.");
      return;
    }

    const existingLower = new Set(currentSettings.params.map((p) => p.toLowerCase()));
    const merged = [...currentSettings.params];
    let addedAny = false;

    for (const item of toAdd) {
      if (!existingLower.has(item.toLowerCase())) {
        existingLower.add(item.toLowerCase());
        merged.push(item);
        addedAny = true;
      }
    }

    if (!addedAny) {
      setError("Parameter is already in the list.");
      return;
    }

    setError("");
    els.inputParam.value = "";
    saveSettings({ ...currentSettings, params: merged });
  });

  els.inputParam.addEventListener("input", () => {
    if (!els.paramError.hidden) {
      setError("");
    }
  });

  els.btnResetParams.addEventListener("click", () => {
    setError("");
    saveSettings({ ...currentSettings, params: [...DEFAULT_PARAMS] });
  });

  els.btnResetCount.addEventListener("click", async () => {
    renderCount(0);
    try {
      if (ext.storage && ext.storage.local) {
        await storageSet(ext.storage.local, { [COUNT_KEY]: 0 });
      }
    } catch {
      // Ignore.
    }
  });

  if (ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener((changes, areaName) => {
      if ((areaName === "sync" || areaName === "local") && changes[SETTINGS_KEY]) {
        currentSettings = normalizeSettings(changes[SETTINGS_KEY].newValue);
        render();
      }
      if (areaName === "local" && changes[COUNT_KEY]) {
        const nextVal = changes[COUNT_KEY].newValue;
        renderCount(typeof nextVal === "number" ? nextVal : 0);
      }
    });
  }

  Promise.all([loadSettings(), loadCount()]).then(([settings, count]) => {
    currentSettings = settings;
    render();
    renderCount(count);
  });
})();
