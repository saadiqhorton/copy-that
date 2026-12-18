# Contributing to Copy That

Thanks for helping. This file covers the workflow. The details live in two places:

- [docs/development.md](docs/development.md): how to set up a dev environment, the backend, tests and Docker builds.
- [AGENTS.md](AGENTS.md): the repo rules. Its "Hard rules" and "Commits and pull requests" sections apply to every contribution, whether a person or an AI agent wrote it. The full command list is in [docs/agents/commands.md](docs/agents/commands.md), and the table of rules and what enforces them is in [docs/agents/rules.md](docs/agents/rules.md).

## Set up

You need Node 22, npm and Docker.

```bash
npm ci
npx playwright install chromium
scripts/dev-backend.sh
npm run dev
```

Open http://localhost:5173. Use `localhost`, not a LAN address, because Web Crypto needs a secure context.

## Checks

Run these before you open a pull request:

- `npm run verify`: every static check (docs, e2e steps, e2e-touched, changelog, convex caller checks), then typecheck, unit tests and build. Use it for any change. [docs/agents/commands.md](docs/agents/commands.md) lists each one.
- `npm run verify:ui`: the same static checks, then the browser test against a fresh backend and app. This is the check that counts for changes under `src/`, `convex/`, `docker/` or `e2e/`. Keep ports 3210, 3211 and 5173 free, and install Docker first. The script can start `dockerd` for you on Linux.

For docs-only changes, `npm run verify` is enough. Read the last lines of the output before you report the result.

A change under `src/`, `convex/` or `index.html` needs a line under "Unreleased" in `CHANGELOG.md`. If nobody using the app can see the change (an internal rename), add a commit message line such as `Changelog-Exempt: internal rename` instead. A change a browser can observe also needs a step in `e2e/flow.cjs`, or a commit line such as `E2E-Exempt: internal rename`.

## Commits

- Make small, focused commits with a clear subject in the imperative mood, as the existing history does (for example, "Say so when a filter matches no items").
- Keep refactors and behavior changes in separate commits.
- If a change touches `src/app`, `src/ui`, `src/lib` or `index.html` but the browser test cannot observe it, add a line such as `E2E-Exempt: internal rename` to the commit message. The reason must be at least 10 characters. `npm run check:e2e-touched` checks for it.
- If you change `convex/schema.ts` or a function signature, regenerate and commit `convex/_generated/` (`npx convex codegen`).
- Never commit `.env`, `.env.local` or `docker/certs/*.crt`.

## Changelog and docs

- Add a line under "Unreleased" in [CHANGELOG.md](CHANGELOG.md) for each user-visible change.
- Update [README.md](README.md) or [docs/development.md](docs/development.md) when behavior, settings or commands change. `npm run check:docs` checks that the commands, paths and ports they name exist.

## Crypto and security

Do not weaken `src/crypto`. Keep AES-256-GCM, the Argon2id parameters and the CTB2 format. A format change needs a migration plan and a test. Never log keys, passphrases or plaintext.

Do not report security problems in a public issue. Follow [SECURITY.md](SECURITY.md).

## Pull requests

1. Open a pull request against `main`.
2. Fill in the template. It asks how you tested the change and what you did not run.
3. Name the checks you ran and quote the last line of `npm run verify:ui` (or `npm run verify` for docs-only changes).

## Questions and ideas

Open an issue for a bug or a feature request. Use the issue forms, which ask for the details we need to reproduce a bug.

## License

The project is released under the [MIT License](LICENSE). Unless you say otherwise, your contribution is licensed under the same terms.
