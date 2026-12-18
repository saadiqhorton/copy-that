// What this branch changed, shared by the checks that compare it with its base. No dependencies.
// Base: --base <rev>, else $CHECK_BASE (CI sets it), else the merge-base with origin/main or main.
import { execFileSync } from 'node:child_process'

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const tryGit = (...a) => { try { return git(...a) } catch { return '' } }

export function branchChanges(name, args = process.argv.slice(2)) {
  const baseArg = args[args.indexOf('--base') + 1]
  let base = ''
  let firstPush = false
  const explicitBase = args.includes('--base') || Boolean(process.env.CHECK_BASE)
  const candidates = args.includes('--base') ? [baseArg] : process.env.CHECK_BASE ? [process.env.CHECK_BASE] : ['origin/main', 'main']
  if (args.includes('--base') && (!baseArg || baseArg.startsWith('--'))) {
    console.error(`${name}: --base requires a git revision.`)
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
      console.error(`${name}: cannot resolve explicit comparison base '${c}'.`)
      process.exit(1)
    }
  }
  if (!base) {
    console.error(`${name}: cannot find a base to compare with (tried ${candidates.join(', ')}).`)
    console.error(`${name}: in CI, check out with fetch-depth: 0. Locally, pass --base <rev>.`)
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

  // A commit message line such as "E2E-Exempt: <reason of at least 10 characters>".
  const exemption = (key) => {
    const re = new RegExp(`^${key}:\\s*\\S.{9,}`, 'i')
    const line = git('log', ...(firstPush ? ['HEAD'] : [`${base}..HEAD`]), '--format=%B').split('\n').find((l) => re.test(l))
    return line ? line.replace(new RegExp(`^${key}:\\s*`, 'i'), '') : ''
  }
  return { changed, exemption, base, firstPush }
}
