# M4 — SSO & budget protection

**Goal:** processing is available only to signed-in, allowed users. Sign-in via **Google, GitHub and
Microsoft** through our own **BFF**: the server runs the OAuth/OIDC flow, the browser only ever holds an
httpOnly session cookie — no tokens in JavaScript. On top: email allowlist, roles (user/admin), per-user
daily minute quota, a global daily cap, rate limiting, CSRF protection and job ownership.

**Branch:** `feature/m4-sso-budget-protection` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ок" before continuing.** Make one commit per phase.

**Cost rule (unchanged):** automated tests and CI never call OpenAI, Anthropic or real identity providers.

**Use current major versions and check their docs** (APIs changed recently): `openid-client` (v6 functional API),
`iron-session`, `express-rate-limit`. Do not write code from memory of older majors.

---

## Phase 1 — Shared contract (`@voxscribe/shared`)

- `src/schemas/auth.ts`:
  - `AuthProviderIdSchema`: `'google' | 'github' | 'microsoft' | 'dev'`
  - `AuthProvidersResponseSchema`: `{ providers: { id, label }[] }` (only the enabled ones)
  - `UserSchema`: `{ id, provider, email, name, avatarUrl?, role: 'user' | 'admin', allowed: boolean }`
    (`id` = `${provider}:${subject}` — stable, never the email)
  - `QuotaSchema`: `{ dailyLimitMin: number | null, usedTodayMin, remainingTodayMin: number | null, resetsAt }` (`null` = unlimited)
  - `MeResponseSchema`: `{ user: User | null, quota?: Quota }`
- `ApiErrorCode` — add `UNAUTHENTICATED` (401), `NOT_ALLOWED` (403), `CSRF_REJECTED` (403),
  `QUOTA_EXCEEDED` (429), `RATE_LIMITED` (429), `AUTH_FAILED` (400/502 — callback problems).
- Unit tests for the schemas.

**Check:** `pnpm nx run shared:test` and `shared:typecheck` pass.

## Phase 2 — Sessions & security middleware (`apps/api`)

- **Sessions without a database:** encrypted + signed cookie via `iron-session`. Explain in the summary why not
  `express-session` + MemoryStore (lost on restart, warned against in prod) and what we give up
  (no server-side revocation before expiry → short TTL + "log everyone out" by rotating `SESSION_SECRET`).
- Session payload: `{ userId, provider, email, name, avatarUrl, role, allowed, issuedAt }` — **no provider tokens**
  (we don't call provider APIs after login, so we don't keep them).
- Cookie: `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`, max-age = `SESSION_TTL_HOURS`;
  name `__Host-vx_session` in production, `vx_session` in dev (the `__Host-` prefix requires `Secure`).
  Explain why `Lax` and not `Strict`: the provider's redirect back to `/api/auth/callback/*` is a cross-site
  top-level navigation and must carry the login-transaction cookie.
- `middleware/origin-check.ts` — **CSRF:** for `POST/PUT/PATCH/DELETE`, the `Origin` header (fallback `Referer`)
  must equal `APP_ORIGIN`, else 403 `CSRF_REJECTED`. Explain how this plus `SameSite=Lax` covers CSRF without tokens.
- `middleware/auth.ts` — `loadUser` (session → `req.user`), `requireAuth` (401), `requireAllowed` (403 `NOT_ALLOWED`),
  `requireAdmin` (403).
- `config/env.ts` — add: `APP_ORIGIN`, `SESSION_SECRET` (≥ 32 chars, required), `SESSION_TTL_HOURS` (default `168`),
  `AUTH_MODE`: `'oidc' | 'dev'` (default `'oidc'`), `TRUST_PROXY` (default `false`; M5 sets it for Caddy/Cloudflare),
  `ALLOWED_EMAILS`, `ALLOWED_EMAIL_DOMAINS`, `ADMIN_EMAILS` (comma lists, normalised to lowercase).
- **Dev login** (`AUTH_MODE=dev`): `POST /api/auth/dev-login { email, name }` creates a session without a provider —
  for local work and Playwright (M8). The server **refuses to start** with `AUTH_MODE=dev` when `NODE_ENV=production`.
- Update `.env.example` (generate-a-secret hint: `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`).
- Tests: cookie flags per environment; tampered cookie → anonymous; expired → anonymous; origin check
  (same origin passes, foreign/missing origin on POST fails, GET unaffected); dev mode refused in production.

**Check:** `pnpm nx run api:test` passes.

## Phase 3 — Identity providers & auth routes (`apps/api`)

```
src/auth/providers/types.ts      # interface AuthProvider { id; label; createAuthorizationUrl(tx); handleCallback(params, tx): Promise<Identity> }
                                 # Identity = { provider, subject, email, emailVerified, name, avatarUrl? }
src/auth/providers/google.ts     # OIDC via discovery (https://accounts.google.com)
src/auth/providers/microsoft.ts  # OIDC, tenant from MICROSOFT_TENANT (default 'common')
src/auth/providers/github.ts     # OAuth 2.0 (NOT OIDC: no id_token) → GET /user + /user/emails (verified primary)
src/auth/providers/index.ts      # enabled = providers whose client id + secret are set (+ 'dev' in dev mode)
src/auth/transaction.ts          # short-lived (10 min) encrypted cookie: state, nonce, PKCE verifier, provider, returnTo
src/auth/routes.ts
```

| Route                                          | Does                                                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /api/auth/providers`                      | enabled providers for the login page                                                                |
| `GET /api/auth/login/:provider?returnTo=/path` | new transaction (state, nonce, PKCE S256) → 302 to the provider                                     |
| `GET /api/auth/callback/:provider`             | check state, exchange code, verify id_token + nonce (OIDC) → identity → session → 302 to `returnTo` |
| `POST /api/auth/logout`                        | clears the session cookie → 204                                                                     |
| `GET /api/me`                                  | `MeResponse` (user or `null`, quota) — never 401, so the SPA can ask "who am I?"                    |

- **PKCE + state + nonce on every provider**, even confidential clients — explain what each one protects against.
- **Open-redirect protection:** `returnTo` must be a relative path starting with a single `/` (no `//`, no scheme);
  otherwise `/`.
- **Verified email only:** Google → `email_verified`; GitHub → `verified` on the primary email from `/user/emails`;
  Microsoft → **research and document** how verification is expressed (the `email` claim is not guaranteed to be
  verified for all account types; see Microsoft docs, e.g. the `xms_edov` optional claim). No verified email → `AUTH_FAILED`.
- **Microsoft multi-tenant (`common`) issuer:** the token issuer contains the real tenant id, so strict issuer
  validation needs handling — follow the `openid-client` docs. If it gets messy, support `consumers` / a single
  tenant first and record the limitation in ADR-0007.
- Role/allowed computed at login from `ADMIN_EMAILS`, `ALLOWED_EMAILS`, `ALLOWED_EMAIL_DOMAINS`
  (admins are always allowed). A non-allowed user **still gets a session** (`allowed: false`) so the UI can
  show who they are and how to request access.
- Callback errors (user denied consent, bad state, provider error) → redirect to `/login?error=<code>`, never a raw stack.
- Logging: login success/failure with provider and user id; **never** log codes, tokens or the full id_token.
- Tests: each adapter with mocked `openid-client` functions / mocked `fetch` for GitHub (no network);
  routes with a **fake AuthProvider**: login sets the transaction cookie and redirects; callback with wrong
  state → error redirect; success → session cookie + redirect to a safe `returnTo`; `//evil.com` → `/`;
  unverified email rejected; allowlist/role matrix; logout clears the cookie; `/api/me` for anonymous and signed-in.

**Check:** with `AUTH_MODE=dev`: dev-login → `GET /api/me` shows the user; logout → `user: null`.

## Phase 4 — Authorization & budget protection (`apps/api`)

- `/api/jobs*` → `requireAuth` + `requireAllowed`. Jobs get `ownerId = user.id` (the M3 placeholder);
  reading, streaming or cancelling someone else's job → **404 `JOB_NOT_FOUND`** (don't reveal it exists).
- **Quota** (`src/budget/quota.ts`): in-memory usage per `userId` + UTC day, in **minutes of audio**.
  - Reserve the probed duration when the job starts processing; refund if the job fails or is cancelled
    **before** the transcription call starts; no refund after (we've paid upstream).
  - Long recordings are transcribed in segments (ADR-0006): once the **first** segment's call has started,
    the whole duration stays charged — cancelling at segment 1 of 5 refunds nothing. Simple and predictable;
    record it in ADR-0008.
  - `DAILY_MINUTES_PER_USER` (default `30`; admins unlimited), `GLOBAL_DAILY_MINUTES` (default `180`) — the
    total cap across all users protects the budget even if the allowlist is wide.
  - **Two-stage check**, because `POST /api/jobs` answers 202 before the duration is known (ffprobe runs in the
    job; a MediaRecorder WebM has no duration until the server extracts it):
    1. **Pre-check on `POST /api/jobs`** (before multer reads the upload): no minutes left for the user or
       globally → 429 `QUOTA_EXCEEDED`, nothing uploaded.
    2. **Reservation in the job**, once the duration is known: not enough minutes for this recording →
       the job ends `failed` with `QUOTA_EXCEEDED` in its snapshot, **before** any upstream call.
  - Quota resets at 00:00 UTC.
  - Usage is lost on restart for now — **M6 rebuilds it from the audit log** (note in Follow-ups).
- **Rate limiting** (`express-rate-limit`): auth routes per IP (e.g. 20 / 15 min); job creation per user
  (e.g. 10 / hour); general API per IP. Responses in the `ApiError` shape (`RATE_LIMITED`).
  `app.set('trust proxy', TRUST_PROXY)` — explain why the client IP is wrong behind a proxy without it.
- `GET /api/me` includes the quota.
- Tests (fake providers, fake timers): another user's job → 404 for GET/events/DELETE/summary; quota
  reserve/refund matrix (incl. cancel after the first segment → no refund); pre-check 429 with nothing
  uploaded; recording longer than the remaining minutes → job `failed` with `QUOTA_EXCEEDED`, no upstream call;
  admin unlimited; global cap blocks everyone; UTC day rollover; rate limit returns 429 in `ApiError` shape.

**Check:** `pnpm nx run api:test` passes; with dev login, a third job over a small test quota returns 429.

## Phase 5 — Runtime config: configurable duration limit (`shared`, `apps/api`, `apps/web`)

Today the 60-minute limit is the shared constant `MAX_MEDIA_DURATION_SEC`, used by the server (probe check,
extraction cap) **and** the browser (duration check on file choice, extraction cap `MAX + 2`, error messages).
A server-only env var isn't enough — the browser must learn the effective limit from the server.

- `packages/shared`: `ConfigResponseSchema` `{ maxMediaDurationSec }` (room for more limits later). The shared
  constant stays as the **hard upper bound**: `MAX_TRANSCRIPTION_BYTES` is sized so 60 min of our mp3 fits.
- `apps/api`: env `MAX_MEDIA_DURATION_SEC` (optional, `1 … 3600`, default `3600` — can only lower the limit);
  passed into `prepareAudio` and the error message instead of the constant. `GET /api/config` → `ConfigResponse`,
  public (the login page doesn't need it, but there is nothing secret in it).
- `apps/web`: `useConfigQuery()` (TanStack Query, `staleTime: Infinity`); the duration check, the extraction cap
  and the `MEDIA_TOO_LONG` / duration messages use the server value. While the config is loading the form
  can't be submitted; if it fails, fall back to the shared constant (the server still enforces its limit).
- Tests: env bounds; `GET /api/config` shape; server refuses a recording over a lowered limit; web uses the
  limit from the API in the check and the message.

**Check:** `MAX_MEDIA_DURATION_SEC=60` in `.env` → a 2-minute file is refused in the browser right after
choosing it, with "1 minute" in the message; without the variable, behaviour is as in M3.

## Phase 6 — Web: sign-in, guards, user menu (`apps/web`)

- `api/auth.ts` — `useMeQuery()` (`/api/me`, the single source of "who am I"), `useProvidersQuery()`, `useLogoutMutation()`.
- `pages/LoginPage.tsx` — a button per enabled provider. Sign-in is a **full-page navigation**
  (`window.location.assign('/api/auth/login/google?returnTo=…')`), not `fetch` — explain why.
  Shows a friendly message for `?error=` codes. In dev mode: a small dev-login form.
- **Route guard:** protected routes (the transcribe page) redirect anonymous users to `/login?returnTo=<current>`;
  signed-in but not allowed → `pages/NotAllowedPage.tsx` (shows their email + how to request access).
  Implement with React Router (loader or a `<RequireAuth>` layout route — pick one and explain).
- Header: avatar/name, quota "Today: 8 of 30 min left" (hidden for admins), logout.
- `api/client.ts` — any **401** invalidates the `me` query (the guard then redirects); add the `Origin`-safe
  defaults (same-origin requests already send `Origin`; nothing to add for CSRF — explain).
- `errorMessages.ts` — new codes (`QUOTA_EXCEEDED` shows when the quota resets, `RATE_LIMITED`, `NOT_ALLOWED`).
- `EventSource` and the XHR upload work unchanged (same-origin cookie) — confirm in the summary.
- Tests (RTL, mocked fetch): anonymous → redirected to login with `returnTo`; not allowed → NotAllowed page;
  provider buttons from the API; logout clears the user; 401 during a job → back to login; quota line rendering.

**Check:** with `AUTH_MODE=dev`: full flow — login → transcribe → logout; a non-allowed email sees NotAllowed.

## Phase 7 — Real providers + docs

- **Developer registers the OAuth apps** (Claude Code writes the step-by-step guide to `docs/auth-setup.md` first):
  - **GitHub** — Settings → Developer settings → OAuth Apps; callback `http://localhost:5173/api/auth/callback/github`
  - **Google** — Google Cloud Console: OAuth consent screen (External, Testing, add yourself as a test user) →
    Credentials → OAuth client ID (Web); redirect URI `http://localhost:5173/api/auth/callback/google`
  - **Microsoft** — Entra admin center → App registrations; account types per `MICROSOFT_TENANT`;
    redirect URI (Web) `http://localhost:5173/api/auth/callback/microsoft`. May require a free Azure/Entra tenant;
    if blocked, leave Microsoft disabled — providers are optional and env-driven.
  - Callbacks go through the Vite proxy, so the browser sees one origin in dev exactly like in prod.
- **Manual check:** sign in with each configured provider; an email outside the allowlist sees NotAllowed;
  admin has no quota line; a real job counts minutes; logout; sign-in returns to the page you came from.
- `README.md` — auth overview, env table (incl. `MAX_MEDIA_DURATION_SEC`, `GET /api/config`), link to
  `docs/auth-setup.md`, dev-login mode. **Rewrite the curl examples** (`POST /api/jobs`, SSE `events`,
  `POST …/summary`): they now need a session cookie (dev-login with `-c`/`-b` cookie jar) and, for `POST`/`DELETE`,
  an `Origin: http://localhost:5173` header.
- `docs/adr/0007-bff-oidc-cookie-sessions.md` — BFF vs tokens in the SPA; OIDC vs plain OAuth (GitHub);
  encrypted cookie sessions vs server store; CSRF via SameSite + Origin; trade-offs (no instant revocation).
- `docs/adr/0008-budget-protection.md` — allowlist, per-user quota by audio minutes, global cap, rate limits,
  two-stage check (pre-check on POST, reservation after probe), reserve/refund rule incl. segments,
  in-memory until M6.
- Mark M4 as done in the README roadmap.

---

## Definition of Done

- [ ] Sign-in works with every configured provider — **not checked with the real services**:
      Google/Microsoft by tests only, GitHub fails on the callback's `iss` (RFC 9207); replaced by
      a central IdP in M4b (see Follow-ups)
- [x] Tokens never reach the browser
- [x] PKCE + state (+ nonce for OIDC) on every login; `returnTo` cannot redirect off-site
- [x] Only verified emails; allowlist + admin roles work; non-allowed users see a clear page
- [x] Jobs are private to their owner; quota and global cap are enforced before any upstream call
- [x] CSRF (Origin + SameSite) and rate limits in place, errors in the `ApiError` shape
- [x] Dev-login mode works locally and is impossible in production
- [x] The duration limit is configurable via `MAX_MEDIA_DURATION_SEC` and the browser uses the server's value
- [ ] Fakes everywhere in tests; CI green; no tokens/codes/secrets in logs — CI to confirm on the PR
- [x] `docs/auth-setup.md`, README (incl. curl examples), ADR-0007 and ADR-0008 in place

## Out of scope for M4

Deployment and production callback URLs (M5), audit log and admin page (M6), public demo mode and UI polish (M7),
Playwright (M8), account linking across providers, MFA, user management UI, a budget for summary calls
(`POST /api/jobs/:id/summary` gets auth + ownership, but no quota of its own — single user for now).

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- M5: production callback URLs, `TRUST_PROXY` for Caddy + Cloudflare, `__Host-` cookie over HTTPS.
- M6: rebuild today's quota usage from the audit log on startup.
- Phase 2 (done): the session payload is `{ user: User, issuedAt }` rather than flat fields — one
  `UserSchema` parse on every read, with its invariants (id prefix = provider, admin ⇒ allowed).
- Phase 2 (done, beyond the spec): `redact` for `cookie` / `set-cookie` / `authorization` in the pino
  logger — pino-http logged the sealed session cookie, a bearer credential (M0 follow-up). **[template]**
- Phase 2 (done, beyond the spec): `jsonBody()` maps body-parser errors to 400/413 `BAD_REQUEST`
  instead of a 500. **[template]**
- Phase 3 (decided, done): role/allowed are **recomputed from the current lists in `loadUser` on
  every request** — removing someone from the allowlist takes effect on the next restart, not when
  their session expires. The cookie still carries them (the `User` shape), but they aren't trusted.
- Phase 3 (done, beyond the spec): the pino-http request line drops the query of `/api/auth/*`
  (`url`, `query`, `Location`) — it carried the one-time `code`, `state` and `nonce`. **[template]**
- Phase 3: Microsoft email verification = `xms_edov: true` only (Microsoft documents `email` as
  "not guaranteed to be correct"; nOAuth). Needs the optional claims `email` + `xms_edov` in the app
  registration. **Check in the Phase 7 real run** whether personal Microsoft accounts get
  `xms_edov`; if not, decide (e.g. trust the consumer tenant `9188040d-…` explicitly) and record it.
- Phase 3: one sign-in transaction per browser — starting a second sign-in in another tab makes the
  first one fail with `AUTH_FAILED` (its state no longer matches). Acceptable; noted for the ADR.
- Phase 5 (done): `describeDurationLimit` in shared — one wording for the server's 413 message and
  the browser's ("1 minute", "60 minutes", "90 seconds" for a limit that isn't whole minutes).
  The web form's schema is built per limit (`createTranscribeFormSchema(maxDurationSec)`, memoized
  resolver; react-hook-form reads the latest `resolver` on every render) and re-validates a chosen
  file when the limit arrives. Config load failure → the shared hard limit (the server still
  enforces its own).
- Phase 5: main web chunk 501.4 → 508.9 kB (Vite's 500 kB warning was already there in M3) —
  code splitting is a follow-up for M7/M8, not now. **[template]**
- Phase 4 (decided): the global daily cap applies to admins too (admins only skip the personal
  limit) — it is the budget's hard ceiling. Record in ADR-0008.
- Phase 4: without ffmpeg (small audio sent as is) the server can't read the length; it is
  estimated from the size at our extraction bitrate (48 kbps, exact for the browser path), capped
  at 60 min. Production always has ffmpeg (Docker, M5).
- Phase 4: early rejections before the body is read (429 pre-check, 503 full queue) close the
  connection while a large upload is still being sent — a browser may report a network error
  instead of the JSON. **Phase 6:** the web checks `quota.remainingTodayMin` from `/api/me` before
  extracting/uploading and refuses in the UI; the server check stays the one that counts.
- Phase 4: `POST /api/jobs/:id/summary` is behind the same auth + ownership, no quota of its own
  (out of scope; after all milestones, see CONTEXT).
- Phase 4: the job log line now has `ownerId` (needed by the M6 audit log).
- Phase 3: discovery is lazy (first sign-in) and retried after a failure; the server starts even if
  a provider is down. A provider with half its credentials set fails the env check at startup.
- Phase 6 (decided): the route guard is a **`<RequireAuth>` layout route**, not a loader. It renders
  from the `me` query, so it also reacts after navigation: a 401 invalidates `me`, the refetch says
  "nobody", the guard redirects. A loader runs only on navigation and would need a manual
  `router.revalidate()` for that. Cost: a short "Loading…" on the very first render.
- Phase 6 (decided, deviation): "any 401 invalidates `me`" lives in the QueryClient's
  `QueryCache`/`MutationCache` `onError` (`app/query-client.ts`), not in `api/client.ts` — `apiFetch`
  stays free of React Query, and the XHR upload goes through the same path. Also on
  `NOT_ALLOWED` (removed from the allowlist) and `QUOTA_EXCEEDED` (stale quota). **[template]**
- Phase 6 (deviation): provider buttons are plain `<a href="/api/auth/login/…">` links instead of
  `window.location.assign` — the same full page load, works without JS and with "open in new tab".
- Phase 6 (done): the browser's quota pre-check reads the recording's length (the same metadata
  probe as the duration check) and refuses it when it is longer than the minutes left (+ 6 s for
  the server's rounding to 0.1 min); an unknown length is refused only at 0 min left. The `me`
  query is refetched after every finished job, so the header's quota stays current.
- Phase 6: the `returnTo` rule exists twice (api `safeReturnTo` with a URL parse, web a simpler
  copy) — shared has no `URL` type (no DOM/Node lib). Could move once shared gets a lib for it.
- Phase 6: signing out while a job runs leaves the job running on the server (the stream is closed).
  Fine for one user; M7 could cancel it or warn first.
- Phase 6: main web chunk 508.9 → 519.1 kB (see the Phase 5 note on code splitting).
- Phase 7 (docs done): `docs/auth-setup.md`, ADR-0007, ADR-0008, README (features, Sign-in
  section, auth routes in the API table, curl examples with a cookie jar + `Origin`, env table).
  The README curl examples were run against a live API (fake providers, dev login).
  **Roadmap tick for M4 waits for the real run** — a separate `docs: mark M4 as done` commit, as
  for M2/M3.
- **M4 closed without a manual check of the real providers** (developer's decision, 2026-11-06).
  Google and Microsoft are verified by automated tests only (mocked `openid-client`, no network).
  A real **GitHub sign-in fails** because of the `iss` parameter on the callback (RFC 9207,
  authorization server issuer identification). **Not fixed:** in **M4b** the direct providers are
  replaced by a central IdP (Auth0). Noted in `docs/auth-setup.md`. The Microsoft `xms_edov`
  question for personal accounts (Phase 3 note) is moot for the same reason.
- Phase 7: Google's console moved to "Google Auth Platform" (Branding / Audience / Clients) — the
  guide follows the new names. GitHub OAuth apps have one callback URL → production needs a
  second app (M5). Entra client secrets expire (6–24 months) — M5 runbook item.
