// Background event page for the Quick Import extension. Two roles:
//
//   1. Listen for the action click. If the active tab is on arxiv or
//      openreview, send its URL to the local bridge and surface the result
//      via a browser notification.
//
//   2. Provide a sendImport() helper the popup calls — same code path so the
//      popup-based flow on unsupported pages goes through one place.
//
// The bridge no longer runs the import itself — it opens the in-app import
// dialog with the URL prefilled and returns immediately. The user clicks
// Import in the desktop app to actually pull the paper in.
//
// Identical logic to the Chrome extension; Firefox MV3 aliases chrome.* so the
// same code runs in both. Manifest differs (background.scripts vs
// service_worker, plus browser_specific_settings.gecko).

const ENDPOINT = 'http://127.0.0.1:53117/import';
const STATUS_ENDPOINT = 'http://127.0.0.1:53117/status';

const ARXIV_HOST = /(^|\.)arxiv\.org$/i;
const OPENREVIEW_HOST = /(^|\.)openreview\.net$/i;
const PMLR_HOST = /^proceedings\.mlr\.press$/i;
// Paper pages only - /vNN/<key> with an author-year key. Volume indexes and
// site chrome stay unsupported, matching the desktop bridge's classifier.
const PMLR_PAPER_PATH = /^\/[vr]\d+\/[a-z0-9-]*\d{2}[a-z]*(?:[/.-]|$)/i;

function classify(urlStr) {
  try {
    const u = new URL(urlStr);
    if (ARXIV_HOST.test(u.hostname)) return 'arxiv';
    if (OPENREVIEW_HOST.test(u.hostname)) return 'openreview';
    if (PMLR_HOST.test(u.hostname) && PMLR_PAPER_PATH.test(u.pathname)) return 'pmlr';
    return null;
  } catch {
    return null;
  }
}

async function sendImport(url) {
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  if (!r.ok) {
    throw new Error(`bridge HTTP ${r.status}`);
  }
  return r.json();
}

async function checkStatus() {
  const r = await fetch(STATUS_ENDPOINT, { method: 'GET' });
  if (!r.ok) throw new Error(`status HTTP ${r.status}`);
  return r.json();
}

function notify(id, title, message) {
  chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: 'icons/icon-128.png',
    title,
    message,
    priority: 1,
  });
}

function notifyResult(url, json) {
  const id = `rp-${Date.now()}`;
  if (json.ok) {
    notify(id, 'Confirm import in Minerva', shortenUrl(url));
  } else if (json.code === 'no-workspace') {
    notify(id, 'No workspace open', 'Open a workspace in Minerva first.');
  } else {
    notify(id, 'Import failed', json.error || 'Unknown error');
  }
}

function shortenUrl(u) {
  try {
    const url = new URL(u);
    return url.hostname + url.pathname;
  } catch {
    return u;
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  // The action only fires onClicked when there is no popup. We always have a
  // popup configured, so this listener is a fallback for users who disable it
  // and shouldn't fire in practice — but it's a one-liner so we keep it.
  if (!tab?.url) return;
  await runImport(tab.url);
});

// The bridge only works while the app is running. When it's unreachable, fall
// back to the research-platform:// deep link, which cold-launches the app and
// routes the same import through it. A service worker / background page can't
// navigate to a custom scheme directly, so we open a small launcher page that
// fires the link (see launch.js).
function openLauncher(url) {
  chrome.tabs.create({ url: chrome.runtime.getURL(`launch.html?u=${encodeURIComponent(url)}`) });
}

async function runImport(url) {
  const kind = classify(url);
  if (!kind) {
    notify(
      'rp-bad',
      'Unsupported page',
      'Open arxiv.org, openreview.net, or proceedings.mlr.press first.',
    );
    return { ok: false, error: 'unsupported page' };
  }
  try {
    const json = await sendImport(url);
    notifyResult(url, json);
    return json;
  } catch (e) {
    // Bridge didn't answer — the desktop app probably isn't running. Cold-launch
    // it via the deep link instead of just reporting an error.
    openLauncher(url);
    notify('rp-launch', 'Launching Minerva', `Opening the app to import ${shortenUrl(url)}`);
    return { ok: false, code: 'launching', error: String(e) };
  }
}

// Updates. Installed from a downloaded zip rather than a store, the extension
// gets no updates from the browser, so it reads aboutminerva.com's list of
// current extension builds (written by research-platform's
// `npm run extensions:site`) when the browser starts, when it is installed and
// whenever the popup opens. A newer build badges the icon, and the popup links
// to the download page. Nothing about the user is sent.
const LATEST_URL = 'https://aboutminerva.com/extensions/latest.json';
const CHANNEL = 'firefox';

function isNewer(a, b) {
  const pa = String(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

async function checkForUpdate() {
  const current = chrome.runtime.getManifest().version;
  try {
    const r = await fetch(LATEST_URL, { cache: 'no-store' });
    if (!r.ok) return { current };
    const build = (await r.json())[CHANNEL];
    const available = build && isNewer(build.version, current) ? build : null;
    await chrome.action.setBadgeText({ text: available ? '↑' : '' });
    if (available) {
      await chrome.action.setBadgeBackgroundColor({ color: '#3960d5' });
      await chrome.action.setTitle({
        title: `Send to Minerva (version ${available.version} is available)`,
      });
    }
    return { current, available };
  } catch {
    return { current };
  }
}

chrome.runtime.onStartup.addListener(checkForUpdate);
chrome.runtime.onInstalled.addListener(checkForUpdate);

// Bridge for popup.js — keep the network call inside the background page so
// CORS and host_permissions live in one place.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'rp-import') {
    runImport(msg.url).then(sendResponse);
    return true; // async response
  }
  if (msg?.type === 'rp-update') {
    checkForUpdate().then(sendResponse);
    return true;
  }
  if (msg?.type === 'rp-status') {
    checkStatus()
      .then((j) => sendResponse({ ok: true, ...j }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return false;
});
