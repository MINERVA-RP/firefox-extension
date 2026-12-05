# Minerva — Quick Import (Firefox extension)

Firefox port of the Chrome extension. Identical behavior — one-click import
from arXiv and OpenReview into the open Minerva workspace.

The Minerva desktop app checks this repository out at `firefox-extension/`, and builds and packages the extension from there.

## How it works

The desktop app spawns a tiny HTTP server bound to `127.0.0.1:53117` whenever it's running. The extension's background page `POST`s the active tab's URL to `/import`; the app classifies arxiv vs openreview, opens the in-app import dialog with the URL prefilled (targeting whichever workspace was last opened — `settings.json::lastRoot`), and brings its window to the front. The actual import only fires when the user clicks **Import** in that dialog — so they get a chance to confirm or tweak (title, authors, etc.) first.

The server binds loopback only — nothing on the network can reach it.

**If the app isn't running**, the `POST` fails and the extension falls back to the `research-platform://import?url=…` deep link (opened via a small `launch.html` page). The OS cold-launches the desktop app and routes the same import through it; the app registers this scheme through `tauri-plugin-deep-link`. Firefox may ask permission to open the app the first time.

## Install (temporary, developer mode)

1. Run the Minerva desktop app and open a workspace.
2. In Firefox, visit `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and pick this folder's `manifest.json`.
4. Pin the extension. Visit an arxiv abstract page or OpenReview forum and click the icon.

Temporary add-ons are removed when Firefox restarts. For a persistent install you need to package and sign the extension via [addons.mozilla.org](https://addons.mozilla.org) (or use [Firefox Developer Edition / Nightly](https://www.mozilla.org/firefox/developer/) with `xpinstall.signatures.required = false`).

The popup shows the current URL and the workspace it'll be imported into. A system notification confirms the dialog was opened (or surfaces a "no workspace open" / "desktop app unreachable" error). The actual import outcome is shown inside the desktop app once you click **Import**.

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
- The import code (`background.js`, `popup.*`, `launch.*`, icons) is the same as in the [Chrome extension](https://github.com/MINERVA-RP/chrome-extension). The `chrome.*` namespace is aliased in Firefox MV3, so no code changes are needed.
- There's no PDF dark mode. The Chrome build adds it in its `pdf-dark/` folder, with its own lines in `background.js`, `popup.html` and `manifest.json`. Firefox shows PDFs in its built-in pdf.js viewer, which doesn't run extension content scripts, so the port has nothing to hook into. Copy the import changes across by hand, not the whole files.
- Updates work differently. The Chrome build has `updates.js`, which reloads the extension from the folder the desktop app keeps, and its popup shows that. This build keeps the version-list check in `background.js`, plus the signed `update_url` described below.

## Packing & self-hosted updates

The extension is hosted at `https://updates.aboutminerva.com/updates/firefox/`. Firefox checks `update_url` (`browser_specific_settings.gecko.update_url`) roughly once a day and pulls a new `.xpi` if its version is higher than installed.

### Signing — the catch

Release/Beta Firefox refuses to install any `.xpi` that isn't signed by Mozilla, regardless of `update_url`. Self-hosting only solves *delivery*; you still need a signature. The viable paths:

- **Recommended — unlisted on AMO.** Submit through [addons.mozilla.org](https://addons.mozilla.org/developers/addon/submit/distribution) and pick **"On your own website"**. Mozilla signs the `.xpi` and gives it back to you; you host it. The extension never appears in the AMO catalog.
- **Developer Edition / Nightly / ESR** with `xpinstall.signatures.required = false` in `about:config`. Fine for personal use, won't work for anyone on stock Firefox.
- **Enterprise policy** (`ExtensionSettings` / `Extensions.Install`) — install URL pinned via policy, signing requirement bypassed for managed installs.

### Building the `.xpi`

The `.xpi` is just a zip of the extension folder with a `.xpi` extension. Use `web-ext` for the linting it gives you:

```bash
npm install -g web-ext

# From the firefox-extension/ folder.
web-ext build --overwrite-dest
# → web-ext-artifacts/research_platform_quick_import-0.1.0.xpi
```

Or plain zip:

```bash
cd firefox-extension
zip -r ../research-platform-0.1.0.xpi . -x '*.DS_Store' 'README.md' 'updates.json'
```

### Cutting a release

1. Bump `version` in `manifest.json`.
2. Build the `.xpi` (above).
3. Sign it — submit to AMO unlisted via the developer hub, or use `web-ext sign` with API credentials from `https://addons.mozilla.org/developers/addon/api/key/`:
   ```bash
   web-ext sign \
     --api-key="$AMO_JWT_ISSUER" \
     --api-secret="$AMO_JWT_SECRET" \
     --channel=unlisted
   ```
4. Rename the signed artifact to `research-platform-<version>.xpi`.
5. Update `updates.json`: append a new entry under `updates` (or replace the array — Firefox picks the highest version it sees) with the new `version` and `update_link` (`https://updates.aboutminerva.com/updates/firefox/research-platform-<version>.xpi`).
6. Deploy both files with `npm run deploy:firefox` in the app's repository. It reads the SFTP target from that repository's `.env` (see its `.env.example`), uploads the signed `.xpi` to `<DEPLOY_REMOTE_DIR>/updates/firefox/research-platform-<version>.xpi` and the local `updates.json` alongside it, and sanity-checks that `updates.json` lists the manifest version. Pass the signed artifact explicitly with `npm run deploy:firefox -- path/to/signed.xpi`, or preview with `--dry-run`. (Manual alternative: upload both files to `https://updates.aboutminerva.com/updates/firefox/` yourself.) The host must serve `updates.json` as `application/json` and `.xpi` as `application/x-xpinstall`.

To force an update check now: `about:addons` → gear icon → **Check for Updates**.

## Files

- `manifest.json` — MV3, action button + popup, host permissions for arxiv/openreview/127.0.0.1, gecko id, `update_url` pointing at the self-hosted manifest.
- `background.js` — background page. Owns the network call so CORS lives in one place; on bridge failure, opens the deep-link launcher.
- `popup.html` / `popup.js` — small UI shown on the action click; reports status inline.
- `launch.html` / `launch.js` — deep-link launcher page, opened when the HTTP bridge is unreachable. Fires `research-platform://import?url=…` to cold-launch the desktop app (auto-attempt plus a manual button for browsers that require a user gesture).
- `updates.json` — Firefox update manifest. Mirror to `https://updates.aboutminerva.com/updates/firefox/updates.json`.
- `icons/icon-*.png` — generated from the app's logo (`src-tauri/icons/icon.png` in its repository), like the Chrome build's.

## License

[Apache License 2.0](LICENSE). You may use, change and share this code, also commercially, as long as copies keep the copyright notice and the credit in [NOTICE](NOTICE).
