#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const EXT_DIR = path.join(ROOT, "dist", "chromium");
const DOCS_DIR = path.join(ROOT, "docs");
const ICON_PATH = path.join(ROOT, "src", "icons", "icon-128.png");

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

  throw new Error("No Chromium binary found. Set CHROMIUM_PATH or install Playwright Chromium.");
}

function toDataUri(filePath) {
  const buf = fs.readFileSync(filePath);
  return `data:image/png;base64,${buf.toString("base64")}`;
}

function renderOgHtml({ theme, iconDataUri, popupDataUri }) {
  const isDark = theme === "dark";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 1280px;
      height: 640px;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }

    .card {
      position: relative;
      width: 1280px;
      height: 640px;
      display: grid;
      grid-template-columns: 1fr 400px;
      align-items: center;
      padding: 40px 56px 40px 68px;
      gap: 44px;
      background-color: ${isDark ? "#07090c" : "#f7f9fa"};
      color: ${isDark ? "#f0f4f8" : "#0f1419"};
      background-image:
        radial-gradient(circle at 82% 28%, ${isDark ? "rgba(29, 155, 240, 0.16)" : "rgba(29, 155, 240, 0.11)"}, transparent 50%),
        radial-gradient(circle at 14% 88%, ${isDark ? "rgba(0, 186, 124, 0.08)" : "rgba(0, 186, 124, 0.07)"}, transparent 42%),
        radial-gradient(${isDark ? "rgba(255, 255, 255, 0.065)" : "rgba(15, 20, 25, 0.065)"} 1px, transparent 1px);
      background-size: 100% 100%, 100% 100%, 24px 24px;
    }

    .left {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 540px;
      padding: 6px 0;
      min-width: 0;
    }

    .top-row {
      display: flex;
      align-items: center;
      gap: 16px;
    }

    .logo {
      width: 52px;
      height: 52px;
      border-radius: 13px;
      display: block;
      box-shadow: ${isDark ? "0 6px 18px rgba(0,0,0,0.5)" : "0 6px 16px rgba(15,20,25,0.12)"};
    }

    .repo-badge {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 16px;
      font-weight: 600;
      color: ${isDark ? "#9aa4ae" : "#536471"};
      background: ${isDark ? "rgba(255,255,255,0.05)" : "#ffffff"};
      border: 1px solid ${isDark ? "#23282e" : "#d8e1e6"};
      padding: 7px 14px;
      border-radius: 999px;
      letter-spacing: -0.01em;
    }

    .repo-badge span {
      color: ${isDark ? "#e7e9ea" : "#0f1419"};
    }

    .headline-block {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    h1 {
      margin: 0;
      font-size: 62px;
      font-weight: 800;
      letter-spacing: -0.035em;
      line-height: 1.04;
    }

    .subtitle {
      margin: 0;
      font-size: 22px;
      font-weight: 450;
      line-height: 1.45;
      color: ${isDark ? "#8b949e" : "#536471"};
      max-width: 630px;
    }

    .subtitle code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 18px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 6px;
      color: ${isDark ? "#e7e9ea" : "#0f1419"};
      background: ${isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 20, 25, 0.07)"};
    }

    .url-card {
      border-radius: 16px;
      background: ${isDark ? "#111418" : "#ffffff"};
      border: 1px solid ${isDark ? "#262b31" : "#d8e1e6"};
      box-shadow: ${isDark ? "0 14px 36px rgba(0, 0, 0, 0.45)" : "0 10px 28px rgba(15, 20, 25, 0.06)"};
      overflow: hidden;
    }

    .url-row {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 16px 20px;
    }

    .url-row + .url-row {
      border-top: 1px solid ${isDark ? "#22272d" : "#e8eef2"};
      background: ${isDark ? "rgba(0, 186, 124, 0.045)" : "rgba(0, 186, 124, 0.04)"};
    }

    .status-dot {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      font-weight: 800;
      flex-shrink: 0;
    }

    .dot-before {
      background: ${isDark ? "rgba(244, 33, 46, 0.16)" : "#fde8ea"};
      color: ${isDark ? "#ff6b75" : "#d11a2a"};
    }

    .dot-after {
      background: ${isDark ? "rgba(0, 186, 124, 0.16)" : "#e3f8ef"};
      color: ${isDark ? "#00d48f" : "#008f5d"};
    }

    .url-text {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 16.5px;
      line-height: 1.3;
      white-space: nowrap;
      letter-spacing: -0.015em;
    }

    .url-dim {
      color: ${isDark ? "#9aa4ae" : "#536471"};
    }

    .url-clean {
      color: ${isDark ? "#f0f4f8" : "#0f1419"};
      font-weight: 600;
    }

    .param-cut {
      margin-left: 2px;
      padding: 2px 7px;
      border-radius: 6px;
      text-decoration: line-through;
      text-decoration-thickness: 1.8px;
      color: ${isDark ? "#ff737d" : "#c61b26"};
      background: ${isDark ? "rgba(244, 33, 46, 0.18)" : "#fde8ea"};
    }

    .browsers {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .pill {
      font-size: 14px;
      font-weight: 600;
      padding: 6px 14px;
      border-radius: 999px;
      background: ${isDark ? "#13171c" : "#ffffff"};
      border: 1px solid ${isDark ? "#262c33" : "#d3dde3"};
      color: ${isDark ? "#c2cbd4" : "#36444e"};
    }

    .right {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 100%;
    }

    .popup-shot {
      max-height: 560px;
      max-width: 360px;
      width: auto;
      height: auto;
      display: block;
      border-radius: 16px;
      border: 1px solid ${isDark ? "#2d3238" : "#d5dfe5"};
      box-shadow: ${
        isDark
          ? "0 24px 60px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.04)"
          : "0 22px 54px rgba(15, 20, 25, 0.14), 0 4px 12px rgba(15, 20, 25, 0.06)"
      };
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="left">
      <div class="top-row">
        <img class="logo" src="${iconDataUri}" alt="" />
        <div class="repo-badge">AliOsm / <span>clean-x-links</span></div>
      </div>

      <div class="headline-block">
        <h1>Clean X Links</h1>
        <p class="subtitle">Strip tracking parameters like <code>OR</code>, <code>s</code>, <code>t</code>, and <code>utm_*</code> from X share links and browser navigation.</p>
      </div>

      <div class="url-card">
        <div class="url-row">
          <span class="status-dot dot-before">×</span>
          <span class="url-text url-dim">https://x.com/AliOsm/status/18999999<span class="param-cut">?s=20&amp;t=abc&amp;OR=xyz</span></span>
        </div>
        <div class="url-row">
          <span class="status-dot dot-after">✓</span>
          <span class="url-text url-clean">https://x.com/AliOsm/status/18999999</span>
        </div>
      </div>

      <div class="browsers">
        <span class="pill">Chrome</span>
        <span class="pill">Firefox</span>
        <span class="pill">Safari</span>
        <span class="pill">Brave</span>
        <span class="pill">Edge</span>
        <span class="pill">Arc</span>
      </div>
    </div>

    <div class="right">
      <img class="popup-shot" src="${popupDataUri}" alt="" />
    </div>
  </div>
</body>
</html>`;
}

if (!fs.existsSync(path.join(EXT_DIR, "manifest.json"))) {
  throw new Error("dist/chromium/manifest.json missing — run npm run build first.");
}

fs.mkdirSync(DOCS_DIR, { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clean-x-links-og-"));
const userDataDir = path.join(tmpDir, "profile");
fs.mkdirSync(userDataDir, { recursive: true });

let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: findChromiumExecutable(),
    headless: false,
    deviceScaleFactor: 2,
    viewport: { width: 340, height: 540 },
    args: [
      "--headless=new",
      `--disable-extensions-except=${EXT_DIR}`,
      `--load-extension=${EXT_DIR}`,
      "--no-sandbox",
    ],
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
  const extId = new URL(sw.url()).host;

  await sw.evaluate(() => chrome.storage.local.set({ cleanedCount: 14 }));

  const popupPage = await context.newPage();
  await popupPage.setViewportSize({ width: 340, height: 540 });
  await popupPage.goto(`chrome-extension://${extId}/popup/popup.html`, {
    waitUntil: "networkidle",
  });
  await popupPage.waitForSelector(".chip");
  await popupPage.waitForFunction(
    () => document.getElementById("cleaned-count")?.textContent === "14"
  );

  const box = await popupPage.locator("main.app").boundingBox();
  await popupPage.setViewportSize({ width: 340, height: Math.ceil(box.height) });

  const popupLightPath = path.join(tmpDir, "popup-light.png");
  const popupDarkPath = path.join(tmpDir, "popup-dark.png");

  await popupPage.emulateMedia({ colorScheme: "light" });
  await popupPage.screenshot({ path: popupLightPath, fullPage: true });
  await popupPage.emulateMedia({ colorScheme: "dark" });
  await popupPage.screenshot({ path: popupDarkPath, fullPage: true });
  await popupPage.close();

  const iconDataUri = toDataUri(ICON_PATH);

  // Render crisp 1920x960 (1.5x of 1280x640, 2:1 GitHub OG ratio) while staying well under 1MB.
  const ogBrowser = await chromium.launch({
    executablePath: findChromiumExecutable(),
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const ogContext = await ogBrowser.newContext({
      viewport: { width: 1280, height: 640 },
      deviceScaleFactor: 1.5,
    });
    const ogPage = await ogContext.newPage();

    for (const [theme, popupPath, outFile] of [
      ["light", popupLightPath, path.join(DOCS_DIR, "og-light.png")],
      ["dark", popupDarkPath, path.join(DOCS_DIR, "og-dark.png")],
    ]) {
      const html = renderOgHtml({
        theme,
        iconDataUri,
        popupDataUri: toDataUri(popupPath),
      });
      await ogPage.setContent(html, { waitUntil: "load" });
      await ogPage.screenshot({ path: outFile, clip: { x: 0, y: 0, width: 1280, height: 640 } });
      const sizeKb = (fs.statSync(outFile).size / 1024).toFixed(1);
      console.log(`Generated ${path.relative(ROOT, outFile)} (${sizeKb} KB)`);
    }

    await ogContext.close();
  } finally {
    await ogBrowser.close();
  }
} finally {
  if (context) await context.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
