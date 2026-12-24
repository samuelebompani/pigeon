# Instructions for AI assistants

You are reading Pigeon 2, a finished rewrite of the app in the owner's repository. Your likely job is to put this code
in place of version 1 and help the owner release it. Do not rewrite or "improve" it unless asked.

## Hard rules
1. **Never push or merge to `master` without the owner's explicit yes.** A push to `master` upgrades the live server.
2. Never change `JWT_SECRET` or `DB_PASSWORD` in `/opt/pigeon/.env`. Never delete Docker volumes (`docker compose down -v` is forbidden).
3. Never edit a file in `apps/server/src/migrations/` that has already run on a server. Add a new numbered one and list it in `apps/server/src/db.ts`.
4. Never run `npm audit fix --force` and do not upgrade Expo, React or React Native: the versions belong together.
5. If a step fails, stop, show the exact error to the owner and wait. Do not skip checks.

## Task: replace version 1 with this code
Run in a clean clone of the owner's repository (`git status` must show nothing). `ZIP` is the full path of `pigeon-2.zip`.
```bash
git switch -c pigeon-2
git rm -rq .              # needed: version 2 deletes many old files. They stay in the git history
unzip -q "$ZIP"           # no top folder: files land in the repository root
ls AGENTS.md package.json apps/server apps/mobile packages/shared   # all must exist
npm ci                    # Node 22
npm run typecheck         # expected: no errors
npm test                  # expected: 0 failures (2 skipped tests are normal)
git add -A
git status --short | grep -E "node_modules|\.env$"   # expected: nothing
git commit -m "Pigeon 2"
```
Then stop and tell the owner that the branch `pigeon-2` is ready and nothing is online yet.

## Task: release (in this order; ask before each step)
1. **Android APK**, from `apps/mobile`: `npx eas-cli build -p android --profile preview` (the owner must be logged in to Expo).
   The owner installs it and checks that it opens and does not close by itself. Until step 3 it talks to the version 1
   server, so new features may fail: that is expected.
2. **Terms**: the owner reads `apps/mobile/src/i18n/legal.ts`. Everybody will be asked to accept these terms.
3. **Server**: read `docs/UPGRADE.md`, then merge to `master` after the owner's yes. The deploy backs up the database first.
4. **Check**: `https://DOMAIN/api/health` answers, an old account can log in, old messages and the pigeon are there.
5. **Everybody installs the new APK.** Version 1 apps cannot update themselves and only see 1:1 chats.

Going back: `bash /opt/pigeon/deploy/rollback.sh` on the server, run by the owner. Messages sent after the upgrade are lost.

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
