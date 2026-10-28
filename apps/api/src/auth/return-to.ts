const BASE = 'http://return-to.invalid';

/**
 * Where to send the user after sign-in — only a path on our own site, so a link like
 * `/api/auth/login/google?returnTo=https://evil.com` can't use our login as an open redirect
 * (a trusted-looking URL that ends on a phishing page).
 *
 * Accepts a single leading `/`; `//evil.com` and `/\evil.com` are protocol-relative to browsers,
 * so the value is also resolved against a dummy origin and must stay on it. Anything else → `/`.
 */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || /^\/[/\\]/.test(value)) {
    return '/';
  }
  // Control characters (tabs, newlines) are stripped by URL parsers and could hide a `//`.
  if (/[\p{Cc}]/u.test(value)) {
    return '/';
  }
  try {
    const url = new URL(value, BASE);
    return url.origin === BASE ? `${url.pathname}${url.search}${url.hash}` : '/';
  } catch {
    return '/';
  }
}
