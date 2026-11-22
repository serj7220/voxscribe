# Runbook

Everyday operations of VoxScribe in production. One-time setup: [server-setup.md](server-setup.md).

**Ground rules.** Work only in `/opt/voxscribe` and only on compose project `voxscribe`. Never touch
the VPN (`amnezia-awg2`), the n8n stack, the host nginx, firewalls or other Docker networks. Never
run `docker system prune`, `docker network prune` or `docker volume prune` — they don't stop at
VoxScribe's borders.

All commands run on the server as `deploy`, in bash. Every compose command needs the project name
and both env files; define a shell alias once per session:

```sh
cd /opt/voxscribe
alias vx='docker compose -p voxscribe -f compose.yml --env-file .env --env-file release.env'
```

## Contents

- [Deploy a tag](#deploy-a-tag) · [Roll back](#roll-back) · [What users see during a deploy](#what-users-see-during-a-deploy)
- [Status and health](#status-and-health) · [Logs](#logs) · [Restart](#restart)
- [Change settings](#change-settings-env) · [Rotate secrets](#rotate-secrets)
- [Check the neighbours](#check-the-neighbours) · [Free disk space](#free-disk-space)
- [Try the images on a laptop](#try-the-images-on-a-laptop)

## Deploy a tag

A tag is the **full commit SHA** of `main`; both images (`voxscribe-api`, `voxscribe-web`) carry it,
and `GET /api/health` reports it as `commit`.

**Normally CI deploys**: a merge to `main` builds and pushes the images, then runs `deploy.sh <tag>`
over SSH (Phase 4). By hand — for the first deploy or when CI is down — the same steps:

1. **Registry login (only if the images aren't on the server yet).** The images are private on
   GHCR. CI passes its short-lived token; by hand, create a GitHub classic token with only
   `read:packages`, expiring in 1 day, and log in into a throw-away config:

   ```sh
   export DOCKER_CONFIG=$(mktemp -d)
   docker login ghcr.io -u serj7220 --password-stdin    # paste the token, Enter, Ctrl+D
   ```

2. **Pull, switch, start:**

   ```sh
   TAG=<full commit sha>
   prev=$(sed -n 's/^VOXSCRIBE_TAG=//p' release.env)
   printf 'VOXSCRIBE_TAG=%s\nPREVIOUS_TAG=%s\n' "$TAG" "$prev" > release.env
   vx pull voxscribe-api voxscribe-web
   vx up -d
   ```

   `up -d` recreates only what changed. The API container stops with its drain (up to ~70 s, see
   below), then the new one starts.

3. **Clean up the login:** `rm -rf "$DOCKER_CONFIG"; unset DOCKER_CONFIG` — then delete the token
   on GitHub.

4. **Check:**

   ```sh
   vx ps                                                    # all three "Up … (healthy)"
   curl -s https://voxscribe.bytlab.org/api/health          # "commit" = the new tag
   vx logs --since 5m voxscribe-api | grep -E '"level":(40|50|60)'   # warnings/errors, if any
   ```

   Then [check the neighbours](#check-the-neighbours).

When `compose.yml` changed in the repo, copy it first (`scp`, see server-setup step 1) — a deploy
does not touch it.

## Roll back

The previous images are still on the server (unless cleaned up), so no registry login is needed:

```sh
cur=$(sed -n 's/^VOXSCRIBE_TAG=//p' release.env)
prev=$(sed -n 's/^PREVIOUS_TAG=//p' release.env)
printf 'VOXSCRIBE_TAG=%s\nPREVIOUS_TAG=%s\n' "$prev" "$cur" > release.env
vx up -d
curl -s https://voxscribe.bytlab.org/api/health          # "commit" = the previous tag
```

Running it twice swaps back. Any older tag: put it into `VOXSCRIBE_TAG` and deploy it as above
(pull first if it was cleaned up). A rollback is also a deploy for the users (see below).

## What users see during a deploy

One instance, so a deploy is a short outage of new work, not of the whole site:

| Phase (API)                          | Takes         | Users see                                                                                                                                                                                                                  |
| ------------------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drain (old container got SIGTERM)    | ≤ 60 s        | Pages, sign-in, results work. **New job** → "VoxScribe is restarting for an update…". A **running job** keeps its live progress and finishes if it can; if not, it fails with the same message. Waiting jobs fail at once. |
| Old container closes, new one starts | a few seconds | API calls fail (`502` from Caddy) — the page shows "API unavailable"                                                                                                                                                       |
| New container healthy                | —             | Everything works; the user uploads the file again                                                                                                                                                                          |

Jobs live in memory: nothing survives a deploy, and today's usage counters start from zero. A job
cut off by the deploy keeps its minutes charge (M4 rule: no refund once transcription started).
Avoid deploying while someone is processing a long recording: `vx logs --since 10m voxscribe-api |
grep '"Job '` shows recent jobs.

## Status and health

```sh
vx ps                                    # state + health of the three containers
docker stats --no-stream $(vx ps -q)     # CPU / memory against the limits
curl -s https://voxscribe.bytlab.org/api/health   # through Cloudflare + tunnel + Caddy
```

`unhealthy` on `voxscribe-api` with the site down: look at its logs first. `cloudflared` restarting:
usually the tunnel token (rotated or deleted in Cloudflare).

## Logs

JSON lines (pino) from the API, Caddy's own messages from the web container (no access log there:
the API logs every request), connection messages from `cloudflared`. Kept per container, 5 × 10 MB.

```sh
vx logs -f --tail 100 voxscribe-api      # follow
vx logs --since 1h voxscribe-api | grep '"Job '          # one line per job outcome
vx logs --since 1h voxscribe-api | grep '"level":50'     # errors
vx logs --since 1h voxscribe-api | grep -o '"clientIp":"[^"]*"' | sort | uniq -c   # who calls
vx logs --tail 50 cloudflared
```

After the first deploy, check `clientIp`: it must be your own public IP when you use the site, not
an address of the Docker network (`172.x`) — the rate limits count per `clientIp`.

The logs never contain transcripts, results, file names, cookies or the sign-in `code`/`state`.

## Restart

```sh
vx restart voxscribe-api     # with the drain, like a deploy
vx restart cloudflared       # reconnect the tunnel
```

`restart` keeps the container and its environment: **after changing `.env`, use `vx up -d`**, not
`restart` (see below).

## Change settings (.env)

```sh
nano .env            # keep mode 600
vx up -d             # recreates the containers whose environment changed
```

The API validates its env on start; on a mistake it exits and `vx logs voxscribe-api` lists the
problems (without values). Fix and `vx up -d` again.

## Rotate secrets

General pattern: **create the new secret → put it into `.env` → `vx up -d` → check → revoke the old
one.** Revoke last, so a typo doesn't take the site down.

| Secret               | Where to create / revoke                                                                                                                                                                                       | Effect of the switch                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `OPENAI_API_KEY`     | platform.openai.com → API keys                                                                                                                                                                                 | API restart (drain)                                                            |
| `ANTHROPIC_API_KEY`  | console.anthropic.com → API keys                                                                                                                                                                               | API restart (drain)                                                            |
| `OIDC_CLIENT_SECRET` | Auth0 → Applications → VoxScribe (prod) → Settings → Danger Zone → Rotate; the new value is on the Credentials tab. Auth0 keeps one secret (the old one stops working within ~30 s) — update `.env` right away | new sign-ins fail until `.env` is updated; existing sessions are ours and stay |
| Google client secret | Google Cloud Console → Credentials → the OAuth client → add secret; paste it into Auth0 → Authentication → Social → Google; then disable the old one                                                           | not in our `.env`, no restart                                                  |
| Resend API key       | resend.com → API keys; paste it into Auth0 → Branding → Email Provider                                                                                                                                         | not in our `.env`, no restart                                                  |
| `TUNNEL_TOKEN`       | Cloudflare dashboard → Networking → Tunnels → voxscribe → Rotate token (Refresh token if it leaked). The running connector stays up until restarted                                                            | `vx up -d` recreates `cloudflared`: seconds of downtime (one replica)          |
| `SESSION_SECRET`     | generate: `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"` (on the laptop)                                                                                                                | **everyone is signed out**                                                     |
| `DEPLOY_SSH_KEY`     | new key pair on the laptop; public key into `~deploy/.ssh/authorized_keys` (with the forced command), private key into the GitHub environment secret; remove the old line                                      | next CI deploy uses the new key                                                |

## Check the neighbours

After every deploy or change, confirm VoxScribe didn't disturb anything else:

```sh
docker ps --format 'table {{.Names}}\t{{.Status}}' | grep -Ev '^voxscribe-'
```

Expected, unchanged: `amnezia-awg2`, `n8n`, `postgres` and n8n's `cloudflared` — all `Up` with
their usual uptime (an uptime of a few minutes means they restarted). Then: the VPN connects, and
`https://n8n.bytlab.org` opens (behind Cloudflare Access). `docker network ls` still shows
`n8n_n8n_net`; VoxScribe only adds `voxscribe_net`.

## Free disk space

Each deploy pulls new app layers (~80 MB); ffmpeg and Node layers are shared between tags. Remove
VoxScribe images other than the current and the previous tag:

```sh
keep="$(sed -n 's/^\(VOXSCRIBE\|PREVIOUS\)_TAG=//p' release.env)"
docker image ls --format '{{.Repository}}:{{.Tag}}' 'ghcr.io/serj7220/voxscribe-*' \
  | grep -vF "$keep" | xargs -r docker image rm
df -h /
```

(`grep -vF` with two lines keeps both tags; with no `PREVIOUS_TAG` yet, the empty line matches
everything and nothing is removed.) Only images named `ghcr.io/serj7220/voxscribe-*` are touched.

## Try the images on a laptop

The production images refuse fake providers, the dev login and an http origin, so a local run uses
dummy production values: it shows the images start, serve the SPA and proxy `/api` — not a full
sign-in. With Docker Desktop, in the repository (PowerShell; `curl.exe`, not the `curl` alias):

```powershell
docker build -f apps/api/Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) -t voxscribe-api:local .
docker build -f apps/web/Dockerfile -t voxscribe-web:local .
docker network create voxscribe_try
docker run -d --name voxscribe-api --network voxscribe_try `
  -e APP_ORIGIN=https://voxscribe.example.com -e TRUST_PROXY=1 `
  -e SESSION_SECRET=local-only-not-a-secret-0123456789 `
  -e OPENAI_API_KEY=dummy -e ANTHROPIC_API_KEY=dummy `
  -e OIDC_ISSUER=https://tenant.invalid/ -e OIDC_CLIENT_ID=dummy -e OIDC_CLIENT_SECRET=dummy `
  voxscribe-api:local
docker run -d --name voxscribe-web --network voxscribe_try -p 8080:80 voxscribe-web:local
curl.exe -s http://localhost:8080/api/health          # "commit" = your HEAD
curl.exe -sI http://localhost:8080/login              # 200, Cache-Control: no-cache
docker ps --filter name=voxscribe-                    # both "(healthy)" after ~30 s
docker rm -f voxscribe-api voxscribe-web; docker network rm voxscribe_try
```

Open `http://localhost:8080` for the UI (sign-in won't work: dummy IdP). Expected sizes: api ≈ 1 GB
unpacked (≈ 260 MB compressed, ffmpeg is most of it), web ≈ 135 MB.
