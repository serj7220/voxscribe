# Sign-in setup: Auth0

VoxScribe signs users in through **one OpenID Connect identity provider** (IdP) — currently Auth0
([ADR-0009](adr/0009-central-idp-auth0.md)). Auth0's hosted **Universal Login** page offers
"Continue with Google" and an email + password form; VoxScribe only sees the verified result.
Who may use the app (allowlist, admins, quotas) is still decided by VoxScribe.

This guide sets up a **development** tenant for `http://localhost:5173`. Production (own Google
client, an email provider, production URLs) comes with M5.

Facts below were checked against the Auth0 docs on 2026-11-08; the Dashboard layout changes now
and then — look for the named setting if a menu has moved.

## 1. Tenant

1. Sign up at [auth0.com](https://auth0.com) and create a tenant.
2. **Region: EU or UK** — user data stays in Europe.
3. **Tenant name:** it can't be changed later and will serve future apps too — pick a personal or
   brand name, not `voxscribe`. The tenant's domain is `<name>.<region>.auth0.com`.

## 2. Application

**Applications → Applications → Create Application** → **Regular Web Application**, name
`VoxScribe (dev)`. ("Regular Web" because our server — not the browser — talks to Auth0 and holds
the client secret.)

On the **Settings** tab:

| Setting                | Value                                          |
| ---------------------- | ---------------------------------------------- |
| Allowed Callback URLs  | `http://localhost:5173/api/auth/callback/oidc` |
| Allowed Logout URLs    | `http://localhost:5173/login`                  |
| Allowed Web Origins    | empty — the browser never calls Auth0 directly |
| Allowed Origins (CORS) | empty                                          |

Port 5173 is the Vite dev server; it proxies `/api` to the API, so the callback goes through the
same origin as everything else.

On the **Credentials** tab, check **Authentication Method = Client Secret (Post)**: the server
sends the secret in the token request body (openid-client's default). With "Basic" the token
exchange fails with `invalid_client`.

## 3. Connections

On the application's **Connections** tab, enable only:

- **Username-Password-Authentication** (Database) — email + password, with sign-up;
- **google-oauth2** (Social) — "Continue with Google".

Turn everything else off. Both enabled ones show up on one Universal Login page.

In **Authentication → Database → Username-Password-Authentication**, keep **Disable Sign Ups**
off — the "Create account" button relies on it.

## 4. Google

For local development the Auth0 **developer keys** are enough: leave the Google connection's
Client ID / Secret empty. Their limits (Auth0 docs):

- Google's consent screen shows Auth0's name and logo, not ours;
- **Single Sign-On doesn't work** — so Google sign-in may ask for the account again even without a
  logout; test logout with an **email + password** account (see the check below);
- no custom domain, no federated logout.

Production (M5): your own Google OAuth client with the redirect URI
`https://<auth0 domain>/login/callback`.

## 5. Email

The **built-in email provider** sends the verification emails. It is for testing only:

- 10 emails per minute, whatever their type;
- sender `no-reply@auth0user.net`, no custom templates;
- check the spam folder.

Production (M5): connect an external provider (e.g. Resend, SendGrid, Mailgun, Amazon SES).

## 6. Email verification

**Branding → Email Templates → Verification Email** — keep it enabled. Auth0 lets an unverified
user finish its sign-in; **VoxScribe refuses** an unverified email: no session, and the login page
says "Confirm your email first…".

## 7. Branding (optional)

**Branding → Universal Login** — logo and colours of the Auth0 page. VoxScribe's own `/login` page
is ours; the IdP page is styled here.

## 8. `.env`

From the application's **Settings** tab (Basic Information):

```sh
OIDC_ISSUER=https://<your domain>/      # the Domain, with https:// and the trailing slash
OIDC_CLIENT_ID=<Client ID>
OIDC_CLIENT_SECRET=<Client Secret>
# OIDC_PROVIDER_LABEL=Auth0             # the name on our login page

# Who may use the app — your test emails:
ALLOWED_EMAILS=you@example.com
```

- `OIDC_ISSUER` is the **issuer**, not the `/.well-known/openid-configuration` URL — the server
  refuses that (with a discovery URL, openid-client would skip the issuer check).
- All three `OIDC_*` or none: a partial set stops the server at startup.
- Keep `AUTH_MODE=dev` if you still want the dev login next to Auth0; `oidc` shows only Auth0.

Restart `pnpm dev`.

## 9. Check the discovery document

```sh
curl https://<your domain>/.well-known/openid-configuration
```

PowerShell: `Invoke-RestMethod https://<your domain>/.well-known/openid-configuration | Select-Object issuer, end_session_endpoint`

- `issuer` is exactly `https://<your domain>/` (with the slash);
- `end_session_endpoint` is present (`https://<your domain>/oidc/logout`). If it is missing, turn on
  **Settings → Advanced → Login and Logout → RP-Initiated Logout End Session Endpoint Discovery**
  (on by default for tenants created since 14 November 2023). Without it, signing out of VoxScribe
  leaves the Auth0 session alive.

## 10. Manual check

| #   | Scenario                                                                       | Expected                                                                             |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 1   | **Sign in** → Auth0 page → Continue with Google                                | Back in VoxScribe, signed in; header shows your name                                 |
| 2   | **Create account** → email + password (an allowed email)                       | Auth0 opens on the sign-up screen; verification email arrives                        |
| 3   | Before clicking the link: back in VoxScribe                                    | Login page: "Confirm your email first…", not signed in                               |
| 4   | Click the link, then **Sign in** again                                         | Signed in, no password asked: the Auth0 session from the sign-up is still on         |
| 5   | **Sign out**, then **Sign in** (email + password account)                      | Auth0 asks for the account again (no silent sign-in); no "log out?" prompt on logout |
| 6   | Sign in with an email **not** in `ALLOWED_EMAILS`                              | "No access" page; **Sign in with another account** lets you switch                   |
| 7   | Open `http://localhost:5173/transcribe?extraction=server` signed out → sign in | You come back to `/transcribe?extraction=server` (`returnTo`)                        |
| 8   | Google and email + password with the **same** email                            | Two Auth0 users, **one** daily quota (`/api/me` shows the same minutes used)         |

On `localhost`, Auth0 shows an **"Authorize App"** screen ("… is requesting access to your …
account") on **every** sign-in: a `localhost` callback URL can't prove which application it
belongs to, so Auth0 asks the user to confirm it (its measure against app impersonation). Click
**Accept**. It can't be switched off for `localhost`, and shouldn't be; a first-party application
on a real `https` domain doesn't get it.

The API log has one line per sign-in (`Login succeeded` / `Login failed` with a `reason`) and per
logout (`Logout`, `idpLogout: true`) — never codes, tokens, the `sid` or cookies.

## Troubleshooting

| Symptom                                                                | Cause / fix                                                                              |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Auth0 error page "Callback URL mismatch"                               | Allowed Callback URLs must be exactly `<APP_ORIGIN>/api/auth/callback/oidc`              |
| `AUTH_FAILED`, log `reason: provider_unavailable`                      | Discovery failed: `OIDC_ISSUER` typo, or no network                                      |
| `AUTH_FAILED`, log `errorCode: OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED` | `OIDC_ISSUER` differs from the discovered `issuer` (check step 9)                        |
| `AUTH_FAILED`, log `oauthError: invalid_client`                        | Wrong secret, or Authentication Method is not "Client Secret (Post)" (step 2)            |
| `AUTH_FAILED`, log `errorCode: MISSING_EMAIL`                          | The connection sent no email — check the scope / connection                              |
| Auth0 asks "log out?" on sign-out                                      | No `sid` in the session (signed in before this version) — sign in again                  |
| Auth0 error page on logout ("invalid logout URL")                      | Allowed Logout URLs must contain `<APP_ORIGIN>/login`                                    |
| Sign-out returns to VoxScribe, next sign-in is silent                  | `end_session_endpoint` missing from discovery (step 9) — the log says `idpLogout: false` |
| "Authorize App" screen on every sign-in                                | Expected on `localhost` (see step 10) — click Accept                                     |
| Login page: "Too many requests. Please wait…"                          | Over 20 sign-in starts in 15 min from one IP — wait, or restart the API (in-memory)      |
| No verification email                                                  | Check the spam folder; the built-in provider's sender has a poor reputation (step 5)     |

## Swapping the IdP

Any OpenID Connect provider with discovery works: register a confidential web application with
the same callback and logout URLs, then change the four `OIDC_*` variables. Auth0-specific bits
degrade gracefully elsewhere: `screen_hint=signup` ("Create account") is ignored by other IdPs,
which then show their sign-in page.
