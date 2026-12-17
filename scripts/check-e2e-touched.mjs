#!/usr/bin/env node
// A UI change must come with a browser test. Fails when a branch changes the UI (src/app, src/ui,
// src/lib, index.html) but not e2e/flow.cjs, unless a commit says why with an `E2E-Exempt:` line.
// Why: a fix checked by hand, or in a static page, is not checked in the live app. The e2e test is.
// No dependencies.
// Usage: node scripts/check-e2e-touched.mjs [--base <git rev>]   (default: merge-base with origin/main or main)
import { execFileSync } from 'node:child_process'

const args = process.argv.slice(2)
const baseArg = args[args.indexOf('--base') + 1]
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const tryGit = (...a) => { try { return git(...a) } catch { return '' } }

const UI = [/^src\/app\//, /^src\/ui\//, /^src\/lib\//, /^index\.html$/]
const TEST = 'e2e/flow.cjs'

let base = ''
let firstPush = false
const explicitBase = args.includes('--base') || Boolean(process.env.CHECK_BASE)
const candidates = args.includes('--base') ? [baseArg] : process.env.CHECK_BASE ? [process.env.CHECK_BASE] : ['origin/main', 'main']
if (args.includes('--base') && (!baseArg || baseArg.startsWith('--'))) {
  console.error('check-e2e-touched: --base requires a git revision.')
  process.exit(1)
}
for (const c of candidates) {
  // An all-zero GitHub `before` SHA denotes the first push to a branch.
  // Compare it with the empty tree so every file in the initial commit counts.
  if (/^0+$/.test(c)) {
    base = git('hash-object', '-t', 'tree', '/dev/null')
    firstPush = true
    break
  }
  base = tryGit('merge-base', 'HEAD', c)
  if (base) break
  if (explicitBase) {
    console.error(`check-e2e-touched: cannot resolve explicit comparison base '${c}'.`)
    process.exit(1)
  }
}
if (!base) {
  console.error(`check-e2e-touched: cannot find a base to compare with (tried ${candidates.join(', ')}).`)
  console.error('check-e2e-touched: in CI, check out with fetch-depth: 0. Locally, pass --base <rev>.')
  process.exit(1)
}

// Committed changes since the base, plus uncommitted and untracked ones.
// Once a comparison base is selected, failures to inspect the tree must fail
// the check rather than silently appearing as an unchanged branch.
const changed = new Set([
  ...git('diff', '--name-only', base, 'HEAD').split('\n'),
  ...git('diff', '--name-only').split('\n'),
  ...git('diff', '--cached', '--name-only').split('\n'),
  ...git('ls-files', '--others', '--exclude-standard').split('\n'),
].filter(Boolean))

const ui = [...changed].filter((f) => UI.some((re) => re.test(f)))
if (!ui.length || changed.has(TEST)) {
  console.log(`e2e-touched OK (${ui.length ? `${TEST} changed with ${ui.length} UI file(s)` : 'no UI files changed'})`)
  process.exit(0)
}

const exempt = git('log', ...(firstPush ? ['HEAD'] : [`${base}..HEAD`]), '--format=%B').split('\n').find((l) => /^E2E-Exempt:\s*\S.{9,}/i.test(l))
if (exempt) {
  console.log(`e2e-touched OK (exempt: ${exempt.replace(/^E2E-Exempt:\s*/i, '')})`)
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
