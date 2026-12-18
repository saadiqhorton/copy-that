# AGENTS.md

Instructions for AI coding agents working in this repo. Humans: see [README.md](README.md) and [docs/development.md](docs/development.md).

## Project

Copy That is a self-hostable, end-to-end encrypted personal clipboard. A Vite + React + TypeScript single-page app (`src/`) talks to a Convex backend (`convex/`). Sign-in uses Better Auth through `@convex-dev/better-auth`. Everything is encrypted in the browser, so the server stores only ciphertext.

The browser uses one origin. Everything under `/api` goes to Convex: `/api/auth/*` to port 3211 (HTTP actions, where Better Auth runs), any other `/api/*` to port 3210 (sync API). Vite does this routing in dev (`vite.config.ts`), Caddy does it in Docker (`docker/Caddyfile`). Convex checks tokens against a static `JWKS` env var, never against a fetched URL.

## Setup and commands

Needs Node 22, npm and Docker.

- `npm ci`: install. `npx playwright install chromium`: once, for e2e.
- `scripts/dev-backend.sh`: start and configure the local backend container (`copy-that-dev`), write `.env.local`, deploy functions. Safe to re-run.
- `npm run dev`: Vite dev server at http://localhost:5173. Use `localhost`, not a LAN address (Web Crypto needs a secure context).
- `npx convex deploy -y --typecheck disable --codegen disable`: push `convex/` changes to the dev backend.
- `npx convex codegen`: regenerate `convex/_generated/`.
- `npm run typecheck`: `tsc -b` over the whole project.
- `npm test`: Vitest unit tests (in `src/crypto`).
- `npm run build`: typecheck, then `vite build`.
- `npm run check:docs`: check that commands, paths and ports named in the docs match the repo.
- `npm run check:e2e-touched` requires changes to `e2e/flow.cjs` for changes under `src/app`, `src/ui`, `src/lib` or in `index.html`. For changes a browser cannot observe, add a commit message line such as `E2E-Exempt: internal rename`. Give at least 10 characters of explanation. CI compares pull requests with their target, pushes to main with the previous revision, and feature branches with main.
- Explore and bug bash use the `e2e` tool (`e2e.config.ts`, `tests/`), not `e2e/flow.cjs`. Read `.agents/skills/e2e/SKILL.md` before writing or running one. It is not a merge gate; `npm run verify:ui` is.
- `npm run check:e2e-steps` checks how `e2e/flow.cjs` is written: unique step names, downloads only through `downloadAfter()`, Reveal and Hide only through `previewAction()`.
- `npm run check:changelog` also checks that `CHANGELOG.md` keeps its format (Keep a Changelog 1.1.0 and SemVer). It requires a change to `CHANGELOG.md` for changes under `src/` (except tests), `convex/` (except `_generated/`) or in `index.html`. For changes nobody using the app can see, add a commit message line such as `Changelog-Exempt: internal rename` (at least 10 characters). Same base rules as `check:e2e-touched`.
- `npm run check:convex`: every public Convex query, mutation and action calls `requireUserId` or `authComponent.safeGetAuthUser`, and `convex/_generated/api.d.ts` lists every module in `convex/`. An exception goes in `PUBLIC_WITHOUT_CALLER_CHECK` in `scripts/check-convex.mjs` with a reason, an expiry date and the human who approved it.
- `npm run verify`: all the static checks above, in one command.
- `npm run verify:ui` runs the static checks, installs Chromium if needed and starts a fresh Convex backend and Vite. Keep ports 3210, 3211 and 5173 free. Each run cleans up its own backend, volume and Vite process and leaves your `.env.local` intact. Install Docker first. On Linux the script can start `dockerd` if your user has permission, and leaves the daemon running.
- `BASE=http://localhost:5173 npm run e2e`: only the browser test (`e2e/flow.cjs`), against an app you already started. CI uses this. Prefer `verify:ui`.

Before `dev`, `build`, `typecheck`, `test` and `e2e`, `scripts/ensure-deps.mjs` checks installed package versions against `package-lock.json`, including transitive dependencies. It runs `npm ci` if a required package is missing or an installed version differs. npm may omit optional packages for other platforms.

## Definition of done

- Run `npm run verify:ui` and read its last lines. For any change under `src/`, `convex/`, `docker/` or `e2e/`, that is the only evidence that counts. For docs-only changes, `npm run verify` is enough.
- "No Docker daemon" is not a blocker: `verify:ui` starts `dockerd` itself. If it still fails, report the exact error it printed, not a guess.
- A failure is yours until you have shown it also fails on a clean checkout of the base branch. Do not call a failure "pre-existing" from memory.
- UI text must not promise what the code does not do. A key hint, button label or message that names behavior needs a step in `e2e/flow.cjs` that does it in the live app. The test fails on any key hint no step presses.
- Checking a fix in a static HTML page, a screenshot of a mock, or by reading the code is not checking it. Only `verify:ui` counts, and it covers the light and Midnight themes on desktop and phone for every screen in its matrix step. A new screen or dialog goes into that matrix.
- When you report, say what you ran and quote its final line. List anything you did not run or could not check, by name (for example "keyboard shortcuts on macOS", "a 2 GB upload"). Do not write "done" while that list is not empty. Edge cases you thought of that the browser test does not cover are part of that list.

## Repo map

- `src/app/`: screens (`App.tsx`, `AuthScreens.tsx`, `Clipboard.tsx`, `useItems.ts`).
- `src/crypto/`: all encryption (`index.ts`, `kdf.ts`, `argon2.worker.ts`) and its tests (`crypto.test.ts`).
- `src/lib/`: auth client, formatting, theme. `src/ui/`: shared components and design tokens (`tokens.css`).
- `convex/`: `schema.ts`, `auth.ts`, `auth.config.ts`, `convex.config.ts`, `http.ts`, `items.ts`, `vault.ts`, `crons.ts`, `lib/auth.ts` (`requireUserId`), `lib/config.ts` (instance settings), `_generated/` (committed).
- `docker/`: `server.Dockerfile`, `web.Dockerfile`, `Caddyfile`, `server-entrypoint.sh`, `bootstrap-jwks.mjs`, `certs/` (optional proxy CA, git-ignored `.crt` files).
- `scripts/`: `dev-backend.sh` (dev backend), `verify-ui.sh` (`verify:ui`), `explore.sh` (`explore`), `e2e-tool.sh` (`e2e:tool`), `ensure-deps.mjs`, the `check-*.mjs` checks (`lib/branch-changes.mjs` is their shared base logic).
- `e2e/flow.cjs` (the merge-gate browser test), `tests/` and `e2e.config.ts`, `e2e.bugbash.config.ts` (the `e2e` tool: regression tests and explore), `.agents/skills/e2e/` (its agent skill).
- `design/` (notes and tokens), `docs/` (development guide, hosted plan), `PLAN.md` (product plan), `CHANGELOG.md`.

## Hard rules

Security:
- Plaintext item content, file names and keys never leave the browser. The server stores only ciphertext. Do not send, store or index anything readable on the server.
- Never weaken `src/crypto`. Keep AES-256-GCM, the Argon2id parameters (`DEFAULT_KDF`), and the CTB2 file format that binds every chunk to its file. Item meta binds the `fid`, `thid` and `tid` IDs. Changing a format needs a migration plan and a test.
- Never log secrets, keys, passphrases or plaintext, on the client or the server.
- Every public Convex function must check the caller and only touch that caller's data: mutations call `requireUserId` (throws when signed out); queries use `authComponent.safeGetAuthUser` and return empty or `null` when signed out (see `items.list`, `vault.get`). Look up documents by the caller's `userId` and check ownership before changing anything (see `items.remove`). Only `auth.authInfo` is intentionally public. Background jobs use `internalMutation` or `internalQuery`, never public functions.
- Convex mutations are transactional: a throw rolls back everything, including cleanup. A mutation that must keep a cleanup must not throw after it. Return a value instead (see `items.create` returning `{ error }`).

Repo hygiene:
- Regenerate and commit `convex/_generated/` with any change to `convex/schema.ts` or function signatures. The Docker server deploys with codegen disabled and uses the committed files.
- Never commit `.env`, `.env.local` or `docker/certs/*.crt`.
- Do not add dependencies unless the need is clear. Prefer the platform and existing packages.

## Conventions

- TypeScript strict. Fix type errors; do not silence them.
- Plain CSS using the tokens in `src/ui/tokens.css`. No Tailwind or CSS-in-JS.
- Every screen works in the light and Midnight (dark) themes and on phones.
- Shortcuts show ⌘ on Apple devices and Ctrl elsewhere, and accept either. Never ship a Mac-only shortcut.
- UI copy is plain and sentence case.
- Instance configuration comes from Convex env vars through `convex/lib/config.ts`. Add new settings there, then to `.env.example`, `docker/server-entrypoint.sh`, `scripts/dev-backend.sh` and docs/development.md.

## Rules and what enforces them

When a rule is broken and nothing catches it, add a check, then add the row here.

| Rule | Enforced by |
| --- | --- |
| Commands, paths and ports in docs match the repo | `npm run check:docs` (CI) |
| The real app works end to end in a browser, with no page or console errors | `npm run e2e`, which fails on any page error (CI, on the Docker stack) |
| Dependencies are installed before any check runs, so a missing install never looks like a failing check | `scripts/ensure-deps.mjs`, run by the `pre` script of `dev`, `build`, `typecheck`, `test` and `e2e` |
| The browser test can be run with one command, with no Docker daemon, backend or dev server set up by hand | `npm run verify:ui` (`scripts/verify-ui.sh` starts `dockerd`, Chromium, a fresh backend and Vite) |
| `e2e/flow.cjs` steps have unique names, wait for downloads only through `downloadAfter()` and reach the preview's action buttons only through `previewAction()` | `npm run check:e2e-steps` |
| A failed e2e step leaves `e2e/out/fail.png` even when a stray promise rejects | `unhandledRejection` handler in `e2e/flow.cjs` (exercised only by a real failure) |
| A user-visible change comes with a `CHANGELOG.md` line | `npm run check:changelog` (CI), unless a commit says `Changelog-Exempt: <reason of at least 10 characters>` |
| `CHANGELOG.md` keeps one format: Keep a Changelog 1.1.0 and SemVer (`Unreleased` first, ISO dates, newest first, sections in order and never empty, a link per version) | `npm run check:changelog` (CI), on every run |
| Every `check:*` script and every file in `scripts/` is documented, and CI runs `npm run verify` so it cannot list different checks | `npm run check:docs` (CI) |
| A UI change comes with a browser test step | `npm run check:e2e-touched` (CI), unless a commit says `E2E-Exempt: <reason of at least 10 characters>` |
| Every key hint the UI shows (`Esc`, `Space`, `Ctrl K`, ...) is pressed in the live app and does what it says | e2e steps "key hints on screen do what they say" and "every key hint on screen was pressed by a step above" |
| Every screen works in light and Midnight, on desktop and phone: theme applied, no horizontal scroll, readable text | e2e step "every screen in light and Midnight, on desktop and phone" |
| A change is reported done only with what was run and what was not | Review only (see "Definition of done") |
| Crypto formats and bindings hold (CTB2, AAD, meta IDs) | `npm test` (CI) |
| TypeScript strict, no type errors | `npm run typecheck` (CI) |
| Docker images build | CI e2e job, `images.yml` |
| Public Convex functions check the caller | `npm run check:convex` (a name-level check: that the check is the right one for the data touched, and that data is looked up by the caller's `userId`, stays review) |
| No plaintext, keys or secrets leave the browser or reach logs | Review only |
| `convex/_generated/` lists every Convex module (a new or removed file needs `npx convex codegen`) | `npm run check:convex`. Changes to a function's arguments or to `schema.ts` that keep the module list are still review only |
| Docs describe behavior correctly (beyond names, paths and ports) | Review only |

## Docker

Two images: `docker/server.Dockerfile` (Convex backend plus this app's functions) and `docker/web.Dockerfile` (built app served by Caddy). `docker/server-entrypoint.sh` starts the backend, maps `.env` settings onto Convex env vars on every start, keeps the auth secret and JWKS in the data volume, then runs `convex deploy`. The first start creates the signing keys with `auth:rotateKeys`.

Build and run the whole stack from source (needs a `.env`, see docs/development.md). This tags the local builds with the `ghcr.io/...:latest` names from `docker-compose.yml`, replacing any pulled images:

```bash
docker compose up -d --build
```

`.github/workflows/images.yml` publishes both images to GHCR from `main` and `v*` tags.

## Commits and pull requests

- Small, focused commits with a clear message. Do not mix refactors with behavior changes.
- Add a line under "Unreleased" in `CHANGELOG.md` for user-visible changes.
- Update `README.md` or docs/development.md when behavior, settings or commands change.
- State in the PR how you tested (typecheck, unit tests, e2e).

## Avoid

- Committing agent files that are not ours. The Convex CLI may append its own block to this file, see below.
- Running `npx convex dev`, `deploy`, `run` or `env` against a backend that someone else is testing against.
- Weakening or skipping crypto tests to make a change pass.

## Convex CLI and this file

When `npx convex dev` or `deploy` runs under a detected AI agent on a developer machine (not in CI, not with a deploy key), it keeps a block between `<!-- BEGIN:convex-agent-rules -->` and `<!-- END:convex-agent-rules -->` at the end of this file. It never rewrites text outside those markers, so keep our content above them and leave the markers intact. `CLAUDE.md` contains `@AGENTS.md`, so the CLI leaves it alone. To stop the CLI touching these files, run `npx convex ai-files disable` (it writes `aiFiles.enabled: false` to `convex.json`).
