#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Audit Kesehatan STB (100% READ-ONLY / AMAN)
# Tidak mengubah konfigurasi, tidak restart layanan, tidak membaca .env/token.
# ==============================================================================
set -u

echo "=== [1] WAKTU & UPTIME ==="
TZ=Asia/Jakarta date '+%A, %d %b %Y %H:%M:%S WIB'
uptime -p 2>/dev/null || uptime

echo ""
echo "=== [2] OS, KERNEL, ARSITEKTUR & PYTHON ==="
grep -E '^(PRETTY_NAME|VERSION_CODENAME)=' /etc/os-release 2>/dev/null || uname -a
echo "Kernel : $(uname -r) ($(uname -m))"
echo "Python : $(python3 --version 2>/dev/null || echo 'tidak ada')"

echo ""
echo "=== [3] RAM & ZRAM ==="
free -h
swapon --show 2>/dev/null || true

echo ""
echo "=== [4] SUHU CPU / SoC ==="
for z in /sys/class/thermal/thermal_zone*; do
  if [ -r "$z/temp" ]; then
    t=$(cat "$z/temp" 2>/dev/null || echo 0)
    ty=$(cat "$z/type" 2>/dev/null || basename "$z")
    awk -v ty="$ty" -v t="$t" 'BEGIN { if (t > 200) printf "%s : %.1f°C\n", ty, t/1000; else printf "%s : %.1f°C\n", ty, t }'
  fi
done

echo ""
echo "=== [5] PENYIMPANAN (/ dan /DATA) ==="
lsblk -o NAME,SIZE,FSTYPE,LABEL,MOUNTPOINT 2>/dev/null || true
df -h / /DATA 2>/dev/null || df -h /
echo "Cek /etc/fstab (/DATA):"
grep -v '^#' /etc/fstab 2>/dev/null | grep '/DATA' || echo "  (belum ada entri /DATA di fstab)"

echo ""
echo "=== [6] TAILSCALE & IP ==="
hostname -I 2>/dev/null || true
if command -v tailscale >/dev/null 2>&1; then
  tailscale ip -4 2>/dev/null || echo "Tailscale belum login."
  tailscale status 2>/dev/null | head -n 10 || true
else
  echo "Tailscale belum terpasang."
fi

echo ""
echo "=== [7] DOCKER CONTAINERS (JIKA TERPASANG) ==="
if command -v docker >/dev/null 2>&1; then
  docker ps -a --format "table {{.Names}}\t{{.Image}}\t{{.Status}}" 2>/dev/null || true
  docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}" 2>/dev/null || true
else
  echo "Docker belum terpasang di perangkat ini."
fi

echo ""
echo "=== [8] PORT TCP AKTIF ==="
ss -tln 2>/dev/null || netstat -tln 2>/dev/null || true

echo ""
echo "=== [9] STATUS GEOFERDZX ==="
systemctl is-active geoferdzx 2>/dev/null || echo "service tidak aktif"
echo "Audit selesai (read-only)."
