#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Geoferdzx OS — Installer 1-Klik untuk Armbian STB (ZTE B860H / aarch64)
# Ringan (Python 3 stdlib murni, TANPA Docker baru & TANPA bentrok CasaOS :80)
# ==============================================================================

REPO_URL="${GEOFERDZX_REPO:-}"
INSTALL_DIR="/opt/geoferdzx"
DATA_DIR="/opt/geoferdzx/data"
PORT="${GEOFERDZX_PORT:-8800}"
ADMIN_USER="${GEOFERDZX_ADMIN_USER:-admin}"
ADMIN_PASS="${GEOFERDZX_ADMIN_PASSWORD:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=========================================="
echo "  Geoferdzx OS Installer (STB Armbian)"
echo "=========================================="

if [ "$(id -u)" -ne 0 ]; then
  echo "[ERROR] Jalankan sebagai root (sudo bash install.sh)."
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "[1/5] Memasang python3..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y --no-install-recommends python3 ca-certificates curl tar
else
  echo "[1/5] Python3 terdeteksi: $(python3 --version)"
fi

echo "[2/5] Menyiapkan direktori $INSTALL_DIR ..."
mkdir -p "$INSTALL_DIR" "$DATA_DIR" "$DATA_DIR/wallpapers"

if [ -f "$SCRIPT_DIR/server/geoferdzx_server.py" ] && [ "$SCRIPT_DIR" != "$INSTALL_DIR" ]; then
  cp -rf "$SCRIPT_DIR/server" "$INSTALL_DIR/"
  cp -rf "$SCRIPT_DIR/web" "$INSTALL_DIR/"
  cp -rf "$SCRIPT_DIR/scripts" "$INSTALL_DIR/"
  cp -f "$SCRIPT_DIR/update.sh" "$SCRIPT_DIR/uninstall.sh" "$SCRIPT_DIR/README.md" "$INSTALL_DIR/" 2>/dev/null || true
elif [ -n "$REPO_URL" ] && [ ! -f "$INSTALL_DIR/server/geoferdzx_server.py" ]; then
  command -v git >/dev/null 2>&1 || (apt-get update -y && apt-get install -y git)
  TMP_CLONE="/tmp/geoferdzx-src-$$"
  git clone --depth 1 "$REPO_URL" "$TMP_CLONE"
  cp -rf "$TMP_CLONE/server" "$TMP_CLONE/web" "$TMP_CLONE/scripts" "$INSTALL_DIR/"
  cp -f "$TMP_CLONE/update.sh" "$TMP_CLONE/uninstall.sh" "$TMP_CLONE/README.md" "$INSTALL_DIR/" 2>/dev/null || true
  rm -rf "$TMP_CLONE"
fi

chmod +x "$INSTALL_DIR/server/geoferdzx_server.py"
chmod +x "$INSTALL_DIR/scripts/"*.sh "$INSTALL_DIR/update.sh" "$INSTALL_DIR/uninstall.sh" 2>/dev/null || true

# Buat password admin jika belum pernah diset (interactive jika TTY tersedia)
if [ -z "$ADMIN_PASS" ] && [ ! -f "$DATA_DIR/auth.json" ] && [ -t 0 ]; then
  read -r -p "Masukkan password admin baru [enter=geoferdzx]: " INPUT_PW || true
  ADMIN_PASS="${INPUT_PW:-geoferdzx}"
fi

echo "[3/5] Menyimpan konfigurasi environment..."
cat > "$INSTALL_DIR/geoferdzx.env" <<EOF
GEOFERDZX_HOST=0.0.0.0
GEOFERDZX_PORT=${PORT}
GEOFERDZX_DATA_DIR=${DATA_DIR}
GEOFERDZX_FILES_ROOT=/DATA
EOF
if [ -n "$ADMIN_PASS" ] && [ ! -f "$DATA_DIR/auth.json" ]; then
  cat >> "$INSTALL_DIR/geoferdzx.env" <<EOF
GEOFERDZX_ADMIN_USER=${ADMIN_USER}
GEOFERDZX_ADMIN_PASSWORD=${ADMIN_PASS}
EOF
fi
chmod 600 "$INSTALL_DIR/geoferdzx.env"

echo "[4/5] Membuat layanan systemd geoferdzx.service ..."
cat > /etc/systemd/system/geoferdzx.service <<EOF
[Unit]
Description=Geoferdzx OS — Web OS Panel untuk Armbian STB
After=network-online.target time-sync.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${INSTALL_DIR}/geoferdzx.env
Environment=MALLOC_ARENA_MAX=1
Environment=PYTHONDONTWRITEBYTECODE=1
# Panel Python sendiri ~21-26 MiB; batas 256M memberi ruang proses anak apt-get/docker di App Store
MemoryMax=256M
ExecStart=/usr/bin/python3 -S -B ${INSTALL_DIR}/server/geoferdzx_server.py
ExecStop=/usr/bin/python3 -S -B ${INSTALL_DIR}/server/geoferdzx_server.py --mark-clean
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

echo "[5/5] Menyalakan layanan Geoferdzx..."
systemctl daemon-reload
systemctl enable --now geoferdzx.service
sleep 2

# Bersihkan password plaintext dari env setelah auth.json berhasil dibuat
if [ -f "$DATA_DIR/auth.json" ]; then
  sed -i '/^GEOFERDZX_ADMIN_PASSWORD=/d' "$INSTALL_DIR/geoferdzx.env" 2>/dev/null || true
fi

IP_LAN="$(hostname -I 2>/dev/null | awk '{print $1}' || echo 'IP_STB')"
IP_TS="$(tailscale ip -4 2>/dev/null | head -n 1 || true)"

echo ""
echo "=========================================="
echo "  Geoferdzx OS BERHASIL TERPASANG!"
echo "=========================================="
echo "Akses LAN       : http://${IP_LAN}:${PORT}"
if [ -n "$IP_TS" ]; then
  echo "Akses Tailscale : http://${IP_TS}:${PORT}"
fi
echo "Username        : ${ADMIN_USER}"
echo "Password        : ${ADMIN_PASS:-'(sesuai auth.json lama / default: geoferdzx)'}"
echo "Status service  : systemctl status geoferdzx"
echo ""
echo "Catatan keamanan: JANGAN port-forward port ${PORT} ke internet publik."
echo "Gunakan Tailscale untuk akses aman dari luar rumah."
echo "CasaOS di port 80 tetap aman & tidak tertimpa."
