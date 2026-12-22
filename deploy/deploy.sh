#!/usr/bin/env bash
# Manual deploy from your computer: copies the repo to the VPS and rebuilds the stack.
# Usage: deploy/deploy.sh root@SERVER_IP
# Optional env: REMOTE_DIR (default /opt/pigeon), SSH_KEY (path to private key), SSH_PORT (default 22)
# Safe to run at the same time as a GitHub Actions deploy: both share an flock on the server.
set -euo pipefail

TARGET="${1:?usage: deploy/deploy.sh user@host}"
REMOTE_DIR="${REMOTE_DIR:-/opt/pigeon}"
SSH_PORT="${SSH_PORT:-22}"
SSH_ARGS=(-p "$SSH_PORT" -o StrictHostKeyChecking=accept-new)
if [ -n "${SSH_KEY:-}" ]; then
  SSH_ARGS+=(-i "$SSH_KEY")
fi

echo "==> Uploading project files and deploying to $TARGET:$REMOTE_DIR"
# Everything (extract + build + restart) runs under a server-side lock so concurrent
# deploys (manual + GitHub Actions) queue up instead of colliding on container names.
tar --exclude-vcs \
    --exclude='./node_modules' --exclude='*/node_modules' \
    --exclude='*/dist' --exclude='./.expo' --exclude='*/.expo' \
    --exclude='./.env' --exclude='./apps/server/.env' --exclude='./apps/mobile/.env' \
    --exclude='*.log' \
    -czf - . | ssh "${SSH_ARGS[@]}" "$TARGET" \
  "flock /tmp/pigeon-deploy.lock bash -c 'mkdir -p \"$REMOTE_DIR\" && tar -xzf - -C \"$REMOTE_DIR\" && bash \"$REMOTE_DIR/deploy/remote-deploy.sh\"'"
