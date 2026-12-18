#!/usr/bin/env node
// A user-visible change needs a line under "Unreleased" in CHANGELOG.md. Fails when a branch changes
// the app (src/ except tests, convex/ except _generated, index.html) but not CHANGELOG.md, unless a
// commit message has a `Changelog-Exempt: <reason>` line (at least 10 characters).
// Why: AGENTS.md asked for the line, nothing checked it, and the lines were added by hand afterwards.
// It also checks that CHANGELOG.md keeps one format (Keep a Changelog 1.1.0 + SemVer) on every run, so
// the file cannot drift: header, "## [Unreleased]" first, "## [x.y.z] - YYYY-MM-DD" newest first, "###"
// sections only from Added, Changed, Deprecated, Removed, Fixed, Security in that order and never empty,
// and a compare or release link at the bottom for every version.
// No dependencies.
// Usage: node scripts/check-changelog.mjs [--base <git rev>] [--file <path>]
//   (same base rules as check-e2e-touched; --file checks another file's format only, to prove the check)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { branchChanges } from './lib/branch-changes.mjs'

const ORDER = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security']

// Returns a list of "line N: problem" strings. Empty means the format is consistent.
export function formatProblems(text) {
  const lines = text.split(/\r?\n/)
  const problems = []
  const bad = (n, msg) => problems.push(`line ${n}: ${msg}`)
  const first = lines.findIndex((l) => l.trim())
  if (lines[first] !== '# Changelog') bad(first + 1, 'the first line must be "# Changelog"')
  const links = new Set(lines.map((l) => /^\[([^\]]+)\]:\s*\S+/.exec(l)?.[1]?.toLowerCase()).filter(Boolean))
  const seen = []
  let version = null // { name, line, sections: number, bullets: number } for the open "## " block
  let section = null // { name, line, bullets } for the open "### " block
  const closeSection = () => {
    if (section && !section.bullets) bad(section.line, `section "### ${section.name}" is empty; delete it`)
    section = null
  }
  const closeVersion = () => {
    closeSection()
    version = null
  }
  const semverGt = (a, b) => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number)
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
    return false
  }
  lines.forEach((line, i) => {
    const n = i + 1
    if (/^## /.test(line)) {
      closeVersion()
      const m = /^## \[(Unreleased|\d+\.\d+\.\d+)\](?: - (\d{4}-\d{2}-\d{2}))?$/.exec(line)
      if (!m) {
        version = { name: '?', line: n } // keep reading its sections so one bad heading is one error
        return bad(n, `version heading must be "## [Unreleased]" or "## [x.y.z] - YYYY-MM-DD", got "${line}"`)
      }
      const [, name, date] = m
      if (name === 'Unreleased') {
        if (date) bad(n, '"## [Unreleased]" takes no date')
        if (seen.length) bad(n, '"## [Unreleased]" must come first')
      } else {
        if (!date || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) bad(n, `"${name}" needs a real ISO date: "## [${name}] - YYYY-MM-DD"`)
        const prev = [...seen].reverse().find((v) => v !== 'Unreleased')
        if (prev && !semverGt(prev, name)) bad(n, `versions go newest first: ${name} comes after ${prev}`)
      }
      if (seen.includes(name)) bad(n, `version ${name} appears twice`)
      if (!links.has(name.toLowerCase())) bad(n, `no link for [${name}] at the bottom: add "[${name.toLowerCase() === 'unreleased' ? 'Unreleased' : name}]: https://..."`)
      seen.push(name)
      version = { name, line: n }
    } else if (/^### /.test(line)) {
      closeSection()
      const name = line.slice(4).trim()
      if (!version) return bad(n, `"### ${name}" is outside a version`)
      if (!ORDER.includes(name)) return bad(n, `"### ${name}" is not a Keep a Changelog section (${ORDER.join(', ')})`)
      const prevSections = version.sectionNames ?? (version.sectionNames = [])
      if (prevSections.includes(name)) bad(n, `"### ${name}" appears twice in ${version.name}`)
      else if (prevSections.length && ORDER.indexOf(prevSections.at(-1)) > ORDER.indexOf(name)) bad(n, `sections go ${ORDER.join(', ')}: "${name}" comes after "${prevSections.at(-1)}"`)
      prevSections.push(name)
      section = { name, line: n, bullets: 0 }
    } else if (version && line.trim() && !/^\[[^\]]+\]:/.test(line)) {
      if (!section) bad(n, 'put entries under a "###" section (Added, Changed, Deprecated, Removed, Fixed, Security)')
      else if (/^- /.test(line)) section.bullets++
      else if (!/^\s+\S/.test(line)) bad(n, 'entries are "- " bullets; indent a continuation line')
    }
  })
  closeVersion()
  if (!seen.includes('Unreleased')) bad(1, 'there must be a "## [Unreleased]" section')
  return problems
}

const fileFlag = process.argv.indexOf('--file')
const target = fileFlag > 0 ? process.argv[fileFlag + 1] : 'CHANGELOG.md'
const problems = formatProblems(readFileSync(target, 'utf8'))
if (problems.length) {
  console.error(`check-changelog: ${target} does not follow the changelog format (Keep a Changelog 1.1.0 + SemVer):`)
  for (const p of problems) console.error(`  ${p}`)
  process.exit(1)
}
if (fileFlag > 0) {
  console.log(`changelog format OK (${target})`)
  process.exit(0)
}

const APP = [/^src\/(?!.*\.test\.tsx?$)/, /^convex\/(?!_generated\/)/, /^index\.html$/]
const FILE = 'CHANGELOG.md'

const { changed, exemption, base, firstPush } = branchChanges('check-changelog')
const app = [...changed].filter((f) => APP.some((re) => re.test(f)))

// The "- " lines under "## [Unreleased]". An edit elsewhere in the file (a typo in an old release) is not a new entry.
const unreleased = (text) => {
  const m = /^## \[Unreleased\][^\n]*\r?\n([\s\S]*?)(?=^## |^\[[^\]]+\]:\s|(?![\s\S]))/m.exec(text)
  return (m ? m[1] : '').split(/\r?\n/).filter((l) => /^- /.test(l)).map((l) => l.trim())
}
const baseText = firstPush ? '' : (() => { try { return execFileSync('git', ['show', `${base}:${FILE}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' } })()
const before = new Set(unreleased(baseText))
const added = unreleased(readFileSync(FILE, 'utf8')).filter((l) => !before.has(l))

if (!app.length || (changed.has(FILE) && added.length)) {
  console.log(`changelog OK (${app.length ? `${added.length} new line(s) under Unreleased for ${app.length} app file(s)` : 'no app files changed'})`)
  process.exit(0)
}
const exempt = exemption('Changelog-Exempt')
if (exempt) {
  console.log(`changelog OK (exempt: ${exempt})`)
  process.exit(0)
}
console.error(`check-changelog: this branch changes the app but adds no new line under "Unreleased" in ${FILE}${changed.has(FILE) ? ' (it edits the file elsewhere)' : ''}:`)
for (const f of app) console.error(`  ${f}`)
console.error(`
What to do:
  1. Add one plain sentence under "Unreleased" in ${FILE}: what a person using the app sees now.
  2. Only for a change nobody using the app can see (an internal rename, a refactor), add a line to a
     commit message: "Changelog-Exempt: <why nobody sees it>" (at least 10 characters).`)
process.exit(1)
