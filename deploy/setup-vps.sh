#!/usr/bin/env bash
# One-time bootstrap for a fresh Debian 12 / Ubuntu 24.04 VPS.
# Run as root:  bash setup-vps.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run as root (sudo bash $0)" >&2
  exit 1
fi

APP_DIR="${APP_DIR:-/opt/pigeon}"
export DEBIAN_FRONTEND=noninteractive

echo "==> Installing base packages"
apt-get update -y
apt-get install -y ca-certificates curl git ufw

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker Engine + Compose plugin"
  curl -fsSL https://get.docker.com | sh
else
  echo "==> Docker already installed"
fi
systemctl enable --now docker

echo "==> Configuring firewall (SSH, HTTP, HTTPS)"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "==> Preparing $APP_DIR"
mkdir -p "$APP_DIR"
ENV_FILE="$APP_DIR/.env"
touch "$ENV_FILE"
chmod 600 "$ENV_FILE"

if ! grep -q '^JWT_SECRET=' "$ENV_FILE"; then
  echo "JWT_SECRET=$(openssl rand -hex 32)" >> "$ENV_FILE"
fi
if ! grep -q '^DB_PASSWORD=' "$ENV_FILE"; then
  echo "DB_PASSWORD=$(openssl rand -hex 24)" >> "$ENV_FILE"
fi
if ! grep -q '^DOMAIN=' "$ENV_FILE"; then
  echo "DOMAIN=" >> "$ENV_FILE"
fi
if ! grep -q '^PIGEON_TICK_MS=' "$ENV_FILE"; then
  echo "PIGEON_TICK_MS=20000" >> "$ENV_FILE"
fi

# Public IPv4 (used only to suggest a free sslip.io hostname if DOMAIN is still empty).
IP="$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"

echo
echo "=============================================================="
echo " Bootstrap done."
echo
if [ -n "$IP" ]; then
  echo " Suggested temporary hostname: ${IP}.sslip.io"
  echo " (edit DOMAIN in $ENV_FILE if you want to use it)"
fi
echo " Set your hostname in $ENV_FILE, e.g.:"
echo "   DOMAIN=pigeon.example.com   # or ${IP:-<server-ip>}.sslip.io"
echo
echo " Then deploy from your computer (repo root):"
echo "   deploy/deploy.sh root@${IP:-<server-ip>}"
echo " or push to master and let GitHub Actions deploy."
echo "=============================================================="
