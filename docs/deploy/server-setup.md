# Server setup

One-time setup of the production server for VoxScribe. Day-to-day operations (deploy, rollback,
logs, secrets) are in [runbook.md](runbook.md). Why it is built this way:
[ADR-0010](../adr/0010-deployment-tunnel-docker-compose.md).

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
      `docker compose`; the CI key is limited to one command (`deploy.sh`) by a forced command in
      `authorized_keys` (step 5).
- [x] `/opt/voxscribe`, owner `deploy:deploy`, mode `750`.
- [x] Cloudflare Tunnel `voxscribe`: public hostname `voxscribe.bytlab.org` →
      `http://voxscribe-web:80`, no Cloudflare Access (the app has its own sign-in). Its token goes
      into `.env` as `TUNNEL_TOKEN`.
- [x] Auth0 (tenant `bytlab.uk.auth0.com`): application "VoxScribe (prod)", callback
      `https://voxscribe.bytlab.org/api/auth/callback/oidc`, logout URL
      `https://voxscribe.bytlab.org/login`, own Google client, Resend as the email provider.
- [x] Production OpenAI and Anthropic keys, a production `SESSION_SECRET`.
- [x] GitHub environment `production` (deployments from `main` only) with the secrets
      `DEPLOY_HOST`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` and the variable `DEPLOY_USER`
      (`deploy` — a variable, not a secret: GitHub would mask every "deploy" in the logs).

## Files in /opt/voxscribe

| File          | Owner / mode        | Content                                                                                                   |
| ------------- | ------------------- | --------------------------------------------------------------------------------------------------------- |
| `compose.yml` | `deploy`, `640`     | copy of [`deploy/compose.yml`](../../deploy/compose.yml)                                                  |
| `.env`        | `deploy`, **`600`** | secrets and settings — template: [`deploy/.env.production.example`](../../deploy/.env.production.example) |
| `release.env` | `deploy`, `640`     | `VOXSCRIBE_TAG` / `PREVIOUS_TAG`, written by every deploy                                                 |
| `deploy.sh`   | `deploy`, `750`     | copy of [`deploy/deploy.sh`](../../deploy/deploy.sh), run by every deploy                                 |

The app's own state (audit log, `access.json`) is not here but in the Docker volume `voxscribe_data`
(step 4) — the only thing to back up besides `.env`.

## One-time steps

Run as `deploy` on the server (`sudo -iu deploy` from an admin account, or SSH as `deploy` with the
owner's own key). The commands are bash.

### 1. Copy the compose file and the deploy script

From the laptop, in the repository (PowerShell or bash):

```sh
scp deploy/compose.yml deploy/deploy.sh deploy@<server>:/opt/voxscribe/
```

Then on the server:

```sh
cd /opt/voxscribe
chmod 640 compose.yml
chmod 750 deploy.sh
sed -i 's/\r$//' compose.yml deploy.sh     # in case a Windows editor added CRLF
```

Repeat this whenever `deploy/compose.yml` or `deploy/deploy.sh` changes in the repo — a deploy
doesn't copy them (the CI key may only run the script).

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
VOXSCRIBE_TAG=check docker compose -p voxscribe -f compose.yml --env-file .env config --quiet \
  && echo "compose OK"
```

`config --quiet` only renders the file; it prints nothing on success and never shows the secrets.
(The tag is a throw-away value from the shell: `release.env` is created by the first deploy —
don't create it by hand, the first deploy would take its tag for the previous one.) The application
checks its own variables when the API starts — it exits with a list of what is wrong.

### 4. Create the data volume

The audit log and `access.json` live in the Docker volume `voxscribe_data`, mounted at `/data` in
`voxscribe-api`. It is declared `external` in `compose.yml`: compose never creates or removes it,
so it is created once by hand — `up` fails with "external volume … not found" without it:

```sh
docker volume create voxscribe_data
docker volume inspect voxscribe_data --format '{{ .Mountpoint }}'   # the host path, for backups
```

The API image owns `/data` as `node` with mode `700`; Docker copies that into the empty volume on
the first start. What is in it, how to read it and how to restore it: runbook,
[Data](runbook.md#data-audit-log-and-access-list).

### 5. The CI key: one command only

The CI's SSH key (private half: GitHub secret `DEPLOY_SSH_KEY`) may run `deploy.sh` and nothing
else. In `~deploy/.ssh/authorized_keys`, its line starts with the restrictions:

```text
restrict,command="/opt/voxscribe/deploy.sh" ssh-ed25519 AAAA… voxscribe-ci
```

`restrict` turns off port, agent and X11 forwarding and the terminal; `command=` runs the script
whatever the client asks for — the requested command (the tag) arrives in `SSH_ORIGINAL_COMMAND`,
which the script validates (40 hex characters) and never passes to a shell. The owner's own key
stays a normal line for interactive work.

Check from the laptop with the CI key (it must not give a shell):

```sh
ssh -i <ci key> deploy@<server> whoami
# [deploy] ERROR: the tag must be a full commit SHA (40 hex characters)
```

`DEPLOY_KNOWN_HOSTS` is the server's host key line(s) for `DEPLOY_HOST`, e.g. from
`ssh-keyscan -t ed25519 <server>` — compare its fingerprint (`ssh-keygen -lf <file>`) with the one
on the server (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) before saving the secret.

### 6. First deploy = the first merge to main

When steps 1–5 are done, the first merge to `main` runs the deploy workflow: it builds and
pushes the images, runs `deploy.sh` and the smoke test. Watch the run in GitHub Actions; on the
server, `vx ps` and `vx logs -f voxscribe-api` (see the [runbook](runbook.md)). If it fails, the
run's log and `vx logs voxscribe-api` say why — the API lists invalid env variables on start.
Then the checks of the runbook's "After every deploy".
