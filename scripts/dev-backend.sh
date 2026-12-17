#!/usr/bin/env bash
# Starts the local Convex backend for development and configures it. Safe to run again.
# Does: start the "copy-that-dev" container, write .env.local, set the Convex env vars,
# create the token-signing keys (JWKS) once, and deploy the functions.
# Usage: scripts/dev-backend.sh        Override any setting below by exporting it first.
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="${CT_DEV_CONTAINER:-copy-that-dev}"
WEB_URL="${CT_DEV_URL:-http://localhost:5173}"   # the address the browser uses (Vite)
IMAGE="ghcr.io/convex/convex-backend:latest"

# 1. Backend container. Ports are bound to this machine only. The secret is made once and
#    read back from the container on later runs.
if ! docker inspect "$NAME" >/dev/null 2>&1; then
  SECRET="$(openssl rand -hex 32)"
  echo "dev-backend: starting $NAME"
  docker run -d --name "$NAME" -p 127.0.0.1:3210:3210 -p 127.0.0.1:3211:3211 \
    -v "$NAME-data:/convex/data" \
    -e INSTANCE_NAME=copy-that -e INSTANCE_SECRET="$SECRET" \
    -e CONVEX_CLOUD_ORIGIN="$WEB_URL" -e CONVEX_SITE_ORIGIN="$WEB_URL" \
    -e DISABLE_BEACON=true "$IMAGE" >/dev/null
elif [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" != true ]; then
  echo "dev-backend: starting stopped $NAME"
  docker start "$NAME" >/dev/null
fi
SECRET="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$NAME" | sed -n 's/^INSTANCE_SECRET=//p')"

echo "dev-backend: waiting for the backend"
for _ in $(seq 1 120); do
  curl -sf --max-time 2 http://127.0.0.1:3210/version >/dev/null && break
  sleep 1
done
curl -sf --max-time 2 http://127.0.0.1:3210/version >/dev/null || { echo "dev-backend: backend did not become ready" >&2; exit 1; }

# 2. Admin key for the Convex CLI, in .env.local (gitignored). Quoted because it contains "|".
KEY="$(docker exec "$NAME" ./generate_key copy-that "$SECRET" | tail -n 1)"
printf 'CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210\nCONVEX_SELF_HOSTED_ADMIN_KEY="%s"\n' "$KEY" > .env.local

# 3. Settings, the same ones docker/server-entrypoint.sh sets. Existing values are kept.
setdefault() { # name value
  if [ -z "$(npx convex env get "$1" 2>/dev/null || true)" ]; then npx convex env set "$1" "$2" >/dev/null; fi
}
setdefault BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
setdefault SITE_URL "$WEB_URL"
setdefault SIGNUP_MODE "${SIGNUP_MODE:-owner}"
setdefault ITEM_TTL_HOURS "${ITEM_TTL_HOURS:-24}"
setdefault MAX_FILE_MB "${MAX_FILE_MB:-0}"
setdefault MAX_LIVE_MB "${MAX_LIVE_MB:-0}"

# 4. Signing keys, created once. A placeholder lets the first deploy pass; rotateKeys then
#    makes the real keys, which are stored as JWKS and deployed.
deploy() { npx convex deploy -y --typecheck disable --codegen disable >/dev/null; }
# A JWKS still holding the placeholder means an earlier run stopped partway: make the keys again.
CURRENT_JWKS="$(npx convex env get JWKS 2>/dev/null || true)"
if [ -z "$CURRENT_JWKS" ] || printf '%s' "$CURRENT_JWKS" | grep -q '"privateKey":"bootstrap"'; then
  echo "dev-backend: creating signing keys"
  npx convex env set JWKS "$(node docker/bootstrap-jwks.mjs)" >/dev/null
  deploy
  JWKS="$(npx convex run auth:rotateKeys | node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(0, "utf8"))))')"
  npx convex env set JWKS "$JWKS" >/dev/null
fi
echo "dev-backend: deploying functions"
deploy
echo "dev-backend: ready. Now run: npm run dev"
