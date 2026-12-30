#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Cek Kompatibilitas OS, Python & Repo APT (READ-ONLY)
# ==============================================================================
set -u

echo "=== [1] IDENTITAS OS & PYTHON ==="
cat /etc/os-release 2>/dev/null | head -n 6 || true
echo "Python : $(python3 --version 2>/dev/null || echo 'tidak ditemukan')"
PY_VER=$(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])' 2>/dev/null || echo "0.0")
if [ "$PY_VER" = "3.7" ]; then
  echo "INFO   : Python 3.7 terdeteksi (khas Debian Buster). Geoferdzx v1.2 kompatibel 100%."
  echo "INFO   : Jika 'apt-get update' gagal 404 pada repo Buster, arsip resmi pindah ke archive.debian.org."
fi

echo ""
echo "=== [2] DAFTAR SOURCES APT ==="
grep -rhE '^deb ' /etc/apt/sources.list /etc/apt/sources.list.d/*.list 2>/dev/null || echo "(kosong)"

echo ""
echo "=== [3] TES KONEKSI DNS & REPOSITORI ==="
for url in "https://deb.debian.org" "https://archive.debian.org" "https://apt.armbian.com" "https://pkgs.tailscale.com" "https://github.com"; do
  code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 5 "$url" 2>/dev/null || echo "000")
  printf "%-30s -> HTTP %s\n" "$url" "$code"
done

echo ""
echo "=== [4] STATUS DISK & ARMBIAN TRUNK ==="
df -h /
if grep -qiE 'trunk|community' /etc/os-release 2>/dev/null; then
  echo "PERINGATAN: OS Armbian versi community/trunk — hindari 'apt upgrade' sembarangan tanpa backup!"
fi
echo "Pemeriksaan selesai (read-only)."
