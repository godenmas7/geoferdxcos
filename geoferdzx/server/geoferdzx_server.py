#!/usr/bin/env python3
"""
Geoferdzx OS v1.2.0 — Ultra-Low RAM Multi-STB Edition
Lightweight Web OS Panel for Armbian STB (ZTE B860H, HG680P & aarch64).
100% Python 3 standard library (compatible Python 3.7.3 through 3.13+).
Runs cleanly with `python3 -S -B` and MALLOC_ARENA_MAX=1.

New in v1.2.0 (all v1.1.0 features preserved!):
  - Full-screen wallpaper active across ALL views (fixed z-index + card_opacity + accent themes)
  - Privacy Mode / Mode Screenshot Aman (mask Tailscale 100.x.x.x & LAN IPs, reveal/auto-hide)
  - Multi-STB Dashboard (STB 2 local + STB 1 CasaOS via stb1-metrics-agent.py, confirm="STB1" guard)
  - Tailscale Manager (status, peers, ping, login URL capture, authkey, watchdog toggle)
  - Script Hub (10 curated scripts, READ-ONLY vs UBAH SISTEM badges, preview + streaming runner)
  - System Health Check (NTP WIB synced, Python 3.7 notice, trunk warning, /DATA nofail, ports)
  - GitHub Update Checker (default godenmas7/geoferdxcos) + 1-click update job
"""

import collections
import datetime
import gc
import json
import os
import re
import signal
import socket
import struct
import sys
import threading
import time

VERSION = "1.2.0"
WIB = datetime.timezone(datetime.timedelta(hours=7), name="WIB")
DAYS_ID = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
MONTHS_ID = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")

SERVER_DIR = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = os.path.dirname(SERVER_DIR)
WEB_DIR = os.path.join(APP_ROOT, "web")
SCRIPTS_DIR = os.path.join(APP_ROOT, "scripts")
BUILTIN_WP_DIR = os.path.join(SERVER_DIR, "wallpapers")
CATALOG_PATH = os.path.join(SERVER_DIR, "app_catalog.json")
SCRIPTS_CATALOG_PATH = os.path.join(SERVER_DIR, "scripts_catalog.json")

DATA_DIR = os.environ.get("GEOFERDZX_DATA_DIR", os.path.join(APP_ROOT, "data"))
USER_WP_DIR = os.path.join(DATA_DIR, "wallpapers")
AUTH_FILE = os.path.join(DATA_DIR, "auth.json")
SETTINGS_FILE = os.path.join(DATA_DIR, "settings.json")
HEARTBEAT_FILE = os.path.join(DATA_DIR, "heartbeat.json")
DOWNTIME_FILE = os.path.join(DATA_DIR, "downtime_log.json")

HOST = os.environ.get("GEOFERDZX_HOST", "0.0.0.0")
PORT = int(os.environ.get("GEOFERDZX_PORT", "8800"))
FILES_ROOT = os.environ.get("GEOFERDZX_FILES_ROOT", "/DATA")
FALLBACK_FILES_ROOT = os.path.join(DATA_DIR, "files")

os.makedirs(USER_WP_DIR, exist_ok=True)
os.makedirs(FALLBACK_FILES_ROOT, exist_ok=True)

SENSITIVE_NAME_RE = re.compile(
    r"(^\.env($|\.)|\.pem$|\.key$|^id_rsa|^id_ed25519|^shadow$|^passwd$|^auth\.json$|\.kdbx$)",
    re.IGNORECASE,
)

MIME_MAP = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
    ".log": "text/plain; charset=utf-8",
    ".gz": "application/gzip",
    ".zip": "application/zip",
    ".tar": "application/x-tar",
    ".pdf": "application/pdf",
}

MAX_CONNS = 24
CONN_SEM = threading.BoundedSemaphore(MAX_CONNS)
_FILE_LOCK = threading.Lock()
STREAM_CHUNK = 65536
WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
VALID_ACCENTS = ("purple", "cyan", "emerald", "rose")

# ---------------------------------------------------------------------------
# Lightweight Helpers (Zero Heavy Stdlib Imports, Python 3.7+ Safe)
# ---------------------------------------------------------------------------

def rand_hex(nbytes=16):
    return os.urandom(nbytes).hex()


def read_text(path, default=""):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    except Exception:
        return default


def now_wib(epoch=None):
    if epoch is None:
        return datetime.datetime.now(WIB)
    return datetime.datetime.fromtimestamp(epoch, tz=WIB)


def fmt_wib(epoch=None):
    dt = now_wib(epoch)
    return (
        "%02d %s %d %02d:%02d:%02d WIB"
        % (dt.day, MONTHS_ID[dt.month - 1], dt.year, dt.hour, dt.minute, dt.second)
    )


def fmt_date_long_wib(epoch=None):
    dt = now_wib(epoch)
    return "%s, %02d %s %d WIB" % (DAYS_ID[dt.weekday()], dt.day, MONTHS_ID[dt.month - 1], dt.year)


def fmt_duration(seconds):
    s = max(0, int(round(seconds)))
    d, rem = divmod(s, 86400)
    h, rem = divmod(rem, 3600)
    m, sec = divmod(rem, 60)
    parts = []
    if d:
        parts.append("%d hari" % d)
    if h:
        parts.append("%d jam" % h)
    if m:
        parts.append("%d mnt" % m)
    if sec or not parts:
        parts.append("%d dtk" % sec)
    return " ".join(parts)


def read_json(path, default):
    try:
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
    except Exception:
        pass
    return default


def write_json_atomic(path, data, mode=0o600):
    tmp = path + ".tmp"
    raw = json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    with _FILE_LOCK:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
        try:
            os.write(fd, raw)
            os.fsync(fd)
        finally:
            os.close(fd)
        os.replace(tmp, path)


def url_unquote(s):
    if "%" not in s and "+" not in s:
        return s
    s = s.replace("+", " ")
    out = bytearray()
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if ch == "%" and i + 2 < n:
            hx = s[i + 1:i + 3]
            try:
                out.append(int(hx, 16))
                i += 3
                continue
            except ValueError:
                pass
        out.extend(ch.encode("utf-8"))
        i += 1
    return out.decode("utf-8", "replace")


def parse_url(raw):
    qpos = raw.find("?")
    if qpos == -1:
        return raw, {}
    path = raw[:qpos]
    qs = {}
    for pair in raw[qpos + 1:].split("&"):
        if not pair:
            continue
        eq = pair.find("=")
        if eq == -1:
            k, v = url_unquote(pair), ""
        else:
            k, v = url_unquote(pair[:eq]), url_unquote(pair[eq + 1:])
        qs.setdefault(k, []).append(v)
    return path, qs


def parse_http_url(url):
    m = re.match(r"^(https?)://(\[[^\]]+\]|[^/:?#]+)(?::(\d+))?([^#]*)$", str(url or "").strip())
    if not m:
        return None
    scheme = m.group(1).lower()
    host = m.group(2).strip("[]")
    port = int(m.group(3)) if m.group(3) else (443 if scheme == "https" else 80)
    path = m.group(4) or "/"
    if not path.startswith("/"):
        path = "/" + path
    return scheme, host, port, path


def parse_cookie(header_val, name):
    if not header_val:
        return None
    prefix = name + "="
    for part in header_val.split(";"):
        part = part.strip()
        if part.startswith(prefix):
            return part[len(prefix):]
    return None


def guess_mime(path):
    _, ext = os.path.splitext(path.lower())
    return MIME_MAP.get(ext, "application/octet-stream")


def hash_password(password, salt=None):
    import hashlib
    salt_hex = salt or rand_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 120_000)
    return salt_hex, dk.hex()


def get_self_rss_bytes():
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1]) * 1024
    except Exception:
        pass
    return 0


def _which(cmd):
    for p in os.environ.get("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin").split(":"):
        fp = os.path.join(p, cmd)
        if os.path.isfile(fp) and os.access(fp, os.X_OK):
            return fp
    return None


def raw_http_request(url, method="GET", headers=None, body_bytes=None, timeout=3.0, max_read=1024):
    """Raw TCP HTTP/1.1 for http:// (saves ~10 MiB RSS from ssl/urllib.request).
    Lazy-imports urllib.request only for https:// URLs."""
    parsed = parse_http_url(url)
    if not parsed:
        return 0, "", "URL tidak valid"
    scheme, host, port, path = parsed
    if scheme == "https":
        import urllib.request
        import urllib.error
        req = urllib.request.Request(url, data=body_bytes, headers=headers or {}, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, r.read(max_read).decode("utf-8", "ignore"), ""
        except urllib.error.HTTPError as e:
            return e.code, "", ""
        except Exception as exc:
            return 0, "", str(exc)[:100]

    hdrs = {
        "Host": host if port == 80 else "%s:%d" % (host, port),
        "Connection": "close",
        "User-Agent": "Geoferdzx/" + VERSION,
    }
    if headers:
        hdrs.update(headers)
    if body_bytes is not None:
        hdrs["Content-Length"] = str(len(body_bytes))
    head = "%s %s HTTP/1.1\r\n" % (method, path)
    head += "".join("%s: %s\r\n" % (k, v) for k, v in hdrs.items()) + "\r\n"
    sock = None
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
        sock.settimeout(timeout)
        sock.sendall(head.encode("latin-1"))
        if body_bytes:
            sock.sendall(body_bytes)
        buf = bytearray()
        cap = max(2048, max_read + 1024)
        while len(buf) < cap:
            chunk = sock.recv(min(4096, cap - len(buf)))
            if not chunk:
                break
            buf.extend(chunk)
        raw = bytes(buf)
        if b"\r\n" not in raw:
            return 0, "", "Respons kosong"
        status_line = raw.split(b"\r\n", 1)[0].decode("latin-1", "ignore")
        parts = status_line.split()
        code = int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else 0
        body = raw.split(b"\r\n\r\n", 1)[1][:max_read].decode("utf-8", "ignore") if b"\r\n\r\n" in raw else ""
        return code, body, ""
    except Exception as exc:
        return 0, "", str(exc)[:100]
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass


def parse_ver_tuple(v):
    nums = [int(x) for x in re.findall(r"\d+", str(v or ""))[:3]]
    while len(nums) < 3:
        nums.append(0)
    return tuple(nums)


# ---------------------------------------------------------------------------
# Auth & Settings
# ---------------------------------------------------------------------------

class AuthManager:
    def __init__(self):
        self.sessions = {}
        self.lock = threading.Lock()
        self.data = {}
        self.load_or_init()

    def load_or_init(self):
        data = read_json(AUTH_FILE, None)
        if not data or "password_hash" not in data:
            init_pw = os.environ.get("GEOFERDZX_ADMIN_PASSWORD", "geoferdzx")
            salt, h = hash_password(init_pw)
            data = {
                "username": os.environ.get("GEOFERDZX_ADMIN_USER", "admin"),
                "salt": salt,
                "password_hash": h,
                "default_password_changed": bool(os.environ.get("GEOFERDZX_ADMIN_PASSWORD")),
            }
            write_json_atomic(AUTH_FILE, data, 0o600)
        self.data = data

    def verify_password(self, username, password):
        import hmac
        if username.strip().lower() != str(self.data.get("username", "admin")).lower():
            return False
        _, h = hash_password(password, self.data["salt"])
        return hmac.compare_digest(h, self.data["password_hash"])

    def change_password(self, old_pw, new_pw, new_user=None):
        if len(new_pw) < 6:
            return False, "Password baru minimal 6 karakter."
        if not self.verify_password(self.data["username"], old_pw):
            return False, "Password lama salah."
        salt, h = hash_password(new_pw)
        self.data["salt"] = salt
        self.data["password_hash"] = h
        if new_user and re.match(r"^[a-zA-Z0-9_.-]{2,32}$", new_user.strip()):
            self.data["username"] = new_user.strip()
        self.data["default_password_changed"] = True
        write_json_atomic(AUTH_FILE, self.data, 0o600)
        with self.lock:
            self.sessions.clear()
        return True, "Password berhasil diperbarui."

    def create_session(self):
        sid = rand_hex(24)
        with self.lock:
            now = time.time()
            for k in [k for k, exp in self.sessions.items() if exp < now]:
                del self.sessions[k]
            if len(self.sessions) > 16:
                self.sessions.pop(next(iter(self.sessions)))
            self.sessions[sid] = now + 86400 * 7
        return sid

    def revoke_session(self, sid):
        with self.lock:
            self.sessions.pop(sid, None)

    def check_session(self, sid):
        if not sid:
            return False
        with self.lock:
            exp = self.sessions.get(sid)
            if not exp:
                return False
            if exp < time.time():
                del self.sessions[sid]
                return False
            return True


DEFAULT_SETTINGS = {
    "device_name": "STB 2 • Armbian",
    "os_label": "Geoferdzx OS",
    "eco_mode": True,
    "accent_theme": "purple",
    "privacy_mode": True,
    "privacy_mask_lan": True,
    "privacy_auto_hide_sec": 30,
    "github_repo": "https://github.com/godenmas7/geoferdxcos",
    "wallpaper": {
        "mode": "preset",
        "value": "obsidian-nebula.svg",
        "blur": 6,
        "dim": 24,
        "card_opacity": 72,
    },
    "casaos": {
        "enabled": True,
        "label": "CasaOS STB 1 (HG680P)",
        "url": "http://100.112.247.3",
        "lan_fallback_url": "http://192.168.100.86",
        "local_port": 80,
        "n8n_url": "http://100.112.247.3:5678",
        "openwa_url": "http://100.112.247.3:2785",
        "monitor_peer_downtime": True,
    },
    "stb1_agent": {
        "enabled": True,
        "url": "http://100.112.247.3:8810",
        "token": "",
        "node_label": "STB 1 • HG680P (CasaOS)",
        "sheets_url": "",
    },
    "alerts": {
        "heartbeat_interval_sec": 30,
        "min_downtime_sec": 60,
        "browser_notify": True,
        "webhook_enabled": False,
        "webhook_url": "",
        "telegram_enabled": False,
        "telegram_bot_token": "",
        "telegram_chat_id": "",
        "openwa_enabled": False,
        "openwa_url": "http://100.112.247.3:2785",
        "openwa_chat_id": "",
        "openwa_session": "default",
        "openwa_api_key": "",
        "openwa_endpoint": "/api/sendText",
    },
    "shortcuts": [
        {"id": "casaos-remote", "name": "CasaOS STB 1", "url": "http://100.112.247.3", "icon": "grid", "color": "#8b5cf6"},
        {"id": "n8n-remote", "name": "n8n STB 1", "url": "http://100.112.247.3:5678", "icon": "workflow", "color": "#ec4899"},
        {"id": "openwa-remote", "name": "OpenWA STB 1", "url": "http://100.112.247.3:2785", "icon": "message", "color": "#10b981"},
    ],
}


def deep_merge(base, override):
    out = {}
    for k, v in base.items():
        if isinstance(v, dict):
            ov = override.get(k) if isinstance(override, dict) else None
            out[k] = deep_merge(v, ov if isinstance(ov, dict) else {})
        elif isinstance(v, list):
            out[k] = [dict(x) if isinstance(x, dict) else x for x in v]
        else:
            out[k] = v
    if isinstance(override, dict):
        for k, v in override.items():
            if k not in out:
                out[k] = v
            elif not isinstance(out[k], dict):
                out[k] = v
    return out


class SettingsManager:
    def __init__(self):
        raw = read_json(SETTINGS_FILE, {})
        self.data = deep_merge(DEFAULT_SETTINGS, raw)
        # Migrate deprecated URL wallpaper mode cleanly
        wp = self.data.get("wallpaper", {})
        if wp.get("mode") == "url":
            wp["mode"] = "preset"
            wp["value"] = "obsidian-nebula.svg"
        if self.data.get("accent_theme") not in VALID_ACCENTS:
            self.data["accent_theme"] = "purple"
        if not os.path.exists(SETTINGS_FILE):
            write_json_atomic(SETTINGS_FILE, self.data, 0o600)

    def get(self, redact_secrets=False):
        if not redact_secrets:
            return self.data
        out = deep_merge(self.data, {})
        al = out.get("alerts", {})
        al["telegram_bot_token_set"] = bool(al.get("telegram_bot_token"))
        al["openwa_api_key_set"] = bool(al.get("openwa_api_key"))
        al["telegram_bot_token"] = ""
        al["openwa_api_key"] = ""
        ag = out.get("stb1_agent", {})
        ag["token_set"] = bool(ag.get("token"))
        ag["token"] = ""
        return out

    def update(self, patch):
        if not isinstance(patch, dict):
            return self.get(True)
        cur_alerts = self.data.get("alerts", {})
        if isinstance(patch.get("alerts"), dict):
            pa = patch["alerts"]
            for sec_key in ("telegram_bot_token", "openwa_api_key"):
                if sec_key in pa and pa[sec_key] in ("", None, "__KEEP__"):
                    pa[sec_key] = cur_alerts.get(sec_key, "")
                if ("clear_" + sec_key) in pa and pa.pop("clear_" + sec_key):
                    pa[sec_key] = ""
            if "heartbeat_interval_sec" in pa:
                pa["heartbeat_interval_sec"] = max(10, min(300, int(pa["heartbeat_interval_sec"])))
            if "min_downtime_sec" in pa:
                pa["min_downtime_sec"] = max(20, min(3600, int(pa["min_downtime_sec"])))

        cur_agent = self.data.get("stb1_agent", {})
        if isinstance(patch.get("stb1_agent"), dict):
            pag = patch["stb1_agent"]
            if "token" in pag and pag["token"] in ("", None, "__KEEP__"):
                pag["token"] = cur_agent.get("token", "")
            if pag.pop("clear_token", False):
                pag["token"] = ""

        for bkey in ("eco_mode", "privacy_mode", "privacy_mask_lan"):
            if bkey in patch:
                patch[bkey] = bool(patch[bkey])

        if "privacy_auto_hide_sec" in patch:
            patch["privacy_auto_hide_sec"] = max(0, min(300, int(patch["privacy_auto_hide_sec"])))

        if "accent_theme" in patch and patch["accent_theme"] not in VALID_ACCENTS:
            patch["accent_theme"] = "purple"

        if isinstance(patch.get("wallpaper"), dict):
            wp = patch["wallpaper"]
            if "blur" in wp:
                wp["blur"] = max(0, min(24, int(wp["blur"])))
            if "dim" in wp:
                wp["dim"] = max(0, min(85, int(wp["dim"])))
            if "card_opacity" in wp:
                wp["card_opacity"] = max(40, min(95, int(wp["card_opacity"])))
            if wp.get("mode") == "url":
                wp["mode"] = "preset"
                wp["value"] = "obsidian-nebula.svg"
            elif "value" in wp:
                wp["value"] = os.path.basename(str(wp["value"]).strip())

        if isinstance(patch.get("shortcuts"), list):
            clean_sc = []
            for item in patch["shortcuts"][:24]:
                if not isinstance(item, dict):
                    continue
                u = str(item.get("url", "")).strip()
                if u and not re.match(r"^https?://", u) and not u.startswith("/"):
                    continue
                clean_sc.append({
                    "id": str(item.get("id") or rand_hex(4))[:24],
                    "name": str(item.get("name") or "App")[:36],
                    "url": u[:300],
                    "icon": str(item.get("icon") or "globe")[:20],
                    "color": str(item.get("color") or "#8b5cf6")[:16],
                })
            patch["shortcuts"] = clean_sc

        self.data = deep_merge(self.data, patch)
        write_json_atomic(SETTINGS_FILE, self.data, 0o600)
        return self.get(True)


# ---------------------------------------------------------------------------
# Alerts & Downtime Tracker (WIB, NTP Jump Guard)
# ---------------------------------------------------------------------------

def send_alert_channels(settings_data, title, body, event):
    al = settings_data.get("alerts", {})
    sent = []
    full_msg = "%s\n%s" % (title, body)

    if al.get("telegram_enabled") and al.get("telegram_bot_token") and al.get("telegram_chat_id"):
        tg_url = "https://api.telegram.org/bot%s/sendMessage" % al["telegram_bot_token"]
        payload = json.dumps({"chat_id": al["telegram_chat_id"], "text": full_msg}).encode("utf-8")
        code, _, err = raw_http_request(tg_url, "POST", {"Content-Type": "application/json"}, payload, timeout=8)
        sent.append("telegram" if 200 <= code < 300 else "telegram_err:%s" % (code or err[:20]))

    if al.get("openwa_enabled") and al.get("openwa_url") and al.get("openwa_chat_id"):
        base = al["openwa_url"].rstrip("/")
        ep = al.get("openwa_endpoint") or "/api/sendText"
        if not ep.startswith("/"):
            ep = "/" + ep
        chat_id = str(al["openwa_chat_id"]).strip()
        if "@" not in chat_id and re.match(r"^\d+$", chat_id):
            chat_id = chat_id + "@c.us"
        hdrs = {"Content-Type": "application/json"}
        if al.get("openwa_api_key"):
            hdrs["X-Api-Key"] = al["openwa_api_key"]
            hdrs["Authorization"] = "Bearer " + al["openwa_api_key"]
        payload = json.dumps({
            "chatId": chat_id, "to": chat_id, "text": full_msg,
            "message": full_msg, "session": al.get("openwa_session") or "default",
        }).encode("utf-8")
        code, _, err = raw_http_request(base + ep, "POST", hdrs, payload, timeout=8)
        sent.append("openwa" if 200 <= code < 300 else "openwa_err:%s" % (code or err[:20]))

    if al.get("webhook_enabled") and al.get("webhook_url"):
        payload = json.dumps({
            "source": "geoferdzx", "device": settings_data.get("device_name", "Geoferdzx"),
            "title": title, "message": body, "event": event, "sent_at_wib": fmt_wib(),
        }).encode("utf-8")
        code, _, err = raw_http_request(al["webhook_url"], "POST", {"Content-Type": "application/json"}, payload, timeout=8)
        sent.append("webhook" if 200 <= code < 300 else "webhook_err:%s" % (code or err[:20]))

    return sent


def get_boot_id():
    return read_text("/proc/sys/kernel/random/boot_id", "unknown").strip() or "unknown"


def get_uptime_sec():
    raw = read_text("/proc/uptime", "0")
    try:
        return float(raw.split()[0])
    except Exception:
        return 0.0


class DowntimeTracker:
    def __init__(self, settings):
        self.settings = settings
        self.lock = threading.Lock()
        ev = read_json(DOWNTIME_FILE, [])
        self.events = ev if isinstance(ev, list) else []
        self.boot_id = get_boot_id()
        self.pending_prev = None
        self.peer_states = {}
        self.analyze_startup()

    def _append_event(self, ev, dispatch=True):
        with self.lock:
            self.events.insert(0, ev)
            del self.events[50:]
            write_json_atomic(DOWNTIME_FILE, self.events, 0o600)
        if dispatch:
            def _bg():
                res = send_alert_channels(self.settings.get(False), ev["title"], ev["message"], ev)
                if res:
                    with self.lock:
                        ev["notified_via"] = res
                        write_json_atomic(DOWNTIME_FILE, self.events, 0o600)
            threading.Thread(target=_bg, daemon=True).start()

    def analyze_startup(self):
        prev = read_json(HEARTBEAT_FILE, None)
        now = time.time()
        up = get_uptime_sec()
        boot_epoch = now - up

        if not prev or not isinstance(prev, dict):
            self.write_heartbeat(clean=False, reason="running")
            return

        last_epoch = float(prev.get("last_epoch", 0) or 0)
        prev_boot_id = str(prev.get("boot_id", ""))
        was_clean = bool(prev.get("clean_shutdown", False))
        min_down = int(self.settings.get(False).get("alerts", {}).get("min_downtime_sec", 60))

        # NTP Guard (no RTC battery on most STBs)
        if now < last_epoch or now < 1735689600:
            self.pending_prev = prev
            return

        dev = self.settings.get(False).get("device_name", "STB 2")
        if prev_boot_id and prev_boot_id != self.boot_id:
            if was_clean:
                off_epoch = float(prev.get("shutdown_epoch") or last_epoch)
                on_epoch = boot_epoch if boot_epoch >= off_epoch else now
                dur = max(0.0, on_epoch - off_epoch)
                ev_type = "clean_restart"
                title = "Restart / Shutdown Normal — %s" % dev
                msg = "Perangkat mati normal sekitar %s dan hidup kembali %s (durasi ±%s)." % (
                    fmt_wib(off_epoch), fmt_wib(on_epoch), fmt_duration(dur)
                )
            else:
                off_epoch = last_epoch
                on_epoch = boot_epoch if boot_epoch >= off_epoch else now
                dur = max(0.0, on_epoch - off_epoch)
                ev_type = "power_loss"
                title = "⚠️ STB Mati Mendadak / Mati Lampu — %s" % dev
                msg = "Perkiraan jam mati (heartbeat terakhir): %s\nHidup kembali: %s\nTotal durasi mati: ±%s" % (
                    fmt_wib(off_epoch), fmt_wib(on_epoch), fmt_duration(dur)
                )
            ev = {
                "id": rand_hex(6), "type": ev_type,
                "severity": "warning" if ev_type == "clean_restart" else "critical",
                "title": title, "message": msg,
                "off_at_wib": fmt_wib(off_epoch), "on_at_wib": fmt_wib(on_epoch),
                "off_epoch": round(off_epoch, 1), "on_epoch": round(on_epoch, 1),
                "duration_sec": int(round(dur)), "duration_human": fmt_duration(dur),
                "unread": True, "notified_via": [], "source": "local_heartbeat",
            }
            self._append_event(ev, dispatch=True)
        elif (boot_epoch - last_epoch) >= min_down and not was_clean:
            off_epoch = last_epoch
            dur = now - off_epoch
            ev = {
                "id": rand_hex(6), "type": "service_pause", "severity": "warning",
                "title": "Panel Geoferdzx sempat berhenti — %s" % dev,
                "message": "Berhenti sekitar %s, aktif kembali %s (±%s)." % (
                    fmt_wib(off_epoch), fmt_wib(now), fmt_duration(dur)
                ),
                "off_at_wib": fmt_wib(off_epoch), "on_at_wib": fmt_wib(now),
                "off_epoch": round(off_epoch, 1), "on_epoch": round(now, 1),
                "duration_sec": int(round(dur)), "duration_human": fmt_duration(dur),
                "unread": True, "notified_via": [], "source": "local_heartbeat",
            }
            self._append_event(ev, dispatch=False)

        self.write_heartbeat(clean=False, reason="running")

    def write_heartbeat(self, clean=False, reason="running"):
        now = time.time()
        up = get_uptime_sec()
        boot_epoch = now - up
        write_json_atomic(HEARTBEAT_FILE, {
            "last_epoch": round(now, 2), "last_wib": fmt_wib(now),
            "boot_id": self.boot_id, "boot_epoch": round(boot_epoch, 2), "boot_wib": fmt_wib(boot_epoch),
            "clean_shutdown": clean, "shutdown_reason": reason,
            "shutdown_epoch": round(now, 2) if clean else None,
            "shutdown_wib": fmt_wib(now) if clean else None,
        }, 0o600)

    def tick(self):
        if self.pending_prev is not None:
            now = time.time()
            last_epoch = float(self.pending_prev.get("last_epoch", 0) or 0)
            if now >= last_epoch and now >= 1735689600:
                prev = self.pending_prev
                self.pending_prev = None
                write_json_atomic(HEARTBEAT_FILE, prev, 0o600)
                self.analyze_startup()
            return
        self.write_heartbeat(clean=False, reason="running")

    def record_peer_state(self, peer_id, peer_label, online):
        now = time.time()
        st = self.peer_states.get(peer_id)
        if st is None:
            self.peer_states[peer_id] = {"online": online, "since": now, "fails": 0 if online else 1}
            return
        if online:
            if not st["online"]:
                dur = now - st["since"]
                ev = {
                    "id": rand_hex(6), "type": "peer_recovered", "severity": "info",
                    "title": "✅ %s Kembali Online" % peer_label,
                    "message": "Offline sejak %s, kembali online %s (±%s)." % (
                        fmt_wib(st["since"]), fmt_wib(now), fmt_duration(dur)
                    ),
                    "off_at_wib": fmt_wib(st["since"]), "on_at_wib": fmt_wib(now),
                    "off_epoch": round(st["since"], 1), "on_epoch": round(now, 1),
                    "duration_sec": int(round(dur)), "duration_human": fmt_duration(dur),
                    "unread": True, "notified_via": [], "source": "peer:" + peer_id,
                }
                self._append_event(ev, dispatch=True)
                st["since"] = now
            st["online"] = True
            st["fails"] = 0
        else:
            st["fails"] = st.get("fails", 0) + 1
            if st["online"] and st["fails"] >= 2:
                st["online"] = False
                st["since"] = now
                ev = {
                    "id": rand_hex(6), "type": "peer_offline", "severity": "critical",
                    "title": "🔴 %s Tidak Merespons / Mati" % peer_label,
                    "message": "Terdeteksi offline mulai %s (2x pengecekan gagal berturut-turut)." % fmt_wib(now),
                    "off_at_wib": fmt_wib(now), "on_at_wib": "-",
                    "off_epoch": round(now, 1), "on_epoch": 0,
                    "duration_sec": 0, "duration_human": "Sedang offline",
                    "unread": True, "notified_via": [], "source": "peer:" + peer_id,
                }
                self._append_event(ev, dispatch=True)

    def list_alerts(self):
        with self.lock:
            return {
                "unread_count": sum(1 for e in self.events if e.get("unread")),
                "events": self.events,
                "heartbeat": read_json(HEARTBEAT_FILE, {}),
                "ntp_waiting": self.pending_prev is not None,
            }

    def mark_all_read(self):
        with self.lock:
            for e in self.events:
                e["unread"] = False
            write_json_atomic(DOWNTIME_FILE, self.events, 0o600)

    def clear_all(self):
        with self.lock:
            self.events = []
            write_json_atomic(DOWNTIME_FILE, self.events, 0o600)


# ---------------------------------------------------------------------------
# Accurate Kernel Metrics Sampler (Adaptive)
# ---------------------------------------------------------------------------

def _read_proc_stat():
    out = {}
    for line in read_text("/proc/stat").splitlines():
        if line.startswith("cpu"):
            parts = line.split()
            out[parts[0]] = [int(x) for x in parts[1:9]]
    return out


def _read_meminfo():
    info = {}
    for line in read_text("/proc/meminfo").splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            toks = v.split()
            if toks:
                info[k.strip()] = int(toks[0]) * 1024
    return info


def _read_zram():
    mm = read_text("/sys/block/zram0/mm_stat")
    if not mm:
        return {"present": False}
    try:
        parts = [int(x) for x in mm.split()]
        orig = parts[0] if len(parts) > 0 else 0
        compr = parts[1] if len(parts) > 1 else 0
        mem_used = parts[2] if len(parts) > 2 else 0
        dsize = int(read_text("/sys/block/zram0/disksize", "0").strip() or 0)
        return {
            "present": True, "disksize_bytes": dsize, "orig_data_bytes": orig,
            "compr_data_bytes": compr, "mem_used_bytes": mem_used,
            "ratio": round(orig / compr, 2) if compr > 0 else 0.0,
        }
    except Exception:
        return {"present": False}


def _read_cpu_temp():
    base = "/sys/class/thermal"
    if not os.path.isdir(base):
        return None
    preferred = []
    others = []
    for entry in sorted(os.listdir(base)):
        if not entry.startswith("thermal_zone"):
            continue
        raw_s = read_text(os.path.join(base, entry, "temp")).strip()
        if not raw_s:
            continue
        try:
            raw = float(raw_s)
            c = raw / 1000.0 if raw > 200 else raw
            if not (0 < c < 130):
                continue
            ttype = read_text(os.path.join(base, entry, "type")).strip().lower()
            if any(k in ttype for k in ("cpu", "soc", "meson", "package", "core", "tsens")):
                preferred.append(c)
            else:
                others.append(c)
        except Exception:
            continue
    vals = preferred or others
    return round(max(vals), 1) if vals else None


def _read_cpu_freq_mhz():
    for p in (
        "/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq",
        "/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_cur_freq",
    ):
        s = read_text(p).strip()
        if s:
            try:
                return round(int(s) / 1000.0, 0)
            except Exception:
                pass
    return None


def _read_net_dev():
    out = {}
    lines = read_text("/proc/net/dev").splitlines()
    for line in lines[2:]:
        if ":" not in line:
            continue
        iface, rest = line.split(":", 1)
        iface = iface.strip()
        if iface == "lo" or iface.startswith("veth") or iface.startswith("br-"):
            continue
        cols = rest.split()
        if len(cols) >= 9:
            out[iface] = (int(cols[0]), int(cols[8]))
    return out


def _read_disks():
    disks = []
    fstab = read_text("/etc/fstab")
    targets = [("/", "OS Flash / Root")]
    if os.path.ismount("/DATA"):
        targets.append(("/DATA", "Data HDD / Storage"))
    for path, label in targets:
        try:
            st = os.statvfs(path)
            total = st.f_blocks * st.f_frsize
            avail = st.f_bavail * st.f_frsize
            used = total - (st.f_bfree * st.f_frsize)
            pct = round((used / (used + avail)) * 100.0, 1) if (used + avail) > 0 else 0.0
            has_nofail = None
            if path == "/DATA":
                has_nofail = any(
                    (not fl.strip().startswith("#")) and "/DATA" in fl and "nofail" in fl
                    for fl in fstab.splitlines()
                )
            disks.append({
                "mount": path, "label": label, "total_bytes": total,
                "used_bytes": used, "avail_bytes": avail, "percent": pct,
                "mounted": os.path.ismount(path), "has_nofail": has_nofail,
            })
        except Exception:
            continue
    return disks


def get_system_info(fetch_ips=True):
    os_pretty = "Linux"
    os_id = ""
    for line in read_text("/etc/os-release").splitlines():
        if line.startswith("PRETTY_NAME="):
            os_pretty = line.split("=", 1)[1].strip().strip('"')
        elif line.startswith("ID="):
            os_id = line.split("=", 1)[1].strip().strip('"')

    model = ""
    for p in ("/proc/device-tree/model", "/sys/firmware/devicetree/base/model"):
        if os.path.exists(p):
            try:
                with open(p, "rb") as f:
                    model = f.read().replace(b"\x00", b"").decode("utf-8", "ignore").strip()
                break
            except Exception:
                pass

    ips = {}
    if fetch_ips:
        import subprocess
        try:
            res = subprocess.run(["ip", "-o", "-4", "addr", "show"], capture_output=True, text=True, timeout=3)
            for line in res.stdout.splitlines():
                parts = line.split()
                if len(parts) >= 4 and parts[1] != "lo":
                    ips[parts[1]] = parts[3].split("/")[0]
        except Exception:
            pass

    return {
        "hostname": socket.gethostname(),
        "model": model or "ARM / Linux Device",
        "os_name": os_pretty,
        "os_id": os_id,
        "kernel": os.uname().release,
        "arch": os.uname().machine,
        "python_version": "%d.%d.%d" % sys.version_info[:3],
        "cpu_count": os.cpu_count() or 1,
        "ips": ips,
        "tailscale_ip": ips.get("tailscale0", ""),
        "is_trunk_armbian": ("trunk" in os_pretty.lower() or "community" in os_pretty.lower()),
        "geoferdzx_version": VERSION,
        "data_mounted": os.path.ismount("/DATA"),
    }


def get_listening_ports():
    import subprocess
    ports = []
    seen = set()
    try:
        res = subprocess.run(["ss", "-tlnp"], capture_output=True, text=True, timeout=4)
        for line in res.stdout.splitlines()[1:]:
            parts = line.split()
            if len(parts) < 4 or ":" not in parts[3]:
                continue
            addr, port = parts[3].rsplit(":", 1)
            k = (addr, port)
            if k in seen:
                continue
            seen.add(k)
            proc = ""
            if len(parts) > 5:
                m = re.search(r'"([^"]+)"', parts[5])
                if m:
                    proc = m.group(1)
            ports.append({
                "addr": addr, "port": int(port) if port.isdigit() else port,
                "process": proc, "public_lan": addr in ("0.0.0.0", "*", "[::]", "::"),
            })
    except Exception:
        pass
    return sorted(ports, key=lambda x: int(x["port"]) if str(x["port"]).isdigit() else 99999)


def get_system_health():
    now_e = time.time()
    ntp_synced = now_e >= 1735689600  # >= 2025-01-01
    si = get_system_info(False)
    disks = _read_disks()
    data_d = None
    for d in disks:
        if d["mount"] == "/DATA":
            data_d = d
            break

    watchdog_cron = False
    if _which("crontab"):
        import subprocess
        try:
            r = subprocess.run(["crontab", "-l"], capture_output=True, text=True, timeout=3)
            watchdog_cron = "geoferdzx-ts-watchdog" in (r.stdout or "")
        except Exception:
            watchdog_cron = False

    ports = get_listening_ports()
    lan_ports = sum(1 for p in ports if p.get("public_lan"))
    return {
        "ntp_synced": ntp_synced,
        "ntp_waiting": DOWNTIME.pending_prev is not None,
        "now_wib": fmt_wib(now_e),
        "year": now_wib(now_e).year,
        "python_version": si["python_version"],
        "os_name": si["os_name"],
        "is_trunk_armbian": si["is_trunk_armbian"],
        "data_mounted": data_d is not None,
        "data_nofail": data_d["has_nofail"] if data_d else None,
        "watchdog_cron": watchdog_cron,
        "temp_c": _read_cpu_temp(),
        "ports_total": len(ports),
        "ports_lan": lan_ports,
    }


class MetricsSampler:
    def __init__(self, settings):
        self.settings = settings
        self.lock = threading.Lock()
        self.history = collections.deque(maxlen=30)
        self.prev_cpu = _read_proc_stat()
        self.prev_net = _read_net_dev()
        self.prev_t = time.monotonic()
        self.latest = {}
        self.sysinfo = get_system_info(fetch_ips=False)
        self._sysinfo_at = 0.0
        self.last_client_ts = 0.0

    def _sync_maxlen(self):
        eco = bool(self.settings.get(False).get("eco_mode", True))
        target = 30 if eco else 60
        if self.history.maxlen != target:
            self.history = collections.deque(self.history, maxlen=target)

    def sample_once(self, force_ips=False):
        now_m = time.monotonic()
        dt = max(0.1, now_m - self.prev_t)
        curr_cpu = _read_proc_stat()
        curr_net = _read_net_dev()

        cpu_total = 0.0
        cpu_io = 0.0
        per_core = {}
        for name, cvals in curr_cpu.items():
            pvals = self.prev_cpu.get(name)
            if not pvals or len(cvals) < 5 or len(pvals) < 5:
                continue
            d_total = sum(cvals) - sum(pvals)
            d_idle = (cvals[3] + cvals[4]) - (pvals[3] + pvals[4])
            if d_total > 0:
                pct = round(max(0.0, min(100.0, ((d_total - d_idle) / d_total) * 100.0)), 1)
                if name == "cpu":
                    cpu_total = pct
                    cpu_io = round(max(0.0, ((cvals[4] - pvals[4]) / d_total) * 100.0), 1)
                else:
                    per_core[name] = pct

        net_ifaces = []
        rx_sum = 0.0
        tx_sum = 0.0
        for iface, (rx, tx) in curr_net.items():
            prx, ptx = self.prev_net.get(iface, (rx, tx))
            rx_bps = max(0.0, (rx - prx) / dt)
            tx_bps = max(0.0, (tx - ptx) / dt)
            rx_sum += rx_bps
            tx_sum += tx_bps
            net_ifaces.append({"iface": iface, "rx_bps": round(rx_bps, 0), "tx_bps": round(tx_bps, 0), "rx_total": rx, "tx_total": tx})

        self.prev_cpu = curr_cpu
        self.prev_net = curr_net
        self.prev_t = now_m

        mem = _read_meminfo()
        m_total = mem.get("MemTotal", 0)
        m_free = mem.get("MemFree", 0)
        m_avail = mem.get("MemAvailable", m_free + mem.get("Buffers", 0) + mem.get("Cached", 0))
        m_used = max(0, m_total - m_avail)
        m_cache = mem.get("Buffers", 0) + mem.get("Cached", 0) + mem.get("SReclaimable", 0)
        m_pct = round((m_used / m_total) * 100.0, 1) if m_total > 0 else 0.0

        s_total = mem.get("SwapTotal", 0)
        s_used = max(0, s_total - mem.get("SwapFree", 0))
        s_pct = round((s_used / s_total) * 100.0, 1) if s_total > 0 else 0.0

        load = [0.0, 0.0, 0.0]
        try:
            load = [float(x) for x in read_text("/proc/loadavg").split()[:3]]
        except Exception:
            pass

        up = get_uptime_sec()
        now_e = time.time()
        temp_c = _read_cpu_temp()

        if force_ips or (now_e - self._sysinfo_at) > 90:
            self.sysinfo = get_system_info(fetch_ips=True)
            self._sysinfo_at = now_e

        dt_wib = now_wib(now_e)
        snap = {
            "ts_epoch": round(now_e, 1),
            "ts_wib": fmt_wib(now_e),
            "date_long_wib": fmt_date_long_wib(now_e),
            "clock_hhmm": dt_wib.strftime("%H:%M"),
            "clock_hhmmss": dt_wib.strftime("%H:%M:%S"),
            "ntp_synced": now_e >= 1735689600,
            "uptime_sec": int(up),
            "uptime_human": fmt_duration(up),
            "boot_wib": fmt_wib(now_e - up),
            "self_rss_bytes": get_self_rss_bytes(),
            "eco_mode": bool(self.settings.get(False).get("eco_mode", True)),
            "cpu": {
                "percent": cpu_total, "iowait_percent": cpu_io, "cores": per_core,
                "freq_mhz": _read_cpu_freq_mhz(), "temp_c": temp_c, "load": load,
                "count": len(per_core) or self.sysinfo.get("cpu_count", 1),
            },
            "ram": {
                "total_bytes": m_total, "used_bytes": m_used, "free_bytes": m_free,
                "available_bytes": m_avail, "buff_cache_bytes": m_cache,
                "shared_bytes": mem.get("Shmem", 0), "percent": m_pct,
            },
            "swap": {
                "total_bytes": s_total, "used_bytes": s_used, "free_bytes": mem.get("SwapFree", 0),
                "percent": s_pct, "zram": _read_zram(),
            },
            "disks": _read_disks(),
            "network": {"rx_bps": round(rx_sum, 0), "tx_bps": round(tx_sum, 0), "interfaces": net_ifaces},
            "system": self.sysinfo,
        }
        pt = {
            "t": snap["clock_hhmmss"], "cpu": cpu_total, "ram": m_pct,
            "temp": temp_c if temp_c is not None else 0,
            "rx": round(rx_sum / 1024.0, 1), "tx": round(tx_sum / 1024.0, 1),
        }
        with self.lock:
            self._sync_maxlen()
            self.latest = snap
            self.history.append(pt)
        return snap

    def get_snapshot(self):
        self.last_client_ts = time.monotonic()
        if not self.latest or (time.monotonic() - self.prev_t) > 1.8:
            self.sample_once()
        with self.lock:
            out = dict(self.latest)
            out["history"] = list(self.history)
            return out


# ---------------------------------------------------------------------------
# Tailscale Manager
# ---------------------------------------------------------------------------

def get_tailscale_status():
    installed = bool(_which("tailscale"))
    watchdog = False
    if _which("crontab"):
        import subprocess
        try:
            r = subprocess.run(["crontab", "-l"], capture_output=True, text=True, timeout=3)
            watchdog = "geoferdzx-ts-watchdog" in (r.stdout or "")
        except Exception:
            pass
    if not installed:
        return {
            "installed": False, "running": False, "backend_state": "NotInstalled",
            "version": "", "ip": "", "hostname": "", "auth_url": "",
            "peers": [], "watchdog_active": watchdog, "error": "Tailscale belum terpasang.",
        }

    import subprocess
    ver = ""
    try:
        vr = subprocess.run(["tailscale", "version"], capture_output=True, text=True, timeout=3)
        ver = (vr.stdout or "").splitlines()[0].strip() if vr.stdout else ""
    except Exception:
        pass

    ts_ip = ""
    try:
        ir = subprocess.run(["tailscale", "ip", "-4"], capture_output=True, text=True, timeout=3)
        if ir.returncode == 0 and ir.stdout.strip():
            ts_ip = ir.stdout.strip().splitlines()[0].strip()
    except Exception:
        pass

    backend_state = "Unknown"
    auth_url = ""
    self_host = socket.gethostname()
    peers = []
    err = ""
    try:
        sr = subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True, timeout=5)
        if sr.returncode == 0 and sr.stdout.strip():
            data = json.loads(sr.stdout)
            backend_state = str(data.get("BackendState", "Unknown"))
            auth_url = str(data.get("AuthURL", "") or "")
            snode = data.get("Self") or {}
            self_host = str(snode.get("HostName") or self_host)
            if not ts_ip and snode.get("TailscaleIPs"):
                for ip in snode["TailscaleIPs"]:
                    if "." in ip:
                        ts_ip = ip
                        break
            peer_map = data.get("Peer") or {}
            for _, p in peer_map.items():
                pip = ""
                for x in (p.get("TailscaleIPs") or []):
                    if "." in x:
                        pip = x
                        break
                peers.append({
                    "hostname": str(p.get("HostName") or p.get("DNSName") or "peer").split(".")[0],
                    "ip": pip,
                    "os": str(p.get("OS") or ""),
                    "online": bool(p.get("Online", False)),
                    "rx_bytes": int(p.get("RxBytes", 0) or 0),
                    "tx_bytes": int(p.get("TxBytes", 0) or 0),
                    "last_seen": str(p.get("LastSeen") or ""),
                })
            peers.sort(key=lambda x: (not x["online"], x["hostname"].lower()))
        else:
            err = (sr.stderr or "tailscaled tidak merespons.").strip()[:160]
    except Exception as exc:
        err = str(exc)[:160]

    return {
        "installed": True,
        "running": backend_state == "Running" and bool(ts_ip),
        "backend_state": backend_state,
        "version": ver,
        "ip": ts_ip,
        "hostname": self_host,
        "auth_url": auth_url,
        "peers": peers,
        "watchdog_active": watchdog,
        "error": err,
    }


def tailscale_action(action, payload=None):
    payload = payload or {}
    import subprocess
    if action == "install":
        cmd = "curl -fsSL https://tailscale.com/install.sh | sh && systemctl enable --now tailscaled"
        return True, JOB_RUNNER.start("Tailscale Install", "ts-install", cmd)
    if action == "up":
        if not _which("tailscale"):
            return False, {"error": "Tailscale belum terpasang."}
        try:
            proc = subprocess.Popen(
                ["tailscale", "up", "--reset=false"],
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
            )
            out_lines = []
            auth_url = ""
            t0 = time.monotonic()
            while (time.monotonic() - t0) < 7.0:
                if proc.poll() is not None:
                    rest = proc.stdout.read() if proc.stdout else ""
                    if rest:
                        out_lines.append(rest)
                    break
                time.sleep(0.3)
            try:
                if proc.poll() is None:
                    proc.terminate()
            except Exception:
                pass
            full = "\n".join(out_lines)
            if not full:
                st = get_tailscale_status()
                auth_url = st.get("auth_url", "")
                if st.get("running"):
                    return True, {"ok": True, "message": "Tailscale sudah tersambung!", "ip": st["ip"], "auth_url": ""}
            m = re.search(r"https://login\.tailscale\.com/\S+", full)
            if m:
                auth_url = m.group(0)
            return True, {"ok": True, "auth_url": auth_url, "output": full[:1200] or ("Buka link login untuk menyambungkan." if auth_url else "Perintah tailscale up dijalankan.")}
        except Exception as exc:
            return False, {"error": str(exc)}
    if action == "authkey":
        key = str(payload.get("authkey", "")).strip()
        if not re.match(r"^tskey-[a-zA-Z0-9_-]{10,160}$", key):
            return False, {"error": "Format Auth Key Tailscale tidak valid (awalan tskey-...)."}
        try:
            res = subprocess.run(["tailscale", "up", "--authkey=" + key], capture_output=True, text=True, timeout=20)
            ok = res.returncode == 0
            return ok, {"ok": ok, "output": (res.stdout + (res.stderr or "")).strip()[:800]}
        except Exception as exc:
            return False, {"error": str(exc)}
    if action == "down":
        r = subprocess.run(["tailscale", "down"], capture_output=True, text=True, timeout=10)
        return r.returncode == 0, {"ok": r.returncode == 0, "output": (r.stdout + (r.stderr or "")).strip() or "Tailscale diputus."}
    if action == "restart":
        r = subprocess.run(["systemctl", "restart", "tailscaled"], capture_output=True, text=True, timeout=15)
        return r.returncode == 0, {"ok": r.returncode == 0, "output": (r.stdout + (r.stderr or "")).strip() or "tailscaled di-restart."}
    if action == "logout":
        r = subprocess.run(["tailscale", "logout"], capture_output=True, text=True, timeout=15)
        return r.returncode == 0, {"ok": r.returncode == 0, "output": (r.stdout + (r.stderr or "")).strip() or "Berhasil logout dari Tailscale."}
    if action == "ping":
        target = str(payload.get("target", "")).strip()
        if not re.match(r"^[a-zA-Z0-9.:-]{1,64}$", target):
            return False, {"error": "Target ping tidak valid."}
        r = subprocess.run(["tailscale", "ping", "-c", "2", "--timeout=4s", target], capture_output=True, text=True, timeout=12)
        return True, {"ok": r.returncode == 0, "output": (r.stdout + (r.stderr or "")).strip() or "Selesai."}
    if action in ("watchdog_on", "watchdog_off"):
        wscript = os.path.join(SCRIPTS_DIR, "net-tailscale-watchdog.sh")
        flag = "--install" if action == "watchdog_on" else "--remove"
        r = subprocess.run(["bash", wscript, flag], capture_output=True, text=True, timeout=10)
        return r.returncode == 0, {"ok": r.returncode == 0, "output": (r.stdout + (r.stderr or "")).strip()}
    return False, {"error": "Aksi Tailscale tidak dikenal."}


# ---------------------------------------------------------------------------
# Generic Streaming Job Runner (App Store + Script Hub + GitHub Update)
# ---------------------------------------------------------------------------

class JobRunner:
    def __init__(self):
        self.jobs = {}
        self.lock = threading.Lock()

    def start(self, label, tag, script_cmd, on_done=None):
        jid = rand_hex(6)
        job = {
            "id": jid, "app_id": tag, "app_name": label, "action": "run",
            "status": "running", "log": "[%s] Memulai %s...\n" % (fmt_wib(), label),
            "started_at": fmt_wib(), "finished_at": "", "returncode": None,
        }
        with self.lock:
            self.jobs[jid] = job
            if len(self.jobs) > 12:
                del self.jobs[next(iter(self.jobs))]

        def _run():
            import subprocess
            try:
                proc = subprocess.Popen(
                    ["bash", "-c", script_cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                    text=True, bufsize=1, env=dict(os.environ, DEBIAN_FRONTEND="noninteractive"),
                )
                for line in proc.stdout:
                    with self.lock:
                        job["log"] = (job["log"] + line)[-36000:]
                rc = proc.wait(timeout=600)
                with self.lock:
                    job["returncode"] = rc
                    job["status"] = "success" if rc == 0 else "failed"
                    job["finished_at"] = fmt_wib()
                    job["log"] += "\n[%s] Selesai dengan kode %d.\n" % (job["finished_at"], rc)
            except Exception as exc:
                with self.lock:
                    job["returncode"] = -1
                    job["status"] = "failed"
                    job["finished_at"] = fmt_wib()
                    job["log"] += "\nERROR: %s\n" % exc
            finally:
                if on_done:
                    try:
                        on_done()
                    except Exception:
                        pass
                gc.collect()

        threading.Thread(target=_run, daemon=True).start()
        return job

    def get(self, jid):
        with self.lock:
            j = self.jobs.get(jid)
            return dict(j) if j else None


JOB_RUNNER = JobRunner()


# ---------------------------------------------------------------------------
# Docker Manager & App Store
# ---------------------------------------------------------------------------

_DOCKER_CACHE = {"ts": 0.0, "data": None}


def get_docker_status(force=False, ttl=10.0):
    now = time.time()
    if not force and _DOCKER_CACHE["data"] is not None and (now - _DOCKER_CACHE["ts"]) < ttl:
        return _DOCKER_CACHE["data"]
    if not _which("docker"):
        data = {"available": False, "containers": [], "error": "Docker belum terpasang."}
        _DOCKER_CACHE["ts"], _DOCKER_CACHE["data"] = now, data
        return data
    import subprocess
    try:
        ps = subprocess.run(
            ["docker", "ps", "-a", "--format", "{{.Names}}|{{.Image}}|{{.Status}}|{{.State}}|{{.Ports}}"],
            capture_output=True, text=True, timeout=5,
        )
        stats_map = {}
        st = subprocess.run(
            ["docker", "stats", "--no-stream", "--format", "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}"],
            capture_output=True, text=True, timeout=8,
        )
        if st.returncode == 0:
            for line in st.stdout.splitlines():
                parts = line.split("|")
                if len(parts) >= 4:
                    stats_map[parts[0]] = {"cpu": parts[1], "mem_usage": parts[2], "mem_pct": parts[3]}
        containers = []
        if ps.returncode == 0:
            for line in ps.stdout.splitlines():
                parts = line.split("|")
                if len(parts) >= 4:
                    info = stats_map.get(parts[0], {})
                    containers.append({
                        "name": parts[0], "image": parts[1], "status": parts[2], "state": parts[3],
                        "ports": parts[4] if len(parts) > 4 else "",
                        "cpu": info.get("cpu", "-"), "mem_usage": info.get("mem_usage", "-"), "mem_pct": info.get("mem_pct", "-"),
                    })
        data = {"available": True, "containers": containers, "error": ""}
    except Exception as exc:
        data = {"available": True, "containers": [], "error": str(exc)}
    _DOCKER_CACHE["ts"], _DOCKER_CACHE["data"] = now, data
    return data


def docker_action(name, action):
    if not re.match(r"^[a-zA-Z0-9_.-]{1,64}$", name):
        return False, "Nama container tidak valid."
    if action not in ("start", "stop", "restart", "logs"):
        return False, "Aksi tidak diizinkan."
    if not _which("docker"):
        return False, "Docker belum terpasang."
    import subprocess
    cmd = ["docker", "logs", "--tail", "100", name] if action == "logs" else ["docker", action, name]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=25)
        out = (res.stdout + ("\n" + res.stderr if res.stderr else "")).strip()
        _DOCKER_CACHE["ts"] = 0.0
        return res.returncode == 0, out or "OK"
    except Exception as exc:
        return False, str(exc)


class AppStoreManager:
    def __init__(self, metrics):
        self.metrics = metrics
        self._installed_cache = {}

    def load_catalog(self):
        return read_json(CATALOG_PATH, [])

    def check_installed(self, app):
        aid = app["id"]
        now = time.time()
        cached = self._installed_cache.get(aid)
        if cached and (now - cached[0]) < 20.0:
            return cached[1]
        cmd = app.get("check_cmd", "")
        ok = False
        if cmd:
            import subprocess
            try:
                ok = subprocess.run(["bash", "-c", cmd], capture_output=True, timeout=4).returncode == 0
            except Exception:
                ok = False
        self._installed_cache[aid] = (now, ok)
        return ok

    def list_apps(self):
        cats = self.load_catalog()
        dock = get_docker_status(ttl=10.0)
        c_map = {c["name"]: c for c in dock.get("containers", [])}
        out = []
        for app in cats:
            item = dict(app)
            item["installed"] = self.check_installed(app)
            cname = app.get("container_name")
            item["container"] = c_map.get(cname) if cname else None
            out.append(item)
        return out

    def start_job(self, app_id, action):
        cats = {a["id"]: a for a in self.load_catalog()}
        app = cats.get(app_id)
        if not app:
            return False, {"error": "Aplikasi tidak ditemukan."}
        script = app.get("install_script" if action == "install" else "uninstall_script", "")
        if not script:
            return False, {"error": "Skrip tidak tersedia."}
        if action == "install":
            snap = self.metrics.get_snapshot()
            root_disk = next((d for d in snap.get("disks", []) if d["mount"] == "/"), None)
            min_disk = int(app.get("min_disk_mb", 0))
            if root_disk:
                avail_mb = root_disk["avail_bytes"] / (1024 * 1024)
                if avail_mb < min_disk and not (os.path.ismount("/DATA") and app.get("container_name")):
                    return False, {"error": "Ruang disk / tersisa %.0f MB, butuh >= %d MB." % (avail_mb, min_disk)}

        def _clear():
            self._installed_cache.pop(app_id, None)
            _DOCKER_CACHE["ts"] = 0.0

        verb = "Install" if action == "install" else "Hapus"
        return True, JOB_RUNNER.start("%s %s" % (verb, app["name"]), app_id, script, on_done=_clear)


# ---------------------------------------------------------------------------
# Script Hub Manager
# ---------------------------------------------------------------------------

def list_scripts():
    items = read_json(SCRIPTS_CATALOG_PATH, [])
    out = []
    for s in items:
        fn = os.path.basename(str(s.get("filename", "")))
        full = os.path.join(SCRIPTS_DIR, fn)
        item = dict(s)
        item["exists"] = os.path.isfile(full)
        item["size_bytes"] = os.path.getsize(full) if item["exists"] else 0
        out.append(item)
    return out


def get_script_source(script_id):
    for s in read_json(SCRIPTS_CATALOG_PATH, []):
        if s.get("id") == script_id:
            fn = os.path.basename(str(s.get("filename", "")))
            full = os.path.join(SCRIPTS_DIR, fn)
            if os.path.isfile(full):
                return {"ok": True, "id": script_id, "filename": fn, "title": s.get("title", fn), "risk": s.get("risk", "read-only"), "content": read_text(full)}
            return {"ok": False, "error": "File skrip tidak ditemukan di disk."}
    return {"ok": False, "error": "Skrip tidak terdaftar."}


def run_script_job(script_id):
    for s in read_json(SCRIPTS_CATALOG_PATH, []):
        if s.get("id") == script_id:
            fn = os.path.basename(str(s.get("filename", "")))
            full = os.path.join(SCRIPTS_DIR, fn)
            if not os.path.isfile(full):
                return False, {"error": "File skrip tidak ditemukan."}
            cmd = str(s.get("run_cmd", "bash {path}")).replace("{path}", "'%s'" % full.replace("'", "'\\''"))
            return True, JOB_RUNNER.start(s.get("title", fn), "script-" + script_id, cmd)
    return False, {"error": "Skrip tidak terdaftar."}


# ---------------------------------------------------------------------------
# CasaOS Bridge & Multi-STB (STB 2 Local + STB 1 Agent/Fallback)
# ---------------------------------------------------------------------------

def _http_probe(url, timeout=2.5, max_read=240):
    if not url or not parse_http_url(url):
        return {"online": False, "code": 0, "latency_ms": 0, "preview": "", "error": "URL belum diisi"}
    t0 = time.monotonic()
    code, body, err = raw_http_request(url, "GET", timeout=timeout, max_read=max_read)
    lat = int((time.monotonic() - t0) * 1000)
    if code > 0:
        return {"online": True, "code": code, "latency_ms": lat, "preview": body[:160], "error": ""}
    return {"online": False, "code": 0, "latency_ms": lat, "preview": "", "error": err}


def check_casaos_bridge(settings, check_poll=False):
    cfg = settings.get(False).get("casaos", {})
    local_port = int(cfg.get("local_port", 80) or 80)
    local_installed = bool(_which("casaos") or os.path.isdir("/var/lib/casaos"))
    local_probe = _http_probe("http://127.0.0.1:%d/" % local_port, 1.5) if local_installed else {
        "online": False, "code": 0, "latency_ms": 0, "error": "Belum terpasang lokal"
    }

    remote_url = str(cfg.get("url", "")).strip()
    lan_url = str(cfg.get("lan_fallback_url", "")).strip()
    remote_probe = _http_probe(remote_url, 2.5) if remote_url else {"online": False, "code": 0, "latency_ms": 0, "error": "Kosong"}
    lan_probe = _http_probe(lan_url, 2.0) if (not remote_probe["online"] and lan_url) else None

    n8n_url = str(cfg.get("n8n_url", "")).strip().rstrip("/")
    n8n_health = _http_probe(n8n_url + "/healthz", 2.5) if n8n_url else None
    n8n_poll = _http_probe(n8n_url + "/webhook/bigseller-command-poll", 3.0) if (check_poll and n8n_url) else None
    openwa_url = str(cfg.get("openwa_url", "")).strip().rstrip("/")
    openwa_probe = _http_probe(openwa_url + "/", 2.5) if openwa_url else None

    return {
        "enabled": bool(cfg.get("enabled", True)),
        "label": cfg.get("label", "CasaOS STB 1"),
        "local": {"installed": local_installed, "port": local_port, **local_probe},
        "remote": {
            "url": remote_url, "lan_fallback_url": lan_url,
            "active_url": remote_url if remote_probe["online"] else (lan_url if (lan_probe and lan_probe["online"]) else remote_url),
            "online": remote_probe["online"] or bool(lan_probe and lan_probe["online"]),
            "primary": remote_probe, "lan_fallback": lan_probe,
        },
        "services": {
            "n8n": {"url": n8n_url, "health": n8n_health, "poll": n8n_poll},
            "openwa": {"url": openwa_url, "health": openwa_probe},
        },
    }


def fetch_stb1_agent_metrics(settings):
    cfg = settings.get(False).get("stb1_agent", {})
    base = str(cfg.get("url", "")).strip().rstrip("/")
    tok = str(cfg.get("token", "")).strip()
    if not cfg.get("enabled", True) or not base:
        return {"connected": False, "error": "Agen STB 1 belum diaktifkan.", "metrics": None}
    hdrs = {}
    if tok:
        hdrs["Authorization"] = "Bearer " + tok
    code, body, err = raw_http_request(base + "/metrics", "GET", headers=hdrs, timeout=3.0, max_read=16384)
    if code == 200 and body:
        try:
            data = json.loads(body)
            return {"connected": True, "error": "", "metrics": data}
        except Exception:
            return {"connected": False, "error": "Respons agen bukan JSON valid.", "metrics": None}
    if code == 401:
        return {"connected": False, "error": "Token agen STB 1 salah (HTTP 401).", "metrics": None}
    return {"connected": False, "error": err or ("Agen belum terpasang (HTTP %d)" % code if code else "Agen STB 1 tidak merespons"), "metrics": None}


def remote_stb1_docker_action(settings, name, action, confirm):
    if str(confirm or "").strip().upper() != "STB1":
        return False, {"error": "Ketik STB1 untuk konfirmasi aksi pada server produksi STB 1!"}
    cfg = settings.get(False).get("stb1_agent", {})
    base = str(cfg.get("url", "")).strip().rstrip("/")
    tok = str(cfg.get("token", "")).strip()
    if not base:
        return False, {"error": "URL agen STB 1 belum diset."}
    hdrs = {"Content-Type": "application/json", "X-Confirm": "STB1"}
    if tok:
        hdrs["Authorization"] = "Bearer " + tok
    payload = json.dumps({"name": name, "action": action}).encode("utf-8")
    code, body, err = raw_http_request(base + "/docker/action", "POST", hdrs, payload, timeout=25.0, max_read=4096)
    if code == 200:
        try:
            return True, json.loads(body)
        except Exception:
            return True, {"ok": True, "output": body}
    return False, {"error": body or err or ("HTTP %d" % code)}


# ---------------------------------------------------------------------------
# GitHub Update Checker
# ---------------------------------------------------------------------------

def check_github_update(settings):
    repo_url = str(settings.get(False).get("github_repo", "https://github.com/godenmas7/geoferdxcos")).strip().rstrip("/")
    m = re.match(r"^https?://github\.com/([^/]+)/([^/]+?)(?:\.git)?$", repo_url)
    if not m:
        return {"ok": False, "error": "Format URL repo GitHub tidak valid."}
    owner, repo = m.group(1), m.group(2)
    # Try flat root VERSION first, then nested geoferdzx/VERSION
    for branch in ("main", "master"):
        for sub in ("VERSION", "geoferdzx/VERSION"):
            raw_url = "https://raw.githubusercontent.com/%s/%s/%s/%s" % (owner, repo, branch, sub)
            code, body, _ = raw_http_request(raw_url, "GET", timeout=6.0, max_read=64)
            if code == 200 and body.strip():
                remote_ver = body.strip().splitlines()[0].strip()
                has_update = parse_ver_tuple(remote_ver) > parse_ver_tuple(VERSION)
                return {
                    "ok": True, "current": VERSION, "latest": remote_ver,
                    "has_update": has_update, "repo": repo_url, "branch": branch, "layout": sub,
                }
    return {"ok": False, "current": VERSION, "error": "File VERSION belum ditemukan di repo GitHub (%s/%s)." % (owner, repo)}


def apply_github_update(settings):
    repo_url = str(settings.get(False).get("github_repo", "https://github.com/godenmas7/geoferdxcos")).strip().rstrip("/")
    if not re.match(r"^https?://github\.com/[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+(?:\.git)?$", repo_url):
        return False, {"error": "URL repo GitHub tidak valid."}
    script = """set -e
TMP_UPD="/tmp/gfx-update-$$"
rm -rf "$TMP_UPD"
git clone --depth 1 '%s' "$TMP_UPD"
if [ -f "$TMP_UPD/update.sh" ]; then
  bash "$TMP_UPD/update.sh"
elif [ -f "$TMP_UPD/geoferdzx/update.sh" ]; then
  bash "$TMP_UPD/geoferdzx/update.sh"
else
  echo "update.sh tidak ditemukan di repo."
  rm -rf "$TMP_UPD"
  exit 1
fi
rm -rf "$TMP_UPD"
""" % repo_url
    return True, JOB_RUNNER.start("Update Geoferdzx dari GitHub", "github-update", script)


# ---------------------------------------------------------------------------
# Safe File Manager (/DATA) & Lazy Tarfile Backup
# ---------------------------------------------------------------------------

def get_files_root():
    if os.path.isdir(FILES_ROOT) and os.path.ismount(FILES_ROOT):
        return FILES_ROOT
    return FALLBACK_FILES_ROOT


def safe_resolve(rel_path):
    root = os.path.realpath(get_files_root())
    clean = url_unquote(rel_path or "").lstrip("/\\")
    parts = [p for p in clean.replace("\\", "/").split("/") if p]
    if ".." in parts:
        return None, root
    target = os.path.realpath(os.path.join(root, *parts)) if parts else root
    if target != root and not target.startswith(root + os.sep):
        return None, root
    return target, root


def create_backup_archive():
    import tarfile
    root = get_files_root()
    backup_dir = os.path.join(root, "backups")
    os.makedirs(backup_dir, exist_ok=True)
    ts = now_wib().strftime("%Y-%m-%d_%H%M%S")
    fname = "geoferdzx_backup_%s.tar.gz" % ts
    out_file = os.path.join(backup_dir, fname)
    sources = [(DATA_DIR, "geoferdzx_data")]
    for cand in ("AppData/geoferdzx", "AppData/emperlink"):
        p = os.path.join(root, cand)
        if os.path.exists(p):
            sources.append((p, cand))
    try:
        with tarfile.open(out_file, "w:gz") as tf:
            for src, arc in sources:
                tf.add(src, arcname=arc)
        sz = os.path.getsize(out_file)
        gc.collect()
        return True, {"filename": fname, "path": out_file, "size_bytes": sz, "created_wib": fmt_wib()}
    except Exception as exc:
        return False, {"error": str(exc)}


# ---------------------------------------------------------------------------
# Pure Python RFC 6455 WebSocket -> Real Linux PTY (All Imports Lazy!)
# ---------------------------------------------------------------------------

def ws_send_frame(sock, payload, opcode=0x1):
    hdr = bytearray([0x80 | (opcode & 0x0F)])
    n = len(payload)
    if n < 126:
        hdr.append(n)
    elif n < 65536:
        hdr.append(126)
        hdr.extend(struct.pack("!H", n))
    else:
        hdr.append(127)
        hdr.extend(struct.pack("!Q", n))
    sock.sendall(bytes(hdr) + payload)


def _recv_exact(sock, n):
    buf = bytearray()
    while len(buf) < n:
        try:
            chunk = sock.recv(n - len(buf))
        except Exception:
            return None
        if not chunk:
            return None
        buf.extend(chunk)
    return bytes(buf)


def ws_recv_frame(sock):
    hdr = _recv_exact(sock, 2)
    if not hdr:
        return None
    b0, b1 = hdr[0], hdr[1]
    opcode = b0 & 0x0F
    masked = (b1 & 0x80) != 0
    length = b1 & 0x7F
    if length == 126:
        ext = _recv_exact(sock, 2)
        if not ext:
            return None
        length = struct.unpack("!H", ext)[0]
    elif length == 127:
        ext = _recv_exact(sock, 8)
        if not ext:
            return None
        length = struct.unpack("!Q", ext)[0]
    if length > 524288:
        return None
    mask = _recv_exact(sock, 4) if masked else b""
    if masked and mask is None:
        return None
    payload = _recv_exact(sock, length) if length else b""
    if payload is None:
        return None
    if masked:
        payload = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
    return opcode, payload


def handle_pty_websocket(sock):
    import fcntl
    import pty
    import select
    import subprocess
    import termios

    master_fd, slave_fd = pty.openpty()
    fcntl.ioctl(slave_fd, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 80, 0, 0))
    env = os.environ.copy()
    env["TERM"] = "xterm-256color"
    shell = "/bin/bash" if os.path.exists("/bin/bash") else "/bin/sh"
    cwd = "/root" if os.path.isdir("/root") else "/"
    proc = subprocess.Popen(
        [shell, "-l"], stdin=slave_fd, stdout=slave_fd, stderr=slave_fd,
        preexec_fn=os.setsid, cwd=cwd, env=env, close_fds=True,
    )
    os.close(slave_fd)
    stop_evt = threading.Event()
    ws_lock = threading.Lock()
    sock.settimeout(None)

    def _safe_send(data, opcode=0x1):
        try:
            with ws_lock:
                ws_send_frame(sock, data, opcode)
            return True
        except Exception:
            return False

    def _pty_to_ws():
        try:
            while not stop_evt.is_set():
                r, _, _ = select.select([master_fd], [], [], 0.3)
                if master_fd in r:
                    chunk = os.read(master_fd, 4096)
                    if not chunk or not _safe_send(chunk, 0x2):
                        break
                if proc.poll() is not None:
                    break
        except Exception:
            pass
        finally:
            stop_evt.set()
            _safe_send(b"", 0x8)

    t = threading.Thread(target=_pty_to_ws, daemon=True)
    t.start()
    try:
        while not stop_evt.is_set():
            frame = ws_recv_frame(sock)
            if frame is None:
                break
            opcode, payload = frame
            if opcode == 0x8:
                break
            elif opcode == 0x9:
                _safe_send(payload, 0xA)
            elif opcode in (0x1, 0x2):
                if payload.startswith(b"\x00RESIZE:"):
                    try:
                        sz = json.loads(payload[8:].decode("utf-8"))
                        rows = max(5, min(200, int(sz.get("rows", 24))))
                        cols = max(10, min(400, int(sz.get("cols", 80))))
                        fcntl.ioctl(master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
                    except Exception:
                        pass
                else:
                    os.write(master_fd, payload)
    except Exception:
        pass
    finally:
        stop_evt.set()
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGHUP)
        except Exception:
            pass
        try:
            proc.wait(timeout=1.5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        try:
            os.close(master_fd)
        except Exception:
            pass
        t.join(timeout=1.0)
        gc.collect()


# ---------------------------------------------------------------------------
# Global Runtime & Background Loops
# ---------------------------------------------------------------------------

AUTH = AuthManager()
SETTINGS = SettingsManager()
DOWNTIME = DowntimeTracker(SETTINGS)
METRICS = MetricsSampler(SETTINGS)
APPSTORE = AppStoreManager(METRICS)
_STOP_BG = threading.Event()


def _metrics_loop():
    while not _STOP_BG.is_set():
        eco = bool(SETTINGS.get(False).get("eco_mode", True))
        if (time.monotonic() - METRICS.last_client_ts) < 15.0:
            try:
                METRICS.sample_once()
            except Exception:
                pass
            _STOP_BG.wait(5.0 if eco else 2.5)
        else:
            _STOP_BG.wait(5.0)


def _heartbeat_and_peer_loop():
    last_peer_check = 0.0
    while not _STOP_BG.is_set():
        try:
            DOWNTIME.tick()
            cfg = SETTINGS.get(False)
            al_interval = int(cfg.get("alerts", {}).get("heartbeat_interval_sec", 30) or 30)
            now = time.time()
            peer_interval = 90 if cfg.get("eco_mode", True) else 45
            if cfg.get("casaos", {}).get("monitor_peer_downtime") and (now - last_peer_check) >= peer_interval:
                last_peer_check = now
                cs = check_casaos_bridge(SETTINGS)
                if cs["remote"]["url"]:
                    DOWNTIME.record_peer_state("casaos_remote", cs["label"], cs["remote"]["online"])
            _STOP_BG.wait(max(10, al_interval))
        except Exception:
            _STOP_BG.wait(20)


# ---------------------------------------------------------------------------
# Raw Socket HTTP/1.1 Server (64 KiB Streaming)
# ---------------------------------------------------------------------------

STATUS_TEXT = {
    101: "Switching Protocols", 200: "OK", 400: "Bad Request", 401: "Unauthorized",
    403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed",
    413: "Payload Too Large", 500: "Internal Server Error",
}


def send_response(sock, status, body=b"", content_type="application/octet-stream", extra_headers=None, head_only=False):
    lines = [
        "HTTP/1.1 %d %s" % (status, STATUS_TEXT.get(status, "OK")),
        "Content-Type: " + content_type,
        "Content-Length: %d" % len(body),
        "X-Content-Type-Options: nosniff",
        "X-Frame-Options: SAMEORIGIN",
        "Referrer-Policy: same-origin",
        "Connection: close",
    ]
    if extra_headers:
        for k, v in extra_headers.items():
            lines.append("%s: %s" % (k, v))
    sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1"))
    if not head_only and body:
        sock.sendall(body)


def send_json(sock, obj, status=200, extra_headers=None, head_only=False):
    raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    send_response(sock, status, raw, "application/json; charset=utf-8", extra_headers, head_only)


def stream_file(sock, path, cache_sec=0, download_name=None, head_only=False):
    if not os.path.isfile(path):
        send_json(sock, {"error": "File tidak ditemukan."}, 404, head_only=head_only)
        return
    size = os.path.getsize(path)
    mime = guess_mime(path)
    hdrs = [
        "HTTP/1.1 200 OK",
        "Content-Type: " + mime,
        "Content-Length: %d" % size,
        "Cache-Control: " + ("public, max-age=%d" % cache_sec if cache_sec else "no-cache"),
        "X-Content-Type-Options: nosniff",
        "Connection: close",
    ]
    if download_name:
        hdrs.append('Content-Disposition: attachment; filename="%s"' % download_name.replace('"', ""))
    sock.sendall(("\r\n".join(hdrs) + "\r\n\r\n").encode("latin-1"))
    if head_only:
        return
    with open(path, "rb") as f:
        while True:
            chunk = f.read(STREAM_CHUNK)
            if not chunk:
                break
            sock.sendall(chunk)


def read_http_request(sock):
    sock.settimeout(15.0)
    buf = bytearray()
    while b"\r\n\r\n" not in buf:
        chunk = sock.recv(4096)
        if not chunk:
            return None
        buf.extend(chunk)
        if len(buf) > 65536:
            return None
    head_raw, rest = bytes(buf).split(b"\r\n\r\n", 1)
    lines = head_raw.decode("latin-1", "replace").split("\r\n")
    req_parts = lines[0].split()
    if len(req_parts) < 2:
        return None
    method, target = req_parts[0].upper(), req_parts[1]
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()

    cl = int(headers.get("content-length", "0") or 0)
    if cl > 12 * 1024 * 1024:
        return method, target, headers, None
    body = bytearray(rest)
    while len(body) < cl:
        chunk = sock.recv(min(STREAM_CHUNK, cl - len(body)))
        if not chunk:
            break
        body.extend(chunk)
    return method, target, headers, bytes(body[:cl])


def handle_client(sock):
    try:
        req = read_http_request(sock)
        if not req:
            return
        method, target, headers, raw_body = req
        if raw_body is None:
            send_json(sock, {"error": "Ukuran upload terlalu besar (maks 12 MB)."}, 413)
            return

        head_only = (method == "HEAD")
        path, qs = parse_url(target)
        sid = parse_cookie(headers.get("cookie", ""), "gfx_session")
        is_auth = AUTH.check_session(sid)

        # WebSocket PTY Upgrade
        if method == "GET" and path == "/ws/terminal" and headers.get("upgrade", "").lower() == "websocket":
            if not is_auth:
                send_json(sock, {"error": "Unauthorized"}, 401)
                return
            key = headers.get("sec-websocket-key", "").strip()
            if not key:
                send_json(sock, {"error": "Missing WebSocket key"}, 400)
                return
            import base64
            import hashlib
            accept = base64.b64encode(hashlib.sha1((key + WS_MAGIC).encode("ascii")).digest()).decode("ascii")
            sock.sendall((
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\nConnection: Upgrade\r\n"
                "Sec-WebSocket-Accept: %s\r\n\r\n" % accept
            ).encode("ascii"))
            handle_pty_websocket(sock)
            return

        # GET / HEAD
        if method in ("GET", "HEAD"):
            if path == "/api/public/ping":
                send_json(sock, {
                    "ok": True, "name": "geoferdzx", "version": VERSION,
                    "device": SETTINGS.get(False).get("device_name", "STB 2"),
                    "uptime_sec": int(get_uptime_sec()), "ts_wib": fmt_wib(),
                }, head_only=head_only)
                return

            if path == "/api/auth/status":
                st = SETTINGS.get(False)
                send_json(sock, {
                    "authenticated": is_auth,
                    "username": AUTH.data.get("username", "admin") if is_auth else "",
                    "default_password_changed": bool(AUTH.data.get("default_password_changed", False)),
                    "os_label": st.get("os_label", "Geoferdzx OS"),
                    "device_name": st.get("device_name", "STB 2"),
                    "eco_mode": bool(st.get("eco_mode", True)),
                    "accent_theme": st.get("accent_theme", "purple"),
                    "wallpaper": st.get("wallpaper", {}),
                }, head_only=head_only)
                return

            if path.startswith("/wallpapers/"):
                stream_file(sock, os.path.join(BUILTIN_WP_DIR, os.path.basename(path)), 3600, head_only=head_only)
                return

            if path.startswith("/user-wallpapers/"):
                stream_file(sock, os.path.join(USER_WP_DIR, os.path.basename(path)), 600, head_only=head_only)
                return

            if path in ("/", "/index.html"):
                stream_file(sock, os.path.join(WEB_DIR, "index.html"), head_only=head_only)
                return
            if path in ("/styles.css", "/app.js", "/icon.svg", "/manifest.json"):
                stream_file(sock, os.path.join(WEB_DIR, path.lstrip("/")), 300 if path == "/icon.svg" else 0, head_only=head_only)
                return

            if path.startswith("/api/"):
                if not is_auth:
                    send_json(sock, {"error": "Belum login. Silakan masuk dulu."}, 401, head_only=head_only)
                    return

                if path == "/api/metrics":
                    send_json(sock, METRICS.get_snapshot(), head_only=head_only)
                    return
                if path == "/api/system/info":
                    send_json(sock, get_system_info(True), head_only=head_only)
                    return
                if path == "/api/system/ports":
                    send_json(sock, {"ports": get_listening_ports()}, head_only=head_only)
                    return
                if path == "/api/system/health":
                    send_json(sock, get_system_health(), head_only=head_only)
                    return
                if path == "/api/tailscale/status":
                    send_json(sock, get_tailscale_status(), head_only=head_only)
                    return
                if path == "/api/nodes/status":
                    poll_flag = qs.get("poll", ["0"])[0] == "1"
                    send_json(sock, {
                        "stb2_local": METRICS.get_snapshot(),
                        "stb1_agent": fetch_stb1_agent_metrics(SETTINGS),
                        "bridge": check_casaos_bridge(SETTINGS, check_poll=poll_flag),
                        "stb1_config": {
                            "url": SETTINGS.get(False).get("stb1_agent", {}).get("url", ""),
                            "enabled": bool(SETTINGS.get(False).get("stb1_agent", {}).get("enabled", True)),
                            "node_label": SETTINGS.get(False).get("stb1_agent", {}).get("node_label", "STB 1 • HG680P"),
                            "sheets_url": SETTINGS.get(False).get("stb1_agent", {}).get("sheets_url", ""),
                        },
                    }, head_only=head_only)
                    return
                if path == "/api/scripts":
                    send_json(sock, {"scripts": list_scripts()}, head_only=head_only)
                    return
                if path == "/api/scripts/view":
                    sid_q = qs.get("id", [""])[0]
                    res = get_script_source(sid_q)
                    send_json(sock, res, 200 if res.get("ok") else 404, head_only=head_only)
                    return
                if path == "/api/update/check":
                    send_json(sock, check_github_update(SETTINGS), head_only=head_only)
                    return
                if path == "/api/docker/containers":
                    force = qs.get("refresh", ["0"])[0] == "1"
                    ttl = 10.0 if SETTINGS.get(False).get("eco_mode", True) else 4.5
                    send_json(sock, get_docker_status(force, ttl), head_only=head_only)
                    return
                if path == "/api/apps":
                    send_json(sock, {"apps": APPSTORE.list_apps()}, head_only=head_only)
                    return
                if path.startswith("/api/jobs/"):
                    jid = path.split("/", 3)[3]
                    job = JOB_RUNNER.get(jid)
                    send_json(sock, job if job else {"error": "Job tidak ditemukan"}, 200 if job else 404, head_only=head_only)
                    return
                if path == "/api/settings":
                    send_json(sock, SETTINGS.get(True), head_only=head_only)
                    return
                if path == "/api/wallpapers":
                    presets = sorted(f for f in os.listdir(BUILTIN_WP_DIR) if os.path.isfile(os.path.join(BUILTIN_WP_DIR, f)))
                    uploads = sorted(f for f in os.listdir(USER_WP_DIR) if os.path.isfile(os.path.join(USER_WP_DIR, f)))
                    send_json(sock, {
                        "presets": presets, "uploads": uploads,
                        "active": SETTINGS.get(False).get("wallpaper", {}),
                        "accent_theme": SETTINGS.get(False).get("accent_theme", "purple"),
                    }, head_only=head_only)
                    return
                if path == "/api/alerts":
                    send_json(sock, DOWNTIME.list_alerts(), head_only=head_only)
                    return
                if path == "/api/casaos/status":
                    poll_flag = qs.get("poll", ["0"])[0] == "1"
                    send_json(sock, check_casaos_bridge(SETTINGS, check_poll=poll_flag), head_only=head_only)
                    return
                if path == "/api/files/list":
                    rel = qs.get("path", [""])[0]
                    tgt, root = safe_resolve(rel)
                    if not tgt or not os.path.isdir(tgt):
                        send_json(sock, {"error": "Folder tidak valid."}, 400, head_only=head_only)
                        return
                    entries = []
                    for name in os.listdir(tgt):
                        fp = os.path.join(tgt, name)
                        is_dir = os.path.isdir(fp)
                        try:
                            st = os.stat(fp)
                            entries.append({
                                "name": name, "rel": os.path.relpath(fp, root).replace("\\", "/"),
                                "is_dir": is_dir, "size_bytes": 0 if is_dir else st.st_size,
                                "mtime_wib": fmt_wib(st.st_mtime),
                                "protected": bool(SENSITIVE_NAME_RE.search(name)),
                            })
                        except Exception:
                            continue
                    entries.sort(key=lambda x: (not x["is_dir"], x["name"].lower()))
                    cur = "" if tgt == root else os.path.relpath(tgt, root).replace("\\", "/")
                    send_json(sock, {"root": root, "mounted_data": os.path.ismount(FILES_ROOT), "current": cur, "entries": entries}, head_only=head_only)
                    return
                if path == "/api/files/download":
                    rel = qs.get("path", [""])[0]
                    tgt, _ = safe_resolve(rel)
                    if not tgt or not os.path.isfile(tgt):
                        send_json(sock, {"error": "File tidak ditemukan."}, 404, head_only=head_only)
                        return
                    bn = os.path.basename(tgt)
                    if SENSITIVE_NAME_RE.search(bn):
                        send_json(sock, {"error": "Akses diblokir (file sensitif)."}, 403, head_only=head_only)
                        return
                    stream_file(sock, tgt, 0, download_name=bn, head_only=head_only)
                    return
                if path == "/api/backup/list":
                    root = get_files_root()
                    bdir = os.path.join(root, "backups")
                    items = []
                    if os.path.isdir(bdir):
                        for fn in os.listdir(bdir):
                            if fn.endswith(".tar.gz"):
                                fp = os.path.join(bdir, fn)
                                st = os.stat(fp)
                                items.append({"name": fn, "rel": "backups/" + fn, "size_bytes": st.st_size, "mtime_wib": fmt_wib(st.st_mtime), "_t": st.st_mtime})
                        items.sort(key=lambda x: x["_t"], reverse=True)
                        for x in items:
                            del x["_t"]
                    send_json(sock, {"backups": items}, head_only=head_only)
                    return

                send_json(sock, {"error": "Endpoint tidak ditemukan."}, 404, head_only=head_only)
                return

            stream_file(sock, os.path.join(WEB_DIR, "index.html"), head_only=head_only)
            return

        # POST
        if method == "POST":
            try:
                body = json.loads(raw_body.decode("utf-8")) if raw_body else {}
            except Exception:
                body = {}

            if path == "/api/auth/login":
                if AUTH.verify_password(str(body.get("username", "")), str(body.get("password", ""))):
                    new_sid = AUTH.create_session()
                    send_json(
                        sock,
                        {"ok": True, "username": AUTH.data["username"], "default_password_changed": bool(AUTH.data.get("default_password_changed"))},
                        200,
                        {"Set-Cookie": "gfx_session=%s; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800" % new_sid},
                    )
                else:
                    send_json(sock, {"ok": False, "error": "Username atau password salah."}, 401)
                return

            if path == "/api/auth/logout":
                if sid:
                    AUTH.revoke_session(sid)
                send_json(sock, {"ok": True}, 200, {"Set-Cookie": "gfx_session=; HttpOnly; Path=/; Max-Age=0"})
                return

            if not is_auth:
                send_json(sock, {"error": "Belum login."}, 401)
                return

            if path == "/api/auth/password":
                ok, msg = AUTH.change_password(str(body.get("old_password", "")), str(body.get("new_password", "")), body.get("new_username"))
                if ok:
                    new_sid = AUTH.create_session()
                    send_json(sock, {"ok": True, "message": msg}, 200, {"Set-Cookie": "gfx_session=%s; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800" % new_sid})
                else:
                    send_json(sock, {"ok": False, "error": msg}, 400)
                return

            if path == "/api/settings":
                updated = SETTINGS.update(body)
                send_json(sock, {"ok": True, "settings": updated})
                return

            if path == "/api/wallpapers/upload":
                import base64
                raw_name = str(body.get("filename", "wallpaper.webp"))
                data_url = str(body.get("data_url", ""))
                _, ext = os.path.splitext(raw_name.lower())
                if ext not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
                    send_json(sock, {"error": "Format tidak didukung (png/jpg/webp/gif)."}, 400)
                    return
                b64 = data_url.split(",", 1)[1] if "," in data_url else data_url
                try:
                    raw = base64.b64decode(b64, validate=True)
                except Exception:
                    send_json(sock, {"error": "Data gambar rusak."}, 400)
                    return
                if len(raw) > 6 * 1024 * 1024:
                    send_json(sock, {"error": "Maksimal ukuran gambar 6 MB."}, 400)
                    return
                stem = re.sub(r"[^a-zA-Z0-9_-]", "_", os.path.splitext(raw_name)[0])[:40] or "wp"
                fname = "%s_%s%s" % (stem, rand_hex(3), ext)
                with open(os.path.join(USER_WP_DIR, fname), "wb") as f:
                    f.write(raw)
                sz = len(raw)
                del raw, b64, data_url, body
                SETTINGS.update({"wallpaper": {"mode": "upload", "value": fname}})
                gc.collect()
                send_json(sock, {"ok": True, "filename": fname, "size_bytes": sz, "wallpaper": SETTINGS.get(False)["wallpaper"]})
                return

            if path == "/api/tailscale/action":
                ok, res = tailscale_action(str(body.get("action", "")), body)
                send_json(sock, res, 200 if ok else 400)
                return

            if path == "/api/scripts/run":
                ok, res = run_script_job(str(body.get("id", "")))
                send_json(sock, res, 200 if ok else 400)
                return

            if path == "/api/nodes/stb1/docker":
                ok, res = remote_stb1_docker_action(
                    SETTINGS, str(body.get("name", "")), str(body.get("action", "")), str(body.get("confirm", ""))
                )
                send_json(sock, res, 200 if ok else 400)
                return

            if path == "/api/update/apply":
                ok, res = apply_github_update(SETTINGS)
                send_json(sock, res, 200 if ok else 400)
                return

            if path == "/api/apps/install":
                ok, res = APPSTORE.start_job(str(body.get("id", "")), "install")
                send_json(sock, res, 200 if ok else 400)
                return
            if path == "/api/apps/uninstall":
                ok, res = APPSTORE.start_job(str(body.get("id", "")), "uninstall")
                send_json(sock, res, 200 if ok else 400)
                return
            if path == "/api/docker/action":
                ok, out = docker_action(str(body.get("name", "")), str(body.get("action", "")))
                send_json(sock, {"ok": ok, "output": out}, 200 if ok else 400)
                return
            if path == "/api/alerts/read-all":
                DOWNTIME.mark_all_read()
                send_json(sock, {"ok": True})
                return
            if path == "/api/alerts/test":
                dev = SETTINGS.get(False).get("device_name", "STB 2")
                ev = {"type": "test", "title": "🔔 Tes Notifikasi — " + dev, "message": "Notifikasi aktif! " + fmt_wib(), "off_at_wib": "-", "on_at_wib": fmt_wib(), "duration_human": "Tes"}
                sent = send_alert_channels(SETTINGS.get(False), ev["title"], ev["message"], ev)
                send_json(sock, {"ok": True, "sent": sent})
                return
            if path == "/api/terminal/exec":
                import subprocess
                cmd = str(body.get("cmd", "")).strip()
                cwd = str(body.get("cwd", "/root" if os.path.isdir("/root") else "/"))
                if not cmd:
                    send_json(sock, {"ok": True, "output": "", "cwd": cwd})
                    return
                if not os.path.isdir(cwd):
                    cwd = "/"
                try:
                    res = subprocess.run(
                        ["bash", "-c", 'cd %s && %s && printf "\\n__GFX_CWD__%%s" "$PWD"' % (json.dumps(cwd), cmd)],
                        capture_output=True, text=True, timeout=25,
                    )
                    out = res.stdout
                    new_cwd = cwd
                    if "__GFX_CWD__" in out:
                        out, tail = out.rsplit("__GFX_CWD__", 1)
                        if tail.strip():
                            new_cwd = tail.strip()
                    send_json(sock, {"ok": res.returncode == 0, "output": (out + (res.stderr or ""))[-24000:], "cwd": new_cwd, "rc": res.returncode})
                except subprocess.TimeoutExpired:
                    send_json(sock, {"ok": False, "output": "Timeout (25s).\n", "cwd": cwd})
                except Exception as exc:
                    send_json(sock, {"ok": False, "output": str(exc) + "\n", "cwd": cwd})
                return
            if path == "/api/files/mkdir":
                parent, _ = safe_resolve(str(body.get("path", "")))
                name = re.sub(r"[/\\]", "", str(body.get("name", "")).strip())
                if not parent or not name or name in (".", ".."):
                    send_json(sock, {"error": "Nama folder tidak valid."}, 400)
                    return
                os.makedirs(os.path.join(parent, name), exist_ok=True)
                send_json(sock, {"ok": True})
                return
            if path == "/api/files/delete":
                tgt, root = safe_resolve(str(body.get("path", "")))
                if not tgt or tgt == root or not os.path.exists(tgt):
                    send_json(sock, {"error": "Target tidak valid."}, 400)
                    return
                if os.path.isdir(tgt):
                    import shutil
                    shutil.rmtree(tgt)
                else:
                    os.unlink(tgt)
                send_json(sock, {"ok": True})
                return
            if path == "/api/files/upload":
                import base64
                parent, _ = safe_resolve(str(body.get("path", "")))
                fname = os.path.basename(str(body.get("filename", "")).strip())
                if not parent or not fname:
                    send_json(sock, {"error": "Tujuan tidak valid."}, 400)
                    return
                if SENSITIVE_NAME_RE.search(fname):
                    send_json(sock, {"error": "Upload file sensitif diblokir."}, 403)
                    return
                raw = base64.b64decode(str(body.get("content_b64", "")))
                with open(os.path.join(parent, fname), "wb") as f:
                    f.write(raw)
                sz = len(raw)
                del raw, body
                gc.collect()
                send_json(sock, {"ok": True, "filename": fname, "size_bytes": sz})
                return
            if path == "/api/backup/create":
                ok, info = create_backup_archive()
                send_json(sock, info, 200 if ok else 500)
                return
            if path == "/api/system/power":
                action = str(body.get("action", ""))
                if action not in ("reboot", "poweroff"):
                    send_json(sock, {"error": "Aksi tidak valid."}, 400)
                    return
                DOWNTIME.write_heartbeat(clean=True, reason="ui_" + action)
                def _pw():
                    import subprocess
                    time.sleep(1.0)
                    subprocess.run([action], check=False)
                threading.Thread(target=_pw, daemon=True).start()
                send_json(sock, {"ok": True, "message": "Perintah %s dikirim (dicatat shutdown bersih)." % action})
                return

            send_json(sock, {"error": "Endpoint tidak ditemukan."}, 404)
            return

        if method == "DELETE":
            if not is_auth:
                send_json(sock, {"error": "Belum login."}, 401)
                return
            if path.startswith("/api/wallpapers/"):
                name = os.path.basename(path)
                tgt = os.path.join(USER_WP_DIR, name)
                if os.path.isfile(tgt):
                    os.unlink(tgt)
                    wp = SETTINGS.get(False).get("wallpaper", {})
                    if wp.get("mode") == "upload" and wp.get("value") == name:
                        SETTINGS.update({"wallpaper": {"mode": "preset", "value": "obsidian-nebula.svg"}})
                    send_json(sock, {"ok": True})
                else:
                    send_json(sock, {"error": "File tidak ditemukan."}, 404)
                return
            if path == "/api/alerts/clear":
                DOWNTIME.clear_all()
                send_json(sock, {"ok": True})
                return

        send_json(sock, {"error": "Metode tidak diizinkan."}, 405)
    except (BrokenPipeError, ConnectionResetError):
        pass
    except Exception:
        try:
            send_json(sock, {"error": "Terjadi kesalahan internal server."}, 500)
        except Exception:
            pass
    finally:
        try:
            sock.close()
        except Exception:
            pass
        CONN_SEM.release()


def _handle_shutdown(_signum, _frame):
    _STOP_BG.set()
    try:
        DOWNTIME.write_heartbeat(clean=True, reason="signal_stop")
    except Exception:
        pass
    os._exit(0)


def main():
    if "--mark-clean" in sys.argv:
        DOWNTIME.write_heartbeat(clean=True, reason="systemd_stop")
        print("Heartbeat ditandai shutdown bersih.")
        return

    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)

    threading.Thread(target=_metrics_loop, daemon=True).start()
    threading.Thread(target=_heartbeat_and_peer_loop, daemon=True).start()

    gc.set_threshold(400, 5, 5)
    gc.collect()

    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind((HOST, PORT))
    srv.listen(32)
    srv.settimeout(1.0)
    print("Geoferdzx OS v%s (Ultra-Low RAM Multi-STB) berjalan di http://%s:%d" % (VERSION, HOST, PORT), flush=True)
    try:
        while not _STOP_BG.is_set():
            try:
                conn, _addr = srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            if not CONN_SEM.acquire(blocking=False):
                try:
                    conn.close()
                except Exception:
                    pass
                continue
            threading.Thread(target=handle_client, args=(conn,), daemon=True).start()
    except KeyboardInterrupt:
        _handle_shutdown(signal.SIGINT, None)
    finally:
        srv.close()


if __name__ == "__main__":
    main()
