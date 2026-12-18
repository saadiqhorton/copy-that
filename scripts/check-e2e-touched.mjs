#!/usr/bin/env node
// A UI change must come with a browser test. Fails when a branch changes the UI (src/app, src/ui,
// src/lib, index.html) but not e2e/flow.cjs, unless a commit says why with an `E2E-Exempt:` line.
// Why: a fix checked by hand, or in a static page, is not checked in the live app. The e2e test is.
// No dependencies.
// Usage: node scripts/check-e2e-touched.mjs [--base <git rev>]   (default: merge-base with origin/main or main)
import { branchChanges } from './lib/branch-changes.mjs'

const UI = [/^src\/app\//, /^src\/ui\//, /^src\/lib\//, /^index\.html$/]
const TEST = 'e2e/flow.cjs'

const { changed, exemption } = branchChanges('check-e2e-touched')

const ui = [...changed].filter((f) => UI.some((re) => re.test(f)))
if (!ui.length || changed.has(TEST)) {
  console.log(`e2e-touched OK (${ui.length ? `${TEST} changed with ${ui.length} UI file(s)` : 'no UI files changed'})`)
  process.exit(0)
}

const exempt = exemption('E2E-Exempt')
if (exempt) {
  console.log(`e2e-touched OK (exempt: ${exempt})`)
  process.exit(0)
}

console.error(`check-e2e-touched: this branch changes the UI but not ${TEST}:`)
for (const f of ui) console.error(`  ${f}`)
console.error(`
What to do:
  1. Add or extend a step in ${TEST} that fails without your change and passes with it. Drive the
     real app in the browser: press the key, click the button, resize to a phone, switch theme.
  2. Run it with: npm run verify:ui
  3. Only for a change the browser cannot observe (for example an internal rename), add a line to a
     commit message: "E2E-Exempt: <why the browser test cannot see this>" (at least 10 characters).
Checking in a static HTML page or by reading the code does not count as checking the live app.`)
process.exit(1)
