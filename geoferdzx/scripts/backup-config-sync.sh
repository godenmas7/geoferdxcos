#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Backup Config Ringan (+ Opsi Sync ke Peer via Tailscale)
# Mengarsipkan konfigurasi Geoferdzx (settings, downtime_log, wallpaper) & file compose.
# ==============================================================================
set -euo pipefail

OUT_DIR="/DATA/backups"
if ! mountpoint -q /DATA 2>/dev/null; then
  OUT_DIR="/opt/geoferdzx/data/files/backups"
fi
mkdir -p "$OUT_DIR"

STAMP="$(TZ=Asia/Jakarta date '+%Y-%m-%d_%H%M%S')"
ARCHIVE="${OUT_DIR}/geoferdzx_config_${STAMP}.tar.gz"

TMP_LIST="$(mktemp)"
for p in /opt/geoferdzx/data/settings.json /opt/geoferdzx/data/downtime_log.json /opt/geoferdzx/data/heartbeat.json /opt/geoferdzx/data/wallpapers /DATA/AppData/emperlink/docker-compose.yml /DATA/AppData/geoferdzx; do
  if [ -e "$p" ]; then
    echo "$p" >> "$TMP_LIST"
  fi
done

if [ ! -s "$TMP_LIST" ]; then
  rm -f "$TMP_LIST"
  echo "Tidak ada file konfigurasi untuk dibackup."
  exit 1
fi

tar -czf "$ARCHIVE" -T "$TMP_LIST" 2>/dev/null || true
rm -f "$TMP_LIST"

echo "OK: Backup config tersimpan: $ARCHIVE ($(du -sh "$ARCHIVE" | awk '{print $1}'))"

# Pertahankan maksimal 10 arsip config terbaru
ls -1t "${OUT_DIR}"/geoferdzx_config_*.tar.gz 2>/dev/null | tail -n +11 | xargs -r rm -f

# Opsional kirim salinan ke STB lain lewat SCP (aktifkan dengan env PEER_SCP_TARGET=root@100.112.247.3:/DATA/backups/)
if [ -n "${PEER_SCP_TARGET:-}" ]; then
  echo "Mengirim salinan ke $PEER_SCP_TARGET ..."
  scp -o ConnectTimeout=8 "$ARCHIVE" "$PEER_SCP_TARGET" && echo "Salinan peer OK!" || echo "Salinan peer gagal (pastikan SSH key terpasang)."
fi
