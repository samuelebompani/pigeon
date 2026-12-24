#!/usr/bin/env bash
# Runs on the VPS from <dir>/.incoming. Swaps the new code in, then deploys. Unpacking straight over the old
# code would leave deleted screens in the web build.
# .previous always holds the last version that really worked, which is what rollback.sh goes back to.
set -euo pipefail
DIR="${1:?usage: install.sh /opt/pigeon}"
NEW="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$NEW/docker-compose.prod.yml" ] || { echo "Incomplete upload in $NEW" >&2; exit 1; }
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
mv "$NEW"/* "$DIR/"
rmdir "$NEW"
exec bash "$DIR/deploy/remote-deploy.sh"
