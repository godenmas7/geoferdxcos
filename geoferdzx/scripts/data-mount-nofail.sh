#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Cek & Tambah Opsi 'nofail' di /etc/fstab /DATA
# Aman: membuat backup /etc/fstab.bak-gfx terlebih dahulu, TIDAK memformat disk.
# ==============================================================================
set -u

echo "=== Kondisi Disk Saat Ini ==="
lsblk -o NAME,SIZE,FSTYPE,LABEL,UUID,MOUNTPOINT 2>/dev/null || true
echo ""

DATA_LINE="$(grep -v '^#' /etc/fstab 2>/dev/null | awk '$2 == "/DATA" {print}')"
if [ -z "$DATA_LINE" ]; then
  echo "Tidak ditemukan entri mount /DATA di /etc/fstab."
  echo "Info: kalau STB ini pakai HDD eksternal /DATA, format entri aman yang disarankan:"
  echo "  LABEL=DATAHDD  /DATA  ext4  defaults,nofail,x-systemd.device-timeout=15  0  2"
  echo "atau pakai UUID dari lsblk di atas agar tidak gagal saat huruf /dev/sdb1 berubah ke /dev/sdc1."
  exit 0
fi

echo "Entri /DATA saat ini:"
echo "  $DATA_LINE"
if echo "$DATA_LINE" | awk '{print $4}' | grep -qw "nofail"; then
  echo "OK: Opsi 'nofail' SUDAH aktif di /DATA."
  exit 0
fi

BACKUP="/etc/fstab.bak-gfx-$(date +%Y%m%d_%H%M%S)"
cp /etc/fstab "$BACKUP"
echo "Backup fstab disimpan ke: $BACKUP"

python3 - <<'PY'
with open("/etc/fstab", "r", encoding="utf-8") as f:
    lines = f.readlines()
out = []
changed = False
for line in lines:
    stripped = line.strip()
    if stripped and not stripped.startswith("#"):
        parts = stripped.split()
        if len(parts) >= 4 and parts[1] == "/DATA":
            opts = parts[3].split(",")
            if "nofail" not in opts:
                opts.append("nofail")
            if not any(o.startswith("x-systemd.device-timeout=") for o in opts):
                opts.append("x-systemd.device-timeout=15")
            parts[3] = ",".join(opts)
            line = "\t".join(parts) + "\n"
            changed = True
    out.append(line)
if changed:
    with open("/etc/fstab", "w", encoding="utf-8") as f:
        f.writelines(out)
    print("OK: Opsi nofail & device-timeout=15 ditambahkan ke /DATA.")
else:
    print("Tidak ada perubahan.")
PY

systemctl daemon-reload 2>/dev/null || true
echo "Entri /DATA baru:"
grep -v '^#' /etc/fstab | awk '$2 == "/DATA" {print}'
echo "Selesai! Saat HDD telat nyala habis mati lampu, STB tetap bisa boot."
