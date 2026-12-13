# Runbook

Everyday operations of VoxScribe in production. One-time setup: [server-setup.md](server-setup.md).

**Ground rules.** Work only in `/opt/voxscribe` and only on compose project `voxscribe`. Never touch
the VPN (`amnezia-awg2`), the n8n stack, the host nginx, firewalls or other Docker networks. Never
run `docker system prune`, `docker network prune` or `docker volume prune` — they don't stop at
VoxScribe's borders. Never remove the volume `voxscribe_data`: it is VoxScribe's only state (see
[Data](#data-audit-log-and-access-list)).

All commands run on the server as `deploy`, in bash. Every compose command needs the project name
and both env files; define a shell alias once per session:

```sh
cd /opt/voxscribe
alias vx='docker compose -p voxscribe -f compose.yml --env-file .env --env-file release.env'
```

## Contents

- [Deploy a tag](#deploy-a-tag) · [How the server pulls private images](#how-the-server-pulls-private-images) · [Roll back](#roll-back) · [What users see during a deploy](#what-users-see-during-a-deploy)
- [When compose.yml or deploy.sh changed](#when-composeyml-or-deploysh-changed)
- [Status and health](#status-and-health) · [Uptime monitor](#uptime-monitor) · [Logs](#logs) · [Restart](#restart)
- [Data: audit log and access list](#data-audit-log-and-access-list)
- [Change settings](#change-settings-env) · [Rotate secrets](#rotate-secrets) · [Secret expiry](#secret-expiry)
- [Check the neighbours](#check-the-neighbours) · [Free disk space](#free-disk-space)
- [Try the images on a laptop](#try-the-images-on-a-laptop)

## Deploy a tag

A tag is the **full commit SHA** of `main`; both images (`voxscribe-api`, `voxscribe-web`) carry it,
and `GET /api/health` reports it as `commit`. Every deploy goes through
[`deploy.sh`](../../deploy/deploy.sh): pull both images → remember the running tag as
`PREVIOUS_TAG` → `up -d` → wait until the API is healthy → remove VoxScribe images other than the
current and the previous tag. It refuses a tag whose images aren't on the server, and leaves
`release.env` as it was when the pull or `docker compose up` fails. An API that doesn't become
healthy after the switch fails the script with its last log lines and the rollback command.

**Normally CI deploys.** A merge to `main` runs [`deploy.yml`](../../.github/workflows/deploy.yml):
the CI checks, build and push of both images to GHCR, `deploy.sh <sha>` over SSH (the CI key can run
nothing else — forced command, see server-setup), then a smoke test from GitHub: `/api/health`
through Cloudflare must report the new `commit` within a minute. A red run is a failed deploy:
read its log, then [roll back](#roll-back) if the site is broken.

**By hand** (CI down), as `deploy` on the server. The images are private on GHCR: create a GitHub
classic token with only `read:packages`, expiring in 1 day, and give it to the script on stdin:

```sh
cd /opt/voxscribe
read -rs token && printf '%s\n' "$token" | ./deploy.sh <full commit sha>; unset token
```

(`read -rs` doesn't echo and keeps the token out of the shell history.) Delete the token on GitHub
afterwards. Images already on the server (the current and the previous tag) need no token:
`./deploy.sh <tag> --no-pull`.

**After every deploy:**

```sh
vx ps                                                    # all three "Up … (healthy)"
curl -s https://voxscribe.bytlab.org/api/health          # "commit" = the new tag
vx logs --since 5m voxscribe-api | grep -E '"level":(40|50|60)'   # warnings/errors, if any
```

Then [check the neighbours](#check-the-neighbours).

## When compose.yml or deploy.sh changed

A deploy doesn't copy them (the CI key may only run the script), so a pull request that changes
`deploy/compose.yml` or `deploy/deploy.sh` needs them on the server **before it is merged** — the
merge deploys the new images with whatever `compose.yml` the server has. From the laptop, in the
repository, on the pull request's branch:

```sh
scp deploy/compose.yml deploy/deploy.sh deploy@<server>:/opt/voxscribe/
```

On the server:

```sh
cd /opt/voxscribe
chmod 640 compose.yml && chmod 750 deploy.sh
sed -i 's/\r$//' compose.yml deploy.sh            # in case of CRLF
vx config --quiet && echo "compose OK"            # renders only; prints no secrets
```

The running containers keep their old configuration until the merge's deploy recreates them. The
new file must still work with the current images: a rollback uses it too.

**Once, before merging M6** (it added the data volume): also create the volume, or the deploy fails
with "external volume … not found":

```sh
docker volume create voxscribe_data
docker volume inspect voxscribe_data --format '{{ .Mountpoint }}'   # for the backup plan
```

The M5 images don't use it, so creating it early changes nothing. After the deploy, check that the
API writes there (see [Data](#data-audit-log-and-access-list)).

## How the server pulls private images

The GHCR packages `voxscribe-api` and `voxscribe-web` are **private** (the default for a new
package; the repository is private too) — keep them so. The server still pulls them without a
stored login:

1. `deploy.yml` labels each image `org.opencontainers.image.source=<this repository>`. A package
   published by a workflow of a repository is linked to it and inherits its access: workflows of
   this repository may read it.
2. The deploy job runs with `packages: read`; its own `GITHUB_TOKEN` goes over SSH **stdin** to
   `deploy.sh` (never on a command line, never in a file in the repo).
3. `deploy.sh` points `DOCKER_CONFIG` at a fresh `mktemp -d` directory, `docker login ghcr.io`
   there, pulls, logs out and deletes the directory on exit (`trap`). `~deploy/.docker/config.json`
   is not read or written — the server keeps **no registry credential**.
4. The token expires when the job ends, so a stolen copy is useless minutes later.

So a pull outside CI needs a token by hand (see "By hand" above), and `--no-pull` works only with
images already on the server. If GitHub ever says the package isn't linked: package settings →
"Manage Actions access" → add this repository with the **Read** role.

## Roll back

**From GitHub:** Actions → Deploy → Run workflow (branch `main`) → `tag` = the previous commit SHA.
It skips the checks and the build and deploys the existing images, then runs the smoke test. The
previous tag is in the last successful deploy run, in `release.env` on the server
(`PREVIOUS_TAG`), or in `git log`.

**On the server** (faster, no token — the previous images are kept):

```sh
cd /opt/voxscribe
./deploy.sh "$(sed -n 's/^PREVIOUS_TAG=//p' release.env)" --no-pull
curl -s https://voxscribe.bytlab.org/api/health          # "commit" = the previous tag
```

Running it twice swaps back. An older tag than the previous one was cleaned up: deploy it with a pull
(GitHub run, or by hand with a token). A rollback is a deploy for the users too (see below), and the
next merge to `main` deploys forward again — revert the bad commit first.

## What users see during a deploy

One instance, so a deploy is a short outage of new work, not of the whole site:

| Phase (API)                          | Takes         | Users see                                                                                                                                                                                                                  |
| ------------------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drain (old container got SIGTERM)    | ≤ 60 s        | Pages, sign-in, results work. **New job** → "VoxScribe is restarting for an update…". A **running job** keeps its live progress and finishes if it can; if not, it fails with the same message. Waiting jobs fail at once. |
| Old container closes, new one starts | a few seconds | API calls fail (`502` from Caddy) — the page shows "API unavailable"                                                                                                                                                       |
| New container healthy                | —             | Everything works; the user uploads the file again                                                                                                                                                                          |

Jobs live in memory: no job survives a deploy. Today's usage does: the API rebuilds it from the
audit log before it starts listening. A job cut off by the deploy keeps its minutes charge (M4
rule: no refund once transcription started) — the drain writes its audit record first.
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

## Uptime monitor

UptimeRobot (free plan) checks the site from outside, through Cloudflare and the tunnel — the same
path as a user:

| Setting        | Value                                                                      |
| -------------- | -------------------------------------------------------------------------- |
| Monitor type   | **Keyword** (an HTTP 200 alone would pass a Cloudflare error page)         |
| URL            | `https://voxscribe.bytlab.org/api/health`                                  |
| Keyword        | `"status":"ok"` — alert when it **doesn't exist**                          |
| Interval       | 5 minutes (the free plan's shortest)                                       |
| Alert contacts | the owner's email; alert after the first failed check, and on recovery too |

A deploy takes the API down for a few seconds — shorter than the interval, so it rarely alerts. An
alert that doesn't clear on the next check: [status and health](#status-and-health), then the logs.
A successful `GET /api/health` is logged at `debug`, so the checks (UptimeRobot's and Docker's own
every 30 s) don't show up at `LOG_LEVEL=info`; a failed one does.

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

## Data: audit log and access list

VoxScribe's only state is the Docker volume `voxscribe_data`, mounted at `/data` in `voxscribe-api`
(`DATA_DIR=/data`, set in `compose.yml`). Containers and images are disposable; this volume is not.

| Path in the container             | What                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `/data/audit/audit-YYYY-MM.jsonl` | the audit log: one JSON line per finished job, summary call and access change; months older than `AUDIT_RETENTION_MONTHS` are deleted |
| `/data/access.json`               | emails added on the admin page (the env lists are not in it)                                                                          |
| `/data/access-requests.json`      | pending access requests (email, optional note, time) — a file of its own, so a rollback to an older image never trips over it         |

Owner `node` (uid 1000), directories `700`, files `600`. The log holds emails and usage, never file
names, transcripts, results, IPs or tokens — still personal data: read it on the server, don't copy
it elsewhere or paste it into chats. The admin page (`/admin`) shows the same numbers.

**Where it is on the host** — this path goes into the server backup plan (restic), together with
`/opt/voxscribe/.env`:

```sh
docker volume inspect voxscribe_data --format '{{ .Mountpoint }}'
# usually /var/lib/docker/volumes/voxscribe_data/_data — readable by root only
```

A file-level backup of the running app is consistent enough: the log is append-only (at worst the
last line is cut; the API skips and counts such lines) and both JSON files are replaced by a rename.

**Read the log on the server** — through the API container, as `node`, no `sudo`:

```sh
m="$(date -u +%Y-%m)"; d="$(date -u +%F)"
vx exec voxscribe-api ls -l /data /data/audit
vx exec voxscribe-api grep -c "\"ts\":\"$d" "/data/audit/audit-$m.jsonl"      # records today (UTC)
vx exec voxscribe-api sh -c "grep '\"type\":\"job\"' /data/audit/audit-$m.jsonl | grep '\"ts\":\"$d' \
  | grep -o '\"email\":\"[^\"]*\"' | sort | uniq -c"                         # jobs today per email
vx exec voxscribe-api grep '"type":"access"' "/data/audit/audit-$m.jsonl"    # access changes
```

**Restore `access.json`** from a backup copy (here `./access.json` on the server). The API reads it
on start, so it is replaced through the container (keeps owner and mode) and the API restarted:

```sh
vx exec -T voxscribe-api sh -c 'umask 077 && cat > /data/access.json.restore' < access.json
vx exec voxscribe-api node -e 'JSON.parse(require("fs").readFileSync("/data/access.json.restore", "utf8"))' \
  && vx exec voxscribe-api mv /data/access.json.restore /data/access.json
vx restart voxscribe-api                 # with the drain, like a deploy
rm access.json
```

The restore itself leaves no audit record. A broken `access.json` stops the API from starting (its
log says so) rather than locking out the people it lists; `vx exec` needs a running container, so
move the file aside with a one-off container on the same volume, then start with the env lists only:

```sh
vx run --rm --no-deps --entrypoint mv voxscribe-api /data/access.json /data/access.json.broken
vx up -d
```

`access-requests.json` works the same way (restore through `vx exec`, a broken one stops the start —
move it aside the same way); losing it only drops the pending requests, the users can ask again.

**If the volume is lost:** the audit history is gone, today's usage starts from zero and the
admin-added emails are gone (the env lists still work). Restore the backup into the mountpoint as
root with owner `1000:1000`, directories `700`, files `600`, then `vx up -d`. With no backup:
`docker volume create voxscribe_data` and `vx up -d` start empty.

**Never** run `docker volume prune` or `docker volume rm voxscribe_data`. The volume is `external`
in `compose.yml`, so `docker compose down -v` leaves it alone — don't rely on that either.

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

## Secret expiry

Most of these don't expire by default; the risk is a date set at creation and forgotten. Put a
calendar reminder two weeks before each date that applies, and rotate as above.

| Secret / item                  | Expires                                                                                                          | Reminder                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `OPENAI_API_KEY`               | no expiry; the project's monthly spend limit can stop it — check the limit, not a date                           | monthly glance at usage                     |
| `ANTHROPIC_API_KEY`            | no expiry; the workspace spend limit can stop it                                                                 | monthly glance at usage                     |
| `OIDC_CLIENT_SECRET` (Auth0)   | no expiry; rotate yearly                                                                                         | yearly                                      |
| Google OAuth client (in Auth0) | the secret doesn't expire, but Google removes OAuth clients unused for months — sign in with Google now and then | sign in with Google at least once a quarter |
| Resend API key                 | no expiry; the `bytlab.org` domain verification breaks if its DNS records are removed                            | yearly                                      |
| `TUNNEL_TOKEN`                 | no expiry; rotate if it leaked                                                                                   | —                                           |
| `SESSION_SECRET`               | no expiry; rotating signs everyone out                                                                           | yearly, at a quiet time                     |
| `DEPLOY_SSH_KEY`               | no expiry (plain ed25519 key)                                                                                    | yearly                                      |
| Hand-deploy GitHub token       | the 1 day set when creating it; delete it after use                                                              | —                                           |
| CI `GITHUB_TOKEN`              | issued per job, gone when it ends                                                                                | —                                           |
| Domain `bytlab.org`            | the registration's renewal date (registrar) — the site, Auth0 links and email all depend on it                   | 1 month before renewal; keep auto-renew on  |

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

Each deploy pulls new app layers (~80 MB); ffmpeg and Node layers are shared between tags.
`deploy.sh` already removes VoxScribe images other than the current and the previous tag; the same
by hand:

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
