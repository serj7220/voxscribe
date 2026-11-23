#!/usr/bin/env bash
# VoxScribe deploy script: /opt/voxscribe/deploy.sh on the server, owner `deploy`, mode 750.
#
# Run by CI over SSH as a forced command — the CI key can run this and nothing else:
#   restrict,command="/opt/voxscribe/deploy.sh" ssh-ed25519 AAAA… voxscribe-ci
# The tag comes from the SSH command line (SSH_ORIGINAL_COMMAND), the registry token on stdin:
#   printf '%s\n' "$GITHUB_TOKEN" | ssh deploy@<server> <full commit sha>
# By hand (as `deploy`): `./deploy.sh <tag> < token-file`, or `./deploy.sh <tag> --no-pull` when
# the images are already on the server (a rollback).
#
# Steps: pull both images of <tag> → remember the current tag as the previous one → `up -d` →
# wait until the API is healthy → remove older VoxScribe images (keeps current + previous).
# Touches only compose project `voxscribe` and images named ghcr.io/serj7220/voxscribe-*.

set -euo pipefail

# Overridable only for a local test run; sshd passes no client environment to a forced command.
readonly DIR="${VOXSCRIBE_DIR:-/opt/voxscribe}"
readonly REGISTRY=ghcr.io
readonly IMAGE_PREFIX=ghcr.io/serj7220/voxscribe-
readonly HEALTH_TIMEOUT_SEC=180

log() { printf '[deploy] %s\n' "$*"; }
fail() {
  printf '[deploy] ERROR: %s\n' "$*" >&2
  exit 1
}

# --- Arguments: forced command (SSH_ORIGINAL_COMMAND) or a direct call ---------------------
if [[ -n "${SSH_ORIGINAL_COMMAND:-}" ]]; then
  # Never evaluated by a shell: split on whitespace and validated below.
  read -r -a args <<<"$SSH_ORIGINAL_COMMAND"
else
  args=("$@")
fi
tag="${args[0]:-}"
pull=true
if [[ "${args[1]:-}" == "--no-pull" ]]; then
  pull=false
elif [[ ${#args[@]} -gt 1 ]]; then
  fail "usage: deploy.sh <full commit sha> [--no-pull]"
fi
[[ "$tag" =~ ^[0-9a-f]{40}$ ]] || fail "the tag must be a full commit SHA (40 hex characters)"

cd "$DIR"
[[ -f .env ]] || fail "$DIR/.env is missing"
[[ -f compose.yml ]] || fail "$DIR/compose.yml is missing"

# One deploy at a time, also against a manual run.
exec 9>"$DIR/.deploy.lock"
flock -n 9 || fail "another deploy is running"

current="$(sed -n 's/^VOXSCRIBE_TAG=//p' release.env 2>/dev/null || true)"
previous="$(sed -n 's/^PREVIOUS_TAG=//p' release.env 2>/dev/null || true)"

# The new tag in a temporary release file: `pull` needs it, but release.env changes only after
# the pull succeeded — a failed pull leaves the running deploy as it was.
release_next="$(mktemp "$DIR/.release.XXXXXX")"
docker_config=""
cleanup() {
  rm -f "$release_next"
  if [[ -n "$docker_config" ]]; then
    rm -rf "$docker_config"
  fi
}
trap cleanup EXIT

if [[ "$tag" == "$current" ]]; then
  printf 'VOXSCRIBE_TAG=%s\nPREVIOUS_TAG=%s\n' "$tag" "$previous" >"$release_next"
else
  printf 'VOXSCRIBE_TAG=%s\nPREVIOUS_TAG=%s\n' "$tag" "$current" >"$release_next"
fi

compose() {
  docker compose -p voxscribe -f compose.yml --env-file .env --env-file "$1" "${@:2}"
}

# --- Pull: log in with the token from stdin into a throw-away Docker config -----------------
if [[ "$pull" == true ]]; then
  IFS= read -r token || true
  [[ -n "${token:-}" ]] || fail "no registry token on stdin (or use --no-pull)"
  docker_config="$(mktemp -d)"
  export DOCKER_CONFIG="$docker_config"
  printf '%s' "$token" | docker login "$REGISTRY" -u voxscribe-ci --password-stdin >/dev/null
  unset token
  log "pulling $tag"
  # All services: ours from GHCR (logged in), cloudflared from Docker Hub (public).
  compose "$release_next" pull --quiet
  docker logout "$REGISTRY" >/dev/null || true
  unset DOCKER_CONFIG
fi

# Both images must be here before anything changes (with --no-pull they may have been removed).
for app in api web; do
  docker image inspect "${IMAGE_PREFIX}${app}:${tag}" >/dev/null 2>&1 ||
    fail "image ${IMAGE_PREFIX}${app}:${tag} is not on the server — deploy it with a pull"
done

# --- Switch ---------------------------------------------------------------------------------
release_old="$(cat release.env 2>/dev/null || true)"
mv "$release_next" release.env
chmod 640 release.env
log "starting $tag (previous: ${current:-none})"
# Recreates what changed; the old API container drains first (stop_grace_period in compose.yml).
# `--pull never`: the images were checked above, a deploy never fetches anything implicitly.
if ! compose release.env up -d --pull never --remove-orphans; then
  if [[ -n "$release_old" ]]; then
    printf '%s\n' "$release_old" >release.env
  fi
  fail "docker compose up failed; release.env restored — check: docker compose -p voxscribe … ps"
fi

# --- Wait until the API is healthy ----------------------------------------------------------
api_container="$(compose release.env ps -q voxscribe-api)"
deadline=$((SECONDS + HEALTH_TIMEOUT_SEC))
while :; do
  health="$(docker inspect -f '{{.State.Health.Status}}' "$api_container" 2>/dev/null || echo missing)"
  [[ "$health" == healthy ]] && break
  if [[ "$health" == unhealthy || $SECONDS -ge $deadline ]]; then
    compose release.env logs --tail 50 voxscribe-api >&2 || true
    fail "voxscribe-api is $health — roll back with: ./deploy.sh ${current:-<previous tag>} --no-pull"
  fi
  sleep 3
done
log "voxscribe-api is healthy"

# --- Remove older VoxScribe images (keep current + previous) --------------------------------
keep_previous="$(sed -n 's/^PREVIOUS_TAG=//p' release.env)"
docker image ls --format '{{.Repository}}:{{.Tag}}' "${IMAGE_PREFIX}*" |
  while IFS= read -r image; do
    image_tag="${image##*:}"
    if [[ "$image_tag" != "$tag" && "$image_tag" != "$keep_previous" ]]; then
      docker image rm "$image" >/dev/null 2>&1 && log "removed $image" || true
    fi
  done

log "done: $tag"
