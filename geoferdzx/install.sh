#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Geoferdzx OS v1.2.0 — Installer 1-Klik untuk Armbian STB (ZTE B860H / aarch64)
# Ringan (Python 3 stdlib murni, Python 3.7+, TANPA Docker baru & TANPA bentrok CasaOS :80)
# Otomatis ikut memasang Tailscale (kecuali GEOFERDZX_SKIP_TAILSCALE=1)
# ==============================================================================

REPO_URL="${GEOFERDZX_REPO:-https://github.com/godenmas7/geoferdxcos.git}"
INSTALL_DIR="/opt/geoferdzx"
DATA_DIR="/opt/geoferdzx/data"
PORT="${GEOFERDZX_PORT:-8800}"
ADMIN_USER="${GEOFERDZX_ADMIN_USER:-admin}"
ADMIN_PASS="${GEOFERDZX_ADMIN_PASSWORD:-}"
SKIP_TS="${GEOFERDZX_SKIP_TAILSCALE:-0}"
TS_AUTHKEY="${GEOFERDZX_TS_AUTHKEY:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "============================================"
echo "  Geoferdzx OS v1.2.0 Installer (Armbian)"
echo "============================================"

if [ "$(id -u)" -ne 0 ]; then
  echo "[ERROR] Jalankan sebagai root (sudo bash install.sh)."
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "[1/6] Memasang python3, curl, dan ca-certificates..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y --no-install-recommends python3 ca-certificates curl tar
else
  echo "[1/6] Python3 terdeteksi: $(python3 --version)"
fi

echo "[2/6] Menyiapkan direktori $INSTALL_DIR ..."
mkdir -p "$INSTALL_DIR" "$DATA_DIR" "$DATA_DIR/wallpapers"

if [ -f "$SCRIPT_DIR/server/geoferdzx_server.py" ] && [ "$SCRIPT_DIR" != "$INSTALL_DIR" ]; then
  cp -rf "$SCRIPT_DIR/server" "$INSTALL_DIR/"
  cp -rf "$SCRIPT_DIR/web" "$INSTALL_DIR/"
  cp -rf "$SCRIPT_DIR/scripts" "$INSTALL_DIR/"
  cp -f "$SCRIPT_DIR/VERSION" "$SCRIPT_DIR/update.sh" "$SCRIPT_DIR/uninstall.sh" "$SCRIPT_DIR/README.md" "$INSTALL_DIR/" 2>/dev/null || true
elif [ ! -f "$INSTALL_DIR/server/geoferdzx_server.py" ]; then
  command -v git >/dev/null 2>&1 || (apt-get update -y && apt-get install -y git)
  TMP_CLONE="/tmp/geoferdzx-src-$$"
  git clone --depth 1 "$REPO_URL" "$TMP_CLONE"
  SRC_BASE="$TMP_CLONE"
  if [ ! -f "$SRC_BASE/server/geoferdzx_server.py" ] && [ -f "$TMP_CLONE/geoferdzx/server/geoferdzx_server.py" ]; then
    SRC_BASE="$TMP_CLONE/geoferdzx"
  fi
  cp -rf "$SRC_BASE/server" "$SRC_BASE/web" "$SRC_BASE/scripts" "$INSTALL_DIR/"
  cp -f "$SRC_BASE/VERSION" "$SRC_BASE/update.sh" "$SRC_BASE/uninstall.sh" "$SRC_BASE/README.md" "$INSTALL_DIR/" 2>/dev/null || true
  rm -rf "$TMP_CLONE"
fi

chmod +x "$INSTALL_DIR/server/geoferdzx_server.py"
chmod +x "$INSTALL_DIR/scripts/"*.sh "$INSTALL_DIR/scripts/"*.py "$INSTALL_DIR/update.sh" "$INSTALL_DIR/uninstall.sh" 2>/dev/null || true

# Auto-install Tailscale (graceful fallback if offline/archive repo so Geoferdzx never fails!)
if [ "$SKIP_TS" = "1" ]; then
  echo "[3/6] Tailscale dilewati (GEOFERDZX_SKIP_TAILSCALE=1)."
elif command -v tailscale >/dev/null 2>&1; then
  echo "[3/6] Tailscale sudah terpasang: $(tailscale version 2>/dev/null | head -n1 || echo 'OK')"
  systemctl enable --now tailscaled 2>/dev/null || true
else
  echo "[3/6] Memasang Tailscale VPN secara otomatis..."
  if curl -fsSL https://tailscale.com/install.sh | sh; then
    systemctl enable --now tailscaled 2>/dev/null || true
    echo "      Tailscale berhasil terpasang!"
  else
    echo "      [PERINGATAN] Gagal install Tailscale otomatis (bisa dicoba lagi lewat menu Tailscale di panel)."
  fi
fi

# Optional hands-free Tailscale login via Auth Key (never stored on disk!)
if [ -n "$TS_AUTHKEY" ] && command -v tailscale >/dev/null 2>&1; then
  echo "      Menghubungkan Tailscale memakai Auth Key..."
  tailscale up --authkey="$TS_AUTHKEY" || echo "      [INFO] Login Auth Key belum berhasil, bisa login lewat menu Tailscale."
  unset TS_AUTHKEY
fi

# Buat password admin jika belum pernah diset
if [ -z "$ADMIN_PASS" ] && [ ! -f "$DATA_DIR/auth.json" ] && [ -t 0 ]; then
  read -r -p "Masukkan password admin baru [enter=geoferdzx]: " INPUT_PW || true
  ADMIN_PASS="${INPUT_PW:-geoferdzx}"
fi

echo "[4/6] Menyimpan konfigurasi environment..."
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

echo "[5/6] Membuat layanan systemd geoferdzx.service (Mode Hemat RAM)..."
cat > /etc/systemd/system/geoferdzx.service <<EOF
[Unit]
Description=Geoferdzx OS v1.2.0 — Web OS Panel Multi-STB (Mode Hemat RAM)
After=network-online.target time-sync.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${INSTALL_DIR}/geoferdzx.env
Environment=MALLOC_ARENA_MAX=1
Environment=PYTHONDONTWRITEBYTECODE=1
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

echo "[6/6] Menyalakan layanan Geoferdzx..."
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
echo "============================================"
echo "  Geoferdzx OS v1.2.0 BERHASIL TERPASANG!"
echo "============================================"
echo "Akses LAN       : http://${IP_LAN}:${PORT}"
if [ -n "$IP_TS" ]; then
  echo "Akses Tailscale : http://${IP_TS}:${PORT}"
else
  echo "Tailscale       : Terpasang — klik menu Tailscale -> Sambung / Login"
fi
echo "Username        : ${ADMIN_USER}"
echo "Password        : ${ADMIN_PASS:-'(sesuai auth.json lama / default: geoferdzx)'}"
echo "Status service  : systemctl status geoferdzx"
echo ""
echo "Keamanan: JANGAN port-forward port ${PORT} ke internet publik."
echo "CasaOS di port 80 tetap aman & tidak tertimpa."
