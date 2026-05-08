# Research Platform — Quick Import (Firefox extension)

Firefox port of the Chrome extension. Identical behavior — one-click import
from arXiv and OpenReview into the open Research Platform workspace.

## How it works

The desktop app spawns a tiny HTTP server bound to `127.0.0.1:53117` whenever it's running. The extension's background page `POST`s the active tab's URL to `/import`; the app classifies arxiv vs openreview, runs the same importer the in-app dialog uses, and writes the paper into whichever workspace was last opened (`settings.json::lastRoot`).

The server binds loopback only — nothing on the network can reach it.

## Install (temporary, developer mode)

1. Run the Research Platform desktop app and open a workspace.
2. In Firefox, visit `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and pick this folder's `manifest.json`.
4. Pin the extension. Visit an arxiv abstract page or OpenReview forum and click the icon.

Temporary add-ons are removed when Firefox restarts. For a persistent install you need to package and sign the extension via [addons.mozilla.org](https://addons.mozilla.org) (or use [Firefox Developer Edition / Nightly](https://www.mozilla.org/firefox/developer/) with `xpinstall.signatures.required = false`).

The popup shows the current URL and the workspace it'll be imported into. A system notification reports success, "already in your library", or any error.

## Endpoints (for debugging)

```bash
# Health probe — returns the workspace path the bridge would use.
curl http://127.0.0.1:53117/status

# Manual import.
curl -X POST http://127.0.0.1:53117/import \
  -H 'content-type: application/json' \
  -d '{"url": "https://arxiv.org/abs/2401.12345"}'
```

## Differences from the Chrome build

- `manifest.json` uses `background.scripts` (event page) instead of `background.service_worker`. Firefox MV3 supports both, but the event-page form has wider compatibility back to Firefox 115 ESR.
- `manifest.json` includes `browser_specific_settings.gecko.id`, required for signing.
- Everything else (`background.js`, `popup.*`, icons) is identical to `chrome-extension/`. The `chrome.*` namespace is aliased in Firefox MV3, so no code changes are needed.

## Files

- `manifest.json` — MV3, action button + popup, host permissions for arxiv/openreview/127.0.0.1, gecko id.
- `background.js` — background page. Owns the network call so CORS lives in one place.
- `popup.html` / `popup.js` — small UI shown on the action click; reports status inline.
- `icons/icon-*.png` — generated from `src-tauri/icons/icon.png` (the canonical app logo, shared with the Chrome build).
