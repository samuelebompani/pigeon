#!/usr/bin/env bash
# On the VPS: go back to older code AND to the database as it was when that code was replaced.
# Everything written since then (messages included) is lost, so it asks first.
# Usage: bash /opt/pigeon/deploy/rollback.sh                back to the last version that worked
#        bash /opt/pigeon/deploy/rollback.sh version-1      back to version 1, even after many deploys
#        A backup file can follow, to use that one instead: rollback.sh [version-1] backups/pigeon-DATE.dump
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="$PWD"
FILE=docker-compose.prod.yml

if [ "${1:-}" != --confirmed ]; then
  if [ "${1:-}" = version-1 ]; then
    shift
    SOURCE=backups/version-1/code
    BACKUP="${1:-$(ls -1t backups/version-1/pigeon-*.dump 2>/dev/null | head -n 1 || true)}"
    WHAT="VERSION 1, with the data of the day it was replaced"
  else
    SOURCE=.previous
    BACKUP="${1:-$(cat .previous/.backup 2>/dev/null || true)}"
    WHAT="the previous version"
  fi
  [ -f "$SOURCE/$FILE" ] || { echo "The code to go back to is missing: $DIR/$SOURCE" >&2; exit 1; }
  [ -n "$BACKUP" ] && [ -s "$BACKUP" ] || { echo "The backup made for that version is missing. Choose one from $DIR/backups and give it as an argument." >&2; exit 1; }
  echo "Going back to $WHAT."
  echo "Backup: $BACKUP, made on $(date -r "$BACKUP" '+%Y-%m-%d at %H:%M')."
  echo "WARNING: every message and every account created after that moment will be LOST."
  echo "Voice notes and photos on disk are kept. People may have to log in again (they need their password)."
  read -r -p "Type ROLLBACK to continue: " answer
  [ "$answer" = ROLLBACK ] || { echo "Cancelled."; exit 1; }
  exec bash deploy/run-detached.sh "$DIR" rollback bash "$DIR/deploy/rollback.sh" --confirmed "$SOURCE" "$BACKUP"
fi

SOURCE="$2"
BACKUP="$3"
COMPOSE="docker compose --env-file $DIR/.env -f $FILE"
PSQL="$COMPOSE exec -T db psql -v ON_ERROR_STOP=1 -U pigeon -d postgres"
# Everything that can fail comes first, while the current version is still running.
echo "==> Building the older version"
(cd "$SOURCE" && $COMPOSE build)
$COMPOSE up -d --wait db
# Room for a second copy of the database and for the safety dump.
NEEDED_MB="$($PSQL -tAc "SELECT 2 * pg_database_size('pigeon') / 1048576 + 500")"
FREE_MB="$(df -Pm backups | awk 'NR == 2 { print $4 }')"
[ "$FREE_MB" -ge "$NEEDED_MB" ] || { echo "Not enough disk space: $FREE_MB MB free, $NEEDED_MB needed. Nothing was changed." >&2; exit 1; }
echo "==> Restoring the backup next to the current database"
$PSQL -c 'DROP DATABASE IF EXISTS pigeon_restored WITH (FORCE)'
$PSQL -c 'CREATE DATABASE pigeon_restored'
$COMPOSE exec -T db pg_restore -U pigeon -d pigeon_restored --exit-on-error < "$BACKUP"

echo "==> Switching"
trap 'echo "Rollback failed before the switch: starting the current version again." >&2; $COMPOSE start server web' EXIT
$COMPOSE stop web server
SAFETY="backups/before-rollback-$(date +%Y%m%d-%H%M%S).dump"
$COMPOSE exec -T db pg_dump -U pigeon -Fc pigeon > "$SAFETY"
echo "Current data saved to $SAFETY"
trap - EXIT
$PSQL -c 'DROP DATABASE pigeon WITH (FORCE)'
$PSQL -c 'ALTER DATABASE pigeon_restored RENAME TO pigeon'
rm -rf .rolled-back && mkdir .rolled-back
shopt -s dotglob nullglob
for path in *; do
  case "$path" in .env|backups|uploads|.incoming|.previous|.failed|.rolled-back) ;; *) mv "$path" .rolled-back/ ;; esac
done
cp -a "$SOURCE"/. .
rm -rf .backup .previous
$COMPOSE up -d --wait --wait-timeout 180
echo "Rolled back. The newer code is in $DIR/.rolled-back"
echo "IMPORTANT: the branch master still has the newer version. Do not push to master and do not run the Deploy"
echo "workflow until the problem is fixed: either one would upgrade this server again."
