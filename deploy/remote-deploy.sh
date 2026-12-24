#!/usr/bin/env bash
# Runs on the VPS after install.sh. Do not start it by hand: run-detached.sh holds the lock that keeps two
# deploys from recreating containers at the same time, and keeps this running when the connection drops.
set -euo pipefail
cd "$(dirname "$0")/.."

# Recover from an interrupted `docker compose up`: Compose temporarily renames the
# old container to "<hash>_pigeon-<service>-1" before replacing it. If a previous
# run died between the rename and the recreate, that leftover blocks the next run.
LEFTOVERS="$(docker ps -a --format '{{.Names}}' | grep -E '^[0-9a-f]{12}_pigeon-' || true)"
if [ -n "$LEFTOVERS" ]; then
  echo "==> Removing leftover containers from an interrupted deploy:"
  echo "$LEFTOVERS"
  echo "$LEFTOVERS" | xargs -r docker rm -f >/dev/null
fi

COMPOSE="docker compose -f docker-compose.prod.yml"

# Build first: if the build fails, the running version is never touched.
$COMPOSE build

# Back up the database before the new server can upgrade it. No backup, no deploy.
# The database itself says whether there is data, so a stopped or removed container is never skipped.
$COMPOSE up -d --wait db
HAS_DATA="$($COMPOSE exec -T db psql -U pigeon -d pigeon -tAc "SELECT to_regclass('public.users') IS NOT NULL")"
if [ "$HAS_DATA" != f ]; then
  mkdir -p backups && chmod 700 backups
  # Only version 2 has this table. The data of version 1 goes to its own folder, which is never cleaned up.
  IS_V1="$($COMPOSE exec -T db psql -U pigeon -d pigeon -tAc "SELECT to_regclass('public.schema_migrations') IS NULL")"
  if [ "$IS_V1" = t ]; then FOLDER=backups/version-1; else FOLDER=backups; fi
  mkdir -p "$FOLDER"
  BACKUP="$FOLDER/pigeon-$(date +%Y%m%d-%H%M%S).dump"
  NEEDED_MB="$($COMPOSE exec -T db psql -U pigeon -d pigeon -tAc "SELECT pg_database_size('pigeon') / 1048576 + 500")"
  FREE_MB="$(df -Pm backups | awk 'NR == 2 { print $4 }')"
  if [ "$FREE_MB" -lt "$NEEDED_MB" ]; then
    echo "Not enough disk space for the backup: $FREE_MB MB free, $NEEDED_MB needed. The old version is still running." >&2
    exit 1
  fi
  echo "==> Backing up the database to $PWD/$BACKUP"
  # Until the new version starts, any error brings the old server back.
  trap 'echo "Backup failed: starting the old server again, nothing was upgraded." >&2; rm -f "$BACKUP.part"; $COMPOSE start server' EXIT
  $COMPOSE stop server
  $COMPOSE exec -T db pg_dump -U pigeon -Fc pigeon > "$BACKUP.part"
  [ -s "$BACKUP.part" ]
  mv "$BACKUP.part" "$BACKUP"
  # The first backup after the version in .previous stopped is the one that belongs to it.
  if [ -d .previous ] && [ ! -f .previous/.backup ]; then echo "$BACKUP" > .previous/.backup; fi
  KEEP="$(cat .previous/.backup 2>/dev/null || echo "$BACKUP")"
  { ls -1t backups/pigeon-*.dump 2>/dev/null || true; } | tail -n +11 | { grep -vxF "$KEEP" || true; } | xargs -r rm --
  trap - EXIT
fi

if ! $COMPOSE up -d --wait --wait-timeout 180; then
  echo "The new version did not become healthy. Server log:" >&2
  $COMPOSE logs --tail 60 server >&2
  echo "Pigeon is offline now. To go back: bash $PWD/deploy/rollback.sh" >&2
  exit 1
fi
docker compose -f docker-compose.prod.yml ps
touch .deployed
# Old images of Pigeon would slowly fill the disk, and uploads stop when it is nearly full.
docker image prune -f --filter label=com.docker.compose.project=pigeon >/dev/null || true
