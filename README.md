# Pigeon: chat app for Android, iOS and Web

Private and group chats where every chat can adopt a pigeon to feed, dress up, play with and send out with postcards.
Version 2, grown from [pigeon-php](https://github.com/samuelebompani/pigeon-php).

- **Coming from version 1? Read [docs/UPGRADE.md](docs/UPGRADE.md) before you push**: a push to `master` upgrades the server.
- AI assistants: start from [AGENTS.md](AGENTS.md).
- What the app should feel like: [docs/DESIGN.md](docs/DESIGN.md). How the app code is built: [docs/APP_FOUNDATION.md](docs/APP_FOUNDATION.md).

One TypeScript codebase for all three platforms:

```
┌───────────────────────────────┐      HTTPS (REST)      ┌──────────────────────────────┐
│  apps/mobile — Expo / RN      │ ◄────────────────────► │  apps/server — Node + Hono   │
│  • Android (native)           │      WebSocket         │  • REST API + JWT auth       │
│  • iOS (native)               │ ◄────────────────────► │  • realtime hub (ws)         │
│  • Web (react-native-web)     │                        │  • pigeon ticker (20s)       │
│  shared UI, i18n IT/EN, Lottie│                        │  • Expo push notifications   │
└───────────────┬───────────────┘                        └──────────────┬───────────────┘
                │ imports                                               │ imports
                └──────────────────► packages/shared ◄─────────────────┘
                     domain constants, types, pigeon logic, pipStyle()
```

| Layer | Technology | Why |
| --- | --- | --- |
| App | Expo SDK 58, React Native 0.88, React Native Web, Expo Router | One codebase ships to Android, iOS and web; native push, secure storage, fast refresh |
| Realtime | `ws` WebSocket + REST catch-up | Instant chat, typing, receipts; stateless polling not needed |
| API | Node 22, Hono, Zod, `pg` (plain SQL) | Tiny, fast, zero-ORM, easy to deploy anywhere |
| Database | Postgres 16 | Relational data (chats, messages, reactions) with `ON CONFLICT`, CTEs, transactions |
| Animations | Lottie (`lottie-react-native` native, `lottie-web` on web) + `pipStyle()` | 15 pigeon animations recoloured/dressed at runtime — no duplicated asset variants |
| Push | Expo Push API (FCM/APNs) and Web Push (VAPID) | Free; the web keys are created by the server |

---

## Features

- **Chats**: 1:1 and groups (roles, invite links with QR). Text up to 4000 characters, photos, videos, files, voice notes, polls, pigeon stickers, replies, reactions, mentions, editing (15 minutes), deleting for everyone, forwarding, pinning, saved messages, disappearing messages, search, link previews, chats marked as unread, who reacted with what. Sent, delivered and read marks, typing and last seen (opt-in).
- **Works offline**: cached chats open without a network, and messages written offline leave by themselves later.
- **Sealed letters**: opt-in, text-only 1:1 chats encrypted between two devices (X25519, HKDF, XChaCha20-Poly1305), with a safety number to compare. No independent expert has checked this encryption.
- **The pigeon**: five personalities, life stages, hunger, and a shared level that never goes down. It makes sounds and gestures, never human sentences (`packages/shared/src/pigeon-voice.ts`). Levels unlock accessories, feathers, food and views; whatever a pigeon has worn stays available to it. Christmas things are for everybody from 1 December to 6 January.
- **Postcards** that the pigeon really carries for 10 minutes to 24 hours, an album of them, souvenirs, a diary, a small daily errand and two games with a weekly leaderboard.
- **Accounts**: Argon2id passwords, ten one-time recovery codes, optional recovery email, list of devices, data export, account deletion, blocking and reporting.
- **Italian and English**, light and dark. Italian texts are written so that nobody's gender is assumed (`apps/mobile/src/neutral.test.ts`).

Not included: calls, multi-device sealed letters, running more than one server process.

---

## Quick start

Requirements: **Node 22.13+**, **Docker** (for Postgres), and for native builds one of: Expo Go on your phone, Android Studio emulator, or Xcode simulator.

```bash
npm install

# 1. Database (Postgres 16 on 127.0.0.1:5433)
docker compose up -d db

# 2. API + WebSocket on http://localhost:4000 (tables are created on first boot)
npm run dev:server

# 3. App (in a second terminal)
npm run dev:mobile      # then press: w = web, a = Android, i = iOS, or scan the QR with Expo Go
```

- **Web**: open <http://localhost:8081>. The app talks to `http://localhost:4000` automatically.
- **Android emulator**: defaults to `http://10.0.2.2:4000` (the host machine) — no config needed.
- **iOS simulator**: defaults to `http://localhost:4000`.
- **Physical phone**: copy `apps/mobile/.env.example` to `apps/mobile/.env` and set `EXPO_PUBLIC_API_URL=http://<your-computer-LAN-IP>:4000`, then restart Expo. Phone and computer must be on the same network.

> The API server has no `.env` file by default. Copy `apps/server/.env.example` to `apps/server/.env` if you want to change the port, database URL or JWT secret. Without `JWT_SECRET` in development it generates an ephemeral one (tokens reset on restart).

Create two accounts (e.g. one in the browser, one in a private window or on your phone), search each other by exact username, send an introduction, accept, and adopt a pigeon from the chat.

### Configuration

| Variable | Where | Default | Notes |
| --- | --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `apps/mobile/.env` (build-time) | `http://localhost:4000` (web/iOS), `http://10.0.2.2:4000` (Android) | Public URL of the API in production |
| `EXPO_PUBLIC_APP_URL` | `apps/mobile/.env` (build-time) | current origin on web, `EXPO_PUBLIC_API_URL` on native | Public URL of the web app used in invite links |
| `PORT` | server | `4000` | |
| `DATABASE_URL` | server | `postgres://pigeon:pigeon@127.0.0.1:5433/pigeon` | |
| `JWT_SECRET` | server (required in production) | random in dev | ≥ 32 random chars |
| `ACCESS_TOKEN_TTL` | server | `900` (15 min) | seconds |
| `REFRESH_TOKEN_TTL_DAYS` | server | `30` | refresh tokens rotate on every use |
| `PIGEON_TICK_MS` | server | `20000` | how often hungry pigeons may coo |
| `CORS_ORIGINS` | server | _(empty)_ | extra comma-separated web origins; localhost / Expo clients are always allowed |
| `SMTP_HOST` · `SMTP_PORT` · `SMTP_SECURE` · `SMTP_USER` · `SMTP_PASS` · `SMTP_FROM` | server | host unset → code logged to server console | SMTP for 6-digit account-recovery emails |
| `UPLOAD_DIR` · `VOICE_MAX_BYTES` | server | `./uploads` · `5242880` | Where voice files are stored (mounted as the `uploads` volume in Docker) and their max size |
| `JWT_SECRET`, `CORS_ORIGINS`, `SMTP_*` | root `.env` (docker compose) | — | passed to the `server` container |

---

## Install the app on your phone

**1. Instant — install the web app (PWA), no build needed**

Open `https://<DOMAIN>` (e.g. `https://62.83.165.102.sslip.io`) in the phone browser:
- **Android Chrome**: menu ⋮ → *Installa app* (or *Aggiungi a schermata Home*)
- **iOS Safari**: Share → *Aggiungi a Home*

It launches full-screen with the Pigeon icon (`manifest.json`, icons and a minimal service worker are served by Caddy). Turn notifications on from the profile: they also arrive with the app closed. On iPhone that needs the app on the Home screen.

**2. Quick test with Expo Go (Android + iOS)**

Install *Expo Go* from the Play Store / App Store, then on your computer:

```bash
cd apps/mobile
EXPO_PUBLIC_API_URL=https://62.83.165.102.sslip.io npx expo start
```

Scan the QR code (phone and computer on the same Wi-Fi). Remote push notifications are not available inside Expo Go; everything else works.

**3. Standalone native builds with EAS (real APK / IPA, push notifications)**

Requires a free Expo account. From `apps/mobile`:

```bash
npx eas-cli login
npx eas-cli init          # links the project, writes extra.eas.projectId in app.json (needed for push)
```

`eas.json` already contains the API URL (`EXPO_PUBLIC_API_URL=https://62.83.165.102.sslip.io`) for every profile.

- **Android APK** (sideload, no Play Store):
  ```bash
  npx eas-cli build -p android --profile preview
  ```
  When the build finishes, open the link/QR on the phone and install the APK (allow "install unknown apps").
- **iOS** (physical iPhone): needs an Apple Developer Program membership; register the device once with `npx eas-cli device:create`, then:
  ```bash
  npx eas-cli build -p ios --profile preview
  ```
  Without a developer account, use the PWA (option 1) or Expo Go on iPhone.
- After the first `eas init`, open the app → **Profile → Enable push notifications**. The server sends new-message and pigeon-coo pushes through the Expo Push API.

To point a build at another server/domain, change `EXPO_PUBLIC_API_URL` in `eas.json` (and in `docker-compose.prod.yml`'s `DOMAIN` for the web app) and rebuild.

### OTA updates for the native app (EAS Update)

Native builds listen to an EAS Update **channel** (`preview` for the APK, `production` for stores). `runtimeVersion` uses the `fingerprint` policy: an update reaches only the apps whose native part is identical, so it cannot crash an older binary.

- **JS/UI-only change**: the installed app downloads it and offers a restart.
  ```bash
  cd apps/mobile
  npm run update:preview -- --message "what changed"
  ```
- **Native change** (Expo module, plugin, permission, SDK, icon): build and install a new APK (`npx eas-cli build -p android --profile preview`). Version 1 apps need a new APK too: no update can reach them.
- The web/PWA is not affected by EAS Update: it is rebuilt and served by the VPS on every deploy.
- Updates are checked in `apps/mobile/src/updates.tsx` (skipped on web and in dev mode).
- **Pipeline**: `.github/workflows/ota.yml` publishes an OTA update on every push to `master` that touches `apps/mobile/**` or `packages/shared/**` (it runs typecheck first, and skips automatically if `apps/mobile/package.json` or `apps/mobile/app.json` changed, since that usually needs a new binary). Add an Expo access token (https://expo.dev/settings/access-tokens) as the repository secret `EXPO_TOKEN`.

## How it works

### Real-time protocol

The app keeps one authenticated WebSocket to `/ws?token=<accessToken>` (exponential-backoff reconnect, 25 s ping, token refresh after repeated failures). REST is used for initial loads and catch-up after reconnects (`GET /api/chats/:id/messages?after=<lastId>`).

Server → client events (each recipient gets personalised payloads, e.g. `mine` on reactions, `bookmarked`, `canEdit`):

| Event | When |
| --- | --- |
| `message:new` / `message:updated` / `message:removed` | message created, edited/reacted/deleted, expired |
| `typing` | partner is typing (client shows it for up to 6 s) |
| `chat:read` | read receipt watermark (only if the reader enabled receipts) |
| `chat:updated` | request accepted/declined/cancelled, block/unblock |
| `chat:pinned` / `chat:disappearing` | pin changed / timer changed |
| `pigeon:updated` | adoption request, acceptance, feed, style change |

Client → server: `focus { chatId }` (which chat is on screen, used to suppress push notifications and in-app toasts), `ping`.

### Pigeon logic (no cron required)

- **Hunger** is derived on read: `min(100, hunger + floor((now − hunger_updated_at) / 40 min) × 5)`.
- **Feeding** removes 40 points.
- **Coos**: a 20 s ticker checks the pigeons. The gap depends on hunger, personality and life stage, with at most 2 coos an hour and 6 a day. A pigeon that is out with a postcard, or in a blocked chat, stays quiet.
- **Expiry ticker** (10 s) empties disappearing messages; **hourly maintenance** deletes coos older than 30 days, expired tokens and files nobody uses. Messages written by people are never trimmed.
- **Levels** come from XP with daily caps (`packages/shared/src/v2.ts`). What each level unlocks is in `LOOK_LEVELS`, `UNLOCKABLE_ACCESSORIES` and `NEST_SCENERIES`; seasonal things are in `CHRISTMAS`.
- **Style** is normalised server-side (unknown values fall back to defaults, max one accessory per zone). The app recolours Lottie JSON at runtime with `pipStyle()` from `@pigeon/shared` — the same function on native and web.

### Push notifications

Native push goes through the Expo Push API, so it needs a free Firebase project for Android (and an Apple Developer account with an APNs key for iOS).

1. **Expo project**: already linked (`extra.eas.projectId` in `app.json`).
2. **Firebase / FCM V1 (Android)**:
   - In the [Firebase Console](https://console.firebase.google.com) create a project and add an Android app with package `com.pigeon.app`.
   - Download `google-services.json` into `apps/mobile/google-services.json` and point `expo.android.googleServicesFile` in `app.json` at `./google-services.json`.
   - In Firebase → Project settings → Service accounts, generate a new private key JSON.
   - Upload it to EAS for FCM V1: `eas credentials -p android` → `production` → `Google Service Account` → `Manage your Google Service Account Key for Push Notifications (FCM V1)` → upload the JSON. Never commit the service-account key.
3. **iOS** (optional): an Apple Developer account is required to upload an APNs key in `eas credentials -p ios`; `expo-notifications` already adds the remote-notification entitlement.
4. **Build**: native config changes (notification icon, channel, Firebase config) need a new EAS build: `npx eas-cli build -p android --profile preview`. JS-only updates can still go through EAS Update.
5. **In the app**: after login the app asks for notification permission once, creates the high-importance Android channel `default`, gets the Expo push token and binds it to the session via `POST /api/push/token`. If permission was previously denied, **Profile → Enable push notifications** retries.
6. **Delivery**: the server sends to `https://exp.host/--/api/v2/push/send` for new messages and pigeon coos, respecting the profile preferences and skipping chats open in the foreground. It uses `channelId: "default"`, high priority, sound, and removes tokens that Expo reports as `DeviceNotRegistered`. Logs ticket errors (for example missing FCM credentials) to the server console.
7. **Web / PWA**: with the tab visible, messages from other chats appear as a WhatsApp-style in-app banner (avatar, sender, preview, tap to open, close button). With the tab hidden, a system notification is shown through the service worker if permission was enabled in Profile. With the tab closed, Web Push delivers it; the server creates its own VAPID keys and keeps them in the database.

Push delivery is best-effort: failures are logged and never block message delivery.

---

## API overview

Apps send the header `X-Pigeon-Client: 2`. Without it the server answers like version 1: direct chats only, new kinds of message as plain text.

All routes are under `/api`, JSON in/out, `Authorization: Bearer <accessToken>` on everything except auth routes. Errors are `{ "error": { "code": "chat.blocked", "message": "…" } }`; the app translates `code` into IT/EN.

| Method & path | Purpose |
| --- | --- |
| `POST /api/auth/register` · `/login` · `/refresh` · `/logout` | Session management (access + rotating refresh token) |
| `POST /api/auth/recover` | Reset password and sign in with a one-time recovery code |
| `POST /api/auth/recover/request` · `/recover/email` | Request a 6-digit email recovery code / reset password with it |
| `GET/PATCH /api/me` · `POST /api/me/password` · `POST /api/me/email` · `DELETE /api/me` | Profile, preferences, password, recovery email, account deletion |
| `POST /api/me/terms` · `GET /api/me/export` | Accept updated Terms/Privacy · download all account data as JSON |
| `GET /api/me/sessions` · `DELETE /api/me/sessions/:id` · `POST /api/me/sessions/revoke-others` | List active devices · revoke one · sign out everywhere else |
| `GET/POST /api/me/recovery-codes` | Recovery-code status / regenerate set (requires current password) |
| `GET /api/me/bookmarks` | Saved messages |
| `GET /api/users/:username` | Exact search with relationship state |
| `GET /api/home` | Conversations, incoming/outgoing requests, unread counts |
| `POST /api/chats/request` | Open conversation / send intro note |
| `POST /api/chats/:id/accept` · `/decline` · `/cancel` | Answer a request |
| `GET /api/chats/:id` | Full chat state (last 50 messages, flags, pinned, pigeon, receipts) |
| `GET /api/chats/:id/messages?after=&before=` | Catch-up / pagination |
| `GET /api/chats/:id/search?q=` | In-chat search |
| `POST /api/chats/:id/messages` | Send text `{content, replyToId?}`, sticker `{sticker}` or voice `{voiceId}` |
| `POST /api/media/voice` · `GET /api/media/:id` | Upload a voice note (multipart) · stream it via a short-lived signed URL |
| `GET /api/search/messages?q=` · `POST /api/messages/:id/forward` | Search all conversations · forward a message to another chat |
| `PATCH /api/messages/:id` · `DELETE /api/messages/:id` | Edit (15 min) / delete for everyone |
| `POST /api/messages/:id/reactions` | Toggle/set your reaction |
| `POST /api/messages/:id/bookmark` | Toggle bookmark |
| `POST /api/chats/:id/read` · `/typing` | Read receipts, typing state |
| `POST/DELETE /api/chats/:id/pin` | Pin / unpin (one per chat) |
| `POST /api/chats/:id/disappearing` | Timer for new messages |
| `POST/DELETE /api/chats/:id/block` · `POST /api/chats/:id/report` | Safety |
| `POST /api/chats/:id/pigeon` | `request`, `accept`, `decline`, `cancel`, `feed`, `pet`, `style`, `scenery`, `rename` |
| `GET /api/chats/:id/nest` · `/diary` · `POST /api/chats/:id/games/:game/score` | Nest, diary, games |
| `POST /api/chats/group` · `PATCH /api/chats/:id/group` · `/members` · `/invite/reset` | Groups, members, roles, invite link |
| `GET /api/invites/:code` · `POST /api/invites/:code/join` | Open and use a group invite |
| `POST /api/media` · `GET /api/chats/:id/media` | Upload photos, videos and files · list them |
| `POST /api/messages/:id/vote` · `/poll/close` · `/poll/peck` | Polls; the pigeon picks one of the most voted answers |
| `/api/secret…` | Sealed letters: requests and encrypted envelopes |
| `/api/push/web…` | Web Push key and subscriptions |
| `POST/DELETE /api/push/token` | Register / remove Expo push token |

Limits enforced server-side: 20 messages / 10 s, 1000 / hour (300 for new accounts), 5000 / day, 5 new conversations / day (2 for new accounts), 5 login failures / 15 min per username (25 per IP), 4000 characters per message, a storage quota per person (`MEDIA_QUOTA_BYTES`).

---

## Tests & quality

```bash
npm run typecheck                         # shared + server + app
npm test                                  # unit tests: shared, server, app
TEST_DATABASE_URL=postgres://… npm run test:integration -w @pigeon/server   # needs an empty throwaway Postgres
npm run test:e2e -w @pigeon/server        # REST + WebSocket journey against a running server
```

The API e2e test needs the dev database and API running. It uses `docker exec pigeon-db-1 psql …` to move the clock; override with `PIGEON_PSQL` and `PIGEON_API`, and start the server with `PIGEON_TICK_MS=2000`.
The browser tests are `apps/mobile/e2e/{home,chat,nest}.mjs`; each file starts with how to run it.

---

## Production build & deploy

**Development-style compose** (Postgres + API only, port 4000 exposed):

```bash
cp .env.example .env       # set a strong JWT_SECRET
docker compose up -d --build
```

The API container runs the bundled `server.cjs` (single file, only `pg` external) on port 4000. For a real deployment with HTTPS and the web app, use `docker-compose.prod.yml` as described above.

**Android / iOS** (EAS Build):

```bash
cd apps/mobile
npx eas-cli build --platform android
npx eas-cli build --platform ios
```

Set `EXPO_PUBLIC_API_URL` in the EAS build profile environment (or `.env`) to your HTTPS API origin, configure `extra.eas.projectId` for push, and use HTTPS in production (required by both app stores and for push).

---

### Single-box VPS deploy (recommended)

One fresh VPS (2 vCPU / 4 GB RAM is plenty, e.g. Debian 12 or Ubuntu 24.04) runs everything with `docker-compose.prod.yml`:

- **web** — Caddy on ports 80/443: automatic Let's Encrypt HTTPS, serves the Expo web build, reverse-proxies `/api/*` and `/ws` to the API (WebSocket upgrade included)
- **server** — the bundled Node API + WebSocket + pigeon ticker (internal port 4000, not exposed)
- **db** — Postgres 16 with a persistent `pgdata` volume (not exposed)

**1. Bootstrap the server (once, as root over SSH)**

```bash
scp deploy/setup-vps.sh root@SERVER_IP:/root/
ssh root@SERVER_IP 'bash setup-vps.sh'
```

This installs Docker + Compose, enables a UFW firewall (SSH, 80, 443), creates `/opt/pigeon/.env` with a random `JWT_SECRET` and `DB_PASSWORD`, and prints a free temporary hostname you can use immediately: `http://<SERVER_IP>.sslip.io` → use `<SERVER_IP>.sslip.io` (a real domain later is just a DNS A/AAAA record to the VPS IP).

**2. Set the hostname**

```bash
ssh root@SERVER_IP 'nano /opt/pigeon/.env'   # DOMAIN=203.0.113.10.sslip.io  (no https://, no trailing slash)
```

**3. Deploy from your computer (repo root)**

```bash
deploy/deploy.sh root@SERVER_IP
```

It uploads the project via tar-over-SSH (never touching `/opt/pigeon/.env`), builds the new version while the old one keeps running, backs up the database and switches. It runs in the background on the server, so a lost connection does not stop it, and a second deploy started meanwhile is refused. `deploy/rollback.sh` on the server goes back. The first build takes a few minutes (it also builds the Expo web bundle). Open `https://<DOMAIN>` — Caddy obtains the certificate on the first request, so allow a few seconds.

**4. Optional: auto-deploy on every push (GitHub Actions)**

Create a dedicated SSH key and authorize it on the VPS:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/pigeon_deploy -N "" -C "github-actions-pigeon"
ssh-copy-id -i ~/.ssh/pigeon_deploy.pub root@SERVER_IP
```

Then add these repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `VPS_HOST` | server IP or hostname |
| `VPS_USER` | `root` (or your sudo user) |
| `VPS_SSH_KEY` | contents of `~/.ssh/pigeon_deploy` (private key) |
| `VPS_PORT` | optional, default `22` |

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs typecheck + unit tests on Node 22 and then uploads + rebuilds on the VPS on every push to `master` (or manually from Actions → Deploy VPS → Run workflow).

**Operations**

```bash
ssh root@SERVER_IP 'cd /opt/pigeon && docker compose -f docker-compose.prod.yml ps'
ssh root@SERVER_IP 'cd /opt/pigeon && docker compose -f docker-compose.prod.yml logs -f server'
# how the last deploy or rollback went (last line: RESULT):
ssh root@SERVER_IP 'tail -n 40 /opt/pigeon/backups/logs/latest.log'
# every deploy leaves a backup in /opt/pigeon/backups; to go back to the version before, or to version 1:
ssh -t root@SERVER_IP 'bash /opt/pigeon/deploy/rollback.sh'
ssh -t root@SERVER_IP 'bash /opt/pigeon/deploy/rollback.sh version-1'
```

- The server `.env` (`/opt/pigeon/.env`) holds `DOMAIN`, `JWT_SECRET`, `DB_PASSWORD`, optionally `PIGEON_TICK_MS`, `CORS_ORIGINS` and `SMTP_HOST`/`SMTP_PORT`/`SMTP_SECURE`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM` for recovery emails. It is never overwritten by deploys; keep a copy somewhere safe.
- Native apps (Android/iOS) should be built with `EXPO_PUBLIC_API_URL=https://<DOMAIN>`.
- Certificates live in the `pigeon_caddy_data` volume; Postgres data in `pigeon_pgdata`.
- Without a domain, `<IP>.sslip.io` resolves to your IP and works with Let's Encrypt, so HTTPS (required for push) works from day one.

### Manual static build

If you prefer to host the web app separately (e.g. on Netcup Webhosting while the API runs here), see `npm run export:web -w @pigeon/mobile` above: set `EXPO_PUBLIC_API_URL=https://api.your-domain.example`, upload `apps/mobile/dist/` to your web root with SPA fallback to `index.html`, and add the web origin to `CORS_ORIGINS`.

## Project structure

```
deploy/                      setup-vps.sh (once), deploy.sh, run-detached.sh, install.sh and remote-deploy.sh (on the server), rollback.sh, Caddyfile
docs/                        UPGRADE, DESIGN, APP_FOUNDATION
packages/shared/src/         used by server AND app: constants, v2 types and level tables, pigeon rules, pigeon-voice, pip-style
apps/server/src/             routes-*.ts (REST), *-service.ts (rules), realtime.ts and events.ts (WebSocket), push.ts,
                             media-store.ts, secret.ts, migrations/ (run once each, in order, at start)
apps/mobile/app/             Expo Router screens
apps/mobile/src/             chat, home, groups, nest, games, postcard, secret, settings, art, ui (building blocks),
                             data (store, sync, outbox, offline cache), i18n (it/en)
apps/mobile/e2e/             browser tests
```

## Credits

- Pigeon animations, art direction and the original feature set: [samuelebompani/pigeon-php](https://github.com/samuelebompani/pigeon-php).
- Fonts: Inter, Space Grotesk, Space Mono via `@expo-google-fonts` (SIL OFL).
