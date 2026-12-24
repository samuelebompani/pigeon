#!/usr/bin/env bash
# Runs on the VPS right after the project files have been extracted.
# Callers (deploy/deploy.sh and the GitHub Actions workflow) hold an flock on
# /tmp/pigeon-deploy.lock so two deploys never recreate containers at the same time.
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
  BACKUP="backups/pigeon-$(date +%Y%m%d-%H%M%S).dump"
  echo "==> Backing up the database to $PWD/$BACKUP"
  $COMPOSE stop server
  if ! $COMPOSE exec -T db pg_dump -U pigeon -Fc pigeon > "$BACKUP.part" || [ ! -s "$BACKUP.part" ]; then
    echo "Backup failed: starting the old server again, nothing was upgraded." >&2
    rm -f "$BACKUP.part"
    $COMPOSE start server
    exit 1
  fi
  mv "$BACKUP.part" "$BACKUP"
  # The first backup after the version in .previous stopped is the one that belongs to it.
  if [ -d .previous ] && [ ! -f .previous/.backup ]; then echo "$BACKUP" > .previous/.backup; fi
  KEEP="$(cat .previous/.backup 2>/dev/null || echo "$BACKUP")"
  ls -1t backups/pigeon-*.dump | tail -n +11 | { grep -vxF "$KEEP" || true; } | xargs -r rm --
fi

if ! $COMPOSE up -d --wait --wait-timeout 180; then
  echo "The new version did not become healthy. Server log:" >&2
  $COMPOSE logs --tail 60 server >&2
  echo "To go back: bash deploy/rollback.sh" >&2
  exit 1
fi
docker compose -f docker-compose.prod.yml ps
touch .deployed
# Old images of Pigeon would slowly fill the disk, and uploads stop when it is nearly full.
docker image prune -f --filter label=com.docker.compose.project=pigeon >/dev/null || true
