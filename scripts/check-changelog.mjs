#!/usr/bin/env node
// A user-visible change needs a line under "Unreleased" in CHANGELOG.md. Fails when a branch changes
// the app (src/ except tests, convex/ except _generated, index.html) but not CHANGELOG.md, unless a
// commit message has a `Changelog-Exempt: <reason>` line (at least 10 characters).
// Why: AGENTS.md asked for the line, nothing checked it, and the lines were added by hand afterwards.
// No dependencies.
// Usage: node scripts/check-changelog.mjs [--base <git rev>]   (same base rules as check-e2e-touched)
import { branchChanges } from './lib/branch-changes.mjs'

const APP = [/^src\/(?!.*\.test\.tsx?$)/, /^convex\/(?!_generated\/)/, /^index\.html$/]
const FILE = 'CHANGELOG.md'

const { changed, exemption } = branchChanges('check-changelog')
const app = [...changed].filter((f) => APP.some((re) => re.test(f)))
if (!app.length || changed.has(FILE)) {
  console.log(`changelog OK (${app.length ? `${FILE} changed with ${app.length} app file(s)` : 'no app files changed'})`)
  process.exit(0)
}
const exempt = exemption('Changelog-Exempt')
if (exempt) {
  console.log(`changelog OK (exempt: ${exempt})`)
  process.exit(0)
}
console.error(`check-changelog: this branch changes the app but not ${FILE}:`)
for (const f of app) console.error(`  ${f}`)
console.error(`
What to do:
  1. Add one plain sentence under "Unreleased" in ${FILE}: what a person using the app sees now.
  2. Only for a change nobody using the app can see (an internal rename, a refactor), add a line to a
     commit message: "Changelog-Exempt: <why nobody sees it>" (at least 10 characters).`)
process.exit(1)
