# Security policy

Copy That is an end-to-end encrypted clipboard. Items are encrypted in the browser before upload, and the server stores only ciphertext. A problem that lets the server, another user, or a network attacker read plaintext, forge or move items, or sign in as someone else is the most important kind of report.

## Supported versions

| Version | Supported |
| --- | --- |
| `main` | Yes |
| 0.1.x (latest release) | Yes |
| Older releases | No |

## Reporting a vulnerability

Please do not open a public issue, pull request or discussion for a security problem.

Report it privately with GitHub's private vulnerability reporting: open the [Security tab](https://github.com/saadiqhorton/copy-that/security) of this repository and choose **Report a vulnerability**, or go directly to [new security advisory](https://github.com/saadiqhorton/copy-that/security/advisories/new).

<!-- TODO(repo-docs): enable private vulnerability reporting in the repository's Settings > Advanced Security, or name another private contact here. -->

Include:

- what you found and where (file, function, route or Docker image),
- the steps to reproduce it, or a proof of concept,
- the version or commit you tested,
- the impact as you understand it.

Do not include real passphrases, keys or the plaintext of anyone's items in a report. A test account and throwaway data are enough.

## What is in scope

- Encryption in `src/crypto/`: key derivation (Argon2id), AES-256-GCM, the CTB2 file format and the bindings of chunks, files and items to their IDs.
- Access control in the Convex functions under `convex/`: every public function must check the caller and touch only that caller's data.
- Sign-in and token checks: Better Auth in `convex/auth.ts` and `convex/auth.config.ts`, and the static `JWKS` key set.
- The Docker images and the web proxy: `docker/`, including `docker/Caddyfile` and `docker/server-entrypoint.sh`.
- Any place where plaintext, keys or passphrases could reach a server, a log or a third party.

## What is out of scope

- Problems that need access to the device or browser of the victim, or a compromised machine you control.
- The infrastructure you run around Copy That: your DNS, tunnel, reverse proxy, host operating system or Docker host, unless the Copy That configuration itself is wrong.
- A weak passphrase chosen by the user.
- Missing rate limiting. The project's status notes say it is planned for the hosted version.
- Findings from automated scanners with no demonstrated impact.

## Self-hosters

Keep your instance on the latest release. Release notes list fixes in [CHANGELOG.md](CHANGELOG.md).
