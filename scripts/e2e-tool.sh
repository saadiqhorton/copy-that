#!/usr/bin/env bash
# Runs the e2e-tool tests (tests/**/*.e2e.ts) against the LIVE app on a fresh backend.
# Same stack as verify:ui (Docker backend, Vite, cleanup), then `e2e run`. tests/auth.setup.e2e.ts
# creates the owner first, and the tests start from that session. The tests here are locator-only:
# no model and no API key are needed. Not a merge gate: `npm run verify:ui` is.
# Usage: scripts/e2e-tool.sh [e2e run flags or test paths], e.g. scripts/e2e-tool.sh tests/regressions
set -euo pipefail
cd "$(dirname "$0")/.."
export E2E_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
args=""
for a in "$@"; do args+=" $(printf '%q' "$a")"; done
VERIFY_UI_COMMAND="npx e2e run$args" exec bash scripts/verify-ui.sh
