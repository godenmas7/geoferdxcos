#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Watchdog Auto-Reconnect Jaringan & Tailscale (UBAH SISTEM)
# Cek koneksi router gateway + Tailscale; jika putus pasca mati lampu, otomatis
# restart tailscaled / tailscale up (tanpa hapus login).
# Mode:
#   bash net-tailscale-watchdog.sh          -> cek sekali sekarang
#   bash net-tailscale-watchdog.sh --install -> pasang cron tiap 2 menit
#   bash net-tailscale-watchdog.sh --remove  -> hapus cron watchdog
# ==============================================================================
set -u

CRON_TAG="geoferdzx-ts-watchdog"
SELF_PATH="$(readlink -f "$0" 2>/dev/null || echo /opt/geoferdzx/scripts/net-tailscale-watchdog.sh)"
STATE_LOG="/var/log/geoferdzx-watchdog.log"

log_msg() {
  local line="[$(TZ=Asia/Jakarta date '+%Y-%m-%d %H:%M:%S WIB')] $1"
  echo "$line"
  echo "$line" >> "$STATE_LOG" 2>/dev/null || true
  if [ -f "$STATE_LOG" ] && [ "$(wc -l < "$STATE_LOG" 2>/dev/null || echo 0)" -gt 200 ]; then
    tail -n 100 "$STATE_LOG" > "${STATE_LOG}.tmp" 2>/dev/null && mv "${STATE_LOG}.tmp" "$STATE_LOG" 2>/dev/null || true
  fi
}

case "${1:-check}" in
  --install)
    if ! command -v crontab >/dev/null 2>&1; then
      echo "ERROR: crontab belum tersedia. Pasang paket cron dulu."
      exit 1
    fi
    LINE="*/2 * * * * bash ${SELF_PATH} >/dev/null 2>&1 # ${CRON_TAG}"
    (crontab -l 2>/dev/null | grep -v "$CRON_TAG" || true; echo "$LINE") | crontab -
    echo "OK: Watchdog dipasang di cron tiap 2 menit."
    crontab -l | grep "$CRON_TAG"
    exit 0
    ;;
  --remove)
    (crontab -l 2>/dev/null | grep -v "$CRON_TAG" || true) | crontab -
    echo "OK: Watchdog dihapus dari cron."
    exit 0
    ;;
esac

# 1. Cek gateway router
GW="$(ip route 2>/dev/null | awk '/^default/ {print $3; exit}')"
if [ -n "$GW" ]; then
  if ping -c 2 -W 2 "$GW" >/dev/null 2>&1; then
    echo "Gateway LAN ($GW): OK"
  else
    log_msg "Gateway LAN ($GW) gagal ping — mencoba restart jaringan..."
    if command -v nmcli >/dev/null 2>&1; then
      nmcli networking off >/dev/null 2>&1 || true
      sleep 2
      nmcli networking on >/dev/null 2>&1 || true
    fi
  fi
else
  log_msg "Default route kosong — menunggu Wi-Fi/LAN."
fi

# 2. Cek Tailscale
if ! command -v tailscale >/dev/null 2>&1; then
  echo "Tailscale belum terpasang."
  exit 0
fi

if ! systemctl is-active --quiet tailscaled 2>/dev/null; then
  log_msg "tailscaled mati — menyalakan ulang..."
  systemctl restart tailscaled 2>/dev/null || true
  sleep 3
fi

TS_IP="$(tailscale ip -4 2>/dev/null | head -n1 || true)"
TS_JSON="$(tailscale status --json 2>/dev/null || true)"
if [ -z "$TS_IP" ] || echo "$TS_JSON" | grep -q '"BackendState"[[:space:]]*:[[:space:]]*"Stopped"'; then
  log_msg "Tailscale terputus/Stopped — mencoba reconnect 'tailscale up'..."
  systemctl restart tailscaled 2>/dev/null || true
  sleep 3
  timeout 12 tailscale up >/dev/null 2>&1 || true
  TS_IP="$(tailscale ip -4 2>/dev/null | head -n1 || true)"
fi

if [ -n "$TS_IP" ]; then
  echo "Tailscale: OK ($TS_IP)"
else
  log_msg "Tailscale belum tersambung (mungkin perlu login lewat menu Tailscale)."
fi
