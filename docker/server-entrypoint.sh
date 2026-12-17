#!/usr/bin/env bash
# Starts the Convex backend, then pushes Copy That's functions and settings into it.
set -euo pipefail
cd /convex
source ./read_credentials.sh   # creates and keeps INSTANCE_SECRET in the data volume

if [ -z "${PUBLIC_URL:-}" ]; then
  echo "copy-that: set PUBLIC_URL in .env (for example https://clip.example.com)" >&2
  exit 1
fi
PUBLIC_URL="${PUBLIC_URL%/}"
export CONVEX_CLOUD_ORIGIN="$PUBLIC_URL" CONVEX_SITE_ORIGIN="$PUBLIC_URL"
export DISABLE_BEACON="${DISABLE_BEACON:-true}"
rm -f /tmp/copy-that-ready

./run_backend.sh &
BACKEND=$!
trap 'kill -INT "$BACKEND" 2>/dev/null; wait "$BACKEND"' TERM INT

echo "copy-that: waiting for the backend"
until curl -sf http://127.0.0.1:3210/version >/dev/null; do
  kill -0 "$BACKEND" 2>/dev/null || { echo "copy-that: backend exited" >&2; exit 1; }
  sleep 1
done

export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
CONVEX_SELF_HOSTED_ADMIN_KEY="$(./generate_key "$INSTANCE_NAME" "$INSTANCE_SECRET")"
export CONVEX_SELF_HOSTED_ADMIN_KEY

SECRET_FILE=/convex/data/credentials/better_auth_secret
[ -s "$SECRET_FILE" ] || openssl rand -base64 32 > "$SECRET_FILE"

cd /app
setvar() { # name value: set, or remove when empty
  if [ -n "$2" ]; then npx convex env set "$1" "$2" >/dev/null
  else npx convex env remove "$1" >/dev/null 2>&1 || true; fi
}
echo "copy-that: applying settings"
setvar BETTER_AUTH_SECRET "$(cat "$SECRET_FILE")"
setvar SITE_URL "$PUBLIC_URL"
setvar SIGNUP_MODE "${SIGNUP_MODE:-owner}"
setvar ITEM_TTL_HOURS "${ITEM_TTL_HOURS:-24}"
setvar MAX_FILE_MB "${MAX_FILE_MB:-0}"
setvar MAX_LIVE_MB "${MAX_LIVE_MB:-0}"
setvar GOOGLE_CLIENT_ID "${GOOGLE_CLIENT_ID:-}"
setvar GOOGLE_CLIENT_SECRET "${GOOGLE_CLIENT_SECRET:-}"

# Token-signing keys are kept in the data volume and given to Convex as a static JWKS, so the
# backend never has to fetch them from its own public URL (which may sit behind a tunnel).
JWKS_FILE=/convex/data/credentials/jwks.json
deploy() { npx convex deploy -y --typecheck disable --codegen disable; }
if [ -s "$JWKS_FILE" ]; then
  setvar JWKS "$(cat "$JWKS_FILE")"
  echo "copy-that: deploying functions"
  deploy
else
  echo "copy-that: first start, creating signing keys"
  setvar JWKS "$(node /app/docker/bootstrap-jwks.mjs)"
  deploy
  npx convex run auth:rotateKeys | node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(0, "utf8"))))' > "$JWKS_FILE.tmp"
  mv "$JWKS_FILE.tmp" "$JWKS_FILE"
  setvar JWKS "$(cat "$JWKS_FILE")"
  deploy
fi
touch /tmp/copy-that-ready
echo "copy-that: ready at $PUBLIC_URL"
wait "$BACKEND"
