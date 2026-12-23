# Pigeon — chat app for Android, iOS and Web

A cross-platform rebuild of [pigeon-php](https://github.com/samuelebompani/pigeon-php): private 1:1 chats with a shared virtual pigeon that two people adopt, feed and dress up together.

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
| Push | Expo Push API (FCM/APNs) | Free, no server credentials needed for Firebase/APNs |

---

## Features (first build: working core + pigeon)

- **Accounts**: register, login, logout, refresh-token rotation (30 days), Argon2id password hashing (legacy scrypt upgrade), profile (username, avatar, language), password change, account deletion. **Account recovery**: optional recovery email at signup (or Profile → Security, password-confirmed) with a 6-digit code valid 10 minutes, single-use and attempt-limited (HMAC-SHA256 stored, SMTP configurable); plus 10 single-use high-entropy offline recovery codes shown once at signup as a backup. Password reset from the login screen consumes the code atomically, revokes every old session and logs the user in on the new device; endpoints are rate-limited and never reveal whether an account/email exists.
- **Privacy & data**: versioned Terms/Privacy acceptance (re-asked when `LEGAL_VERSION` changes, with an in-app `/legal` notice), opt-in "last seen" (the timestamp is erased when disabled), active sessions list with per-device revoke (token and realtime socket invalidated immediately), full account export as JSON, and hourly retention cleanup of expired tokens and one-time codes.
- **Chat requests (anti-spam)**: exact-username search, introduction message (1 per request), accept / decline / cancel, daily new-contact limits.
- **1:1 real-time chat**: text messages, **voice notes** (record/upload/play), **pigeon stickers** (15 animations), replies with quote, emoji reactions, edit within 15 minutes, delete for everyone, read receipts (can be disabled), typing indicator, unread badges, "New messages" divider, history pagination, in-chat search API, **global message search**, **forwarding** to another conversation, **link previews** (server-side OpenGraph fetch with SSRF protection), bookmarks, pinned message, disappearing messages (5 min / 1 h / 24 h / 7 days), block & report.
- **The pigeon**: adoption request/accept/decline/cancel, random name & personality (5), hunger that grows over time (read-time formula, no background process needed), feeding, spontaneous coos with personality- and hunger-specific phrases and hourly/daily caps, **look customisation** (9 plumages, 9 eye colours, 8 foods, 18 accessories across 5 zones) shared live by the couple and applied to every animation.
- **Nest screen**: big animated pigeon, hunger bar, feed, "let the pigeon fly", full style editor with instant preview.
- **In-app notifications**: toast (and browser Notification on web) for messages in other chats; Expo push tokens registered on native.
- **Multilingual**: Italian (default) and English, switchable everywhere and synced to the account.
- **Design**: same palette as the original (slate, iridescent neck green, violet, coral beak, sky background); single column on phones, centred app shell on desktop web.

Not in this first pass (APIs/hooks are ready or easy to add): TOTP 2FA & trusted devices, Web Push (VAPID) for browsers, admin dashboard, mobile UI for chat search, presence/online status, horizontal scaling (Redis pub/sub).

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

It launches full-screen with the Pigeon icon (`manifest.json`, icons and a minimal service worker are served by Caddy). Notifications on the web work while the app is open (in-app toast + browser notification); background push needs the native build below.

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

Native builds subscribe to an EAS Update **channel** (`preview` for the sideloaded APK, `production` for store builds) with `runtimeVersion` = `appVersion` (`1.0.0`).

- **JS/UI-only change** (no new native modules): publish an over-the-air update — the installed app downloads it on next launch/foreground and offers a one-tap restart ("Nuova versione pronta: tocca per riavviare"):
  ```bash
  cd apps/mobile
  npm run update:preview -- --message "what changed"
  ```
  This bundles for `android, ios` and publishes to the `preview` branch (linked to the `preview` channel). The same command is `update:production` for the production channel.
- **Native change** (new expo module, config plugin, permissions, SDK bump): bump `expo.version` in `app.json`, build a new binary (`npx eas-cli build -p android --profile preview`), reactivate the channel if needed (`npx eas-cli channel:edit preview --branch preview`). Builds with a different runtime version never receive the old update, so a broken OTA can't hit an incompatible binary.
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
- **Feeding** removes 40 points and makes the pigeon say "nom" (at most once every 2 minutes, capped at 12 pigeon messages/day).
- **Coos**: a 20 s server ticker checks active pigeons. Each has a deterministic gap per hunger band (60–80 min calm, 35–50 min hungry, 18–25 min desperate), capped at 2/hour and 6/day; feeding messages have a 5 min minimum gap and share the same hourly/daily caps. An atomic conditional `UPDATE … FOR UPDATE SKIP LOCKED` guarantees a single coo even with concurrent ticks.
- **Expiry ticker** (10 s) flags disappearing messages and pushes `message:removed`; **hourly maintenance** deletes pigeon coos older than 30 days, expired rows, expired refresh tokens, and trims chats to 2000 messages (pigeon coos first).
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
7. **Web / PWA**: with the tab visible, messages from other chats appear as a WhatsApp-style in-app banner (avatar, sender, preview, tap to open, close button). With the tab hidden, a system notification is shown through the service worker if permission was enabled in Profile. Background Web Push with the tab fully closed (VAPID) is not included yet.

Push delivery is best-effort: failures are logged and never block message delivery.

---

## API overview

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
| `POST /api/chats/:id/pigeon` | `request`, `accept`, `decline`, `cancel`, `feed`, `style` |
| `POST/DELETE /api/push/token` | Register / remove Expo push token |

Limits enforced server-side: 20 messages / 10 s, 120 / hour (60 for accounts < 24 h), 300 / day, 5 new conversations / day (2 for new accounts), 5 login failures / 15 min per username (25 per IP), report flood limit, 1000-character messages.

---

## Tests & quality

```bash
npm run typecheck                         # shared + server + mobile
npm test                                  # shared domain tests + server unit tests (JWT, scrypt, limits)
npm run test:e2e -w @pigeon/server        # 162 end-to-end checks: REST, WebSocket, pigeon ticker, expiry
```

The e2e suite needs the dev database and API running (`docker compose up -d db`, `npm run dev:server`). It uses `docker exec pigeon-db-1 psql …` to backdate timestamps; override with `PIGEON_PSQL="psql <connection>"` and `PIGEON_API` if your setup differs. Run it with a short pigeon tick for fast results: `PIGEON_TICK_MS=2000 npm run dev:server`.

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

It uploads the project via tar-over-SSH (never touching `/opt/pigeon/.env`), then runs `docker compose -f docker-compose.prod.yml up -d --build`. The first build takes a few minutes (it also builds the Expo web bundle). Open `https://<DOMAIN>` — Caddy obtains the certificate on the first request, so allow a few seconds.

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
ssh root@SERVER_IP 'cd /opt/pigeon && docker compose -f docker-compose.prod.yml exec -T db pg_dump -U pigeon pigeon > /root/pigeon-backup.sql'
# restore: docker compose ... exec -T db psql -U pigeon pigeon < /root/pigeon-backup.sql
```

- The server `.env` (`/opt/pigeon/.env`) holds `DOMAIN`, `JWT_SECRET`, `DB_PASSWORD`, optionally `PIGEON_TICK_MS`, `CORS_ORIGINS` and `SMTP_HOST`/`SMTP_PORT`/`SMTP_SECURE`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM` for recovery emails. It is never overwritten by deploys; keep a copy somewhere safe.
- Native apps (Android/iOS) should be built with `EXPO_PUBLIC_API_URL=https://<DOMAIN>`.
- Certificates live in the `pigeon_caddy_data` volume; Postgres data in `pigeon_pgdata`.
- Without a domain, `<IP>.sslip.io` resolves to your IP and works with Let's Encrypt, so HTTPS (required for push) works from day one.

### Manual static build

If you prefer to host the web app separately (e.g. on Netcup Webhosting while the API runs here), see `npm run export:web -w @pigeon/mobile` above: set `EXPO_PUBLIC_API_URL=https://api.your-domain.example`, upload `apps/mobile/dist/` to your web root with SPA fallback to `index.html`, and add the web origin to `CORS_ORIGINS`.

## Project structure

```
package.json                 npm workspaces (packages/*, apps/*)
docker-compose.yml           dev stack: Postgres 16 + API (port 4000)
docker-compose.prod.yml      production stack: Postgres + API + Caddy (HTTPS + web app)
deploy/
  setup-vps.sh               one-time VPS bootstrap (Docker, UFW, /opt/pigeon/.env)
  deploy.sh                  manual deploy from your computer over SSH
  Caddyfile                  HTTPS, static web with SPA fallback, /api + /ws proxy
.github/workflows/deploy.yml typecheck + tests, then auto-deploy to the VPS on push
packages/shared/             Used by server AND app
  src/constants.ts           limits, stickers, reactions, pigeon names/colours/foods/accessories
  src/pigeon.ts              hunger, bands, coo phrases, style normalisation (pure, tested)
  src/pip-style.ts           runtime Lottie recolouring / dressing (pure, tested)
  src/types.ts               API + WebSocket payload types
apps/server/
  src/schema.ts              Postgres schema (applied idempotently on boot)
  src/auth.ts                scrypt hashing, HS256 JWTs, refresh tokens, users
  src/routes.ts              all REST endpoints + CORS + auth middleware
  src/chat-service.ts        message mapping, chat state, home payload, search
  src/pigeon-service.ts      adoption, feed, style, coo ticker, expiry, maintenance
  src/events.ts              per-recipient WebSocket broadcasts
  src/realtime.ts            WS connection hub + focus tracking
  src/notifications.ts       message/pigeon push fan-out
  src/push.ts                Expo Push API client
  src/ratelimit.ts           in-memory sliding windows + login lockout
  src/index.ts               server bootstrap, WS upgrade, timers, shutdown
  test/e2e.mjs               end-to-end API/WS test
apps/mobile/
  app/                       Expo Router routes
    login.tsx, register.tsx
    (app)/(tabs)/home.tsx    dovecote: search, requests, conversations
    (app)/(tabs)/profile.tsx profile, prefs, bookmarks, password, delete
    (app)/chat/[id].tsx      chat: bubbles, stickers, actions, options
    (app)/nest/[id].tsx      Pigeon nest: hunger, feed, fly, style editor
  src/                       api client, auth, realtime, i18n IT/EN, toast,
                             components (Pip, MessageBubble, Composer, …)
  assets/lottie/             15 pigeon animations bundled in native binaries
  public/lottie/             same files fetched lazily on web
```

## Credits

- Pigeon animations, art direction and the original feature set: [samuelebompani/pigeon-php](https://github.com/samuelebompani/pigeon-php).
- Fonts: Inter, Space Grotesk, Space Mono via `@expo-google-fonts` (SIL OFL).
