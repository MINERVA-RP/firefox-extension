// Popup UI. Fetches the active tab's URL, asks the service worker to send it,
// reports the outcome inline (in addition to the system notification).

const $url = document.getElementById('url');
const $send = document.getElementById('send');
const $status = document.getElementById('status');
const $footer = document.getElementById('footer');

const ARXIV_HOST = /(^|\.)arxiv\.org$/i;
const OPENREVIEW_HOST = /(^|\.)openreview\.net$/i;

function classify(urlStr) {
  try {
    const u = new URL(urlStr);
    if (ARXIV_HOST.test(u.hostname)) return 'arxiv';
    if (OPENREVIEW_HOST.test(u.hostname)) return 'openreview';
    return null;
  } catch {
    return null;
  }
}

function setStatus(text, kind) {
  $status.textContent = text;
  $status.className = 'status' + (kind ? ' ' + kind : '');
}

async function getActiveTabUrl() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url ?? '';
}

async function init() {
  const url = await getActiveTabUrl();
  $url.textContent = url || '(no active tab)';
  const kind = classify(url);

  // Footer: probe the bridge so users can see whether the desktop app is
  // running before they bother clicking. Falls back silently if not.
  chrome.runtime.sendMessage({ type: 'rp-status' }, (resp) => {
    if (!resp) return;
    if (resp.ok && resp.lastRoot) {
      $footer.textContent = `Workspace: ${resp.lastRoot}`;
    } else if (resp.ok) {
      $footer.textContent = 'No workspace open in Research Platform.';
    } else {
      $footer.textContent = 'Research Platform desktop app not running.';
    }
  });

  if (!kind) {
    setStatus('Open arxiv.org or openreview.net to import.', 'err');
    return;
  }
  $send.disabled = false;
  setStatus(`Detected: ${kind}`);
}

$send.addEventListener('click', async () => {
  $send.disabled = true;
  setStatus('Sending…');
  const url = await getActiveTabUrl();
  chrome.runtime.sendMessage({ type: 'rp-import', url }, (resp) => {
    if (!resp) {
      setStatus('No response from extension.', 'err');
      $send.disabled = false;
      return;
    }
    if (resp.ok) {
      setStatus('Opened in Research Platform — confirm there.', 'ok');
    } else if (resp.code === 'launching') {
      setStatus('Launching Research Platform — confirm there once it opens.', 'ok');
    } else if (resp.code === 'no-workspace') {
      setStatus('No workspace open in the app.', 'err');
      $send.disabled = false;
    } else {
      setStatus(resp.error || 'Import failed.', 'err');
      $send.disabled = false;
    }
  });
});

init();
