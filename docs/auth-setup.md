# Sign-in setup

VoxScribe signs users in through its own API (a BFF): the server runs the OAuth / OpenID Connect
flow and the browser only gets an httpOnly session cookie. Each provider is **optional** — it is on
when both its client id and secret are set in `.env`. With none configured, local work still runs
on the dev login (`AUTH_MODE=dev`). Why it is built this way:
[ADR-0007](adr/0007-bff-oidc-cookie-sessions.md).

> **Status (M4):** the direct providers were **not checked against the real services.** Google
> and Microsoft are covered by automated tests only (mocked `openid-client`, no network). A real
> **GitHub sign-in fails**: GitHub's callback carries an `iss` parameter (RFC 9207, authorization
> server issuer identification), and the token exchange is refused because of it. Not fixed on
> purpose — in **M4b** the direct providers are replaced by a central identity provider (Auth0).
> Until then, use the dev login (`AUTH_MODE=dev`) locally.

This guide registers the apps for **local development** (`http://localhost:5173`). Production
(M5) needs its own redirect URIs — `https://<your domain>/api/auth/callback/<provider>` — and, for
GitHub, its own app.

## How it fits together

```
browser ──► GET /api/auth/login/google?returnTo=/        (our API: state, nonce, PKCE → cookie)
        ◄── 302 to accounts.google.com                    (the user signs in there)
        ──► GET /api/auth/callback/google?code=…&state=…  (our API: checks, exchanges the code)
        ◄── 302 to returnTo + session cookie
```

The redirect URI goes through the Vite dev server's `/api` proxy, so in development the browser
sees one origin — `http://localhost:5173` — exactly as in production. Register **that** URL, not
the API's port 3000. The API builds the redirect URI from `APP_ORIGIN`, so the two must agree.

Redirect URIs to register:

| Provider  | Redirect (callback) URI                             |
| --------- | --------------------------------------------------- |
| Google    | `http://localhost:5173/api/auth/callback/google`    |
| GitHub    | `http://localhost:5173/api/auth/callback/github`    |
| Microsoft | `http://localhost:5173/api/auth/callback/microsoft` |

## Before you start

1. `.env` has a `SESSION_SECRET` (≥ 32 characters):
   `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`.
2. Your email is in `ALLOWED_EMAILS` or `ADMIN_EMAILS` — otherwise the sign-in works, but you land
   on the "No access yet" page. Admins have no personal daily limit (the server-wide one applies).
3. Restart `pnpm dev` after every `.env` change — the env is read once at startup.

## Google

Google Cloud Console → **Google Auth Platform**:

1. Create a project (or pick one) at <https://console.cloud.google.com/>.
2. **Branding** — app name `VoxScribe (dev)`, your support email, developer contact email. A logo
   is not needed (adding one triggers a review).
3. **Audience** — user type **External**, publishing status **Testing**. Under **Test users** add
   every Google account that should be able to sign in (up to 100). In Testing, other accounts
   are refused by Google itself, before they reach us.
4. **Data Access** — nothing to add: we only ask for `openid email profile`, which need no review.
5. **Clients** → **Create client** → application type **Web application**:
   - Authorized JavaScript origins: none needed (the browser never calls Google's APIs).
   - Authorized redirect URIs: `http://localhost:5173/api/auth/callback/google`.
6. Copy the client id and secret into `.env`:

   ```sh
   GOOGLE_CLIENT_ID=….apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-…
   ```

   The secret is shown once — if you lose it, add a new secret to the client.

Google sends `email_verified` in the id_token; an unverified email is refused.

## GitHub

GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**:

1. Application name `VoxScribe (dev)`, homepage URL `http://localhost:5173`.
2. Authorization callback URL `http://localhost:5173/api/auth/callback/github`. An OAuth app has
   **one** callback URL, so production gets a separate app.
3. Leave "Enable Device Flow" off. **Register application**.
4. **Generate a new client secret** and copy both values into `.env`:

   ```sh
   GITHUB_CLIENT_ID=Ov23…
   GITHUB_CLIENT_SECRET=…
   ```

**Known issue:** the sign-in currently fails at the callback because of the `iss` parameter
GitHub adds (RFC 9207) — see the status note at the top. Not fixed; replaced in M4b.

GitHub is plain OAuth 2.0, not OpenID Connect: there is no id_token. The API reads the profile
(`GET /user`) and the **primary** email with its `verified` flag (`GET /user/emails`, scope
`user:email`). The account's primary email must be verified on GitHub — that's the address that
goes into the allowlist, even if it's private on the profile.

## Microsoft (optional)

Microsoft Entra admin center (<https://entra.microsoft.com/>) → **Entra ID → App registrations →
New registration**. A personal Microsoft account can sign in to the admin center and gets a
default directory; if that is blocked for you, leave Microsoft disabled — nothing else depends on it.

1. Name `VoxScribe (dev)`.
2. **Supported account types** — must match `MICROSOFT_TENANT`:

   | Supported account types                               | `MICROSOFT_TENANT`      |
   | ----------------------------------------------------- | ----------------------- |
   | Accounts in any organizational directory and personal | `common` (default)      |
   | Accounts in any organizational directory              | `organizations`         |
   | Personal Microsoft accounts only                      | `consumers`             |
   | Accounts in this organizational directory only        | the tenant id or domain |

3. Redirect URI: platform **Web**, `http://localhost:5173/api/auth/callback/microsoft`.
   **Register**.
4. **Certificates & secrets → Client secrets → New client secret**. Copy the **Value** (not the
   Secret ID) — it is shown once. Secrets expire (6–24 months); set a reminder.
5. **Token configuration → Add optional claim → token type ID** → tick **`email`** and
   **`xms_edov`** → **Add** (accept the prompt to add the Microsoft Graph `email` permission).
6. Copy the **Application (client) ID** from **Overview** into `.env`:

   ```sh
   MICROSOFT_CLIENT_ID=…-…-…-…-…
   MICROSOFT_CLIENT_SECRET=…
   # MICROSOFT_TENANT=common
   ```

**Why `xms_edov` is required:** Microsoft documents the `email` claim as "not guaranteed to be
correct" — a directory admin can put any address on an account, and an app that trusts it lets
that account sign in as someone else (the "nOAuth" problem). `xms_edov: true` ("email domain
owner verified") is the only signal that the domain of the email is verified. Without it in the
id_token, the API refuses the sign-in with `AUTH_FAILED`; the log line says
`reason: "email_not_verified"`.

## Check

1. `pnpm dev`, open <http://localhost:5173> — you're sent to the login page with a button per
   configured provider (and the dev login while `AUTH_MODE=dev`).
2. Sign in with each provider → back on the page you came from, your name in the header.
3. An account that isn't in the allowlist → "No access yet" with its email.
4. Sign out → back on the login page.
5. The API log has one `Login succeeded` line per sign-in (provider, user id, role) — never a
   code, a token or the id_token.

## Troubleshooting

| What you see                                               | Likely cause                                                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Provider page: `redirect_uri_mismatch` / "redirect URI…"   | The registered URI differs from `<APP_ORIGIN>/api/auth/callback/<provider>` (port, path, `http` vs `https`) |
| Back on `/login` with "Sign-in failed"                     | See the API's `Login failed` line: `reason` and, for provider errors, `oauthError`                          |
| `reason: "no_transaction"`                                 | The sign-in took over 10 minutes, or another sign-in started in a second tab                                |
| `reason: "email_not_verified"` (Microsoft)                 | `email` / `xms_edov` optional claims not added, or the account's email domain isn't verified                |
| `reason: "email_not_verified"` (GitHub)                    | The primary email on GitHub isn't verified                                                                  |
| Google: "Access blocked: … has not completed verification" | The account isn't a test user (Audience → Test users)                                                       |
| No button for a provider                                   | Its id or secret is empty in `.env`, or `pnpm dev` wasn't restarted                                         |
| API exits at startup naming a `…_CLIENT_…` variable        | Only one half of the pair is set                                                                            |
