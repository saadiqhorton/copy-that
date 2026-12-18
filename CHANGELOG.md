# Changelog

All notable changes to Copy That are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed

- `npm run e2e:tool` runs locator-only regression tests written for the e2e tool (`tests/regressions`) on a fresh backend. They are not a merge gate.
- Browser test checks that search never shows or matches the text of a secret item.
- `npm run explore` runs an AI explorer against the live app (e2e, Ollama Cloud) to hunt for defects. It is not a merge gate.
- Browser test covers short sign-up and passphrase input, wrong sign-in credentials, empty search results, and the reset-passphrase screen (including Cancel) in all four theme and device combinations.

### Fixed

- The search field is announced as a search field, not as "Close search". Text cards have their own names. Search results can be moved with the arrow keys.
- A filter with no matching items says so. The secret preview caption changes when it is revealed, and image downloads from the preview show a toast.
- Preview focus stays inside the dialog and returns on close. Preview actions remain reachable on short landscape screens.
- Confirming a character with an input method editor no longer opens a search result.
- Browser verification preserves local credentials and isolates its Docker resources.
- CI checks UI changes pushed to main against the previous revision. Dependency checks include transitive packages.
- Long text previews now scroll and start at the top.
- Space now closes the preview, as the hint says.
- The search box footer now lists only Esc. It used to promise arrow keys, Enter, Space and Delete, which did nothing there.
- Enter in the search box now opens the highlighted result, as the Enter keycap on that row says.

## [0.1.0] - 2026-12-17

### Added

- A self-hosted personal clipboard. Paste text, images or any file on one device and get it on any other device, live.
- End-to-end encryption in the browser. Your passphrase is turned into a key with Argon2id, and content is encrypted with AES-256-GCM. The server only stores ciphertext.
- Sign-in with email and password, with optional "Continue with Google".
- Owner-only sign-up by default. Set `SIGNUP_MODE=open` to allow anyone who can reach the app to sign up.
- Unlock with just your passphrase on a device you have already signed in on. "Keep unlocked on this device" skips that step too.
- A Lock button, and an automatic lock after 30 minutes idle.
- Items expire after 24 hours by default. Change this with `ITEM_TTL_HOURS`.
- Search with Cmd K or Ctrl K.
- Quick Look preview, copy back, download and delete.
- Light and dark (Midnight) themes.
- A layout for phones.
- A Docker Compose setup with a server and a web container, plus an optional built-in HTTPS add-on.
- Prebuilt images for amd64 and arm64 on GitHub Container Registry.
- An hourly cleanup that deletes uploads that were never saved as an item.
- A self-hosting guide in the README, with backup and restore steps.
- The MIT License.

### Fixed

- Resetting the passphrase on one device now locks other devices that were still using the old key.
- A rejected upload is now deleted from storage instead of being left behind.

### Security

- Each encrypted file chunk is bound to its file. Chunks from another file cannot be swapped in.
- Files, thumbnails and text are bound to their item. Stored data cannot be moved between items without detection.

[Unreleased]: https://github.com/saadiqhorton/copy-that/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/saadiqhorton/copy-that/releases/tag/v0.1.0
