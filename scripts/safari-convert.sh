#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SAFARI_DIST="${ROOT_DIR}/dist/safari"
OUT_DIR="${ROOT_DIR}/safari-xcode"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: Safari Web Extension conversion requires macOS with Xcode installed." >&2
  exit 1
fi

node "${ROOT_DIR}/scripts/build.mjs"

xcrun safari-web-extension-converter "${SAFARI_DIST}" \
  --project-location "${OUT_DIR}" \
  --app-name "Clean X Links" \
  --bundle-identifier "dev.aliosm.clean-x-links" \
  --swift \
  --force

echo "Safari Xcode project created in ${OUT_DIR}/Clean X Links"
