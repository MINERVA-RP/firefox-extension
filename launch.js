// Launcher page for the deep-link cold-start fallback. background.js opens this
// in a tab when the local HTTP bridge is unreachable (the desktop app isn't
// running). It fires the `research-platform://import?url=…` deep link, which
// the OS routes to the app, cold-launching it if needed. The app then queues
// the import through the same path as the bridge (see import_server.rs).
//
// We attempt the launch automatically on load, but browsers often only hand an
// external-protocol handler a navigation that came from a user gesture — so the
// button is the reliable fallback if the auto-attempt is suppressed.

const target = new URL(location.href).searchParams.get('u') || '';
const open = document.getElementById('open');

if (target) {
  const deepLink = `research-platform://import?url=${encodeURIComponent(target)}`;
  open.href = deepLink;
  // Best-effort automatic launch; the visible button guarantees a user-gesture
  // path when the browser requires one.
  location.href = deepLink;
} else {
  open.textContent = 'Missing import URL';
  open.removeAttribute('href');
}
