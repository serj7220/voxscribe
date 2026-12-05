# 0007. Sign-in through a BFF: OIDC/OAuth on the server, encrypted cookie sessions

- **Status:** Accepted; amended by [ADR-0009](0009-central-idp-auth0.md) — the direct Google,
  GitHub and Microsoft adapters were replaced by one central IdP (Auth0) behind a generic OIDC
  adapter. The BFF, PKCE + state + nonce and the cookie session stand. Since M6 the allowlist
  also holds emails added by admins at runtime, so a change applies on the user's next request
  without a restart ([ADR-0008](0008-budget-protection.md), addendum of 2026-12-05).
- **Date:** 2026-11-06

## Context

From M4 every paid call needs a known, allowed user. Requirements:

- Sign-in with **Google, GitHub and Microsoft** — the accounts the expected users already have.
  Google and Microsoft speak OpenID Connect; GitHub only OAuth 2.0 (no id_token).
- **No tokens in the browser.** The SPA is the largest attack surface (dependencies, XSS); a token
  readable by JavaScript can be stolen and replayed from anywhere.
- **No database** (a project rule) and a single server (M5).
- Protection against CSRF, open redirects, and account takeover through unverified emails.

## Decision

1. **The API is a backend-for-frontend.** It runs the authorization code flow with each provider
   (`openid-client` v6) and keeps the result to itself. Sign-in is a **full-page navigation** to
   `GET /api/auth/login/:provider`, the provider redirects back to
   `GET /api/auth/callback/:provider` on the same origin (in development through the Vite proxy).
   The browser never sees a code, an access token or an id_token.
2. **PKCE (S256) + `state` on every provider, plus a `nonce` for OIDC** — even though our clients
   are confidential (they have a secret):
   - `state` ties the callback to the browser that started the sign-in (login CSRF: an attacker
     can't make your browser finish _their_ sign-in);
   - PKCE ties the code to whoever holds the verifier — only our server — so a leaked or injected
     code is useless;
   - `nonce` ties the id_token to this sign-in, so a replayed id_token is refused.

   The three values and `returnTo` live in a **short-lived login transaction**: an encrypted
   cookie (`vx_login`, 10 minutes), taken and cleared on the first callback.

3. **Only verified emails.** Google: `email_verified`; GitHub: the primary email from
   `/user/emails` with `verified: true`; Microsoft: the optional claim **`xms_edov: true`**
   (Microsoft documents `email` as "not guaranteed to be correct" — the "nOAuth" problem). The
   user id is `provider:subject` — never the email.
4. **Sessions are an encrypted, signed cookie** (`iron-session`): `HttpOnly`, `SameSite=Lax`,
   `Path=/`, `Secure` with a `__Host-` name in production, TTL `SESSION_TTL_HOURS` (7 days by
   default). Payload: the `User` (id, provider, email, name, avatar, role, allowed) and
   `issuedAt` — **no provider tokens**: we never call a provider after sign-in.
   Role and access are **recomputed from the env lists on every request**, so removing someone
   from the allowlist takes effect on the next restart, not when the cookie expires.
5. **CSRF: `SameSite=Lax` + an `Origin` check, no tokens.** `Lax` keeps the cookie off cross-site
   `POST`/`DELETE` and subrequests; the server also refuses any state-changing request whose
   `Origin` (fallback `Referer`) isn't `APP_ORIGIN` (`403 CSRF_REJECTED`). `Lax`, not `Strict`:
   the provider's redirect to our callback is a cross-site top-level navigation and must carry
   the transaction cookie.
6. **`returnTo` is a same-site path only** (`/…`, not `//…`, no scheme, no control characters),
   else `/` — our login can't be used as an open redirect.
7. **The SPA asks `GET /api/me`** ("who am I?" — never 401) and keeps the answer in one TanStack
   Query entry. A `<RequireAuth>` layout route reads it; any 401 from the API invalidates it, and
   the guard sends the user to `/login?returnTo=…`.
8. **`AUTH_MODE=dev`** adds `POST /api/auth/dev-login` (any email, no provider) for local work and
   e2e tests; the server refuses to start with it in production.

## Alternatives considered

- **Tokens in the SPA (OIDC in the browser, PKCE public client)** — no server code for auth, but
  access/refresh tokens live in JavaScript-reachable storage, and every API call must validate
  them. GitHub's OAuth apps also need the client secret for the code exchange.
- **A hosted identity service (Auth0, Clerk, Cognito)** — less code and MFA for free, but another
  vendor, account and cost, and the interesting part (the flow, CSRF, sessions) disappears from a
  portfolio project. Cognito may come with AWS later.
- **Server-side sessions (`express-session` + a store)** — instant revocation, but MemoryStore
  loses every session on restart and is documented as unfit for production; a real store means
  Redis or a database, which the project doesn't have.
- **CSRF tokens (synchronizer / double submit)** — work in old browsers too, but add state and
  plumbing to every form and fetch. All browsers we target send `Origin` and support `SameSite`.
- **JWT in a cookie (signed, not encrypted)** — same trade-offs as `iron-session`, but the payload
  (email, name) is readable by anyone who sees the cookie.

## Consequences

- **Positive:** nothing a script can steal gives access to a provider account; the API has one
  code path for "who is this?" (`req.user`).
- **Positive:** providers are optional and env-driven; tests use a fake `AuthProvider` and the dev
  login — CI never talks to Google, GitHub or Microsoft.
- **Negative:** **no server-side revocation** before a cookie expires. Mitigations: a 7-day TTL,
  access recomputed on every request, and rotating `SESSION_SECRET` signs everyone out.
- **Negative:** one sign-in transaction per browser — starting a second sign-in in another tab
  makes the first one fail (`AUTH_FAILED`, `reason: no_transaction`). Acceptable.
- **Negative:** Microsoft sign-in depends on optional claims set in the app registration; a
  personal account that doesn't get `xms_edov` can't sign in (the guide, `docs/auth-setup.md`, was removed with the adapters in M4b).
- **Follow-ups:** production redirect URIs and `__Host-` cookies over HTTPS (M5); account linking
  across providers, MFA and a user management UI are out of scope.
