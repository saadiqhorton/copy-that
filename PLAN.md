# Copy That — Project Plan

A private, end-to-end encrypted online clipboard. Paste text, images or any file on one
machine and grab it from any other machine within 24 hours.

## Goals

- **Paste anywhere, get it anywhere.** Paste (Ctrl/Cmd+V) or drag and drop into the web app;
  the item shows up instantly on every other open session.
- **Any content.** Text, images, PDFs, documents, zips and other files.
- **Truly private.** End-to-end encrypted: the server stores only ciphertext and can never read
  item contents, file names or text.
- **Ephemeral.** Every item auto-deletes 24 hours after it is pasted.
- **Free.** Free hosted version anyone can sign up for, plus a self-hostable version with no limits.

## Non-goals (v1)

- Browser extension, desktop clipboard sync, phone share sheet (possible later).
- Sharing items with other people.
- Pinning or keeping items longer than 24 hours.
- Paid tier.

## Two ways to run it

One codebase, two deployments. Limits and sign-up rules are configuration, not code.

| | Hosted (public) | Self-hosted |
|---|---|---|
| Frontend | Vercel | Docker container (or Vercel) |
| Backend | Convex Cloud | Open-source Convex backend in Docker |
| Sign-up | Open to anyone | Can be closed / allowlist |
| Login | Google | Google and/or email + password |
| Max file size | 50 MB | Unlimited by default |
| Storage per user | 500 MB live at once (≈ per day, since items expire after 24 h) | Unlimited by default |
| Rate limiting | On | Configurable |

Budget for the hosted version: **$0, free tiers only.** If usage outgrows the free tiers,
cap new sign-ups and point people to self-hosting. (Free-tier numbers for Convex and Vercel to
be confirmed before launch.)

## Tech stack

- **Next.js (App Router) + TypeScript + Tailwind** for the web app.
- **Convex** for the database, file storage, real-time sync, scheduled cleanup and auth
  (Convex Auth with the Google provider).
- **Web Crypto API** (AES-256-GCM) for encryption, plus **Argon2id** (WASM) for turning the
  passphrase into a key.
- **@convex-dev/rate-limiter** for rate limiting.

## Login and encryption

Google sign-in can't double as an encryption key (Google never gives the app a secret only the
user knows). So there are two steps:

1. **Link Google, once per device.** Proves who you are, protects the account, cuts down spam
   accounts. The Convex Auth session is long-lived and refreshes itself, so you don't see Google
   again on that device unless you sign out.
2. **Unlock with your clipboard passphrase.** Set once, on first use. After that it is the only
   thing you type: every return visit opens on a "Welcome back" screen with your linked account,
   a passphrase field and Unlock. This passphrase is the only thing that can decrypt your items,
   and it never leaves the browser.

Day to day:

| Situation | What you do |
| --- | --- |
| First time ever | Google, then create a passphrase |
| New device | Google once, then the passphrase |
| Coming back, or after locking | Passphrase only |
| "Keep unlocked on this device" ticked | Nothing: it opens unlocked |

The clipboard locks when you press Lock in the header, after 30 minutes idle, or when the tab
closes (unless kept unlocked). Locking forgets the decrypted key but keeps the Google session, so
unlocking is passphrase only. The passphrase can't replace Google on a new device: it never
leaves the browser, so the server needs the Google link to know whose encrypted items to send.

How it works:

- On setup, the browser generates a random **master key**.
- The passphrase + a random salt go through Argon2id to make a **wrapping key**, which encrypts
  the master key. The server stores only the salt and the encrypted master key.
- Each item is encrypted in the browser with the master key (fresh random IV per item/chunk)
  before upload. Text, file names and MIME types are encrypted too.
- **Forgot the passphrase?** Reset it: a new master key is made and existing items become
  unreadable and are deleted. You lose at most 24 hours of items.

What the server can see: that you have an account, when items were added, and their encrypted
size. Nothing else.

## Data model (Convex)

- `users` — from Convex Auth (Google profile).
- `vaults` — one per user: `userId`, `kdfSalt`, `kdfParams`, `wrappedMasterKey`, `createdAt`.
- `items` — `userId`, `kind` (`text` | `file`), `encryptedMeta` (name, MIME type, text preview),
  `encryptedText?` (small text items stored inline), `storageId?` (encrypted file blob),
  `size`, `createdAt`, `expiresAt`.

## Key behaviours

- **Real-time list.** The page subscribes to the user's items query, newest first; new items
  appear on every open session within about a second.
- **Copy back.** Click an item to decrypt it and copy to the clipboard (text and images) or
  download it (files).
- **Expiry.** Each item has `expiresAt = createdAt + 24h`. Queries hide expired items, and a
  Convex cron job runs every few minutes to delete expired rows and their file blobs.
- **Quota.** On upload the server checks the real stored size (not the size the client claims)
  against the per-file limit and the user's total live storage. Over-limit uploads are deleted
  and rejected.
- **Large files.** Files are encrypted in chunks so a 50 MB file doesn't need to sit in memory
  twice.

## Speed

The goal is for pasting and copying to feel instant, even though everything is encrypted.

- **Optimistic UI.** A pasted item appears in the list immediately, with an upload progress
  ring, before the server confirms it.
- **Crypto off the main thread.** Encryption and decryption run in a Web Worker, so the page
  never stutters, even on a 50 MB file.
- **Unlock once.** The slow passphrase step (Argon2id) runs only when you unlock. After that,
  trusted devices keep the master key as a non-extractable `CryptoKey` in IndexedDB, so
  reopening the app needs no passphrase and no wait.
- **Thumbnails, not full files.** When a file is pasted, the browser makes a small encrypted
  thumbnail (images, first page of PDFs) and stores it separately. The list loads only these
  tiny previews. Full files download and decrypt only when opened or copied.
- **Live updates over WebSocket.** Convex pushes new items as they arrive, with no polling.
- **Small, fast pages.** A lean client bundle with code-splitting for heavy parts such as the
  PDF renderer and Argon2. The target is a Lighthouse performance score of 95 or higher.
- **Keyboard first.** Paste anywhere on the page with Ctrl/Cmd+V. Arrow keys move through items,
  Enter copies, Space opens a preview, and Delete removes.

## Look and feel

**Locked: the "Hybrid" direction.** See [`design/DESIGN.md`](design/DESIGN.md) and the tokens in
[`design/tokens.css`](design/tokens.css). Light theme by default, with the dark "Midnight" theme
following the system setting. Items sit in a staggered grid, ⌘K (Ctrl K on Windows, Linux and ChromeOS) opens a Midnight-style command
palette, and there's a Quick Look-style preview.

Clean, Apple-inspired design, using original artwork rather than Apple's own icons or assets.

- **Files as icons.** Each file appears as a large icon in the style of a macOS Finder icon: a
  real thumbnail for images and PDFs, and a document-style icon showing the file extension for
  everything else (ZIP, DOCX, and so on). The file name and size sit underneath.
- **Quick Look-style preview.** Press Space or click an item to open a large preview over a
  blurred background, with smooth zoom in and out. Images, PDFs, text and video play inline.
  Other file types show a large icon and file details.
- **Visual style.** System font stack (SF Pro on Apple devices), generous whitespace, soft
  rounded corners, subtle shadows, translucent frosted-glass panels, and light and dark modes
  that follow the system setting.
- **Motion.** Spring animations as items arrive and leave, with reduced motion respected.
- **Text items.** Shown as clean cards with a short preview and a one-click Copy button.

## Abuse protection (hosted)

- Google sign-in required (no anonymous accounts).
- Rate limits per user on uploads and requests.
- Size and storage caps above.
- Admin switch to close sign-ups.

## Milestones

1. **Scaffold.** Next.js + Convex project, Google sign-in, empty clipboard page.
2. **Encryption.** Passphrase setup and unlock, master key handling, crypto helpers with tests.
3. **Text items.** Paste text, encrypted list, real-time sync, copy back.
4. **Files and images.** Upload, chunked encryption, image previews, download.
5. **Expiry and limits.** Cron cleanup, quotas, rate limiting, config flags.
6. **Polish.** Empty states, errors, mobile layout, keyboard shortcuts.
7. **Self-hosting.** Docker Compose with the open-source Convex backend, setup docs.
8. **Launch.** Deploy to Vercel + Convex, README.

## What's needed from you

- A **Convex** account (free) to create the project deployment.
- A **Google Cloud OAuth client** (client ID and secret) for Google sign-in.
- A **Vercel** account connected to this GitHub repo.

I can build and test everything locally first; these are needed when it's time to deploy.
