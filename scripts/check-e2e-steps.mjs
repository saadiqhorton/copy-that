#!/usr/bin/env node
// Rules for how e2e/flow.cjs is written, each from a mistake that cost a full verify:ui run. No dependencies.
//  1. Step names are unique: a name is the only handle a failure has.
//  2. A download is awaited only through downloadAfter(). A bare page.waitForEvent('download') whose
//     click then throws is an unhandled rejection that kills Node before fail.png is written.
//  3. Reveal and Hide live in the preview's actions bar, below the dialog, not inside it. Reach them with
//     previewAction(page, name), never through a dialog locator.
// Usage: node scripts/check-e2e-steps.mjs [file]   (default: e2e/flow.cjs)
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const file = process.argv[2] ?? join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'e2e/flow.cjs')
// Match on the whole file with comments blanked (newlines kept), so a call split over two lines or written with
// a template string is seen like any other.
const src = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const lineOf = (idx) => src.slice(0, idx).split('\n').length
const problems = []
const names = new Map()

for (const m of src.matchAll(/await\s+step\(\s*(['"`])((?:(?!\1).)*)\1\s*,/g)) {
  const n = lineOf(m.index)
  if (names.has(m[2])) problems.push(`${file}:${n}: step name "${m[2]}" is already used on line ${names.get(m[2])}. Name each step for what it checks.`)
  else names.set(m[2], n)
}

for (const m of src.matchAll(/waitForEvent\(\s*['"`]download['"`]/g)) {
  const n = lineOf(m.index)
  const line = src.split('\n')[n - 1]
  if (/^\s*const wait = p\.waitForEvent/.test(line)) continue // the one place downloadAfter() itself does it
  problems.push(`${file}:${n}: do not call waitForEvent('download') directly. Use: const d = await downloadAfter(page, () => <the click>)   (defined near the top of flow.cjs; it keeps a failed click from crashing Node before fail.png is written)`)
}

// Reveal and Hide through a dialog: a variable that holds the dialog, or a getByRole('dialog', ...) chain.
const REVEAL_HIDE = /(?:\b(?:dlg|dialog|preview|quick|sheet)\b|getByRole\(\s*['"`]dialog['"`][^;]*?)\s*\.\s*getByRole\(\s*['"`]button['"`]\s*,\s*\{\s*name:\s*['"`](?:Reveal|Hide)['"`]/g
for (const m of src.matchAll(REVEAL_HIDE)) {
  problems.push(`${file}:${lineOf(m.index)}: Reveal and Hide are outside the dialog, in the actions bar below it. Use: previewAction(page, 'Reveal')`)
}

if (problems.length) {
  console.log(problems.join('\n'))
  process.exit(1)
}
console.log(`e2e steps OK (${names.size} steps)`)
