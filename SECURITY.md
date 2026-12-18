# Security policy

Copy That is an end-to-end encrypted clipboard: item content and file names are encrypted in the browser, and the server stores only that ciphertext. The server can still see that an account exists, the sign-in email, and for each item its kind (text, secret, image or file), its stored size, and when it was added and expires. A problem that lets the server, another user or someone on the network read your items, change them, or sign in as you is the most important kind of report.

## Reporting a vulnerability

Please do not open a public issue or pull request for a security problem.

Report it privately: open the [Security tab](https://github.com/saadiqhorton/copy-that/security) of this repository and choose **Report a vulnerability**. If you do not see that option, open an issue that says only that you have a security report, with no details, and the maintainer will arrange a private way to receive it.

Say what you found and where, how to reproduce it, and which version or commit you tested. Use a test account and throwaway data. Do not send anyone's real passphrase, keys or items.

## What counts

- The encryption in `src/crypto/`.
- Access checks in the Convex functions under `convex/`: each public function must check the caller and touch only that caller's data.
- Sign-in and token checks.
- The Docker images and web proxy in `docker/`.
- Anywhere plaintext, keys or passphrases could reach a server, a log or a third party.

Problems that need a compromised device or browser, or that are in your own hosting setup (DNS, proxy, host operating system), are out of scope.
