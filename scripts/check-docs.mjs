#!/usr/bin/env node
// Mechanical docs drift check: npm scripts, repo paths, ports. No dependencies.
// Usage: node scripts/check-docs.mjs [--root <dir>] [file ...]
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
let root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const files = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root') root = resolve(args[++i])
  else files.push(args[i])
}
if (!files.length) files.push('README.md', 'AGENTS.md', 'CLAUDE.md', 'CHANGELOG.md', 'docs/development.md')

const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '')
const problems = []
let checks = 0
const report = (file, line, msg) => problems.push(`${file}:${line}: ${msg}`)

// Scripts
const scripts = Object.keys(JSON.parse(read('package.json') || '{}').scripts ?? {})

// Ports from config sources
const portSources = ['vite.config.ts', 'docker/Caddyfile', 'docker-compose.yml', 'docker-compose.https.yml',
  '.env.example', 'scripts/dev-backend.sh', 'docker/server-entrypoint.sh']
const ports = new Set()
for (const f of portSources) {
  const text = read(f)
  for (const m of text.matchAll(/(?<![\d.])\d{4,5}(?![\d.])/g)) ports.add(m[0])
  if (f.startsWith('docker-compose')) for (const m of text.matchAll(/(?<![\d.])(80|443)(?![\d.])/g)) ports.add(m[1])
}

const ROOT_FILES = ['package.json', 'vite.config.ts', 'docker-compose.yml', 'docker-compose.https.yml',
  '.env.example', 'AGENTS.md', 'CHANGELOG.md', 'PLAN.md', 'README.md']
const DIRS = ['src/', 'convex/', 'docker/', 'scripts/', 'e2e/', 'docs/', 'design/', 'public/', '.github/']
const looksRepoPath = (p) => DIRS.some((d) => p.startsWith(d)) || ROOT_FILES.includes(p)

for (const file of files) {
  const text = read(file)
  if (!text) { report(file, 1, 'file not found'); continue }
  let inFence = false
  text.split('\n').forEach((line, idx) => {
    const n = idx + 1
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence

    // 1. npm scripts
    for (const m of line.matchAll(/\bnpm\s+run\s+(?:-s\s+|--silent\s+)?([A-Za-z0-9:_-]+)/g)) {
      checks++
      if (!scripts.includes(m[1])) report(file, n, `npm run ${m[1]} is not a package.json script (expected one of: ${scripts.join(', ')})`)
    }
    if (/\bnpm\s+(?:t|test)\b/.test(line)) {
      checks++
      if (!scripts.includes('test')) report(file, n, 'npm test used but package.json has no "test" script (expected a "test" script)')
    }

    // 2. paths: backticks and markdown link targets
    const cands = []
    for (const m of line.matchAll(/`([^`\s]+)`/g)) cands.push(m[1])
    for (const m of line.matchAll(/\]\(([^)\s]+)\)/g)) cands.push(m[1])
    for (let c of cands) {
      if (/^[a-z]+:\/\//.test(c) || c.startsWith('#')) continue
      c = c.replace(/#.*$/, '').replace(/^\.\//, '')
      c = c.replace(/(:\d+)+$/, '').replace(/[.,;:)\]]+$/, '')
      if (!c || /[*<>]/.test(c) || !looksRepoPath(c) || c.startsWith('e2e/out/')) continue // e2e/out is generated
      checks++
      if (!existsSync(join(root, c))) report(file, n, `path ${c} does not exist (expected an existing file or folder; check the name or update the doc)`)
    }

    // 3. ports (skip fenced code is NOT done: commands there carry ports too)
    for (const m of line.matchAll(/(?:localhost|127\.0\.0\.1):(\d+)|\bports?\s+(\d{2,5})\b/gi)) {
      const p = m[1] ?? m[2]
      checks++
      if (!ports.has(p)) report(file, n, `port ${p} not found in config (expected one of: ${[...ports].sort().join(', ')})`)
    }
  })
}

if (problems.length) {
  console.log(problems.join('\n'))
  process.exit(1)
}
console.log(`docs OK (${checks} checks)`)
