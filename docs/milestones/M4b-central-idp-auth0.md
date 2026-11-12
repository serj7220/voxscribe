# M4b — Central identity provider (Auth0)

**Goal:** sign-in moves out of VoxScribe into a central IdP — **Auth0**. The user clicks "Sign in", lands on
Auth0's hosted Universal Login with **"Continue with Google" and an email + password form on one page**,
and comes back signed in. VoxScribe talks to the IdP through **one generic OIDC provider**, so the same
setup serves future apps and the IdP can later be swapped (e.g. self-hosted on the VPS) by changing env
only. Direct Google / GitHub / Microsoft adapters from M4 are removed.

**What stays from M4:** the BFF, `iron-session` cookie, Origin check, allowlist + roles, quotas, rate limits,
job ownership, dev-login. **Authentication** moves to the IdP; **authorization** stays in VoxScribe.

**Branch:** `feature/m4b-central-idp-auth` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ок" before continuing.** Make one commit per phase.

**Rules (unchanged):** tests and CI never call real providers; use current `openid-client` v6 docs, not memory.

---

## Phase 1 — Remove direct providers

Done first (agreed 2026-11-08), so the next phases build on a clean base and the shared contract never names
a provider that is about to go. Until Phase 2 the only working sign-in is dev-login (`AUTH_MODE=dev`) — fine,
the branch is merged as one PR.

- Delete the Google, GitHub and Microsoft adapters, their env vars, tests and `.env.example` entries.
  (The direct GitHub login also broke on GitHub's RFC 9207 `iss` parameter — note it in the ADR as one more reason
  to rely on one maintained IdP connection.)
- `@voxscribe/shared` — `AuthProviderIdSchema`: `'oidc' | 'dev'`.
- Keep the `AuthProvider` interface, the dev provider, the provider registry and the OIDC helpers in
  `auth/providers/oidc.ts` (reworked in Phase 2).
- Delete `docs/auth-setup.md` and the links to it (README sign-in section is rewritten in Phase 5;
  `docs/auth0-setup.md` replaces the guide there).
- Web: the login page shows only the providers `/api/auth/providers` returns — no per-provider code expected;
  remove any that exists.
- Check nothing else references the removed providers (`rg -i "google|github|microsoft" apps packages docs`;
  historical mentions in M4 docs/ADRs stay).

**Check:** `pnpm lint`, `typecheck`, `test`, `build` — green; dev-login still works.

## Phase 2 — Generic OIDC provider (`apps/api`)

- `src/auth/providers/oidc.ts` — `createOidcProvider({ issuer, clientId, clientSecret, label })`:
  - **discovery** from `OIDC_ISSUER` (`/.well-known/openid-configuration`); never hand-build the issuer —
    Auth0's issuer ends with `/`, and the `iss` check must match the discovered value exactly
  - Authorization Code + **PKCE + state + nonce**, scope `openid email profile`
  - identity from the verified id_token: `sub`, `email`, `email_verified`, `name`, `picture`; keep the `sid` claim
    if present (needed for logout, Phase 2)
  - optional `authorizationParams` passthrough (used for `screen_hint` / `connection` in Phase 3)
- `config/env.ts` — add `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (all three or none — startup error
  naming the missing one), `OIDC_PROVIDER_LABEL` (default `Auth0`).
- Redirect URI = `<APP_ORIGIN>/api/auth/callback/oidc`.
- Tests (mocked `openid-client` / mocked discovery, no network): identity mapping; `iss` mismatch rejected;
  nonce mismatch rejected; missing `email` rejected; config validation (partial triple fails).

**Check:** `pnpm nx run api:test` passes.

## Phase 3 — Login, signup, unverified email, logout

- **Unverified email** (new email/password users until they click the Auth0 link): **no session**, redirect to
  `/login?error=EMAIL_NOT_VERIFIED`. Add `EMAIL_NOT_VERIFIED` to `ApiErrorCode`.
- **Signup entry:** `GET /api/auth/login/oidc?intent=signup` adds `screen_hint=signup` to the authorize request.
  Verify in the current Auth0 docs that Universal Login still honours it; if not, drop the param and note it
  (the hosted page has its own "Sign up" link anyway).
- **Logout = our session + the IdP session.** Otherwise the next "Sign in" silently reuses the Auth0 session and the
  user can't switch accounts. `POST /api/auth/logout` clears our cookie and returns `200 { redirectTo }` with the
  IdP's `end_session_endpoint` (from discovery) + `client_id` + `post_logout_redirect_uri=<APP_ORIGIN>/login`
  (+ `logout_hint=<sid>` when we have the `sid`, which avoids Auth0's logout confirmation prompt — verify in
  the current Auth0 docs).
  **Don't store the id_token** just for `id_token_hint`; check the Auth0 logout docs and explain the choice.
  No `end_session_endpoint` (e.g. dev-login) → `redirectTo: '/login'`.
- **One person, two login methods:** Google and email/password with the same email are **two different Auth0 users**
  (different `sub`). Keep `user.id` = `oidc:<sub>`, but **key the daily quota by the verified email** (lowercase),
  so two login methods don't double the quota (`/api/me` response shape unchanged). Account linking in Auth0 →
  Follow-ups.
- Tests: unverified → redirect with `EMAIL_NOT_VERIFIED` and no cookie; `intent=signup` adds the param;
  logout returns the correct URL and clears the cookie; quota shared across two `sub`s with one email.

**Check:** `pnpm nx run api:test` passes; live check with curl on a separate API port.

## Phase 4 — Web: login page and logout

- `LoginPage.tsx` — VoxScribe logo/name, one primary **"Sign in"** button and a secondary **"Create account"**
  (`?intent=signup`); full-page navigation as in M4. Dev-login form still shown in dev mode.
  Friendly messages for `?error=` — `EMAIL_NOT_VERIFIED`: "Confirm your email with the link Auth0 sent you, then sign in again."
- **Decided (2026-11-08):** an anonymous user opening a protected page goes to **our `/login`** (with `returnTo`),
  not straight to Auth0. Our page is the single entry point: it introduces the app, offers "Create account",
  shows `?error=` messages and the dev form, and its look is ours to change. Cost: one extra click. Going straight
  to Auth0 later is a change in `RequireAuth` only. (The look of the Auth0 page itself is set in Auth0 Branding.)
- Logout: `POST /api/auth/logout` → `window.location.assign(redirectTo)`.
- Tests (RTL): buttons build the right URLs (incl. `returnTo`); error messages; logout navigates to `redirectTo`.

**Check:** with `AUTH_MODE=dev` everything still works without Auth0.

## Phase 5 — Auth0 setup (developer) + real run + docs

Claude Code first writes **`docs/auth0-setup.md`** with these steps; the developer then follows it:

1. **Tenant:** sign up at auth0.com; region **UK or EU** (data stays in Europe). The tenant name **can't be changed**
   and will serve all future apps — choose a personal/brand name, not `voxscribe`.
2. **Application:** Applications → Create → **Regular Web Application** `VoxScribe (dev)`.
   - Allowed Callback URLs: `http://localhost:5173/api/auth/callback/oidc`
   - Allowed Logout URLs: `http://localhost:5173/login`
   - Allowed Web Origins / CORS: empty (the browser never calls Auth0 directly)
   - Copy **Domain**, **Client ID**, **Client Secret** → `.env`: `OIDC_ISSUER=https://<domain>/`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`
3. **Connections** (app → Connections tab): enable **Username-Password-Authentication** and **google-oauth2**; nothing else.
4. **Google:** for local dev the Auth0 **developer keys** are fine. They are test-only (no SSO, no custom domain,
   Auth0 branding on Google's consent screen). For production (M5): own Google OAuth client with redirect URI
   `https://<auth0 domain>/login/callback`.
5. **Email:** the built-in provider is test-only — 10 emails/min, sender `no-reply@auth0user.net`, no custom templates.
   Enough for dev; for production (M5) connect an external provider (e.g. Resend, SendGrid, Mailgun, Amazon SES).
6. **Branding:** Universal Login → logo and colours (optional).
7. **Email verification:** keep verification emails on; VoxScribe refuses unverified emails.

- **Manual check:** Google sign-in; email/password signup → verification email → before clicking: `EMAIL_NOT_VERIFIED`,
  after: signed in; an email outside the allowlist → NotAllowed; logout → next sign-in asks for the account again;
  `returnTo` works.
- `README.md` — auth section rewritten (Auth0 Universal Login, env, link to `docs/auth0-setup.md`).
- `docs/adr/0009-central-idp-auth0.md` — why a central IdP (no passwords in our apps, one login
  for all apps, real SSO); why Auth0 (free tier, recognisability, Universal Login) vs Logto/Zitadel/self-hosted;
  generic OIDC adapter as the exit path to a VPS-hosted IdP; what moves (authentication) and what stays (authorization).
  Mark the M4 BFF ADR as **amended** (BFF and cookie sessions stay, direct providers removed).
- Mark M4b as done in the README roadmap.

---

## Definition of Done

- [x] "Sign in" → Auth0 Universal Login with Google + email/password on one page → back in VoxScribe
- [x] Signup with email/password works; unverified email can't get a session and sees a clear message
- [x] Logout ends both our session and the Auth0 session
- [x] One generic OIDC provider; swapping the IdP needs only env changes
- [x] Direct Google/GitHub/Microsoft code and env are gone
- [x] Allowlist, roles, quota (by verified email), ownership, rate limits work as in M4
- [ ] Fakes in tests; CI green; no tokens/codes/secrets in logs
- [x] `docs/auth0-setup.md`, README and the new ADR in place

## Out of scope for M4b

Production tenant/application, own Google client, external email provider and custom domain (M5),
account linking, MFA, Auth0 configuration as code (Deploy CLI / Terraform).

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- M5: `VoxScribe (prod)` application with production URLs, own Google OAuth client, external email provider,
  optional custom domain `login.<domain>` (Auth0 free plan allows one, needs card verification).
- Phase 1 (done): the callback's provider-mismatch guard (`routes.ts`) can't fire while `oidc` is the only
  external provider — kept behind a commented lint disable; its test uses a cast stand-in provider. Drop
  guard + `LoginTransaction.provider` if a second provider is never planned.
- Phase 1 (done): `stringClaim` / `httpsUrlClaim` in `auth/providers/oidc.ts` are unused until Phase 2's
  claim mapping.
- Phase 2 (done): tests run the **real** `openid-client` against an in-memory IdP
  (`test/fake-oidc-issuer.ts`, via `customFetch`: discovery, JWKS, RS256 id_token, token endpoint that
  checks PKCE / redirect URI / client secret) instead of mocking the library — so iss, aud, nonce, exp,
  RFC 9207 `iss` and state rejections are really exercised. Deviation from "mocked openid-client", same
  rule (no network). **[template]**
- Phase 2 (done): `OIDC_ISSUER` refuses a `/.well-known/` URL — for such a URL openid-client skips the
  issuer check (verified in its source).
- Phase 3 (done, Auth0 docs checked 2026-11-08): Universal Login honours `screen_hint=signup`; Auth0 adds
  `sid` to the id_token; `/oidc/logout` with `client_id` + `logout_hint=<sid>` skips the confirmation prompt
  and validates `post_logout_redirect_uri` against the **application's** Allowed Logout URLs. Without
  `id_token_hint` and without a matching `logout_hint` Auth0 asks the user to confirm — so we keep `sid` (an
  id, not a token) in the session, never the id_token. `screen_hint` is Auth0 vocabulary: another IdP ignores
  it and shows its sign-in page (OIDC Core: unknown parameters are ignored) — note in ADR-0009.
- Phase 3 (done): the web's logout already parses `{ redirectTo }` but still navigates to `/login` itself —
  Phase 4 switches it to `window.location.assign(redirectTo)`. `EMAIL_NOT_VERIFIED` web text is a
  placeholder, IdP-neutral ("the link we sent you") instead of the spec's "Auth0 sent you", so the copy
  survives an IdP swap — confirm in Phase 4.
- Phase 3 (done): quota keyed by email changes nothing for jobs: ownership stays `user.id` (`oidc:<sub>`), so
  a job started via Google isn't visible after signing in with email/password. Fine until account linking.
- Phase 4 (done): sign-out with an IdP logout page — the logout mutation clears `me` first (the user's data
  leaves memory at once), so the guard shows `/login` for a moment before the browser loads the IdP page.
  Accepted; an "Signing out…" state would hide it if it bothers (M7 UX).
- Phase 4 (done): `EMAIL_NOT_VERIFIED` text has no IdP name ("…the verification email we sent you…") —
  swapping the IdP stays an env change. `window.location.assign` sits in `features/auth/leave-app.ts`, mocked
  in tests (jsdom doesn't navigate).
- **Phase 5 real run — check:** after `EMAIL_NOT_VERIFIED` the user still has an Auth0 session (with the
  unverified account). After clicking the verification link, does "Sign in" return a fresh id_token with
  `email_verified: true` silently? And can such a user switch to another account (no IdP logout happened)?
  If not: send `prompt=login` on the next sign-in, or end the IdP session on `EMAIL_NOT_VERIFIED` too.
  **Result (2026-11-12):** after the link, "Sign in" passes without the password (the Auth0 session from the
  sign-up) — the developer finds that convenient, so no `prompt=login`.
- Phase 5 (done): the `EMAIL_NOT_VERIFIED` message lived in the address (`/login?error=…`) and came back on
  every reload, even after the email was confirmed. Now the login page reads `error` once into state and
  removes it from the address (`replace`), keeping `returnTo`.
- Phase 5 (done, found in the real run): the M4 auth rate limit (20 / 15 min per IP) covered all of
  `/api/auth/*`, so the login page's `GET /auth/providers`, the callback and logout counted too — after 4–5
  sign-in round trips the login page showed "Could not load the sign-in options. Please reload" (a reload
  can't help). Now the limit covers only sign-in starts (`/auth/login/*`) and `/auth/dev-login`; the rest
  stays under the general `/api` limit. A browser navigating to a limited sign-in start goes to
  `/login?error=RATE_LIMITED` instead of raw JSON; the login page says "please wait" for `RATE_LIMITED`.
- Phase 5 (Auth0 docs checked 2026-11-12): on `localhost` Auth0 shows an "Authorize App" confirmation on
  **every** sign-in — a `localhost` callback is a non-verifiable redirect URI, so even a first-party app with
  consent skipped gets it (measure against app impersonation; not to be disabled). Documented in
  `docs/auth0-setup.md`. **M5:** check that the production app on its `https` domain doesn't show it.
- M5: in production `AUTH_MODE=oidc` without `OIDC_*` only logs a warning ("nobody can sign in");
  consider making it a startup error.
- Phase 5 real run (2026-11-12): all scenarios OK, incl. a second account outside the allowlist → "No access
  yet" via both Google and email/password, then allowed after adding it to `ALLOWED_EMAILS` (restart), and
  Google + email/password with one email → one quota.
- **M6:** managing access means editing `ALLOWED_EMAILS` and restarting. Proposed: an admin page listing
  users who signed in (incl. "No access yet" ones) with allow/deny, persisted in a JSON file on the Docker
  volume (no DB); `.env` stays the seed list. Rejected: allowlist as an Auth0 role/claim (authorization would
  move into the IdP, against ADR-0009). **M7:** open access with a small quota for any verified email (demo
  mode) — a budget decision.
- Later: link Google and email/password accounts with the same verified email (Auth0 Action + Management API).
