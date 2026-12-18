#!/usr/bin/env node
// Mechanical docs drift check: npm scripts, repo paths, ports. No dependencies.
// Usage: node scripts/check-docs.mjs [--root <dir>] [file ...]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
let root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const files = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root') root = resolve(args[++i])
  else files.push(args[i])
}
if (!files.length) files.push('README.md', 'AGENTS.md', 'CLAUDE.md', 'CHANGELOG.md', 'docs/development.md', 'docs/agents/commands.md', 'docs/agents/rules.md')

const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '')
const problems = []
let checks = 0
const report = (file, line, msg) => problems.push(`${file}:${line}: ${msg}`)

// Scripts
const pkgScripts = JSON.parse(read('package.json') || '{}').scripts ?? {}
const scripts = Object.keys(pkgScripts)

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
  '.env.example', 'AGENTS.md', 'CHANGELOG.md', 'PLAN.md', 'README.md', 'e2e.config.ts', 'e2e.bugbash.config.ts']
const DIRS = ['src/', 'convex/', 'docker/', 'scripts/', 'e2e/', 'tests/', 'docs/', 'design/', 'public/', '.github/', '.agents/']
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

// 4. Lists that used to be kept in step by hand now have one source each.
//  - Every check:* script in package.json is named in AGENTS.md, docs/agents/*.md or docs/development.md.
//  - Every file in scripts/ is named in AGENTS.md, docs/agents/*.md or docs/development.md.
//  - The CI check job runs `npm run verify`, so CI and a local run are the same list of checks.
if (!files.some((f) => f !== 'README.md' && f !== 'CHANGELOG.md' && f !== 'CLAUDE.md') || files.includes('AGENTS.md')) {
  const agentDocs = ['AGENTS.md', 'docs/agents/commands.md', 'docs/agents/rules.md']
  const agents = agentDocs.map(read).join('\n'), dev = read('docs/development.md')
  for (const name of scripts.filter((n) => n.startsWith('check:'))) {
    checks++
    for (const [f, text] of [['AGENTS.md or docs/agents/*.md', agents], ['docs/development.md', dev]]) {
      if (!text.includes(`npm run ${name}`)) report(f, 1, `package.json has the script ${name}, but ${f} never says "npm run ${name}". Document what it checks and when it fails.`)
    }
  }
  const scriptsDir = join(root, 'scripts')
  if (existsSync(scriptsDir)) {
    // Every script file, in sub-folders too (scripts/lib/...), by its path under scripts/.
    const found = []
    const walkScripts = (d, prefix) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walkScripts(join(d, e.name), `${prefix}${e.name}/`)
        else if (/\.(sh|mjs|cjs|js|ts)$/.test(e.name)) found.push(`${prefix}${e.name}`)
      }
    }
    walkScripts(scriptsDir, '')
    for (const f of found) {
      checks++
      // Named directly, or run by a package.json script that the docs name ("npm run <script>").
      const viaScript = Object.entries(pkgScripts).some(([n, cmd]) => String(cmd).includes(`scripts/${f}`) && (agents.includes(`npm run ${n}`) || dev.includes(`npm run ${n}`)))
      if (!agents.includes(f) && !dev.includes(f) && !viaScript) report('AGENTS.md or docs/agents/*.md', 1, `scripts/${f} is not named in AGENTS.md, docs/agents/*.md or docs/development.md. Say what it is for, or delete it.`)
    }
  }
  const ci = read('.github/workflows/ci.yml')
  if (ci) {
    checks++
    if (!/^\s*(?:-\s*)?run:\s*npm run verify\s*$/m.test(ci)) report('.github/workflows/ci.yml', 1, 'the check job must run `npm run verify` instead of listing the checks again. Add or fix that step.')
  }
}

if (problems.length) {
  console.log(problems.join('\n'))
  process.exit(1)
}
console.log(`docs OK (${checks} checks)`)
