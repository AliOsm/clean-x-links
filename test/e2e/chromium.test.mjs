import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { startMockXServer } from "./helpers/mock-x-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, "../../dist/chromium");

function findChromiumExecutable() {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) {
    return process.env.CHROMIUM_PATH;
  }

  try {
    const pwDefault = chromium.executablePath();
    if (pwDefault && fs.existsSync(pwDefault)) return pwDefault;
  } catch {
    // Continue searching cache.
  }

  const cacheDir = path.join(os.homedir(), ".cache", "ms-playwright");
  if (fs.existsSync(cacheDir)) {
    const entries = fs
      .readdirSync(cacheDir)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const entry of entries) {
      for (const rel of ["chrome-linux64/chrome", "chrome-linux/chrome"]) {
        const candidate = path.join(cacheDir, entry, rel);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }

  for (const sysPath of [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]) {
    if (fs.existsSync(sysPath)) return sysPath;
  }

  throw new Error(
    "No Chromium binary found. Install Chromium or set CHROMIUM_PATH."
  );
}

async function copyAndRead(page, buttonSelector, inputUrl) {
  await page.fill("#copy-input", inputUrl);
  await page.click(buttonSelector);
  await page.waitForFunction(() => {
    const text = document.getElementById("status-log").textContent || "";
    return text.length > 0 && !text.startsWith("read:");
  });
  await page.click("#btn-read-clipboard");
  await page.waitForFunction(() => {
    return (document.getElementById("status-log").textContent || "") === "read:ok";
  });
  return (await page.textContent("#clipboard-result")) || "";
}

test("Chromium E2E: clipboard cleaning, DNR navigation, SPA routing, and popup controls", async () => {
  assert.ok(
    fs.existsSync(path.join(EXT_DIR, "manifest.json")),
    "dist/chromium/manifest.json missing — run npm run build first"
  );

  const server = await startMockXServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "clean-x-links-chrome-"));
  let context;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: findChromiumExecutable(),
      headless: false,
      ignoreHTTPSErrors: true,
      args: [
        "--headless=new",
        `--disable-extensions-except=${EXT_DIR}`,
        `--load-extension=${EXT_DIR}`,
        `--proxy-server=${server.proxyUrl}`,
        "--proxy-bypass-list=<-loopback>",
        "--no-sandbox",
      ],
    });

    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: "https://x.com",
    });

    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
    }
    const extensionId = new URL(sw.url()).host;
    assert.ok(extensionId, "Extension service worker ID should be available");

    // Wait briefly for onInstalled DNR sync to finish.
    const ruleCount = await sw.evaluate(async () => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        if (rules.length >= 4) return rules.length;
        await new Promise((r) => setTimeout(r, 50));
      }
      return (await chrome.declarativeNetRequest.getDynamicRules()).length;
    });
    assert.equal(ruleCount, 4, "Expected all 4 DNR rules to be registered");

    const page = await context.newPage();

    // 1. Direct navigation to a status URL with OR, s, t, a -> stripped by DNR BEFORE hitting server.
    server.clearRequests();
    await page.goto(
      "https://x.com/AliOsm/status/1899999999999999999?s=20&t=abc123&OR=xyz&a=7",
      { waitUntil: "domcontentloaded" }
    );
    assert.equal(page.url(), "https://x.com/AliOsm/status/1899999999999999999");
    assert.equal(
      server.requests.some((r) => r.path.includes("OR=") || r.path.includes("s=20")),
      false,
      "DNR should strip query params before request reaches X servers"
    );

    // 2. Search navigation preserves q and f while stripping s, t, utm_source.
    await page.goto(
      "https://x.com/search?q=clean+links&f=live&s=20&t=abc&utm_source=share",
      { waitUntil: "domcontentloaded" }
    );
    assert.equal(page.url(), "https://x.com/search?q=clean+links&f=live");

    // 3. Auth/login route is NOT stripped.
    await page.goto(
      "https://x.com/i/flow/login?s=20&redirect_after_login=%2Fhome",
      { waitUntil: "domcontentloaded" }
    );
    assert.equal(
      page.url(),
      "https://x.com/i/flow/login?s=20&redirect_after_login=%2Fhome"
    );

    // Navigate back to a status page for clipboard and SPA tests.
    await page.goto("https://x.com/AliOsm/status/1234567890", {
      waitUntil: "domcontentloaded",
    });

    // Verify MAIN-world script did not leak globals onto window.
    const leakedGlobal = await page.evaluate(() => typeof window.CleanXLinks);
    assert.equal(leakedGlobal, "undefined", "content-main.js must not leak CleanXLinks onto window");

    // 4. navigator.clipboard.writeText cleans OR, s, t, rotating random keys, and unknown post params.
    const copiedWriteText = await copyAndRead(
      page,
      "#btn-write-text",
      "https://x.com/AliOsm/status/1234567890?s=20&t=tok999&OR=abc&future_param=1"
    );
    assert.equal(copiedWriteText, "https://x.com/AliOsm/status/1234567890");

    // Rotating random keys (I9, Ow, R5) on both status and profile links.
    const copiedRotatingProfile = await copyAndRead(
      page,
      "#btn-write-text",
      "https://x.com/alihfadel?I9=2vypKhOBB4giZgdcY1g&s=46"
    );
    assert.equal(copiedRotatingProfile, "https://x.com/alihfadel");

    // 5. navigator.clipboard.write(ClipboardItem) cleans text/plain cleanly.
    const copiedItem = await copyAndRead(
      page,
      "#btn-write-item",
      "https://twitter.com/AliOsm/status/555/photo/1?s=46&OR=foo"
    );
    assert.equal(copiedItem, "https://twitter.com/AliOsm/status/555/photo/1");

    // 6. Legacy hidden textarea + execCommand('copy') cleans copied share link.
    const copiedTextarea = await copyAndRead(
      page,
      "#btn-copy-textarea",
      "https://x.com/AliOsm/status/777?s=21&t=xyz&OR=9"
    );
    assert.equal(copiedTextarea, "https://x.com/AliOsm/status/777");

    // 7. Legacy copy event calling clipboardData.setData cleans copied share link.
    const copiedSetData = await copyAndRead(
      page,
      "#btn-copy-setdata",
      "https://x.com/AliOsm?s=20&t=abc&utm_medium=web"
    );
    assert.equal(copiedSetData, "https://x.com/AliOsm");

    // 8. Non-X URLs and prose text remain untouched.
    const copiedOtherUrl = await copyAndRead(
      page,
      "#btn-write-text",
      "https://example.com/post?s=20&OR=1"
    );
    assert.equal(copiedOtherUrl, "https://example.com/post?s=20&OR=1");

    const copiedProse = await copyAndRead(
      page,
      "#btn-write-text",
      "Look at https://x.com/AliOsm/status/123?s=20&OR=1 for details"
    );
    assert.equal(
      copiedProse,
      "Look at https://x.com/AliOsm/status/123?s=20&OR=1 for details"
    );

    // 9. SPA history.pushState strips tracking params in the address bar.
    await page.fill("#push-input", "/AliOsm/status/999999?s=46&t=spa&OR=bar");
    await page.click("#btn-push-state");
    assert.equal(page.url(), "https://x.com/AliOsm/status/999999");

    // 10. Popup UI: verify cleaned counter, add custom param, toggle stripAllOnStatus, toggle master switch.
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: "domcontentloaded",
    });

    await popup.waitForFunction(() => {
      const n = Number(document.getElementById("cleaned-count").textContent);
      return Number.isFinite(n) && n >= 5;
    });

    // Add a custom parameter "custom_track" via the popup form.
    await popup.fill("#input-param", "custom_track");
    await popup.click("#btn-add-param");
    await popup.waitForSelector('.chip[data-param="custom_track"]');

    // Give storage.onChanged a moment to propagate to the open X tab and DNR rules.
    await page.waitForTimeout(150);

    // Custom param should now be stripped on a profile link without reloading the tab.
    const copiedCustom = await copyAndRead(
      page,
      "#btn-write-text",
      "https://x.com/AliOsm?custom_track=secret&keep=yes"
    );
    assert.equal(copiedCustom, "https://x.com/AliOsm?keep=yes");

    // Add a custom wildcard param "foo_*" and verify direct navigation cleans it via content script.
    await popup.fill("#input-param", "foo_*");
    await popup.click("#btn-add-param");
    await popup.waitForSelector('.chip[data-param="foo_*"]');
    await page.waitForTimeout(150);

    await page.goto("https://x.com/AliOsm?foo_bar=123&keep=yes", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForFunction(() => location.href === "https://x.com/AliOsm?keep=yes");

    // Remove custom_track chip and reset defaults via popup.
    await popup.click('.chip[data-param="custom_track"] .chip-remove');
    await popup.waitForFunction(
      () => !document.querySelector('.chip[data-param="custom_track"]')
    );
    await popup.click("#btn-reset-params");
    await popup.waitForFunction(
      () =>
        !document.querySelector('.chip[data-param="foo_*"]') &&
        Boolean(document.querySelector('.chip[data-param="s"]'))
    );

    // Turn off "Strip all params on post links" -> unknown readable param on status URL is kept while listed params and rotating tokens are stripped.
    await popup.click('label:has(#toggle-strip-status)');
    await page.waitForTimeout(150);

    const copiedStatusSelective = await copyAndRead(
      page,
      "#btn-write-text",
      "https://x.com/AliOsm/status/888?R5=K-msHkSJhg4RpRs2O9A&t=gone&s=46&keep_me=1"
    );
    assert.equal(copiedStatusSelective, "https://x.com/AliOsm/status/888?keep_me=1");

    // Turn off the master Enabled switch -> dirty links and navigation are left untouched.
    await popup.click('label:has(#toggle-enabled)');
    await page.waitForTimeout(200);

    const copiedDisabled = await copyAndRead(
      page,
      "#btn-write-text",
      "https://x.com/AliOsm/status/888?s=20&OR=keep"
    );
    assert.equal(copiedDisabled, "https://x.com/AliOsm/status/888?s=20&OR=keep");

    await page.goto("https://x.com/AliOsm/status/888?s=20&OR=keep", {
      waitUntil: "domcontentloaded",
    });
    assert.equal(page.url(), "https://x.com/AliOsm/status/888?s=20&OR=keep");

    // Re-enable master switch -> cleaning resumes immediately without reload.
    await popup.click('label:has(#toggle-enabled)');
    await page.waitForTimeout(200);

    const copiedReenabled = await copyAndRead(
      page,
      "#btn-write-text",
      "https://x.com/AliOsm/status/888?s=46&I9=2vypKhOBB4giZgdcY1g"
    );
    assert.equal(copiedReenabled, "https://x.com/AliOsm/status/888");
  } finally {
    if (context) await context.close();
    await server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
