# Clean X Links

Removes tracking query parameters (`s`, `t`, `a`, `utm_*`, and X's rotating share tokens like `I9=...` or `Ow=...`) from X and Twitter links when you copy them or open them in your browser.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/og-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/og-light.png" />
  <img alt="Clean X Links" src="docs/og-dark.png" width="100%" />
</picture>

> **Not on browser extension stores.** This extension is not published on the Chrome Web Store, Firefox Add-ons, or the Mac App Store. Download a versioned build from [GitHub Releases](https://github.com/AliOsm/clean-x-links/releases) or build it from source below.

## What it does

- Cleans share links written to your clipboard on `x.com` and `twitter.com` (`Copy link`, `Share`, or `Ctrl+C`).
- Strips tracking parameters from the address bar when you open an X link or browse inside X.
- Removes all query parameters on post links (`/status/`, `/article/`, `/i/spaces/`, `/i/lists/`, `/i/communities/`). You can turn this off in the popup to strip only listed parameters.
- Detects X's randomized tracking keys (such as `I9=...`, `Ow=...`, or `R5=...` paired with high-entropy tokens) on any non-auth X URL.
- Keeps search queries (`/search?q=...&f=live`) and leaves login and OAuth pages untouched.
- Lets you pause the extension or edit the parameter list (including `*` wildcards like `utm_*`) from the toolbar popup.

Default parameters removed on non-post X URLs: `s`, `t`, `a`, `ref_src`, `ref_url`, `cxt`, `cn`, `twclid`, `fbclid`, `gclid`, `utm_*` (plus rotating token detection).

## Install from Releases

Download the package for your browser from [Releases](https://github.com/AliOsm/clean-x-links/releases/latest):

### Chrome, Brave, Edge, Arc, Opera, Vivaldi

1. Download and unzip `clean-x-links-vX.Y.Z-chromium.zip`.
2. Open `chrome://extensions` (or your browser's extensions page) and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

### Firefox

1. Download `clean-x-links-vX.Y.Z-firefox.xpi`.
2. For a temporary install in standard Firefox: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and choose the `.xpi` file.
3. For a persistent unsigned install in Firefox Developer Edition, Nightly, or ESR: set `xpinstall.signatures.required` to `false` in `about:config`, then drag the `.xpi` file into Firefox.

### Safari (macOS)

1. Download and unzip `clean-x-links-vX.Y.Z-safari-macos.zip`, then move `Clean X Links.app` to Applications.
2. In Safari, open **Settings > Advanced** and enable **Show features for web developers**.
3. In the menu bar, open **Develop > Allow Unsigned Extensions** (Safari resets this after a full quit).
4. Open `Clean X Links.app` once, then turn on **Clean X Links** in **Safari > Settings > Extensions**.

You can also download `clean-x-links-vX.Y.Z-safari-webext.zip` (or build `dist/safari`) and sign it yourself in Xcode with `./scripts/safari-convert.sh`.

## Build and test locally

Requires Node.js 20+.

```bash
npm install
npm run build      # builds dist/chromium, dist/firefox, dist/safari
npm run package    # builds versioned .zip and .xpi archives in dist/
npm test           # runs unit tests plus Chromium and Firefox E2E tests
```

On macOS with Xcode installed, run `npm run package:safari` to build `dist/clean-x-links-vX.Y.Z-safari-macos.zip`.

## Releases

Releases are automated with [release-please](https://github.com/googleapis/release-please) using [Conventional Commits](https://www.conventionalcommits.org/) (`fix:`, `feat:`, `feat!:`). Merging a release PR bumps `package.json`, `package-lock.json`, and `src/manifest.base.json`, tags the commit, and uploads versioned Chromium, Firefox, and Safari packages with `SHA256SUMS.txt` to GitHub Releases.

## License

[MIT](LICENSE)
