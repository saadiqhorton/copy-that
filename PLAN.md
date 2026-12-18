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
- **Free.** A self-hostable version with no limits (built first), plus a free hosted version
  anyone can sign up for.

## Non-goals (v1)

- Browser extension, desktop clipboard sync, phone share sheet (possible later).
- Sharing items with other people.
- Pinning or keeping items longer than 24 hours.
- Paid tier.

## Two ways to run it

One codebase, two deployments. Limits and sign-up rules are configuration, not code.
**Self-hosted is built first**; the hosted version is the same app with stricter settings.

| | Self-hosted (built first) | Hosted (public) |
|---|---|---|
| Who runs it | Anyone, with one `docker compose up` | Us, as the public instance |
| Packaging | Docker Compose: web app and the open-source Convex backend, no outside accounts | Vercel + Convex Cloud |
| Machines | Any: multi-arch images (amd64 and arm64), so a PC, NAS, VPS, Raspberry Pi or Mac | n/a |
| Who uses it | Just the owner: the first account becomes the owner and sign-up closes | Anyone can sign up |
| Login | Email + password out of the box; Google switches on if you add OAuth keys | Google |
| HTTPS | Bring your own: a Cloudflare Tunnel (recommended) or any reverse proxy. An optional Caddy add-on gets a certificate for people with open ports | Vercel |
| Max file size | Unlimited by default | 50 MB |
| Storage per user | Unlimited by default (local disk volume) | 500 MB live at once (≈ per day, since items expire after 24 h) |
| Item lifetime | 24 h by default, configurable | 24 h |
| Rate limiting | Off by default | On |

Self-hosters never touch Vercel or Convex Cloud: everything runs in their own containers.
HTTPS isn't optional: browsers only allow in-browser encryption (Web Crypto) on HTTPS or
localhost. A Cloudflare Tunnel provides it with no open ports, which is the setup we test first.
The aim is a single hostname (the web app forwards to the Convex backend). If that doesn't work
with Convex's client, the fallback is a second hostname on the same tunnel for the backend.

Why bundle the Convex backend instead of pointing self-hosters at Convex Cloud: to them it's just
one more container started by the same command. Convex Cloud would mean making an account,
deploying functions with the CLI and living with free-tier caps, which is more steps, brings
limits back and sends data (encrypted) off their machine. A separate simpler backend just for
self-hosting would mean maintaining two backends.

Budget for the hosted version: **$0, free tiers only.** If usage outgrows the free tiers,
cap new sign-ups and point people to self-hosting. (Free-tier numbers for Convex and Vercel to
be confirmed before launch.)

## Tech stack

- **Vite + React + TypeScript** for the web app: a static single-page app, so self-hosting needs
  no Node server, just Caddy serving files. Plain CSS from the design system (no Tailwind).
- **Convex** for the database, file storage, real-time sync and scheduled cleanup. The
  open-source Convex backend for self-hosting, Convex Cloud for hosted.
- **Better Auth** (through the `@convex-dev/better-auth` component) for sign-in: email +
  password, passkeys and Google from one library, each switched on by config (passkeys are not built
  yet, see Status). Chosen over Convex
  Auth because it's more complete. No library removes Google's own setup step (each install
  needs its own OAuth client and callback URL), so Google stays optional for self-hosters.
- **Docker Compose** for self-hosting, with an optional Caddy add-on for HTTPS.
- **Web Crypto API** (AES-256-GCM) for encryption, plus **Argon2id** (WASM) for turning the
  passphrase into a key.
- **@convex-dev/rate-limiter** for rate limiting (hosted milestone; self-hosted has no limits by
  default).
- **One address for everything.** Caddy sends `/api/auth/*` to Convex HTTP actions and other
  `/api/*` to the Convex sync API. Sign-in tokens are checked against a fixed key set (JWKS) that
  the server creates on first start, so the backend never has to call its own public URL.

## Login and encryption

Google sign-in can't double as an encryption key (Google never gives the app a secret only the
user knows). So there are two steps:

1. **Sign in, once per device.** Google on the hosted version; email + password
   (or Google, if configured) when self-hosted. Proves who you are and, on hosted, cuts down spam
   accounts. The Better Auth session is long-lived and refreshes itself, so you don't sign in
   again on that device unless you sign out.
2. **Unlock with your clipboard passphrase.** Set once, on first use. After that it is the only
   thing you type: every return visit opens on a "Welcome back" screen with your linked account,
   a passphrase field and Unlock. This passphrase is the only thing that can decrypt your items,
   and it never leaves the browser.

Day to day:

| Situation | What you do |
| --- | --- |
| First time ever | Sign in, then create a passphrase |
| New device | Sign in once, then the passphrase |
| Coming back, or after locking | Passphrase only |
| "Keep unlocked on this device" ticked | Nothing: it opens unlocked |

The clipboard locks when you press Lock in the header, after 30 minutes idle, or when the tab
closes (unless kept unlocked). Locking forgets the decrypted key but keeps the sign-in session, so
unlocking is passphrase only. The passphrase can't replace sign-in on a new device: it never
leaves the browser, so the server needs the account to know whose encrypted items to send.

How it works:

- On setup, the browser generates a random **master key**.
- The passphrase + a random salt go through Argon2id to make a **wrapping key**, which encrypts
  the master key. The server stores only the salt and the encrypted master key.
- Each item is encrypted in the browser with the master key (fresh random IV per item/chunk)
  before upload. Text, file names and MIME types are encrypted too.
- Files use the CTB2 format: a header with a per-file random ID, then chunks. Each chunk
  authenticates the header, its index and a last-chunk flag, so chunks can't be reordered,
  dropped or swapped between files. The encrypted item meta also binds the file, thumbnail and
  text IDs (`fid`, `thid`, `tid`) to the item.
- **Forgot the passphrase?** Reset it: a new master key is made and existing items become
  unreadable and are deleted. You lose at most 24 hours of items.

What the server can see: that you have an account, your sign-in email, each item's kind (text,
secret, image or file), when it was added and expires, and its encrypted size. Nothing else.

## Data model (Convex)

- `users` — from Better Auth.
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
- **Thumbnails, not full files.** When an image is pasted, the browser makes a small encrypted
  thumbnail and stores it separately. Other files have no thumbnail; they show a file icon.
  The list loads only these tiny previews. Full files download and decrypt only when opened or copied.
- **Live updates over WebSocket.** Convex pushes new items as they arrive, with no polling.
- **Small, fast pages.** A lean client bundle with code-splitting for heavy parts such as the
  PDF renderer and Argon2. The target is a Lighthouse performance score of 95 or higher.
- **Keyboard first.** Paste anywhere on the page with Ctrl/Cmd+V. In the Ctrl/Cmd+K search,
  arrow keys move through results and Enter opens one. On a focused item, Enter copies, Space
  opens a preview, and Delete removes.

## Look and feel

**Locked: the "Hybrid" direction.** See [`design/DESIGN.md`](design/DESIGN.md) and the tokens in
[`design/tokens.css`](design/tokens.css). The theme follows the system setting by default. A button
switches between the light theme and the dark "Midnight" theme. Items sit in a staggered grid,
⌘K (Ctrl K on Windows, Linux and ChromeOS) opens a Midnight-style command palette, and there's a
Quick Look-style preview.

Clean, Apple-inspired design, using original artwork rather than Apple's own icons or assets.

- **Files as icons.** Each file appears as a large icon in the style of a macOS Finder icon: a
  real thumbnail for images, and a document-style icon showing the file extension for
  everything else (ZIP, DOCX, and so on). The file name and size sit underneath.
- **Quick Look-style preview.** Press Space or click an item to open a large preview over a
  blurred background, with smooth zoom in and out. Images and text show inline. Other files show
  a large icon and their details. PDFs and video do not play inline yet.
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

Self-hosted first. Every milestone runs in Docker Compose from day one, so what we test is what
self-hosters get.

1. **Scaffold.** Vite + Convex project, Docker Compose (web and Convex backend) behind a Cloudflare Tunnel, Better
   Auth with email + password, owner-only sign-up, empty clipboard page.
2. **Encryption.** Passphrase setup and unlock, master key handling, crypto helpers with tests.
3. **Text items.** Paste text, encrypted list, real-time sync, copy back.
4. **Files and images.** Upload, chunked encryption, image previews, download.
5. **Expiry and limits.** Cron cleanup, configurable lifetime, quotas and rate limits as config.
6. **Polish.** Empty states, errors, mobile layout, keyboard shortcuts, optional Google.
7. **Self-host release.** Multi-arch images, `.env.example`, setup guide (domain, HTTPS, backups,
   updates), tested on amd64 and arm64.
8. **Hosted.** Google-only sign-in, limits on, deploy to Vercel + Convex Cloud.

### Status

- Milestones 1 to 7 are built and pass an end-to-end browser test (`npm run e2e`, 39 steps, `e2e/flow.cjs`) against the
  Docker stack: sign-up, passphrase, text, paste, uploads, live sync to a second device, search,
  Quick Look, download, delete, lock and unlock, sign-up closed, dark theme. A 9 MB file split
  into three chunks round-trips byte for byte in that test. The database holds only ciphertext.
- Not built: passkeys (not planned for now); rate limiting (deferred to the hosted version); a test run on a real arm64 machine (the CI
  workflow builds arm64 images but they have only been run on amd64 so far).

## What's needed from you

For self-hosting: nothing until you install it. Then a machine with Docker and a domain pointed
at it (or your own proxy or tunnel).

For hosted, later:
- A **Convex** account (free).
- A **Google Cloud OAuth client** (client ID and secret).
- A **Vercel** account connected to this GitHub repo.
