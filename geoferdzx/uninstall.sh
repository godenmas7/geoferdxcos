#!/usr/bin/env bash
set -euo pipefail
echo "Menghentikan & menghapus service Geoferdzx OS (CasaOS, Docker, dan /DATA TIDAK disentuh)..."
systemctl disable --now geoferdzx.service 2>/dev/null || true
rm -f /etc/systemd/system/geoferdzx.service
systemctl daemon-reload
read -r -p "Hapus juga folder /opt/geoferdzx termasuk wallpaper & log downtime? (y/N): " ANS || true
if [ "${ANS:-N}" = "y" ] || [ "${ANS:-N}" = "Y" ]; then
  rm -rf /opt/geoferdzx
  echo "Folder /opt/geoferdzx dihapus."
else
  echo "Folder /opt/geoferdzx disimpan."
fi
echo "Uninstall selesai."
