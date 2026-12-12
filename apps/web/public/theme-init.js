// Sets the theme class before the first paint, so a dark-mode user never sees a white flash.
// A blocking <script src> in <head> of index.html: it runs before the page renders and before
// React loads. A file rather than an inline script, so a Content-Security-Policy needs only
// `script-src 'self'` (an inline script would need its hash kept in sync with its text).
// Keep in sync with src/theme/theme.ts: same storage key, same values.
(function () {
  var preference = 'system';
  try {
    var stored = window.localStorage.getItem('vx-theme');
    if (stored === 'light' || stored === 'dark') {
      preference = stored;
    }
  } catch {
    // Storage blocked (privacy settings): follow the system.
  }
  var dark =
    preference === 'dark' ||
    (preference === 'system' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
