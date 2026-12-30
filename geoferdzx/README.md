# Geoferdzx OS v1.2.0

**Web OS Panel ringan Multi-STB (*obsidian glassmorphism*) untuk Armbian STB (ZTE B860H, FiberHome HG680P & `aarch64`), terinspirasi CasaOS.**

Berjalan langsung di atas Armbian menggunakan **Python 3 stdlib murni** — kompatibel penuh **Python 3.7.3 hingga 3.13+**, tanpa `node_modules`, tanpa `pip install`, dan tanpa Docker baru (`python3 -S -B`, `MALLOC_ARENA_MAX=1`, ~21–26 MiB RAM RSS). Port default **`8800`** (tidak bentrok dengan CasaOS `:80`).

---

## Yang Baru di v1.2.0 (Semua Fitur v1.1.0 Tetap Utuh!)

- **Wallpaper Aktif di Semua Layar:** memperbaiki bug `z-index` CSS sehingga wallpaper tampil jernih di Login **dan seluruh menu OS**. Tersedia **6 wallpaper SVG offline** (`Obsidian Nebula`, `Midnight Aurora`, `Violet Grid`, `Emerald Obsidian`, `Cyber Cyan`, `Crimson Eclipse`), **auto-kompres upload foto di browser** (≤1600px, irit disk 6.4G), 4 warna aksen, serta slider Blur, Dim & **Transparansi Kartu** (kolom URL wallpaper sudah dihapus).
- **Tata Letak Baru & Scroll Terisolasi:** jam & tanggal WIB besar, bar cari cepat (lompat ke menu/app/skrip), 4 kartu statistik seragam, grid **Aplikasi & Pintasan** lebih menonjol, panel **Kesehatan & Jaringan** (Tailscale, CasaOS, NTP WIB, Watchdog, Suhu, Port & Python), serta **Mode Layar Monitor (Ambient TV)**.
- **Panel Multi-STB (2 STB dalam 1 Layar):** pantau **STB 2 (Geoferdzx)** dan **STB 1 (CasaOS • `PRODUKSI`)** berdampingan lengkap dengan metrik CPU/RAM/ZRAM/suhu, detail `/DATA` (`sdb1`/`sdc1`, `LABEL=DATAHDD`, status `nofail`), status `mem_limit` container Docker, pengaman konfirmasi ketik **`STB1`** sebelum restart container produksi, dan cek cepat layanan EMPER LINK.
- **Mode Privasi / Screenshot Aman:** ikon mata di *topbar* menyamarkan semua IP Tailscale (`100.•••.•••.•••`) dan IP LAN (`192.168.•••.•••`) secara default, bisa dibuka kapan saja + opsi *auto-hide* otomatis.
- **Tailscale Auto-Install & Panel Lengkap:** `install.sh` otomatis memasang Tailscale (aman dengan fallback jika offline, opsi `GEOFERDZX_SKIP_TAILSCALE=1` dan `GEOFERDZX_TS_AUTHKEY=tskey-...`). Panel menampilkan status, IP masked/revealable, link login interaktif, Auth Key, **Auto-Reconnect Watchdog** cron 2 menit, dan daftar **Peers + Ping**.
- **Script Hub (10 Skrip Kurasi):** filter `Semua`, `Aman`, `Sistem`, `Jaringan`, `STB 1`, label `READ-ONLY` vs `UBAH SISTEM`, pratinjau isi skrip, dan streaming log eksekusi.
- **Cek & Update dari GitHub** di menu **Setelan** (default `godenmas7/geoferdxcos`).

---

## 1. Upload ke Root GitHub (`godenmas7/geoferdxcos`)

Agar perintah `curl` 1 baris dan tombol **Cek Update GitHub** berjalan mulus, upload **isi di dalam** folder `geoferdzx/` langsung ke **root** repository (bukan di dalam subfolder `geoferdzx/`):

- `VERSION`, `README.md`, `LICENSE`, `.gitignore`
- `install.sh`, `update.sh`, `uninstall.sh`
- `server/`, `web/`, `scripts/`

---

## 2. Install di STB 2 (Armbian ZTE B860H)

```bash
git clone https://github.com/godenmas7/geoferdxcos.git /tmp/gfx && bash /tmp/gfx/install.sh
```

Atau 1 baris langsung (setelah file dirapikan di root repo):

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/godenmas7/geoferdxcos/main/install.sh)
```

*(Opsional)* lewati auto-install Tailscale atau pakai Auth Key:
```bash
GEOFERDZX_SKIP_TAILSCALE=1 bash /tmp/gfx/install.sh
# atau:
GEOFERDZX_TS_AUTHKEY="tskey-auth-XXXX" bash /tmp/gfx/install.sh
```

### Update dari versi sebelumnya (v1.0 / v1.1)
```bash
rm -rf /tmp/gfx && git clone https://github.com/godenmas7/geoferdxcos.git /tmp/gfx && bash /tmp/gfx/update.sh
```
Semua wallpaper upload, token, password, dan riwayat downtime tetap utuh di `/opt/geoferdzx/data`.

---

## 3. Pasang Agen Ringan di STB 1 (Multi-STB Tanpa Docker Baru)

Salin `scripts/stb1-metrics-agent.py` ke STB 1 (`/opt/geoferdzx-agent/stb1-metrics-agent.py`), buat token Bearer acak, lalu jalankan lewat `systemd` **hanya di antarmuka Tailscale `100.112.247.3:8810`** (panduan perintah siap salin juga ada di menu **2 STB → Panduan Pasang**). Setelah aktif, masukkan URL `http://100.112.247.3:8810` + token di Geoferdzx STB 2.

Dari arah sebaliknya (CasaOS STB 1), cukup tambahkan shortcut URL mengarah ke `http://IP_TAILSCALE_STB2:8800`.

---

## Catatan Keamanan

- **Jangan *port-forward* port `8800` atau `8810` ke internet publik.** Gunakan LAN atau Tailscale.
- Login default jika menekan Enter saat install: `admin` / `geoferdzx` (segera ganti di menu **Setelan**).
- File sensitif (`.env`, `*.key`, `id_rsa*`, `auth.json`) otomatis diblokir di File Manager.
- Lisensi: MIT.
