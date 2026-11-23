# M5 — First deploy + CD

**Goal:** VoxScribe runs in production at **`https://voxscribe.bytlab.org`** on the existing Hetzner server,
reached through its **own Cloudflare Tunnel** (no open ports), and every merge into `main` deploys itself
(build → push to GHCR → deploy over SSH → smoke test). Sign-in goes through a **production** Auth0 application
with its own Google client.

**Branch:** `feature/m5-first-deploy-cd` → PR into `main`.

Work in the phases below. **After each phase stop, show a short summary of what was created and why,
run the phase's check, and wait for the developer's "ок" before continuing.** Make one commit per phase.

## The server (discovery already done — see `docs/deploy/server-setup.md`, Phase 3)

- Hetzner VPS, Ubuntu 24.04 LTS, **2 vCPU, 3.7 GiB RAM** (~2.6 GiB available), 4 GiB swap, ~59 GB free disk.
- Docker 29.1 + Compose 2.40 **from Ubuntu packages** — keep them, don't reinstall.
- Already running, **must not be touched**:
  - `amnezia-awg2` — the developer's VPN, UDP 45495
  - n8n stack (`n8n`, `postgres`, `cloudflared`) on network `n8n_n8n_net`, published via its own Cloudflare Tunnel,
    protected by Cloudflare Access (`n8n.bytlab.org` only)
  - host **nginx** on ports 80/443 (purpose unclear — leave it alone)
- `ufw` inactive. No inbound ports are needed for VoxScribe.

**Hard rules for this milestone**

- No change to the VPN, n8n, nginx, firewalls, existing Docker networks or published ports.
  VoxScribe lives in its own compose project, own network, own tunnel.
- No secrets in the repo, images or CI logs. Production secrets: `/opt/voxscribe/.env` (mode `600`) and the
  GitHub environment `production`.
- Claude Code **does not connect to the server**. It writes configs, workflows and runbooks; the developer runs
  the commands and pastes back the output.

## Target layout

```
Browser ─► Cloudflare (TLS, 100 MB body limit) ─► Tunnel "voxscribe" (outbound from the server)
                                                     │
Hetzner ─► compose project "voxscribe", network "voxscribe_net" (no published ports)
             cloudflared ─► voxscribe-web :80  (Caddy: serves the SPA, /api/* → voxscribe-api:3000)
                                                └─► voxscribe-api :3000 (Node 24 + ffmpeg)
```

One origin for the browser (`APP_ORIGIN=https://voxscribe.bytlab.org`), so cookies, the Origin check and SSE work
exactly as in dev.

---

## Phase 1 — Production readiness in code

- `MAX_SERVER_UPLOAD_BYTES` → **95 MB** (Cloudflare rejects bodies over 100 MB, tunnel included; the limit counts
  multipart overhead); keep the browser-side extraction rule consistent.
- `GET /api/health` returns `{ status, version, commit, uptimeSec }` — `commit` from a build arg `GIT_SHA`.
- Graceful shutdown on `SIGTERM` (sent on redeploy): stop accepting new jobs (`503` with a clear code), let running
  jobs finish up to `SHUTDOWN_GRACE_MS` (default `60000`), then cancel the rest and clean temp files.
  Explain what the user sees during a deploy.
- `TRUST_PROXY` as a hop count — `1` in production: Express sees only the web container's Caddy, which already
  resolved the real client IP from `CF-Connecting-IP` (Phase 2). Add a debug log of `req.ip` the developer can
  check after deploy (rate limits depend on it).
- Production env validation (`NODE_ENV=production`): `APP_ORIGIN` must be `https://`; OIDC triple required;
  `AUTH_MODE=dev` refused; real AI providers required (no `fake`).
- Tests for each of the above.

**Check:** `pnpm nx run api:test` passes.

## Phase 2 — Docker images

- `apps/api/Dockerfile` — multi-stage:
  - build: pnpm via corepack, `pnpm install --frozen-lockfile`, build api (+ shared), then
    `pnpm --filter @voxscribe/api deploy --prod /out` for pruned production `node_modules`
  - runtime: `node:24-bookworm-slim` + `ffmpeg` from apt (no recommends, lists cleaned), non-root `node` user,
    `HEALTHCHECK` on `/api/health`, `GIT_SHA` build arg → env, `EXPOSE 3000`
- `apps/web/Dockerfile` — build the SPA, serve with `caddy:2-alpine`. Its `Caddyfile` (plain HTTP on `:80`,
  TLS is Cloudflare's job):
  - global `servers { trusted_proxies static private_ranges; client_ip_headers CF-Connecting-IP }` — the request comes
    from the `cloudflared` container on the private Docker network
  - `handle /api/*` → `reverse_proxy {$API_UPSTREAM:voxscribe-api:3000}` with
    `header_up X-Forwarded-For {client_ip}`; `request_body max_size 100MB` for `/api/jobs`;
    SSE passes through (Caddy flushes `text/event-stream` immediately — confirm in the docs)
  - everything else: SPA with `try_files {path} /index.html`; `/assets/*` →
    `Cache-Control: public, max-age=31536000, immutable`; `index.html` → `no-cache`; ffmpeg.wasm as `application/wasm`
- Root `.dockerignore` (node_modules, dist, coverage, .nx, .env*, .git, logs).
- `deploy/compose.local.yml` — both images on `http://localhost:8080` with fake providers and dev-login, no tunnel —
  to try the production images on a laptop with Docker Desktop (optional).
- Report the final image sizes.

**Check:** both images build in CI (Phase 4) and, if Docker Desktop is available, locally.

**Agreed changes (2026-11-22):** runtime base `node:24-trixie-slim` (Debian 13, ffmpeg 7.1) instead of
bookworm; **no `compose.local.yml`** — the production env checks of Phase 1 refuse fake providers, the dev
login and an http origin, and `NODE_ENV=development` needs `pino-pretty` (a devDependency, not in the image).
A local smoke test of the images goes into the Phase 3 runbook instead. `@voxscribe/shared` moved to the
API's devDependencies: tsdown bundles it, so the pruned install doesn't need it. `request_body` limit on all
of `/api/*` (other API bodies are small and Express caps them anyway).

## Phase 3 — Deployment config and runbooks

```
deploy/compose.yml                 # project "voxscribe": api, web, cloudflared; network voxscribe_net
deploy/.env.production.example     # every variable, no values, where to get each one
docs/deploy/server-setup.md        # the server facts above + one-time setup
docs/deploy/runbook.md             # deploy, rollback, logs, restart, rotate secrets, tunnel
```

- **compose.yml**
  - `voxscribe-api`, `voxscribe-web`: images `ghcr.io/serj7220/voxscribe-{api,web}:${VOXSCRIBE_TAG}`
  - `cloudflared`: `cloudflare/cloudflared` **pinned to a version** (not `latest`),
    `command: tunnel --no-autoupdate run`, token from `TUNNEL_TOKEN` in the env file
  - `restart: unless-stopped`; `env_file: /opt/voxscribe/.env`; **no `ports:` anywhere**
  - limits sized for this shared server: api `cpus: 1.0`, `mem_limit: 1g`; web `cpus: 0.25`, `mem_limit: 64m`;
    cloudflared `mem_limit: 128m`
  - logging `json-file`, `max-size: 10m`, `max-file: 5`; a volume or `tmpfs` for the job temp dir
  - production env sets `MAX_CONCURRENT_JOBS=1` (2 vCPU shared with the VPN and n8n; browser-side extraction
    keeps the server fallback rare)
- **server-setup.md:** record the discovery facts; create user `deploy` (SSH key only, in group `docker` —
  note honestly that this is root-equivalent on the host), `/opt/voxscribe` owned by `deploy`, copy
  `deploy/compose.yml`, create `.env` (`chmod 600`). Nothing about firewalls, ports, nginx or Docker installation.
- **runbook.md:** deploy a tag; roll back to the previous tag; tail logs; restart; rotate each secret (OpenAI,
  Anthropic, Auth0 client secret, Google client secret, tunnel token, `SESSION_SECRET` = logs everyone out);
  how to check that n8n and the VPN are still fine after a deploy (`docker ps` for their containers).

**Check:** `docker compose -f deploy/compose.yml config` validates with a dummy env.

**Agreed changes (2026-11-22):** job temp files in the API container's own `/tmp` (disk, not counted
against `mem_limit`, discarded on every deploy) — neither a volume nor `tmpfs`; `stop_grace_period: 80s`
(drain 60 s + close 10 s); one `.env`, but only the API gets it as `env_file` — `cloudflared` gets only
`TUNNEL_TOKEN`, the web container nothing; the image tag lives in `release.env` (`VOXSCRIBE_TAG`,
`PREVIOUS_TAG`), written by each deploy, so a rollback swaps the tag and `.env` is never edited by a
script; image tag = full commit SHA; private GHCR images — CI hands its short-lived `GITHUB_TOKEN` to
`deploy.sh` per deploy (Phase 4), no long-lived registry token on the server; `MAX_QUEUED_JOBS=3`;
`no-new-privileges` on all three containers; cloudflared pinned to `2026.11.1`. Checked beyond `config`:
the stack ran locally on the Phase 2 images (both healthy, `voxscribe_net`, api 100 MiB / web 25 MiB idle).

## Phase 4 — CI/CD (GitHub Actions)

- Keep `ci.yml` for PRs. Add `deploy.yml` on `push` to `main` (+ `workflow_dispatch` with an optional `tag` for rollback):
  1. same checks as CI (or `needs` it)
  2. Buildx with layer cache; tags `sha-<short>` and `latest`; push to **GHCR** with `GITHUB_TOKEN` (`packages: write`)
  3. deploy over SSH with the key from secrets and a **pinned `known_hosts`** (never `StrictHostKeyChecking=no`);
     remote: `cd /opt/voxscribe && VOXSCRIBE_TAG=sha-… docker compose -p voxscribe pull && docker compose -p voxscribe up -d`
     (the explicit project name guarantees the n8n project is never addressed)
  4. smoke test from the runner: `curl --fail https://voxscribe.bytlab.org/api/health`, `commit` must equal the
     deployed SHA (retry up to ~60 s)
  5. failure → the job fails loudly; rollback = `workflow_dispatch` with the previous tag (documented)
- GitHub environment `production` (secrets scoped to it; optional required reviewer); `concurrency: production`.
- Secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`. GHCR packages **public**
  (no secrets inside) so the server pulls without credentials — or document a read-only PAT login.

**Check:** `actionlint` clean (or reviewed together); a PR shows the image builds succeed (push only on `main`).

**Agreed changes (2026-11-22):** `ci.yml` = `pull_request` + `workflow_call` (the push-to-`main` trigger moved
to `deploy.yml`, which calls it as its `check` job — one run per commit); image builds without push on PRs
(no `packages: write` there); tag = full commit SHA, **no `latest`** (after a rollback it would point at the
wrong image); **private** GHCR images — the deploy job's own `GITHUB_TOKEN` (`packages: read`) goes over SSH
stdin to `deploy.sh`, which logs in into a throw-away `DOCKER_CONFIG`; plain `ssh` (no third-party SSH
action) with a pinned `known_hosts`, and the CI key is a forced command
(`restrict,command="/opt/voxscribe/deploy.sh"`): the remote side is `deploy.sh <tag>`, not a shell line;
`workflow_dispatch` with `tag` deploys an existing image without checks/build (rollback); no required
reviewer (merge = deploy); the **first deploy is the first merge** (server prepared by server-setup steps
1–4 first). `deploy.sh` (new, `deploy/`): validates the tag, `flock`, pulls all services, checks both
images are local before switching, `up -d --pull never`, restores `release.env` if `up` fails, waits for
the API's health (180 s), removes VoxScribe images other than current + previous. Checked: `actionlint` and
`shellcheck` clean; `deploy.sh` run in a Linux container against local images (deploy, deploy, rollback
via `SSH_ORIGINAL_COMMAND`, roll forward, missing image, injection attempt, missing/bad token, cleanup).

## Phase 5 — First deploy (developer, guided by the runbooks)

Each step has a check before the next:

1. **Server setup** from `server-setup.md` (`deploy` user, `/opt/voxscribe`).
2. **Cloudflare Tunnel:** Zero Trust → Networks → Tunnels → Create a tunnel (Cloudflared) → name `voxscribe` →
   copy the **token** (goes into `.env` as `TUNNEL_TOKEN`) → Public hostname `voxscribe.bytlab.org`,
   service **HTTP** `voxscribe-web:80`. The DNS record is created automatically.
   **No Access application** for this hostname (the app has its own sign-in); existing `n8n.bytlab.org` rules stay.
3. **Auth0 production app:** Regular Web Application `VoxScribe (prod)`;
   Callback `https://voxscribe.bytlab.org/api/auth/callback/oidc`, Logout `https://voxscribe.bytlab.org/login`;
   Connections: Username-Password + google-oauth2.
4. **Own Google OAuth client** (Auth0 dev keys are test-only): Google Auth Platform → Branding (no logo) →
   Audience **External** → **Publish app** (`openid email profile` need no review) → Clients → Web application,
   redirect URI `https://bytlab.uk.auth0.com/login/callback` → id/secret into Auth0 → Social → google-oauth2.
5. **Email provider for Auth0** (built-in is test-only): e.g. Resend — verify `bytlab.org` (SPF/DKIM records in
   Cloudflare DNS, existing records untouched), API key into Auth0's email provider, From `noreply@bytlab.org`, test email.
6. **Production keys:** new OpenAI and Anthropic keys `voxscribe-prod` with spend limits; new `SESSION_SECRET`.
7. **`/opt/voxscribe/.env`** from `.env.production.example`, `chmod 600`.
8. **GitHub:** environment `production` + secrets; make GHCR packages public after the first push.
9. Merge the PR → watch `deploy.yml` → smoke test green → `docker ps` shows n8n and the VPN still up.

**Done 2026-11-23.** Steps 2–7 were done before Phase 1 (see `server-setup.md`); step 8's "make GHCR
packages public" was replaced in Phase 4 — the packages stay **private** and each deploy pulls with
the job's own `GITHUB_TOKEN` (runbook: "How the server pulls private images"). PR #8 merged, first
`deploy.yml` run green (smoke test: one Cloudflare `530` while the tunnel connected, then live).
Checked by the developer: all three containers up, api/web healthy; `clientIp` = the developer's
public IP (plus the GitHub runner and `::ffff:127.0.0.1` for the Docker healthcheck, no `172.x`);
Auth0 + Google sign-in over https without the "Authorize App" screen; a 6-min recording → translation
and summary with live SSE progress through the tunnel; `curl` 99.8 MB → `413 FILE_TOO_LARGE` (API),
150 MB → `413` from Cloudflare, UI with a 600 MB file → "The limit is 500 MB" (in a browser the
95 MB limit is reached only when extraction fails); n8n, postgres, n8n's cloudflared and
`amnezia-awg2` kept their uptime, VPN and n8n work; host memory used 1.1 → 1.3 GiB.

## Phase 6 — Verify, monitor, document

- **Manual production check:** Google sign-in and email/password signup (verification email from `noreply@bytlab.org`);
  a 20-min video → summary with live SSE progress through the tunnel; cancel; a 96+ MB file refused with a friendly
  message; logout; **VPN, n8n UI and an n8n webhook still work**.
- Real client IP reaches the app (debug log from Phase 1).
- **Uptime monitoring:** a free external monitor (e.g. UptimeRobot or Better Stack) on `/api/health` with email alerts.
- `README.md` — live demo link, deployment section (diagram above), links to the runbooks; set the repo **Website** field.
- `docs/adr/00NN-deployment-tunnel-docker-compose.md` — why one shared VPS + Docker Compose (vs Cloudflare Pages,
  vs AWS); **Cloudflare Tunnel instead of open ports** (no port conflict with host nginx, no firewall changes, origin
  IP hidden, same pattern as n8n); separate tunnel per stack; push-based SSH deploy vs pull-based (Watchtower);
  limits (single instance, in-memory jobs, shared CPU).
- Secret expiry list in `runbook.md` (Auth0/Google client secrets, API keys, tunnel token) — the developer adds reminders.
- Mark M5 as done in the README roadmap.

**Agreed changes (2026-11-23):** UptimeRobot keyword monitor on `"status":"ok"` (runbook "Uptime
monitor"); the rollback is tried after this phase's merge — `workflow_dispatch` with the first
deploy's tag, then forward again with the new one; `DEPLOY_USER` becomes an environment
**variable** (`vars.DEPLOY_USER`), not a secret — GitHub masked every "deploy" in the logs. ADR
number 0010. SSE through the tunnel was already confirmed in Phase 5 (progress arrived step by step).
UptimeRobot keyword monitor set up by the developer (2026-11-23): status Up, test alert email
received; the auto-created monitor of the home page was removed as a duplicate.
Rollback tried 2026-11-23: after the merge of PR #9 (`6217fea`, deployed in 14 s, smoke test
live at once), `workflow_dispatch` with `tag=658cda3…` → checks and build skipped, deploy 13 s,
`/api/health` reported `658cda3`; the same with `tag=6217fea…` → forward again. Both swapped
`VOXSCRIBE_TAG`/`PREVIOUS_TAG` as designed.

---

## Definition of Done

- [x] `https://voxscribe.bytlab.org` serves the app through its own Cloudflare Tunnel; no ports opened on the server
- [x] Sign-in via the production Auth0 app (own Google client, real email provider)
- [x] Video → result with live SSE progress in production; uploads > 95 MB refused cleanly
- [x] Merge to `main` deploys automatically; smoke test checks the deployed commit; rollback documented and tried once
- [x] VPN, n8n and host nginx untouched and working
- [x] No secrets in the repo, images or CI logs; server `.env` is `600`
- [x] Uptime monitor with alerts; runbooks and the deployment ADR in place

## Out of scope for M5

Audit log and admin page (M6), CSP and security headers review (M8), Auth0 custom domain `login.bytlab.org`,
AWS, zero-downtime or multi-instance deploys, backups (nothing persistent yet — M6 adds the audit log volume).

## Follow-ups

_(Claude Code: add ideas here instead of implementing them.)_

- M6: persistent volume for the audit log + backup.
- Optional: Auth0 custom domain `login.bytlab.org`.
- Optional (developer): find out what the host nginx serves (`chat.bytlab.org`?); stop it if unused.
- Phase 1: a job cut off by a deploy (`SERVER_RESTARTING`) keeps its quota charge once its
  first transcription call started — the M4 "no refund" rule. Revisit if deploys get frequent
  (release the reservation for `SERVER_RESTARTING`).
- Phase 1: the drain refuses only new jobs. A summary request (`POST /api/jobs/:id/summary`)
  that starts during the drain still runs; the forced exit after `SHUTDOWN_GRACE_MS` + 10 s
  bounds it. Refuse it with `SERVER_RESTARTING` too, if it ever matters.
- Phase 1: the web doesn't retry after `SERVER_RESTARTING`, and the health badge stays "ok"
  during the drain. Possible M7 UX: "Updating…" banner, retry button that re-uploads the file.
- Phase 2: API image ≈ 1 GB unpacked / ≈ 260 MB compressed; Debian's `ffmpeg` with its libraries is
  458 MB of it (X11, SDL, mesa…), Node 157 MB, `node_modules` 77 MB (OpenAI SDK 31 MB, Anthropic SDK
  20 MB). The ffmpeg layer depends only on the base image, so a normal deploy pulls just the app layers.
  A static ffmpeg (e.g. `mwader/static-ffmpeg`) is 124–330 MB compressed itself and a third-party
  binary — not worth it. If size matters: an ffmpeg built with only our demuxers/codecs (mp3, aac,
  opus, vorbis, flac, pcm; mov/matroska/ogg/wav) in a build stage.
- Phase 2: ffmpeg.wasm (32 MB) is gzipped by Caddy on every download (→ 10.8 MB, ~1 s CPU).
  Precompress at build time (`.gz`/`.br` + `file_server { precompressed }`) if downloads add up.
- Phase 2: the Docker `HEALTHCHECK` (every 30 s) adds a pino-http line per check (`clientIp`
  127.0.0.1). Skip successful `/api/health` in `autoLogging.ignore` if the noise bothers.
  **Phase 5 (production):** the healthcheck lines from `::ffff:127.0.0.1` are more than half of
  the API log → **M6**: don't log successful local health checks, or log them at `debug`.
  UptimeRobot adds one line per 5 min from outside — keep those (they show the external path).
- M7: a `/privacy` page — the Google OAuth Branding screen links to it.
- Phase 2: base images by tag (`node:24-trixie-slim`, `caddy:2-alpine`); pin by digest and let
  Dependabot/Renovate bump them **[template]**.
- Phase 4: actions by major tag (`@v7`, `@v4`); pin by commit SHA + Dependabot for actions
  **[template]**.
- Phase 4: `deploy.sh` removes only `ghcr.io/serj7220/voxscribe-*`; an old `cloudflared` image stays
  after a version bump (a few tens of MB) — remove it by hand then.
- Phase 4: the PR image builds read the cache of `main` but don't write their own; a PR with many
  pushes rebuilds changed layers each time. Fine for now.
- Phase 4: the smoke test checks `/api/health` only. SSE through the tunnel, a real job and sign-in
  were checked by hand in Phase 5; an automated end-to-end check in production is M8 (Playwright).
- Phase 3: `read_only: true` root filesystem for the API (and web) — needs a writable temp dir
  (volume) first; M8 hardening together with CSP/headers.
- Phase 3: a deploy doesn't copy `compose.yml` (the CI key may only run `deploy.sh`); a changed
  compose file is copied by hand. Could ship it inside the deploy (stdin) if it changes often.
- Phase 3: a health check for `cloudflared` (its image is distroless — `cloudflared tunnel ready`
  against `--metrics`) — only `restart: unless-stopped` now.
- Phase 2: the build stages install the root devDependencies too (eslint, nx, …) — build-only,
  not in the runtime images; slower first build, nothing more.
- Phase 5: GitHub masks every secret value in the logs, and `DEPLOY_USER` is `deploy` — so the
  `[deploy]` prefix of `deploy.sh` and `~/.ssh/deploy_key` show as `[***]` / `***_key`. Cosmetic
  (the user name isn't secret). **Done in Phase 6:** `DEPLOY_USER` is an environment variable now.
- Phase 5: the first smoke-test attempt gets Cloudflare `530` — `cloudflared` starts only after the
  web is healthy, so the tunnel isn't connected yet; the next attempt (5 s later) passes. Expected.
