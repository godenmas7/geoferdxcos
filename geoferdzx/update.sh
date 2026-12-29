#!/usr/bin/env bash
set -euo pipefail
INSTALL_DIR="/opt/geoferdzx"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Memperbarui Geoferdzx OS ke v1.1.0 Mode Hemat RAM (data, wallpaper & log downtime tetap aman)..."
if [ -d "$SRC_DIR/.git" ]; then
  git -C "$SRC_DIR" pull --ff-only
fi
if [ "$SRC_DIR" != "$INSTALL_DIR" ]; then
  cp -rf "$SRC_DIR/server" "$INSTALL_DIR/"
  cp -rf "$SRC_DIR/web" "$INSTALL_DIR/"
  cp -rf "$SRC_DIR/scripts" "$INSTALL_DIR/"
fi
chmod +x "$INSTALL_DIR/server/geoferdzx_server.py" "$INSTALL_DIR/scripts/"*.sh 2>/dev/null || true

# Perbarui unit systemd agar flag hemat RAM (-S -B + MALLOC_ARENA_MAX=1) langsung aktif
cat > /etc/systemd/system/geoferdzx.service <<EOF
[Unit]
Description=Geoferdzx OS — Web OS Panel untuk Armbian STB (Mode Hemat RAM)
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

systemctl daemon-reload
systemctl restart geoferdzx.service
echo "Selesai! Cek pemakaian RAM: systemctl status geoferdzx --no-pager"
