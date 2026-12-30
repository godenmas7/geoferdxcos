#!/usr/bin/env python3
"""
Geoferdzx Multi-Node Metrics Agent — Khusus STB 1 (HG680P / CasaOS)
==================================================================
- 100% Python 3 standard library (kompatibel Python 3.7+ hingga 3.13+, TANPA Docker baru!)
- Hemat RAM (~15-18 MiB dengan python3 -S -B & MALLOC_ARENA_MAX=1)
- Aman: default bind HANYA ke IP Tailscale (100.112.247.3) + wajib token Bearer!
- Melaporkan CPU delta, RAM available, ZRAM, suhu, disk /, HDD /DATA (nama partisi sdb1/sdc1,
  LABEL=DATAHDD, status nofail), daftar container Docker + deteksi ada/tidaknya mem_limit!
- Opsional: endpoint POST /docker/action (start/stop/restart) dengan konfirmasi header X-Confirm=STB1
- Opsional: Watchdog dua arah — memantau STB 2 (/api/public/ping) dan kirim alert Telegram/Webhook!

Cara pasang cepat di STB 1 (jalankan sebagai root di STB 1):
  mkdir -p /opt/geoferdzx-agent
  # Salin file stb1-metrics-agent.py ke /opt/geoferdzx-agent/
  # Set GEOFERDZX_AGENT_TOKEN & jalankan dengan python3 -S -B
"""

import datetime
import json
import os
import re
import signal
import socket
import sys
import threading
import time

VERSION = "1.2.0"
WIB = datetime.timezone(datetime.timedelta(hours=7), name="WIB")
BIND_HOST = os.environ.get("GEOFERDZX_AGENT_BIND", "100.112.247.3")
BIND_PORT = int(os.environ.get("GEOFERDZX_AGENT_PORT", "8810"))
AGENT_TOKEN = os.environ.get("GEOFERDZX_AGENT_TOKEN", "").strip()
NODE_LABEL = os.environ.get("GEOFERDZX_NODE_LABEL", "STB 1 • HG680P (CasaOS)")

# Optional two-way watchdog targeting STB 2 (Geoferdzx)
WATCH_STB2_URL = os.environ.get("WATCH_STB2_URL", "").strip()  # e.g. http://100.x.x.x:8800/api/public/ping
TG_BOT_TOKEN = os.environ.get("TG_BOT_TOKEN", "").strip()
TG_CHAT_ID = os.environ.get("TG_CHAT_ID", "").strip()
ALERT_WEBHOOK_URL = os.environ.get("ALERT_WEBHOOK_URL", "").strip()

_PREV_CPU = {}
_PREV_T = 0.0
_DOCKER_CACHE = {"ts": 0.0, "data": []}
_STOP = threading.Event()


def read_text(path, default=""):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    except Exception:
        return default


def fmt_wib(epoch=None):
    dt = datetime.datetime.now(WIB) if epoch is None else datetime.datetime.fromtimestamp(epoch, tz=WIB)
    return dt.strftime("%d %b %Y %H:%M:%S WIB")


def _read_proc_stat():
    out = {}
    for line in read_text("/proc/stat").splitlines():
        if line.startswith("cpu "):
            parts = line.split()
            out["cpu"] = [int(x) for x in parts[1:9]]
            break
    return out


def _sample_cpu_pct():
    global _PREV_CPU, _PREV_T
    now = time.monotonic()
    curr = _read_proc_stat()
    pct = 0.0
    if "cpu" in curr and "cpu" in _PREV_CPU:
        cvals = curr["cpu"]
        pvals = _PREV_CPU["cpu"]
        dt = sum(cvals) - sum(pvals)
        di = (cvals[3] + cvals[4]) - (pvals[3] + pvals[4])
        if dt > 0:
            pct = round(max(0.0, min(100.0, ((dt - di) / dt) * 100.0)), 1)
    _PREV_CPU = curr
    _PREV_T = now
    return pct


def _read_temp():
    base = "/sys/class/thermal"
    if not os.path.isdir(base):
        return None
    vals = []
    for entry in sorted(os.listdir(base)):
        if not entry.startswith("thermal_zone"):
            continue
        s = read_text(os.path.join(base, entry, "temp")).strip()
        if not s:
            continue
        try:
            v = float(s)
            c = v / 1000.0 if v > 200 else v
            if 0 < c < 130:
                vals.append(c)
        except Exception:
            continue
    return round(max(vals), 1) if vals else None


def _read_zram():
    mm = read_text("/sys/block/zram0/mm_stat")
    if not mm:
        return {"present": False}
    parts = [int(x) for x in mm.split()]
    orig = parts[0] if len(parts) > 0 else 0
    compr = parts[1] if len(parts) > 1 else 0
    mem_used = parts[2] if len(parts) > 2 else 0
    dsize = int(read_text("/sys/block/zram0/disksize", "0").strip() or 0)
    return {
        "present": True,
        "disksize_bytes": dsize,
        "mem_used_bytes": mem_used,
        "ratio": round(orig / compr, 2) if compr > 0 else 0.0,
    }


def _read_mount_info(mount_path):
    dev = ""
    fs = ""
    for line in read_text("/proc/mounts").splitlines():
        parts = line.split()
        if len(parts) >= 3 and parts[1] == mount_path:
            dev, fs = parts[0], parts[2]
            break
    label = ""
    if dev and os.path.exists(dev):
        # Resolve /dev/disk/by-label/* symlinks
        lroot = "/dev/disk/by-label"
        if os.path.isdir(lroot):
            real_dev = os.path.realpath(dev)
            for name in os.listdir(lroot):
                if os.path.realpath(os.path.join(lroot, name)) == real_dev:
                    label = name
                    break
    fstab = read_text("/etc/fstab")
    has_nofail = False
    fstab_spec = ""
    for line in fstab.splitlines():
        s = line.strip()
        if s and not s.startswith("#"):
            parts = s.split()
            if len(parts) >= 4 and parts[1] == mount_path:
                fstab_spec = parts[0]
                has_nofail = "nofail" in parts[3].split(",")
                break
    return {
        "device": dev,
        "fstype": fs,
        "label": label,
        "fstab_spec": fstab_spec,
        "has_nofail": has_nofail,
        "is_mount": os.path.ismount(mount_path),
    }


def _read_disks():
    out = []
    for path in ("/", "/DATA"):
        info = _read_mount_info(path)
        if path == "/DATA" and not info["is_mount"]:
            out.append({
                "mount": path, "mounted": False, "device": "", "label": "",
                "total_bytes": 0, "used_bytes": 0, "avail_bytes": 0, "percent": 0.0,
                "has_nofail": info["has_nofail"], "fstab_spec": info["fstab_spec"],
            })
            continue
        try:
            st = os.statvfs(path)
            total = st.f_blocks * st.f_frsize
            avail = st.f_bavail * st.f_frsize
            used = total - (st.f_bfree * st.f_frsize)
            pct = round((used / (used + avail)) * 100.0, 1) if (used + avail) > 0 else 0.0
            out.append({
                "mount": path, "mounted": info["is_mount"], "device": info["device"],
                "label": info["label"], "total_bytes": total, "used_bytes": used,
                "avail_bytes": avail, "percent": pct,
                "has_nofail": info["has_nofail"], "fstab_spec": info["fstab_spec"],
            })
        except Exception:
            continue
    return out


def _read_docker():
    now = time.time()
    if (now - _DOCKER_CACHE["ts"]) < 10.0:
        return _DOCKER_CACHE["data"]
    import subprocess
    containers = []
    try:
        ps = subprocess.run(
            ["docker", "ps", "-a", "--format", "{{.Names}}|{{.Image}}|{{.Status}}|{{.State}}"],
            capture_output=True, text=True, timeout=5,
        )
        if ps.returncode != 0:
            _DOCKER_CACHE["ts"], _DOCKER_CACHE["data"] = now, []
            return []
        stats_map = {}
        st = subprocess.run(
            ["docker", "stats", "--no-stream", "--format", "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}"],
            capture_output=True, text=True, timeout=8,
        )
        if st.returncode == 0:
            for line in st.stdout.splitlines():
                parts = line.split("|")
                if len(parts) >= 3:
                    stats_map[parts[0]] = (parts[1], parts[2])
        names = [l.split("|")[0] for l in ps.stdout.splitlines() if l.strip()]
        mem_limits = {}
        if names:
            ins = subprocess.run(
                ["docker", "inspect"] + names + ["--format", "{{.Name}}|{{.HostConfig.Memory}}"],
                capture_output=True, text=True, timeout=5,
            )
            if ins.returncode == 0:
                for line in ins.stdout.splitlines():
                    p = line.strip().split("|")
                    if len(p) == 2:
                        mem_limits[p[0].lstrip("/")] = int(p[1]) if p[1].isdigit() else 0
        for line in ps.stdout.splitlines():
            parts = line.split("|")
            if len(parts) >= 4:
                name = parts[0]
                cpu_s, mem_s = stats_map.get(name, ("-", "-"))
                lim = mem_limits.get(name, 0)
                containers.append({
                    "name": name,
                    "image": parts[1],
                    "status": parts[2],
                    "state": parts[3],
                    "cpu": cpu_s,
                    "mem_usage": mem_s,
                    "mem_limit_bytes": lim,
                    "has_mem_limit": lim > 0,
                })
    except Exception:
        pass
    _DOCKER_CACHE["ts"], _DOCKER_CACHE["data"] = now, containers
    return containers


def collect_metrics():
    mem = {}
    for line in read_text("/proc/meminfo").splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            toks = v.split()
            if toks:
                mem[k.strip()] = int(toks[0]) * 1024
    m_total = mem.get("MemTotal", 0)
    m_avail = mem.get("MemAvailable", mem.get("MemFree", 0))
    m_used = max(0, m_total - m_avail)
    s_total = mem.get("SwapTotal", 0)
    s_used = max(0, s_total - mem.get("SwapFree", 0))
    up = float((read_text("/proc/uptime", "0").split() or ["0"])[0])
    os_name = "Linux"
    for line in read_text("/etc/os-release").splitlines():
        if line.startswith("PRETTY_NAME="):
            os_name = line.split("=", 1)[1].strip().strip('"')
            break
    load = [float(x) for x in read_text("/proc/loadavg", "0 0 0").split()[:3]]
    return {
        "ok": True,
        "agent_version": VERSION,
        "node_label": NODE_LABEL,
        "hostname": socket.gethostname(),
        "os_name": os_name,
        "ts_wib": fmt_wib(),
        "uptime_sec": int(up),
        "cpu_percent": _sample_cpu_pct(),
        "temp_c": _read_temp(),
        "load": load,
        "ram": {
            "total_bytes": m_total,
            "used_bytes": m_used,
            "available_bytes": m_avail,
            "percent": round((m_used / m_total) * 100.0, 1) if m_total > 0 else 0.0,
        },
        "swap": {
            "total_bytes": s_total,
            "used_bytes": s_used,
            "percent": round((s_used / s_total) * 100.0, 1) if s_total > 0 else 0.0,
            "zram": _read_zram(),
        },
        "disks": _read_disks(),
        "containers": _read_docker(),
        "watchdog_stb2_active": bool(WATCH_STB2_URL),
    }


def _send_ext_alert(text):
    import urllib.request
    if TG_BOT_TOKEN and TG_CHAT_ID:
        try:
            url = "https://api.telegram.org/bot%s/sendMessage" % TG_BOT_TOKEN
            data = json.dumps({"chat_id": TG_CHAT_ID, "text": text}).encode("utf-8")
            req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req, timeout=8):
                pass
        except Exception:
            pass
    if ALERT_WEBHOOK_URL:
        try:
            data = json.dumps({"source": "stb1-agent-watchdog", "message": text, "ts_wib": fmt_wib()}).encode("utf-8")
            req = urllib.request.Request(ALERT_WEBHOOK_URL, data=data, headers={"Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req, timeout=8):
                pass
        except Exception:
            pass


def _stb2_watchdog_loop():
    if not WATCH_STB2_URL:
        return
    import urllib.request
    fails = 0
    online = True
    off_since = ""
    while not _STOP.is_set():
        ok = False
        try:
            req = urllib.request.Request(WATCH_STB2_URL, headers={"User-Agent": "GeoferdzxAgent/" + VERSION})
            with urllib.request.urlopen(req, timeout=5) as r:
                ok = 200 <= r.status < 400
        except Exception:
            ok = False
        if ok:
            if not online:
                _send_ext_alert("✅ STB 2 (Geoferdzx) kembali ONLINE pada %s (sebelumnya mati sejak %s)." % (fmt_wib(), off_since))
            online = True
            fails = 0
        else:
            fails += 1
            if online and fails >= 2:
                online = False
                off_since = fmt_wib()
                _send_ext_alert("🔴 STB 2 (Geoferdzx) TIDAK MERESPONS / MATI sejak %s!" % off_since)
        _STOP.wait(45.0)


def _send_json(conn, status, obj):
    raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    msg = {200: "OK", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found"}.get(status, "OK")
    head = (
        "HTTP/1.1 %d %s\r\nContent-Type: application/json; charset=utf-8\r\n"
        "Content-Length: %d\r\nConnection: close\r\n\r\n" % (status, msg, len(raw))
    ).encode("latin-1")
    conn.sendall(head + raw)


def _handle_conn(conn):
    try:
        conn.settimeout(8.0)
        buf = bytearray()
        while b"\r\n\r\n" not in buf and len(buf) < 16384:
            ch = conn.recv(4096)
            if not ch:
                return
            buf.extend(ch)
        head_raw, rest = bytes(buf).split(b"\r\n\r\n", 1)
        lines = head_raw.decode("latin-1", "replace").split("\r\n")
        parts = lines[0].split()
        if len(parts) < 2:
            return
        method, path = parts[0].upper(), parts[1].split("?", 1)[0]
        hdrs = {}
        for l in lines[1:]:
            if ":" in l:
                k, v = l.split(":", 1)
                hdrs[k.strip().lower()] = v.strip()

        if method == "GET" and path == "/health":
            _send_json(conn, 200, {"ok": True, "version": VERSION, "node_label": NODE_LABEL})
            return

        if AGENT_TOKEN:
            auth = hdrs.get("authorization", "")
            tok = hdrs.get("x-agent-token", "")
            if auth.lower().startswith("bearer "):
                tok = auth[7:].strip()
            import hmac
            if not hmac.compare_digest(tok, AGENT_TOKEN):
                _send_json(conn, 401, {"ok": False, "error": "Token agent salah."})
                return

        if method == "GET" and path == "/metrics":
            _send_json(conn, 200, collect_metrics())
            return

        if method == "POST" and path == "/docker/action":
            cl = int(hdrs.get("content-length", "0") or 0)
            body_b = bytearray(rest)
            while len(body_b) < min(cl, 16384):
                c = conn.recv(4096)
                if not c:
                    break
                body_b.extend(c)
            payload = json.loads(bytes(body_b[:cl]).decode("utf-8") or "{}")
            name = str(payload.get("name", ""))
            action = str(payload.get("action", ""))
            confirm = hdrs.get("x-confirm", "").strip().upper()
            if confirm != "STB1":
                _send_json(conn, 403, {"ok": False, "error": "Wajib konfirmasi header X-Confirm: STB1."})
                return
            if not re.match(r"^[a-zA-Z0-9_.-]{1,64}$", name) or action not in ("start", "stop", "restart"):
                _send_json(conn, 400, {"ok": False, "error": "Parameter container/aksi tidak valid."})
                return
            import subprocess
            res = subprocess.run(["docker", action, name], capture_output=True, text=True, timeout=25)
            _DOCKER_CACHE["ts"] = 0.0
            _send_json(conn, 200 if res.returncode == 0 else 400, {
                "ok": res.returncode == 0,
                "output": (res.stdout + (res.stderr or "")).strip()[:2000],
            })
            return

        _send_json(conn, 404, {"ok": False, "error": "Endpoint tidak ditemukan."})
    except Exception:
        pass
    finally:
        try:
            conn.close()
        except Exception:
            pass


def main():
    global _PREV_CPU, _PREV_T
    _PREV_CPU = _read_proc_stat()
    _PREV_T = time.monotonic()

    if not AGENT_TOKEN:
        print("PERINGATAN: GEOFERDZX_AGENT_TOKEN kosong — sangat disarankan memasang token Bearer!", flush=True)

    signal.signal(signal.SIGTERM, lambda _s, _f: (_STOP.set(), os._exit(0)))
    signal.signal(signal.SIGINT, lambda _s, _f: (_STOP.set(), os._exit(0)))

    if WATCH_STB2_URL:
        threading.Thread(target=_stb2_watchdog_loop, daemon=True).start()

    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind((BIND_HOST, BIND_PORT))
    srv.listen(16)
    srv.settimeout(1.0)
    print("Geoferdzx Agent v%s berjalan di http://%s:%d" % (VERSION, BIND_HOST, BIND_PORT), flush=True)
    while not _STOP.is_set():
        try:
            conn, _ = srv.accept()
        except socket.timeout:
            continue
        except OSError:
            break
        threading.Thread(target=_handle_conn, args=(conn,), daemon=True).start()


if __name__ == "__main__":
    main()
