#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Sinkronisasi Jam WIB & NTP (UBAH SISTEM)
# Berguna untuk STB tanpa baterai RTC (misal boot masih tahun 2019).
# ==============================================================================
set -u

echo "Waktu sebelum perbaikan: $(date)"

if command -v timedatectl >/dev/null 2>&1; then
  timedatectl set-timezone Asia/Jakarta 2>/dev/null || true
  timedatectl set-ntp true 2>/dev/null || true
fi

if [ -f /usr/share/zoneinfo/Asia/Jakarta ]; then
  ln -sf /usr/share/zoneinfo/Asia/Jakarta /etc/localtime 2>/dev/null || true
  echo "Asia/Jakarta" > /etc/timezone 2>/dev/null || true
fi

if systemctl list-unit-files 2>/dev/null | grep -q systemd-timesyncd; then
  systemctl enable --now systemd-timesyncd 2>/dev/null || true
  systemctl restart systemd-timesyncd 2>/dev/null || true
fi

sleep 2
YEAR=$(date +%Y)
if [ "$YEAR" -lt 2025 ]; then
  echo "NTP UDP/123 belum sinkron (tahun masih $YEAR). Mencoba sinkron via header HTTP Date..."
  HTTP_DATE="$(curl -fsSI --max-time 6 https://www.google.com 2>/dev/null | grep -i '^date:' | head -n1 | cut -d' ' -f2- | tr -d '\r' || true)"
  if [ -z "$HTTP_DATE" ]; then
    HTTP_DATE="$(curl -fsSI --max-time 6 http://www.gstatic.com/generate_204 2>/dev/null | grep -i '^date:' | head -n1 | cut -d' ' -f2- | tr -d '\r' || true)"
  fi
  if [ -n "$HTTP_DATE" ]; then
    date -s "$HTTP_DATE" >/dev/null 2>&1 && echo "Jam berhasil diset dari HTTP Date: $HTTP_DATE" || echo "Gagal memanggil date -s."
  else
    echo "PERINGATAN: Tidak ada akses internet/HTTP Date. Cek Wi-Fi/DNS dulu."
  fi
fi

echo ""
echo "Waktu sesudah perbaikan: $(TZ=Asia/Jakarta date '+%A, %d %b %Y %H:%M:%S WIB')"
timedatectl status 2>/dev/null | head -n 8 || true
