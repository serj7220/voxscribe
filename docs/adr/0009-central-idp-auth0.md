# 0009. One central identity provider (Auth0) behind a generic OIDC adapter

- **Status:** Accepted
- **Date:** 2026-11-08
- **Amends:** [ADR-0007](0007-bff-oidc-cookie-sessions.md) — the BFF, PKCE + state + nonce and the
  encrypted cookie session stay; the direct Google / GitHub / Microsoft adapters are gone.

## Context

M4 signed users in directly with Google, GitHub and Microsoft: three registrations, three claim
mappings, three sets of quirks. None was checked against the real service, and the one that was
tried broke — GitHub has no OIDC discovery, so its issuer was configured by hand, and its callback
carries an RFC 9207 `iss` parameter that didn't match. Microsoft needed the optional `xms_edov`
claim to trust an email at all. Every future app would repeat this.

We also want things the direct adapters could not give: an email + password option without
storing passwords ourselves, one sign-in across the apps we build next, and a way to move the IdP
onto our own server later.

## Decision

1. **Authentication moves to one central IdP — Auth0 now.** Its hosted Universal Login page shows
   "Continue with Google" and an email + password form (sign-up, password reset, verification
   emails); VoxScribe never handles a password.
2. **One generic OpenID Connect adapter** (`auth/providers/oidc.ts`), configured by env only —
   `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_PROVIDER_LABEL`:
   - **discovery** from the issuer; the issuer is never built by hand. openid-client compares the
     discovered `issuer` with `OIDC_ISSUER` and the callback's RFC 9207 `iss` with the discovered
     issuer — exactly the check the hand-built GitHub configuration failed. A `/.well-known/` URL in
     `OIDC_ISSUER` is refused: for it, openid-client skips the issuer check;
   - **standard claims only** (`sub`, `email`, `email_verified`, `name`, `picture`, `sid`);
     `email_verified` must be the boolean `true`;
   - swapping the IdP (e.g. a self-hosted one on the VPS) = new env values, no code.
3. **Authorization stays in VoxScribe:** allowlist, admin role, quotas, rate limits and job
   ownership work as in M4 (ADR-0008). `user.id` is `oidc:<sub>`.
4. **An unverified email gets no session** (`/login?error=EMAIL_NOT_VERIFIED`). Auth0 lets a new
   email + password user finish its sign-in before verification; an unverified address could be
   anyone's, including an allowlisted one.
5. **The quota is keyed by the verified email**, not the user id: Google and email + password with
   the same email are two Auth0 users (two `sub`s) — one person, one budget. Job ownership stays by
   `user.id`.
6. **Logout ends both sessions.** `POST /api/auth/logout` clears our cookie and answers
   `{ redirectTo }`: the IdP's `end_session_endpoint` (from discovery) with `client_id`,
   `post_logout_redirect_uri=<APP_ORIGIN>/login` and `logout_hint=<sid>`. Without the IdP step the
   next "Sign in" would silently reuse the Auth0 session and nobody could switch accounts.
   - We keep the id_token's **`sid` claim** (an id, not a credential) in the session, **not the
     id_token**: Auth0 accepts `logout_hint` + `client_id` without the "log out?" prompt, and an
     id_token in the cookie would be one more thing to steal. Without a matching hint Auth0 asks
     the user to confirm — acceptable, not broken.
   - No `end_session_endpoint`, or the IdP unreachable → our session ends anyway, `redirectTo: '/login'`.
7. **Sign-up entry:** `?intent=signup` sends Auth0's `screen_hint=signup`. Other IdPs ignore
   unknown parameters (OIDC Core 3.1.2.1) and show their sign-in page, which links to sign-up.
8. **Our `/login` page stays the entry point** (not an automatic redirect to the IdP): it says what
   the app is, offers "Create account", shows `?error=` messages and the dev login. One extra click;
   going straight to the IdP later is a change in `RequireAuth` only.

## Alternatives considered

- **Keep and fix the direct adapters.** Fixable, but every app repeats three registrations and
  quirks, there is no email + password without storing passwords, and no shared sign-in.
- **Self-hosted IdP now (Keycloak, Zitadel, Authentik, Logto).** Full control and no vendor, but one
  more service to run, patch, back up and secure on a single small VPS — before the app itself is
  deployed (M5). The generic adapter keeps this door open.
- **Hosted alternatives (Logto Cloud, Zitadel Cloud, Clerk, Firebase Auth / Cognito).** Clerk and
  Firebase lean on their own SDKs in the browser, against the BFF rule (ADR-0007); Logto / Zitadel
  Cloud would work through the same adapter. Auth0 won on a generous free plan, a mature hosted
  login page with Google and email + password out of the box, and recognisability.
- **Store the id_token for `id_token_hint`.** Avoids the logout prompt in all cases, but puts a
  bearer credential in the cookie for a benefit `logout_hint` already gives.

## Consequences

- One app registration per environment; Google, email delivery and branding are configured in
  Auth0, not in code. Setup: [`docs/auth0-setup.md`](../auth0-setup.md).
- Auth0 is now a runtime dependency of sign-in: if it is down, nobody can sign in (signed-in users
  keep working until their session expires). Discovery is lazy and retried, so the server still starts.
- Dev-tenant limits (built-in email: 10/min; Google developer keys: no SSO, Auth0 branding) are fine
  for development and must be replaced for production (M5).
- Tests run the real openid-client against an in-memory IdP (`test/fake-oidc-issuer.ts`) — issuer,
  audience, nonce, expiry, `iss` and PKCE checks are exercised, without the network.
- Account linking (one Auth0 user for Google + password with the same email) is left for later; until
  then the two share a quota but not their jobs.
