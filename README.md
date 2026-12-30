# Copy That

Copy That is a self-hostable, end-to-end encrypted personal clipboard. Paste text, images or any file on one device and get it on any other device, live.

Items are encrypted in the browser before upload. The key comes from your passphrase using Argon2id, and the cipher is AES-256-GCM. The server stores ciphertext. It cannot see your content, and it cannot see file names. It can see that you have an account, your sign-in email, and for each item its kind (text, secret, image or file), its stored size, and when it was added and expires. Files are encrypted in chunks that are tied to their file, so they can't be reordered or swapped.

Items delete themselves after 24 hours. You can change this with `ITEM_TTL_HOURS`. Uploads that never become an item are cleaned up after an hour.

## Features

- Paste with ⌘V / Ctrl V anywhere on the page, drag and drop files, use Upload, or create New text.
- New text has an option to hide secrets until you reveal them.
- Search with ⌘K / Ctrl K.
- Quick Look preview, copy back, download and delete. `.txt` and `.md` files can be copied as text, formatting intact.
- Light and Midnight (dark) themes.
- Lock button. The app also locks after 30 minutes idle.

## Sign in

Sign in with email and password. The first account becomes the owner. When `SIGNUP_MODE=owner` (the default), sign-up closes after that.

You can also turn on "Continue with Google" by setting `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Create an OAuth client in Google Cloud Console with this redirect URI:

```
<PUBLIC_URL>/api/auth/callback/google
```

Replace `<PUBLIC_URL>` with your address, for example `https://clip.example.com/api/auth/callback/google`.

You sign in once per device. After that, the clipboard passphrase is the only thing you type. "Keep unlocked on this device" skips that too.

If you forget your passphrase, you can reset it. A reset deletes current items (at most 24 hours' worth), because nobody can recover them.

## Requirements

- A machine with Docker and Docker Compose. It can be amd64 or arm64: a PC, NAS, VPS, Raspberry Pi 4 or 5, or a Mac.
- HTTPS for the address you open. Browsers only allow in-browser encryption on HTTPS or on localhost.

## Quick start

Download the compose file and the example settings file:

```bash
curl -fsSLO https://raw.githubusercontent.com/saadiqhorton/copy-that/main/docker-compose.yml
curl -fsSLO https://raw.githubusercontent.com/saadiqhorton/copy-that/main/.env.example
```

Create your settings file:

```bash
cp .env.example .env
```

Edit `.env` and set `PUBLIC_URL` to the HTTPS address you will open Copy That at.

Start it:

```bash
docker compose up -d
```

The first start takes a minute. It sets up the database and the signing keys. Open `PUBLIC_URL` in a browser and create your account.

## HTTPS options

Copy That needs an HTTPS address. Pick one of these.

### 1. Cloudflare Tunnel (recommended)

This option needs no open ports.

1. In Cloudflare Zero Trust, create a tunnel.
2. Add a public hostname, for example `clip.example.com`. Point it at `http://localhost:8080`, or at `http://<host-ip>:PORT` if the tunnel runs on another machine.
3. In `.env`, set `PUBLIC_URL=https://clip.example.com`.

Uploads are capped at 16 MiB so the backend can check actual bytes before storing a file. Set `MAX_FILE_MB` to a lower value if your proxy has a smaller limit; `0` uses the 16 MiB cap. This is below Cloudflare's 100 MB per-request limit on its free plan.

### 2. Your own reverse proxy

Use Nginx, Traefik, Caddy or another proxy. Proxy everything, including WebSockets, to the web container's port (`PORT`, default 8080).

### 3. Built-in Caddy HTTPS

The `docker-compose.https.yml` file lets Caddy get an HTTPS certificate itself. This option needs ports 80 and 443 open to the internet and `DOMAIN` set in `.env`.

Download the file:

```bash
curl -fsSLO https://raw.githubusercontent.com/saadiqhorton/copy-that/main/docker-compose.https.yml
```

Start with both files:

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d
```

### Trying it on one machine

To test on the same machine only, set `PUBLIC_URL=http://localhost:8080`. This works for local testing only. Other devices cannot use encryption over plain HTTP.

## Settings

These are the variables in `.env`. Set them before you start, or change them and run `docker compose up -d` again.

| Variable | Default | What it does |
| --- | --- | --- |
| `PUBLIC_URL` | `https://clip.example.com` | The address you open Copy That at. Must be HTTPS, or `http://localhost` for testing. |
| `PORT` | `8080` | Port the web container listens on, on this machine. Point your tunnel or proxy here. |
| `SIGNUP_MODE` | `owner` | `owner` allows only the first account (just you). `open` allows anyone who can reach it to sign up. |
| `ITEM_TTL_HOURS` | `24` | How long items live, in hours. |
| `MAX_FILE_MB` | `0` | Largest allowed file, in MB, up to a hard 16 MiB cap. `0` uses the cap. |
| `MAX_LIVE_MB` | `0` | Total size allowed for items that are still live, in MB. `0` means unlimited. |
| `GOOGLE_CLIENT_ID` | empty | Google OAuth client ID. Set it with `GOOGLE_CLIENT_SECRET` to turn on "Continue with Google". |
| `GOOGLE_CLIENT_SECRET` | empty | Google OAuth client secret. |
| `DOMAIN` | not set | Only for `docker-compose.https.yml`. The domain Caddy gets a certificate for, for example `clip.example.com`. |
| `COPY_THAT_VERSION` | `latest` | Image tag to run. Read by `docker-compose.yml`. It is not in `.env.example`. |

## Updating

```bash
docker compose pull && docker compose up -d
```

Prebuilt `amd64` and `arm64` images are published to `ghcr.io/saadiqhorton/copy-that-server` and `ghcr.io/saadiqhorton/copy-that-web`. `latest` follows `main`. Each release also has a version tag, such as `0.1.0` and `0.1`. To stay on a release, add it to `.env`, then pull and start again:

```bash
COPY_THAT_VERSION=0.2.0
```

See [CHANGELOG.md](CHANGELOG.md) for what changed in each release.

## Backup and restore

Your data is in the `data` Docker volume. Items expire anyway, but the volume also holds your account, keys and settings. Back it up if you want to keep your account.

Run these from the folder with `docker-compose.yml`.

### Back up

Stop the stack so the backup is consistent, save the volume to `copy-that-data.tgz`, then start again:

```bash
docker compose stop
```

```bash
docker run --rm -v copy-that_data:/data -v "$PWD":/backup alpine tar czf /backup/copy-that-data.tgz -C /data .
```

```bash
docker compose start
```

### Restore

This replaces everything in the volume with the backup. On a new machine, copy your `.env` there first and keep the same `PUBLIC_URL`. The backup holds the sign-in keys, so you sign in with the same account and unlock with the same passphrase.

Create the containers and the volume without starting them:

```bash
docker compose stop && docker compose create
```

Empty the volume and unpack the backup into it:

```bash
docker run --rm -v copy-that_data:/data -v "$PWD":/backup alpine sh -c 'rm -rf /data/* /data/.[!.]* /data/..?* ; tar xzf /backup/copy-that-data.tgz -C /data'
```

Start the stack:

```bash
docker compose up -d
```

Items older than `ITEM_TTL_HOURS` are still deleted, so a restore from an old backup brings back your account but not expired items.

## How it is built

Copy That runs as two containers. Everything runs on one address. There are no outside accounts or services.

- `server` runs the open-source Convex backend and this app's functions. It deploys the functions into itself on every start. Sign-in uses Better Auth.
- `web` runs Caddy. It serves the app and sends `/api` requests to the server.

## Development

Use Node 22 and Docker. Start the local backend, then the app:

```bash
npm ci && scripts/dev-backend.sh
npm run dev
```

Open http://localhost:5173. See [docs/development.md](docs/development.md) for the repo layout, tests, Docker builds, CI and troubleshooting.

## License

Copy That is released under the [MIT License](LICENSE). The visual system is described in [design/DESIGN.md](design/DESIGN.md).
