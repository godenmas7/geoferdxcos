#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Bersihkan Cache Aman (UBAH SISTEM)
# TIDAK menyentuh /var/lib/containerd, data Docker, n8n, openwa, atau /DATA!
# ==============================================================================
set -u

echo "=== Ruang Disk Sebelum Pembersihan ==="
df -h /

echo ""
echo "[1/3] Membersihkan cache paket APT..."
apt-get clean 2>/dev/null || true
rm -rf /var/cache/apt/archives/partial/* 2>/dev/null || true

echo "[2/3] Memangkas log systemd-journald (simpan 3 hari / maks 24M)..."
if command -v journalctl >/dev/null 2>&1; then
  journalctl --vacuum-time=3d --vacuum-size=24M 2>/dev/null || true
fi

echo "[3/3] Membersihkan file sementara > 7 hari di /tmp..."
find /tmp -maxdepth 1 -type f -mtime +7 ! -name 'geoferdzx*' -delete 2>/dev/null || true

echo ""
echo "=== Ruang Disk Sesudah Pembersihan ==="
df -h /
echo "Aman! Docker (/var/lib/containerd) & data aplikasi tidak disentuh."
