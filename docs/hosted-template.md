# Hosted template: Vercel + Convex Cloud

Status: design plan, nothing built. This replaces milestone 8 in PLAN.md ("Hosted").

## Goal

Anyone can deploy their own hosted Copy That from a template. Each deployment has:

- its own name,
- an admin account (the first sign-up),
- invites by email, so the admin decides who else gets a clipboard.

The public instance of the project owner is then just one deployment of this template.

Things marked "to verify" were not confirmed in the repo or in node_modules.

## 1. One-click deploy

### Flow

1. The README has a "Deploy with Vercel" button. It clones the repo into the deployer's GitHub and creates a Vercel project (URL format to verify).
2. The deployer adds the Convex integration in Vercel (to verify: whether it can provision a Convex project and inject `CONVEX_DEPLOY_KEY` automatically). Fallback: create a Convex project by hand and paste a production deploy key into Vercel.
3. Vercel build command: `npx convex deploy --cmd 'npm run build'`. This pushes the functions to Convex Cloud, then builds the SPA. `convex deploy` sets `CONVEX_URL`-style variables for the build (exact name to verify, see below).
4. Output directory: `dist`. A `vercel.json` adds the SPA fallback rewrite to `index.html`.

### What must change in code

Today the app assumes one origin (Caddy routes `/api/auth` and Convex to the same host). On Vercel the SPA, the Convex API and the auth routes are three hosts:

| Piece | Host |
|---|---|
| SPA | `https://<name>.vercel.app` (or custom domain) |
| Convex client and storage | `https://<slug>.convex.cloud` |
| Better Auth routes (`convex/http.ts`) | `https://<slug>.convex.site` |

Changes:

- `src/main.tsx`: `new ConvexReactClient(import.meta.env.VITE_CONVEX_URL ?? window.location.origin)`.
- `src/lib/auth-client.ts`: `baseURL: import.meta.env.VITE_CONVEX_SITE_URL ?? window.location.origin`. `crossDomainClient()` is already in the plugin list, so no new plugin.
- `convex/auth.ts`: `baseURL` is already `CONVEX_SITE_URL`. `trustedOrigins: [siteUrl]` and `crossDomain({ siteUrl })` already use `SITE_URL`, so set `SITE_URL` to the Vercel URL. If the admin adds a custom domain later, allow a comma-separated `SITE_URL` (small change; to verify that `crossDomain` accepts only one `siteUrl`, its type is `{ siteUrl: string }`).
- Google redirect URI becomes `<CONVEX_SITE_URL>/api/auth/callback/google` (callback is served by Convex, to verify against the crossDomain flow).
- Vite only exposes `VITE_`-prefixed variables to the browser. If Convex's build step injects `CONVEX_URL` without the prefix, add `define` in `vite.config.ts` or set `VITE_CONVEX_URL` through the Vercel integration (to verify what `convex deploy --cmd` exports; it has a `--cmd-url-env-var-name` option to verify).
- Keep the same-origin default so the Docker build is unchanged.

### Where variables live

| Variable | Where | Notes |
|---|---|---|
| `CONVEX_DEPLOY_KEY` | Vercel (build env) | Production deploy key. |
| `VITE_CONVEX_URL` | Vercel (build env) | `*.convex.cloud` URL. |
| `VITE_CONVEX_SITE_URL` | Vercel (build env) | `*.convex.site` URL. |
| `BETTER_AUTH_SECRET` | Convex | Random 32+ bytes. Not set by us today (check: current code may rely on a default). |
| `SITE_URL` | Convex | The Vercel URL. |
| `APP_NAME`, `SIGNUP_MODE`, limits | Convex | See sections 2 to 4. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Convex | Optional. |
| `RESEND_API_KEY`, `MAIL_FROM` | Convex | Optional, for invite emails. |

`CONVEX_SITE_URL` is provided by Convex itself.

### Static JWKS on Convex Cloud

`convex/auth.ts` says the static `JWKS` exists so the backend never fetches keys from its own public URL, which may sit behind a tunnel. On Convex Cloud the `.convex.site` URL is public and stable, so the default path (keys stored by the auth component, served at `/api/auth/jwks`) should work and `JWKS` can stay unset. The code already handles that: `process.env.JWKS || undefined` in both `auth.ts` and `auth.config.ts`. To verify with a real deploy. If the default fails, the fallback is one command: `npx convex run auth:rotateKeys | npx convex env set JWKS`.

### Manual steps, listed honestly

1. Click Deploy, sign in to GitHub and Vercel.
2. Connect or create the Convex project (integration, or paste a deploy key).
3. First deploy needs `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL`. They are only known after the Convex project exists, so this may need a second deploy (to verify whether the integration fills them in).
4. In the Convex dashboard, set `BETTER_AUTH_SECRET`, `SITE_URL`, `APP_NAME`, `SIGNUP_MODE=invite`.
5. Open the site and create the admin account (first sign-up wins, so do this straight away).
6. Optional: Google keys, `RESEND_API_KEY`.

A `docs/deploy-hosted.md` guide would hold the screenshots-free step list. A tiny `scripts/setup-hosted.mjs` could print the random secret and the exact `npx convex env set` commands. It does not need to do more.

## 2. Name and branding

Setting: `APP_NAME` (default "Copy That"). Optional later: `ACCENT_COLOR` (hex), no custom icon at first.

Where it shows: browser title, sign-in and sign-up screens (`AuthScreens.tsx`), the header logo text, invite emails.

Build-time vs runtime:

- Build-time (`VITE_APP_NAME`): simplest, but changing the name means a redeploy. Static `index.html` title is right on first paint.
- Runtime from a Convex query: no rebuild, the admin changes it in one place. Costs a short flash of the default name before the query returns.

Recommendation: runtime. Extend the existing `authInfo` query (already called before sign-in) to return `appName` and `accent`. The SPA sets `document.title` and the CSS variable from it. To avoid the flash, cache the last value in `localStorage`. `index.html` keeps the neutral title "Copy That" as the fallback. Convex env vars are set in the dashboard, so no admin UI is needed in the first version. A settings form in the People sheet can come later (stored in a `settings` table, with env as default).

The name is cosmetic. The footer keeps a small "Powered by Copy That" link to the repo (licence permitting; confirm the licence).

## 3. Admin and invites

### Roles

- First account created becomes admin. Already tracked: the `members` table is filled by the `onCreate` trigger. Add `role: "admin" | "member"` there.
- `SIGNUP_MODE` gets a third value: `invite`. `owner` stays (one account only), `open` stays.

### Options compared

| Option | For | Against |
|---|---|---|
| Better Auth admin plugin | Ready roles, ban, remove user. | Does not do invites. Adds its own tables and endpoints through the Convex component (to verify it works with `@convex-dev/better-auth` 0.13). More surface than we need. |
| Better Auth organization plugin | Has invitations (`createInvitation`, accept, reject). | Models teams, roles and active organisation. We want one flat instance, so most of it is unused. Needs `sendInvitationEmail` and org tables in the component (to verify). Heavy for the job. |
| Custom `invites` table | About 150 lines. Fits the hook we already have. We control the exact rules. No new Better Auth plugin or schema migration in the component. | We write expiry, revoke and the email ourselves. |

Recommendation: custom `invites` table plus `role` on `members`. Better Auth stays as the identity layer only.

### Design

Tables in `convex/schema.ts`:

- `invites`: `email`, `tokenHash` (SHA-256 of a random 32-byte token, indexed), `expiresAt`, `invitedBy`, `usedAt?`, `revokedAt?`, `createdAt`.
- `members`: add `role`.

Flow:

1. Admin enters an email in the People sheet. A mutation checks the caller is admin, creates the token, stores only the hash and returns the link `SITE_URL/?invite=<token>` once.
2. An action sends the email (below). If there is no mail provider, the UI shows the link with a Copy button. The link is shown only at creation, since only the hash is stored.
3. The invitee opens the link. The sign-up form is shown, email prefilled and locked to the invited address.
4. The existing `databaseHooks.user.create.before` hook already calls `signupAllowed`. In `invite` mode it needs the email and a token. Check: how does the hook receive the token? Options are a Better Auth additional field on sign-up, or a cookie/header read in the hook (to verify; the hook gets only the user, so the first approach is more likely: pass `inviteToken` as an additional field and strip it before insert).
5. The check: hash matches, not expired, not used, not revoked, email equals the user's email (case-insensitive). On success mark `usedAt` in the same transaction as the insert, if the hook context allows (to verify; otherwise mark in the `onCreate` trigger, which is in the same transaction).
6. First account (no members) skips the check and becomes admin.

Google sign-up: same check, matched on the email Google returns. Email-match is why invites are tied to an address.

Invites expire after 7 days (constant, maybe config later). Admin can revoke. Resend creates a new token and revokes the old one.

### Email sending

- Provider: Resend over plain `fetch` in a Convex action (`internalAction`, `"use node"` not needed). `RESEND_API_KEY` and `MAIL_FROM` in Convex env. No new package. Resend's free tier and the sender-domain rule (a verified domain is needed to send to anyone but yourself) must be confirmed.
- Email text: short, uses `APP_NAME`, who invited, link, expiry. Plain text plus a minimal HTML part.
- No provider configured: the UI hides "Send email" and shows "Copy invite link" only. This is also the path for self-hosters.
- Provider is behind one small function `sendMail({ to, subject, text, html })`, so SMTP or another API could replace it.

### Admin UI

A "People" sheet, shown only to admins (menu item under the account menu). Same sheet style as the existing ones. Contents:

- Invite field (email) and button.
- Pending invites: email, expires, Copy link is not possible after creation, so show Resend and Revoke.
- Members: email, role, joined date, Remove.
- Remove user: deletes the account, its vault, items and storage blobs (a mutation that schedules the cleanup). Admin cannot remove themselves, and the last admin cannot be removed.
- Make admin / Remove admin on each member row. The last admin cannot be demoted.

Server checks admin on every mutation. The UI hiding is only for looks.

### Privacy statement

Each member has their own passphrase and their own encrypted vault. The admin can see who has an account (email, join date) and can remove accounts. The admin cannot read anyone's items, filenames or passphrase: the server only stores ciphertext and the keys are derived in the browser. The admin also cannot reset a member's passphrase to see their data. A forgotten passphrase means the data is gone (already true today). This sentence goes in the People sheet and in the deploy guide.

The deployer, who owns the Convex and Vercel accounts, can read the ciphertext and the metadata the server needs (sizes, times) but not content. Say that too.

## 4. Limits per instance

Existing env config (`convex/lib/config.ts`): `ITEM_TTL_HOURS`, `MAX_FILE_MB`, `MAX_LIVE_MB`. These are already enforced per user in `items.ts` (to verify the exact check). In a template deployment, set defaults that suit free tiers: `MAX_FILE_MB=50`, `MAX_LIVE_MB=500` (PLAN.md numbers).

Additions:

- Daily quota per user: `MAX_DAILY_MB`, counted from `items.bytes` created since midnight UTC. Cheap, because the `by_user_created` index exists.
- Rate limiting with `@convex-dev/rate-limiter` (not installed; to verify its API and current version). Register in `convex.config.ts` and call from the upload and create mutations with the user id as key. Starting points: 60 item creates per minute, 20 uploads per hour. Tune with real usage.
- Invite sending: rate limit per admin (for example 20 per hour) so a stolen admin session cannot spam through the deployer's mail account.
- Sign-up attempts: limit by IP is not available inside Convex mutations; rely on invite-only mode for abuse protection. In `open` mode, rate-limit the sign-up route (to verify what is possible in `http.ts`).
- Max members: `MAX_MEMBERS` (0 = unlimited), checked in the sign-up hook. Helps a deployer stay inside free tiers.

All limits are per user, not per instance, except `MAX_MEMBERS`. Settings are Convex env vars, so the deployer changes them in the dashboard without a rebuild.

## 5. Relation to the existing plan

- The project owner's public instance is one deployment of this template, with `SIGNUP_MODE=open` and Google on if they want open sign-up, or `invite` otherwise. Milestone 8 is replaced by the milestones below.
- Invite mode should also come to the self-hosted Docker version. It is the same Convex code. Only the email part differs: self-hosters without Resend use "copy invite link". Docker needs `SIGNUP_MODE`, `APP_NAME` and the optional mail variables in `.env.example` and `docker-compose.yml`. Households and small teams are a natural fit.
- `owner` mode stays the default for the Docker version; the hosted template defaults to `invite`.
- PLAN.md "Abuse protection (hosted)" and the comparison table need updating after this is approved. Do that in the same PR as milestone H1.

### Decisions

1. New copies default to `SIGNUP_MODE=invite`. Open sign-up (with Google) is opt-in.
2. Every copy shows a small "Powered by Copy That" link in the footer and on the sign-in screen. It is part of the template, not a setting.
3. Email goes through Resend. Its free plan (about 3,000 emails a month and 100 a day at last check; to verify) is far more than invites need. Sending to anyone requires a domain verified in Resend; without one, or without a key, the admin uses "Copy invite link". SMTP is not planned for v1, but `sendMail` keeps it easy to add.
4. Admins can promote a member to admin and demote another admin. The last admin cannot be demoted or removed.

## 6. Milestones

1. H1: cross-origin config (`VITE_CONVEX_URL`, `VITE_CONVEX_SITE_URL`), `vercel.json`, test a manual Vercel + Convex deploy, confirm whether `JWKS` is needed.
2. H2: `APP_NAME` runtime branding through `authInfo`, title and logo text, "Powered by Copy That" footer.
3. H3: `role` on members, `SIGNUP_MODE=invite`, `invites` table, sign-up hook check, copy-link flow, People sheet (invite, list, revoke, remove, make or remove admin).
4. H4: email sending with Resend, invite email, resend action.
5. H5: limits: daily quota, rate limiter, `MAX_MEMBERS`, invite send limit.
6. H6: Deploy button, `docs/deploy-hosted.md`, README section, `.env.example` and Docker compose updates, PLAN.md edits.
7. H7: end-to-end test: admin sign-up, invite, sign-up with link, wrong email rejected, expired and revoked links rejected, admin cannot read member items (extend `e2e/flow.cjs`).

## Files that would change

New:

- `docs/deploy-hosted.md`
- `vercel.json`
- `convex/invites.ts` (create, list, revoke, accept check, remove user)
- `convex/lib/mail.ts` (Resend call)
- `src/app/People.tsx` (sheet)
- `scripts/setup-hosted.mjs` (optional helper)

Edited:

- `convex/schema.ts` (`invites`, `members.role`)
- `convex/auth.ts` (hook, `signupAllowed` with invite check, `authInfo` fields, admin on first member)
- `convex/lib/config.ts` (`invite` mode, `appName`, `maxMembers`, daily quota)
- `convex/items.ts` (quota and rate limit calls)
- `convex/convex.config.ts` (rate limiter component)
- `package.json` (`@convex-dev/rate-limiter`)
- `src/main.tsx`, `src/lib/auth-client.ts` (env-based URLs)
- `src/app/AuthScreens.tsx` (invite link sign-up, app name)
- `src/app/App.tsx` (People menu item, title)
- `index.html` (neutral title)
- `vite.config.ts` (only if the build variable needs mapping)
- `.env.example`, `docker-compose.yml`, `README.md`, `PLAN.md`
- `e2e/flow.cjs`
