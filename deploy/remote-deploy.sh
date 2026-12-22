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

docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
