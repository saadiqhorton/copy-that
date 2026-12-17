#!/usr/bin/env node
// Makes sure node_modules matches package-lock.json, and runs `npm ci` itself when it does not.
// npm runs this before dev, build, typecheck, test and e2e (the "pre" scripts in package.json),
// so a missing install can never look like a failing check. No dependencies.
// Usage: node scripts/ensure-deps.mjs
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const readJSON = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'))

const lock = readJSON('package-lock.json')

// Only this repo's own node_modules counts. Node also looks in parent folders, which hides a
// missing install (for example in a git worktree inside another checkout). Check every package
// location in the lockfile, not just direct dependencies: a missing or stale transitive package
// can otherwise make a command fail after this guard incorrectly declares the install current.
const stale = []
for (const [location, wanted] of Object.entries(lock.packages ?? {})) {
  if (!location.startsWith('node_modules/') || !wanted.version) continue
  const file = join(root, location, 'package.json')
  const label = location.slice('node_modules/'.length)
  if (!existsSync(file)) {
    // npm legitimately omits optional packages for other platforms (and can omit optional
    // packages when configured to do so). Their absence must not cause an npm ci loop.
    if (!wanted.optional) stale.push(`${label} is not installed`)
    continue
  }
  let installed
  try {
    installed = JSON.parse(readFileSync(file, 'utf8')).version
  } catch {
    stale.push(`${label} has an unreadable package.json`)
    continue
  }
  if (installed !== wanted.version) {
    stale.push(`${label} is ${installed ?? 'unversioned'}, the lockfile wants ${wanted.version}`)
  }
}
if (!stale.length) process.exit(0)

console.log(`ensure-deps: node_modules does not match package-lock.json (${stale.slice(0, 3).join('; ')}${stale.length > 3 ? `; and ${stale.length - 3} more` : ''}).`)
console.log('ensure-deps: running `npm ci`. This is the supported fix, not a pre-existing failure.')
const r = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit' })
if (r.status !== 0) {
  console.error('ensure-deps: `npm ci` failed, so no check can run. Fix the install error above (network, Node 22, npm) and run the command again.')
  console.error('ensure-deps: do not report a typecheck, test or build failure as unrelated until `npm ci` succeeds.')
  process.exit(1)
}
