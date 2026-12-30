# Changelog

All notable changes to Copy That are listed here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `.txt` and `.md` files have a **Copy text** button that copies the file's text as written, with indentation, blank lines and line endings kept. **Download** stays the main button. Enter on a focused card copies too.

### Security

- Unlock rejects vault records with unsafe Argon2id settings before starting key derivation.
- File uploads now use owner-bound, one-time tickets and enforce actual request bytes before storage. Uploads have a hard 16 MiB per-file cap; `MAX_FILE_MB` can lower it, and `0` uses the cap.
- Completed but unused uploads count against live quota and expire after 15 minutes.

## [0.2.0] - 2026-12-18

### Added

- Search results can be moved with the arrow keys (↑ and ↓). (#8)

### Fixed

- The search field is announced as a search field, not as "Close search". Text cards have their own names for screen readers. (#8)
- A filter with no matching items now says so, instead of showing a blank list. (#8)
- The secret preview caption changes when the secret is revealed or hidden again. (#8)
- Downloading from an image preview now shows a confirmation. (#8)
- Preview focus stays inside the dialog and returns on close. Preview actions remain reachable on short landscape screens. (#7)
- Confirming a character with an input method editor no longer opens a search result. (#7)
- Long text previews now scroll and start at the top. (#7)
- Space now closes the preview, as the hint says. (#7)
- The search box footer lists only keys that work. Enter in the search box now opens the highlighted result, as the Enter keycap on that row says. (#7)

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

[Unreleased]: https://github.com/saadiqhorton/copy-that/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/saadiqhorton/copy-that/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/saadiqhorton/copy-that/releases/tag/v0.1.0
