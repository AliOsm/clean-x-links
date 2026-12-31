import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { startMockXServer } from "./helpers/mock-x-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, "../../dist/firefox");
const EXT_ID = "clean-x-links@aliosm.dev";

function findBinary(envVar, candidates) {
  if (process.env[envVar] && fs.existsSync(process.env[envVar])) {
    return process.env[envVar];
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitForDriver(baseUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/status`);
      if (res.ok) return;
    } catch {
      // Wait for geckodriver to bind.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for geckodriver to start");
}

class WebDriverClient {
  constructor(baseUrl, sessionId) {
    this.baseUrl = baseUrl;
    this.sessionId = sessionId;
  }

  async req(method, endpoint, body) {
    const res = await fetch(`${this.baseUrl}/session/${this.sessionId}${endpoint}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) {
      const errMsg = json?.value?.message || JSON.stringify(json);
      throw new Error(`WebDriver ${method} ${endpoint} failed: ${errMsg}`);
    }
    return json.value;
  }

  navigate(url) {
    return this.req("POST", "/url", { url });
  }

  getUrl() {
    return this.req("GET", "/url");
  }

  execute(script, args = []) {
    return this.req("POST", "/execute/sync", { script, args });
  }

  executeAsync(script, args = []) {
    return this.req("POST", "/execute/async", { script, args });
  }

  findElement(css) {
    return this.req("POST", "/element", { using: "css selector", value: css });
  }

  async click(css) {
    const el = await this.findElement(css);
    const id = Object.values(el)[0];
    return this.req("POST", `/element/${id}/click`, {});
  }

  async fill(css, text) {
    const el = await this.findElement(css);
    const id = Object.values(el)[0];
    await this.req("POST", `/element/${id}/clear`, {});
    await this.req("POST", `/element/${id}/value`, { text });
  }

  async newTab() {
    const res = await this.req("POST", "/window/new", { type: "tab" });
    return res.handle;
  }

  getWindowHandle() {
    return this.req("GET", "/window");
  }

  switchToWindow(handle) {
    return this.req("POST", "/window", { handle });
  }

  installAddon(addonPath, temporary = true) {
    return this.req("POST", "/moz/addon/install", { path: addonPath, temporary });
  }

  deleteSession() {
    return fetch(`${this.baseUrl}/session/${this.sessionId}`, { method: "DELETE" });
  }
}

async function waitForCondition(fn, timeoutMs = 8000, intervalMs = 80) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  if (lastErr) throw lastErr;
  throw new Error("Timed out waiting for condition");
}

async function copyAndRead(client, buttonSelector, inputUrl) {
  await client.execute(
    `document.getElementById("copy-input").value = arguments[0];
     document.getElementById("status-log").textContent = "";`,
    [inputUrl]
  );
  await client.click(buttonSelector);
  await waitForCondition(async () => {
    const status = await client.execute(
      'return document.getElementById("status-log").textContent || "";'
    );
    return status.length > 0 && !status.startsWith("read:");
  });
  await client.click("#btn-read-clipboard");
  await waitForCondition(async () => {
    const status = await client.execute(
      'return document.getElementById("status-log").textContent || "";'
    );
    if (status.startsWith("read:err:")) {
      throw new Error(`Clipboard read failed in Firefox: ${status}`);
    }
    return status === "read:ok";
  });
  return client.execute('return document.getElementById("clipboard-result").textContent || "";');
}

test("Firefox E2E: clipboard cleaning, DNR navigation, SPA routing, and popup controls", async () => {
  assert.ok(
    fs.existsSync(path.join(EXT_DIR, "manifest.json")),
    "dist/firefox/manifest.json missing — run npm run build first"
  );

  const geckodriverPath = findBinary("GECKODRIVER_PATH", [
    "/usr/local/bin/geckodriver",
    "/usr/bin/geckodriver",
    "/snap/bin/geckodriver",
  ]);
  const firefoxPath = findBinary("FIREFOX_PATH", [
    "/snap/firefox/current/usr/lib/firefox/firefox",
    "/usr/lib/firefox/firefox",
    "/usr/lib/firefox-esr/firefox-esr",
    "/usr/bin/firefox",
    "/usr/bin/firefox-esr",
  ]);

  assert.ok(geckodriverPath, "geckodriver binary not found");
  assert.ok(firefoxPath, "firefox binary not found");

  const server = await startMockXServer();
  const driverPort = await getFreePort();
  const driverUrl = `http://127.0.0.1:${driverPort}`;

  const driverProc = spawn(geckodriverPath, ["--port", String(driverPort)], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  });

  let client;

  try {
    await waitForDriver(driverUrl);

    const sessionRes = await fetch(`${driverUrl}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        capabilities: {
          alwaysMatch: {
            browserName: "firefox",
            acceptInsecureCerts: true,
            "moz:firefoxOptions": {
              binary: firefoxPath,
              args: ["-headless"],
              prefs: {
                "network.proxy.type": 1,
                "network.proxy.http": "127.0.0.1",
                "network.proxy.http_port": server.proxyPort,
                "network.proxy.ssl": "127.0.0.1",
                "network.proxy.ssl_port": server.proxyPort,
                "network.proxy.no_proxies_on": "localhost, 127.0.0.1",
                "dom.events.asyncClipboard.readText": true,
                "dom.events.testing.asyncClipboard": true,
              },
            },
          },
        },
      }),
    });

    const sessionJson = await sessionRes.json();
    assert.ok(
      sessionRes.ok && sessionJson?.value?.sessionId,
      `Failed to start Firefox session: ${JSON.stringify(sessionJson)}`
    );

    client = new WebDriverClient(driverUrl, sessionJson.value.sessionId);

    // Install unpacked Firefox MV3 extension as a temporary add-on.
    await client.installAddon(EXT_DIR, true);

    // Resolve the installed extension's popup URL via Firefox's WebExtensionPolicy and open it in a tab.
    const xTab = await client.getWindowHandle();
    await client.req("POST", "/moz/context", { context: "chrome" });
    const popupUrl = await client.execute(
      `const policy = WebExtensionPolicy.getByID(arguments[0]);
       return policy ? policy.getURL("popup/popup.html") : null;`,
      [EXT_ID]
    );
    assert.ok(popupUrl, "Installed Firefox extension should expose popup URL");
    await client.execute(
      `const tab = gBrowser.addTab(arguments[0], {
         triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
       });
       gBrowser.selectedTab = tab;`,
      [popupUrl]
    );
    await client.req("POST", "/moz/context", { context: "content" });

    const handles = await waitForCondition(async () => {
      const h = await client.req("GET", "/window/handles");
      return h.length >= 2 ? h : null;
    });
    const popupTab = handles.find((h) => h !== xTab);
    await client.switchToWindow(popupTab);

    await waitForCondition(async () => {
      const url = await client.getUrl();
      return url === popupUrl;
    });

    await waitForCondition(async () => {
      const rulesCount = await client.executeAsync(`
        const done = arguments[arguments.length - 1];
        const ext = globalThis.browser ?? globalThis.chrome;
        ext.runtime.sendMessage({ type: "GET_DNR_RULES" }).then(
          (res) => done(res && res.ok ? res.rules.length : 0),
          () => done(0)
        );
      `);
      return rulesCount >= 4;
    });

    await client.switchToWindow(xTab);

    // 1. Direct navigation to a status URL with OR, s, t, a -> stripped by DNR BEFORE hitting server.
    server.clearRequests();
    await client.navigate(
      "https://x.com/AliOsm/status/1899999999999999999?s=20&t=abc123&OR=xyz&a=7"
    );
    assert.equal(await client.getUrl(), "https://x.com/AliOsm/status/1899999999999999999");
    assert.equal(
      server.requests.some((r) => r.path.includes("OR=") || r.path.includes("s=20")),
      false,
      "DNR should strip query params before request reaches X servers"
    );

    // 2. Search navigation preserves q and f while stripping s, t, utm_source.
    await client.navigate(
      "https://x.com/search?q=clean+links&f=live&s=20&t=abc&utm_source=share"
    );
    assert.equal(await client.getUrl(), "https://x.com/search?q=clean+links&f=live");

    // 3. Auth/login route is NOT stripped.
    await client.navigate(
      "https://x.com/i/flow/login?s=20&redirect_after_login=%2Fhome"
    );
    assert.equal(
      await client.getUrl(),
      "https://x.com/i/flow/login?s=20&redirect_after_login=%2Fhome"
    );

    // Navigate back to a status page for clipboard and SPA tests.
    await client.navigate("https://x.com/AliOsm/status/1234567890");

    // Verify MAIN-world script did not leak globals onto window.
    const leakedGlobal = await client.execute("return typeof window.CleanXLinks;");
    assert.equal(leakedGlobal, "undefined", "content-main.js must not leak CleanXLinks onto window");

    // 4. navigator.clipboard.writeText cleans OR, s, t, rotating random keys, and unknown post params.
    const copiedWriteText = await copyAndRead(
      client,
      "#btn-write-text",
      "https://x.com/AliOsm/status/1234567890?s=20&t=tok999&OR=abc&future_param=1"
    );
    assert.equal(copiedWriteText, "https://x.com/AliOsm/status/1234567890");

    // Rotating random keys (I9, Ow, R5) on profile links.
    const copiedRotatingProfile = await copyAndRead(
      client,
      "#btn-write-text",
      "https://x.com/alihfadel?Ow=BkUyzrtjQsmkQ6Hd1BU&s=46"
    );
    assert.equal(copiedRotatingProfile, "https://x.com/alihfadel");

    // 5. navigator.clipboard.write(ClipboardItem) cleans text/plain cleanly.
    const copiedItem = await copyAndRead(
      client,
      "#btn-write-item",
      "https://twitter.com/AliOsm/status/555/photo/1?s=46&OR=foo"
    );
    assert.equal(copiedItem, "https://twitter.com/AliOsm/status/555/photo/1");

    // 6. Legacy hidden textarea + execCommand('copy') cleans copied share link.
    const copiedTextarea = await copyAndRead(
      client,
      "#btn-copy-textarea",
      "https://x.com/AliOsm/status/777?s=21&t=xyz&OR=9"
    );
    assert.equal(copiedTextarea, "https://x.com/AliOsm/status/777");

    // 7. Legacy copy event calling clipboardData.setData cleans copied share link.
    const copiedSetData = await copyAndRead(
      client,
      "#btn-copy-setdata",
      "https://x.com/AliOsm?s=20&t=abc&utm_medium=web"
    );
    assert.equal(copiedSetData, "https://x.com/AliOsm");

    // 8. Non-X URLs and prose text remain untouched.
    const copiedOtherUrl = await copyAndRead(
      client,
      "#btn-write-text",
      "https://example.com/post?s=20&OR=1"
    );
    assert.equal(copiedOtherUrl, "https://example.com/post?s=20&OR=1");

    const copiedProse = await copyAndRead(
      client,
      "#btn-write-text",
      "Look at https://x.com/AliOsm/status/123?s=20&OR=1 for details"
    );
    assert.equal(
      copiedProse,
      "Look at https://x.com/AliOsm/status/123?s=20&OR=1 for details"
    );

    // 9. SPA history.pushState strips tracking params in the address bar.
    await client.execute(
      'document.getElementById("push-input").value = arguments[0];',
      ["/AliOsm/status/999999?s=46&t=spa&OR=bar"]
    );
    await client.click("#btn-push-state");
    assert.equal(await client.getUrl(), "https://x.com/AliOsm/status/999999");

    // 10. Popup UI: verify cleaned counter, add custom param, toggle stripAllOnStatus, toggle master switch.
    await client.switchToWindow(popupTab);

    await waitForCondition(async () => {
      const count = await client.execute(
        'return Number(document.getElementById("cleaned-count").textContent);'
      );
      return Number.isFinite(count) && count >= 5;
    });

    await client.fill("#input-param", "custom_track");
    await client.click("#btn-add-param");
    await waitForCondition(async () =>
      client.execute('return Boolean(document.querySelector(\'.chip[data-param="custom_track"]\'));')
    );

    // Switch back to X tab and verify custom param is stripped live without reload.
    await client.switchToWindow(xTab);
    await new Promise((r) => setTimeout(r, 150));

    const copiedCustom = await copyAndRead(
      client,
      "#btn-write-text",
      "https://x.com/AliOsm?custom_track=secret&keep=yes"
    );
    assert.equal(copiedCustom, "https://x.com/AliOsm?keep=yes");

    // Add a custom wildcard param "foo_*" and verify direct navigation cleans it via content script.
    await client.switchToWindow(popupTab);
    await client.fill("#input-param", "foo_*");
    await client.click("#btn-add-param");
    await waitForCondition(async () =>
      client.execute('return Boolean(document.querySelector(\'.chip[data-param="foo_*"]\'));')
    );

    await client.switchToWindow(xTab);
    await new Promise((r) => setTimeout(r, 150));
    await client.navigate("https://x.com/AliOsm?foo_bar=123&keep=yes");
    await waitForCondition(async () => (await client.getUrl()) === "https://x.com/AliOsm?keep=yes");

    // Remove custom_track chip and reset defaults via popup.
    await client.switchToWindow(popupTab);
    await client.click('.chip[data-param="custom_track"] .chip-remove');
    await waitForCondition(async () =>
      client.execute('return !document.querySelector(\'.chip[data-param="custom_track"]\');')
    );
    await client.click("#btn-reset-params");
    await waitForCondition(async () =>
      client.execute(
        'return !document.querySelector(\'.chip[data-param="foo_*"]\') && Boolean(document.querySelector(\'.chip[data-param="s"]\'));'
      )
    );

    // Disable stripAllOnStatus -> unknown readable params on status URL stay while listed params & rotating tokens are removed.
    await client.click('label[for="toggle-strip-status"]');
    await new Promise((r) => setTimeout(r, 150));

    await client.switchToWindow(xTab);
    const copiedStatusSelective = await copyAndRead(
      client,
      "#btn-write-text",
      "https://x.com/AliOsm/status/888?R5=K-msHkSJhg4RpRs2O9A&t=gone&s=46&keep_me=1"
    );
    assert.equal(copiedStatusSelective, "https://x.com/AliOsm/status/888?keep_me=1");

    // Disable master switch -> copied links and navigation are left untouched.
    await client.switchToWindow(popupTab);
    await client.click('label[aria-label="Enable Clean X Links"]');
    await new Promise((r) => setTimeout(r, 200));

    await client.switchToWindow(xTab);
    const copiedDisabled = await copyAndRead(
      client,
      "#btn-write-text",
      "https://x.com/AliOsm/status/888?s=20&OR=keep"
    );
    assert.equal(copiedDisabled, "https://x.com/AliOsm/status/888?s=20&OR=keep");

    await client.navigate("https://x.com/AliOsm/status/888?s=20&OR=keep");
    assert.equal(await client.getUrl(), "https://x.com/AliOsm/status/888?s=20&OR=keep");

    // Re-enable master switch -> cleaning resumes immediately without reload.
    await client.switchToWindow(popupTab);
    await client.click('label[aria-label="Enable Clean X Links"]');
    await new Promise((r) => setTimeout(r, 200));

    await client.switchToWindow(xTab);
    const copiedReenabled = await copyAndRead(
      client,
      "#btn-write-text",
      "https://x.com/AliOsm/status/888?s=46&I9=2vypKhOBB4giZgdcY1g"
    );
    assert.equal(copiedReenabled, "https://x.com/AliOsm/status/888");
  } finally {
    if (client) {
      await client.deleteSession().catch(() => {});
    }
    driverProc.kill("SIGTERM");
    await server.close();
  }
});
