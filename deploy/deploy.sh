#!/usr/bin/env bash
# Manual deploy from your computer: copies the repo to the VPS and rebuilds the stack.
# Usage: deploy/deploy.sh root@SERVER_IP
# Optional env: REMOTE_DIR (default /opt/pigeon), SSH_KEY (path to private key), SSH_PORT (default 22)
# GitHub Actions runs this same script.
set -euo pipefail

TARGET="${1:?usage: deploy/deploy.sh user@host}"
REMOTE_DIR="${REMOTE_DIR:-/opt/pigeon}"
SSH_PORT="${SSH_PORT:-22}"
SSH_ARGS=(-p "$SSH_PORT" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30 -o ServerAliveCountMax=6)
if [ -n "${SSH_KEY:-}" ]; then
  SSH_ARGS+=(-i "$SSH_KEY")
fi

echo "==> Uploading project files and deploying to $TARGET:$REMOTE_DIR"
# Each upload has its own folder. run-detached.sh then does the work under a lock and in the background: a lost
# connection does not stop it, and a second deploy started meanwhile is refused (exit code 75).
tar --exclude-vcs \
    --exclude='./node_modules' --exclude='*/node_modules' \
    --exclude='*/dist' --exclude='./.expo' --exclude='*/.expo' \
    --exclude='./.env' --exclude='./apps/server/.env' --exclude='./apps/mobile/.env' \
    --exclude='*.log' --exclude='./backups' --exclude='./uploads' \
    -czf - . | ssh "${SSH_ARGS[@]}" "$TARGET" "
  mkdir -p '$REMOTE_DIR/.incoming' && NEW=\$(mktemp -d '$REMOTE_DIR/.incoming/XXXXXX') || exit 1
  tar -xzf - -C \"\$NEW\" && touch \"\$NEW\" || { rm -rf \"\$NEW\"; echo 'The upload failed. Nothing was changed.' >&2; exit 1; }
  bash \"\$NEW/deploy/run-detached.sh\" '$REMOTE_DIR' deploy bash \"\$NEW/deploy/install.sh\" '$REMOTE_DIR'
  CODE=\$?
  [ \$CODE = 75 ] && rm -rf \"\$NEW\"
  exit \$CODE" || {
  CODE=$?
  if [ "$CODE" = 255 ]; then
    echo "The connection to the server was lost. If the deploy had started, it goes on. Read its log on the server:" >&2
    echo "  tail -n 40 $REMOTE_DIR/backups/logs/latest.log" >&2
  fi
  exit "$CODE"
}
