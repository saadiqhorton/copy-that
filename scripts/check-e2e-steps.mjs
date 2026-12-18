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
const lines = readFileSync(file, 'utf8').split('\n')
const problems = []
const names = new Map()
lines.forEach((line, idx) => {
  const n = idx + 1
  const code = line.replace(/^\s*\/\/.*$/, '')
  const step = code.match(/^\s*await step\((['"`])(.*?)\1\s*,/)
  if (step) {
    if (names.has(step[2])) problems.push(`${file}:${n}: step name "${step[2]}" is already used on line ${names.get(step[2])}. Name each step for what it checks.`)
    else names.set(step[2], n)
  }
  if (/waitForEvent\(\s*['"]download['"]/.test(code) && !/^\s*const wait = p\.waitForEvent/.test(code)) {
    problems.push(`${file}:${n}: do not call waitForEvent('download') directly. Use: const d = await downloadAfter(page, () => <the click>)   (defined near the top of flow.cjs; it keeps a failed click from crashing Node before fail.png is written).`)
  }
  if (/\b(dlg|dialog|preview|quick)\.getByRole\(\s*'button'\s*,\s*\{\s*name:\s*'(Reveal|Hide)'/.test(code)) {
    problems.push(`${file}:${n}: Reveal and Hide are outside the dialog, in the actions bar below it. Use: previewAction(page, 'Reveal')`)
  }
})
if (problems.length) {
  console.log(problems.join('\n'))
  process.exit(1)
}
console.log(`e2e steps OK (${names.size} steps)`)
