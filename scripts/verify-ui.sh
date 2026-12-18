#!/usr/bin/env bash
# Runs the browser (e2e) test against the LIVE app on a fresh backend, with no manual setup.
# It does everything the e2e test needs: starts the Docker daemon when it is not running,
# installs Chromium, makes a fresh backend, starts the Vite dev server, runs the test, and
# removes what it started. Usually run through `npm run verify:ui`, which runs the static
# checks first.
# Usage: scripts/verify-ui.sh
set -euo pipefail
cd "$(dirname "$0")/.."

BASE=http://localhost:5173
OUT=e2e/out
mkdir -p "$OUT"
LOCK_DIR="${TMPDIR:-/tmp}/copy-that-verify-ui-5173.lockdir"
STARTED_VITE=""
OWN_LOCK=0
OWN_BACKEND=0
PROJECT="$(mktemp -d "${TMPDIR:-/tmp}/copy-that-verify-XXXXXXXXXX")"
NAME="${PROJECT##*/}"
log() { echo "verify-ui: $*"; }
die() { echo "verify-ui: $*" >&2; exit 1; }

cleanup() {
  code=$?
  [ -n "$STARTED_VITE" ] && kill "$STARTED_VITE" 2>/dev/null || true
  if [ "$OWN_BACKEND" = 1 ]; then
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    docker volume rm "$NAME-data" >/dev/null 2>&1 || true
  fi
  rm -rf -- "$PROJECT"
  [ "$OWN_LOCK" = 1 ] && rmdir "$LOCK_DIR" || true
  if [ "$code" -ne 0 ]; then echo "verify-ui: FAILED (exit $code). Logs: $OUT/vite.log, and $OUT/fail.png if a step failed." >&2; fi
  exit "$code"
}
trap cleanup EXIT

# Vite and e2e/out use fixed paths, so serialize runs that use them.
mkdir "$LOCK_DIR" 2>/dev/null || die "another verify:ui invocation is running or left a lock at $LOCK_DIR."
OWN_LOCK=1

# 1. Docker daemon. "No Docker daemon" is not a reason to skip this test: start one.
if ! docker info >/dev/null 2>&1; then
  command -v dockerd >/dev/null 2>&1 || die "Docker is not installed (no docker daemon and no dockerd). Install Docker, then run this again."
  log "no Docker daemon is running, starting dockerd (log: /tmp/copy-that-dockerd.log)"
  nohup dockerd >/tmp/copy-that-dockerd.log 2>&1 &
  for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
  docker info >/dev/null 2>&1 || die "dockerd did not come up in 60 seconds. See /tmp/copy-that-dockerd.log"
  log "dockerd is running. It was left running; stop it with: pkill dockerd"
fi

# 2. Ports. Refuse to touch a backend or dev server that someone else is using.
holder() { docker ps --filter "publish=$1" --format '{{.Names}}' || true; }
for p in 3210 3211; do
  h="$(holder "$p")"
  [ -z "$h" ] || die "port $p is held by container '$h'. Stop it (docker stop $h) or finish with it first, then run this again."
done
if curl -s --max-time 3 -o /dev/null "$BASE"; then
  die "something is already serving $BASE (a dev server?). Stop it, because this run needs its own with a fresh backend."
fi

# 3. Chromium for Playwright (a no-op when it is already installed).
log "checking Chromium"
npx playwright install --only-shell chromium >/dev/null

# 4. A fresh backend: no owner account yet, which is what the e2e test needs.
docker inspect "$NAME" >/dev/null 2>&1 && die "generated backend name unexpectedly exists: $NAME"
docker volume inspect "$NAME-data" >/dev/null 2>&1 && die "generated backend volume unexpectedly exists: $NAME-data"
OWN_BACKEND=1
log "starting a fresh backend"
# Run all Convex commands in a private project, including those that load .env.local
# implicitly. Keep both the developer's credentials and the disposable key isolated.
mkdir "$PROJECT/scripts" "$PROJECT/docker"
cp -R convex package.json package-lock.json "$PROJECT/"
cp scripts/dev-backend.sh "$PROJECT/scripts/"
cp docker/bootstrap-jwks.mjs "$PROJECT/docker/"
ln -s "$PWD/node_modules" "$PROJECT/node_modules"
(
  unset CONVEX_DEPLOY_KEY CONVEX_DEPLOYMENT CONVEX_DEPLOYMENT_TOKEN CONVEX_SELF_HOSTED_URL CONVEX_SELF_HOSTED_ADMIN_KEY
  CT_DEV_CONTAINER="$NAME" CT_DEV_URL="$BASE" "$PROJECT/scripts/dev-backend.sh"
)

# 5. The dev server, so the browser talks to the real app and not a built or mocked copy.
log "starting the Vite dev server"
node_modules/.bin/vite >"$OUT/vite.log" 2>&1 &   # not npx: killing npx would leave vite running
STARTED_VITE=$!
for _ in $(seq 1 60); do curl -sf -o /dev/null "$BASE" && break; sleep 1; done
kill -0 "$STARTED_VITE" 2>/dev/null && curl -sf -o /dev/null "$BASE" || die "the dev server did not answer at $BASE. See $OUT/vite.log"

# 6. A different command against the same fresh stack (scripts/explore.sh), or the test.
if [ -n "${VERIFY_UI_COMMAND:-}" ]; then
  log "running against $BASE: $VERIFY_UI_COMMAND"
  bash -c "$VERIFY_UI_COMMAND"
  exit $?
fi
# 6. The test.
log "running the e2e test against $BASE"
BASE="$BASE" node e2e/flow.cjs
echo
log "PASSED: the live app (Vite dev server + a real Convex backend in Docker) passed every e2e step,"
log "        in the light and Midnight themes, on desktop and phone sizes. Screenshots: $OUT/"
