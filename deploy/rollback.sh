#!/usr/bin/env bash
# On the VPS: go back to the last version that worked AND the database as it was when that version was replaced.
# Everything written since then (messages included) is lost, so it asks first.
# Usage: bash /opt/pigeon/deploy/rollback.sh [backup-file]
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="$PWD"
FILE=docker-compose.prod.yml
[ -f ".previous/$FILE" ] || { echo "No previous version in $DIR/.previous" >&2; exit 1; }
BACKUP="${1:-$(cat .previous/.backup 2>/dev/null || true)}"
[ -n "$BACKUP" ] && [ -s "$BACKUP" ] || { echo "The backup made for the previous version is missing. Choose one from $DIR/backups and give it as an argument." >&2; exit 1; }
echo "This restores $BACKUP and the previous code."
echo "Messages sent after that backup will be LOST. Voice notes and photos on disk are kept."
echo "People who used the app since then may have to log in again (they need their password)."
read -r -p "Type ROLLBACK to continue: " answer
[ "$answer" = ROLLBACK ] || { echo "Cancelled."; exit 1; }
exec 9>/tmp/pigeon-deploy.lock
flock 9 # never at the same time as a deploy

COMPOSE="docker compose --env-file $DIR/.env -f $FILE"
PSQL="$COMPOSE exec -T db psql -v ON_ERROR_STOP=1 -U pigeon -d postgres -c"
# Everything that can fail comes first, while the current version is still running.
echo "==> Building the previous version"
(cd .previous && $COMPOSE build)
$COMPOSE up -d --wait db
echo "==> Restoring the backup next to the current database"
$PSQL 'DROP DATABASE IF EXISTS pigeon_restored WITH (FORCE)'
$PSQL 'CREATE DATABASE pigeon_restored'
$COMPOSE exec -T db pg_restore -U pigeon -d pigeon_restored --exit-on-error < "$BACKUP"

echo "==> Switching"
$COMPOSE stop web server
SAFETY="backups/before-rollback-$(date +%Y%m%d-%H%M%S).dump"
$COMPOSE exec -T db pg_dump -U pigeon -Fc pigeon > "$SAFETY" || { $COMPOSE start server web; exit 1; }
echo "Current data saved to $SAFETY"
$PSQL 'DROP DATABASE pigeon WITH (FORCE)'
$PSQL 'ALTER DATABASE pigeon_restored RENAME TO pigeon'
rm -rf .rolled-back && mkdir .rolled-back
shopt -s dotglob nullglob
for path in *; do
  case "$path" in .env|backups|uploads|.incoming|.previous|.failed|.rolled-back) ;; *) mv "$path" .rolled-back/ ;; esac
done
rm -f .previous/.backup
mv .previous/* . && rmdir .previous
$COMPOSE up -d
echo "Rolled back. The newer code is in $DIR/.rolled-back"
