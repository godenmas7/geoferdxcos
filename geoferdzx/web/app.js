/* Geoferdzx OS — Frontend Controller (Desktop & Mobile Responsive) */
(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const state = {
    view: "home",
    settings: null,
    metrics: null,
    apps: [],
    currentPath: "",
    alertsData: null,
    lastUnreadSeen: 0,
    term: null,
    fitAddon: null,
    ws: null,
    termMode: "auto", // auto | ws | rest
    fbCwd: "/root",
    fbHistory: [],
    fbHistIdx: -1,
    pollTimer: null,
    alertTimer: null,
  };

  const ICONS = {
    bolt: "⚡", wrench: "🛠️", shield: "🛡️", box: "📦", grid: "🧩",
    message: "💬", workflow: "🔀", folder: "📁", activity: "📈",
    layers: "🐳", globe: "🌐", terminal: "💻", server: "🖥️",
  };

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

  function toast(msg, ms = 3200) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), ms);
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

  // Wallpaper Applier
  function applyWallpaper(wp) {
    if (!wp) return;
    const bg = $("#wp-bg");
    if (wp.mode === "preset" && wp.value) {
      bg.style.backgroundImage = `url("/wallpapers/${encodeURIComponent(wp.value)}")`;
    } else if (wp.mode === "upload" && wp.value) {
      bg.style.backgroundImage = `url("/user-wallpapers/${encodeURIComponent(wp.value)}")`;
    } else if (wp.mode === "url" && wp.value) {
      bg.style.backgroundImage = `url("${wp.value.replace(/"/g, "%22")}")`;
    } else if (wp.mode === "solid") {
      bg.style.backgroundImage = "linear-gradient(135deg, #06040b, #170a2f)";
    }
    document.documentElement.style.setProperty("--wp-blur", `${Number(wp.blur || 0)}px`);
    document.documentElement.style.setProperty("--wp-dim", String(Number(wp.dim ?? 28) / 100));
  }

  function applyEcoMode(on) {
    const enabled = !!on;
    document.body.classList.toggle("eco", enabled);
    const btn = $("#btn-eco-toggle");
    if (btn) {
      btn.classList.toggle("active", enabled);
      btn.title = enabled ? "Mode Hemat RAM: AKTIF (klik untuk matikan)" : "Mode Hemat RAM: OFF (klik untuk aktifkan)";
    }
    const chk = $("#set-eco-mode");
    if (chk) chk.checked = enabled;
  }

  function startPollers() {
    clearInterval(state.pollTimer);
    clearInterval(state.alertTimer);
    const eco = !!(state.settings && state.settings.eco_mode);
    const metricMs = eco ? 5000 : 2500;
    const alertMs = eco ? 40000 : 20000;
    state.pollTimer = setInterval(async () => {
      if (document.visibilityState === "hidden") return;
      try { renderMetrics(await api("/api/metrics")); } catch {}
    }, metricMs);
    state.alertTimer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      loadAlerts(true);
      if (state.view === "home" || state.view === "casaos") loadCasaStatus();
    }, alertMs);
  }

  // Modal Helper
  function openModal(title, bodyHtml, footHtml = "") {
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = bodyHtml;
    $("#modal-foot").innerHTML = footHtml;
    $("#modal-backdrop").classList.remove("hidden");
  }
  function closeModal() {
    $("#modal-backdrop").classList.add("hidden");
  }

  // Navigation
  function switchView(name) {
    state.view = name;
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    $$(".dock-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $$(".mnav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $("#mobile-drawer").classList.add("hidden");

    if (name === "store") loadApps();
    if (name === "docker") loadDocker(true);
    if (name === "casaos") loadCasaStatus();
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
      ctx.strokeStyle = "rgba(167,139,250,0.12)";
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const y = (h / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }

    seriesList.forEach(({ data, color, fill }) => {
      if (!data || data.length < 2) return;
      const step = w / Math.max(1, data.length - 1);
      ctx.beginPath();
      data.forEach((v, idx) => {
        const x = idx * step;
        const y = h - Math.max(0, Math.min(1, v / Math.max(1, maxVal))) * (h - 8) - 4;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (fill) {
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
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

    // Topbar
    $("#tb-cpu").textContent = `${cpu.percent ?? 0}%`;
    $("#tb-ram").textContent = `${ram.percent ?? 0}%`;
    $("#tb-temp").textContent = cpu.temp_c != null ? `${cpu.temp_c}°C` : "--°C";
    $("#tb-clock").textContent = m.clock_hhmmss || "--:--:--";

    // Hero
    $("#hero-model").textContent = `${sys.model || "STB"} • ${sys.os_name || "Armbian"} (${sys.arch || ""})`;
    $("#hero-uptime").textContent = m.uptime_human || "--";
    const tsIp = sys.tailscale_ip;
    const tsChip = $("#chip-tailscale");
    if (tsIp) {
      tsChip.textContent = `Tailscale: ${tsIp}`;
      tsChip.classList.add("chip-ok");
    } else {
      tsChip.textContent = "Tailscale: Belum aktif";
      tsChip.classList.remove("chip-ok");
    }
    $("#chip-trunk").classList.toggle("hidden", !sys.is_trunk_armbian);

    // Home CPU
    $("#cpu-pct").textContent = `${cpu.percent ?? 0}%`;
    $("#cpu-temp").textContent = cpu.temp_c != null ? `${cpu.temp_c}°C` : "Suhu N/A";
    $("#cpu-freq").textContent = cpu.freq_mhz ? `${cpu.freq_mhz} MHz` : `${cpu.count || 1} core`;
    const cpuBar = $("#cpu-bar");
    cpuBar.style.width = `${Math.min(100, cpu.percent || 0)}%`;
    cpuBar.className = meterClass(cpu.percent || 0);
    $("#cpu-cores-meta").textContent = `${cpu.count || 1} core • IOwait ${cpu.iowait_percent ?? 0}%`;
    $("#cpu-load").textContent = `Load: ${(cpu.load || [0,0,0]).map((x) => Number(x).toFixed(2)).join(" ")}`;
    drawSeriesChart($("#chart-cpu"), [{ data: hist.map((p) => p.cpu), color: "#c084fc", fill: "rgba(168,85,247,0.28)" }], 100, false);

    // Home RAM
    $("#ram-pct").textContent = `${ram.percent ?? 0}%`;
    $("#ram-used").textContent = `${fmtBytes(ram.used_bytes)} / ${fmtBytes(ram.total_bytes)}`;
    $("#ram-avail-tag").textContent = `Sisa ${fmtBytes(ram.available_bytes)}`;
    const ramBar = $("#ram-bar");
    ramBar.style.width = `${Math.min(100, ram.percent || 0)}%`;
    ramBar.className = meterClass(ram.percent || 0) + " meter-violet";
    $("#ram-cache").textContent = `Cache: ${fmtBytes(ram.buff_cache_bytes)}`;
    $("#ram-free").textContent = `Free: ${fmtBytes(ram.free_bytes)}`;
    drawSeriesChart($("#chart-ram"), [{ data: hist.map((p) => p.ram), color: "#a855f7", fill: "rgba(124,58,237,0.28)" }], 100, false);

    // Swap / ZRAM
    $("#swap-pct").textContent = `${sw.percent ?? 0}%`;
    $("#swap-used").textContent = `${fmtBytes(sw.used_bytes)} / ${fmtBytes(sw.total_bytes)}`;
    const swBar = $("#swap-bar");
    swBar.style.width = `${Math.min(100, sw.percent || 0)}%`;
    swBar.className = "meter-fill meter-fuchsia";
    const zr = sw.zram || {};
    $("#zram-ratio-tag").textContent = zr.present && zr.ratio ? `Rasio ${zr.ratio}x` : (sw.total_bytes ? "Swap aktif" : "Off");
    $("#zram-mem").textContent = zr.present ? fmtBytes(zr.mem_used_bytes) : "-";
    $("#zram-orig").textContent = zr.present ? fmtBytes(zr.orig_data_bytes) : "-";

    // Disks & Net
    const rxKb = (net.rx_bps || 0) / 1024;
    const txKb = (net.tx_bps || 0) / 1024;
    $("#net-speed-tag").textContent = `↓${rxKb.toFixed(rxKb < 10 ? 1 : 0)} ↑${txKb.toFixed(txKb < 10 ? 1 : 0)} KB/s`;
    $("#disks-mini").innerHTML = (m.disks || []).map((d) => `
      <div class="disk-row">
        <div class="disk-row-head">
          <strong>${esc(d.mount)}</strong>
          <span>${fmtBytes(d.used_bytes)} / ${fmtBytes(d.total_bytes)} (${d.percent}%)</span>
        </div>
        <div class="meter"><div class="${meterClass(d.percent)}" style="width:${d.percent}%"></div></div>
        <small class="muted">Sisa ${fmtBytes(d.avail_bytes)}${d.mount === "/DATA" ? (d.has_nofail ? " • nofail OK" : " • cek nofail") : ""}</small>
      </div>
    `).join("") || `<p class="muted">Tidak ada info disk.</p>`;
    $("#boot-time-lbl").textContent = `Boot terakhir: ${m.boot_wib || "-"}`;

    if (state.view === "monitor") drawMonitorCharts();
  }

  function drawMonitorCharts() {
    const m = state.metrics;
    if (!m) return;
    const hist = m.history || [];
    $("#mon-cpu-now").textContent = `${m.cpu.percent}% (Suhu ${m.cpu.temp_c ?? "-"}°C)`;
    $("#mon-ram-now").textContent = `${m.ram.percent}% (${fmtBytes(m.ram.used_bytes)})`;
    drawSeriesChart($("#mon-chart-cpu"), [{ data: hist.map((p) => p.cpu), color: "#c084fc", fill: "rgba(168,85,247,0.3)" }], 100, true);
    drawSeriesChart($("#mon-chart-ram"), [
      { data: hist.map((p) => p.ram), color: "#a855f7", fill: "rgba(124,58,237,0.24)" },
      { data: hist.map((p) => p.temp), color: "#fbbf24", fill: null },
    ], 100, true);

    const maxNet = Math.max(50, ...hist.map((p) => Math.max(p.rx || 0, p.tx || 0)));
    drawSeriesChart($("#mon-chart-net"), [
      { data: hist.map((p) => p.rx), color: "#34d399", fill: "rgba(52,211,153,0.16)" },
      { data: hist.map((p) => p.tx), color: "#c084fc", fill: "rgba(192,132,252,0.12)" },
    ], maxNet, true);

    const cores = m.cpu.cores || {};
    $("#cpu-cores-grid").innerHTML = Object.entries(cores).map(([k, v]) => `
      <div class="core-pill">
        <div><span>${esc(k.toUpperCase())}</span><strong>${v}%</strong></div>
        <div class="meter"><div class="${meterClass(v)}" style="width:${v}%"></div></div>
      </div>
    `).join("");

    const r = m.ram;
    $("#ram-detail-kv").innerHTML = [
      ["Total", fmtBytes(r.total_bytes)],
      ["Terpakai (Total - Available)", fmtBytes(r.used_bytes)],
      ["Available (Patokan Linux)", fmtBytes(r.available_bytes)],
      ["Buff / Cache / SReclaimable", fmtBytes(r.buff_cache_bytes)],
      ["Free Murni", fmtBytes(r.free_bytes)],
      ["Shared (tmpfs)", fmtBytes(r.shared_bytes)],
      ["Swap / ZRAM Total", fmtBytes(m.swap.total_bytes)],
      ["Swap / ZRAM Used", fmtBytes(m.swap.used_bytes)],
    ].map(([k, v]) => `<div class="kv-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("");

    const rxKb = (m.network.rx_bps || 0) / 1024;
    const txKb = (m.network.tx_bps || 0) / 1024;
    $("#mon-net-now").textContent = `↓${rxKb.toFixed(1)} KB/s  ↑${txKb.toFixed(1)} KB/s`;
    $("#net-ifaces-list").innerHTML = (m.network.interfaces || []).map((i) => `
      <div class="kv-row">
        <span>${esc(i.iface)}</span>
        <strong>↓${(i.rx_bps/1024).toFixed(1)} / ↑${(i.tx_bps/1024).toFixed(1)} KB/s • Total ${fmtBytes(i.rx_total + i.tx_total)}</strong>
      </div>
    `).join("");

    const s = m.system || {};
    const ips = Object.entries(s.ips || {}).map(([k, v]) => `${k}: ${v}`).join(" | ");
    $("#sysinfo-kv").innerHTML = [
      ["Hostname", s.hostname],
      ["Model Board", s.model],
      ["OS Armbian", s.os_name],
      ["Kernel", s.kernel],
      ["Arsitektur", s.arch],
      ["Alamat IP", ips || "-"],
      ["Geoferdzx Panel", `v${s.geoferdzx_version || "1.1.0"} • RAM ${fmtBytes(m.self_rss_bytes || 0)}`],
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
                <td>${esc(p.addr)}</td>
                <td>${esc(p.process || "-")}</td>
                <td>${p.public_lan ? '<span style="color:#fbbf24">LAN/Tailscale</span>' : '<span style="color:#34d399">Lokal</span>'}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      `;
    } catch (e) {
      $("#ports-table").innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    }
  }

  // Home Shortcuts
  function renderShortcuts() {
    const scs = (state.settings && state.settings.shortcuts) || [];
    const grid = $("#home-apps-grid");
    const builtinTiles = [
      `<button class="app-tile" data-view="terminal"><div class="app-icon-box">💻</div><span>Terminal</span></button>`,
      `<button class="app-tile" data-view="files"><div class="app-icon-box">📁</div><span>Files /DATA</span></button>`,
      `<button class="app-tile" data-view="docker"><div class="app-icon-box">🐳</div><span>Docker</span></button>`,
      `<button class="app-tile" data-view="alerts"><div class="app-icon-box">🔔</div><span>Log Mati</span></button>`,
    ];
    const customTiles = scs.map((s) => `
      <a class="app-tile" href="${esc(s.url)}" target="_blank" rel="noopener">
        <button class="tile-del" data-del-sc="${esc(s.id)}" title="Hapus pintasan">✕</button>
        <div class="app-icon-box" style="background:linear-gradient(135deg,${esc(s.color || '#7c3aed')}88,#2e1065aa)">${ICONS[s.icon] || "🌐"}</div>
        <span>${esc(s.name)}</span>
      </a>
    `);
    grid.innerHTML = builtinTiles.join("") + customTiles.join("");
    grid.querySelectorAll("[data-view]").forEach((el) => el.addEventListener("click", () => switchView(el.dataset.view)));
    grid.querySelectorAll("[data-del-sc]").forEach((btn) => {
      btn.addEventListener("click", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = btn.dataset.delSc;
        const next = scs.filter((x) => x.id !== id);
        const r = await api("/api/settings", { method: "POST", body: { shortcuts: next } });
        state.settings = r.settings;
        renderShortcuts();
        toast("Pintasan dihapus.");
      });
    });
  }

  // CasaOS Bridge
  async function loadCasaStatus() {
    try {
      const c = await api("/api/casaos/status");
      const dot = $("#tb-casa-dot");
      dot.className = "dot " + (c.remote.online || c.local.online ? "dot-ok" : "dot-err");

      const row = (label, sub, ok, lat, linkUrl) => `
        <div class="status-row">
          <div class="status-row-left">
            <span class="dot ${ok ? "dot-ok" : "dot-err"}"></span>
            <div><strong>${esc(label)}</strong><small>${esc(sub)}</small></div>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <span class="${ok ? "pill-ok" : "pill-off"}">${ok ? `ONLINE ${lat}ms` : "OFFLINE"}</span>
            ${linkUrl ? `<a class="btn btn-xs btn-ghost" href="${esc(linkUrl)}" target="_blank" rel="noopener">Buka</a>` : ""}
          </div>
        </div>
      `;
      const html = [
        row(c.label || "CasaOS STB 1", c.remote.active_url || "Belum diset", c.remote.online, c.remote.primary.latency_ms, c.remote.active_url),
        row("CasaOS Lokal (STB 2 :80)", c.local.installed ? `Port :${c.local.port}` : "Belum terpasang (bisa install di App Store)", c.local.online, c.local.latency_ms, c.local.installed ? `http://${location.hostname}:${c.local.port}` : ""),
        c.services.n8n.url ? row("n8n (/healthz)", c.services.n8n.url, c.services.n8n.health && c.services.n8n.health.online, (c.services.n8n.health && c.services.n8n.health.latency_ms) || 0, c.services.n8n.url) : "",
        c.services.openwa.url ? row("OpenWA API", c.services.openwa.url, c.services.openwa.health && c.services.openwa.health.online, (c.services.openwa.health && c.services.openwa.health.latency_ms) || 0, c.services.openwa.url) : "",
      ].join("");
      $("#home-casa-box").innerHTML = html;
      $("#casa-status-cards").innerHTML = html;
    } catch (e) {
      $("#home-casa-box").innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    }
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
    } catch (e) {
      toast("Gagal memuat App Store: " + e.message);
    }
  }

  function renderApps() {
    const q = ($("#store-search").value || "").toLowerCase().trim();
    const list = state.apps.filter((a) => !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q) || a.category.toLowerCase().includes(q));
    $("#store-grid").innerHTML = list.map((a) => {
      const openUrl = a.open_url ? a.open_url.replace("{host}", location.hostname) : "";
      const cState = a.container ? ` (${a.container.state})` : "";
      return `
        <article class="store-card glass">
          <div class="store-top">
            <div class="store-ico">${ICONS[a.icon] || "📦"}</div>
            <div class="store-meta">
              <h4>${esc(a.name)}</h4>
              <div class="store-cat">${esc(a.category)}${a.badge ? ` • ${esc(a.badge)}` : ""}</div>
            </div>
            <span class="${a.installed ? "pill-ok" : "card-tag"}">${a.installed ? "TERPASANG" + esc(cState) : "Siap"}</span>
          </div>
          <p class="store-desc">${esc(a.description)}</p>
          <div class="store-reqs">
            <span>Disk ≥ ${a.min_disk_mb} MB</span>
            <span>RAM ≥ ${a.min_ram_mb} MB</span>
            ${a.needs_reboot ? "<span>Perlu reboot</span>" : ""}
          </div>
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
      openModal(`${action === "install" ? "Memasang" : "Menghapus"}: ${job.app_name}`, `<pre id="job-log-pre" class="log-pre">${esc(job.log)}</pre><p id="job-status-line" class="muted">Status: berjalan...</p>`);
      const timer = setInterval(async () => {
        try {
          const j = await api(`/api/jobs/${job.id}`);
          const pre = $("#job-log-pre");
          if (pre) { pre.textContent = j.log; pre.scrollTop = pre.scrollHeight; }
          const st = $("#job-status-line");
          if (j.status !== "running") {
            clearInterval(timer);
            if (st) st.textContent = j.status === "success" ? "✅ Selesai berhasil!" : `❌ Gagal (kode ${j.returncode})`;
            loadApps();
            loadDocker(true);
          }
        } catch {
          clearInterval(timer);
        }
      }, 1500);
    } catch (e) {
      toast("Tidak bisa memulai: " + e.message, 4500);
    }
  }

  // Docker
  async function loadDocker(force = false) {
    try {
      const d = await api(`/api/docker/containers?refresh=${force ? 1 : 0}`);
      if (!d.available) {
        const msg = `<p class="muted">Docker belum terpasang di STB ini. Pasang lewat menu <strong>App Store → Docker Engine</strong>.</p>`;
        $("#home-docker-list").innerHTML = msg;
        $("#docker-list").innerHTML = msg;
        return;
      }
      const list = d.containers || [];
      if (!list.length) {
        const msg = `<p class="muted">Belum ada container Docker aktif.</p>`;
        $("#home-docker-list").innerHTML = msg;
        $("#docker-list").innerHTML = msg;
        return;
      }
      $("#home-docker-list").innerHTML = list.map((c) => `
        <div class="status-row">
          <div class="status-row-left">
            <span class="dot ${c.state === "running" ? "dot-ok" : "dot-err"}"></span>
            <div><strong>${esc(c.name)}</strong><small>${esc(c.status)} • CPU ${esc(c.cpu)} • RAM ${esc(c.mem_usage)}</small></div>
          </div>
          <span class="${c.state === "running" ? "pill-ok" : "pill-off"}">${esc(c.state.toUpperCase())}</span>
        </div>
      `).join("");

      $("#docker-list").innerHTML = list.map((c) => `
        <article class="docker-card glass">
          <div class="card-head">
            <strong>${esc(c.name)}</strong>
            <span class="${c.state === "running" ? "pill-ok" : "pill-off"}">${esc(c.state)}</span>
          </div>
          <small class="muted">${esc(c.image)}</small>
          <div class="kv-table">
            <div class="kv-row"><span>Status</span><strong>${esc(c.status)}</strong></div>
            <div class="kv-row"><span>CPU / RAM</span><strong>${esc(c.cpu)} / ${esc(c.mem_usage)}</strong></div>
          </div>
          <div class="store-actions">
            <button class="btn btn-xs btn-primary" data-dk="${esc(c.name)}" data-act="start">Start</button>
            <button class="btn btn-xs btn-ghost" data-dk="${esc(c.name)}" data-act="restart">Restart</button>
            <button class="btn btn-xs btn-danger" data-dk="${esc(c.name)}" data-act="stop">Stop</button>
            <button class="btn btn-xs btn-ghost" data-dk="${esc(c.name)}" data-act="logs">Log</button>
          </div>
        </article>
      `).join("");

      $$("[data-dk]").forEach((btn) => btn.addEventListener("click", async () => {
        const name = btn.dataset.dk;
        const action = btn.dataset.act;
        if (action === "logs") {
          const r = await api("/api/docker/action", { method: "POST", body: { name, action } });
          openModal(`Log Container: ${name}`, `<pre class="log-pre">${esc(r.output)}</pre>`);
        } else {
          toast(`Menjalankan ${action} ${name}...`);
          await api("/api/docker/action", { method: "POST", body: { name, action } });
          setTimeout(() => loadDocker(true), 800);
        }
      }));
    } catch (e) {
      toast("Docker error: " + e.message);
    }
  }

  // Interactive PTY Terminal (xterm.js + pure Python WebSocket, automatic offline fallback)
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
        cursorBlink: true,
        fontSize: window.innerWidth < 780 ? 12 : 14,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        theme: {
          background: "#07050d",
          foreground: "#efe9fe",
          cursor: "#c084fc",
          selectionBackground: "rgba(168,85,247,0.38)",
          black: "#130d24", magenta: "#c084fc", purple: "#a855f7",
          brightMagenta: "#e879f9", green: "#34d399", yellow: "#fbbf24", red: "#fb7185",
        },
      });
      if (window.FitAddon && window.FitAddon.FitAddon) {
        state.fitAddon = new window.FitAddon.FitAddon();
        state.term.loadAddon(state.fitAddon);
      }
      state.term.open($("#xterm-container"));
      state.term.onData((data) => {
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
          state.ws.send(data);
        }
      });
      window.addEventListener("resize", sendTermSize);
    }
    if (forceReconnect && state.ws) {
      try { state.ws.close(); } catch {}
      state.ws = null;
    }
    if (!state.ws || state.ws.readyState > WebSocket.OPEN) {
      connectWsTerminal();
    } else {
      sendTermSize();
    }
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

    ws.onopen = () => {
      $("#term-status").textContent = "🟢 Terhubung (Interactive PTY Linux)";
      setTimeout(sendTermSize, 120);
      state.term.focus();
    };
    ws.onmessage = (ev) => {
      const txt = ev.data instanceof ArrayBuffer ? decoder.decode(ev.data, { stream: true }) : ev.data;
      state.term.write(txt);
    };
    ws.onclose = () => {
      $("#term-status").textContent = "Terputus. Klik Sambung Ulang atau pindah ke Mode Offline.";
    };
    ws.onerror = () => {
      $("#term-status").textContent = "WebSocket gagal — beralih ke mode kompatibel offline...";
      state.termMode = "rest";
      initTerminal();
    };
  }

  async function runFallbackCmd(cmd) {
    const out = $("#fb-output");
    out.textContent += `\n${$("#fb-prompt").textContent} ${cmd}\n`;
    try {
      const r = await api("/api/terminal/exec", { method: "POST", body: { cmd, cwd: state.fbCwd } });
      state.fbCwd = r.cwd || state.fbCwd;
      $("#fb-prompt").textContent = `root:${state.fbCwd}#`;
      out.textContent += r.output || "";
    } catch (e) {
      out.textContent += `ERR: ${e.message}\n`;
    }
    out.scrollTop = out.scrollHeight;
  }

  // Files & Backups
  async function loadFiles(path = "") {
    state.currentPath = path;
    try {
      const d = await api(`/api/files/list?path=${encodeURIComponent(path)}`);
      $("#files-root-info").textContent = `Root aktif: ${d.root} ${d.mounted_data ? "(HDD /DATA ter-mount)" : "(Folder lokal Geoferdzx — /DATA belum ter-mount)"}`;
      const parts = (d.current || "").split("/").filter(Boolean);
      let acc = "";
      $("#files-breadcrumb").innerHTML = `<button class="bc-btn" data-path="">🏠 Root</button>` +
        parts.map((p) => { acc = acc ? `${acc}/${p}` : p; return `<span>/</span><button class="bc-btn" data-path="${esc(acc)}">${esc(p)}</button>`; }).join("");
      $("#files-breadcrumb").querySelectorAll(".bc-btn").forEach((b) => b.addEventListener("click", () => loadFiles(b.dataset.path)));

      $("#files-list").innerHTML = (d.entries || []).map((e) => `
        <div class="file-row">
          <div class="file-row-name" ${e.is_dir ? `data-open-dir="${esc(e.rel)}"` : ""}>
            <span>${e.is_dir ? "📁" : (e.protected ? "🔒" : "📄")}</span>
            <span>${esc(e.name)}</span>
          </div>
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
    } catch (e) {
      toast("Files error: " + e.message);
    }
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
      `).join("") || `<p class="muted">Belum ada backup. Klik "Backup 1-Klik" di atas.</p>`;
    } catch {}
  }

  // Alerts / Downtime Tracker
  async function loadAlerts(checkPopup = false) {
    try {
      const d = await api("/api/alerts");
      state.alertsData = d;
      const unread = d.unread_count || 0;
      const badge = $("#alert-badge");
      badge.textContent = unread;
      badge.classList.toggle("hidden", unread <= 0);

      const banner = $("#downtime-banner");
      const firstUnread = (d.events || []).find((e) => e.unread);
      if (firstUnread) {
        $("#dt-banner-title").textContent = firstUnread.title;
        $("#dt-banner-msg").textContent = `Mati: ${firstUnread.off_at_wib} • Hidup: ${firstUnread.on_at_wib} • Durasi: ${firstUnread.duration_human}`;
        banner.classList.remove("hidden");

        if (checkPopup && unread > state.lastUnreadSeen && state.settings?.alerts?.browser_notify && "Notification" in window && Notification.permission === "granted") {
          new Notification(firstUnread.title, { body: firstUnread.message, icon: "/icon.svg" });
        }
      } else {
        banner.classList.add("hidden");
      }
      state.lastUnreadSeen = unread;

      const hb = d.heartbeat || {};
      $("#hb-status-chip").textContent = d.ntp_waiting
        ? "⏳ Menunggu sinkron jam NTP..."
        : `Heartbeat: ${hb.last_wib || "-"}`;

      $("#alerts-list").innerHTML = (d.events || []).map((ev) => `
        <div class="alert-item ${esc(ev.severity || "info")}">
          <div class="alert-item-head">
            <strong>${ev.unread ? "● " : ""}${esc(ev.title)}</strong>
            <span class="card-tag">${esc(ev.duration_human)}</span>
          </div>
          <pre>${esc(ev.message)}</pre>
          <div class="alert-meta">
            <span>Mati: ${esc(ev.off_at_wib)}</span>
            <span>Hidup: ${esc(ev.on_at_wib)}</span>
            ${ev.notified_via && ev.notified_via.length ? `<span>Terkirim: ${esc(ev.notified_via.join(", "))}</span>` : ""}
          </div>
        </div>
      `).join("") || `<p class="muted">Belum ada catatan STB mati / offline. Heartbeat berjalan aktif di latar belakang.</p>`;
    } catch {}
  }

  // Wallpapers
  async function loadWallpapers() {
    try {
      const d = await api("/api/wallpapers");
      const active = d.active || {};
      $("#wp-blur-range").value = active.blur || 0;
      $("#wp-blur-val").textContent = `${active.blur || 0}px`;
      $("#wp-dim-range").value = active.dim ?? 28;
      $("#wp-dim-val").textContent = `${active.dim ?? 28}%`;
      if (active.mode === "url") $("#wp-url-input").value = active.value || "";

      const renderTile = (name, mode, url, deletable) => {
        const isAct = active.mode === mode && active.value === name;
        return `
          <div class="wp-card ${isAct ? "active" : ""}" data-wp-mode="${mode}" data-wp-val="${esc(name)}">
            <img src="${esc(url)}" alt="${esc(name)}" loading="lazy" />
            <div class="wp-label">${esc(name.replace(/\.svg$/i, ""))}</div>
            ${deletable ? `<button class="wp-del" data-wp-del="${esc(name)}">Hapus</button>` : ""}
          </div>
        `;
      };
      $("#wp-presets-grid").innerHTML = (d.presets || []).map((n) => renderTile(n, "preset", `/wallpapers/${n}`, false)).join("");
      $("#wp-uploads-grid").innerHTML = (d.uploads || []).map((n) => renderTile(n, "upload", `/user-wallpapers/${n}`, true)).join("") || `<p class="muted">Belum ada wallpaper yang di-upload.</p>`;

      $$("[data-wp-mode]").forEach((card) => card.addEventListener("click", async () => {
        const wp = { mode: card.dataset.wpMode, value: card.dataset.wpVal };
        const r = await api("/api/settings", { method: "POST", body: { wallpaper: wp } });
        state.settings = r.settings;
        applyWallpaper(state.settings.wallpaper);
        loadWallpapers();
        toast("Wallpaper diganti.");
      }));
      $$("[data-wp-del]").forEach((btn) => btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        await api(`/api/wallpapers/${encodeURIComponent(btn.dataset.wpDel)}`, { method: "DELETE" });
        loadWallpapers();
        toast("Wallpaper dihapus.");
      }));
    } catch (e) {
      toast("Gagal memuat wallpaper: " + e.message);
    }
  }

  function fillSettingsForms() {
    const s = state.settings;
    if (!s) return;
    $("#set-os-label").value = s.os_label || "Geoferdzx OS";
    $("#set-device-name").value = s.device_name || "";
    if ($("#set-eco-mode")) $("#set-eco-mode").checked = s.eco_mode !== false;
    $("#casa-label").value = s.casaos.label || "";
    $("#casa-url").value = s.casaos.url || "";
    $("#casa-lan").value = s.casaos.lan_fallback_url || "";
    $("#casa-n8n").value = s.casaos.n8n_url || "";
    $("#casa-openwa").value = s.casaos.openwa_url || "";
    $("#casa-monitor-peer").checked = !!s.casaos.monitor_peer_downtime;

    const al = s.alerts || {};
    $("#al-interval").value = al.heartbeat_interval_sec || 15;
    $("#al-min-down").value = al.min_downtime_sec || 60;
    $("#al-browser").checked = !!al.browser_notify;
    $("#al-openwa-en").checked = !!al.openwa_enabled;
    $("#al-openwa-url").value = al.openwa_url || "";
    $("#al-openwa-chat").value = al.openwa_chat_id || "";
    $("#al-openwa-key").placeholder = al.openwa_api_key_set ? "Sudah tersimpan (kosongkan jika tetap)" : "API Key opsional";
    $("#al-tg-en").checked = !!al.telegram_enabled;
    $("#al-tg-token").placeholder = al.telegram_bot_token_set ? "Sudah tersimpan (kosongkan jika tetap)" : "Bot Token Telegram";
    $("#al-tg-chat").value = al.telegram_chat_id || "";
    $("#al-wh-en").checked = !!al.webhook_enabled;
    $("#al-wh-url").value = al.webhook_url || "";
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
    $("#device-sub").textContent = state.settings.device_name || "STB 2";
    applyWallpaper(state.settings.wallpaper);
    applyEcoMode(state.settings.eco_mode !== false);
    renderShortcuts();
    fillSettingsForms();

    const first = await api("/api/metrics");
    renderMetrics(first);
    loadCasaStatus();
    loadDocker(false);
    loadAlerts(true);
    startPollers();
  }

  // Event Bindings
  function bindEvents() {
    $("#login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      $("#login-error").classList.add("hidden");
      try {
        const r = await api("/api/auth/login", {
          method: "POST",
          body: { username: $("#login-user").value, password: $("#login-pass").value },
        });
        $("#chip-default-pw").classList.toggle("hidden", !!r.default_password_changed);
        $("#login-pass").value = "";
        await bootAuthenticated();
      } catch (err) {
        $("#login-error").textContent = err.message;
        $("#login-error").classList.remove("hidden");
      }
    });

    $("#btn-logout").addEventListener("click", async () => {
      await api("/api/auth/logout", { method: "POST" }).catch(() => {});
      showLogin();
    });

    $$("[data-view]").forEach((el) => el.addEventListener("click", () => switchView(el.dataset.view)));
    $("#btn-mobile-more").addEventListener("click", () => $("#mobile-drawer").classList.remove("hidden"));
    $("#btn-drawer-close").addEventListener("click", () => $("#mobile-drawer").classList.add("hidden"));
    $("#mobile-drawer").addEventListener("click", (e) => { if (e.target.id === "mobile-drawer") e.currentTarget.classList.add("hidden"); });

    $("#modal-close").addEventListener("click", closeModal);
    $("#modal-backdrop").addEventListener("click", (e) => { if (e.target.id === "modal-backdrop") closeModal(); });

    $("#btn-banner-read").addEventListener("click", async () => {
      await api("/api/alerts/read-all", { method: "POST" });
      loadAlerts();
    });
    $("#btn-alerts-read").addEventListener("click", async () => {
      await api("/api/alerts/read-all", { method: "POST" });
      loadAlerts();
      toast("Semua notifikasi ditandai dibaca.");
    });
    $("#btn-alerts-clear").addEventListener("click", async () => {
      if (!confirm("Hapus seluruh riwayat log mati STB?")) return;
      await api("/api/alerts/clear", { method: "DELETE" });
      loadAlerts();
    });
    $("#btn-alerts-test").addEventListener("click", async () => {
      $("#al-test-result").textContent = "Mengirim tes notifikasi...";
      const r = await api("/api/alerts/test", { method: "POST" });
      $("#al-test-result").textContent = r.sent && r.sent.length
        ? `Hasil pengiriman: ${r.sent.join(", ")}`
        : "Tidak ada kanal eksternal aktif (browser notif tetap aktif).";
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("Geoferdzx OS", { body: "Tes notifikasi berhasil!", icon: "/icon.svg" });
      }
    });

    $("#btn-refresh-casa-home").addEventListener("click", () => { loadCasaStatus(); toast("Mengecek CasaOS..."); });
    $("#btn-refresh-casa").addEventListener("click", () => { loadCasaStatus(); toast("Mengecek CasaOS..."); });
    $("#btn-refresh-docker").addEventListener("click", () => loadDocker(true));
    $("#btn-refresh-apps").addEventListener("click", loadApps);
    $("#store-search").addEventListener("input", renderApps);
    $("#btn-refresh-ports").addEventListener("click", loadPorts);
    $("#btn-refresh-backups").addEventListener("click", loadBackups);

    // Add custom shortcut
    $("#btn-add-shortcut").addEventListener("click", () => {
      openModal("Tambah Pintasan Aplikasi", `
        <form id="sc-form" class="form-stack">
          <label class="field"><span>Nama Pintasan</span><input id="sc-name" required placeholder="Misal: EMPER LINK AI" /></label>
          <label class="field"><span>URL Tujuan</span><input id="sc-url" type="url" required placeholder="http://100.112.247.3:5678" /></label>
          <label class="field"><span>Ikon</span>
            <select id="sc-icon">
              <option value="globe">🌐 Web</option><option value="grid">🧩 CasaOS</option>
              <option value="workflow">🔀 n8n</option><option value="message">💬 WA</option>
              <option value="server">🖥️ Server</option><option value="activity">📈 Monitor</option>
            </select>
          </label>
          <button type="submit" class="btn btn-primary">Simpan Pintasan</button>
        </form>
      `);
      $("#sc-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const next = [...((state.settings && state.settings.shortcuts) || []), {
          name: $("#sc-name").value.trim(),
          url: $("#sc-url").value.trim(),
          icon: $("#sc-icon").value,
          color: "#8b5cf6",
        }];
        const r = await api("/api/settings", { method: "POST", body: { shortcuts: next } });
        state.settings = r.settings;
        renderShortcuts();
        closeModal();
        toast("Pintasan ditambahkan.");
      };
    });

    // CasaOS Form
    $("#casa-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const patch = {
        casaos: {
          label: $("#casa-label").value.trim(),
          url: $("#casa-url").value.trim(),
          lan_fallback_url: $("#casa-lan").value.trim(),
          n8n_url: $("#casa-n8n").value.trim(),
          openwa_url: $("#casa-openwa").value.trim(),
          monitor_peer_downtime: $("#casa-monitor-peer").checked,
        },
      };
      const r = await api("/api/settings", { method: "POST", body: patch });
      state.settings = r.settings;
      loadCasaStatus();
      toast("Pengaturan Bridge CasaOS disimpan.");
    });

    // Alerts Form
    $("#alerts-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const wantBrowser = $("#al-browser").checked;
      if (wantBrowser && "Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission().catch(() => {});
      }
      const patch = {
        alerts: {
          heartbeat_interval_sec: Number($("#al-interval").value || 15),
          min_downtime_sec: Number($("#al-min-down").value || 60),
          browser_notify: wantBrowser,
          openwa_enabled: $("#al-openwa-en").checked,
          openwa_url: $("#al-openwa-url").value.trim(),
          openwa_chat_id: $("#al-openwa-chat").value.trim(),
          openwa_api_key: $("#al-openwa-key").value.trim() || "__KEEP__",
          telegram_enabled: $("#al-tg-en").checked,
          telegram_bot_token: $("#al-tg-token").value.trim() || "__KEEP__",
          telegram_chat_id: $("#al-tg-chat").value.trim(),
          webhook_enabled: $("#al-wh-en").checked,
          webhook_url: $("#al-wh-url").value.trim(),
        },
      };
      const r = await api("/api/settings", { method: "POST", body: patch });
      state.settings = r.settings;
      $("#al-openwa-key").value = "";
      $("#al-tg-token").value = "";
      fillSettingsForms();
      toast("Pengaturan notifikasi disimpan.");
    });

    // Wallpaper upload & sliders
    $("#wp-blur-range").addEventListener("input", (e) => {
      $("#wp-blur-val").textContent = `${e.target.value}px`;
      document.documentElement.style.setProperty("--wp-blur", `${e.target.value}px`);
    });
    $("#wp-dim-range").addEventListener("input", (e) => {
      $("#wp-dim-val").textContent = `${e.target.value}%`;
      document.documentElement.style.setProperty("--wp-dim", String(Number(e.target.value) / 100));
    });
    $("#btn-wp-save-fx").addEventListener("click", async () => {
      const r = await api("/api/settings", {
        method: "POST",
        body: { wallpaper: { blur: Number($("#wp-blur-range").value), dim: Number($("#wp-dim-range").value) } },
      });
      state.settings = r.settings;
      toast("Efek wallpaper disimpan.");
    });
    $("#wp-url-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const u = $("#wp-url-input").value.trim();
      const r = await api("/api/settings", { method: "POST", body: { wallpaper: { mode: "url", value: u } } });
      state.settings = r.settings;
      applyWallpaper(state.settings.wallpaper);
      toast("Wallpaper URL diterapkan.");
    });
    $("#wp-upload-input").addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const r = await api("/api/wallpapers/upload", { method: "POST", body: { filename: f.name, data_url: reader.result } });
          state.settings.wallpaper = r.wallpaper;
          applyWallpaper(r.wallpaper);
          loadWallpapers();
          toast("Wallpaper berhasil di-upload!");
        } catch (err) { toast("Upload gagal: " + err.message); }
      };
      reader.readAsDataURL(f);
      e.target.value = "";
    });

    // Terminal buttons
    $("#btn-term-mode").addEventListener("click", () => {
      state.termMode = state.termMode === "rest" ? "auto" : "rest";
      $("#btn-term-mode").textContent = state.termMode === "rest" ? "Mode: Offline REST" : "Mode: Auto PTY";
      initTerminal(true);
    });
    $("#btn-term-reconnect").addEventListener("click", () => initTerminal(true));
    $("#btn-term-clear").addEventListener("click", () => {
      if (state.term && state.termMode !== "rest") state.term.clear();
      else $("#fb-output").textContent = "";
    });
    $("#fb-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const cmd = $("#fb-input").value;
      if (cmd.trim()) { state.fbHistory.unshift(cmd); state.fbHistIdx = -1; }
      $("#fb-input").value = "";
      runFallbackCmd(cmd);
    });
    $$(".term-quick-bar .q-btn").forEach((b) => b.addEventListener("click", () => {
      const cmd = b.dataset.cmd;
      const key = b.dataset.key;
      if (state.ws && state.ws.readyState === WebSocket.OPEN && state.termMode !== "rest") {
        if (cmd) state.ws.send(cmd + "\n");
        else if (key === "ctrlc") state.ws.send("\x03");
        else if (key === "tab") state.ws.send("\t");
        else if (key === "up") state.ws.send("\x1b[A");
        else if (key === "down") state.ws.send("\x1b[B");
        state.term && state.term.focus();
      } else if (cmd) {
        runFallbackCmd(cmd);
      } else if (key === "up" && state.fbHistory.length) {
        state.fbHistIdx = Math.min(state.fbHistory.length - 1, state.fbHistIdx + 1);
        $("#fb-input").value = state.fbHistory[state.fbHistIdx];
      } else if (key === "down" && state.fbHistIdx >= 0) {
        state.fbHistIdx -= 1;
        $("#fb-input").value = state.fbHistIdx >= 0 ? state.fbHistory[state.fbHistIdx] : "";
      }
    }));

    // Files & Backup
    $("#btn-files-mkdir").addEventListener("click", async () => {
      const name = prompt("Nama folder baru:");
      if (!name) return;
      await api("/api/files/mkdir", { method: "POST", body: { path: state.currentPath, name } });
      loadFiles(state.currentPath);
    });
    $("#files-upload-input").addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = async () => {
        const b64 = String(rd.result).split(",")[1] || "";
        await api("/api/files/upload", { method: "POST", body: { path: state.currentPath, filename: f.name, content_b64: b64 } });
        loadFiles(state.currentPath);
        toast("File di-upload.");
      };
      rd.readAsDataURL(f);
      e.target.value = "";
    });
    $("#btn-backup-now").addEventListener("click", async () => {
      toast("Membuat arsip backup (.tar.gz)...");
      try {
        const r = await api("/api/backup/create", { method: "POST" });
        toast(`Backup selesai: ${r.filename} (${fmtBytes(r.size_bytes)})`, 4500);
        loadBackups();
      } catch (err) { toast("Backup gagal: " + err.message); }
    });

    // Settings & Power
    const ecoBtn = $("#btn-eco-toggle");
    if (ecoBtn) {
      ecoBtn.addEventListener("click", async () => {
        const next = !(state.settings && state.settings.eco_mode !== false);
        const r = await api("/api/settings", { method: "POST", body: { eco_mode: next } });
        state.settings = r.settings;
        applyEcoMode(r.settings.eco_mode);
        startPollers();
        toast(r.settings.eco_mode ? "Mode Hemat RAM AKTIF (5s poll, tanpa blur)." : "Mode Hemat RAM OFF (tampilan penuh).");
      });
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.settings) {
        api("/api/metrics").then(renderMetrics).catch(() => {});
      }
    });
    $("#device-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await api("/api/settings", {
        method: "POST",
        body: {
          os_label: $("#set-os-label").value.trim(),
          device_name: $("#set-device-name").value.trim(),
          eco_mode: $("#set-eco-mode") ? $("#set-eco-mode").checked : true,
        },
      });
      state.settings = r.settings;
      $("#os-brand").textContent = r.settings.os_label;
      $("#device-sub").textContent = r.settings.device_name;
      applyEcoMode(r.settings.eco_mode);
      startPollers();
      toast("Identitas & Mode Hemat RAM disimpan.");
    });
    $("#pw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const r = await api("/api/auth/password", {
          method: "POST",
          body: { new_username: $("#pw-user").value.trim(), old_password: $("#pw-old").value, new_password: $("#pw-new").value },
        });
        $("#pw-old").value = ""; $("#pw-new").value = "";
        $("#chip-default-pw").classList.add("hidden");
        toast(r.message || "Password diperbarui.");
      } catch (err) { toast("Gagal: " + err.message); }
    });
    $("#btn-reboot").addEventListener("click", async () => {
      if (!confirm("Yakin reboot STB sekarang? (Dicatat sebagai shutdown bersih)")) return;
      const r = await api("/api/system/power", { method: "POST", body: { action: "reboot" } });
      toast(r.message);
    });
    $("#btn-poweroff").addEventListener("click", async () => {
      if (!confirm("Yakin matikan STB sekarang?")) return;
      const r = await api("/api/system/power", { method: "POST", body: { action: "poweroff" } });
      toast(r.message);
    });
  }

  async function init() {
    bindEvents();
    try {
      const st = await api("/api/auth/status");
      $("#login-title").textContent = st.os_label || "Geoferdzx OS";
      $("#login-sub").textContent = st.device_name || "Web OS Panel STB Armbian";
      applyWallpaper(st.wallpaper);
      applyEcoMode(st.eco_mode !== false);
      if (st.authenticated) {
        $("#chip-default-pw").classList.toggle("hidden", !!st.default_password_changed);
        await bootAuthenticated();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  window.addEventListener("DOMContentLoaded", init);
})();
