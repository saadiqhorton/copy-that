# Development guide

This guide takes you from a fresh clone to a running dev setup. It also covers tests, Docker builds and CI. The commands were run on Linux (x86_64, Docker Engine, Node 22). Anything not run is marked "not verified".

## Prerequisites

- Node 22 and npm.
- Docker. It runs the local Convex backend.
- `curl` and `openssl` (used by `scripts/dev-backend.sh`).
- For the e2e test only: Playwright with Chromium.

Install the dependencies:

```bash
npm ci
```

`npm ci` installs Playwright for the e2e test. Download its browser once:

```bash
npx playwright install chromium
```

## Repo layout

| Path | What it is |
| --- | --- |
| `src/` | The Vite and React single-page app. |
| `src/app/` | Screens: sign-in (`AuthScreens.tsx`), the clipboard (`Clipboard.tsx`), live items (`useItems.ts`). |
| `src/crypto/` | All encryption: key derivation, AES-GCM, file chunks, and the unit tests. |
| `src/lib/` | Auth client, formatting helpers, theme. |
| `src/ui/` | Shared components and design tokens. |
| `convex/` | Backend functions and schema (Convex). |
| `convex/auth.ts`, `auth.config.ts`, `http.ts` | Better Auth setup and its HTTP routes. |
| `convex/items.ts`, `vault.ts`, `crons.ts` | Items, the per-user encrypted key record, and the cleanup jobs. |
| `convex/convex.config.ts` | Registers the Better Auth component. |
| `convex/lib/config.ts` | Reads the instance settings from Convex env vars. |
| `convex/_generated/` | Generated types. Committed. See "Changing the backend". |
| `docker/` | `server.Dockerfile`, `web.Dockerfile`, `Caddyfile`, `server-entrypoint.sh`, `bootstrap-jwks.mjs`, `certs/`. |
| `docker-compose.yml`, `docker-compose.https.yml` | The self-hosted stack, and the optional built-in HTTPS add-on. |
| `scripts/dev-backend.sh` | Starts and configures the local dev backend. |
| `e2e/flow.cjs` | The end-to-end browser test. |
| `.github/workflows/` | `ci.yml` and `images.yml`. |
| `scripts/` | `dev-backend.sh` (above), `verify-ui.sh` (`npm run verify:ui`), `explore.sh`, `e2e-tool.sh`, `ensure-deps.mjs`, and the checks `check-docs.mjs`, `check-e2e-touched.mjs`, `check-e2e-steps.mjs`, `check-changelog.mjs`, `check-convex.mjs` with their shared `lib/branch-changes.mjs`. |
| `tests/` | Locator-only e2e tests and helpers, run with `npm run e2e:tool`. See "Regression tests with e2e". |
| `e2e.config.ts`, `e2e.bugbash.config.ts` | Config for the e2e explorer and bug bash runs. |
| `.agents/skills/e2e/` | Agent skill for the e2e tool. |
| `design/` | Design notes and tokens. |
| `docs/agents/` | The full command list (`commands.md`) and the rule table with what enforces each rule (`rules.md`), for agents. `AGENTS.md` points here. |
| `.env.example` | Settings for the Docker stack (not for dev). |
| `CHANGELOG.md` | Release notes. |

## How requests flow

In dev and in production the browser talks to one origin. Everything under `/api` is routed to Convex:

- `/api/auth/*` goes to port 3211 (Convex HTTP actions, where Better Auth runs).
- Any other `/api/*` goes to port 3210 (the sync API: WebSocket, queries, mutations, file storage).

In dev, Vite does the routing (`vite.config.ts`). In Docker, Caddy does it (`docker/Caddyfile`) and also serves the built app.

```
dev:  browser -> http://localhost:5173 (Vite) -> 127.0.0.1:3210 or :3211 (Convex container)
prod: browser -> https://your-domain (Caddy)  -> server:3210 or :3211 (Convex container)
```

The backend must know the address the browser uses. That is `CONVEX_CLOUD_ORIGIN` and `CONVEX_SITE_ORIGIN` on the container, and `SITE_URL` in Convex env. In dev it is `http://localhost:5173`.

Better Auth signs tokens with a key pair, and Convex has to check them. By default Convex would fetch the public keys from the site URL. Copy That stores the keys as a static `JWKS` Convex env var instead, so the backend never fetches them from its own public address (which can sit behind a tunnel). Dev uses the same path as production: a placeholder JWKS lets the first deploy pass, then `auth:rotateKeys` creates the real keys and they are stored as `JWKS`.

A deploy with no `JWKS` set fails (see troubleshooting). Running dev with the keys fetched from the site URL instead is not verified.

## First-time setup

Start Docker if it is not running. Then, from the repo root:

```bash
scripts/dev-backend.sh
```

It takes about 20 seconds and is safe to run again. It does this:

1. Starts a container named `copy-that-dev`, with ports 3210 and 3211 published on `127.0.0.1` and a volume `copy-that-dev-data`. It makes the instance secret once and reads it back from the container on later runs.
2. Writes `.env.local` with `CONVEX_SELF_HOSTED_URL` and `CONVEX_SELF_HOSTED_ADMIN_KEY`.
3. Sets the Convex env vars that are not set yet (see "Environment variables").
4. Creates the signing keys once.
5. Deploys the functions.

Then start the app:

```bash
npm run dev
```

Open http://localhost:5173 and create the owner account.

### Doing it by hand

Start the backend:

```bash
docker run -d --name copy-that-dev -p 127.0.0.1:3210:3210 -p 127.0.0.1:3211:3211 \
  -v copy-that-dev-data:/convex/data \
  -e INSTANCE_NAME=copy-that -e INSTANCE_SECRET=$(openssl rand -hex 32) \
  -e CONVEX_CLOUD_ORIGIN=http://localhost:5173 -e CONVEX_SITE_ORIGIN=http://localhost:5173 \
  ghcr.io/convex/convex-backend:latest
```

Make an admin key. The command prints a label line, then the key. Use the secret you passed above; read it back with `docker inspect copy-that-dev`:

```bash
docker exec copy-that-dev ./generate_key copy-that <INSTANCE_SECRET>
```

Put the key in `.env.local`, in quotes, because it contains `|`:

```
CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
CONVEX_SELF_HOSTED_ADMIN_KEY="copy-that|..."
```

Set the Convex env vars, deploy with a placeholder JWKS, create the real keys, store them and deploy again:

```bash
npx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
npx convex env set SITE_URL http://localhost:5173
npx convex env set JWKS "$(node docker/bootstrap-jwks.mjs)"
npx convex deploy -y --typecheck disable --codegen disable
npx convex env set JWKS "$(npx convex run auth:rotateKeys | node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(0, "utf8"))))')"
npx convex deploy -y --typecheck disable --codegen disable
```

### Docker on macOS and Windows

The script publishes the ports with `-p`, so it does not rely on host networking. Only Linux was tested. Docker Desktop on macOS and Windows was not verified. On Linux `--network host` also works, but Docker Desktop does not give it the same behaviour, so the script avoids it.

## The daily loop

If the backend container is stopped, start it:

```bash
docker start copy-that-dev
```

Run the app:

```bash
npm run dev
```

Edits under `src/` reload in the browser. For `convex/` changes, deploy after each change:

```bash
npx convex deploy -y --typecheck disable --codegen disable
```

Or run watch mode in a second terminal. It redeploys on save and refreshes `convex/_generated`. It works against the self-hosted backend:

```bash
npx convex dev
```

Convex commands may add `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL` to `.env.local` (the app does not read them) and append a block (between `<!-- BEGIN:convex-agent-rules -->` and `<!-- END:convex-agent-rules -->`) to `AGENTS.md` when an AI agent runs them. See the last item in "Troubleshooting".

## Changing the backend

`convex/_generated/` is committed. The Docker server deploys with codegen disabled, so it uses the committed files as they are. After you change a function signature or `convex/schema.ts`, regenerate the files:

```bash
npx convex codegen
```

Check the types:

```bash
npm run typecheck
```

Commit `convex/_generated/` together with your change. On an unchanged tree, codegen produces no diff.

## Environment variables

There are two places.

CLI settings, in `.env.local` (git-ignored, written by the script):

| Name | Meaning |
| --- | --- |
| `CONVEX_SELF_HOSTED_URL` | `http://127.0.0.1:3210` |
| `CONVEX_SELF_HOSTED_ADMIN_KEY` | Output of `generate_key`. Quote it. |

Convex env vars, set with `npx convex env set NAME value`. The backend reads them in `convex/auth.ts`, `convex/auth.config.ts` and `convex/lib/config.ts`:

| Name | Dev value | Meaning |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | random | Better Auth secret. |
| `SITE_URL` | `http://localhost:5173` | The address the browser uses. |
| `JWKS` | from `auth:rotateKeys` | Static token-signing keys. |
| `SIGNUP_MODE` | `owner` | `owner` allows only the first account. `open` allows anyone. |
| `ITEM_TTL_HOURS` | `24` | Item lifetime in hours. |
| `MAX_FILE_MB` | `0` | Per-file limit up to 16 MiB. `0` uses the 16 MiB safety cap; larger configured values are capped at 16 MiB. |
| `MAX_LIVE_MB` | `0` | Total live-item limit. `0` means unlimited. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | unset | Turn on "Continue with Google". The redirect URI is `<SITE_URL>/api/auth/callback/google`. |

List the names that are set:

```bash
npx convex env list
```

The script reads `SIGNUP_MODE`, `ITEM_TTL_HOURS`, `MAX_FILE_MB` and `MAX_LIVE_MB` from your shell the first time it runs. To change one later:

```bash
npx convex env set SIGNUP_MODE open
```

Uploads use an authenticated, short-lived ticket and a same-origin HTTP action. The action checks the actual request stream against the remaining per-user quota before storing ciphertext, then records the storage ID against that ticket. A hard 16 MiB per-file cap keeps the buffering HTTP action within Convex's runtime memory limit; the old unlimited per-file setting is no longer supported. `MAX_FILE_MB` can set a lower cap.

In Docker you do not set these by hand. Put `PUBLIC_URL`, `PORT`, `SIGNUP_MODE`, `ITEM_TTL_HOURS`, `MAX_FILE_MB`, `MAX_LIVE_MB`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` (see `.env.example`). `docker/server-entrypoint.sh` maps them onto the Convex vars on every start, using `PUBLIC_URL` as `SITE_URL`. It keeps the auth secret and the JWKS in the data volume.

## Tests

Unit tests (Vitest, in `src/crypto`):

```bash
npm test
```

Type check of the whole project:

```bash
npm run typecheck
```

Everything in one command (every `check:*` script in `package.json`, typecheck, unit tests, build). CI runs this same command:

```bash
npm run verify
```

The same, then the end-to-end browser test against the live app:

```bash
npm run verify:ui
```

`npm run verify:ui` runs the static checks, installs Chromium if needed and starts a fresh Convex backend and Vite. Keep ports 3210, 3211 and 5173 free. Each run cleans up its own backend, volume and Vite process and leaves your `.env.local` intact. Install Docker first. On Linux the script can start `dockerd` if your user has permission, and leaves the daemon running.

Before `dev`, `build`, `typecheck`, `test` and `e2e`, `scripts/ensure-deps.mjs` checks installed package versions against `package-lock.json`, including transitive dependencies. It runs `npm ci` if a required package is missing or an installed version differs. npm may omit optional packages for other platforms.

The browser test (`e2e/flow.cjs`) drives a real browser through 39 steps. They cover sign-up and the passphrase, adding, pasting, uploading and dropping items, secret text, the text preview (starts at the top, scrolls, closes with Space), key hints, a multi-chunk file, a second device, search, download, delete, copy back, lock and unlock, Keep unlocked, the Switch link, closed sign-up, the Midnight theme, the phone layout, every screen in light and Midnight on desktop and phone, the idle lock, and passphrase reset. Any page or console error fails the run. Two steps guard against UI that says one thing and does another, and five `check:` scripts in `package.json` guard the repo itself:

- "key hints on screen do what they say" presses `Ctrl K`, `Esc`, `Space` and `Ctrl V` in the live app, and reads the preview footer ("Space or Esc to close") to press each key it names. The last step fails on any key hint the screens showed that no step pressed. To add a hint, make the key work and press it in that step.
- "every screen in light and Midnight, on desktop and phone" visits sign-in, unlock, clipboard, composer, preview and search in all four combinations. It fails on a wrong theme, horizontal scroll, or text with a contrast ratio under 3:1, and saves `e2e/out/matrix-*.png`. Add new screens and dialogs to it.
- `npm run check:docs` checks that the npm scripts, repo paths and ports the docs name exist, that every `check:*` script and every file in `scripts/` is documented, and that CI runs `npm run verify`.
- `npm run check:e2e-steps` checks how `e2e/flow.cjs` is written. It fails on a duplicate step name, on a bare download wait (use `downloadAfter()`), and on Reveal or Hide found through the dialog (use `previewAction()`).
- `npm run check:changelog` also checks that `CHANGELOG.md` keeps its format (Keep a Changelog 1.1.0 and SemVer). It requires a change to `CHANGELOG.md` for changes under `src/` (except tests), `convex/` (except `_generated/`) or in `index.html`. Add a commit message line such as `Changelog-Exempt: internal rename` when nobody using the app can see the change.
- `npm run check:convex` requires every public Convex query, mutation and action to call `requireUserId` or `authComponent.safeGetAuthUser`, and `convex/_generated/api.d.ts` to list every module in `convex/`.
- `npm run check:e2e-touched` requires changes to `e2e/flow.cjs` for changes under `src/app`, `src/ui`, `src/lib` or in `index.html`. For changes a browser cannot observe, add a commit message line such as `E2E-Exempt: internal rename`. Give at least 10 characters of explanation. CI compares pull requests with their target, pushes to main with the previous revision, and feature branches with main.

To run only the browser test against an app that is already running (CI does this against the Docker stack), it needs a backend with no owner account yet:

```bash
BASE=http://localhost:5173 npm run e2e
```

A second run fails at the first step, because the owner now exists. Reset the data between runs (`verify:ui` does this for you). A failure saves `e2e/out/fail.png`.

### Regression tests with e2e

`npm run e2e:tool -- tests/regressions` runs the [e2e](https://e2e.com/docs) tests in `tests/` on the same fresh Docker backend and Vite server as `verify:ui`. `tests/auth.setup.e2e.ts` creates the owner first, and each test starts from that session and unlocks with the test passphrase. These tests use locators only, so they need no model and no API key. They cover the search, card, filter, caption, download and arrow-key fixes. They are not a merge gate; `npm run verify:ui` is. A test tagged `needs-clean-backend` expects a backend with no image items, which a fresh backend has.

### Explore and bug bash

`npm run explore` runs the [e2e](https://e2e.com/docs) explorer: an AI agent drives the live app with a goal instead of a script and reports defects it has evidence for. It uses the same fresh Docker backend and Vite server as `verify:ui`, then runs `e2e explore`. `tests/auth.setup.e2e.ts` creates the owner and passphrase first, so the explorer starts signed in on the Unlock screen.

```bash
OLLAMA_API_KEY=<your key> npm run explore -- --max-steps 4 'Try to break the composer'
```

- The model is `deepseek-v4.1-flash:cloud` through Ollama Cloud (`e2e.config.ts`). Set `OLLAMA_API_KEY`; change the model with `E2E_MODEL`. Page content goes to that provider, so the run uses throwaway data only.
- It is not a merge gate. Findings are claims: check each one in the app before you act on it. `npm run verify:ui` is still the only evidence that counts.
- Telemetry is off in `scripts/explore.sh`. The agent skill is in `.agents/skills/e2e`.

## Resetting dev data

Remove the container and its volume:

```bash
docker rm -f copy-that-dev && docker volume rm copy-that-dev-data
```

Then run the script again. It rewrites `.env.local`:

```bash
scripts/dev-backend.sh
```

## Building and running the Docker images locally

`docker/server.Dockerfile` builds the Convex backend with this app's functions. `docker/web.Dockerfile` builds the app and serves it with Caddy.

```bash
docker build -f docker/server.Dockerfile -t copy-that-server:local .
```

```bash
docker build -f docker/web.Dockerfile -t copy-that-web:local .
```

To run the whole stack from source, copy `.env.example` to `.env`, set `PUBLIC_URL=http://localhost:8080`, then:

```bash
docker compose up -d --build
```

The first start takes about a minute. Open http://localhost:8080. The optional `docker-compose.https.yml` lets Caddy get its own certificate (see the README).

Both images build, and the full stack built from them passes the e2e test (`BASE=http://localhost:8080 npm run e2e`).

`docker/certs/` is only for builds behind a TLS-inspecting proxy. Put the proxy's CA certificate there as a `.crt` file. The Dockerfiles use it for `npm ci` only. The `.crt` files are git-ignored. Leave the folder empty otherwise.

## CI and image publishing

`.github/workflows/ci.yml` runs on every push and pull request. The `check` job runs `npm ci` and `npm run verify` on Node 22, so it runs the same checks as a local run. The `e2e` job builds the Docker stack from source, waits for the server to be healthy, and runs `npm run e2e` against it; on failure it uploads `e2e/out/` and the compose logs. The e2e test fails on any page or console error, even when every step passes. `npm run check:convex` catches a Convex module missing from `convex/_generated`. It does not notice a changed function signature or schema: run `npx convex codegen` yourself.

`.github/workflows/images.yml` runs on pushes to `main`, on tags that start with `v`, and by hand. It builds the server and web images for amd64 and arm64 and pushes them to `ghcr.io/<owner>/copy-that-server` and `ghcr.io/<owner>/copy-that-web`. Tags are `latest` (from `main` only), the version and major.minor (from `v*` tags), and the commit SHA.

## Encryption in brief

Everything is encrypted in the browser. A key made from your passphrase (Argon2id) wraps a random master key. Items, file names and files are encrypted with the master key using AES-256-GCM, so the server stores only ciphertext. The code is in `src/crypto/`: `index.ts` (keys, items, file chunks), `kdf.ts` and `argon2.worker.ts` (Argon2id), and `crypto.test.ts`. Browsers only offer Web Crypto on HTTPS or `localhost`, so open dev at `localhost`, not a LAN address.

## Troubleshooting

Deploy says `Environment variable JWKS is used in auth config file but its value was not set`. The signing keys are missing. Run `scripts/dev-backend.sh`, which sets them. `npx convex env remove JWKS` is refused with a similar message, so you cannot unset it while the auth config uses it.

Deploy fails with `Invalid provider domain URL "": empty host`. The backend container was started without `CONVEX_CLOUD_ORIGIN` and `CONVEX_SITE_ORIGIN`. The container's `CONVEX_CLOUD_ORIGIN` and `CONVEX_SITE_ORIGIN` must equal the address the browser uses (`http://localhost:5173`). Recreate the container with the right origins (see "Resetting dev data").

The admin key is rejected. It must be made with the same instance secret the container was started with. The script reads that secret from the container. If you started the container yourself, make the key from your own secret, or reset and use the script.

Port 3210, 3211 or 5173 is in use. Stop what holds the port. `npm run dev` refuses to start rather than move to another port, because the backend origins are set to 5173.

`Cannot connect to the Docker daemon`. `npm run verify:ui` starts it for you. To start it by hand on a headless Linux machine: `nohup dockerd >/tmp/dockerd.log 2>&1 &`.

e2e fails at "sign-up screen shown for first visit". The backend already has an owner. Reset the dev data.

e2e says the browser is missing. Run `npx playwright install chromium`.

Types are stale after editing `convex/`. Run `npx convex codegen`, then commit `convex/_generated/`.

The Convex CLI added a block to `AGENTS.md`. When `npx convex dev` or `deploy` runs under a detected AI agent (not in CI, not with a deploy key), it creates `AGENTS.md` and `CLAUDE.md` if missing, or adds or updates only the block between `<!-- BEGIN:convex-agent-rules -->` and `<!-- END:convex-agent-rules -->`. It never overwrites other content. This repo commits its own `AGENTS.md`, and `CLAUDE.md` contains just `@AGENTS.md`, which the CLI leaves alone. Keep our text outside the markers. To stop the CLI doing this, run `npx convex ai-files disable`, which writes `aiFiles.enabled: false` to `convex.json`.
