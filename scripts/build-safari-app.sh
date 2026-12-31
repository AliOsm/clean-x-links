#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist"
SAFARI_DIST="${DIST_DIR}/safari"
XCODE_OUT="${ROOT_DIR}/safari-xcode"
BUILD_OUT="${XCODE_OUT}/build"
APP_NAME="Clean X Links"
BUNDLE_ID="dev.aliosm.clean-x-links"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: Building the Safari macOS app requires macOS with Xcode installed." >&2
  exit 1
fi

VERSION="$(node -p "require('${ROOT_DIR}/package.json').version")"

node "${ROOT_DIR}/scripts/build.mjs"

rm -rf "${XCODE_OUT}"
mkdir -p "${XCODE_OUT}"

xcrun safari-web-extension-converter "${SAFARI_DIST}" \
  --project-location "${XCODE_OUT}" \
  --app-name "${APP_NAME}" \
  --bundle-identifier "${BUNDLE_ID}" \
  --macos-only \
  --swift \
  --copy-resources \
  --force \
  --no-open

PROJECT_PATH="${XCODE_OUT}/${APP_NAME}/${APP_NAME}.xcodeproj"
if [[ ! -d "${PROJECT_PATH}" ]]; then
  PROJECT_PATH="$(find "${XCODE_OUT}" -maxdepth 3 -name "*.xcodeproj" | head -n 1)"
fi

if [[ -z "${PROJECT_PATH}" || ! -d "${PROJECT_PATH}" ]]; then
  echo "Error: Could not find generated .xcodeproj under ${XCODE_OUT}" >&2
  exit 1
fi

SCHEME_NAME="$(
  xcodebuild -list -json -project "${PROJECT_PATH}" | node -e '
    const fs = require("node:fs");
    const data = JSON.parse(fs.readFileSync(0, "utf8"));
    const schemes = (data.project && data.project.schemes) || [];
    const preferred =
      schemes.find((s) => s.includes("macOS")) ||
      schemes.find((s) => s === "Clean X Links") ||
      schemes[0];
    if (!preferred) process.exit(1);
    process.stdout.write(preferred);
  '
)"

echo "Building Xcode scheme: ${SCHEME_NAME} (v${VERSION})"

xcodebuild build \
  -project "${PROJECT_PATH}" \
  -scheme "${SCHEME_NAME}" \
  -configuration Release \
  -destination "platform=macOS" \
  CONFIGURATION_BUILD_DIR="${BUILD_OUT}" \
  MARKETING_VERSION="${VERSION}" \
  CODE_SIGN_STYLE="Manual" \
  CODE_SIGN_IDENTITY="-" \
  CODE_SIGNING_REQUIRED="NO" \
  DEVELOPMENT_TEAM=""

APP_PATH="${BUILD_OUT}/${APP_NAME}.app"
if [[ ! -d "${APP_PATH}" ]]; then
  APP_PATH="$(find "${BUILD_OUT}" -maxdepth 2 -name "*.app" | head -n 1)"
fi

if [[ -z "${APP_PATH}" || ! -d "${APP_PATH}" ]]; then
  echo "Error: Built .app bundle not found in ${BUILD_OUT}" >&2
  exit 1
fi

# Re-sign the bundle and embedded Safari extension ad-hoc so it launches on Apple Silicon.
codesign --force --deep --sign - "${APP_PATH}"

ARCHIVE_PATH="${DIST_DIR}/clean-x-links-v${VERSION}-safari-macos.zip"
rm -f "${ARCHIVE_PATH}"
ditto -c -k --sequesterRsrc --keepParent "${APP_PATH}" "${ARCHIVE_PATH}"

echo "Packaged ${ARCHIVE_PATH}"
