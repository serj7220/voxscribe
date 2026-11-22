# syntax=docker/dockerfile:1

# VoxScribe web: the SPA served by Caddy, which also proxies /api/* to the API container.
# Build from the repository root:
#   docker build -f apps/web/Dockerfile -t voxscribe-web .

ARG NODE_IMAGE=node:24-trixie-slim
ARG CADDY_IMAGE=caddy:2-alpine

# ---- build: the static SPA (dist/) ----
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    HUSKY=0
RUN corepack enable

# Manifests first (all of them, so the workspace matches the lockfile).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @voxscribe/web...

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @voxscribe/web build

# ---- runtime: Caddy, plain HTTP on :80 (TLS ends at Cloudflare) ----
FROM ${CADDY_IMAGE} AS runtime
# Non-root. Docker lets any user bind ports below 1024 inside the container
# (`net.ipv4.ip_unprivileged_port_start=0` by default), so :80 needs no capability.
RUN addgroup -S caddy && adduser -S -G caddy -H caddy \
 && chown -R caddy:caddy /config /data
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv

USER caddy
EXPOSE 80
# BusyBox wget is in the Alpine image. Checks Caddy itself (the SPA), not the API behind it.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["wget", "-q", "--spider", "http://127.0.0.1/"]
