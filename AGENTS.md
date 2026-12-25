# Instructions for AI assistants

You are reading Pigeon 2, a finished rewrite of the app. It is already on the owner's GitHub, on `master`. This zip is an
**update** of it. Your likely job is to put it on a branch and help the owner release it. Do not rewrite or "improve" it
unless asked.

## Hard rules
1. **Never push or merge to `master` without the owner's explicit yes.** A push to `master` upgrades the live server.
2. Never change `JWT_SECRET` or `DB_PASSWORD` in `/opt/pigeon/.env`. Never delete Docker volumes (`docker compose down -v` is forbidden).
3. Never edit a file in `apps/server/src/migrations/` that has already run on a server. Add a new numbered one and list it in `apps/server/src/db.ts`.
4. Never run `npm audit fix --force` and do not upgrade Expo, React or React Native: the versions belong together.
5. If a step fails, stop, show the exact error to the owner and wait. Do not skip checks.

## Task: put this update on GitHub
Run in a clean clone of the owner's repository (`git status` must show nothing). `ZIP` is the full path of `pigeon-2.zip`.
This zip was made from `master` at commit `e51acf9` and contains everything in it.
```bash
git switch master && git pull
git log --oneline e51acf9..HEAD   # expected: nothing. If it lists commits: stop, they are not in the zip. Ask the owner
git switch -c pigeon-2-update-3
git rm -rq .              # so that files deleted by the update do not stay
unzip -q "$ZIP"           # no top folder: files land in the repository root
ls AGENTS.md package.json apps/server apps/mobile packages/shared   # all must exist
npm ci                    # Node 22
npm run typecheck         # expected: no errors
npm test                  # expected: 0 failures (2 skipped tests are normal)
git add -A
git status --short | grep -E "node_modules|\.env$"   # expected: nothing
git commit -m "More reliable sending, small new features, security and speed fixes"
```
Then stop and tell the owner that the branch `pigeon-2-update-3` is ready and nothing is online yet.

## What is in this update
- **Sending and offline**: messages wait through server trouble instead of failing, lists catch up by themselves after a lost
  answer, nothing is sent twice, disappearing messages leave no text behind (`apps/mobile/src/data/`).
- **New**: who reacted (hold a reaction), postcard album, the pigeon picks a poll answer, mark a chat as unread, a button to
  the first unread message, a notification to admins when the server is in trouble.
- **Server**: faster chats with a pinned message and faster statistics, limits on memory use, safer login, recovery and account
  deletion. Migration `008_small_things` runs by itself (two columns, three indexes; under a second for a million messages).
- **Android**: camera on Android 7 to 9 (permission in `app.json`), login kept when the phone's key store answers late, and a
  way out when saved data break the app: pressing "Riparti" twice reloads everything from the server.
- Tests for all of this: `apps/server/test/fuzz.test.ts`, `security.test.ts`, `small-things.test.ts`, `apps/mobile/test/`.

To release it: merge to `master` after the owner's yes (the server upgrades itself), then build a new APK (step 1 below).
The camera permission needs the new APK; the old one keeps working.

## Task: first release of version 2 (only if the server still runs version 1; ask before each step)
0. **Ask the owner: "How was version 1 installed on the phones, from Google Play or from an APK file?"**
   From an APK built with this Expo project: the new APK should install over it. From Google Play: it may be refused
   ("app not installed"). Then version 1 must be uninstalled first, and people log in again with their password.
   Do not promise that it installs over version 1 before you know the answer.
1. **Android APK**, from `apps/mobile`: `npx eas-cli build -p android --profile preview` (the owner must be logged in to Expo).
   Only the owner installs it now. Do not send it to other people before step 4 is fine.
   Until step 3 this app talks to the version 1 server. What the owner should see:
   - Works: login, the chat list, 1:1 chats with text, stickers and voice notes.
   - Does not work yet, and is not a bug: groups, photos, videos and files, polls, postcards, games, the nest page and
     pigeon levels, sealed letters, display names and profile photos, who is online, new reaction emojis, texts over 1000 characters.
   - If the app closes by itself, or the chat list or a 1:1 chat shows an error: stop and tell the owner.
2. **Terms**: the owner reads `apps/mobile/src/i18n/legal.ts`. Everybody will be asked to accept these terms.
3. **Server**: read all of `docs/UPGRADE.md`. Choose a quiet hour with the owner: Pigeon is offline for a few minutes, and
   **whoever opens the old app in those minutes is logged out**. Everybody needs their password or a recovery code ready.
   Then merge to `master` after the owner's yes. The deploy backs up the database first.
4. **Check**: `https://DOMAIN/api/health` answers, an old account can log in, old messages and the pigeon are there.
5. **Everybody installs the new APK.** Version 1 apps cannot update themselves and only see 1:1 chats.

### If the deploy goes wrong
Read the log on the server first: `tail -n 40 /opt/pigeon/backups/logs/latest.log`. Look at the last line:
- `RESULT: deploy OK`: it worked, even if GitHub shows an error because the connection was lost.
- `RESULT: deploy FAILED`: show the log to the owner and wait.
- No `RESULT` line: it is still running, or the server was restarted. Wait 15 minutes and look again. If the log did not
  change, run the same deploy again. That is safe.
- `REFUSED: another deploy or rollback is running` (code 75): nothing was started. Wait for the other one, then try again.

### Going back (only the owner runs this, on the server)
- To the last version that worked: `bash /opt/pigeon/deploy/rollback.sh`
- To version 1, even after many deploys: `bash /opt/pigeon/deploy/rollback.sh version-1`

Both delete every message and account created after the backup they restore. They ask first.
**After a rollback, do not push to `master` and do not run the "Deploy VPS" workflow until the problem is fixed.** `master` still
has the newer version, and either one would upgrade the server again.
Never delete `/opt/pigeon/backups/version-1`: it is the only way back to version 1.

## What is tested and what is not
- Tested: unit, server and browser (Chrome) tests; upgrade from version 1, a failed upgrade and rollback on a local copy.
- **Not tested**: any real phone, Safari, Firefox, real push notifications, the real server.
- **The Android crash of version 1 was never reproduced.** Its likely causes were changed, but do not say it is fixed.
  If the app still closes by itself, ask for the output of `adb logcat -b crash` before changing code.

## Owner's decisions: keep them
- Pigeons never talk like humans. They make a sound, and a short text describes a gesture: `packages/shared/src/pigeon-voice.ts`.
- Italian texts never need the gender of a person or of a named pigeon, and do not use "lui o lei". Use one-word adjectives
  that fit everybody (felice, teatrale) or rephrase; avoid long paraphrases. Test: `apps/mobile/src/neutral.test.ts`.
- Every text exists in Italian and English: `apps/mobile/src/i18n/`.
- Back from a sealed letter opens the normal chat with that person.
- Many looks need a level (`LOOK_LEVELS` in `packages/shared/src/v2.ts`). Christmas things are for everybody, only from
  1 December to 6 January (`CHRISTMAS`).
- Sealed letters are opt-in. There are no calls.

## Where things are
`README.md` has the features, the API and the project structure. `docs/UPGRADE.md`: server upgrade, backups, going back.
`docs/DESIGN.md`: look and tone. `docs/APP_FOUNDATION.md`: how to write app code; read it before changing a screen.

## Known limits (not bugs to fix now)
- Sealed letters do not block screenshots, live on one device, and no expert has checked the encryption.
- Link preview pictures load from the original site, which can see the reader's IP address.
- The waveform of voice notes is only decorative.
- A photo taken with the camera is lost if Android closes the app meanwhile.
