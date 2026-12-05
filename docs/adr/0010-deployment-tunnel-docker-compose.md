# 0010. Deployment: Docker Compose on the shared VPS behind a Cloudflare Tunnel, push-based CD

- **Status:** Accepted; amended by M6 — the API keeps its state (audit log, `access.json`) on the
  external volume `voxscribe_data`, so today's usage survives a deploy
  ([ADR-0011](0011-audit-log-jsonl.md)). Jobs and results are still lost.
- **Date:** 2026-11-23

## Context

VoxScribe needs a production home for a demo with a handful of users. What we have is one small
Hetzner VPS (2 vCPU, 3.7 GiB RAM) that already runs things that must not be disturbed: the
developer's VPN (`amnezia-awg2`, UDP 45495), an n8n stack published through its own Cloudflare
Tunnel, and a host nginx on ports 80/443. The API is not a static site: it needs Node, ffmpeg, a
few hundred MB of temp disk per job and long-lived SSE connections. Uploads go up to 95 MB.
Secrets must stay out of the repo, the images and CI logs. AWS is planned for later, not now.

## Decision

1. **One Docker Compose project on the existing VPS** — `docker compose -p voxscribe`, its own
   network `voxscribe_net`, three containers: `voxscribe-api` (Node 24 + ffmpeg),
   `voxscribe-web` (Caddy: the SPA + `/api/*` reverse proxy, one origin) and `cloudflared`.
   Resource limits sized for a shared host (api 1 CPU / 1 GiB, `MAX_CONCURRENT_JOBS=1`).
2. **Cloudflare Tunnel instead of open ports.** `cloudflared` dials out to Cloudflare; the
   hostname `voxscribe.bytlab.org` routes to `http://voxscribe-web:80` inside the network. No
   `ports:` anywhere, so nothing competes with the host nginx for 80/443, no firewall change, the
   origin IP stays hidden, TLS is Cloudflare's. **A tunnel of its own** (not n8n's): either stack
   can be redeployed, rotated or removed without touching the other. The real client IP comes from
   `CF-Connecting-IP`, trusted by Caddy only from private ranges, and `TRUST_PROXY=1` in Express.
3. **Push-based CD over SSH.** A merge to `main` runs checks → builds both images → pushes them to
   **private GHCR** tagged with the full commit SHA → SSH to the server → smoke test through
   Cloudflare (`/api/health` must report the new `commit`).
   - The CI key is a **forced command** in `authorized_keys`: it can run `deploy.sh <tag>` and
     nothing else; the host key is pinned (`DEPLOY_KNOWN_HOSTS`).
   - The server holds **no registry credential**: the deploy job's short-lived `GITHUB_TOKEN`
     (`packages: read`) arrives on SSH stdin, `deploy.sh` logs in into a throw-away
     `DOCKER_CONFIG` and deletes it. The packages are linked to the repository
     (`org.opencontainers.image.source`), so the repository's workflows may read them.
   - The running tag lives in `release.env` (`VOXSCRIBE_TAG`, `PREVIOUS_TAG`); a rollback swaps it
     (from GitHub: `workflow_dispatch` with a tag; on the server: `deploy.sh <previous> --no-pull`).
     No `latest` tag — after a rollback it would point at the wrong image.
4. **Graceful drain on redeploy:** `SIGTERM` → new jobs get `503 SERVER_RESTARTING`, running jobs
   get up to 60 s (`stop_grace_period: 80s`), then fail with the same code.

## Alternatives considered

- **Cloudflare Pages / a static host for the SPA + a separate API host.** The SPA would be free
  and global, but the API still needs a server with ffmpeg, and two origins bring back CORS,
  cross-site cookies and a second deploy path. One origin keeps the BFF model of ADR-0007.
- **AWS now (ECS/Fargate or App Runner, ALB, ECR).** Proper managed infrastructure, but costs and
  setup out of proportion for a demo; planned as a later milestone, and the images are already
  portable.
- **Open ports with Caddy/Let's Encrypt on the host.** Conflicts with the host nginx on 80/443 and
  needs firewall changes on a server whose network setup we must not touch.
- **Sharing n8n's tunnel.** One connector less, but a change for VoxScribe would mean editing the
  n8n stack's tunnel — against the "don't touch the neighbours" rule.
- **Pull-based deploys (Watchtower, a cron `pull`).** No inbound SSH from CI, but the server would
  need a long-lived registry token, deploys would happen at an unknown moment without a smoke test
  in the CI run, and rollbacks fight the auto-updater.
- **Public GHCR images.** Simplest pull, but publishes the images of a private repository for no
  gain — the per-job token already works.
- **A third-party SSH action.** Plain `ssh` with a pinned host key is a few lines and one less
  dependency holding the deploy key.

## Consequences

- **Positive:** a merge is a deploy in ~6 minutes, checked from outside; rollback without a build;
  no open ports, no stored registry or cloud credentials on the server; the neighbours stay
  untouched (checked after the first deploy: VPN, n8n, its tunnel all kept their uptime).
- **Negative:** a **single instance** with **in-memory jobs**: every deploy is a short outage of
  new work (the drain), and jobs, results and today's usage counters are lost. CPU is shared with
  the VPN and n8n, so only one job runs at a time. The deploy user is in the `docker` group —
  root-equivalent on the host (accepted; the CI key can only run `deploy.sh`). Cloudflare is in
  the path of every request (and caps bodies at 100 MB).
- **Follow-ups:** `compose.yml`/`deploy.sh` changes are copied to the server by hand; base images
  and actions pinned by tag, not digest (Dependabot/Renovate later); persistent volume for the
  audit log (M6); AWS later.
