#!/usr/bin/env bash
set -Eeuo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
env_file="${AFTERROOM_ENV_FILE:-$repo/.env}"
network="${AFTERROOM_DOCKER_NETWORK:-teddy-infra}"
port="${AFTERROOM_HOST_PORT:-3055}"
image="${AFTERROOM_IMAGE:-afterroom-mono-node:latest}"
name="${AFTERROOM_CONTAINER:-afterroom-mono-node}"
volume="${AFTERROOM_DATA_VOLUME:-afterroom-data}"
timeout="${AFTERROOM_READY_TIMEOUT_SECONDS:-90}"
backup="$name.previous"

usage() {
  cat <<'EOF'
Usage: bash scripts/deploy-afterroom-prod.sh [--init-env | --dry-run | --help]
  --init-env   Create a private production .env without overwriting an existing file.
  --dry-run    Print the plan without pulling, starting Docker or reading any secrets.
  No argument  Update main, build, validate, replace one container and check /health.

  AFTERROOM_ENV_FILE                <checkout>/.env
  AFTERROOM_DOCKER_NETWORK          teddy-infra
  AFTERROOM_HOST_PORT               3055 (127.0.0.1 only)
  AFTERROOM_CONTAINER               afterroom-mono-node
  AFTERROOM_IMAGE                   afterroom-mono-node:latest
  AFTERROOM_DATA_VOLUME             afterroom-data (SQLite)
  AFTERROOM_READY_TIMEOUT_SECONDS   90
EOF
}
die() { printf '%s\n' "$*" >&2; exit 1; }
log() { printf '\n==> %s\n' "$*"; }
(( $# <= 1 )) || { usage >&2; exit 2; }
case "${1-}" in
  -h|--help) usage; exit 0 ;;
  --init-env)
    [[ ! -e $env_file && ! -L $env_file ]] || die "Already exists: $env_file"
    umask 077
    (set -C; cat "$repo/deploy/afterroom.env.example" > "$env_file") ||
      die "Cannot create $env_file. Existing files are never replaced."
    printf 'Created %s. Set AFTERROOM_OIDC_CLIENT_SECRET before deploying.\n' "$env_file"
    exit 0 ;;
  --dry-run) ;;
  '') (( $# == 0 )) || { usage >&2; exit 2; } ;;
  *) usage >&2; exit 2 ;;
esac

[[ $port =~ ^[1-9][0-9]{0,4}$ ]] && ((port <= 65535)) || die 'Invalid AFTERROOM_HOST_PORT'
[[ $timeout =~ ^[1-9][0-9]{0,3}$ ]] || die 'Invalid AFTERROOM_READY_TIMEOUT_SECONDS'
for value in "$name" "$network" "$volume"; do
  [[ $value =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] || die 'Invalid Docker container, network or volume name'
done
[[ $image != -* && $image != *[[:space:]]* ]] || die 'Invalid AFTERROOM_IMAGE'
mount="type=volume,source=$volume,target=/app/.data"
health="http://127.0.0.1:$port/health"
if [[ ${1-} == --dry-run ]]; then
  printf '%s\n' \
    "DRY RUN for https://room.lafamila.xyz" \
    "Check clean main in $repo, then git pull --ff-only origin main" \
    "Check docker network $network and exclusive use of volume $volume" \
    "Build $image from tracked files and validate --env-file $env_file offline" \
    "Keep $backup during replacement, mount $volume:/app/.data, publish 127.0.0.1:$port:3055" \
    "Start $name, verify GET $health within ${timeout}s or restore the old container"
  exit 0
fi

for tool in git docker curl; do command -v "$tool" >/dev/null || die "Missing $tool"; done
[[ -f $env_file && -r $env_file ]] || die "Missing $env_file. Run --init-env first."
[[ -d $repo/.git && -f $repo/Dockerfile ]] || die "Expected an Afterroom checkout at $repo"
lock="$repo/.git/afterroom-deploy.lock"
mkdir "$lock" || die "Deployment in progress or lock unavailable: $lock"
old='' candidate='' was_running=false cutover=false ready=false
finish() {
  local status=$? restored=true
  trap - EXIT
  trap '' INT TERM HUP
  set +e
  if ! "$ready"; then
    if [[ -n $candidate ]]; then docker rm -f "$candidate" >/dev/null || restored=false; fi
    if "$cutover" && [[ -n $old ]]; then
      if [[ $(docker inspect -f '{{.Name}}' "$old") != "/$name" ]]; then
        docker rename "$old" "$name" || restored=false
      fi
      if "$was_running"; then docker start "$old" >/dev/null || restored=false; fi
      if "$restored"; then log "Previous container restored. SQLite volume preserved."; fi
    fi
    "$restored" || printf 'Manual recovery needed. Inspect old=%s candidate=%s volume=%s\n' "$old" "$candidate" "$volume" >&2
  fi
  rm -f "$lock/image-id"
  rmdir "$lock"
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

log 'Preflight'
docker network inspect "$network" >/dev/null
lookup() { docker ps -aq --no-trunc --filter "name=^/${1//./\\.}$"; }
previous=$(lookup "$backup")
[[ -z $previous ]] || die "Inspect $backup before deploying again."
old=$(lookup "$name")
if [[ -n $old ]]; then
  owner=$(docker inspect -f '{{index .Config.Labels "xyz.lafamila.service"}}' "$old")
  old_image=$(docker inspect -f '{{.Config.Image}}' "$old")
  [[ $owner == afterroom || ${old_image%:*} == afterroom-mono-node || ${old_image%:*} == afterroom-web-node ]] ||
    die "Refusing to replace an unrelated container named $name."
  old_mount=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/.data"}}{{.Type}}:{{.Name}}{{end}}{{end}}' "$old")
  [[ $old_mount == "volume:$volume" ]] || die 'SQLite mount differs. Verify AFTERROOM_DATA_VOLUME or migrate the data first.'
  was_running=$(docker inspect -f '{{.State.Running}}' "$old")
fi
writers=$(docker ps -q --no-trunc --filter "volume=$volume")
[[ -z $writers || $writers == "$old" ]] || die "Another running container uses $volume."

log 'Update main and build the committed server and web assets'
[[ $(git -C "$repo" symbolic-ref --short HEAD) == main ]] || die 'Expected main branch.'
changes=$(git -C "$repo" status --porcelain --untracked-files=no)
[[ -z $changes ]] || die 'Tracked files have local changes.'
git -C "$repo" pull --ff-only origin main
revision=$(git -C "$repo" rev-parse HEAD)
[[ $revision == "$(git -C "$repo" rev-parse FETCH_HEAD)" ]] || die 'Local main differs from origin/main.'
# Do not move the production image tag until the new server passes readiness.
git -C "$repo" archive "$revision" Dockerfile .dockerignore package.json server public |
  docker build --iidfile "$lock/image-id" -
image_id=$(cat "$lock/image-id")
[[ $image_id =~ ^sha256:[0-9a-f]{64}$ ]] || die 'Missing Docker image ID.'

log 'Check production settings and data directory before stopping the game'
# Let Docker parse .env. The application validates the actual OIDC configuration.
docker run --rm -i --network none --env-file "$env_file" --mount "$mount" \
  --entrypoint node "$image_id" --input-type=module - <<'JS'
import { accessSync, constants } from 'node:fs'
import { createAuth } from './server/auth.mjs'
import { pixelPolicy } from './server/http.mjs'
const env = process.env
function fail(key) { console.error('Invalid production setting: ' + key); process.exit(1) }
const origin = 'https://room.lafamila.xyz'
const issuer = 'https://auth.lafamila.xyz'
for (const [key, expected] of Object.entries({
  NODE_ENV: 'production', HOST: '0.0.0.0', PORT: '3055', DATA_DIR: '/app/.data',
  PUBLIC_ORIGIN: origin, AUTH_ISSUER_URL: issuer, AUTH_PUBLIC_BASE_URL: issuer,
  AUTH_SERVICE_KEY: 'afterroom', AFTERROOM_OIDC_CLIENT_ID: 'afterroom-web',
  AFTERROOM_OIDC_REDIRECT_URI: origin + '/auth/callback',
})) if (env[key] !== expected) fail(key)
const secret = env.AFTERROOM_OIDC_CLIENT_SECRET?.trim()
if (!secret || /^(?:<|['"]|change[-_]?me|replace[-_]|example|placeholder)/i.test(secret)) fail('AFTERROOM_OIDC_CLIENT_SECRET')
for (const key of ['AUTH_API_BASE_URL', 'AUTH_JWKS_URL', 'CHAT_API_URL']) {
  let url
  try { url = new URL(env[key]) } catch { fail(key) }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      /^(?:localhost\.?|127\..*|0\.0\.0\.0|\[::1\])$/i.test(url.hostname)) fail(key)
}
try { createAuth(env) } catch { fail('OhAuth / Chat') }
try { pixelPolicy(env) } catch (error) { fail(error.message) }
accessSync(env.DATA_DIR, constants.W_OK | constants.X_OK)
JS

log 'Replace the single game process'
candidate=$(docker create --init --name "$name.candidate" --label xyz.lafamila.service=afterroom \
  --label "org.opencontainers.image.revision=$revision" --restart unless-stopped \
  --network "$network" --env-file "$env_file" --mount "$mount" \
  -p "127.0.0.1:$port:3055" "$image_id")
cutover=true
if [[ -n $old ]]; then
  if "$was_running"; then docker stop -t 30 "$old" >/dev/null; fi
  docker rename "$old" "$backup"
fi
docker rename "$candidate" "$name"
docker start "$candidate" >/dev/null
deadline=$((SECONDS + timeout))
while (( SECONDS < deadline )); do
  [[ $(docker inspect -f '{{.State.Running}}' "$candidate") == true ]] || die 'Afterroom stopped before readiness.'
  if response=$(curl --noproxy '*' -fsS --max-time 2 "$health" 2>/dev/null) && [[ $response == '{"ok":true}' ]]; then
    docker image tag "$image_id" "$image"
    ready=true
    if [[ -n $old ]]; then docker rm "$old" >/dev/null; fi
    log "Afterroom $revision ready at $health"
    exit 0
  fi
  sleep 1
done
die "Timed out waiting for $health"
