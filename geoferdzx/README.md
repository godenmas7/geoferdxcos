# Geoferdzx OS

**Web OS Panel ringan bergaya hitam-ungu (*obsidian dark*) untuk Armbian STB (ZTE B860H & perangkat `aarch64`), terinspirasi CasaOS.**

Geoferdzx berjalan **langsung di atas Armbian menggunakan Python 3 stdlib murni** — tanpa `node_modules`, tanpa `pip install`, tanpa menarik image Docker baru (hemat RAM ±21–26 MiB RSS, Mode Hemat RAM default aktif dan hemat ruang disk). Port default **`8800`**, sehingga **aman berdampingan dengan CasaOS (`:80`)**.

---

## Fitur Utama

- **Tampilan Hitam + Ungu Glassmorphism & Responsif Desktop/HP:** Ada dock ala macOS/CasaOS di layar desktop, bottom bar 5 tab + drawer di HP, dan siap di-*Add to Home Screen* (PWA).
- **Atur Wallpaper Kustom:** 3 wallpaper SVG obsidian-ungu bawaan (offline-ready), upload gambar sendiri (`png/jpg/webp/gif`), pakai URL gambar, serta slider Blur & Opacity Overlay yang tersimpan di server.
- **Monitor CPU, RAM, ZRAM & Suhu Akurat:**
  - CPU % delta langsung dari `/proc/stat` + per-core + frekuensi MHz + suhu SoC.
  - RAM fisik akurat dari `/proc/meminfo` (`MemTotal - MemAvailable`, `Buff/Cache`, `Free`, cocok dengan `free -h` & `htop`).
  - ZRAM rasio kompresi & RAM terpakai dari `/sys/block/zram0/mm_stat`.
  - Grafik *live sparkline* 60 titik, status disk `/` & `/DATA` (termasuk cek opsi `nofail`), traffic jaringan RX/TX, dan daftar port TCP aktif (`ss -tlnp`).
- **App Store (Tinggal Install):**
  - **ZRAM 2GB Optimizer** (`ZRAM_PERCENTAGE=107`, `MEM_LIMIT_PERCENTAGE=50`)
  - **Toolkit Server Dasar** (`htop`, `curl`, `jq`, `git`, `net-tools`)
  - **Tailscale VPN Privat**
  - **Docker Engine + Compose** (otomatis mengarahkan `data-root` ke `/DATA/docker` jika `/DATA` ter-mount)
  - **CasaOS (`:80`)**
  - **OpenWA API** (sudah dipasang `mem_limit: 768m`)
  - **n8n Workflow** (sudah dipasang `mem_limit: 768m`, `Asia/Jakarta`, pruning otomatis)
  - **Samba Share (`/DATA`)**, **Uptime Kuma**, **Portainer CE**
  - Dilengkapi pengecekan sisa disk & RAM sebelum install + tombol **Lihat Skrip** + streaming log langsung.
- **Terminal Web Interaktif:** WebSocket PTY murni ke `/bin/bash -l` (`xterm.js` saat online + fallback konsol REST otomatis saat offline) lengkap dengan tombol cepat sentuh HP (`Ctrl+C`, `Tab`, `↑`, `↓`, `free -h`, `docker ps`, `tailscale status`).
- **Peringatan & Notifikasi STB Mati Jam Berapa (Downtime Tracker WIB):**
  - Heartbeat atomik persisten (`fsync`) + deteksi **shutdown bersih** (`ExecStop` systemd) vs **mati mendadak / mati lampu**.
  - Aman untuk STB tanpa baterai RTC (**NTP clock-jump guard**).
  - Mencatat perkiraan jam mati (WIB), jam hidup kembali, durasi padam, banner peringatan di web, Browser Notification API, dan kirim otomatis ke **WhatsApp (OpenWA API)**, **Telegram Bot**, atau **Webhook kustom (n8n)**.
  - Dilengkapi `scripts/geoferdzx-peer-watch.sh` untuk dipasang di STB 1 agar langsung tahu *sebelum* STB 2 hidup kembali!
- **Bridge CasaOS:** Pantau status online/offline CasaOS STB 1 (`http://100.112.247.3` / fallback LAN `http://192.168.100.86`), `n8n` (`/healthz`), `openwa-api`, dan CasaOS lokal di port `:80`. Sekaligus mencatat riwayat jika CasaOS STB 1 mati/online lagi.
- **File Manager `/DATA` & Backup 1-Klik:** Kelola file `/DATA` (blokir baca `.env`/kunci privat otomatis) dan buat arsip backup `.tar.gz` ke `/DATA/backups`.


---

## Optimasi Hemat RAM (v1.1.0)

- **Raw socket HTTP/1.1 & WebSocket server:** menghilangkan modul berat `http.server`, `socketserver`, `http.cookies`, `zoneinfo`, `mimetypes`, `pathlib`, dan `urllib.parse`.
- **Probe HTTP lokal tanpa `ssl`/`urllib`:** cek status CasaOS, `n8n`, dan `OpenWA` memakai TCP socket ringan; modul HTTPS (`urllib.request`) baru dimuat saat mengirim alert Telegram/HTTPS.
- **Flag runtime systemd hemat memori:** `python3 -S -B`, `MALLOC_ARENA_MAX=1`, `PYTHONDONTWRITEBYTECODE=1`, dan `MemoryMax=256M` (tetap lega untuk proses anak `apt-get`/`docker` di App Store).
- **Streaming download 64 KiB:** mengunduh arsip backup besar (misal ~955 MB) tidak lagi memuat seluruh file ke RAM.
- **Adaptive Polling & Mode Eco UI (tombol daun di topbar / Setelan):** server tidur saat tidak ada browser yang membuka panel; tab browser yang tersembunyi otomatis menjeda polling; efek `backdrop-filter: blur` berat dimatikan di HP/laptop agar lebih enteng.
- **1-Klik `RAM Tuner (Hemat Memori STB)` di App Store:** menerapkan `vm.swappiness=100`, `vm.vfs_cache_pressure=50`, `vm.page-cluster=0` khusus ZRAM, dan membatasi ukuran log `systemd-journald` (24 MB RAM / 32 MB disk).

---

## 1. Upload ke GitHub

Ekstrak `geoferdzx-os-v1.1.0.zip`, lalu push isi folder `geoferdzx/` ke repository GitHub baru kamu (misal `https://github.com/USERNAME/geoferdzx.git`):

```bash
cd geoferdzx
git init
git add .
git commit -m "Initial release Geoferdzx OS v1.1.0 (Ultra-Low RAM)"
git branch -M main
git remote add origin https://github.com/USERNAME/geoferdzx.git
git push -u origin main
```

---

## 2. Install di STB 2 (Armbian ZTE B860H) lewat GitHub

Login SSH ke STB 2 sebagai `root`, lalu jalankan:

```bash
git clone https://github.com/USERNAME/geoferdzx.git /tmp/geoferdzx && bash /tmp/geoferdzx/install.sh
```

Atau satu baris langsung dari raw GitHub (jika repo diset **Public**):

```bash
GEOFERDZX_REPO="https://github.com/USERNAME/geoferdzx.git" bash <(curl -fsSL https://raw.githubusercontent.com/USERNAME/geoferdzx/main/install.sh)
```

Setelah selesai, buka di browser HP atau laptop:
- **LAN:** `http://IP_STB2:8800`
- **Tailscale:** `http://IP_TAILSCALE_STB2:8800`
- **Login default (jika dilewati saat install):** username `admin`, password `geoferdzx` (segera ganti di menu **Setelan**).

### Update di kemudian hari
```bash
cd /tmp/geoferdzx && bash update.sh
```
Semua wallpaper upload, pengaturan CasaOS, password, dan riwayat downtime tetap utuh di `/opt/geoferdzx/data`.

---

## 3. Menghubungkan dengan CasaOS (STB 1 & STB 2)

1. **Di Geoferdzx (STB 2):** Buka menu **CasaOS**, masukkan alamat CasaOS STB 1 (contoh `http://100.112.247.3` lewat Tailscale atau `http://192.168.100.86` via LAN), lalu aktifkan opsi pemantauan downtime peer.
2. **Di CasaOS (STB 1):** Kamu bisa menambahkan Geoferdzx sebagai shortcut/bookmark di layar CasaOS dengan mengarahkan URL ke `http://IP_TAILSCALE_STB2:8800`.
3. **Jika CasaOS juga dipasang di STB 2:** Pasang lewat **App Store → CasaOS (Port 80)** — tidak bentrok karena Geoferdzx memakai port `8800`.

---

## 4. Notifikasi Real-Time Saat STB 2 Masih Mati (Opsional)

Geoferdzx otomatis mencatat jam mati & mengirim alert begitu STB 2 **hidup kembali**. Kalau ingin dapat peringatan **tepat saat STB 2 masih offline**, salin `scripts/geoferdzx-peer-watch.sh` ke STB 1, isi `STB2_PING_URL` (arah `/api/public/ping`), serta `TG_BOT_TOKEN`/`TG_CHAT_ID` atau `WEBHOOK_URL` n8n, lalu tambahkan ke `crontab -e` di STB 1:

```cron
* * * * * /root/geoferdzx-peer-watch.sh
```

---

## Catatan Keamanan

- **Jangan port-forward port `8800` ke internet publik.** Gunakan jaringan lokal Wi-Fi atau **Tailscale** untuk akses jarak jauh.
- File sensitif seperti `.env`, `*.key`, `id_rsa*`, dan `auth.json` otomatis diblokir di menu File Manager.
- Untuk STB yang memakai Armbian *community trunk*, hindari menjalankan `apt upgrade` sembarangan sebelum punya backup.
- Lisensi: MIT.
