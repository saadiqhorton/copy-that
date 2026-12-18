# Commands

This is the full list of setup and check commands for agents working in this repo, and AGENTS.md points here.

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
