import {
  clearBrowserCache,
  createBrowserVm,
  deleteSavedDisk,
  getBrowserCacheStats,
  listSavedDisks,
  loadBrowserManifest,
} from "./sdk/node-vmm-browser.mjs";

const state = {
  manifest: null,
  images: [],
  savedDisks: [],
  vms: new Map(), // id -> BrowserVm
  guiContainers: new Map(), // id -> HTMLElement
  activeVmId: null,
  selectedLocalFile: null,
  term: null,
  fitAddon: null,
  detachTerm: null,
  toastTimer: null,
};

const el = {
  envMeta: document.getElementById("env-meta"),
  btnThemeToggle: document.getElementById("btn-theme-toggle"),
  launchForm: document.getElementById("launch-form"),
  sourceSelect: document.getElementById("source-select"),
  dropzoneWrap: document.getElementById("dropzone-wrap"),
  dropzone: document.getElementById("dropzone"),
  localFileInput: document.getElementById("local-file-input"),
  localFileLabel: document.getElementById("local-file-label"),
  vmName: document.getElementById("vm-name"),
  vmMem: document.getElementById("vm-mem"),
  vmNet: document.getElementById("vm-net"),
  progressBox: document.getElementById("progress-box"),
  progressLabel: document.getElementById("progress-label"),
  progressPct: document.getElementById("progress-pct"),
  progressBar: document.getElementById("progress-bar"),
  launchBtn: document.getElementById("launch-btn"),
  vmCount: document.getElementById("vm-count"),
  vmList: document.getElementById("vm-list"),
  cacheStatsLabel: document.getElementById("cache-stats-label"),
  btnClearCache: document.getElementById("btn-clear-cache"),
  btnOpenSdkEmpty: document.getElementById("btn-open-sdk-empty"),
  savedDisksList: document.getElementById("saved-disks-list"),
  // Toolbar
  vmToolbar: document.getElementById("vm-toolbar"),
  quickBar: document.getElementById("quick-bar"),
  quickButtons: document.getElementById("quick-buttons"),
  activeStatusDot: document.getElementById("active-status-dot"),
  activeVmName: document.getElementById("active-vm-name"),
  activeVmState: document.getElementById("active-vm-state"),
  activeVmMeta: document.getElementById("active-vm-meta"),
  btnFiles: document.getElementById("btn-files"),
  btnPreview: document.getElementById("btn-preview"),
  btnSdk: document.getElementById("btn-sdk"),
  btnSnapSave: document.getElementById("btn-snap-save"),
  btnSnapRestore: document.getElementById("btn-snap-restore"),
  btnSnapExport: document.getElementById("btn-snap-export"),
  btnSnapImport: document.getElementById("btn-snap-import"),
  snapFileInput: document.getElementById("snap-file-input"),
  btnDiskSave: document.getElementById("btn-disk-save"),
  btnDiskExport: document.getElementById("btn-disk-export"),
  btnLockMouse: document.getElementById("btn-lock-mouse"),
  btnFullscreen: document.getElementById("btn-fullscreen"),
  btnSendEnter: document.getElementById("btn-send-enter"),
  btnVga: document.getElementById("btn-vga"),
  btnPause: document.getElementById("btn-pause"),
  btnResume: document.getElementById("btn-resume"),
  btnRestart: document.getElementById("btn-restart"),
  btnStop: document.getElementById("btn-stop"),
  btnCtrlC: document.getElementById("btn-ctrlc"),
  btnLogs: document.getElementById("btn-logs"),
  // Empty hero
  emptyState: document.getElementById("empty-state"),
  distroGrid: document.getElementById("distro-grid"),
  heroMultiBtn: document.getElementById("hero-multi-btn"),
  heroLocalBtn: document.getElementById("hero-local-btn"),
  heroSdkBtn: document.getElementById("hero-sdk-btn"),
  // Terminal + desktop + drawers
  terminalWrap: document.getElementById("terminal-wrap"),
  desktopStage: document.getElementById("desktop-stage"),
  desktopCanvasHost: document.getElementById("desktop-canvas-host"),
  terminalHost: document.getElementById("terminal"),
  vgaDrawer: document.getElementById("vga-drawer"),
  vgaScreen: document.getElementById("vga-screen"),
  btnCloseVga: document.getElementById("btn-close-vga"),
  filesDrawer: document.getElementById("files-drawer"),
  filesList: document.getElementById("files-list"),
  btnFilesRefresh: document.getElementById("btn-files-refresh"),
  btnCloseFiles: document.getElementById("btn-close-files"),
  btnUpload9p: document.getElementById("btn-upload-9p"),
  btnCreateSample9p: document.getElementById("btn-create-sample-9p"),
  upload9pInput: document.getElementById("upload-9p-input"),
  previewDrawer: document.getElementById("preview-drawer"),
  btnClosePreview: document.getElementById("btn-close-preview"),
  btnStartWebSrv: document.getElementById("btn-start-web-srv"),
  btnOpenWebTab: document.getElementById("btn-open-web-tab"),
  webPortInput: document.getElementById("web-port-input"),
  webPathInput: document.getElementById("web-path-input"),
  btnWebGo: document.getElementById("btn-web-go"),
  btnPreviewSave: document.getElementById("btn-preview-save"),
  btnPreviewLoad: document.getElementById("btn-preview-load"),
  btnPreviewGenPy: document.getElementById("btn-preview-gen-py"),
  previewCode: document.getElementById("preview-code"),
  previewFrame: document.getElementById("preview-frame"),
  logsDrawer: document.getElementById("logs-drawer"),
  logsContent: document.getElementById("logs-content"),
  btnCloseLogs: document.getElementById("btn-close-logs"),
  // SDK Modal
  sdkModal: document.getElementById("sdk-modal"),
  btnCloseSdk: document.getElementById("btn-close-sdk"),
  sdkSnippet: document.getElementById("sdk-snippet"),
  btnCopySdk: document.getElementById("btn-copy-sdk"),
  sdkVmStatus: document.getElementById("sdk-vm-status"),
  sdkExecCmd: document.getElementById("sdk-exec-cmd"),
  btnSdkExec: document.getElementById("btn-sdk-exec"),
  sdkExecOut: document.getElementById("sdk-exec-out"),
  // Overlay & toast
  globalDropOverlay: document.getElementById("global-drop-overlay"),
  toast: document.getElementById("toast"),
};

const QUICK_SNIPPETS = {
  alpine: [
    { label: "Probar Internet", cmd: "wget -qO- http://example.com | head -n 12\n" },
    { label: "apk update", cmd: "apk update\n" },
    { label: "Info Linux", cmd: "uname -a && ip a show eth0 && df -h /\n" },
    { label: "Probar /mnt/host", cmd: "echo 'Escrito desde Alpine WASM!' > /mnt/host/desde-linux.txt && ls -lh /mnt/host\n" },
  ],
  python: [
    {
      label: "Python 3.12 demo",
      cmd: `python3 -c "import sys, platform, math; print('Python', sys.version.split()[0], platform.machine(), 'pi =', round(math.pi, 6))"\n`,
    },
    {
      label: "Fetch Internet (Python)",
      cmd: `python3 -c "import urllib.request; print(urllib.request.urlopen('http://example.com', timeout=10).read().decode()[:320])"\n`,
    },
    {
      label: "SQLite en RAM",
      cmd: `python3 -c "import sqlite3; c=sqlite3.connect(':memory:'); c.execute('create table t(k,v)'); c.execute('insert into t values(?,?)',('engine','node-vmm-wasm')); print(c.execute('select * from t').fetchall())"\n`,
    },
    {
      label: "Exportar JSON a /mnt/host",
      cmd: `python3 -c "import json, os; open('/mnt/host/report.json','w').write(json.dumps({'kernel':os.uname().release,'ok':True},indent=2))" && cat /mnt/host/report.json\n`,
    },
  ],
  debian: [
    { label: "Info Debian", cmd: "uname -a && cat /etc/os-release && df -h /\n" },
    { label: "apt update", cmd: "apt-get update\n" },
    { label: "Perl + Bash", cmd: `perl -e 'printf "Perl %s corriendo en %s!\\n", $^V, $^O' && bash --version | head -n 1\n` },
    { label: "Probar /mnt/host", cmd: "echo 'Hola desde Debian 12 WASM!' > /mnt/host/debian.txt && ls -lh /mnt/host\n" },
  ],
};

function showToast(msg, ms = 3200) {
  el.toast.textContent = msg;
  el.toast.classList.remove("hidden");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.toast.classList.add("hidden"), ms);
}

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(1)} MiB`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stateLabel(st) {
  switch (st) {
    case "preparing":
      return "Preparando";
    case "starting":
      return "Arrancando";
    case "running":
      return "En ejecución";
    case "paused":
      return "Pausada";
    case "exited":
      return "Detenida";
    default:
      return st || "—";
  }
}

function getActiveVm() {
  return state.activeVmId ? state.vms.get(state.activeVmId) || null : null;
}

const TERM_THEMES = {
  dark: {
    background: "#09090b",
    foreground: "#f4f4f5",
    cursor: "#fafafa",
    selectionBackground: "rgba(255, 255, 255, 0.22)",
    black: "#18181b",
    red: "#f87171",
    green: "#4ade80",
    yellow: "#facc15",
    blue: "#60a5fa",
    magenta: "#e4e4e7",
    cyan: "#22d3ee",
    white: "#f4f4f5",
    brightBlack: "#71717a",
    brightRed: "#fca5a5",
    brightGreen: "#86efac",
    brightYellow: "#fde047",
    brightBlue: "#93c5fd",
    brightMagenta: "#fafafa",
    brightCyan: "#67e8f9",
    brightWhite: "#ffffff",
  },
  light: {
    background: "#ffffff",
    foreground: "#18181b",
    cursor: "#09090b",
    selectionBackground: "rgba(24, 24, 27, 0.16)",
    black: "#18181b",
    red: "#dc2626",
    green: "#16a34a",
    yellow: "#ca8a04",
    blue: "#2563eb",
    magenta: "#52525b",
    cyan: "#0891b2",
    white: "#f4f4f5",
    brightBlack: "#71717a",
    brightRed: "#ef4444",
    brightGreen: "#22c55e",
    brightYellow: "#eab308",
    brightBlue: "#3b82f6",
    brightMagenta: "#3f3f46",
    brightCyan: "#06b6d4",
    brightWhite: "#09090b",
  },
};

function applyTheme(theme) {
  const mode = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = mode;
  try {
    localStorage.setItem("node-vmm-theme", mode);
  } catch {}
  if (el.btnThemeToggle) {
    el.btnThemeToggle.textContent = mode === "light" ? "☾" : "☀";
    el.btnThemeToggle.title = mode === "light" ? "Cambiar a tema Oscuro" : "Cambiar a tema Claro";
  }
  if (state.term) {
    state.term.options.theme = TERM_THEMES[mode];
  }
}

const DEFAULT_PREVIEW_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: system-ui, sans-serif; padding: 24px; background: #fafafa; color: #18181b; }
    .card { background: #fff; border: 1px solid #e4e4e7; border-radius: 10px; padding: 18px; }
    code { background: #f4f4f5; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Hola desde Linux en el navegador</h2>
    <p>Este archivo vive en <code>/mnt/host/index.html</code> dentro de tu VM Linux.</p>
    <p id="t"></p>
  </div>
  <script>document.getElementById('t').textContent = 'Renderizado local: ' + new Date().toLocaleTimeString();</script>
</body>
</html>`;

function initTerminal() {
  if (state.term) return;
  const currentTheme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
  const term = new window.Terminal({
    cursorBlink: true,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
    fontSize: 13,
    lineHeight: 1.28,
    scrollback: 5000,
    convertEol: false,
    theme: TERM_THEMES[currentTheme],
  });

  const fitAddon = new window.FitAddon.FitAddon();
  const webLinksAddon = new window.WebLinksAddon.WebLinksAddon();
  term.loadAddon(fitAddon);
  term.loadAddon(webLinksAddon);
  term.open(el.terminalHost);
  fitAddon.fit();

  term.onData((data) => {
    const vm = getActiveVm();
    vm?.write(data);
  });

  const ro = new ResizeObserver(() => {
    if (!state.fitAddon || el.terminalWrap.classList.contains("hidden")) return;
    try {
      state.fitAddon.fit();
    } catch {
      // ignore
    }
  });
  ro.observe(el.terminalHost);

  state.term = term;
  state.fitAddon = fitAddon;
}

function getTerminalGeometry() {
  if (state.term && state.fitAddon && !el.terminalWrap.classList.contains("hidden")) {
    try {
      state.fitAddon.fit();
      return { cols: state.term.cols || 110, rows: state.term.rows || 32 };
    } catch {
      // fallback
    }
  }
  const cols = Math.max(80, Math.floor((window.innerWidth - 360) / 8.1));
  const rows = Math.max(24, Math.floor((window.innerHeight - 140) / 18));
  return { cols, rows };
}

function attachTerminalToVm(vm) {
  initTerminal();
  if (state.detachTerm) {
    state.detachTerm();
    state.detachTerm = null;
  }
  state.term.reset();
  setTimeout(() => {
    try {
      state.fitAddon.fit();
      state.term.focus();
    } catch {
      // ignore
    }
  }, 30);

  if (!vm) return;
  const hist = vm.getHistory();
  if (hist.byteLength > 0) {
    state.term.write(hist);
  }
  state.detachTerm = vm.onOutput((chunk) => {
    state.term.write(chunk);
  });
}

function makeGuiScreenElement() {
  const wrap = document.createElement("div");
  wrap.className = "v86-gui-screen";
  const textLayer = document.createElement("div");
  textLayer.style.whiteSpace = "pre";
  textLayer.style.font = "14px monospace";
  textLayer.style.lineHeight = "14px";
  const canvas = document.createElement("canvas");
  canvas.style.display = "none";
  wrap.append(textLayer, canvas);
  return wrap;
}

function attachActiveViewport(vm) {
  // Disable keyboard/mouse on non-active GUI VMs so only active desktop receives input
  for (const [id, other] of state.vms.entries()) {
    const isThis = Boolean(vm && id === vm.id);
    if (other.display === "vga") {
      other.setKeyboardEnabled(isThis);
      other.setMouseEnabled(isThis);
      const container = state.guiContainers.get(id);
      if (container) {
        container.classList.toggle("hidden", !isThis);
      }
    }
  }

  if (!vm) {
    attachTerminalToVm(null);
    return;
  }

  if (vm.display === "vga") {
    if (state.detachTerm) {
      state.detachTerm();
      state.detachTerm = null;
    }
    el.desktopStage.classList.remove("hidden");
    el.terminalHost.classList.add("hidden");
    const container = state.guiContainers.get(vm.id);
    if (container && container.parentElement !== el.desktopCanvasHost) {
      el.desktopCanvasHost.appendChild(container);
    }
    if (container) {
      container.classList.remove("hidden");
    }
  } else {
    el.desktopStage.classList.add("hidden");
    el.terminalHost.classList.remove("hidden");
    attachTerminalToVm(vm);
  }
}

function renderActiveVm() {
  const vm = getActiveVm();
  if (!vm) {
    el.vmToolbar.classList.add("hidden");
    el.quickBar.classList.add("hidden");
    el.terminalWrap.classList.add("hidden");
    el.emptyState.classList.remove("hidden");
    el.sdkVmStatus.textContent = "Sin VM activa (arrancá una primero)";
    el.btnSdkExec.disabled = true;
    return;
  }

  const s = vm.getStats();
  const isGui = s.display === "vga";
  el.emptyState.classList.add("hidden");
  el.vmToolbar.classList.remove("hidden");
  el.quickBar.classList.toggle("hidden", isGui);
  el.terminalWrap.classList.remove("hidden");
  el.desktopStage.classList.toggle("hidden", !isGui);
  el.terminalHost.classList.toggle("hidden", isGui);

  el.activeStatusDot.className = `status-dot ${s.state}`;
  el.activeVmName.textContent = s.name;
  el.activeVmState.className = `state-badge ${s.state}`;
  el.activeVmState.textContent = stateLabel(s.state);

  const meta = [s.image, `${s.memMiB} MiB RAM · ${s.diskMiB} MiB${isGui ? " (VGA GUI)" : " ext4"}`];
  if (s.cachedDisk) meta.push("caché offline");
  if (s.vmIp) meta.push(`IP ${s.vmIp}`);
  if (s.bootMs) meta.push(`boot ${(s.bootMs / 1000).toFixed(1)}s`);
  if (s.has9p) meta.push("9p /mnt/host");
  if (s.hasSnapshot) meta.push(`snapshot ${(s.snapshotBytes / 1024 / 1024).toFixed(0)} MiB`);
  el.activeVmMeta.innerHTML = meta.map((m) => `<span>${m}</span>`).join("");

  const isRunning = s.state === "running";
  const isPaused = s.state === "paused";
  const isLive = isRunning || isPaused || s.state === "starting";

  el.btnFiles.classList.toggle("hidden", isGui);
  el.btnFiles.disabled = !s.has9p;
  el.btnPreview.classList.toggle("hidden", isGui);
  el.btnPreview.disabled = !s.has9p;
  el.btnSdk.classList.toggle("hidden", isGui);
  el.btnDiskSave.classList.toggle("hidden", !s.canExportDisk);
  el.btnDiskExport.classList.toggle("hidden", !s.canExportDisk);
  el.btnLockMouse.classList.toggle("hidden", !isGui);
  el.btnLockMouse.disabled = !isRunning;
  el.btnFullscreen.classList.toggle("hidden", !isGui);
  el.btnSendEnter.classList.toggle("hidden", !isGui);
  el.btnSendEnter.disabled = !isRunning;
  el.btnVga.classList.toggle("hidden", isGui);
  el.btnCtrlC.classList.toggle("hidden", isGui);

  el.btnSnapSave.disabled = !(isRunning || isPaused);
  el.btnSnapRestore.classList.toggle("hidden", !s.hasSnapshot);
  el.btnSnapExport.disabled = !(isRunning || isPaused);
  el.btnSnapImport.disabled = !(isRunning || isPaused);
  el.btnDiskSave.disabled = !s.canExportDisk;
  el.btnDiskExport.disabled = !s.canExportDisk;
  el.btnPause.classList.toggle("hidden", !isRunning);
  el.btnResume.classList.toggle("hidden", !isPaused);
  el.btnStop.disabled = !isLive;
  el.btnCtrlC.disabled = !isRunning;

  el.sdkVmStatus.textContent = isRunning
    ? `VM activa: ${s.name} (${s.ready ? "lista" : "arrancando..."})`
    : `VM ${s.name} (${stateLabel(s.state)})`;
  el.btnSdkExec.disabled = !isRunning || isGui;

  const snippets = QUICK_SNIPPETS[s.family] || QUICK_SNIPPETS.alpine;
  el.quickButtons.innerHTML = "";
  for (const sn of snippets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quick-chip";
    btn.textContent = sn.label;
    btn.disabled = !isRunning;
    btn.onclick = () => {
      vm.write(sn.cmd);
      state.term?.focus();
    };
    el.quickButtons.appendChild(btn);
  }

  el.logsContent.textContent = s.logs
    .map((entry) => `[${entry.ts.slice(11, 19)}] ${entry.text}`)
    .join("\n");
}

function renderVmList() {
  const list = Array.from(state.vms.values());
  el.vmCount.textContent = String(list.length);
  el.vmList.innerHTML = "";
  if (list.length === 0) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.style.padding = "4px 2px";
    empty.textContent = "Elegí una distro o arrastrá un .ext4 para arrancar.";
    el.vmList.appendChild(empty);
    return;
  }

  for (const vm of list) {
    const s = vm.getStats();
    const card = document.createElement("div");
    card.className = `vm-item${vm.id === state.activeVmId ? " active" : ""}`;
    card.onclick = () => selectVm(vm.id);

    const top = document.createElement("div");
    top.className = "vm-item-top";

    const nameWrap = document.createElement("div");
    nameWrap.className = "vm-item-name";
    const dot = document.createElement("span");
    dot.className = `status-dot ${s.state}`;
    const label = document.createElement("span");
    label.className = "label-text";
    label.textContent = s.name;
    nameWrap.append(dot, label);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "vm-item-delete";
    delBtn.title = "Detener y quitar VM";
    delBtn.textContent = "✕";
    delBtn.onclick = (e) => {
      e.stopPropagation();
      vm.stop();
      const guiEl = state.guiContainers.get(vm.id);
      if (guiEl) {
        guiEl.remove();
        state.guiContainers.delete(vm.id);
      }
      state.vms.delete(vm.id);
      if (state.activeVmId === vm.id) {
        const next = state.vms.keys().next().value || null;
        state.activeVmId = next;
        attachActiveViewport(next ? state.vms.get(next) : null);
      }
      renderVmList();
      renderActiveVm();
    };

    top.append(nameWrap, delBtn);

    const sub = document.createElement("div");
    sub.className = "vm-item-sub";
    const left = document.createElement("span");
    left.textContent = s.image;
    const right = document.createElement("span");
    right.textContent = stateLabel(s.state);
    sub.append(left, right);

    card.append(top, sub);
    el.vmList.appendChild(card);
  }
}

function selectVm(vmId) {
  if (state.activeVmId === vmId) {
    renderVmList();
    renderActiveVm();
    return;
  }
  state.activeVmId = vmId;
  renderVmList();
  renderActiveVm();
  attachActiveViewport(state.vms.get(vmId) || null);
  if (!el.filesDrawer.classList.contains("hidden")) {
    renderSharedFiles();
  }
}

function setProgress(label, pct) {
  el.progressBox.classList.remove("hidden");
  el.progressLabel.textContent = label;
  el.progressPct.textContent = `${Math.round(pct)}%`;
  el.progressBar.style.width = `${Math.max(2, Math.min(100, pct))}%`;
}

function clearProgress() {
  el.progressBox.classList.add("hidden");
  el.progressBar.style.width = "0%";
}

async function launchVm(opts) {
  el.launchBtn.disabled = true;
  el.launchBtn.textContent = "Preparando Linux...";
  setProgress("Cargando kernel + imagen...", 5);

  try {
    const geom = getTerminalGeometry();
    const presetMeta = opts.image ? state.images.find((i) => i.id === opts.image || i.image === opts.image) : null;
    const willBeGui =
      presetMeta?.display === "vga" || Boolean(opts.localFile && opts.localFile.name.toLowerCase().endsWith(".iso"));
    const guiContainer = willBeGui ? makeGuiScreenElement() : null;

    const vm = await createBrowserVm({
      networkRelay: el.vmNet ? el.vmNet.value : "wisps://wisp.mercurywork.shop/",
      ...opts,
      cols: geom.cols,
      rows: geom.rows,
      screenContainer: guiContainer || el.vgaScreen,
      autostart: false,
      onProgress: (p) => {
        if (p.phase === "cache") {
          setProgress(`Caché offline: ${p.label}`, 100);
        } else if (p.phase === "download") {
          const mb = (p.loaded / 1024 / 1024).toFixed(1);
          const tot = p.total ? `/${(p.total / 1024 / 1024).toFixed(1)} MiB` : " MiB";
          setProgress(`Descargando ${p.label} (${mb}${tot})`, p.percent || 25);
        } else if (p.phase === "decompress") {
          setProgress(`Descomprimiendo ${p.label}...`, p.percent || 65);
        }
      },
      onUpdate: () => {
        renderVmList();
        if (state.activeVmId === vm.id) {
          renderActiveVm();
        }
      },
      onLog: () => {
        if (state.activeVmId === vm.id) {
          renderActiveVm();
          el.logsContent.scrollTop = el.logsContent.scrollHeight;
        }
      },
    });

    if (guiContainer) {
      guiContainer.addEventListener("click", () => vm.lockMouse());
      state.guiContainers.set(vm.id, guiContainer);
      el.desktopCanvasHost.appendChild(guiContainer);
    }

    state.vms.set(vm.id, vm);
    selectVm(vm.id);
    vm.start();
    refreshCacheStats();
  } catch (err) {
    showToast(`Error: ${err.message || err}`, 5000);
  } finally {
    clearProgress();
    el.launchBtn.disabled = false;
    el.launchBtn.textContent = "+ Arrancar Linux en Navegador";
  }
}

function renderSharedFiles() {
  const vm = getActiveVm();
  el.filesList.innerHTML = "";
  if (!vm || !vm.getStats().has9p) {
    el.filesList.innerHTML = `<div class="muted">VirtIO-9p no está disponible para esta VM.</div>`;
    return;
  }
  const files = vm.listSharedFiles("/");
  if (files.length === 0) {
    el.filesList.innerHTML = `<div class="muted">Vacío. Subí un archivo o ejecutá <code>echo hi &gt; /mnt/host/test.txt</code> en Linux.</div>`;
    return;
  }
  for (const item of files) {
    const row = document.createElement("div");
    row.className = "file-row";

    const info = document.createElement("div");
    info.className = "file-info";
    const name = document.createElement("div");
    name.className = "file-name";
    name.textContent = item.isDir ? `${item.name}/` : item.name;
    const size = document.createElement("div");
    size.className = "file-size";
    size.textContent = item.isDir ? "Directorio" : `${fmtBytes(item.size)} · ${item.guestPath}`;
    info.append(name, size);

    const actions = document.createElement("div");
    actions.className = "saved-disk-actions";
    if (!item.isDir) {
      const dl = document.createElement("button");
      dl.type = "button";
      dl.className = "btn btn-xs btn-ghost";
      dl.textContent = "Descargar";
      dl.onclick = async () => {
        try {
          const bytes = await vm.readFile(item.path);
          triggerDownload(new Blob([bytes]), item.name);
        } catch (err) {
          showToast(`No se pudo leer ${item.name}: ${err.message}`);
        }
      };
      actions.appendChild(dl);
    }
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "btn btn-xs btn-ghost";
    rm.textContent = "✕";
    rm.title = "Eliminar";
    rm.onclick = () => {
      vm.deleteSharedFile(item.path);
      renderSharedFiles();
    };
    actions.appendChild(rm);

    row.append(info, actions);
    el.filesList.appendChild(row);
  }
}

async function refreshCacheStats() {
  const stats = await getBrowserCacheStats();
  if (!stats.supported) {
    el.cacheStatsLabel.textContent = "Caché offline: no disponible";
  } else if (stats.count === 0) {
    el.cacheStatsLabel.textContent = "Caché offline: vacío (se llena al arrancar)";
  } else {
    el.cacheStatsLabel.textContent = `Caché offline: ${fmtBytes(stats.totalBytes)} (${stats.count} archivos)`;
  }
}

async function refreshSavedDisks() {
  state.savedDisks = await listSavedDisks();
  populateSourceSelect();
  el.savedDisksList.innerHTML = "";
  for (const d of state.savedDisks) {
    const row = document.createElement("div");
    row.className = "saved-disk-row";
    const name = document.createElement("span");
    name.className = "saved-disk-name";
    name.title = `${d.image} · guardado ${d.savedAt}`;
    name.textContent = `${d.name} (${fmtBytes(d.compressedBytes)})`;

    const actions = document.createElement("div");
    actions.className = "saved-disk-actions";
    const bootBtn = document.createElement("button");
    bootBtn.type = "button";
    bootBtn.className = "btn btn-xs btn-ghost";
    bootBtn.textContent = "Arrancar";
    bootBtn.onclick = () => launchVm({ savedDiskId: d.id, name: d.name, memMiB: d.memMiB });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-xs btn-ghost";
    delBtn.textContent = "✕";
    delBtn.title = "Borrar disco guardado";
    delBtn.onclick = async () => {
      await deleteSavedDisk(d.id);
      await refreshSavedDisks();
      showToast(`Disco "${d.name}" eliminado de IndexedDB`);
    };

    actions.append(bootBtn, delBtn);
    row.append(name, actions);
    el.savedDisksList.appendChild(row);
  }
}

function populateSourceSelect() {
  const prev = el.sourceSelect.value;
  el.sourceSelect.innerHTML = "";

  const grpPrebuilt = document.createElement("optgroup");
  grpPrebuilt.label = "Imágenes pre-armadas (node-vmm)";
  for (const img of state.images) {
    const opt = document.createElement("option");
    opt.value = `img:${img.id}`;
    opt.textContent = `${img.label} (${fmtBytes(img.compressedBytes)})`;
    grpPrebuilt.appendChild(opt);
  }
  el.sourceSelect.appendChild(grpPrebuilt);

  if (state.savedDisks.length > 0) {
    const grpSaved = document.createElement("optgroup");
    grpSaved.label = "Guardados en este navegador (IndexedDB)";
    for (const d of state.savedDisks) {
      const opt = document.createElement("option");
      opt.value = `saved:${d.id}`;
      opt.textContent = `${d.name} · ${d.image} (${fmtBytes(d.compressedBytes)})`;
      grpSaved.appendChild(opt);
    }
    el.sourceSelect.appendChild(grpSaved);
  }

  const optLocal = document.createElement("option");
  optLocal.value = "__local__";
  optLocal.textContent = "Archivo local (.ext4 / .ext4.gz / .img / .iso)...";
  el.sourceSelect.appendChild(optLocal);

  if (prev && Array.from(el.sourceSelect.options).some((o) => o.value === prev)) {
    el.sourceSelect.value = prev;
  }
  applySourceUi();
}

function applySourceUi() {
  const val = el.sourceSelect.value;
  const isLocal = val === "__local__";
  el.dropzoneWrap.classList.toggle("hidden", !isLocal);
  if (val.startsWith("img:")) {
    const id = val.slice(4);
    const img = state.images.find((i) => i.id === id);
    if (img) el.vmMem.value = String(img.memMiB);
  }
}

function renderDistroCards() {
  el.distroGrid.innerHTML = "";
  for (const img of state.images) {
    const isGui = img.display === "vga";
    const card = document.createElement("div");
    card.className = `distro-card${isGui ? " gui-card" : ""}`;
    card.innerHTML = `
      <div class="distro-card-top">
        <span class="distro-title">${img.shortLabel}</span>
        <span class="distro-size">${fmtBytes(img.compressedBytes)}</span>
      </div>
      <div class="distro-desc">${img.description}</div>
      <div class="distro-meta">${isGui ? "Escritorio VGA + Mouse" : `${img.diskMiB} MiB ext4`} · ${img.memMiB} MiB RAM</div>
    `;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = img.id === "alpine" || img.id === "kolibri" ? "btn btn-wasm" : "btn btn-ghost";
    btn.id = `hero-boot-${img.id}`;
    btn.textContent = isGui ? `Abrir ${img.shortLabel}` : `Arrancar ${img.shortLabel}`;
    btn.onclick = () => launchVm({ image: img.id, name: `${img.id}-browser`, memMiB: img.memMiB });
    card.appendChild(btn);
    el.distroGrid.appendChild(card);
  }
}

function renderSdkSnippet() {
  const sdkUrl = new URL("sdk/node-vmm-browser.mjs", window.location.href).href;
  el.sdkSnippet.textContent = `<script type="module">
  import { createBrowserVm } from "${sdkUrl}";

  // 1. Arrancá Linux real en el navegador (0 instalación, 0 backend)
  const vm = await createBrowserVm({ image: "alpine", waitForReady: true });

  // 2. Ejecutá comandos y obtené stdout + exitCode
  const { stdout, exitCode } = await vm.exec("uname -a && cat /etc/os-release");
  console.log({ exitCode, stdout });

  // 3. Compartí archivos con Linux via VirtIO-9p (/mnt/host)
  await vm.writeFile("/hola.txt", "Hola desde JavaScript!\\n");
  console.log((await vm.exec("cat /mnt/host/hola.txt")).stdout);

  // 4. Snapshots completos de CPU + RAM en ~200 ms
  const snap = await vm.saveSnapshot();
  await vm.restoreSnapshot(snap.buffer);

  vm.stop();
</script>`;
}

function setLocalFile(file) {
  state.selectedLocalFile = file || null;
  if (file) {
    el.localFileLabel.textContent = `${file.name} (${fmtBytes(file.size)} · listo para montar)`;
  } else {
    el.localFileLabel.textContent = "Se monta 100% local en tu navegador (0 bytes subidos)";
  }
}

async function bootstrap() {
  const savedTheme = (() => {
    try {
      return localStorage.getItem("node-vmm-theme") || "dark";
    } catch {
      return "dark";
    }
  })();
  applyTheme(savedTheme);
  el.btnThemeToggle.onclick = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    applyTheme(next);
  };

  // Register offline + virtual HTTP port proxy Service Worker
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => undefined);
    navigator.serviceWorker.addEventListener("message", async (event) => {
      const msg = event.data;
      if (!msg || msg.type !== "vmm-http-req" || !event.ports?.[0]) return;
      const vm = state.vms.get(msg.vmId);
      if (!vm) {
        event.ports[0].postMessage({ handled: false });
        return;
      }
      try {
        const reply = await vm.httpRequest({
          port: msg.port,
          method: msg.method,
          path: msg.path,
          headers: msg.headers,
          bodyBase64: msg.bodyBase64,
        });
        event.ports[0].postMessage({ handled: true, ...reply });
      } catch (err) {
        event.ports[0].postMessage({ handled: true, error: err.message || String(err) });
      }
    });
  }

  const manifest = await loadBrowserManifest();
  state.manifest = manifest;
  state.images = manifest.images || [];
  el.envMeta.textContent = `${manifest.runtime?.kernel || "Linux 6.6"} · v${manifest.version}`;

  renderDistroCards();
  renderSdkSnippet();
  await refreshSavedDisks();
  await refreshCacheStats();
  renderVmList();
  renderActiveVm();

  el.sourceSelect.addEventListener("change", applySourceUi);

  // Local dropzone + global window drag & drop
  el.dropzone.addEventListener("click", () => el.localFileInput.click());
  el.localFileInput.addEventListener("change", () => setLocalFile(el.localFileInput.files?.[0]));
  el.heroLocalBtn.onclick = () => {
    el.sourceSelect.value = "__local__";
    applySourceUi();
    el.localFileInput.click();
  };

  el.heroMultiBtn.onclick = async () => {
    el.heroMultiBtn.disabled = true;
    showToast("Lanzando 3 instancias Linux en paralelo (Alpine + Python + Debian)...");
    try {
      await launchVm({ image: "alpine", name: "linux-1-alpine", memMiB: 192 });
      await launchVm({ image: "python", name: "linux-2-python", memMiB: 256 });
      await launchVm({ image: "debian", name: "linux-3-debian", memMiB: 320 });
      showToast("3 Linux independientes activos en la barra lateral");
    } finally {
      el.heroMultiBtn.disabled = false;
    }
  };

  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth += 1;
    el.globalDropOverlay.classList.remove("hidden");
  });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el.globalDropOverlay.classList.add("hidden");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.globalDropOverlay.classList.add("hidden");
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    el.sourceSelect.value = "__local__";
    applySourceUi();
    setLocalFile(file);
    showToast(`Archivo listo: ${file.name} — arrancando...`);
    launchVm({ localFile: file, memMiB: Number(el.vmMem.value) });
  });

  // Launch form submit
  el.launchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = el.sourceSelect.value;
    const name = el.vmName.value.trim() || undefined;
    const memMiB = Number(el.vmMem.value) || 256;
    if (val === "__local__") {
      if (!state.selectedLocalFile) {
        showToast("Seleccioná o arrastrá un archivo .ext4, .ext4.gz, .img o .iso");
        return;
      }
      launchVm({ localFile: state.selectedLocalFile, name, memMiB });
      return;
    }
    if (val.startsWith("saved:")) {
      launchVm({ savedDiskId: val.slice(6), name, memMiB });
      return;
    }
    const id = val.startsWith("img:") ? val.slice(4) : "alpine";
    launchVm({ image: id, name, memMiB });
  });

  // Toolbar controls
  el.btnFiles.onclick = () => {
    const willOpen = el.filesDrawer.classList.contains("hidden");
    el.previewDrawer.classList.add("hidden");
    el.btnPreview.classList.remove("active-toggle");
    el.filesDrawer.classList.toggle("hidden", !willOpen);
    el.btnFiles.classList.toggle("active-toggle", willOpen);
    if (willOpen) renderSharedFiles();
  };
  el.btnCloseFiles.onclick = () => {
    el.filesDrawer.classList.add("hidden");
    el.btnFiles.classList.remove("active-toggle");
  };

  const ensureSwController = async (timeoutMs = 2500) => {
    if (!("serviceWorker" in navigator)) return false;
    if (navigator.serviceWorker.controller) return true;
    try {
      await navigator.serviceWorker.ready;
    } catch {
      return false;
    }
    if (navigator.serviceWorker.controller) return true;
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(Boolean(navigator.serviceWorker.controller)), timeoutMs);
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        () => {
          clearTimeout(timer);
          resolve(true);
        },
        { once: true },
      );
    });
  };

  const buildVmWebUrl = (vm, port, guestPath) => {
    const cleanPath = String(guestPath || "/").startsWith("/") ? String(guestPath || "/") : `/${guestPath}`;
    return new URL(`_vm/${encodeURIComponent(vm.id)}/${Number(port) || 8000}${cleanPath}`, window.location.href).href;
  };

  const navigateVmWebFrame = async () => {
    const vm = getActiveVm();
    if (!vm || !vm.getStats().has9p) return;
    const port = Number(el.webPortInput.value) || 8000;
    const guestPath = el.webPathInput.value.trim() || "/";
    const swReady = await ensureSwController();
    if (swReady) {
      const url = buildVmWebUrl(vm, port, guestPath);
      el.previewFrame.removeAttribute("srcdoc");
      el.previewFrame.src = `${url}${url.includes("?") ? "&" : "?"}_t=${Date.now()}`;
      return;
    }
    // Fallback without SW controller: direct VirtIO-9p HTTP fetch -> srcdoc
    const res = await vm.httpRequest({ port, method: "GET", path: guestPath });
    if (res.error) {
      el.previewFrame.srcdoc = `<body style="font-family:system-ui;padding:20px;background:#09090b;color:#fafafa"><h3>Puerto :${port} sin respuesta</h3><pre>${res.error}</pre></body>`;
      return;
    }
    const html = new TextDecoder("utf-8").decode(Uint8Array.from(atob(res.bodyBase64 || ""), (c) => c.charCodeAt(0)));
    el.previewFrame.srcdoc = html;
  };

  const loadPreviewFromVm = async () => {
    const vm = getActiveVm();
    if (!vm || !vm.getStats().has9p) return;
    try {
      const html = await vm.readTextFile("/index.html");
      el.previewCode.value = html;
      el.previewFrame.srcdoc = html;
    } catch {
      if (!el.previewCode.value.trim()) {
        el.previewCode.value = DEFAULT_PREVIEW_HTML;
      }
      el.previewFrame.srcdoc = el.previewCode.value;
    }
  };

  el.btnPreview.onclick = async () => {
    const willOpen = el.previewDrawer.classList.contains("hidden");
    el.filesDrawer.classList.add("hidden");
    el.btnFiles.classList.remove("active-toggle");
    el.previewDrawer.classList.toggle("hidden", !willOpen);
    el.btnPreview.classList.toggle("active-toggle", willOpen);
    if (willOpen && !el.previewCode.value.trim()) {
      el.previewCode.value = DEFAULT_PREVIEW_HTML;
    }
  };
  el.btnClosePreview.onclick = () => {
    el.previewDrawer.classList.add("hidden");
    el.btnPreview.classList.remove("active-toggle");
  };
  el.btnStartWebSrv.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    const port = Number(el.webPortInput.value) || 8000;
    el.btnStartWebSrv.disabled = true;
    el.btnStartWebSrv.textContent = `Levantando :${port}...`;
    try {
      await vm.startDemoWebServer({ port });
      showToast(`Servidor HTTP escuchando dentro de Linux en :${port}`);
      await navigateVmWebFrame();
    } catch (err) {
      showToast(`Error levantando servidor: ${err.message}`);
    } finally {
      el.btnStartWebSrv.disabled = false;
      el.btnStartWebSrv.textContent = `+ Levantar servidor en :${port}`;
    }
  };
  el.webPortInput.addEventListener("input", () => {
    const port = Number(el.webPortInput.value) || 8000;
    el.btnStartWebSrv.textContent = `+ Levantar servidor en :${port}`;
  });
  el.btnWebGo.onclick = () => navigateVmWebFrame();
  el.webPathInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      navigateVmWebFrame();
    }
  });
  el.btnOpenWebTab.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    const swReady = await ensureSwController();
    if (!swReady) {
      showToast("Recargá una vez la página para activar el proxy Service Worker en pestañas nuevas");
      return;
    }
    const port = Number(el.webPortInput.value) || 8000;
    const guestPath = el.webPathInput.value.trim() || "/";
    window.open(buildVmWebUrl(vm, port, guestPath), "_blank", "noopener");
  };
  el.btnPreviewSave.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    const html = el.previewCode.value;
    await vm.writeFile("/index.html", html);
    el.previewFrame.srcdoc = html;
    showToast("Guardado en /mnt/host/index.html y renderizado");
  };
  el.btnPreviewLoad.onclick = async () => {
    await loadPreviewFromVm();
    showToast("Vista previa actualizada desde /mnt/host/index.html");
  };
  el.btnPreviewGenPy.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    el.btnPreviewGenPy.disabled = true;
    try {
      const cmd = `U=$(uname -sr); H=$(hostname); D=$(date); printf '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px/1.5 system-ui,sans-serif;padding:18px;background:#fafafa;color:#18181b;margin:0}.box{background:#fff;border:1px solid #e4e4e7;border-radius:10px;padding:16px}h2{margin:0 0 8px;font-size:16px}pre{background:#f4f4f5;padding:10px;border-radius:6px;overflow:auto;font-size:12px}</style></head><body><div class="box"><h2>Generado en vivo desde Linux (%s)</h2><pre>%s</pre><p style="color:#71717a;margin:8px 0 0">Guest: %s</p></div></body></html>' "$H" "$U" "$D" > /mnt/host/index.html`;
      await vm.exec(cmd, { timeoutMs: 20000 });
      await loadPreviewFromVm();
      showToast("Página generada desde Linux y renderizada en vivo");
    } catch (err) {
      showToast(`Error generando página: ${err.message}`);
    } finally {
      el.btnPreviewGenPy.disabled = false;
    }
  };
  el.btnFilesRefresh.onclick = () => renderSharedFiles();

  el.btnUpload9p.onclick = () => el.upload9pInput.click();
  el.upload9pInput.addEventListener("change", async () => {
    const vm = getActiveVm();
    const files = Array.from(el.upload9pInput.files || []);
    el.upload9pInput.value = "";
    if (!vm || files.length === 0) return;
    for (const file of files) {
      const buf = await file.arrayBuffer();
      await vm.writeFile(`/${file.name}`, new Uint8Array(buf));
    }
    renderSharedFiles();
    showToast(`${files.length} archivo(s) subidos a /mnt/host/`);
  });

  el.btnCreateSample9p.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    await vm.writeFile("/hello.txt", `Hola desde el navegador (${new Date().toISOString()})!\n`);
    renderSharedFiles();
    showToast("Creado /mnt/host/hello.txt");
  };

  // Snapshots
  el.btnSnapSave.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    try {
      const res = await vm.saveSnapshot();
      showToast(`Snapshot RAM guardado (${fmtBytes(res.bytes)} en ${res.ms} ms)`);
    } catch (err) {
      showToast(`Error snapshot: ${err.message}`);
    }
  };
  el.btnSnapRestore.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    try {
      const res = await vm.restoreSnapshot();
      showToast(`Snapshot RAM restaurado en ${res.ms} ms`);
    } catch (err) {
      showToast(`Error restaurando snapshot: ${err.message}`);
    }
  };
  el.btnSnapExport.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    try {
      showToast("Comprimiendo snapshot RAM (.v86state.gz)...");
      const blob = await vm.exportSnapshotBlob({ compress: true });
      triggerDownload(blob, `${vm.name}.v86state.gz`);
      showToast(`Snapshot exportado (${fmtBytes(blob.size)})`);
    } catch (err) {
      showToast(`Error exportando snapshot: ${err.message}`);
    }
  };
  el.btnSnapImport.onclick = () => el.snapFileInput.click();
  el.snapFileInput.addEventListener("change", async () => {
    const vm = getActiveVm();
    const file = el.snapFileInput.files?.[0];
    el.snapFileInput.value = "";
    if (!vm || !file) return;
    try {
      const res = await vm.importSnapshot(file);
      showToast(`Snapshot "${file.name}" restaurado en ${res.ms} ms`);
    } catch (err) {
      showToast(`Error importando snapshot: ${err.message}`);
    }
  });

  // Disk persistence & export
  el.btnDiskSave.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    try {
      showToast("Guardando disco ext4 en IndexedDB...");
      const saved = await vm.saveDiskToStorage(vm.name);
      await refreshSavedDisks();
      showToast(`Disco "${saved.name}" persistido (${fmtBytes(saved.compressedBytes)} en IndexedDB)`);
    } catch (err) {
      showToast(`Error guardando disco: ${err.message}`);
    }
  };
  el.btnDiskExport.onclick = async () => {
    const vm = getActiveVm();
    if (!vm) return;
    try {
      const blob = await vm.exportDiskBlob({ compress: false });
      triggerDownload(blob, `${vm.name}.ext4`);
      showToast(`Disco ${vm.name}.ext4 descargado (${fmtBytes(blob.size)})`);
    } catch (err) {
      showToast(`Error exportando disco: ${err.message}`);
    }
  };

  // Lifecycle & Desktop GUI controls
  el.btnLockMouse.onclick = () => getActiveVm()?.lockMouse();
  el.btnSendEnter.onclick = () => getActiveVm()?.pressEnter();
  el.btnFullscreen.onclick = () => {
    const vm = getActiveVm();
    const target = (vm && state.guiContainers.get(vm.id)) || el.desktopCanvasHost;
    if (target?.requestFullscreen) target.requestFullscreen().catch(() => undefined);
  };
  el.btnVga.onclick = () => el.vgaDrawer.classList.toggle("hidden");
  el.btnCloseVga.onclick = () => el.vgaDrawer.classList.add("hidden");
  el.btnLogs.onclick = () => el.logsDrawer.classList.toggle("hidden");
  el.btnCloseLogs.onclick = () => el.logsDrawer.classList.add("hidden");
  el.btnPause.onclick = () => getActiveVm()?.pause();
  el.btnResume.onclick = () => getActiveVm()?.resume();
  el.btnRestart.onclick = () => {
    const vm = getActiveVm();
    if (!vm) return;
    vm.restart(getTerminalGeometry());
  };
  el.btnStop.onclick = () => getActiveVm()?.stop();
  el.btnCtrlC.onclick = () => {
    getActiveVm()?.sendCtrlC();
    state.term?.focus();
  };

  // Cache clear
  el.btnClearCache.onclick = async () => {
    await clearBrowserCache();
    await refreshCacheStats();
    showToast("Caché offline vaciado");
  };

  // SDK modal + live vm.exec() runner
  const openSdk = () => {
    renderActiveVm();
    el.sdkModal.classList.remove("hidden");
  };
  el.btnSdk.onclick = openSdk;
  el.btnOpenSdkEmpty.onclick = openSdk;
  el.heroSdkBtn.onclick = openSdk;
  el.btnCloseSdk.onclick = () => el.sdkModal.classList.add("hidden");
  el.sdkModal.addEventListener("click", (e) => {
    if (e.target === el.sdkModal) el.sdkModal.classList.add("hidden");
  });
  el.btnCopySdk.onclick = async () => {
    await navigator.clipboard.writeText(el.sdkSnippet.textContent);
    showToast("Snippet ESM copiado al portapapeles");
  };
  el.btnSdkExec.onclick = async () => {
    const vm = getActiveVm();
    const cmd = el.sdkExecCmd.value.trim();
    if (!vm || !cmd) return;
    el.btnSdkExec.disabled = true;
    el.sdkExecOut.textContent = "// Ejecutando dentro de Linux WASM...";
    try {
      const res = await vm.exec(cmd, { timeoutMs: 30000 });
      el.sdkExecOut.textContent = JSON.stringify(res, null, 2);
      if (!el.filesDrawer.classList.contains("hidden")) {
        renderSharedFiles();
      }
    } catch (err) {
      el.sdkExecOut.textContent = `Error: ${err.message || err}`;
    } finally {
      el.btnSdkExec.disabled = false;
    }
  };

  // Deep-link support: ?image=alpine&autostart=1
  const params = new URLSearchParams(window.location.search);
  const autoImage = params.get("image");
  if (autoImage && params.get("autostart") !== "0") {
    const found = state.images.find((i) => i.id === autoImage || i.image === autoImage);
    if (found) {
      launchVm({ image: found.id, name: `${found.id}-browser`, memMiB: found.memMiB });
    }
  }
}

bootstrap().catch((err) => {
  console.error(err);
  el.envMeta.textContent = `Error inicializando: ${err.message || err}`;
});
