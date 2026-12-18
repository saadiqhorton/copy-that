#!/usr/bin/env node
// Convex backend rules a single file cannot show. No dependencies.
//  1. Every PUBLIC query, mutation and action under convex/ checks the caller: it calls
//     requireUserId (convex/lib/auth.ts) or authComponent.safeGetAuthUser. Background work uses
//     internalQuery, internalMutation or internalAction, which this check does not touch.
//  2. convex/_generated/api.d.ts lists every function module, so a new or removed module that
//     was not followed by `npx convex codegen` fails here instead of at deploy time.
// Usage: node scripts/check-convex.mjs [--root <dir>]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

let root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--root')
if (i > 0) root = resolve(process.argv[i + 1])
const dir = join(root, 'convex')

// Public functions that are meant to work signed out. Each needs a reason, an expiry date (YYYY-MM-DD)
// and a human who approved it. Add to this list only with that approval.
const PUBLIC_WITHOUT_CALLER_CHECK = {
  'auth.ts:authInfo': { reason: 'sign-in screen needs hasOwner/signupOpen before sign-in; returns no user data', expires: '2027-12-31', approvedBy: 'repo owner' },
}
const CALLER_CHECK = /\b(requireUserId|safeGetAuthUser|getAuthUser)\s*\(/

const problems = []
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/.*$/gm, '')

// Files that Convex does not treat as function modules.
const NOT_MODULES = new Set(['schema.ts', 'convex.config.ts', 'auth.config.ts'])
const modules = []
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('_') || e.name === 'node_modules') continue
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name) && !NOT_MODULES.has(relative(dir, p))) modules.push(p)
  }
}
walk(dir)

let publicCount = 0
for (const file of modules) {
  const rel = relative(dir, file)
  const src = stripComments(readFileSync(file, 'utf8'))
  const re = /export\s+const\s+(\w+)\s*=\s*(query|mutation|action)\s*\(/g
  for (const m of src.matchAll(re)) {
    publicCount++
    let depth = 1
    let j = m.index + m[0].length
    for (; j < src.length && depth > 0; j++) {
      if (src[j] === '(') depth++
      else if (src[j] === ')') depth--
    }
    const body = src.slice(m.index, j)
    const key = `${rel}:${m[1]}`
    const line = src.slice(0, m.index).split('\n').length
    if (CALLER_CHECK.test(body)) continue
    const ex = PUBLIC_WITHOUT_CALLER_CHECK[key]
    if (ex && ex.reason && ex.approvedBy && ex.expires >= new Date().toISOString().slice(0, 10)) continue
    problems.push(`convex/${rel}:${line}: public ${m[2]} "${m[1]}" does not check the caller${ex ? ` (its exception in scripts/check-convex.mjs expired on ${ex.expires})` : ''}.\n` +
      `  Mutations: call requireUserId(ctx) from convex/lib/auth.ts first. Queries: call authComponent.safeGetAuthUser(ctx) and return [] or null when signed out.\n` +
      `  Background jobs: use internalMutation, internalQuery or internalAction instead of a public function.`)
  }
}

// _generated/api.d.ts must list every module.
const apiFile = join(dir, '_generated', 'api.d.ts')
if (existsSync(apiFile)) {
  const api = readFileSync(apiFile, 'utf8')
  const listed = new Set([...api.matchAll(/^\s+"?([\w/]+)"?: typeof /gm)].map((m) => m[1]))
  const actual = new Set(modules.map((f) => relative(dir, f).replace(/\.ts$/, '')))
  for (const a of actual) if (!listed.has(a)) problems.push(`convex/_generated/api.d.ts does not list the module "${a}". Run: npx convex codegen   (then commit convex/_generated/).`)
  for (const l of listed) if (!actual.has(l)) problems.push(`convex/_generated/api.d.ts lists "${l}" but convex/${l}.ts does not exist. Run: npx convex codegen   (then commit convex/_generated/).`)
} else problems.push('convex/_generated/api.d.ts is missing. Run: npx convex codegen')

if (problems.length) {
  console.log(problems.join('\n'))
  process.exit(1)
}
console.log(`convex OK (${publicCount} public functions check the caller, ${modules.length} modules in _generated)`)
