# Server setup

One-time setup of the production server for VoxScribe. Day-to-day operations (deploy, rollback,
logs, secrets) are in [runbook.md](runbook.md). Why it is built this way: ADR-0010 (Phase 6).

> **The server is shared.** It also runs the owner's VPN, an n8n stack and a host nginx. VoxScribe
> changes nothing outside its own compose project: no firewall rules, no published ports, no
> changes to other containers, networks or packages. Every command below touches only
> `/opt/voxscribe`, the `deploy` user and the `voxscribe` compose project.

## The server (discovery, 2026-11)

| What            | Value                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------- |
| Host            | Hetzner VPS, Ubuntu 24.04 LTS                                                                |
| Resources       | 2 vCPU, 3.7 GiB RAM (~2.6 GiB available), 4 GiB swap, ~59 GB free disk                       |
| Docker          | 29.1 + Compose 2.40 from the Ubuntu packages — keep them, don't reinstall                    |
| Firewall        | `ufw` inactive; VoxScribe needs no inbound port (the tunnel connects out)                    |
| **Untouchable** | `amnezia-awg2` (VPN, UDP 45495)                                                              |
|                 | n8n stack (`n8n`, `postgres`, `cloudflared`) on `n8n_n8n_net`, own tunnel, Cloudflare Access |
|                 | host nginx on 80/443 (purpose unknown — left alone)                                          |

VoxScribe's own footprint: compose project `voxscribe`, network `voxscribe_net`, its own Cloudflare
Tunnel `voxscribe`, three containers (`voxscribe-api`, `voxscribe-web`, `cloudflared`), no ports.
Limits: api 1 CPU / 1 GiB, web 0.25 CPU / 64 MiB, cloudflared 128 MiB.

## Done already (by the owner)

- [x] User `deploy`: SSH key login only, in group `docker`. **Being in `docker` is root-equivalent
      on the host** (it can start a container that mounts `/`). That is the price of letting CI run
      `docker compose`; the CI key is limited to one command (`deploy.sh`, Phase 4) by a forced
      command in `authorized_keys`.
- [x] `/opt/voxscribe`, owner `deploy:deploy`, mode `750`.
- [x] Cloudflare Tunnel `voxscribe`: public hostname `voxscribe.bytlab.org` →
      `http://voxscribe-web:80`, no Cloudflare Access (the app has its own sign-in). Its token goes
      into `.env` as `TUNNEL_TOKEN`.
- [x] Auth0 (tenant `bytlab.uk.auth0.com`): application "VoxScribe (prod)", callback
      `https://voxscribe.bytlab.org/api/auth/callback/oidc`, logout URL
      `https://voxscribe.bytlab.org/login`, own Google client, Resend as the email provider.
- [x] Production OpenAI and Anthropic keys, a production `SESSION_SECRET`.
- [x] GitHub environment `production` (deployments from `main` only) with the secrets
      `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`.

## Files in /opt/voxscribe

| File          | Owner / mode        | Content                                                                                                   |
| ------------- | ------------------- | --------------------------------------------------------------------------------------------------------- |
| `compose.yml` | `deploy`, `640`     | copy of [`deploy/compose.yml`](../../deploy/compose.yml)                                                  |
| `.env`        | `deploy`, **`600`** | secrets and settings — template: [`deploy/.env.production.example`](../../deploy/.env.production.example) |
| `release.env` | `deploy`, `640`     | `VOXSCRIBE_TAG` / `PREVIOUS_TAG`, written by every deploy                                                 |
| `deploy.sh`   | `deploy`, `750`     | the deploy script (Phase 4)                                                                               |

## One-time steps

Run as `deploy` on the server (`sudo -iu deploy` from an admin account, or SSH as `deploy` with the
owner's own key). The commands are bash.

### 1. Copy the compose file

From the laptop, in the repository (PowerShell or bash):

```sh
scp deploy/compose.yml deploy@<server>:/opt/voxscribe/compose.yml
```

Then on the server: `chmod 640 /opt/voxscribe/compose.yml`. Repeat this whenever
`deploy/compose.yml` changes in the repo — a deploy does not copy it (see the runbook).

### 2. Create the env file

```sh
cd /opt/voxscribe
umask 077                 # the file is created as 600
nano .env                 # paste the template, fill in the values
chmod 600 .env            # in case it existed already
ls -l .env                # -rw------- 1 deploy deploy …
```

Fill in every empty value of the template. Never paste a secret into a chat, a ticket or a shell
command line (it would stay in the shell history) — only into this file.

### 3. Check the env without starting anything

```sh
cd /opt/voxscribe
echo "VOXSCRIBE_TAG=none" > release.env    # placeholder until the first deploy
docker compose -p voxscribe -f compose.yml --env-file .env --env-file release.env config --quiet \
  && echo "compose OK"
```

`config --quiet` only renders the file; it prints nothing on success and never shows the secrets.
The application checks its own variables when the API starts (it exits with a list of what is
wrong) — that happens on the first deploy.

### 4. First deploy

Phase 5 of M5: follow "Deploy" in the [runbook](runbook.md), then its checks.
