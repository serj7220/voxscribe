# VoxScribe

[![CI](https://github.com/serj7220/voxscribe/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/serj7220/voxscribe/actions/workflows/ci.yml)

Upload a video or audio file — get a transcript, a translation or a summary in any language.

**Live:** [voxscribe.bytlab.org](https://voxscribe.bytlab.org) — the [demo](https://voxscribe.bytlab.org/demo)
needs no account; processing your own files is by invitation.

> **Status: 🚧 work in progress.** Audio and video up to 60 minutes work end to end, as background
> jobs with live progress, behind sign-in (one central identity provider) with daily quotas, a usage
> audit log with an admin page, a public demo and a local history, and every merge to `main` deploys
> itself — see the [roadmap](#roadmap).

![A recording translated into Spanish: choose the file and the mode, follow the stages, read the result](docs/images/flow.gif)

## Features

- **A landing page and a public demo** (`/demo`): real results of the real pipeline on public-domain
  recordings, shown without signing in and without any API call
- Upload an audio file (mp3, wav, m4a, webm, ogg, flac) or a video (mp4, mov, webm, mkv) — up to
  500 MB and 60 minutes, by drag and drop or the file button, with a preview of its name, size and
  length before anything is sent — and choose what you need:

  | Mode            | Result                                                        | AI calls                     |
  | --------------- | ------------------------------------------------------------- | ---------------------------- |
  | **Transcript**  | The text in the spoken language                               | OpenAI `gpt-4o-transcribe`   |
  | **Translation** | The full text in the target language                          | + Claude, one call per chunk |
  | **Summary**     | A 1–2 sentence gist and 3–7 key points in the target language | + Claude, one call           |

- **Summarize a finished result**: a transcript or a translation can be summarized afterwards with
  one click — one Claude call over the transcript the server already has, no new upload. A
  transcript is summarized in its own language, a translation in the target language.
- Languages: English, Russian, Ukrainian, Spanish, German, French, Polish. The spoken language can be
  picked explicitly (passed to the speech model for better accuracy) or detected automatically.
- **Audio is extracted in the browser** (ffmpeg.wasm, lazy-loaded and self-hosted): a long video
  becomes a few MB of mp3 before it is uploaded. If the browser can't do it, the server's ffmpeg does
  ([ADR-0005](docs/adr/0005-audio-extraction-in-browser.md))
- **Background jobs with live progress**: every stage — extracting, uploading, transcribing,
  translating chunk by chunk — is streamed to the browser over Server-Sent Events, and a job can be
  cancelled at any moment ([ADR-0004](docs/adr/0004-async-jobs-and-sse.md))
- Recordings over 60 minutes are rejected before any paid call; longer than 10 minutes are split
  into segments on the server and transcribed in order, each with the end of the previous one as
  context ([ADR-0006](docs/adr/0006-transcription-segments.md))
- Long transcripts are translated in chunks, in parallel, and joined back in order
  ([ADR-0003](docs/adr/0003-llm-step-chunking-and-prompts.md))
- **Sign-in with one central identity provider** — Auth0's hosted page with "Continue with Google"
  and email + password (sign-up and email verification included); VoxScribe never sees a password.
  The server talks to it through **one generic OpenID Connect adapter**, so swapping the IdP is an
  env change ([ADR-0009](docs/adr/0009-central-idp-auth0.md)). Authentication lives in the IdP,
  authorization in VoxScribe: only verified emails, an email allowlist and an admin role. Sign-out
  ends the IdP session too
- **A backend-for-frontend**: the server runs the OpenID Connect flow (PKCE, state, nonce) and the
  browser only gets an httpOnly session cookie — no tokens in JavaScript
  ([ADR-0007](docs/adr/0007-bff-oidc-cookie-sessions.md)). Locally, a dev login works without any IdP
- **Budget protection**: a daily quota per user in minutes of audio, a server-wide daily cap, rate
  limits, and every check runs before a paid call. Each job is private to its owner
  ([ADR-0008](docs/adr/0008-budget-protection.md))
- **Usage audit log**: one JSON line per finished job, summary call and access change — who, when,
  minutes, models, tokens, estimated cost, outcome; never file names, transcripts or results. It
  lives on a persistent volume, and today's quota is rebuilt from it on start, so a deploy doesn't
  reset anyone's minutes ([ADR-0011](docs/adr/0011-audit-log-jsonl.md))
- **Admin page** (`/admin`, admins only, loaded on demand): today's and this month's jobs, minutes
  and estimated cost, the global cap, usage per user, recent jobs with filters, and the allowlist —
  emails added or removed there apply on the user's next request, without a restart
- **Request access**: a signed-in user without access can ask for it with a short note; admins approve
  or dismiss it on the admin page, and the user is let in on the next request
- **Local history and downloads**: the last 20 results stay in this browser only (IndexedDB), never
  on the server and without file names; every text downloads as `.txt` or `.md`
  ([ADR-0012](docs/adr/0012-local-history-indexeddb.md))
- **Accessible and responsive**: light and dark theme (follows the system, no flash on load),
  axe-checked pages, a keyboard-only flow with a skip link, WCAG AA contrast checked in tests, and a
  layout that works at 360 px
- **Privacy notice and terms** (`/privacy`, `/terms`) in plain words, and every UI string in one
  typed message catalogue, ready for a second language

- One zod schema from `@voxscribe/shared` validates the options in the browser form and in the API;
  every job event is validated with the shared schema on both sides
- Friendly error messages for unsupported or too large files, invalid options, provider failures
  and timeouts
- Fake providers: the app runs locally without API keys and without network

## Screenshots

| Landing page                                      | A job in progress                                      |
| ------------------------------------------------- | ------------------------------------------------------ |
| ![Landing page](docs/images/landing.png)          | ![A translation in progress](docs/images/progress.png) |
| **The result**                                    | **Admin page** (sample data)                           |
| ![A finished translation](docs/images/result.png) | ![The admin page](docs/images/admin.png)               |

How they were made: [`docs/images/README.md`](docs/images/README.md).

## Tech stack

| Area     | Choice                                                                                  |
| -------- | --------------------------------------------------------------------------------------- |
| Monorepo | pnpm workspaces, Nx (task runner and cache)                                             |
| Language | TypeScript (strict) everywhere, ESM                                                     |
| Web      | React 19, Vite, React Router, TanStack Query, react-hook-form, Tailwind CSS v4          |
| API      | Node.js 24, Express 5, pino, tsdown                                                     |
| Contract | zod schemas in `@voxscribe/shared`, validated on both sides of every call               |
| Testing  | Vitest, React Testing Library, user-event, axe-core, supertest                          |
| Quality  | ESLint (typescript-eslint, type-aware), Prettier, husky + lint-staged, commitlint       |
| CI       | GitHub Actions                                                                          |
| Hosting  | Docker Compose on a Hetzner server, Caddy, a Cloudflare Tunnel, deploy on merge         |
| Media    | ffmpeg.wasm (single-threaded core) in the browser, ffmpeg on the server                 |
| Progress | Server-Sent Events, in-memory job queue                                                 |
| AI       | OpenAI `gpt-4o-transcribe` for speech-to-text, Claude API for translation and summaries |
| Auth     | `openid-client` (OIDC / OAuth 2.0), `iron-session` cookies, `express-rate-limit`        |

Prompts for translation and summaries are versioned TypeScript modules in
[`apps/api/src/prompts`](apps/api/src/prompts); the transcript is always wrapped in tags and treated
as data, never as instructions.

## Monorepo layout

```
apps/
  web/        @voxscribe/web    — React SPA (Vite)
  api/        @voxscribe/api    — Express BFF: health, jobs, auth, AI providers
packages/
  shared/     @voxscribe/shared — zod schemas + inferred types: the API contract
docs/
  adr/        Architecture Decision Records
  milestones/ Milestone specs
  deploy/     Server setup and the production runbook
  images/     README screenshots and how they were made
  auth0-setup.md  Setting up the Auth0 tenant and application for sign-in
deploy/       Production compose stack, env template, deploy script
```

The web app and the API are served from one origin: the SPA calls `/api/*`. In development, Vite
proxies `/api` to the API on port 3000. Architecture decisions are recorded in [`docs/adr`](docs/adr).

## Getting started

### Prerequisites

- **Node.js 24** (see [`.nvmrc`](.nvmrc))
- **pnpm** via Corepack — the version is pinned in `package.json` (`packageManager`):

  ```sh
  corepack enable
  ```

- **ffmpeg** (optional, for the server-side fallback and its integration test). Without it the API
  still starts and handles audio up to 25 MB; videos are then processed only in the browser.

  ```sh
  winget install --id Gyan.FFmpeg      # Windows — then open a new terminal
  sudo apt-get install -y ffmpeg       # Debian/Ubuntu
  brew install ffmpeg                  # macOS
  ```

  `ffmpeg -version` and `ffprobe -version` must work, or set `FFMPEG_PATH` / `FFPROBE_PATH`.

Works on Windows (PowerShell), macOS and Linux — all scripts are cross-platform.

### Install and run

```sh
pnpm install

# Copy the environment template (PowerShell: Copy-Item .env.example .env)
cp .env.example .env

pnpm dev
```

Before the first run, fill in two things in `.env`:

- `SESSION_SECRET` — at least 32 characters:
  `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`
- `ALLOWED_EMAILS` (or `ADMIN_EMAILS`) — your email. With empty lists nobody may use the app.

Open http://localhost:5173 and sign in. Out of the box `AUTH_MODE=dev` offers a **dev login**:
any email and name, no provider — the allowlist and the admin rules still apply, so the "no
access" page and the admin role can be tried with other emails. Real sign-in: see
[Sign-in](#sign-in). Then pick an audio or video file, a mode and the languages, and submit. The
API itself runs on http://localhost:3000.

Out of the box `.env` uses **fake** providers for both steps: no API keys, no network, no cost.
The fake transcript describes the uploaded file and the language it was asked for; the fake
translation or summary is `[fake] ` followed by the prompt that would have been sent to Claude.
Automated tests and CI use the same fakes. Set `FAKE_DELAY_MS=2000` to slow the fakes down and watch
the stages go by; open http://localhost:5173/transcribe?extraction=server (development only) to skip browser
extraction and try the server fallback.

### Real AI providers

Each step is switched separately in `.env` (restart `pnpm dev` afterwards):

```sh
# Speech-to-text with OpenAI
TRANSCRIPTION_PROVIDER=openai
OPENAI_API_KEY=sk-...

# Translation and summary with Claude
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
```

Transcript mode never calls the LLM, so `TRANSCRIPTION_PROVIDER=openai` with `LLM_PROVIDER=fake` is
a cheap way to try real transcription. Keys stay on the server — the browser only talks to `/api`.
If a real provider is selected without its key, the API refuses to start and names the missing
variable. Why providers sit behind an interface:
[ADR-0002](docs/adr/0002-ai-providers-behind-interfaces.md).

### Sign-in

Real sign-in goes through **Auth0 Universal Login**: "Sign in" and "Create account" on our login
page lead to Auth0's page (Google or email + password) and back. Setting up a development tenant
and application, step by step: [`docs/auth0-setup.md`](docs/auth0-setup.md). Then in `.env`:

```sh
OIDC_ISSUER=https://<your tenant>.eu.auth0.com/   # the issuer, with the trailing slash
OIDC_CLIENT_ID=…
OIDC_CLIENT_SECRET=…
```

All three or none; without them only the dev login works. The callback URL to register is
`<APP_ORIGIN>/api/auth/callback/oidc`, the logout URL `<APP_ORIGIN>/login` — in development
`http://localhost:5173/…`, through the Vite proxy, so the browser sees one origin as in
production. `AUTH_MODE=dev` is refused when `NODE_ENV=production`.

- An **unverified email** (a new email + password account before its confirmation link) gets no
  session — the login page says what to do.
- **Sign out** ends our session and Auth0's, so the next sign-in asks for the account again.
- Google and email + password with the same email are two Auth0 accounts, but share **one daily
  quota** (it is keyed by the verified email).

Who may do what:

- **Allowed** users (`ALLOWED_EMAILS`, `ALLOWED_EMAIL_DOMAINS`, or added by an admin at runtime)
  get `DAILY_MINUTES_PER_USER` minutes of audio per UTC day; the header shows what's left.
- **Admins** (`ADMIN_EMAILS` only — never from the app) are always allowed and have no personal
  limit. They add and remove allowed emails without a restart (`/api/admin/access`, kept in
  `${DATA_DIR}/access.json`); access is checked on every request, so a change applies to the
  user's next request. Emails from the config can be changed only in the config.
- `GLOBAL_DAILY_MINUTES` caps everyone together, admins included.
- Everyone else can sign in but sees "No access yet" with the email they used, and can **request
  access** with a short note (one pending request per email, 3 a day). Admins approve or dismiss it
  on the admin page (kept in `${DATA_DIR}/access-requests.json`); an approved user gets in on the
  next request, without signing in again.

Usage is counted in memory and rebuilt from the audit log on start, so a restart or a deploy
keeps today's minutes.

### API

| Method & path                      | Does                                                                                | Success               |
| ---------------------------------- | ----------------------------------------------------------------------------------- | --------------------- |
| `GET /api/health`                  | Liveness and version                                                                | `200`                 |
| `GET /api/config`                  | Limits and audit retention (`maxMediaDurationSec`, `auditRetentionMonths`)          | `200 ConfigResponse`  |
| `GET /api/me`                      | Who is signed in (`user: null` if nobody) and today's quota                         | `200 MeResponse`      |
| `GET /api/auth/providers`          | The sign-in options this server has                                                 | `200`                 |
| `GET /api/auth/login/:provider`    | Start a sign-in (`?returnTo=/path`, `?intent=signup`) — a browser navigation        | `302` to the provider |
| `GET /api/auth/callback/:provider` | The provider's redirect back; sets the session cookie (not for an unverified email) | `302` to `returnTo`   |
| `POST /api/auth/logout`            | Clear the session; `redirectTo` = the IdP's logout page or `/login`                 | `200 { redirectTo }`  |
| `POST /api/auth/dev-login`         | `{ email, name }` → a session without a provider (dev only)                         | `200 MeResponse`      |
| `POST /api/jobs`                   | Upload a file (audio or video, ≤ 95 MB) and start a job                             | `202 { jobId }`       |
| `GET /api/jobs/:id`                | Current state of the job (`JobSnapshot`)                                            | `200`                 |
| `GET /api/jobs/:id/events`         | Live events: `snapshot` first, then stages, then the result                         | `text/event-stream`   |
| `DELETE /api/jobs/:id`             | Cancel the job (a finished job stays as it is)                                      | `204`                 |
| `POST /api/jobs/:id/summary`       | Summarize a finished transcript or translation (no body)                            | `200 SummaryResponse` |
| `GET /api/admin/access`            | Allowed emails (config and admin-added), domains, admins — admins only              | `200 AccessList`      |
| `POST /api/admin/access`           | `{ email }` → allow it (`200` if already added, `409` if it is in the config)       | `201 AccessEntry`     |
| `DELETE /api/admin/access/:email`  | Revoke an admin-added email (`409` if it is in the config)                          | `204`                 |
| `GET /api/admin/summary`           | Today and this month: jobs, minutes, estimated cost; global cap; audit log problems | `200 AdminSummary`    |
| `GET /api/admin/users?month=`      | Usage per email in a month (default: this one), most minutes first                  | `200`                 |
| `GET /api/admin/jobs`              | Job records, newest first; `from`, `to`, `email`, `status`, `cursor`, `limit` ≤ 100 | `200 AdminJobsPage`   |

Access requests (signed in; the admin routes for admins only):

| Route                                            | What it does                                                |
| ------------------------------------------------ | ----------------------------------------------------------- |
| `GET /api/access-requests/mine`                  | The user's pending request, or `null`                       |
| `POST /api/access-requests`                      | `{ note? }` → `201`; `200` if one is pending already        |
| `GET /api/admin/access-requests`                 | Pending requests, oldest first                              |
| `POST /api/admin/access-requests/:email/approve` | Allow the email and close the request (`404` if it is gone) |
| `DELETE /api/admin/access-requests/:email`       | Dismiss the request (`204`, also when it was gone)          |

The `/api/jobs*` routes need a session of an allowed user (`401 UNAUTHENTICATED`,
`403 NOT_ALLOWED`), and a job is visible only to its owner — anyone else gets `404`. Every
`POST` / `DELETE` must come from the app's own origin: the server compares `Origin` with
`APP_ORIGIN` (`403 CSRF_REJECTED`), on top of the `SameSite=Lax` cookie. A browser sends
`Origin` by itself; curl needs it spelled out.

`POST /api/jobs` takes multipart form data: `file`, plus the optional text fields `sourceLang` (a
language code or `auto`, default `auto`), `mode` (`transcript` | `translation` | `summary`, default
`transcript`) and `targetLang` (required for `translation` and `summary`). Video and audio over
25 MB are converted by the server's ffmpeg; the web app converts them in the browser first.
Recordings longer than `TRANSCRIBE_SEGMENT_SEC` (10 minutes) are split into segments on the server
and transcribed one after another — the stream then reports `progress` events for `transcribing`
([ADR-0006](docs/adr/0006-transcription-segments.md)).

With curl (POSIX shell; on Windows use Git Bash or `curl.exe` with the quotes escaped), sign in
with the dev login into a cookie jar first:

```sh
APP=http://localhost:5173
curl -c jar.txt -H "Origin: $APP" -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","name":"You"}' $APP/api/auth/dev-login
# → {"user":{"id":"dev:you@example.com",…,"allowed":true}}

curl -b jar.txt -H "Origin: $APP" \
  -F "file=@talk.mp3" -F "mode=summary" -F "targetLang=ru" $APP/api/jobs
# → {"jobId":"…"}
curl -b jar.txt -N $APP/api/jobs/<jobId>/events
# data: {"type":"snapshot","job":{…}}
# data: {"type":"stage","stage":"transcribing"}
# data: {"type":"stage","stage":"summarizing"}
# data: {"type":"completed","result":{…}}
```

`POST /api/jobs/:id/summary` has no body: the server summarizes the transcript it keeps in the
job's result — in the source language for a transcript (`auto` → the language of the recording),
in the target language for a translation. The summary is kept with the job until it expires, so
asking again answers at once without a new Claude call. `409 SUMMARY_NOT_AVAILABLE` while the job
is running or when its result already is a summary; `404 JOB_NOT_FOUND` after it has expired.

```sh
curl -b jar.txt -H "Origin: $APP" -X POST $APP/api/jobs/<jobId>/summary
# → {"lang":"ru","summary":"…","model":"claude-sonnet-5","usage":{…},"processingMs":…}
```

Errors use one shape, `{ error: { code, message, requestId } }`. Problems with the request (invalid
options, unsupported type, too large, server busy, no minutes left — `429 QUOTA_EXCEEDED`, too
many requests — `429 RATE_LIMITED`) are answered before a job is created
(`VALIDATION_ERROR` comes with a `details` list of `{ field, message }`). Problems found during
processing (`MEDIA_TOO_LONG`, `QUOTA_EXCEEDED` when the recording is longer than the minutes
left, `EXTRACTION_FAILED`, `MEDIA_REJECTED` when the transcription provider refuses the audio,
other provider errors) end the job with a `failed` event carrying the same error object.

### Environment variables

Read by the API from the root `.env` and validated at startup (the process exits on invalid values).

| Variable                     | Default                 | Description                                                               |
| ---------------------------- | ----------------------- | ------------------------------------------------------------------------- |
| `PORT`                       | `3000`                  | API port                                                                  |
| `LOG_LEVEL`                  | `info`                  | pino level: `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`  |
| `NODE_ENV`                   | `development`           | `production`: JSON logs, and refuses dev login, `fake` providers, no OIDC |
| `GIT_SHA`                    | —                       | Commit the image was built from, shown by `GET /api/health`               |
| `SHUTDOWN_GRACE_MS`          | `60000`                 | On SIGTERM, running jobs may finish this long; then `SERVER_RESTARTING`   |
| `APP_ORIGIN`                 | `http://localhost:5173` | The browser's origin: CSRF check and callback URLs (https in production)  |
| `SESSION_SECRET`             | —                       | Required, ≥ 32 characters; encrypts the session cookie                    |
| `SESSION_TTL_HOURS`          | `168`                   | Session lifetime                                                          |
| `AUTH_MODE`                  | `oidc`                  | `dev` adds the dev login; refused in production                           |
| `ALLOWED_EMAILS`             | —                       | Comma list of allowed emails (empty = nobody)                             |
| `ALLOWED_EMAIL_DOMAINS`      | —                       | Comma list of allowed domains (exact match)                               |
| `ADMIN_EMAILS`               | —                       | Comma list of admins: always allowed, no personal limit                   |
| `OIDC_ISSUER`                | —                       | The IdP's issuer (`https://`, not its `/.well-known/` URL)                |
| `OIDC_CLIENT_ID` / `_SECRET` | —                       | The IdP application; all three `OIDC_*` set or none                       |
| `OIDC_PROVIDER_LABEL`        | `Auth0`                 | Sign-in button text                                                       |
| `DAILY_MINUTES_PER_USER`     | `30`                    | Minutes of audio per user per UTC day (0 = admins only)                   |
| `GLOBAL_DAILY_MINUTES`       | `180`                   | Minutes of audio per UTC day for everyone together, admins included       |
| `TRUST_PROXY`                | `false`                 | Express `trust proxy` (`1` behind Caddy); logged as `clientIp`            |
| `MAX_MEDIA_DURATION_SEC`     | `3600`                  | Longest recording (1–3600 s); the browser reads it from `GET /api/config` |
| `TRANSCRIPTION_PROVIDER`     | `openai`\*\*            | `openai` or `fake`                                                        |
| `OPENAI_API_KEY`             | —                       | Required when `TRANSCRIPTION_PROVIDER=openai`                             |
| `OPENAI_TRANSCRIBE_MODEL`    | `gpt-4o-transcribe`     | OpenAI speech-to-text model                                               |
| `TRANSCRIBE_TIMEOUT_MS`      | `120000`                | Timeout of one transcription call; the job fails with `UPSTREAM_TIMEOUT`  |
| `TRANSCRIBE_SEGMENT_SEC`     | `600`                   | Longer audio is split into segments of at most this length (max 1380)     |
| `LLM_PROVIDER`               | `anthropic`\*\*         | `anthropic` or `fake`                                                     |
| `ANTHROPIC_API_KEY`          | —                       | Required when `LLM_PROVIDER=anthropic`                                    |
| `ANTHROPIC_MODEL`            | `claude-sonnet-5`       | Claude model for translation and summaries                                |
| `LLM_TIMEOUT_MS`             | `120000`                | Timeout of one LLM call                                                   |
| `LLM_MAX_OUTPUT_TOKENS`      | `8000`                  | Output cap per LLM call; hitting it is an error, not a truncated result   |
| `TRANSLATION_CHUNK_CHARS`    | `12000`                 | Max characters of transcript per translation call                         |
| `TRANSLATION_CONCURRENCY`    | `3`                     | Translation calls running in parallel (1–10)                              |
| `FFMPEG_PATH`                | `ffmpeg`                | ffmpeg binary (a name on PATH or a full path)                             |
| `FFPROBE_PATH`               | `ffprobe`               | ffprobe binary                                                            |
| `TEMP_DIR`                   | OS temp dir             | Parent of the per-job temp dirs (`<TEMP_DIR>/voxscribe/<uuid>`)           |
| `DATA_DIR`                   | `./data`                | Persistent state: audit log + `access*.json` (`/data` in prod)            |
| `AUDIT_DIR`                  | `<DATA_DIR>/audit`      | Monthly audit files `audit-YYYY-MM.jsonl`                                 |
| `AUDIT_RETENTION_MONTHS`     | `12`                    | Audit files of months that ended longer ago are deleted (1–120)           |
| `MAX_CONCURRENT_JOBS`        | `2`                     | Jobs processed at the same time                                           |
| `MAX_QUEUED_JOBS`            | `10`                    | Jobs waiting for a slot; beyond that `503 JOB_QUEUE_FULL` (0 = no queue)  |
| `JOB_TTL_MS`                 | `1800000`               | How long a finished job and its result stay readable                      |
| `FAKE_DELAY_MS`              | `0`                     | Simulated latency of every fake provider call                             |

\*\* `.env.example` sets `fake` for local runs. The code defaults are the real providers, so a
production server with a missing setting fails at startup instead of silently returning fake output.

## Deployment

Production runs on a small shared VPS as one Docker Compose project, reached only through its own
Cloudflare Tunnel — the server publishes no ports:

```
Browser ─► Cloudflare (TLS, 100 MB body limit) ─► Tunnel "voxscribe" (outbound from the server)
                                                     │
VPS ─► compose project "voxscribe", network "voxscribe_net" (no published ports)
         cloudflared ─► voxscribe-web :80   (Caddy: the SPA, /api/* → voxscribe-api:3000)
                                         └─► voxscribe-api :3000 (Node 24 + ffmpeg)
```

Every merge to `main` runs [`deploy.yml`](.github/workflows/deploy.yml): the CI checks, both
images built and pushed to private GHCR (tag = commit SHA), [`deploy.sh`](deploy/deploy.sh) over
SSH (a forced command — the CI key can run nothing else), then a smoke test through Cloudflare that
`/api/health` reports the new commit. A rollback is a manual run of the same workflow with an
earlier tag. On redeploy the API drains: new jobs get "restarting", running jobs get up to 60 s.
The API's only state — the audit log and the admin-added emails — lives on the external volume
`voxscribe_data`, which compose never creates or removes.

- [Server setup](docs/deploy/server-setup.md) — one-time preparation of the server
- [Runbook](docs/deploy/runbook.md) — deploy, rollback, logs, data, secrets, uptime monitor
- [ADR-0010](docs/adr/0010-deployment-tunnel-docker-compose.md) — why Compose + Tunnel + push-based CD

## Scripts

Run from the repository root. Nx runs each task in every project that defines it and caches the results.

| Script              | What it does                                  |
| ------------------- | --------------------------------------------- |
| `pnpm dev`          | Start the web app and the API in watch mode   |
| `pnpm build`        | Build all projects                            |
| `pnpm lint`         | Lint all projects with ESLint                 |
| `pnpm typecheck`    | Type-check all projects with `tsc`            |
| `pnpm test`         | Run all unit tests with Vitest                |
| `pnpm format`       | Format the repository with Prettier           |
| `pnpm format:check` | Check formatting without writing (used in CI) |

Run a task for a single project: `pnpm nx run api:test` (projects: `web`, `api`, `shared`).

## Roadmap

- [x] **M0** Foundation — monorepo, tooling, API health, web shell, CI
- [x] **M1** Walking skeleton — audio upload → OpenAI transcript in the browser
- [x] **M2** Languages & modes — translation and summary
- [x] **M3** Video, async jobs, SSE progress
- [x] **M3.1** Summarize a finished result
- [x] **M4** SSO & budget protection
- [x] **M4b** One identity provider (Auth0) instead of direct Google / GitHub / Microsoft sign-in
- [x] **M5** First deploy + CD — Docker Compose behind a Cloudflare Tunnel, deploy on merge
- [x] **M6** Audit log & admin — usage audit log, quota kept across deploys, admin page
- [x] **M7** UX & demo mode — landing, public demo, local history, request access, a11y, dark mode
- [ ] **M8** Quality hardening
- [ ] **M9** Interview showcase

## License

Copyright (C) 2026 Serhii Halkin. Licensed under the GNU Affero General Public License v3.0 only
(AGPL-3.0-only). See [LICENSE](LICENSE).
