# Clean X Links

A lightweight, cross-browser Manifest V3 extension that automatically strips extra tracking query parameters (such as `OR`, `s`, `t`, `a`, `ref_src`, `utm_*`, etc.) from X (Twitter) copied share links and navigation URLs.

## Features

- **Cleans copied share links automatically** — intercepts `navigator.clipboard.writeText`, `navigator.clipboard.write` (`ClipboardItem`), legacy `copy` / `execCommand('copy')` fallbacks, and `navigator.share` on `x.com` and `twitter.com`.
- **Cleans address bar & navigation URLs** — strips tracking parameters before the request hits X using Manifest V3 `declarativeNetRequest` rules, plus cleans in-app SPA navigation (`history.pushState` / `history.replaceState` / `popstate`).
- **Future-proof post link cleaning** — optionally strips *all* query parameters on shareable post URLs (`/status/`, `/statuses/`, `/article/`, `/i/spaces/`, `/i/broadcasts/`, `/i/lists/`, `/i/communities/`) so any new tracking parameter X introduces is removed automatically.
- **Preserves legitimate routes & queries** — keeps search queries (`/search?q=...&f=live`), never alters auth/login/OAuth routes (`/i/flow/*`, `/oauth*`, `/login`), and never touches non-X URLs or copied prose.
- **Popup UI with live sync** — master on/off toggle, individual feature toggles, cleaned-link counter, and an editable parameter list (with `*` wildcard support like `utm_*`). Changes apply immediately without reloading tabs.
- **Minimal permissions & zero dependencies** — only requests `storage`, `declarativeNetRequestWithHostAccess`, and host access to X/Twitter web domains. No `<all_urls>`, no `clipboardRead`, no analytics.

## Browser Support & Installation

Build all browser targets first (requires Node.js 20+):

```bash
npm run build
# Or build and create distributable .zip / .xpi archives:
npm run package
```

This generates:

- `dist/chromium/` — Chrome, Brave, Edge, Arc, Opera, Vivaldi (Chromium 111+)
- `dist/firefox/` — Firefox (128+)
- `dist/safari/` — Safari Web Extension (Safari 17+/18+)

### Chrome / Brave / Edge / Arc / Opera / Vivaldi

1. Open your browser's extensions page (e.g. `chrome://extensions`, `brave://extensions`, `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/chromium` folder.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json` (or package with `npm run package` to build `dist/clean-x-links-firefox.xpi`).

### Safari (macOS / iOS)

Run the conversion helper on macOS (requires Xcode):

```bash
./scripts/safari-convert.sh
```

Or convert manually:

```bash
npm run build
xcrun safari-web-extension-converter dist/safari \
  --project-location safari-xcode \
  --app-name "Clean X Links" \
  --bundle-identifier "dev.aliosm.clean-x-links"
```

Then open the generated Xcode project, build & run the app, and enable **Clean X Links** in Safari → Settings → Extensions.

## Default Parameters Removed

On post/article/spaces links (when **Strip all params on post links** is enabled), every query parameter is removed.

On other X URLs (profiles, search, home, etc.) — or everywhere if post-stripping is disabled — these parameters are removed by default (and can be edited in the popup):

`OR`, `s`, `t`, `a`, `ref_src`, `ref_url`, `cxt`, `cn`, `twclid`, `fbclid`, `gclid`, `utm_*`

## Development & Testing

```bash
# Install dev dependency (playwright-core for Chromium E2E tests)
npm install

# Build all targets
npm run build

# Run unit tests (cleaner logic + DNR rule generation)
npm run test:unit

# Run real browser end-to-end tests (Chromium + Firefox)
npm run test:e2e

# Run everything
npm test
```

### How E2E Tests Work

The end-to-end test suites ([test/e2e/chromium.test.mjs](test/e2e/chromium.test.mjs) and [test/e2e/firefox.test.mjs](test/e2e/firefox.test.mjs)) load the exact unmodified `dist/chromium/` and `dist/firefox/` builds into real Chromium and Firefox instances routed through an ephemeral local HTTPS mock server + CONNECT proxy for `https://x.com` and `https://twitter.com`. They verify:

- Network-level `declarativeNetRequest` redirects strip `OR`, `s`, `t`, `a`, and `utm_*` before requests reach the server
- Search queries (`q`, `f`) and login/OAuth routes (`/i/flow/login`) remain intact
- `navigator.clipboard.writeText`, `navigator.clipboard.write` (`ClipboardItem`), hidden-textarea `execCommand('copy')`, and `copy` event `clipboardData.setData` all clean X links
- Non-X URLs and multi-word prose are never modified
- SPA `history.pushState` cleans the address bar
- Zero leaked globals onto `window`
- Real popup UI toggles, live cleaned counter, custom parameter addition/wildcards, chip removal, and default reset

## License

[MIT](LICENSE)
