/* Geoferdzx OS v1.2.0 — Frontend Controller (Multi-STB, Tailscale, Privacy Mode, Script Hub) */
(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const state = {
    view: "home",
    settings: null,
    metrics: null,
    health: null,
    nodesData: null,
    tsData: null,
    apps: [],
    appFilter: "all",
    scripts: [],
    scriptFilter: "all",
    currentPath: "",
    alertsData: null,
    lastUnreadSeen: 0,
    privacyOn: true,
    privacyTimer: null,
    term: null,
    fitAddon: null,
    ws: null,
    termMode: "auto",
    fbCwd: "/root",
    fbHistory: [],
    fbHistIdx: -1,
    pollTimer: null,
    alertTimer: null,
    ambientOpen: false,
  };

  const ICONS = {
    bolt: "⚡", wrench: "🛠️", shield: "🛡️", box: "📦", grid: "🧩",
    message: "💬", workflow: "🔀", folder: "📁", activity: "📈",
    layers: "🐳", globe: "🌐", terminal: "💻", server: "🖥️",
  };

  const SEARCH_ROUTES = [
    { label: "Home Dashboard", type: "Menu", view: "home" },
    { label: "Multi-STB (STB 1 + STB 2)", type: "Menu", view: "multistb" },
    { label: "Tailscale VPN & Peers", type: "Menu", view: "tailscale" },
    { label: "Script Hub (Skrip STB)", type: "Menu", view: "scripts" },
    { label: "Monitor Akurat CPU/RAM/ZRAM", type: "Menu", view: "monitor" },
    { label: "App Store (Install)", type: "Menu", view: "store" },
    { label: "Terminal Armbian (SSH)", type: "Menu", view: "terminal" },
    { label: "Docker Lokal", type: "Menu", view: "docker" },
    { label: "Bridge CasaOS", type: "Menu", view: "casaos" },
    { label: "File Manager & Backup", type: "Menu", view: "files" },
    { label: "Peringatan Mati STB (Alert)", type: "Menu", view: "alerts" },
    { label: "Tema & Wallpaper", type: "Menu", view: "wallpaper" },
    { label: "Setelan & Update GitHub", type: "Menu", view: "settings" },
  ];

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtBytes(b) {
    const n = Number(b || 0);
    if (n <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return (n / Math.pow(1024, i)).toFixed(i >= 2 ? (n / Math.pow(1024, i) < 10 ? 2 : 1) : 0) + " " + units[i];
  }

  function fmtDur(sec) {
    let s = Math.max(0, Math.round(Number(sec || 0)));
    const d = Math.floor(s / 86400); s %= 86400;
    const h = Math.floor(s / 3600); s %= 3600;
    const m = Math.floor(s / 60);
    const out = [];
    if (d) out.push(d + " hari");
    if (h) out.push(h + " jam");
    if (m || !out.length) out.push(m + " mnt");
    return out.join(" ");
  }

  function toast(msg, ms = 3200) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), ms);
  }

  async function copyText(text, label = "Disalin!") {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast(label);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast(label);
    }
  }

  // Privacy Masking (Tailscale 100.x.x.x + optional LAN 192.168.x.x!)
  function maskIp(ipOrUrl) {
    const raw = String(ipOrUrl || "");
    if (!raw || !state.privacyOn) return raw;
    let out = raw.replace(/\b100\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, "100.•••.•••.•••");
    if (!state.settings || state.settings.privacy_mask_lan !== false) {
      out = out.replace(/\b192\.168\.\d{1,3}\.\d{1,3}\b/g, "192.168.•••.•••");
      out = out.replace(/\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, "10.•••.•••.•••");
    }
    return out;
  }

  function updatePrivacyUI() {
    const btn = $("#btn-privacy-toggle");
    if (btn) {
      btn.classList.toggle("active", state.privacyOn);
      btn.title = state.privacyOn ? "Mode Privasi IP: TERSEMBUNYI (klik untuk tampilkan)" : "Mode Privasi IP: TERBUKA (klik untuk sembunyikan)";
    }
    const ico = $("#ico-eye");
    if (ico) {
      ico.innerHTML = state.privacyOn
        ? '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/>'
        : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
    }
    const chip = $("#chip-privacy-active");
    if (chip) chip.classList.toggle("hidden", !state.privacyOn);
    if (state.metrics) renderMetrics(state.metrics);
    if (state.health) renderHealthPanel(state.health);
    if (state.tsData) renderTailscale(state.tsData);
    if (state.nodesData) renderMultiStb(state.nodesData);
    if (state.view === "monitor") loadPorts();
  }

  function togglePrivacyReveal() {
    clearTimeout(state.privacyTimer);
    state.privacyOn = !state.privacyOn;
    updatePrivacyUI();
    if (!state.privacyOn) {
      const autoSec = Number((state.settings && state.settings.privacy_auto_hide_sec) ?? 30);
      if (autoSec > 0) {
        toast(`IP ditampilkan (${autoSec} dtk auto-hide).`);
        state.privacyTimer = setTimeout(() => {
          state.privacyOn = true;
          updatePrivacyUI();
          toast("IP kembali disembunyikan (auto-hide).");
        }, autoSec * 1000);
      } else {
        toast("IP asli ditampilkan.");
      }
    } else {
      toast("IP disembunyikan (Mode Screenshot Aman).");
    }
  }

  async function api(url, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    if (opts.body && typeof opts.body === "object" && !(opts.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, Object.assign({ credentials: "same-origin" }, opts, { headers }));
    let data = {};
    const ct = res.headers.get("Content-Type") || "";
    if (ct.includes("application/json")) {
      data = await res.json().catch(() => ({}));
    } else {
      data = await res.text().catch(() => "");
    }
    if (res.status === 401 && !url.includes("/api/auth/")) {
      showLogin();
      throw new Error("Sesi berakhir, silakan login ulang.");
    }
    if (!res.ok) {
      throw new Error((data && data.error) || `HTTP ${res.status}`);
    }
    return data;
  }

  // Theme / Wallpaper / Eco Appliers
  function applyWallpaper(wp) {
    if (!wp) return;
    const bg = $("#wp-bg");
    if (wp.mode === "preset" && wp.value) {
      bg.style.backgroundImage = `url("/wallpapers/${encodeURIComponent(wp.value)}")`;
    } else if (wp.mode === "upload" && wp.value) {
      bg.style.backgroundImage = `url("/user-wallpapers/${encodeURIComponent(wp.value)}")`;
    } else if (wp.mode === "solid") {
      bg.style.backgroundImage = "linear-gradient(135deg, #06040b, #170a2f)";
    }
    document.documentElement.style.setProperty("--wp-blur", `${Number(wp.blur ?? 6)}px`);
    document.documentElement.style.setProperty("--wp-dim", String(Number(wp.dim ?? 24) / 100));
    const op = Math.max(0.4, Math.min(0.95, Number(wp.card_opacity ?? 72) / 100));
    document.documentElement.style.setProperty("--card-alpha", String(op));
  }

  function applyAccent(theme) {
    const valid = ["purple", "cyan", "emerald", "rose"];
    const t = valid.includes(theme) ? theme : "purple";
    valid.forEach((v) => document.body.classList.remove("accent-" + v));
    document.body.classList.add("accent-" + t);
    $$(".accent-chip").forEach((b) => b.classList.toggle("active", b.dataset.accent === t));
  }

  function applyEcoMode(on) {
    const enabled = !!on;
    document.body.classList.toggle("eco", enabled);
    const btn = $("#btn-eco-toggle");
    if (btn) {
      btn.classList.toggle("active", enabled);
      btn.title = enabled ? "Mode Hemat RAM: AKTIF (klik untuk matikan)" : "Mode Hemat RAM: OFF (blur kartu penuh)";
    }
    const chk = $("#set-eco-mode");
    if (chk) chk.checked = enabled;
  }

  function accentHex() {
    const t = (state.settings && state.settings.accent_theme) || "purple";
    return { purple: "#c084fc", cyan: "#22d3ee", emerald: "#34d399", rose: "#fb7185" }[t] || "#c084fc";
  }

  function startPollers() {
    clearInterval(state.pollTimer);
    clearInterval(state.alertTimer);
    const eco = !!(state.settings && state.settings.eco_mode);
    const metricMs = eco ? 5000 : 2500;
    const alertMs = eco ? 40000 : 20000;
    state.pollTimer = setInterval(async () => {
      if (document.visibilityState === "hidden") return;
      try {
        renderMetrics(await api("/api/metrics"));
        if (state.ambientOpen) updateAmbientView();
      } catch {}
    }, metricMs);
    state.alertTimer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      loadAlerts(true);
      if (state.view === "home" || state.view === "multistb" || state.view === "casaos") loadNodes(false);
    }, alertMs);
  }

  // Modal & Job Runner UI
  function openModal(title, bodyHtml, footHtml = "") {
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = bodyHtml;
    $("#modal-foot").innerHTML = footHtml;
    $("#modal-backdrop").classList.remove("hidden");
  }
  function closeModal() { $("#modal-backdrop").classList.add("hidden"); }

  function watchJobModal(job, onComplete) {
    openModal(job.app_name || "Proses", `<pre id="job-log-pre" class="log-pre">${esc(job.log)}</pre><p id="job-status-line" class="muted">Status: berjalan...</p>`);
    const timer = setInterval(async () => {
      try {
        const j = await api(`/api/jobs/${job.id}`);
        const pre = $("#job-log-pre");
        if (pre) { pre.textContent = j.log; pre.scrollTop = pre.scrollHeight; }
        const st = $("#job-status-line");
        if (j.status !== "running") {
          clearInterval(timer);
          if (st) st.textContent = j.status === "success" ? "✅ Selesai berhasil!" : `❌ Gagal (kode ${j.returncode})`;
          if (onComplete) onComplete(j);
        }
      } catch {
        clearInterval(timer);
      }
    }, 1500);
  }

  // Navigation
  function switchView(name) {
    state.view = name;
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    $$(".dock-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $$(".mnav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $("#mobile-drawer").classList.add("hidden");
    const ws = $("#workspace");
    if (ws) ws.scrollTop = 0;

    if (name === "home") { loadHealth(); loadNodes(false); }
    if (name === "multistb") loadNodes(false);
    if (name === "tailscale") loadTailscale();
    if (name === "scripts") loadScripts();
    if (name === "store") loadApps();
    if (name === "docker") loadDocker(true);
    if (name === "casaos") loadCasaStatus(false);
    if (name === "files") { loadFiles(state.currentPath); loadBackups(); }
    if (name === "alerts") loadAlerts();
    if (name === "wallpaper") loadWallpapers();
    if (name === "monitor") { loadPorts(); drawMonitorCharts(); }
    if (name === "terminal") initTerminal();
    if (name === "settings") fillSettingsForms();
  }

  // Canvas Chart Helper
  function drawSeriesChart(canvas, seriesList, maxVal = 100, gridLines = true) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (gridLines) {
      ctx.strokeStyle = "rgba(255,255,255,0.09)";
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const y = (h / 4) * i;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    }

    seriesList.forEach(({ data, color, fill }) => {
      if (!data || data.length < 2) return;
      const step = w / Math.max(1, data.length - 1);
      ctx.beginPath();
      data.forEach((v, idx) => {
        const x = idx * step;
        const y = h - Math.max(0, Math.min(1, v / Math.max(1, maxVal))) * (h - 6) - 3;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (fill) {
        ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, fill);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.fill();
      }
    });
  }

  function meterClass(pct) {
    if (pct >= 88) return "meter-fill meter-danger";
    if (pct >= 72) return "meter-fill meter-warn";
    return "meter-fill";
  }

  // Metrics Rendering
  function renderMetrics(m) {
    state.metrics = m;
    const cpu = m.cpu || {};
    const ram = m.ram || {};
    const sw = m.swap || {};
    const sys = m.system || {};
    const net = m.network || {};
    const hist = m.history || [];
    const col = accentHex();

    // Topbar & Hero Clock
    $("#tb-cpu").textContent = `${cpu.percent ?? 0}%`;
    $("#tb-ram").textContent = `${ram.percent ?? 0}%`;
    $("#tb-temp").textContent = cpu.temp_c != null ? `${cpu.temp_c}°C` : "--°C";
    $("#tb-clock").textContent = m.clock_hhmm || "--:--";
    $("#hero-clock").textContent = m.clock_hhmm || "--:--";
    $("#hero-date").textContent = m.date_long_wib || m.ts_wib || "--";
    $("#hero-model").textContent = `${sys.model || "STB"} (${sys.arch || "aarch64"})`;
    $("#hero-uptime").textContent = m.uptime_human || "--";
    $("#chip-trunk").classList.toggle("hidden", !sys.is_trunk_armbian);

    // Home 4 Uniform Cards
    $("#cpu-pct").textContent = `${cpu.percent ?? 0}%`;
    $("#cpu-temp-cores").textContent = `${cpu.temp_c != null ? cpu.temp_c + "°C" : "--°C"} • ${cpu.count || 1} core`;
    $("#cpu-freq").textContent = cpu.freq_mhz ? `${cpu.freq_mhz} MHz` : `${cpu.count || 1} core`;
    const cpuBar = $("#cpu-bar");
    cpuBar.style.width = `${Math.min(100, cpu.percent || 0)}%`;
    cpuBar.className = meterClass(cpu.percent || 0);
    $("#cpu-load").textContent = `Load: ${(cpu.load || [0,0,0]).map((x) => Number(x).toFixed(2)).join(", ")}`;
    $("#cpu-io").textContent = `IO ${cpu.iowait_percent ?? 0}%`;
    drawSeriesChart($("#chart-cpu"), [{ data: hist.map((p) => p.cpu), color: col, fill: col + "44" }], 100, false);

    $("#ram-pct").textContent = `${ram.percent ?? 0}%`;
    $("#ram-used").textContent = `${fmtBytes(ram.used_bytes)} / ${fmtBytes(ram.total_bytes)}`;
    $("#ram-avail-tag").textContent = `Sisa ${fmtBytes(ram.available_bytes)}`;
    const ramBar = $("#ram-bar");
    ramBar.style.width = `${Math.min(100, ram.percent || 0)}%`;
    ramBar.className = meterClass(ram.percent || 0) + " meter-violet";
    $("#ram-cache").textContent = `Cache: ${fmtBytes(ram.buff_cache_bytes)}`;
    $("#ram-free").textContent = `Free: ${fmtBytes(ram.free_bytes)}`;
    drawSeriesChart($("#chart-ram"), [{ data: hist.map((p) => p.ram), color: "#a855f7", fill: "rgba(168,85,247,0.28)" }], 100, false);

    $("#swap-pct").textContent = `${sw.percent ?? 0}%`;
    $("#swap-used").textContent = `${fmtBytes(sw.used_bytes)} / ${fmtBytes(sw.total_bytes)}`;
    $("#swap-bar").style.width = `${Math.min(100, sw.percent || 0)}%`;
    const zr = sw.zram || {};
    $("#zram-ratio-tag").textContent = zr.present && zr.ratio ? `Rasio ${zr.ratio}x` : (sw.total_bytes ? "Swap aktif" : "Off");
    $("#zram-mem").textContent = zr.present ? `RAM: ${fmtBytes(zr.mem_used_bytes)}` : "RAM: -";
    $("#zram-orig").textContent = zr.present ? `Asli: ${fmtBytes(zr.orig_data_bytes)}` : "Asli: -";
    drawSeriesChart($("#chart-swap"), [{ data: hist.map(() => sw.percent || 0), color: "#e879f9", fill: "rgba(232,121,249,0.22)" }], 100, false);

    const rootDisk = (m.disks || []).find((d) => d.mount === "/") || (m.disks || [])[0];
    const rxKb = (net.rx_bps || 0) / 1024;
    const txKb = (net.tx_bps || 0) / 1024;
    $("#net-speed-tag").textContent = `↓${rxKb.toFixed(rxKb < 10 ? 1 : 0)} ↑${txKb.toFixed(txKb < 10 ? 1 : 0)} KB/s`;
    if (rootDisk) {
      $("#disk-pct").textContent = `${rootDisk.percent}%`;
      $("#disk-used").textContent = `${fmtBytes(rootDisk.used_bytes)} / ${fmtBytes(rootDisk.total_bytes)}`;
      $("#disk-bar").style.width = `${rootDisk.percent}%`;
      $("#disk-bar").className = meterClass(rootDisk.percent);
      $("#disk-avail-lbl").textContent = `Sisa ${fmtBytes(rootDisk.avail_bytes)}`;
    }
    $("#boot-short-lbl").textContent = m.ntp_synced ? "NTP OK" : "Cek Jam!";
    const maxNet = Math.max(40, ...hist.map((p) => Math.max(p.rx || 0, p.tx || 0)));
    drawSeriesChart($("#chart-net"), [
      { data: hist.map((p) => p.rx), color: "#34d399", fill: "rgba(52,211,153,0.2)" },
      { data: hist.map((p) => p.tx), color: col, fill: null },
    ], maxNet, false);

    if (state.view === "monitor") drawMonitorCharts();
    if (state.ambientOpen) updateAmbientView();
  }

  function updateAmbientView() {
    const m = state.metrics;
    if (!m) return;
    $("#amb-clock").textContent = m.clock_hhmm || "--:--";
    $("#amb-date").textContent = m.date_long_wib || "";
    $("#amb-s2-cpu").textContent = `${m.cpu.percent}%`;
    $("#amb-s2-ram").textContent = `${m.ram.percent}%`;
    $("#amb-s2-temp").textContent = m.cpu.temp_c != null ? `${m.cpu.temp_c}°C` : "-";
    const s1 = state.nodesData && state.nodesData.stb1_agent;
    if (s1 && s1.connected && s1.metrics) {
      $("#amb-s1-dot").className = "dot dot-ok";
      $("#amb-s1-cpu").textContent = `${s1.metrics.cpu_percent}%`;
      $("#amb-s1-ram").textContent = `${s1.metrics.ram.percent}%`;
      $("#amb-s1-temp").textContent = s1.metrics.temp_c != null ? `${s1.metrics.temp_c}°C` : "-";
    } else {
      const online = state.nodesData && state.nodesData.bridge && state.nodesData.bridge.remote.online;
      $("#amb-s1-dot").className = "dot " + (online ? "dot-ok" : "dot-err");
      $("#amb-s1-cpu").textContent = online ? "ON" : "OFF";
      $("#amb-s1-ram").textContent = "--";
      $("#amb-s1-temp").textContent = "--";
    }
  }

  function drawMonitorCharts() {
    const m = state.metrics;
    if (!m) return;
    const hist = m.history || [];
    const col = accentHex();
    $("#mon-cpu-now").textContent = `${m.cpu.percent}% (Suhu ${m.cpu.temp_c ?? "-"}°C)`;
    $("#mon-ram-now").textContent = `${m.ram.percent}% (${fmtBytes(m.ram.used_bytes)})`;
    drawSeriesChart($("#mon-chart-cpu"), [{ data: hist.map((p) => p.cpu), color: col, fill: col + "44" }], 100, true);
    drawSeriesChart($("#mon-chart-ram"), [
      { data: hist.map((p) => p.ram), color: "#a855f7", fill: "rgba(124,58,237,0.24)" },
      { data: hist.map((p) => p.temp), color: "#fbbf24", fill: null },
    ], 100, true);
    const maxNet = Math.max(50, ...hist.map((p) => Math.max(p.rx || 0, p.tx || 0)));
    drawSeriesChart($("#mon-chart-net"), [
      { data: hist.map((p) => p.rx), color: "#34d399", fill: "rgba(52,211,153,0.18)" },
      { data: hist.map((p) => p.tx), color: col, fill: null },
    ], maxNet, true);

    $("#cpu-cores-grid").innerHTML = Object.entries(m.cpu.cores || {}).map(([k, v]) => `
      <div class="core-pill"><div><span>${esc(k.toUpperCase())}</span><strong>${v}%</strong></div>
      <div class="meter"><div class="${meterClass(v)}" style="width:${v}%"></div></div></div>
    `).join("");

    const r = m.ram;
    $("#ram-detail-kv").innerHTML = [
      ["Total", fmtBytes(r.total_bytes)],
      ["Terpakai (Total - Available)", fmtBytes(r.used_bytes)],
      ["Available (Patokan Linux)", fmtBytes(r.available_bytes)],
      ["Buff / Cache", fmtBytes(r.buff_cache_bytes)],
      ["Free Murni", fmtBytes(r.free_bytes)],
      ["Swap / ZRAM Used", `${fmtBytes(m.swap.used_bytes)} / ${fmtBytes(m.swap.total_bytes)}`],
    ].map(([k, v]) => `<div class="kv-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("");

    const rxKb = (m.network.rx_bps || 0) / 1024;
    const txKb = (m.network.tx_bps || 0) / 1024;
    $("#mon-net-now").textContent = `↓${rxKb.toFixed(1)} ↑${txKb.toFixed(1)} KB/s`;
    $("#net-ifaces-list").innerHTML = (m.network.interfaces || []).map((i) => `
      <div class="kv-row"><span>${esc(i.iface)}</span><strong>↓${(i.rx_bps/1024).toFixed(1)} / ↑${(i.tx_bps/1024).toFixed(1)} KB/s</strong></div>
    `).join("");

    const s = m.system || {};
    const ips = Object.entries(s.ips || {}).map(([k, v]) => `${k}: ${maskIp(v)}`).join(" | ");
    $("#sysinfo-kv").innerHTML = [
      ["Hostname", s.hostname],
      ["Model Board", s.model],
      ["OS Armbian", s.os_name],
      ["Kernel / Python", `${s.kernel} • Py ${s.python_version || "-"}`],
      ["Alamat IP", ips || "-"],
      ["Geoferdzx Panel", `v${s.geoferdzx_version || "1.2.0"} • RAM ${fmtBytes(m.self_rss_bytes || 0)}`],
    ].map(([k, v]) => `<div class="kv-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("");
  }

  async function loadPorts() {
    try {
      const data = await api("/api/system/ports");
      $("#ports-table").innerHTML = `
        <table class="mini-table">
          <thead><tr><th>Port</th><th>Bind</th><th>Proses</th><th>Scope</th></tr></thead>
          <tbody>
            ${(data.ports || []).map((p) => `
              <tr>
                <td><strong>:${esc(p.port)}</strong></td>
                <td>${esc(maskIp(p.addr))}</td>
                <td>${esc(p.process || "-")}</td>
                <td>${p.public_lan ? '<span style="color:#fbbf24">LAN/Tailscale</span>' : '<span style="color:#34d399">Lokal</span>'}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } catch (e) { $("#ports-table").innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  }

  // Health Panel on Home
  async function loadHealth() {
    try {
      const h = await api("/api/system/health");
      state.health = h;
      renderHealthPanel(h);
    } catch {}
  }

  function renderHealthPanel(h) {
    const tsIp = state.metrics && state.metrics.system ? state.metrics.system.tailscale_ip : "";
    const casaOn = state.nodesData && state.nodesData.bridge && state.nodesData.bridge.remote.online;
    const casaUrl = state.nodesData && state.nodesData.bridge ? state.nodesData.bridge.remote.active_url : "";
    const row = (dotCls, label, val) => `
      <div class="health-row">
        <div class="health-row-left"><span class="dot ${dotCls}"></span><span>${esc(label)}</span></div>
        <span class="health-row-val">${esc(val)}</span>
      </div>
    `;
    $("#home-health-list").innerHTML = [
      row(tsIp ? "dot-ok" : "dot-amber", "Tailscale VPN", tsIp ? `Online (${maskIp(tsIp)})` : "Belum login / offline"),
      row(casaOn ? "dot-ok" : "dot-err", "CasaOS STB 1", casaOn ? `Online (${maskIp(casaUrl)})` : "Offline / cek Tailscale"),
      row(h.ntp_synced ? "dot-ok" : "dot-amber", "Jam NTP WIB", h.ntp_synced ? `Sinkron (${h.year})` : `Belum sinkron (${h.year})!`),
      row(h.watchdog_cron ? "dot-ok" : "dot-muted", "Watchdog Tailscale", h.watchdog_cron ? "Aktif (tiap 2 mnt)" : "Belum aktif (menu Tailscale)"),
      row(h.temp_c && h.temp_c >= 75 ? "dot-err" : "dot-amber", "Suhu CPU", h.temp_c != null ? `${h.temp_c}°C (${h.temp_c >= 75 ? "Panas" : "Normal"})` : "N/A"),
      row("dot-ok", "Port TCP Aktif", `${h.ports_total} port (${h.ports_lan} LAN/TS) • Py ${h.python_version}`),
    ].join("");
  }

  // Home Shortcuts (Mockup Tile Grid)
  function renderShortcuts() {
    const scs = (state.settings && state.settings.shortcuts) || [];
    const builtins = [
      { v: "multistb", ico: "🖥️", name: "2 STB", bg: "linear-gradient(135deg,#6366f1,#4338ca)" },
      { v: "tailscale", ico: "🛡️", name: "Tailscale", bg: "linear-gradient(135deg,#334155,#0f172a)" },
      { v: "scripts", ico: "📜", name: "Script Hub", bg: "linear-gradient(135deg,#7c3aed,#4c1d95)" },
      { v: "terminal", ico: "💻", name: "Terminal", bg: "linear-gradient(135deg,#6d28d9,#2e1065)" },
      { v: "docker", ico: "🐳", name: "Docker", bg: "linear-gradient(135deg,#0284c7,#0369a1)" },
      { v: "files", ico: "📁", name: "Files", bg: "linear-gradient(135deg,#d97706,#92400e)" },
      { v: "store", ico: "🛍️", name: "App Store", bg: "linear-gradient(135deg,#c026d3,#86198f)" },
      { v: "alerts", ico: "🔔", name: "Log Mati", bg: "linear-gradient(135deg,#e11d48,#881337)" },
    ];
    const bHtml = builtins.map((b) => `<button class="app-tile" data-view="${b.v}"><div class="app-icon-box" style="background:${b.bg}">${b.ico}</div><span>${b.name}</span></button>`).join("");
    const cHtml = scs.map((s) => `
      <a class="app-tile" href="${esc(s.url)}" target="_blank" rel="noopener">
        <button class="tile-del" data-del-sc="${esc(s.id)}" title="Hapus">✕</button>
        <div class="app-icon-box" style="background:linear-gradient(135deg,${esc(s.color || '#7c3aed')},#1e1038)">${ICONS[s.icon] || "🌐"}</div>
        <span>${esc(s.name)}</span>
      </a>
    `).join("");
    const grid = $("#home-apps-grid");
    grid.innerHTML = cHtml + bHtml;
    grid.querySelectorAll("[data-view]").forEach((el) => el.addEventListener("click", () => switchView(el.dataset.view)));
    grid.querySelectorAll("[data-del-sc]").forEach((btn) => btn.addEventListener("click", async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const next = scs.filter((x) => x.id !== btn.dataset.delSc);
      const r = await api("/api/settings", { method: "POST", body: { shortcuts: next } });
      state.settings = r.settings;
      renderShortcuts();
      toast("Pintasan dihapus.");
    }));
  }

  // Multi-STB + CasaOS Bridge
  async function loadNodes(checkPoll = false) {
    try {
      const d = await api(`/api/nodes/status?poll=${checkPoll ? 1 : 0}`);
      state.nodesData = d;
      const b = d.bridge;
      const dot = $("#tb-casa-dot");
      dot.className = "dot " + (b.remote.online || b.local.online ? "dot-ok" : "dot-err");
      $("#tb-casa-txt").textContent = b.remote.online ? "CasaOS STB 1" : "STB 1 Offline";
      renderMultiStb(d);
      renderCasaBridge(b);
      if (state.health) renderHealthPanel(state.health);
      if (state.ambientOpen) updateAmbientView();
    } catch (e) {
      $("#home-multistb-mini").innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    }
  }

  function renderMultiStb(d) {
    const s2 = d.stb2_local || state.metrics;
    const s1a = d.stb1_agent || {};
    const b = d.bridge || { remote: {}, services: { n8n: {}, openwa: {} } };
    const cfg1 = d.stb1_config || {};

    // Home mini preview
    const s1m = s1a.connected && s1a.metrics ? s1a.metrics : null;
    $("#home-multistb-mini").innerHTML = `
      <div class="status-row">
        <div class="status-row-left"><span class="dot dot-ok"></span><div><strong>STB 2 • Geoferdzx</strong><small>CPU ${s2.cpu.percent}% • RAM ${s2.ram.percent}% • ${s2.cpu.temp_c ?? "-"}°C</small></div></div>
        <span class="pill-ok">LOKAL</span>
      </div>
      <div class="status-row">
        <div class="status-row-left"><span class="dot ${b.remote.online || s1m ? "dot-ok" : "dot-err"}"></span><div><strong>${esc(cfg1.node_label || "STB 1 • CasaOS")}</strong><small>${s1m ? `CPU ${s1m.cpu_percent}% • RAM ${s1m.ram.percent}% • ${s1m.temp_c ?? "-"}°C` : (b.remote.online ? "CasaOS online (pasang agen utk metrik penuh)" : "Offline / tidak terjangkau")}</small></div></div>
        <span class="${b.remote.online || s1m ? "pill-ok" : "pill-off"}">${b.remote.online || s1m ? "ONLINE" : "OFFLINE"}</span>
      </div>
    `;

    // STB 2 detailed card
    const s2Disks = (s2.disks || []).map((dk) => `<div class="kv-row"><span>${esc(dk.mount)}</span><strong>${fmtBytes(dk.used_bytes)} / ${fmtBytes(dk.total_bytes)} (${dk.percent}%)</strong></div>`).join("");
    $("#node-stb2-body").innerHTML = `
      <div class="node-kpis">
        <div class="node-kpi"><small>CPU</small><strong>${s2.cpu.percent}%</strong></div>
        <div class="node-kpi"><small>RAM</small><strong>${s2.ram.percent}%</strong></div>
        <div class="node-kpi"><small>ZRAM</small><strong>${s2.swap.percent}%</strong></div>
        <div class="node-kpi"><small>Suhu</small><strong>${s2.cpu.temp_c ?? "-"}°C</strong></div>
      </div>
      <div class="kv-table">
        <div class="kv-row"><span>RAM Tersedia</span><strong>${fmtBytes(s2.ram.available_bytes)}</strong></div>
        <div class="kv-row"><span>Tailscale IP</span><strong>${esc(maskIp(s2.system.tailscale_ip || "-"))}</strong></div>
        <div class="kv-row"><span>Uptime</span><strong>${esc(s2.uptime_human)}</strong></div>
        ${s2Disks}
      </div>
    `;

    // STB 1 detailed card
    const badge = $("#n1-status-badge");
    if (s1m) {
      badge.className = "pill-ok"; badge.textContent = "AGEN AKTIF";
      const dRows = (s1m.disks || []).map((dk) => {
        const extra = dk.mount === "/DATA" ? (dk.mounted ? ` [${dk.device}${dk.label ? " • " + dk.label : ""}${dk.has_nofail ? " • nofail" : " • TANPA nofail!"}]` : " [BELUM MOUNT!]") : "";
        return `<div class="kv-row"><span>${esc(dk.mount + extra)}</span><strong>${dk.mounted ? `${fmtBytes(dk.used_bytes)} / ${fmtBytes(dk.total_bytes)} (${dk.percent}%)` : "OFFLINE"}</strong></div>`;
      }).join("");
      const cRows = (s1m.containers || []).map((c) => `
        <div class="status-row">
          <div class="status-row-left">
            <span class="dot ${c.state === "running" ? "dot-ok" : "dot-err"}"></span>
            <div><strong>${esc(c.name)}</strong><small>${esc(c.mem_usage)} ${c.has_mem_limit ? "• limit OK" : "• ⚠️ tanpa mem_limit"}</small></div>
          </div>
          <div style="display:flex;gap:4px">
            <button class="btn btn-xs btn-ghost" data-s1-dk="${esc(c.name)}" data-act="restart">Restart</button>
          </div>
        </div>
      `).join("");
      $("#node-stb1-body").innerHTML = `
        <div class="node-kpis">
          <div class="node-kpi"><small>CPU</small><strong>${s1m.cpu_percent}%</strong></div>
          <div class="node-kpi"><small>RAM</small><strong>${s1m.ram.percent}%</strong></div>
          <div class="node-kpi"><small>ZRAM</small><strong>${s1m.swap.percent}%</strong></div>
          <div class="node-kpi"><small>Suhu</small><strong>${s1m.temp_c ?? "-"}°C</strong></div>
        </div>
        <div class="kv-table">
          <div class="kv-row"><span>RAM Tersedia</span><strong>${fmtBytes(s1m.ram.available_bytes)}</strong></div>
          <div class="kv-row"><span>Uptime</span><strong>${fmtDur(s1m.uptime_sec)}</strong></div>
          <div class="kv-row"><span>Watchdog STB 2</span><strong>${s1m.watchdog_stb2_active ? "Aktif" : "Mati"}</strong></div>
          ${dRows}
        </div>
        <div class="subhead">Container STB 1 (Konfirmasi ketik STB1)</div>
        ${cRows || '<p class="muted">Tidak ada container terbaca.</p>'}
        <div class="ts-btn-row">
          ${b.remote.active_url ? `<a class="btn btn-xs btn-primary" href="${esc(b.remote.active_url)}" target="_blank" rel="noopener">CasaOS :80</a>` : ""}
          ${b.services.n8n.url ? `<a class="btn btn-xs btn-ghost" href="${esc(b.services.n8n.url)}" target="_blank" rel="noopener">n8n :5678</a>` : ""}
          ${b.services.openwa.url ? `<a class="btn btn-xs btn-ghost" href="${esc(b.services.openwa.url)}" target="_blank" rel="noopener">OpenWA :2785</a>` : ""}
        </div>
      `;
      $("#node-stb1-body").querySelectorAll("[data-s1-dk]").forEach((btn) => btn.addEventListener("click", async () => {
        const name = btn.dataset.s1Dk;
        const conf = prompt(`PERINGATAN PRODUKSI: Ketik STB1 untuk ${btn.dataset.act} container '${name}' di STB 1:`);
        if (conf !== "STB1") { toast("Dibatalkan."); return; }
        try {
          await api("/api/nodes/stb1/docker", { method: "POST", body: { name, action: btn.dataset.act, confirm: "STB1" } });
          toast(`Container ${name} di-restart.`);
          setTimeout(() => loadNodes(false), 1200);
        } catch (e) { toast("Gagal: " + e.message, 4500); }
      }));
    } else {
      badge.className = b.remote.online ? "pill-warn" : "pill-off";
      badge.textContent = b.remote.online ? "PROBE ONLY" : "OFFLINE";
      $("#node-stb1-body").innerHTML = `
        <p class="muted">${esc(s1a.error || "Pasang stb1-metrics-agent.py di STB 1 agar CPU, RAM, ZRAM, /DATA (sdc1/DATAHDD) & Docker tampil penuh.")}</p>
        <div class="ts-btn-row">
          ${b.remote.active_url ? `<a class="btn btn-xs btn-primary" href="${esc(b.remote.active_url)}" target="_blank" rel="noopener">Buka CasaOS</a>` : ""}
          ${b.services.n8n.url ? `<a class="btn btn-xs btn-ghost" href="${esc(b.services.n8n.url)}" target="_blank" rel="noopener">Buka n8n</a>` : ""}
          ${b.services.openwa.url ? `<a class="btn btn-xs btn-ghost" href="${esc(b.services.openwa.url)}" target="_blank" rel="noopener">Buka OpenWA</a>` : ""}
        </div>
      `;
    }

    // EMPER LINK operational check box
    const n8 = b.services.n8n || {};
    const ow = b.services.openwa || {};
    const prow = (lbl, sub, res, link) => `
      <div class="status-row">
        <div class="status-row-left"><span class="dot ${res && res.online ? "dot-ok" : "dot-err"}"></span><div><strong>${esc(lbl)}</strong><small>${esc(maskIp(sub))}</small></div></div>
        <div style="display:flex;align-items:center;gap:5px">
          <span class="${res && res.online ? "pill-ok" : "pill-off"}">${res ? (res.online ? `HTTP ${res.code} • ${res.latency_ms}ms` : "OFFLINE") : "BELUM CEK"}</span>
          ${link ? `<a class="btn btn-xs btn-ghost" href="${esc(link)}" target="_blank" rel="noopener">Buka</a>` : ""}
        </div>
      </div>
    `;
    $("#emperlink-status-box").innerHTML = [
      prow("n8n /healthz", n8.url || "-", n8.health, n8.url),
      prow("OpenWA API (:2785)", ow.url || "-", ow.health, ow.url),
      n8.poll ? prow("Webhook Command Poll", n8.url + "/webhook/bigseller-command-poll", n8.poll, "") : "",
      cfg1.sheets_url ? `<a class="btn btn-sm btn-ghost" href="${esc(cfg1.sheets_url)}" target="_blank" rel="noopener">📊 Buka Spreadsheet DATA SN</a>` : "",
    ].join("");
  }

  function renderCasaBridge(c) {
    const row = (label, sub, ok, lat, linkUrl) => `
      <div class="status-row">
        <div class="status-row-left"><span class="dot ${ok ? "dot-ok" : "dot-err"}"></span><div><strong>${esc(label)}</strong><small>${esc(maskIp(sub))}</small></div></div>
        <div style="display:flex;align-items:center;gap:6px">
          <span class="${ok ? "pill-ok" : "pill-off"}">${ok ? `ONLINE ${lat}ms` : "OFFLINE"}</span>
          ${linkUrl ? `<a class="btn btn-xs btn-ghost" href="${esc(linkUrl)}" target="_blank" rel="noopener">Buka</a>` : ""}
        </div>
      </div>
    `;
    $("#casa-status-cards").innerHTML = [
      row(c.label || "CasaOS STB 1", c.remote.active_url || "Belum diset", c.remote.online, c.remote.primary.latency_ms, c.remote.active_url),
      row("CasaOS Lokal (STB 2 :80)", c.local.installed ? `Port :${c.local.port}` : "Belum terpasang lokal", c.local.online, c.local.latency_ms, c.local.installed ? `http://${location.hostname}:${c.local.port}` : ""),
      c.services.n8n.url ? row("n8n (/healthz)", c.services.n8n.url, c.services.n8n.health && c.services.n8n.health.online, (c.services.n8n.health && c.services.n8n.health.latency_ms) || 0, c.services.n8n.url) : "",
      c.services.openwa.url ? row("OpenWA API", c.services.openwa.url, c.services.openwa.health && c.services.openwa.health.online, (c.services.openwa.health && c.services.openwa.health.latency_ms) || 0, c.services.openwa.url) : "",
    ].join("");
  }

  async function loadCasaStatus(poll = false) {
    try { renderCasaBridge(await api(`/api/casaos/status?poll=${poll ? 1 : 0}`)); } catch {}
  }

  // Tailscale Panel
  async function loadTailscale() {
    try {
      const d = await api("/api/tailscale/status");
      state.tsData = d;
      renderTailscale(d);
    } catch (e) { toast("Tailscale error: " + e.message); }
  }

  function renderTailscale(d) {
    const badge = $("#ts-badge");
    if (!d.installed) { badge.textContent = "BELUM TERPASANG"; badge.className = "pill-off"; }
    else if (d.running) { badge.textContent = "AUTO-TERPASANG • ONLINE"; badge.className = "pill-ok"; }
    else { badge.textContent = d.backend_state || "OFFLINE"; badge.className = "pill-warn"; }

    $("#btn-ts-install").classList.toggle("hidden", !!d.installed);
    $("#ts-ip-val").textContent = d.ip ? maskIp(d.ip) : "Belum login";
    $("#ts-ver-val").textContent = d.version || "-";
    $("#ts-watchdog-chk").checked = !!d.watchdog_active;

    const authBox = $("#ts-auth-box");
    if (d.auth_url) {
      authBox.classList.remove("hidden");
      authBox.innerHTML = `Link login Tailscale: <a href="${esc(d.auth_url)}" target="_blank" rel="noopener" style="color:var(--accent-soft);font-weight:700">${esc(d.auth_url)}</a>`;
    } else if (d.error) {
      authBox.classList.remove("hidden");
      authBox.textContent = d.error;
    } else {
      authBox.classList.add("hidden");
    }

    const peers = d.peers || [];
    $("#ts-peer-count").textContent = `${peers.length} perangkat`;
    $("#ts-peers-list").innerHTML = peers.map((p) => `
      <div class="status-row">
        <div class="status-row-left">
          <span class="dot ${p.online ? "dot-ok" : "dot-muted"}"></span>
          <div><strong>${esc(p.hostname)}</strong><small>${esc(maskIp(p.ip || "-"))} • ${esc(p.os || "peer")} • ${p.online ? "Online" : "Offline"}</small></div>
        </div>
        <div style="display:flex;gap:5px">
          ${p.ip ? `<button class="btn btn-xs btn-ghost" data-ts-ping="${esc(p.ip)}">Ping</button>` : ""}
        </div>
      </div>
    `).join("") || `<p class="muted">Belum ada peer terhubung. Klik <strong>Sambung / Login</strong> untuk menautkan akun.</p>`;

    $("#ts-peers-list").querySelectorAll("[data-ts-ping]").forEach((btn) => btn.addEventListener("click", async () => {
      const box = $("#ts-ping-output");
      box.classList.remove("hidden");
      box.textContent = `Ping ${maskIp(btn.dataset.tsPing)}...`;
      const r = await api("/api/tailscale/action", { method: "POST", body: { action: "ping", target: btn.dataset.tsPing } });
      box.textContent = maskIp(r.output || "Selesai.");
    }));
  }

  // Script Hub
  async function loadScripts() {
    try {
      const d = await api("/api/scripts");
      state.scripts = d.scripts || [];
      renderScripts();
    } catch (e) { toast("Gagal memuat skrip: " + e.message); }
  }

  function renderScripts() {
    const f = state.scriptFilter;
    const list = state.scripts.filter((s) => f === "all" || s.category === f);
    $("#scripts-grid").innerHTML = list.map((s) => `
      <article class="store-card glass">
        <div class="store-top">
          <div class="store-ico">${s.risk === "read-only" ? "🔍" : "⚙️"}</div>
          <div class="store-meta">
            <h4>${esc(s.title)}</h4>
            <div class="store-cat">${esc(s.filename)}</div>
          </div>
          <span class="${s.risk === "read-only" ? "pill-ok" : "pill-warn"}">${s.risk === "read-only" ? "READ-ONLY" : "UBAH SISTEM"}</span>
        </div>
        <p class="store-desc">${esc(s.description)}</p>
        <div class="store-actions">
          <button class="btn btn-xs btn-ghost" data-sview="${esc(s.id)}">👁 Lihat</button>
          <button class="btn btn-xs ${s.risk === "read-only" ? "btn-primary" : "btn-warn"}" data-srun="${esc(s.id)}">▶ Jalan</button>
        </div>
      </article>
    `).join("");

    $$("[data-sview]").forEach((b) => b.addEventListener("click", async () => {
      const r = await api(`/api/scripts/view?id=${encodeURIComponent(b.dataset.sview)}`);
      openModal(`Isi Skrip: ${r.filename}`, `<pre class="log-pre">${esc(r.content)}</pre>`);
    }));
    $$("[data-srun]").forEach((b) => b.addEventListener("click", async () => {
      const s = state.scripts.find((x) => x.id === b.dataset.srun);
      if (!s) return;
      if (s.risk !== "read-only" && !confirm(`Skrip "${s.title}" akan MENGUBAH konfigurasi sistem. Lanjutkan?`)) return;
      const job = await api("/api/scripts/run", { method: "POST", body: { id: s.id } });
      watchJobModal(job, () => loadHealth());
    }));
  }

  // App Store
  async function loadApps() {
    try {
      const data = await api("/api/apps");
      state.apps = data.apps || [];
      renderApps();
      if (state.metrics) {
        const root = (state.metrics.disks || []).find((d) => d.mount === "/");
        const dataD = (state.metrics.disks || []).find((d) => d.mount === "/DATA");
        $("#store-disk-guard").innerHTML = `
          <span>💾 Disk OS <code>/</code> sisa: <strong>${root ? fmtBytes(root.avail_bytes) : "-"}</strong></span>
          <span>🗄️ HDD <code>/DATA</code>: <strong>${dataD ? "Ter-mount (sisa " + fmtBytes(dataD.avail_bytes) + ")" : "Belum ter-mount"}</strong></span>
          <span>🧠 RAM tersedia: <strong>${fmtBytes(state.metrics.ram.available_bytes)}</strong></span>
        `;
      }
    } catch (e) { toast("Gagal memuat App Store: " + e.message); }
  }

  function renderApps() {
    const q = ($("#store-search").value || "").toLowerCase().trim();
    const f = state.appFilter;
    const list = state.apps.filter((a) => {
      const okCat = f === "all" || a.category === f || (f === "Utilitas" && ["Utilitas", "Penyimpanan", "Monitoring", "Panel"].includes(a.category));
      const okQ = !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q) || a.category.toLowerCase().includes(q);
      return okCat && okQ;
    });
    $("#store-grid").innerHTML = list.map((a) => {
      const openUrl = a.open_url ? a.open_url.replace("{host}", location.hostname) : "";
      const cState = a.container ? ` (${a.container.state})` : "";
      return `
        <article class="store-card glass">
          <div class="store-top">
            <div class="store-ico">${ICONS[a.icon] || "📦"}</div>
            <div class="store-meta"><h4>${esc(a.name)}</h4><div class="store-cat">${esc(a.category)}${a.badge ? ` • ${esc(a.badge)}` : ""}</div></div>
            <span class="${a.installed ? "pill-ok" : "card-tag"}">${a.installed ? "TERPASANG" + esc(cState) : "Siap"}</span>
          </div>
          <p class="store-desc">${esc(a.description)}</p>
          <div class="store-reqs"><span>Disk ≥ ${a.min_disk_mb} MB</span><span>RAM ≥ ${a.min_ram_mb} MB</span>${a.needs_reboot ? "<span>Perlu reboot</span>" : ""}</div>
          <div class="store-actions">
            ${a.installed && openUrl ? `<a class="btn btn-xs btn-primary" href="${esc(openUrl)}" target="_blank" rel="noopener">Buka</a>` : ""}
            <button class="btn btn-xs ${a.installed ? "btn-ghost" : "btn-primary"}" data-install="${esc(a.id)}">${a.installed ? "Install Ulang" : "Install"}</button>
            ${a.installed ? `<button class="btn btn-xs btn-danger" data-uninstall="${esc(a.id)}">Hapus</button>` : ""}
            <button class="btn btn-xs btn-ghost" data-script="${esc(a.id)}">Lihat Skrip</button>
          </div>
        </article>
      `;
    }).join("");

    $$("[data-install]").forEach((b) => b.addEventListener("click", () => runAppJob(b.dataset.install, "install")));
    $$("[data-uninstall]").forEach((b) => b.addEventListener("click", () => runAppJob(b.dataset.uninstall, "uninstall")));
    $$("[data-script]").forEach((b) => b.addEventListener("click", () => {
      const app = state.apps.find((x) => x.id === b.dataset.script);
      if (!app) return;
      openModal(`Skrip Install: ${app.name}`, `<pre class="log-pre">${esc(app.install_script)}</pre>`, `<button class="btn btn-sm btn-primary" id="md-run-inst">Jalankan Install</button>`);
      $("#md-run-inst").onclick = () => { closeModal(); runAppJob(app.id, "install"); };
    }));
  }

  async function runAppJob(appId, action) {
    const app = state.apps.find((x) => x.id === appId);
    if (!confirm(`Yakin ingin ${action === "install" ? "memasang" : "menghapus"} ${app ? app.name : appId}?`)) return;
    try {
      const job = await api(`/api/apps/${action}`, { method: "POST", body: { id: appId } });
      watchJobModal(job, () => { loadApps(); loadDocker(true); });
    } catch (e) { toast("Tidak bisa memulai: " + e.message, 4500); }
  }

  // Docker Lokal
  async function loadDocker(force = false) {
    try {
      const d = await api(`/api/docker/containers?refresh=${force ? 1 : 0}`);
      if (!d.available) {
        const msg = `<p class="muted">Docker belum terpasang di STB ini. Pasang lewat <strong>App Store → Docker Engine</strong>.</p>`;
        $("#home-docker-list").innerHTML = msg; $("#docker-list").innerHTML = msg; return;
      }
      const list = d.containers || [];
      if (!list.length) {
        const msg = `<p class="muted">Belum ada container Docker lokal.</p>`;
        $("#home-docker-list").innerHTML = msg; $("#docker-list").innerHTML = msg; return;
      }
      $("#home-docker-list").innerHTML = list.map((c) => `
        <div class="status-row">
          <div class="status-row-left"><span class="dot ${c.state === "running" ? "dot-ok" : "dot-err"}"></span><div><strong>${esc(c.name)}</strong><small>${esc(c.status)} • RAM ${esc(c.mem_usage)}</small></div></div>
          <span class="${c.state === "running" ? "pill-ok" : "pill-off"}">${esc(c.state.toUpperCase())}</span>
        </div>
      `).join("");
      $("#docker-list").innerHTML = list.map((c) => `
        <article class="docker-card glass">
          <div class="card-head"><strong>${esc(c.name)}</strong><span class="${c.state === "running" ? "pill-ok" : "pill-off"}">${esc(c.state)}</span></div>
          <small class="muted">${esc(c.image)}</small>
          <div class="kv-table"><div class="kv-row"><span>Status</span><strong>${esc(c.status)}</strong></div><div class="kv-row"><span>CPU / RAM</span><strong>${esc(c.cpu)} / ${esc(c.mem_usage)}</strong></div></div>
          <div class="store-actions">
            <button class="btn btn-xs btn-primary" data-dk="${esc(c.name)}" data-act="start">Start</button>
            <button class="btn btn-xs btn-ghost" data-dk="${esc(c.name)}" data-act="restart">Restart</button>
            <button class="btn btn-xs btn-danger" data-dk="${esc(c.name)}" data-act="stop">Stop</button>
            <button class="btn btn-xs btn-ghost" data-dk="${esc(c.name)}" data-act="logs">Log</button>
          </div>
        </article>
      `).join("");
      $$("[data-dk]").forEach((btn) => btn.addEventListener("click", async () => {
        if (btn.dataset.act === "logs") {
          const r = await api("/api/docker/action", { method: "POST", body: { name: btn.dataset.dk, action: "logs" } });
          openModal(`Log: ${btn.dataset.dk}`, `<pre class="log-pre">${esc(r.output)}</pre>`);
        } else {
          toast(`${btn.dataset.act} ${btn.dataset.dk}...`);
          await api("/api/docker/action", { method: "POST", body: { name: btn.dataset.dk, action: btn.dataset.act } });
          setTimeout(() => loadDocker(true), 800);
        }
      }));
    } catch (e) { toast("Docker error: " + e.message); }
  }

  // Terminal PTY + Offline Fallback
  function initTerminal(forceReconnect = false) {
    const useXterm = typeof window.Terminal === "function" && state.termMode !== "rest";
    if (!useXterm) {
      $("#xterm-container").classList.add("hidden");
      $("#fallback-term").classList.remove("hidden");
      $("#term-status").textContent = "Mode Kompatibel Offline (REST Bash)";
      return;
    }
    $("#fallback-term").classList.add("hidden");
    $("#xterm-container").classList.remove("hidden");
    if (!state.term) {
      state.term = new window.Terminal({
        cursorBlink: true, fontSize: window.innerWidth < 780 ? 12 : 14,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        theme: { background: "#07050d", foreground: "#efe9fe", cursor: accentHex(), selectionBackground: "rgba(168,85,247,0.38)" },
      });
      if (window.FitAddon && window.FitAddon.FitAddon) {
        state.fitAddon = new window.FitAddon.FitAddon();
        state.term.loadAddon(state.fitAddon);
      }
      state.term.open($("#xterm-container"));
      state.term.onData((data) => { if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(data); });
      window.addEventListener("resize", sendTermSize);
    }
    if (forceReconnect && state.ws) { try { state.ws.close(); } catch {} state.ws = null; }
    if (!state.ws || state.ws.readyState > WebSocket.OPEN) connectWsTerminal();
    else sendTermSize();
  }

  function sendTermSize() {
    if (!state.term || !state.fitAddon) return;
    try {
      state.fitAddon.fit();
      if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send("\x00RESIZE:" + JSON.stringify({ cols: state.term.cols, rows: state.term.rows }));
      }
    } catch {}
  }

  function connectWsTerminal() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/ws/terminal`);
    ws.binaryType = "arraybuffer";
    state.ws = ws;
    $("#term-status").textContent = "Menghubungkan PTY WebSocket...";
    const decoder = new TextDecoder("utf-8");
    ws.onopen = () => { $("#term-status").textContent = "🟢 Terhubung (Interactive PTY Linux)"; setTimeout(sendTermSize, 120); state.term.focus(); };
    ws.onmessage = (ev) => state.term.write(ev.data instanceof ArrayBuffer ? decoder.decode(ev.data, { stream: true }) : ev.data);
    ws.onclose = () => { $("#term-status").textContent = "Terputus. Klik Sambung Ulang."; };
    ws.onerror = () => { state.termMode = "rest"; initTerminal(); };
  }

  async function runFallbackCmd(cmd) {
    const out = $("#fb-output");
    out.textContent += `\n${$("#fb-prompt").textContent} ${cmd}\n`;
    try {
      const r = await api("/api/terminal/exec", { method: "POST", body: { cmd, cwd: state.fbCwd } });
      state.fbCwd = r.cwd || state.fbCwd;
      $("#fb-prompt").textContent = `root:${state.fbCwd}#`;
      out.textContent += r.output || "";
    } catch (e) { out.textContent += `ERR: ${e.message}\n`; }
    out.scrollTop = out.scrollHeight;
  }

  // Files & Backups
  async function loadFiles(path = "") {
    state.currentPath = path;
    try {
      const d = await api(`/api/files/list?path=${encodeURIComponent(path)}`);
      $("#files-root-info").textContent = `Root aktif: ${d.root} ${d.mounted_data ? "(HDD /DATA ter-mount)" : "(Folder lokal Geoferdzx)"}`;
      const parts = (d.current || "").split("/").filter(Boolean);
      let acc = "";
      $("#files-breadcrumb").innerHTML = `<button class="bc-btn" data-path="">🏠 Root</button>` +
        parts.map((p) => { acc = acc ? `${acc}/${p}` : p; return `<span>/</span><button class="bc-btn" data-path="${esc(acc)}">${esc(p)}</button>`; }).join("");
      $("#files-breadcrumb").querySelectorAll(".bc-btn").forEach((b) => b.addEventListener("click", () => loadFiles(b.dataset.path)));
      $("#files-list").innerHTML = (d.entries || []).map((e) => `
        <div class="file-row">
          <div class="file-row-name" ${e.is_dir ? `data-open-dir="${esc(e.rel)}"` : ""}><span>${e.is_dir ? "📁" : (e.protected ? "🔒" : "📄")}</span><span>${esc(e.name)}</span></div>
          <span class="file-row-meta">${e.is_dir ? "Folder" : fmtBytes(e.size_bytes)}</span>
          <div style="display:flex;gap:4px">
            ${!e.is_dir && !e.protected ? `<a class="btn btn-xs btn-ghost" href="/api/files/download?path=${encodeURIComponent(e.rel)}">Unduh</a>` : ""}
            <button class="btn btn-xs btn-danger" data-rm="${esc(e.rel)}">Hapus</button>
          </div>
        </div>
      `).join("") || `<p class="muted">Folder kosong.</p>`;
      $("#files-list").querySelectorAll("[data-open-dir]").forEach((el) => el.addEventListener("click", () => loadFiles(el.dataset.openDir)));
      $("#files-list").querySelectorAll("[data-rm]").forEach((el) => el.addEventListener("click", async () => {
        if (!confirm(`Hapus ${el.dataset.rm}?`)) return;
        await api("/api/files/delete", { method: "POST", body: { path: el.dataset.rm } });
        loadFiles(state.currentPath);
      }));
    } catch (e) { toast("Files error: " + e.message); }
  }

  async function loadBackups() {
    try {
      const d = await api("/api/backup/list");
      $("#backups-list").innerHTML = (d.backups || []).map((b) => `
        <div class="file-row">
          <div class="file-row-name"><span>🗜️</span><span>${esc(b.name)}</span></div>
          <span class="file-row-meta">${fmtBytes(b.size_bytes)} • ${esc(b.mtime_wib)}</span>
          <a class="btn btn-xs btn-primary" href="/api/files/download?path=${encodeURIComponent(b.rel)}">Unduh</a>
        </div>
      `).join("") || `<p class="muted">Belum ada backup. Klik Backup 1-Klik.</p>`;
    } catch {}
  }

  // Alerts
  async function loadAlerts(checkPopup = false) {
    try {
      const d = await api("/api/alerts");
      state.alertsData = d;
      const unread = d.unread_count || 0;
      const badge = $("#alert-badge");
      badge.textContent = unread;
      badge.classList.toggle("hidden", unread <= 0);
      const first = (d.events || []).find((e) => e.unread);
      const banner = $("#downtime-banner");
      if (first) {
        $("#dt-banner-title").textContent = first.title;
        $("#dt-banner-msg").textContent = `Mati: ${first.off_at_wib} • Hidup: ${first.on_at_wib} • Durasi: ${first.duration_human}`;
        banner.classList.remove("hidden");
        if (checkPopup && unread > state.lastUnreadSeen && state.settings?.alerts?.browser_notify && "Notification" in window && Notification.permission === "granted") {
          new Notification(first.title, { body: first.message, icon: "/icon.svg" });
        }
      } else banner.classList.add("hidden");
      state.lastUnreadSeen = unread;
      const hb = d.heartbeat || {};
      $("#hb-status-chip").textContent = d.ntp_waiting ? "⏳ Menunggu NTP..." : `Heartbeat: ${hb.last_wib || "-"}`;
      $("#alerts-list").innerHTML = (d.events || []).map((ev) => `
        <div class="alert-item ${esc(ev.severity || "info")}">
          <div class="alert-item-head"><strong>${ev.unread ? "● " : ""}${esc(ev.title)}</strong><span class="card-tag">${esc(ev.duration_human)}</span></div>
          <pre>${esc(ev.message)}</pre>
          <div class="alert-meta"><span>Mati: ${esc(ev.off_at_wib)}</span><span>Hidup: ${esc(ev.on_at_wib)}</span>${ev.notified_via && ev.notified_via.length ? `<span>Via: ${esc(ev.notified_via.join(", "))}</span>` : ""}</div>
        </div>
      `).join("") || `<p class="muted">Belum ada catatan STB mati / offline.</p>`;
    } catch {}
  }

  // Wallpapers + Client-side Auto-Compress (saves flashdisk space on STB 2!)
  async function loadWallpapers() {
    try {
      const d = await api("/api/wallpapers");
      const act = d.active || {};
      $("#wp-blur-range").value = act.blur ?? 6; $("#wp-blur-val").textContent = `${act.blur ?? 6}px`;
      $("#wp-dim-range").value = act.dim ?? 24; $("#wp-dim-val").textContent = `${act.dim ?? 24}%`;
      $("#wp-op-range").value = act.card_opacity ?? 72; $("#wp-op-val").textContent = `${act.card_opacity ?? 72}%`;
      applyAccent(d.accent_theme || "purple");

      const tile = (name, mode, url, del) => `
        <div class="wp-card ${act.mode === mode && act.value === name ? "active" : ""}" data-wp-mode="${mode}" data-wp-val="${esc(name)}">
          <img src="${esc(url)}" alt="${esc(name)}" loading="lazy" />
          <div class="wp-label">${esc(name.replace(/\.svg$/i, "").replace(/-/g, " "))}</div>
          ${del ? `<button class="wp-del" data-wp-del="${esc(name)}">Hapus</button>` : ""}
        </div>
      `;
      $("#wp-presets-grid").innerHTML = (d.presets || []).map((n) => tile(n, "preset", `/wallpapers/${n}`, false)).join("");
      $("#wp-uploads-grid").innerHTML = (d.uploads || []).map((n) => tile(n, "upload", `/user-wallpapers/${n}`, true)).join("") || `<p class="muted">Belum ada wallpaper upload.</p>`;

      $$("[data-wp-mode]").forEach((card) => card.addEventListener("click", async () => {
        const r = await api("/api/settings", { method: "POST", body: { wallpaper: { mode: card.dataset.wpMode, value: card.dataset.wpVal } } });
        state.settings = r.settings;
        applyWallpaper(state.settings.wallpaper);
        loadWallpapers();
        toast("Wallpaper diganti di semua layar.");
      }));
      $$("[data-wp-del]").forEach((btn) => btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        await api(`/api/wallpapers/${encodeURIComponent(btn.dataset.wpDel)}`, { method: "DELETE" });
        loadWallpapers();
        toast("Wallpaper dihapus.");
      }));
    } catch (e) { toast("Wallpaper error: " + e.message); }
  }

  function compressImageToDataUrl(file, maxW = 1600, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("File bukan gambar valid."));
        img.onload = () => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const cw = Math.max(1, Math.round(img.width * scale));
          const ch = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = cw; canvas.height = ch;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, cw, ch);
          let out = canvas.toDataURL("image/webp", quality);
          let ext = ".webp";
          if (!out.startsWith("data:image/webp")) { out = canvas.toDataURL("image/jpeg", quality); ext = ".jpg"; }
          const stem = file.name.replace(/\.[^.]+$/, "");
          resolve({ filename: stem + ext, dataUrl: out });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function fillSettingsForms() {
    const s = state.settings;
    if (!s) return;
    $("#set-os-label").value = s.os_label || "Geoferdzx OS";
    $("#set-device-name").value = s.device_name || "";
    $("#set-eco-mode").checked = s.eco_mode !== false;
    $("#set-priv-mode").checked = s.privacy_mode !== false;
    $("#set-priv-lan").checked = s.privacy_mask_lan !== false;
    $("#set-priv-hide").value = s.privacy_auto_hide_sec ?? 30;
    $("#set-gh-repo").value = s.github_repo || "https://github.com/godenmas7/geoferdxcos";

    $("#casa-label").value = s.casaos.label || "";
    $("#casa-url").value = s.casaos.url || "";
    $("#casa-lan").value = s.casaos.lan_fallback_url || "";
    $("#casa-n8n").value = s.casaos.n8n_url || "";
    $("#casa-openwa").value = s.casaos.openwa_url || "";
    $("#casa-monitor-peer").checked = !!s.casaos.monitor_peer_downtime;

    const ag = s.stb1_agent || {};
    $("#ag-enabled").checked = ag.enabled !== false;
    $("#ag-url").value = ag.url || "";
    $("#ag-token").placeholder = ag.token_set ? "Sudah tersimpan (kosongkan jika tetap)" : "Token Bearer agen STB 1";
    $("#ag-sheets").value = ag.sheets_url || "";

    const al = s.alerts || {};
    $("#al-interval").value = al.heartbeat_interval_sec || 30;
    $("#al-min-down").value = al.min_downtime_sec || 60;
    $("#al-browser").checked = !!al.browser_notify;
    $("#al-openwa-en").checked = !!al.openwa_enabled;
    $("#al-openwa-url").value = al.openwa_url || "";
    $("#al-openwa-chat").value = al.openwa_chat_id || "";
    $("#al-openwa-key").placeholder = al.openwa_api_key_set ? "Sudah tersimpan (kosongkan jika tetap)" : "API Key opsional";
    $("#al-tg-en").checked = !!al.telegram_enabled;
    $("#al-tg-token").placeholder = al.telegram_bot_token_set ? "Sudah tersimpan (kosongkan jika tetap)" : "Bot Token";
    $("#al-tg-chat").value = al.telegram_chat_id || "";
    $("#al-wh-en").checked = !!al.webhook_enabled;
    $("#al-wh-url").value = al.webhook_url || "";
  }

  // Global Pill Search on Home
  function setupHomeSearch() {
    const inp = $("#home-search");
    const box = $("#home-search-results");
    inp.addEventListener("input", () => {
      const q = inp.value.toLowerCase().trim();
      if (!q) { box.classList.add("hidden"); return; }
      const hits = [];
      SEARCH_ROUTES.filter((r) => r.label.toLowerCase().includes(q)).forEach((r) => hits.push({ label: r.label, type: r.type, run: () => switchView(r.view) }));
      (state.apps || []).filter((a) => a.name.toLowerCase().includes(q)).forEach((a) => hits.push({ label: a.name, type: "App", run: () => { switchView("store"); $("#store-search").value = a.name; renderApps(); } }));
      (state.scripts || []).filter((s) => s.title.toLowerCase().includes(q) || s.filename.toLowerCase().includes(q)).forEach((s) => hits.push({ label: s.title, type: "Skrip", run: () => switchView("scripts") }));
      box.innerHTML = hits.slice(0, 8).map((h, i) => `<button class="search-item" data-hi="${i}"><span>${esc(h.label)}</span><span class="card-tag">${esc(h.type)}</span></button>`).join("") || `<div class="muted" style="padding:8px">Tidak ditemukan.</div>`;
      box.classList.remove("hidden");
      box.querySelectorAll("[data-hi]").forEach((btn) => btn.onclick = () => { hits[Number(btn.dataset.hi)].run(); box.classList.add("hidden"); inp.value = ""; });
    });
    document.addEventListener("click", (e) => { if (!e.target.closest(".hero-search-wrap")) box.classList.add("hidden"); });
  }

  function showLogin() {
    clearInterval(state.pollTimer);
    clearInterval(state.alertTimer);
    $("#os-shell").classList.add("hidden");
    $("#login-screen").classList.remove("hidden");
  }

  async function bootAuthenticated() {
    $("#login-screen").classList.add("hidden");
    $("#os-shell").classList.remove("hidden");

    state.settings = await api("/api/settings");
    $("#os-brand").textContent = state.settings.os_label || "Geoferdzx OS";
    $("#hero-os-name").textContent = state.settings.os_label || "Geoferdzx OS";
    $("#device-sub").textContent = state.settings.device_name || "STB 2";
    state.privacyOn = state.settings.privacy_mode !== false;

    applyWallpaper(state.settings.wallpaper);
    applyAccent(state.settings.accent_theme || "purple");
    applyEcoMode(state.settings.eco_mode !== false);
    renderShortcuts();
    fillSettingsForms();
    updatePrivacyUI();

    renderMetrics(await api("/api/metrics"));
    loadHealth();
    loadNodes(false);
    loadDocker(false);
    loadAlerts(true);
    api("/api/apps").then((d) => { state.apps = d.apps || []; }).catch(() => {});
    api("/api/scripts").then((d) => { state.scripts = d.scripts || []; }).catch(() => {});
    startPollers();
  }

  function bindEvents() {
    setupHomeSearch();
    $("#login-form").addEventListener("submit", async (e) => {
      e.preventDefault(); $("#login-error").classList.add("hidden");
      try {
        const r = await api("/api/auth/login", { method: "POST", body: { username: $("#login-user").value, password: $("#login-pass").value } });
        $("#chip-default-pw").classList.toggle("hidden", !!r.default_password_changed);
        $("#login-pass").value = "";
        await bootAuthenticated();
      } catch (err) { $("#login-error").textContent = err.message; $("#login-error").classList.remove("hidden"); }
    });
    $("#btn-logout").addEventListener("click", async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); showLogin(); });

    $$("[data-view]").forEach((el) => el.addEventListener("click", () => switchView(el.dataset.view)));
    $("#btn-mobile-more").addEventListener("click", () => $("#mobile-drawer").classList.remove("hidden"));
    $("#btn-drawer-close").addEventListener("click", () => $("#mobile-drawer").classList.add("hidden"));
    $("#mobile-drawer").addEventListener("click", (e) => { if (e.target.id === "mobile-drawer") e.currentTarget.classList.add("hidden"); });

    // Privacy Eye + Ambient TV + Eco Leaf
    $("#btn-privacy-toggle").addEventListener("click", togglePrivacyReveal);
    $("#btn-ts-eye").addEventListener("click", togglePrivacyReveal);
    $("#btn-ts-copy").addEventListener("click", () => state.tsData && state.tsData.ip ? copyText(state.tsData.ip, "IP Tailscale disalin!") : toast("Belum ada IP."));

    const openAmbient = () => { state.ambientOpen = true; updateAmbientView(); $("#ambient-screen").classList.remove("hidden"); $("#mobile-drawer").classList.add("hidden"); };
    const closeAmbient = () => { state.ambientOpen = false; $("#ambient-screen").classList.add("hidden"); };
    $("#btn-ambient").addEventListener("click", openAmbient);
    $("#btn-mobile-ambient").addEventListener("click", openAmbient);
    $("#btn-ambient-exit").addEventListener("click", closeAmbient);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.ambientOpen) closeAmbient(); });

    $("#btn-eco-toggle").addEventListener("click", async () => {
      const next = !(state.settings && state.settings.eco_mode !== false);
      const r = await api("/api/settings", { method: "POST", body: { eco_mode: next } });
      state.settings = r.settings;
      applyEcoMode(r.settings.eco_mode);
      startPollers();
      toast(r.settings.eco_mode ? "Mode Hemat RAM AKTIF." : "Mode Hemat RAM OFF (blur kartu penuh).");
    });

    $("#modal-close").addEventListener("click", closeModal);
    $("#modal-backdrop").addEventListener("click", (e) => { if (e.target.id === "modal-backdrop") closeModal(); });

    // Home / Multi-STB / Health / CasaOS buttons
    $("#btn-refresh-health-home").addEventListener("click", () => { loadHealth(); loadNodes(false); toast("Mengecek kesehatan sistem..."); });
    $("#btn-refresh-nodes").addEventListener("click", () => { loadNodes(false); toast("Memperbarui status 2 STB..."); });
    $("#btn-check-emperlink").addEventListener("click", () => { loadNodes(true); toast("Cek n8n, OpenWA & command poll..."); });
    $("#btn-poll-check").addEventListener("click", () => { loadNodes(true); toast("Cek /webhook/bigseller-command-poll..."); });
    $("#btn-refresh-casa").addEventListener("click", () => { loadCasaStatus(true); toast("Cek Bridge CasaOS..."); });

    $("#btn-show-agent-guide").addEventListener("click", () => {
      const cmd = `# Jalankan di SSH STB 1 (bind hanya ke Tailscale 100.112.247.3, TANPA Docker baru!)
mkdir -p /opt/geoferdzx-agent
# Salin scripts/stb1-metrics-agent.py ke /opt/geoferdzx-agent/stb1-metrics-agent.py
# Buat token acak (simpan ke kolom Token Bearer di Geoferdzx STB 2):
TOKEN=$(python3 -c 'import os; print(os.urandom(20).hex())')
echo "TOKEN_STB1=$TOKEN"

cat > /etc/systemd/system/geoferdzx-agent.service <<EOF
[Unit]
Description=Geoferdzx Lightweight Metrics Agent (STB 1)
After=network-online.target tailscaled.service

[Service]
Environment=GEOFERDZX_AGENT_BIND=100.112.247.3
Environment=GEOFERDZX_AGENT_PORT=8810
Environment=GEOFERDZX_AGENT_TOKEN=$TOKEN
Environment=MALLOC_ARENA_MAX=1
ExecStart=/usr/bin/python3 -S -B /opt/geoferdzx-agent/stb1-metrics-agent.py
Restart=always
RestartSec=5
MemoryMax=96M

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload && systemctl enable --now geoferdzx-agent`;
      openModal("Panduan Pasang Agen STB 1 (Tanpa Docker)", `<p class="muted">Skrip tersedia di <code>scripts/stb1-metrics-agent.py</code>. Hanya mendengarkan di IP Tailscale <code>100.112.247.3:8810</code> + wajib token Bearer.</p><pre class="log-pre">${esc(cmd)}</pre>`, `<button class="btn btn-sm btn-primary" id="md-copy-ag">Salin Perintah</button>`);
      $("#md-copy-ag").onclick = () => copyText(cmd, "Perintah disalin!");
    });

    $("#stb1-agent-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await api("/api/settings", {
        method: "POST",
        body: {
          stb1_agent: {
            enabled: $("#ag-enabled").checked,
            url: $("#ag-url").value.trim(),
            token: $("#ag-token").value.trim() || "__KEEP__",
            sheets_url: $("#ag-sheets").value.trim(),
          },
        },
      });
      state.settings = r.settings; $("#ag-token").value = "";
      fillSettingsForms(); loadNodes(false);
      toast("Konfigurasi Agen STB 1 disimpan.");
    });

    // Tailscale actions
    $("#btn-ts-refresh").addEventListener("click", () => { loadTailscale(); toast("Memperbarui status Tailscale..."); });
    $("#btn-ts-install").addEventListener("click", async () => {
      const job = await api("/api/tailscale/action", { method: "POST", body: { action: "install" } });
      watchJobModal(job, () => loadTailscale());
    });
    $("#btn-ts-up").addEventListener("click", async () => {
      toast("Menjalankan tailscale up...");
      try {
        const r = await api("/api/tailscale/action", { method: "POST", body: { action: "up" } });
        if (r.auth_url) {
          const box = $("#ts-auth-box"); box.classList.remove("hidden");
          box.innerHTML = `Klik untuk login: <a href="${esc(r.auth_url)}" target="_blank" rel="noopener" style="color:var(--accent-soft);font-weight:700">${esc(r.auth_url)}</a>`;
        } else toast(r.message || r.output || "Selesai.");
        loadTailscale();
      } catch (e) { toast("Error: " + e.message); }
    });
    $("#btn-ts-authkey").addEventListener("click", () => {
      const key = prompt("Tempel Tailscale Auth Key (tskey-auth-...) — tidak disimpan di disk Geoferdzx:");
      if (!key) return;
      api("/api/tailscale/action", { method: "POST", body: { action: "authkey", authkey: key.trim() } })
        .then((r) => { toast(r.output || "Auth Key berhasil!"); loadTailscale(); })
        .catch((e) => toast("Gagal: " + e.message, 4500));
    });
    $("#btn-ts-restart").addEventListener("click", () => api("/api/tailscale/action", { method: "POST", body: { action: "restart" } }).then((r) => { toast(r.output); setTimeout(loadTailscale, 1500); }));
    $("#btn-ts-down").addEventListener("click", () => api("/api/tailscale/action", { method: "POST", body: { action: "down" } }).then((r) => { toast(r.output); loadTailscale(); }));
    $("#btn-ts-logout").addEventListener("click", () => {
      if (!confirm("Yakin logout STB 2 dari akun Tailscale?")) return;
      api("/api/tailscale/action", { method: "POST", body: { action: "logout" } }).then((r) => { toast(r.output); loadTailscale(); });
    });
    $("#ts-watchdog-chk").addEventListener("change", (e) => {
      const act = e.target.checked ? "watchdog_on" : "watchdog_off";
      api("/api/tailscale/action", { method: "POST", body: { action: act } })
        .then((r) => { toast(r.output || "Watchdog diperbarui."); loadHealth(); })
        .catch((err) => { e.target.checked = !e.target.checked; toast("Gagal: " + err.message); });
    });

    // Filters (App Store & Script Hub)
    $$("#script-filters .fp-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#script-filters .fp-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active"); state.scriptFilter = b.dataset.sf; renderScripts();
    }));
    $$("#store-filters .fp-btn").forEach((b) => b.addEventListener("click", () => {
      $$("#store-filters .fp-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active"); state.appFilter = b.dataset.af; renderApps();
    }));

    // Wallpaper upload WITH auto-compress!
    $("#wp-upload-input").addEventListener("change", async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        toast("Mengompres & mengunggah wallpaper...");
        const { filename, dataUrl } = await compressImageToDataUrl(f, 1600, 0.82);
        const r = await api("/api/wallpapers/upload", { method: "POST", body: { filename, data_url: dataUrl } });
        state.settings.wallpaper = r.wallpaper;
        applyWallpaper(r.wallpaper);
        loadWallpapers();
        toast(`Wallpaper terpasang (${fmtBytes(r.size_bytes)})!`);
      } catch (err) { toast("Upload gagal: " + err.message, 4500); }
      e.target.value = "";
    });

    $("#wp-blur-range").addEventListener("input", (e) => { $("#wp-blur-val").textContent = `${e.target.value}px`; document.documentElement.style.setProperty("--wp-blur", `${e.target.value}px`); });
    $("#wp-dim-range").addEventListener("input", (e) => { $("#wp-dim-val").textContent = `${e.target.value}%`; document.documentElement.style.setProperty("--wp-dim", String(Number(e.target.value) / 100)); });
    $("#wp-op-range").addEventListener("input", (e) => { $("#wp-op-val").textContent = `${e.target.value}%`; document.documentElement.style.setProperty("--card-alpha", String(Number(e.target.value) / 100)); });
    $("#btn-wp-save-fx").addEventListener("click", async () => {
      const r = await api("/api/settings", { method: "POST", body: { wallpaper: { blur: Number($("#wp-blur-range").value), dim: Number($("#wp-dim-range").value), card_opacity: Number($("#wp-op-range").value) } } });
      state.settings = r.settings;
      toast("Efek kaca & latar disimpan.");
    });
    $$("#accent-grid .accent-chip").forEach((b) => b.addEventListener("click", async () => {
      const r = await api("/api/settings", { method: "POST", body: { accent_theme: b.dataset.accent } });
      state.settings = r.settings;
      applyAccent(r.settings.accent_theme);
      if (state.metrics) renderMetrics(state.metrics);
      toast(`Warna aksen: ${b.textContent.trim()}`);
    }));

    // Alerts, Shortcuts, CasaOS, Docker, Files, Terminal, Settings
    $("#btn-banner-read").addEventListener("click", async () => { await api("/api/alerts/read-all", { method: "POST" }); loadAlerts(); });
    $("#btn-alerts-read").addEventListener("click", async () => { await api("/api/alerts/read-all", { method: "POST" }); loadAlerts(); toast("Ditandai dibaca."); });
    $("#btn-alerts-clear").addEventListener("click", async () => { if (!confirm("Hapus log downtime?")) return; await api("/api/alerts/clear", { method: "DELETE" }); loadAlerts(); });
    $("#btn-alerts-test").addEventListener("click", async () => {
      $("#al-test-result").textContent = "Mengirim tes...";
      const r = await api("/api/alerts/test", { method: "POST" });
      $("#al-test-result").textContent = r.sent && r.sent.length ? `Hasil: ${r.sent.join(", ")}` : "Tidak ada kanal eksternal aktif.";
    });

    $("#btn-refresh-docker").addEventListener("click", () => loadDocker(true));
    $("#btn-refresh-apps").addEventListener("click", loadApps);
    $("#store-search").addEventListener("input", renderApps);
    $("#btn-refresh-ports").addEventListener("click", loadPorts);
    $("#btn-refresh-backups").addEventListener("click", loadBackups);

    $("#btn-add-shortcut").addEventListener("click", () => {
      openModal("Tambah Pintasan Aplikasi", `<form id="sc-form" class="form-stack">
        <label class="field"><span>Nama Pintasan</span><input id="sc-name" required placeholder="EMPER LINK AI" /></label>
        <label class="field"><span>URL Tujuan</span><input id="sc-url" type="url" required placeholder="http://100.112.247.3:5678" /></label>
        <label class="field"><span>Ikon</span><select id="sc-icon"><option value="globe">🌐 Web</option><option value="grid">🧩 CasaOS</option><option value="workflow">🔀 n8n</option><option value="message">💬 WA</option><option value="server">🖥️ Server</option></select></label>
        <button type="submit" class="btn btn-primary">Simpan</button></form>`);
      $("#sc-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const next = [...((state.settings && state.settings.shortcuts) || []), { name: $("#sc-name").value.trim(), url: $("#sc-url").value.trim(), icon: $("#sc-icon").value, color: "#8b5cf6" }];
        const r = await api("/api/settings", { method: "POST", body: { shortcuts: next } });
        state.settings = r.settings; renderShortcuts(); closeModal(); toast("Pintasan ditambahkan.");
      };
    });

    $("#casa-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await api("/api/settings", { method: "POST", body: { casaos: { label: $("#casa-label").value.trim(), url: $("#casa-url").value.trim(), lan_fallback_url: $("#casa-lan").value.trim(), n8n_url: $("#casa-n8n").value.trim(), openwa_url: $("#casa-openwa").value.trim(), monitor_peer_downtime: $("#casa-monitor-peer").checked } } });
      state.settings = r.settings; loadNodes(false); toast("Bridge CasaOS disimpan.");
    });

    $("#alerts-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const wantBrowser = $("#al-browser").checked;
      if (wantBrowser && "Notification" in window && Notification.permission === "default") await Notification.requestPermission().catch(() => {});
      const r = await api("/api/settings", { method: "POST", body: { alerts: {
        heartbeat_interval_sec: Number($("#al-interval").value || 30), min_downtime_sec: Number($("#al-min-down").value || 60), browser_notify: wantBrowser,
        openwa_enabled: $("#al-openwa-en").checked, openwa_url: $("#al-openwa-url").value.trim(), openwa_chat_id: $("#al-openwa-chat").value.trim(), openwa_api_key: $("#al-openwa-key").value.trim() || "__KEEP__",
        telegram_enabled: $("#al-tg-en").checked, telegram_bot_token: $("#al-tg-token").value.trim() || "__KEEP__", telegram_chat_id: $("#al-tg-chat").value.trim(),
        webhook_enabled: $("#al-wh-en").checked, webhook_url: $("#al-wh-url").value.trim(),
      } } });
      state.settings = r.settings; $("#al-openwa-key").value = ""; $("#al-tg-token").value = ""; fillSettingsForms(); toast("Notifikasi disimpan.");
    });

    $("#btn-term-mode").addEventListener("click", () => { state.termMode = state.termMode === "rest" ? "auto" : "rest"; $("#btn-term-mode").textContent = state.termMode === "rest" ? "Mode: Offline REST" : "Mode: Auto PTY"; initTerminal(true); });
    $("#btn-term-reconnect").addEventListener("click", () => initTerminal(true));
    $("#btn-term-clear").addEventListener("click", () => { if (state.term && state.termMode !== "rest") state.term.clear(); else $("#fb-output").textContent = ""; });
    $("#fb-form").addEventListener("submit", (e) => { e.preventDefault(); const cmd = $("#fb-input").value; if (cmd.trim()) { state.fbHistory.unshift(cmd); state.fbHistIdx = -1; } $("#fb-input").value = ""; runFallbackCmd(cmd); });
    $$(".term-quick-bar .q-btn").forEach((b) => b.addEventListener("click", () => {
      const cmd = b.dataset.cmd, key = b.dataset.key;
      if (state.ws && state.ws.readyState === WebSocket.OPEN && state.termMode !== "rest") {
        if (cmd) state.ws.send(cmd + "\n");
        else if (key === "ctrlc") state.ws.send("\x03");
        else if (key === "tab") state.ws.send("\t");
        else if (key === "up") state.ws.send("\x1b[A");
        else if (key === "down") state.ws.send("\x1b[B");
        state.term && state.term.focus();
      } else if (cmd) runFallbackCmd(cmd);
    }));

    $("#btn-files-mkdir").addEventListener("click", async () => { const name = prompt("Nama folder:"); if (!name) return; await api("/api/files/mkdir", { method: "POST", body: { path: state.currentPath, name } }); loadFiles(state.currentPath); });
    $("#files-upload-input").addEventListener("change", (e) => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = async () => { await api("/api/files/upload", { method: "POST", body: { path: state.currentPath, filename: f.name, content_b64: String(rd.result).split(",")[1] || "" } }); loadFiles(state.currentPath); toast("File di-upload."); }; rd.readAsDataURL(f); e.target.value = ""; });
    $("#btn-backup-now").addEventListener("click", async () => { toast("Membuat backup..."); try { const r = await api("/api/backup/create", { method: "POST" }); toast(`Backup: ${r.filename} (${fmtBytes(r.size_bytes)})`); loadBackups(); } catch (err) { toast("Gagal: " + err.message); } });

    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.settings) api("/api/metrics").then(renderMetrics).catch(() => {}); });

    $("#device-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await api("/api/settings", { method: "POST", body: {
        os_label: $("#set-os-label").value.trim(), device_name: $("#set-device-name").value.trim(),
        eco_mode: $("#set-eco-mode").checked, privacy_mode: $("#set-priv-mode").checked,
        privacy_mask_lan: $("#set-priv-lan").checked, privacy_auto_hide_sec: Number($("#set-priv-hide").value || 30),
      } });
      state.settings = r.settings;
      $("#os-brand").textContent = r.settings.os_label; $("#hero-os-name").textContent = r.settings.os_label; $("#device-sub").textContent = r.settings.device_name;
      state.privacyOn = r.settings.privacy_mode !== false;
      applyEcoMode(r.settings.eco_mode); updatePrivacyUI(); startPollers();
      toast("Pengaturan disimpan.");
    });

    $("#btn-check-update").addEventListener("click", async () => {
      await api("/api/settings", { method: "POST", body: { github_repo: $("#set-gh-repo").value.trim() } });
      $("#update-status-msg").textContent = "Mengecek versi di GitHub...";
      const r = await api("/api/update/check");
      if (r.ok && r.has_update) {
        $("#update-status-msg").textContent = `Versi baru tersedia: v${r.latest} (terpasang v${r.current}).`;
        $("#btn-apply-update").classList.remove("hidden");
      } else if (r.ok) {
        $("#update-status-msg").textContent = `Sudah versi terbaru (v${r.current}) di ${r.branch}/${r.layout}.`;
        $("#btn-apply-update").classList.add("hidden");
      } else {
        $("#update-status-msg").textContent = r.error || "Gagal mengecek GitHub.";
        $("#btn-apply-update").classList.add("hidden");
      }
    });
    $("#btn-apply-update").addEventListener("click", async () => {
      if (!confirm("Mulai update Geoferdzx dari GitHub? (Data & wallpaper aman)")) return;
      const job = await api("/api/update/apply", { method: "POST" });
      watchJobModal(job, () => toast("Update selesai — refresh browser dalam beberapa detik!", 5000));
    });

    $("#pw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const r = await api("/api/auth/password", { method: "POST", body: { new_username: $("#pw-user").value.trim(), old_password: $("#pw-old").value, new_password: $("#pw-new").value } });
        $("#pw-old").value = ""; $("#pw-new").value = ""; $("#chip-default-pw").classList.add("hidden");
        toast(r.message || "Password diperbarui.");
      } catch (err) { toast("Gagal: " + err.message); }
    });
    $("#btn-reboot").addEventListener("click", async () => { if (!confirm("Reboot STB sekarang?")) return; const r = await api("/api/system/power", { method: "POST", body: { action: "reboot" } }); toast(r.message); });
    $("#btn-poweroff").addEventListener("click", async () => { if (!confirm("Matikan STB sekarang?")) return; const r = await api("/api/system/power", { method: "POST", body: { action: "poweroff" } }); toast(r.message); });
  }

  async function init() {
    bindEvents();
    try {
      const st = await api("/api/auth/status");
      $("#login-title").textContent = st.os_label || "Geoferdzx OS";
      $("#login-sub").textContent = st.device_name || "Multi-STB Panel Armbian";
      applyWallpaper(st.wallpaper);
      applyAccent(st.accent_theme || "purple");
      applyEcoMode(st.eco_mode !== false);
      if (st.authenticated) {
        $("#chip-default-pw").classList.toggle("hidden", !!st.default_password_changed);
        await bootAuthenticated();
      } else showLogin();
    } catch { showLogin(); }
  }

  window.addEventListener("DOMContentLoaded", init);
})();
