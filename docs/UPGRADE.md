# Upgrading from Pigeon 1 to Pigeon 2

The database upgrades itself the first time the new server starts. Accounts, sessions, messages,
voice notes, reactions, saved messages and pigeons are kept.

## Putting this code in your repository
Version 2 is already on `master`; a newer zip replaces it. In a clean clone of your repository:
```bash
git switch master && git pull && git switch -c pigeon-2-update-3
git rm -rq .                            # the old files stay in the history
unzip /path/to/pigeon-2.zip             # the zip has no top folder
npm ci && npm run typecheck && npm test
git add -A && git commit -m "Update Pigeon 2"
```
Nothing reaches the server until this is on `master`. Changes made on GitHub after the zip was built are not in it: look at
`git log` first (`AGENTS.md` says from which commit the zip was made).

## Before
- **A push to `master` deploys to the server straight away.** Push only when you are ready to upgrade.
- Leave `/opt/pigeon/.env` as it is. In particular `JWT_SECRET` must not change, or everybody is logged out.
- Optional new settings in `.env`: `MEDIA_QUOTA_BYTES` (storage per person) and `MEDIA_MIN_FREE_BYTES`
  (free disk space below which uploads are refused). Both default to 2 GB.
- Check for free space with `df -h /`. The deploy refuses to start with less than 3 GB free. `docker builder prune` frees
  old build files and is safe. Never use `docker volume prune` or `docker compose down -v`: they delete the data.
- **Choose a quiet hour.** Pigeon is offline for a few minutes. The old app logs out whoever opens it in those minutes.
  Nothing is lost, but they must log in again: tell everybody to have their password or a recovery code ready.
- Ask how version 1 was installed on the phones: see "Android" below.

## Upgrade
Push to `master`, or run `deploy/deploy.sh root@YOUR_SERVER`. Either way the server:
1. puts the new code in `/opt/pigeon` and keeps the last version that worked in `/opt/pigeon/.previous`;
2. builds the new version while the old one keeps running (a failed build changes nothing);
3. stops the old server and saves the database in `/opt/pigeon/backups` (no backup, no upgrade);
4. starts the new version and waits until it answers.

Pigeon is offline between steps 3 and 4. Everybody is asked to accept the updated terms once, in the new app or on
the website. The old Android app cannot show them and keeps working with the terms already accepted.

## If the connection is lost or the deploy is interrupted
The deploy runs in the background on the server. Closing the terminal, losing the connection or cancelling the GitHub job
does **not** stop it. Do not guess: read the log on the server.
```bash
tail -n 40 /opt/pigeon/backups/logs/latest.log
```
- The last line is `RESULT: deploy OK`: the upgrade worked.
- The last line is `RESULT: deploy FAILED`: read the lines above it. The old version may still be running, or Pigeon may be
  offline: the log says which.
- There is no `RESULT` line: it is still running, or the server was restarted. Wait 15 minutes and look again. If the log did
  not change, run the same deploy again. That is safe.

Only one deploy or rollback runs at a time. A second one is refused with `REFUSED: another deploy or rollback is running`.

## Backups
- `/opt/pigeon/backups/version-1`: the code of version 1 and its data, saved just before the upgrade. Deploys never delete it.
  **Do not delete it**: it is the only way back to version 1.
- `/opt/pigeon/backups/pigeon-DATE.dump`: one for every later deploy. The last 10 are kept.
- `/opt/pigeon/backups/before-rollback-DATE.dump`: one for every rollback. Delete old ones by hand if the disk gets full.

They are on the same disk as the database. Copy the folder to your computer after the upgrade, and now and then:
`scp -r root@YOUR_SERVER:/opt/pigeon/backups .`
The backups do not contain voice notes and photos, which stay in the Docker volume `pigeon_uploads`.

## Going back
On the server, by hand:
- `bash /opt/pigeon/deploy/rollback.sh` goes back to the last version that worked, even after a failed deploy or two.
- `bash /opt/pigeon/deploy/rollback.sh version-1` goes back to version 1, even after many deploys.

**Every message and account created after that backup is lost.** The script says from when, asks before doing anything, and
saves the current database first.

After a rollback:
- **Do not push to `master` and do not run the "Deploy VPS" workflow until the problem is fixed.** `master` still has the
  newer version: either one would upgrade the server again.
- With a version 1 server, the new app only does 1:1 chats. Android does not install version 1 over version 2: uninstall
  the new app first, then log in again.

## Android
Install a new APK: the crash fixes include native changes that an over-the-air update cannot deliver.

First find out how version 1 was installed:
- From an APK built with this Expo project: the new APK should install over it, and the login is kept.
- From Google Play: Play may have signed it with another key. Then Android refuses the new APK ("app not installed").
  Uninstall version 1, install the new APK and log in again. The messages are on the server and come back.
