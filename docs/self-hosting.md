# Self-hosting Breaker Buddy

Breaker Buddy runs as a single Docker container with its SQLite database on a
mounted volume. This guide targets a Raspberry Pi on a Tailscale tailnet, but
works on any Linux machine with Docker.

## Why Docker Compose

- The Node base images are multi-arch, so the same `other/Dockerfile` builds
  natively for arm64 (Pi 4/5 on a 64-bit OS) and amd64. The app builds on Debian
  and runs on Alpine; native modules (better-sqlite3, sharp) install for the
  runtime's CPU and C library.
- `restart: unless-stopped` brings it back after a reboot or crash, with no
  systemd unit to maintain.
- Everything stateful lives in `./data` next to `docker-compose.yml`:
  `sqlite.db`, `cache.db`, `uploads/` (panel, breaker, profile and note photos)
  and `images/` (resized image cache). Back up that folder and you have
  everything.
- On start the container applies pending migrations with `other/migrate.ts`,
  which records them the way `prisma migrate deploy` does, so upgrading is just
  pulling a new image and restarting.

A bare systemd service would also work, but it means installing the right Node
version on the Pi and rebuilding native modules yourself.

## Requirements

- A 64-bit OS (Raspberry Pi OS 64-bit or Ubuntu arm64). Check with `uname -m`:
  it should print `aarch64`.
- Docker with the Compose plugin (`docker compose version`).
- Tailscale on the Pi, with MagicDNS and HTTPS certificates turned on in the
  Tailscale admin console (DNS page).

## 1. Get the code and configure secrets

```sh
git clone https://github.com/claydiffrient/breaker-buddy.git
cd breaker-buddy
cp .env.production.example .env.production
# fill in SESSION_SECRET and HONEYPOT_SECRET, e.g. with `openssl rand -hex 32`
nano .env.production
```

| Variable                                                          | Required | Notes                                                                                                                                            |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SESSION_SECRET`                                                  | yes      | Signs session cookies. Changing it logs everyone out.                                                                                            |
| `HONEYPOT_SECRET`                                                 | yes      | Signs the spam honeypot field.                                                                                                                   |
| `RESEND_API_KEY`                                                  | no       | Without it, emails (with their codes) are printed to the logs.                                                                                   |
| `EMAIL_FROM`                                                      | no       | Sender for emails, on a domain verified in Resend. Unset uses `onboarding@resend.dev`, which only delivers to your Resend account's own address. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI` | no       | GitHub login. Leave unset to hide it.                                                                                                            |
| `SENTRY_DSN`                                                      | no       | Error reporting.                                                                                                                                 |
| `AWS_*`, `BUCKET_NAME`                                            | no       | S3-compatible storage for uploads. Unset means local disk.                                                                                       |

The image sets the database paths, `PORT` and `NODE_ENV` itself; you don't need
to.

## 2. Build and start

Either build on the Pi (simplest; the first build takes a while):

```sh
docker compose up -d --build
```

Or build on a faster machine and push to a registry. An Apple Silicon Mac builds
arm64 natively:

```sh
docker buildx build --platform linux/arm64 -f other/Dockerfile \
  -t <registry-user>/breaker-buddy:latest --push .
```

then on the Pi:

```sh
BREAKER_BUDDY_IMAGE=<registry-user>/breaker-buddy:latest docker compose pull
BREAKER_BUDDY_IMAGE=<registry-user>/breaker-buddy:latest docker compose up -d
```

(Put `BREAKER_BUDDY_IMAGE=...` in a `.env` file next to `docker-compose.yml` so
you don't have to repeat it.)

Check it's healthy:

```sh
docker compose ps        # STATUS should say (healthy) after ~a minute
docker compose logs -f
curl -sI localhost:3001 | head -1                # HTTP/1.1 200 OK
```

The app listens on `127.0.0.1:3001` by default. Set `BREAKER_BUDDY_PORT` in
`.env` to use another host port.

### Replacing an older container

If an older Breaker Buddy container already runs on the Pi, stop it first
(`docker compose down` in its folder) so port 3001 is free. Keep its data folder
until you've checked the new one; this version's database is a fresh
`data/sqlite.db` and is not read from the old location.

## 3. HTTPS over Tailscale

Login needs HTTPS: session cookies are `Secure` in production, so a plain
`http://` address will not keep you signed in. `tailscale serve` gives the Pi a
real certificate for its MagicDNS name and proxies to the container, and it is
reachable only from your tailnet:

```sh
sudo tailscale serve --bg 3001
tailscale serve status
```

Breaker Buddy is then at `https://<your-pi>.<tailnet>.ts.net/`.

If another app already uses the root of that name, give Breaker Buddy its own
HTTPS port (the app expects to be served at `/`, so don't use a path prefix):

```sh
sudo tailscale serve --bg --https=8443 3001
# https://<your-pi>.<tailnet>.ts.net:8443/
```

`sudo tailscale serve reset` removes the configuration. To share it on the
public internet you would use `tailscale funnel` instead; it's not needed for
tailnet-only use.

### Public panel share links (optional)

A panel's share link and QR code open a read-only page at `/s/<token>` that
needs no sign-in. Over `tailscale serve` alone, only devices on your tailnet can
open it. To let anyone who scans the QR code see it while the rest of the app
stays tailnet-only, publish just the paths that page needs with Tailscale Funnel
on a separate HTTPS port (Funnel allows 443, 8443 and 10000):

```sh
for path in /s /assets /__manifest /favicon.ico /site.webmanifest; do
	sudo tailscale funnel --bg --https=10000 --set-path=$path http://127.0.0.1:3001$path
done
tailscale funnel status
```

Funnel has to be allowed for the machine in the tailnet policy. Then tell the
app to put that origin in share links and QR codes, in `.env.production`:

```sh
SHARE_BASE_URL="https://<your-pi>.<tailnet>.ts.net:10000"
```

and restart with `docker compose up -d`. Without `SHARE_BASE_URL`, links use
whatever address you're browsing the app at, which is what you want for any
deployment where the whole app is already public. The rest of the app, such as
`/login`, is not reachable on the Funnel port, so share pages there can't be
used to sign in. Turning off or regenerating a panel's link in the app makes old
links and printed QR codes stop working;
`sudo tailscale funnel --https=10000 off` closes the port entirely.

## First sign-in

Open the site and sign up. Without `RESEND_API_KEY`, the verification code is in
the logs:

```sh
docker compose logs breaker-buddy | grep -i -A3 "would have sent"
```

## Updating

```sh
git pull
docker compose up -d --build     # or `docker compose pull && docker compose up -d`
```

Migrations run automatically when the container starts.

## Backups

The database runs in WAL mode, so copy it with SQLite's backup command rather
than `cp`:

```sh
docker compose exec breaker-buddy sh -c 'sqlite3 "$DATABASE_PATH" ".backup /data/backup.db"'
cp data/backup.db ~/breaker-buddy-$(date +%F).db
```

Also copy `data/uploads/`, which holds the photos of your panels and breakers,
and profile and note images. The database only records which photos exist.

`docker compose exec breaker-buddy database-cli` opens a SQLite shell on the
live database.

## Importing from breakers.local

`server-build/import-breakers-local.js` copies the panels, breakers and fixtures
from a breakers.local database into Breaker Buddy, all owned by one existing
user. Sign up first, take a backup (above), then put the source file in the data
volume:

```sh
cp ~/breakers.local/data/database.db data/import-breakers-local.db
docker compose exec breaker-buddy node server-build/import-breakers-local.js --user <username>
```

That is a dry run: it lists what it would create, and every default it would
fill in for panel settings breakers.local didn't have (slot count, orientation,
layout, panel amperage, default breaker size). Fix those panels in the app
afterwards. Add `--write` to apply it in one transaction. Running it again skips
everything already imported. Delete `data/import-breakers-local.db` when you're
done.
