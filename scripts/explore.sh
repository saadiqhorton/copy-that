#!/usr/bin/env bash
# Runs `e2e explore` (goal-driven exploration, no test file) against the LIVE app on a fresh backend.
# Same stack as verify:ui (Docker backend, Vite, cleanup), then the explorer instead of e2e/flow.cjs.
# It starts signed in as the owner created by tests/auth.setup.e2e.ts. Not a merge gate.
# Needs OLLAMA_API_KEY (or a proxy that adds it). Usage: scripts/explore.sh ['goal'] [e2e explore flags]
#   e.g. scripts/explore.sh --max-steps 4 'Try every way to break the composer'
set -euo pipefail
cd "$(dirname "$0")/.."
export E2E_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
args=""
for a in "$@"; do args+=" $(printf '%q' "$a")"; done
VERIFY_UI_COMMAND="npx e2e explore --session owner$args" exec bash scripts/verify-ui.sh
