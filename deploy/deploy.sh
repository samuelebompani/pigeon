#!/usr/bin/env bash
# Manual deploy from your computer: copies the repo to the VPS and rebuilds the stack.
# Usage: deploy/deploy.sh root@SERVER_IP
# Optional env: REMOTE_DIR (default /opt/pigeon), SSH_KEY (path to private key), SSH_PORT (default 22)
set -euo pipefail

TARGET="${1:?usage: deploy/deploy.sh user@host}"
REMOTE_DIR="${REMOTE_DIR:-/opt/pigeon}"
SSH_PORT="${SSH_PORT:-22}"
SSH_ARGS=(-p "$SSH_PORT" -o StrictHostKeyChecking=accept-new)
if [ -n "${SSH_KEY:-}" ]; then
  SSH_ARGS+=(-i "$SSH_KEY")
fi

echo "==> Uploading project files to $TARGET:$REMOTE_DIR"
tar --exclude-vcs \
    --exclude='./node_modules' --exclude='*/node_modules' \
    --exclude='*/dist' --exclude='./.expo' --exclude='*/.expo' \
    --exclude='./.env' --exclude='./apps/server/.env' --exclude='./apps/mobile/.env' \
    --exclude='*.log' \
    -czf - . | ssh "${SSH_ARGS[@]}" "$TARGET" "mkdir -p '$REMOTE_DIR' && tar -xzf - -C '$REMOTE_DIR'"

echo "==> Building and starting containers"
ssh "${SSH_ARGS[@]}" "$TARGET" "cd '$REMOTE_DIR' && docker compose -f docker-compose.prod.yml up -d --build && docker compose -f docker-compose.prod.yml ps"
