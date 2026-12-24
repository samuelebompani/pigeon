#!/usr/bin/env bash
# Runs on the VPS from <dir>/.incoming/<random>, started by run-detached.sh. Swaps the new code in, then deploys.
# Unpacking straight over the old code would leave deleted screens in the web build.
# .previous always holds the last version that really worked, which is what rollback.sh goes back to.
# backups/version-1 holds the code and the last data of version 1, and is never deleted by a deploy.
set -euo pipefail
DIR="${1:?usage: install.sh /opt/pigeon}"
NEW="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$NEW/docker-compose.prod.yml" ] || { echo "Incomplete upload in $NEW" >&2; exit 1; }

# A full disk stops the running database too, so check before touching anything.
MIN_FREE_MB="${MIN_FREE_MB:-3000}"
for place in "$DIR" "$(docker info -f '{{.DockerRootDir}}')"; do
  FREE_MB="$(df -Pm "$place" 2>/dev/null | awk 'NR == 2 { print $4 }' || true)"
  if [ -n "$FREE_MB" ] && [ "$FREE_MB" -lt "$MIN_FREE_MB" ]; then
    echo "Only $FREE_MB MB free on the disk of $place, $MIN_FREE_MB needed. Nothing was changed." >&2
    echo "'docker builder prune' frees old build files and is safe. Never use 'docker volume prune' or 'down -v'." >&2
    rm -rf "$NEW"
    exit 1
  fi
done
find "$DIR/.incoming" -mindepth 1 -maxdepth 1 ! -path "$NEW" -mmin +120 -exec rm -rf {} + # uploads cut short

# Version 1 has no install.sh.
if [ -f "$DIR/docker-compose.prod.yml" ] && [ ! -f "$DIR/deploy/install.sh" ]; then IS_V1=yes; else IS_V1=no; fi
# remote-deploy.sh writes .deployed at the very end. Code without it, next to an existing .previous, is a deploy
# that failed: it must not push out the good version.
if [ -d "$DIR/.previous" ] && [ ! -f "$DIR/.deployed" ]; then
  KEEP="$DIR/.failed"
else
  KEEP="$DIR/.previous"
fi
rm -rf "$KEEP"
mkdir "$KEEP"
shopt -s dotglob nullglob
for path in "$DIR"/*; do
  case "$(basename "$path")" in
    .env|backups|uploads|.incoming|.previous|.failed|.rolled-back) ;; # settings, data and other versions stay
    *) mv "$path" "$KEEP/" ;;
  esac
done
if [ "$IS_V1" = yes ]; then
  mkdir -p "$DIR/backups/version-1"
  rm -rf "$DIR/backups/version-1/code"
  cp -a "$KEEP" "$DIR/backups/version-1/code"
fi
mv "$NEW"/* "$DIR/"
rmdir "$NEW"
exec bash "$DIR/deploy/remote-deploy.sh"
