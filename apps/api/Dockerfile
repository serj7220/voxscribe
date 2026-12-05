# syntax=docker/dockerfile:1

# VoxScribe API: Node 24 + ffmpeg. Build from the repository root:
#   docker build -f apps/api/Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) -t voxscribe-api .

ARG NODE_IMAGE=node:24-trixie-slim

# ---- build: install the workspace, bundle the API, prune to production dependencies ----
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
# pnpm in the version from `packageManager`; no prompt before corepack downloads it.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    HUSKY=0
RUN corepack enable

# Manifests first: the install layer is reused until a manifest or the lockfile changes. All of
# them, so the workspace matches the lockfile; `--filter` then installs only what the API needs.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @voxscribe/api...

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
# `@voxscribe/shared` is bundled into dist/server.mjs (tsdown), so the pruned install below
# holds only the external runtime dependencies.
RUN pnpm --filter @voxscribe/api build \
 && pnpm --filter @voxscribe/api --prod deploy /out

# ---- runtime ----
FROM ${NODE_IMAGE} AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
# Owned by root, run as `node`: the process can read its code but not change it. Job temp files
# go to the OS temp dir (/tmp), which `node` can write.
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
# The app's only state (audit log, access.json) lives in DATA_DIR, a named volume at /data in
# production. Docker copies this directory's owner and mode into an empty volume on its first
# mount, so `node` can write there and nobody else can read it.
RUN mkdir /data && chown node:node /data && chmod 700 /data

# Last, so a new commit doesn't invalidate the layers above. Shown by `GET /api/health`.
ARG GIT_SHA=""
ENV GIT_SHA=${GIT_SHA}

USER node
EXPOSE 3000
# No curl in the slim image: Node's own fetch. `127.0.0.1`, not `localhost` (may resolve to ::1).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node itself as PID 1 (not `pnpm start`), so SIGTERM reaches the graceful shutdown directly.
CMD ["node", "dist/server.mjs"]
