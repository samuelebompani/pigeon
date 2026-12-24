# Upgrading from Pigeon 1 to Pigeon 2

The database upgrades itself the first time the new server starts. Accounts, sessions, messages,
voice notes, reactions, saved messages and pigeons are kept.

## Putting this code in your repository
Version 2 deletes many old files, so do not just copy it over the old code. In a clone of your repository:
```bash
git switch -c pigeon-2
git rm -rq .                            # the old files stay in the history
unzip /path/to/pigeon-2.zip             # the zip has no top folder
npm ci && npm run typecheck && npm test
git add -A && git commit -m "Pigeon 2"
```
Nothing reaches the server until this is on `master`. The old file `root@62.83.165.102`, a stray copy of
`deploy/setup-vps.sh`, is not in the zip.

## Before
- **A push to `master` deploys to the server straight away.** Push only when you are ready to upgrade.
- Leave `/opt/pigeon/.env` as it is. In particular `JWT_SECRET` must not change, or everybody is logged out.
- Optional new settings in `.env`: `MEDIA_QUOTA_BYTES` (storage per person) and `MEDIA_MIN_FREE_BYTES`
  (free disk space below which uploads are refused). Both default to 2 GB.
- Check for free space with `df -h /`: the build and the backup need a few GB.

## Upgrade
Push to `master`, or run `deploy/deploy.sh root@YOUR_SERVER`. Either way the server:
1. puts the new code in `/opt/pigeon` and keeps the last version that worked in `/opt/pigeon/.previous`;
2. builds the new version while the old one keeps running (a failed build changes nothing);
3. stops the old server and saves the database in `/opt/pigeon/backups` (no backup, no upgrade);
4. starts the new version and waits until it answers. The last 10 backups are kept.

Pigeon is offline between steps 3 and 4. Everybody is asked to accept the updated terms once, in the new app or on
the website. The old Android app cannot show them and keeps working with the terms already accepted.

The backups are on the same disk as the database. Copy one to your computer now and then:
`scp root@YOUR_SERVER:/opt/pigeon/backups/pigeon-DATE.dump .`
They do not contain voice notes and photos, which stay in the Docker volume `pigeon_uploads`.

## Going back
On the server: `bash /opt/pigeon/deploy/rollback.sh`. It restores the last version that worked and the
backup made when it was replaced, even after a failed deploy or two. That means **messages sent after the upgrade are lost**. It asks before doing anything,
saves the current database first, and works only for the most recent deploy.

## Android
Install a new APK: the crash fixes include native changes that an over-the-air update cannot deliver.
