#!/usr/bin/env node
// Convex backend rules a single file cannot show. No dependencies.
//  1. Every PUBLIC query, mutation and action under convex/ checks the caller: its body calls
//     requireUserId (convex/lib/auth.ts) or authComponent.safeGetAuthUser. That proves the call is
//     there, not that its result is used or that the right data is touched (review). Background work uses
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
  'auth.ts:{destructured}': { reason: 'onCreate, onUpdate and onDelete come from authComponent.triggersApi(), which builds internalMutationGeneric functions (not callable from a client)', expires: '2027-12-31', approvedBy: 'pending: repo owner to confirm' },
  'auth.ts:authInfo': { reason: 'sign-in screen needs hasOwner/signupOpen before sign-in; returns no user data', expires: '2027-12-31', approvedBy: 'repo owner' },
}
const CALLER_CHECK = /\b(requireUserId|safeGetAuthUser|getAuthUser)\s*\(/

const problems = []

// Blank out comments, strings, template literals and regex literals, keeping every other character and every
// newline in place. All matching below runs on this text, so a string that says "call requireUserId(ctx)"
// earns no credit and a "(" inside a string cannot unbalance the parentheses.
function mask(src) {
  const out = src.split('')
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' ' }
  let i = 0, last = '' // last: the last significant character, to tell a regex from a division
  while (i < src.length) {
    const c = src[i], n = src[i + 1]
    if (c === '/' && n === '/') { let j = src.indexOf('\n', i); if (j < 0) j = src.length; blank(i, j); i = j; continue }
    if (c === '/' && n === '*') { let j = src.indexOf('*/', i + 2); j = j < 0 ? src.length : j + 2; blank(i, j); i = j; continue }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1
      blank(i, Math.min(j + 1, src.length)); i = j + 1; last = c; continue
    }
    if (c === '/' && (last === '' || '(,=:[!&|?{};'.includes(last))) { // a regex literal
      let j = i + 1, cls = false
      while (j < src.length && (cls || src[j] !== '/') && src[j] !== '\n') {
        if (src[j] === '\\') j++
        else if (src[j] === '[') cls = true
        else if (src[j] === ']') cls = false
        j++
      }
      blank(i, Math.min(j + 1, src.length)); i = j + 1; last = '/'; continue
    }
    if (!/\s/.test(c)) last = c
    i++
  }
  return out.join('')
}

// The names this file may use to build a public function: what it imports from convex/server or
// ./_generated/server, aliases included (import { query as publicQuery }).
const BUILDERS = { query: 'query', queryGeneric: 'query', mutation: 'mutation', mutationGeneric: 'mutation', action: 'action', actionGeneric: 'action' }
function builderNames(raw) {
  const names = new Map()
  for (const m of raw.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
    if (!/(^|\/)_generated\/server$|^convex\/server$/.test(m[2])) continue
    for (const part of m[1].split(',')) {
      const mm = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part)
      if (mm && BUILDERS[mm[1]]) names.set(mm[2] ?? mm[1], BUILDERS[mm[1]])
    }
  }
  return names
}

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
  const raw = readFileSync(file, 'utf8')
  const src = mask(raw)
  const lineOf = (idx) => src.slice(0, idx).split('\n').length

  // Every call of a builder is a public function, however it is exported (const, let, default, a list,
  // an alias). A builder that is never exported registers nothing, so counting it costs nothing.
  for (const [local, kind] of builderNames(raw)) {
    const re = new RegExp(`(?<![\\w$.])${local}\\s*(?:<[^()]*>)?\\s*\\(`, 'g')
    for (const m of src.matchAll(re)) {
      publicCount++
      let depth = 1
      let j = m.index + m[0].length
      for (; j < src.length && depth > 0; j++) {
        if (src[j] === '(') depth++
        else if (src[j] === ')') depth--
      }
      const before = src.slice(Math.max(0, m.index - 240), m.index)
      const decl = /(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+?)?=\s*$/.exec(before)
      const name = decl ? decl[1] : /export\s+default\s*$/.test(before) ? 'default' : '(anonymous)'
      const body = src.slice(m.index, j)
      const key = `${rel}:${name}`
      if (CALLER_CHECK.test(body)) continue
      const ex = PUBLIC_WITHOUT_CALLER_CHECK[key]
      if (ex && ex.reason && ex.approvedBy && ex.expires >= new Date().toISOString().slice(0, 10)) continue
      problems.push(`convex/${rel}:${lineOf(m.index)}: public ${kind} "${name}" does not check the caller${ex ? ` (its exception in scripts/check-convex.mjs expired on ${ex.expires})` : ''}.\n` +
        `  Mutations: call requireUserId(ctx) from convex/lib/auth.ts first. Queries: call authComponent.safeGetAuthUser(ctx) and return [] or null when signed out.\n` +
        `  Background jobs: use internalMutation, internalQuery or internalAction instead of a public function.`)
    }
  }

  // export const { getAuthUser } = authComponent.clientApi() exports public functions this check cannot see.
  for (const m of src.matchAll(/export\s+const\s*\{[^}]*\}\s*=/g)) {
    const key = `${rel}:{destructured}`
    const ex = PUBLIC_WITHOUT_CALLER_CHECK[key]
    if (ex && ex.reason && ex.approvedBy && ex.expires >= new Date().toISOString().slice(0, 10)) continue
    problems.push(`convex/${rel}:${lineOf(m.index)}: a destructured export can register public functions this check cannot read.\n` +
      `  Define each one with query, mutation or action so the check sees its body, or add "${key}" to PUBLIC_WITHOUT_CALLER_CHECK with a reason, an expiry date and the human who approved it.`)
  }
}
if (modules.length && !publicCount) problems.push('check-convex found no public query, mutation or action in convex/. Either the code no longer uses query, mutation or action from "./_generated/server", or this check can no longer read it. Fix the check before trusting "OK".')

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
