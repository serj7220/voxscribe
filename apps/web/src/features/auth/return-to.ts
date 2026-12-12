/**
 * The page to come back to after sign-in, from the login page's `?returnTo=` — only a path on
 * this site. The server applies the same rule (with a stricter parse) before it redirects after
 * a provider's callback; this copy guards the SPA's own navigation after a dev login, and the
 * links it builds. `//evil.com` and `/\evil.com` are protocol-relative to browsers, so they don't
 * count as paths; control characters could hide one.
 */
export function safeReturnTo(value: string | null): string {
  if (
    value === null ||
    !value.startsWith('/') ||
    /^\/[/\\]/.test(value) ||
    /[\p{Cc}]/u.test(value)
  ) {
    return '/';
  }
  return value;
}

/**
 * `/login?returnTo=…` for the page the user is on now. The start pages need no `returnTo`: after
 * sign-in `/` leads to `/transcribe` anyway.
 */
export function getLoginPath(returnTo: string): string {
  return returnTo === '/' || returnTo === '/transcribe'
    ? '/login'
    : `/login?${new URLSearchParams({ returnTo }).toString()}`;
}
