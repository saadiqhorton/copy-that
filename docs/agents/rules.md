# Rules and what enforces them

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
| Public Convex functions check the caller | `npm run check:convex` (it proves the call is in the function body, found through any import alias or export form. It does not prove the result is used, that it is the right check for the data touched, or that data is looked up by the caller's `userId`; those stay review) |
| No plaintext, keys or secrets leave the browser or reach logs | Review only |
| `convex/_generated/` lists every Convex module (a new or removed file needs `npx convex codegen`) | `npm run check:convex`. Changes to a function's arguments or to `schema.ts` that keep the module list are still review only |
| Docs describe behavior correctly (beyond names, paths and ports) | Review only |
