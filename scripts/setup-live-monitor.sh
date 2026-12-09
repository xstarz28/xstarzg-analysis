#!/usr/bin/env bash
# ============================================================================
# XSTARZG — pemasangan pemantau 24/7 dalam satu perintah
# ----------------------------------------------------------------------------
# Jalankan di VM Oracle Cloud Always Free (Ubuntu 22.04/24.04, ARM atau x86):
#   curl -fsSL https://raw.githubusercontent.com/xstarz28/xstarzg-analysis/main/scripts/setup-live-monitor.sh | bash
# Skrip ini: pasang Node 22 + git, ambil kode, minta 4 rahasia, tulis unit
# systemd, lalu menyalakan pemantau. Rahasia diketik di server Anda sendiri dan
# disimpan di /etc/xstarzg/live-monitor.env (hanya root yang bisa baca).
# ============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/xstarzg-analysis}"
ENV_DIR="/etc/xstarzg"
ENV_FILE="$ENV_DIR/live-monitor.env"
SERVICE="/etc/systemd/system/xstarzg-live-monitor.service"

say() { printf '\n\033[1;36m%s\033[0m\n' "$1"; }

say "1/5 Periksa Node dan git"
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -c2- | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs git
fi
echo "node $(node -v)"

say "2/5 Ambil kode XStarZG"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone --depth 1 https://github.com/xstarz28/xstarzg-analysis.git "$APP_DIR"
fi

say "3/5 Masukkan rahasia (tidak dikirim ke siapa pun)"
mkdir -p "$ENV_DIR"; sudo chmod 700 "$ENV_DIR"
if [ -f "$ENV_FILE" ]; then
  echo "Berkas rahasia sudah ada — dilewati. Hapus $ENV_FILE bila ingin mengisi ulang."
else
  read -r -p "TELEGRAM_BOT_TOKEN: " TG
  read -r -p "SENTINEL_SECRET: " SS
  read -r -p "VAPID_PUBLIC_KEY: " VP
  read -r -p "VAPID_PRIVATE_KEY: " VS
  sudo tee "$ENV_FILE" >/dev/null <<EOF
TELEGRAM_BOT_TOKEN=$TG
SENTINEL_SECRET=$SS
VAPID_PUBLIC_KEY=$VP
VAPID_PRIVATE_KEY=$VS
VAPID_SUBJECT=mailto:admin@xstarzganalysis.pages.dev
XSTARZG_API_HOST=https://xstarzganalysis.pages.dev
LIVE_LOCK_TICK_MS=15000
LIVE_ALARM_TICK_MS=15000
LIVE_SCAN_TICK_MS=60000
EOF
  sudo chmod 600 "$ENV_FILE"
fi

say "4/5 Pasang layanan systemd"
sudo tee "$SERVICE" >/dev/null <<EOF
[Unit]
Description=XStarZG Live Monitor
After=network-online.target

[Service]
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$(command -v node) scripts/live-monitor.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now xstarzg-live-monitor

say "5/5 Selesai — 20 baris log terakhir"
sleep 6
sudo journalctl -u xstarzg-live-monitor -n 20 --no-pager || true
echo
echo "Lihat log langsung : sudo journalctl -u xstarzg-live-monitor -f"
echo "Hentikan           : sudo systemctl stop xstarzg-live-monitor"
echo "PENTING: hapus cron 5 menit Worker xstarzg-cron-dispatch di dashboard"
echo "Cloudflare (Settings -> Triggers) supaya pesan tidak dobel."
