#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");

const SHOULD_PACKAGE = process.argv.includes("--package");

const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const BASE_MANIFEST = JSON.parse(
  fs.readFileSync(path.join(SRC, "manifest.base.json"), "utf8")
);

if (BASE_MANIFEST.version !== PKG.version) {
  throw new Error(
    `Version mismatch: package.json is ${PKG.version} but src/manifest.base.json is ${BASE_MANIFEST.version}`
  );
}

const VERSION = PKG.version;
const CLEANER_SOURCE = fs.readFileSync(path.join(SRC, "shared/cleaner.js"), "utf8");
const CONTENT_MAIN_TEMPLATE = fs.readFileSync(path.join(SRC, "content-main.js"), "utf8");

function buildContentMain() {
  const placeholder = "// __CLEAN_X_LINKS_INLINE_CLEANER__";
  if (!CONTENT_MAIN_TEMPLATE.includes(placeholder)) {
    throw new Error("Missing inline cleaner placeholder in src/content-main.js");
  }
  const inlined = [
    "const __CLEAN_X_LINKS_SCOPE__ = {};",
    CLEANER_SOURCE.trim(),
  ].join("\n");
  return CONTENT_MAIN_TEMPLATE.replace(placeholder, inlined);
}

function buildManifest(target) {
  const manifest = structuredClone(BASE_MANIFEST);
  manifest.version = VERSION;

  if (target === "chromium") {
    manifest.minimum_chrome_version = "111";
    manifest.background = {
      service_worker: "background.js",
    };
  } else if (target === "firefox") {
    manifest.background = {
      scripts: ["shared/cleaner.js", "shared/dnr-rules.js", "background.js"],
    };
    manifest.browser_specific_settings = {
      gecko: {
        id: "clean-x-links@aliosm.dev",
        strict_min_version: "128.0",
        data_collection_permissions: {
          required: ["none"],
        },
      },
    };
  } else if (target === "safari") {
    manifest.background = {
      service_worker: "background.js",
    };
  } else {
    throw new Error(`Unknown browser target: ${target}`);
  }

  return manifest;
}

function copyStaticFiles(targetDir) {
  const filesToCopy = [
    "background.js",
    "content-bridge.js",
    "shared/cleaner.js",
    "shared/dnr-rules.js",
    "popup/popup.html",
    "popup/popup.css",
    "popup/popup.js",
    "icons/icon-16.png",
    "icons/icon-32.png",
    "icons/icon-48.png",
    "icons/icon-128.png",
  ];

  for (const relPath of filesToCopy) {
    const srcPath = path.join(SRC, relPath);
    const dstPath = path.join(targetDir, relPath);
    fs.mkdirSync(path.dirname(dstPath), { recursive: true });
    fs.copyFileSync(srcPath, dstPath);
  }
}

function packageFileName(target) {
  if (target === "firefox") return `clean-x-links-v${VERSION}-firefox.xpi`;
  if (target === "safari") return `clean-x-links-v${VERSION}-safari-webext.zip`;
  return `clean-x-links-v${VERSION}-${target}.zip`;
}

function packageTarget(target, targetDir) {
  const archivePath = path.join(DIST, packageFileName(target));
  if (fs.existsSync(archivePath)) {
    fs.unlinkSync(archivePath);
  }
  execFileSync("zip", ["-rq", archivePath, "."], { cwd: targetDir });
  console.log(`Packaged ${path.relative(ROOT, archivePath)}`);
}

const contentMainBundled = buildContentMain();
const targets = ["chromium", "firefox", "safari"];

fs.mkdirSync(DIST, { recursive: true });

for (const target of targets) {
  const targetDir = path.join(DIST, target);
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  copyStaticFiles(targetDir);
  fs.writeFileSync(path.join(targetDir, "content-main.js"), contentMainBundled, "utf8");
  fs.writeFileSync(
    path.join(targetDir, "manifest.json"),
    JSON.stringify(buildManifest(target), null, 2) + "\n",
    "utf8"
  );

  console.log(`Built ${path.relative(ROOT, targetDir)}/ (v${VERSION})`);

  if (SHOULD_PACKAGE) {
    packageTarget(target, targetDir);
  }
}
