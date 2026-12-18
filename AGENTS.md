# AGENTS.md

Instructions for AI coding agents working in this repo. Humans: see [README.md](README.md) and [docs/development.md](docs/development.md).

## Project

Copy That is a self-hostable, end-to-end encrypted personal clipboard. A Vite + React + TypeScript single-page app (`src/`) talks to a Convex backend (`convex/`). Sign-in uses Better Auth through `@convex-dev/better-auth`. Everything is encrypted in the browser, so the server stores only ciphertext.

The browser uses one origin. Everything under `/api` goes to Convex: `/api/auth/*` to port 3211 (HTTP actions, where Better Auth runs), any other `/api/*` to port 3210 (sync API). Vite does this routing in dev (`vite.config.ts`), Caddy does it in Docker (`docker/Caddyfile`). Convex checks tokens against a static `JWKS` env var, never against a fetched URL.

## Setup and commands

Every setup, dev, test and check command, with when to use each, is in [docs/agents/commands.md](docs/agents/commands.md). Read it before you run, add or change a command.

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
- `design/` (notes and tokens), `docs/` (development guide, hosted plan, `docs/agents/` with `commands.md` and `rules.md`), `PLAN.md` (product plan), `CHANGELOG.md`.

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

Each rule and what enforces it is in the table in [docs/agents/rules.md](docs/agents/rules.md). When a rule is broken and nothing catches it, add a check, then add its row there.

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
