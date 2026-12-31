"use strict";

if (!globalThis.CleanXLinks && typeof importScripts === "function") {
  importScripts("shared/cleaner.js", "shared/dnr-rules.js");
}

const ext = globalThis.browser ?? globalThis.chrome;
const { DEFAULT_SETTINGS, normalizeSettings } = globalThis.CleanXLinks;
const { buildDnrRules } = globalThis.CleanXLinksDnr;

const SETTINGS_KEY = "settings";
const COUNT_KEY = "cleanedCount";

function storageGet(area, keys) {
  if (!area) return Promise.resolve({});
  try {
    const result = area.get(keys);
    if (result && typeof result.then === "function") {
      return result.then((res) => res || {});
    }
  } catch {
    // Fall back to callback-style call if required.
  }
  return new Promise((resolve, reject) => {
    try {
      area.get(keys, (result) => {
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
    // Fall back to callback-style call if required.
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
    // Fall back to storage.local when storage.sync is unavailable.
  }

  try {
    if (ext.storage && ext.storage.local) {
      const local = await storageGet(ext.storage.local, SETTINGS_KEY);
      if (local && local[SETTINGS_KEY]) {
        return normalizeSettings(local[SETTINGS_KEY]);
      }
    }
  } catch {
    // Use defaults if storage is completely unavailable.
  }

  return normalizeSettings(DEFAULT_SETTINGS);
}

async function ensureDefaultSettings() {
  const settings = await loadSettings();
  try {
    if (ext.storage && ext.storage.sync) {
      const existing = await storageGet(ext.storage.sync, SETTINGS_KEY);
      if (!existing || !existing[SETTINGS_KEY]) {
        await storageSet(ext.storage.sync, { [SETTINGS_KEY]: settings });
      }
      return settings;
    }
  } catch {
    // Fall back to storage.local.
  }

  try {
    if (ext.storage && ext.storage.local) {
      const existing = await storageGet(ext.storage.local, SETTINGS_KEY);
      if (!existing || !existing[SETTINGS_KEY]) {
        await storageSet(ext.storage.local, { [SETTINGS_KEY]: settings });
      }
    }
  } catch {
    // Ignore storage write errors.
  }

  return settings;
}

let dnrSyncQueue = Promise.resolve();

function syncDnrRules(explicitSettings) {
  dnrSyncQueue = dnrSyncQueue
    .catch(() => {})
    .then(async () => {
      if (!ext.declarativeNetRequest) return;
      const settings = explicitSettings
        ? normalizeSettings(explicitSettings)
        : await loadSettings();
      const nextRules = buildDnrRules(settings);
      const existingRules = await ext.declarativeNetRequest.getDynamicRules();
      const removeRuleIds = existingRules.map((rule) => rule.id);

      await ext.declarativeNetRequest.updateDynamicRules({
        removeRuleIds,
        addRules: nextRules,
      });
    });

  return dnrSyncQueue;
}

let countQueue = Promise.resolve();

function incrementCleanedCount(delta) {
  const amount = Number.isInteger(delta) && delta > 0 && delta <= 50 ? delta : 1;
  countQueue = countQueue
    .catch(() => {})
    .then(async () => {
      if (!ext.storage || !ext.storage.local) return 0;
      const data = await storageGet(ext.storage.local, COUNT_KEY);
      const current = typeof data[COUNT_KEY] === "number" && data[COUNT_KEY] >= 0 ? data[COUNT_KEY] : 0;
      const next = current + amount;
      await storageSet(ext.storage.local, { [COUNT_KEY]: next });
      return next;
    });
  return countQueue;
}

ext.runtime.onInstalled.addListener(() => {
  ensureDefaultSettings().then((settings) => syncDnrRules(settings));
});

if (ext.runtime.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    syncDnrRules();
  });
}

if (ext.storage && ext.storage.onChanged) {
  ext.storage.onChanged.addListener((changes, areaName) => {
    if ((areaName === "sync" || areaName === "local") && changes[SETTINGS_KEY]) {
      syncDnrRules(changes[SETTINGS_KEY].newValue);
    }
  });
}

ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.type === "INCREMENT_CLEANED") {
    incrementCleanedCount(message.count)
      .then((count) => sendResponse({ ok: true, count }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "SYNC_DNR_RULES") {
    syncDnrRules(message.settings)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "GET_DNR_RULES") {
    if (!ext.declarativeNetRequest) {
      sendResponse({ ok: true, rules: [] });
      return false;
    }
    ext.declarativeNetRequest
      .getDynamicRules()
      .then((rules) => sendResponse({ ok: true, rules }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  return false;
});

// Ensure DNR rules are synced when the background context wakes up cleanly.
syncDnrRules();
