#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Peer Watcher (opsional dipasang di STB 1 / cron)
# Fungsi: Mendeteksi SEGERA ketika STB 2 (Geoferdzx) mati lampu / offline,
#         bahkan SEBELUM STB 2 hidup kembali!
# Pasang di crontab STB 1 (tiap 1 menit):
#   * * * * * /root/geoferdzx-peer-watch.sh
# ==============================================================================
set -u

STB2_PING_URL="${STB2_PING_URL:-http://IP_TAILSCALE_STB2:8800/api/public/ping}"
DEVICE_LABEL="${DEVICE_LABEL:-STB 2 (Geoferdzx)}"
STATE_FILE="/tmp/geoferdzx_peer_state.json"

# Isi salah satu / keduanya:
TG_BOT_TOKEN="${TG_BOT_TOKEN:-}"
TG_CHAT_ID="${TG_CHAT_ID:-}"
WEBHOOK_URL="${WEBHOOK_URL:-}"   # Misal webhook n8n STB 1

NOW_WIB="$(TZ=Asia/Jakarta date '+%d %b %Y %H:%M:%S WIB')"
PREV_STATE="online"
FAIL_COUNT=0
OFF_SINCE=""

if [ -f "$STATE_FILE" ]; then
  PREV_STATE="$(grep '^STATE=' "$STATE_FILE" | cut -d= -f2 || echo online)"
  FAIL_COUNT="$(grep '^FAILS=' "$STATE_FILE" | cut -d= -f2 || echo 0)"
  OFF_SINCE="$(grep '^OFF_SINCE=' "$STATE_FILE" | cut -d= -f2- || echo '')"
fi

send_alert() {
  local msg="$1"
  if [ -n "$TG_BOT_TOKEN" ] && [ -n "$TG_CHAT_ID" ]; then
    curl -fsS --max-time 8 -X POST "https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage" \
      -H "Content-Type: application/json" \
      -d "{\"chat_id\":\"${TG_CHAT_ID}\",\"text\":\"${msg}\"}" >/dev/null 2>&1 || true
  fi
  if [ -n "$WEBHOOK_URL" ]; then
    curl -fsS --max-time 8 -X POST "$WEBHOOK_URL" \
      -H "Content-Type: application/json" \
      -d "{\"source\":\"geoferdzx-peer-watch\",\"device\":\"${DEVICE_LABEL}\",\"message\":\"${msg}\",\"time_wib\":\"${NOW_WIB}\"}" >/dev/null 2>&1 || true
  fi
}

if curl -fsS --max-time 5 "$STB2_PING_URL" >/dev/null 2>&1; then
  if [ "$PREV_STATE" = "offline" ]; then
    send_alert "✅ ${DEVICE_LABEL} kembali ONLINE pada ${NOW_WIB} (sebelumnya mati mulai ${OFF_SINCE})."
  fi
  printf "STATE=online\nFAILS=0\nOFF_SINCE=\n" > "$STATE_FILE"
else
  FAIL_COUNT=$((FAIL_COUNT + 1))
  if [ "$PREV_STATE" = "online" ] && [ "$FAIL_COUNT" -ge 2 ]; then
    OFF_SINCE="$NOW_WIB"
    send_alert "⚠️ ${DEVICE_LABEL} TIDAK MERESPONS / MATI sejak sekitar ${OFF_SINCE}!"
    printf "STATE=offline\nFAILS=%s\nOFF_SINCE=%s\n" "$FAIL_COUNT" "$OFF_SINCE" > "$STATE_FILE"
  else
    printf "STATE=%s\nFAILS=%s\nOFF_SINCE=%s\n" "$PREV_STATE" "$FAIL_COUNT" "$OFF_SINCE" > "$STATE_FILE"
  fi
fi
