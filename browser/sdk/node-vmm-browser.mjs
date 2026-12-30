/**
 * node-vmm-browser — Zero-install WebAssembly Linux microVM SDK for browsers.
 *
 * Runs real Linux 6.6 + ext4 images built by `node-vmm` 100% client-side in
 * WebAssembly (v86), with zero server or native hypervisor required:
 *   - Prebuilt gzipped ext4 images (Alpine 3.20, Python 3.12, Debian 12 Slim)
 *   - Automatic Cache API offline caching (0 bytes downloaded on repeat visits)
 *   - Local .ext4 / .ext4.gz / .img / .iso mounting with zero upload
 *   - Bidirectional VirtIO-9p host<->guest shared filesystem at /mnt/host
 *   - Programmatic `vm.exec(cmd)` with exact stdout + exitCode
 *   - In-memory & downloadable gzipped CPU+RAM snapshots (~200 ms restore)
 *   - IndexedDB persistent disk storage & raw .ext4 disk export
 */

export const DEFAULT_BASE_URL = new URL("../", import.meta.url).href;
export const CACHE_NAME = "node-vmm-browser-v1";
const IDB_NAME = "node-vmm-browser-storage-v1";
const IDB_STORE = "disks";
const MAX_HISTORY_BYTES = 256 * 1024;
const READY_OSC = "\x1b]0;node-vmm-ready\x07";

const manifestCache = new Map();
const v86CtorCache = new Map();

function resolveUrl(relOrAbs, baseUrl = DEFAULT_BASE_URL) {
  return new URL(relOrAbs, baseUrl).href;
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function safeHostname(name) {
  return (
    String(name || "node-vmm")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 28) || "node-vmm"
  );
}

function isGzipBytes(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return u8.byteLength >= 2 && u8[0] === 0x1f && u8[1] === 0x8b;
}

async function openCacheSafe() {
  try {
    if (typeof caches !== "undefined") {
      return await caches.open(CACHE_NAME);
    }
  } catch {
    // Cache API unavailable (e.g., file:// or restricted context)
  }
  return null;
}

export async function getBrowserCacheStats() {
  const cache = await openCacheSafe();
  if (!cache) {
    return { supported: false, count: 0, totalBytes: 0, entries: [] };
  }
  const keys = await cache.keys();
  const entries = [];
  let totalBytes = 0;
  for (const req of keys) {
    const res = await cache.match(req);
    if (!res) continue;
    const lenHeader = res.headers.get("Content-Length");
    let bytes = lenHeader ? Number(lenHeader) : 0;
    if (!bytes) {
      const blob = await res.blob();
      bytes = blob.size;
    }
    totalBytes += bytes;
    entries.push({ url: req.url, bytes });
  }
  return { supported: true, count: entries.length, totalBytes, entries };
}

export async function clearBrowserCache() {
  try {
    if (typeof caches !== "undefined") {
      return await caches.delete(CACHE_NAME);
    }
  } catch {
    // ignore
  }
  return false;
}

export async function fetchCachedBuffer(url, { label = url, onProgress, bypassCache = false, expectedBytes = 0 } = {}) {
  const cache = bypassCache ? null : await openCacheSafe();
  if (cache) {
    const hit = await cache.match(url);
    if (hit && hit.ok) {
      const buffer = await hit.arrayBuffer();
      onProgress?.({
        phase: "cache",
        label,
        loaded: buffer.byteLength,
        total: buffer.byteLength,
        percent: 100,
        cached: true,
      });
      return { buffer, cached: true };
    }
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudo descargar ${label} (${res.status} ${res.statusText})`);
  }

  const total = Number(res.headers.get("Content-Length")) || expectedBytes || 0;
  let buffer;

  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress?.({
        phase: "download",
        label,
        loaded,
        total,
        percent: total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0,
        cached: false,
      });
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = merged.buffer;
  } else {
    buffer = await res.arrayBuffer();
    onProgress?.({
      phase: "download",
      label,
      loaded: buffer.byteLength,
      total: buffer.byteLength,
      percent: 100,
      cached: false,
    });
  }

  if (cache) {
    try {
      await cache.put(
        url,
        new Response(buffer.slice(0), {
          headers: {
            "Content-Type": res.headers.get("Content-Type") || "application/octet-stream",
            "Content-Length": String(buffer.byteLength),
          },
        }),
      );
    } catch {
      // Quota exceeded or opaque storage; continue without caching
    }
  }

  return { buffer, cached: false };
}

export async function gunzipBuffer(gzInput, { expectedBytes = 0, label = "imagen", onProgress } = {}) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Este navegador no soporta DecompressionStream('gzip'). Usá Chrome, Edge, Safari 16.4+ o Firefox 113+.");
  }
  const sourceBlob = gzInput instanceof Blob ? gzInput : new Blob([gzInput]);
  const stream = sourceBlob.stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();

  if (expectedBytes > 0) {
    let out = new Uint8Array(expectedBytes);
    let offset = 0;
    let lastEmit = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > out.byteLength) {
        const grown = new Uint8Array(Math.max(out.byteLength * 2, offset + value.byteLength));
        grown.set(out.subarray(0, offset));
        out = grown;
      }
      out.set(value, offset);
      offset += value.byteLength;
      const now = performance.now();
      if (now - lastEmit > 80) {
        lastEmit = now;
        onProgress?.({
          phase: "decompress",
          label,
          loaded: offset,
          total: expectedBytes,
          percent: Math.min(100, Math.round((offset / expectedBytes) * 100)),
          cached: false,
        });
      }
    }
    onProgress?.({
      phase: "decompress",
      label,
      loaded: offset,
      total: offset,
      percent: 100,
      cached: false,
    });
    return offset === out.byteLength ? out.buffer : out.slice(0, offset).buffer;
  }

  const chunks = [];
  let totalRead = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalRead += value.byteLength;
    onProgress?.({
      phase: "decompress",
      label,
      loaded: totalRead,
      total: 0,
      percent: 0,
      cached: false,
    });
  }
  const merged = new Uint8Array(totalRead);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

export async function gzipBuffer(rawInput) {
  if (typeof CompressionStream === "undefined") {
    return rawInput instanceof Uint8Array ? rawInput : new Uint8Array(rawInput);
  }
  const blob = rawInput instanceof Blob ? rawInput : new Blob([rawInput]);
  const stream = blob.stream().pipeThrough(new CompressionStream("gzip"));
  const compressedBuf = await new Response(stream).arrayBuffer();
  return new Uint8Array(compressedBuf);
}

// --- IndexedDB persistent browser disk storage ---

function openDiskDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB no disponible en este navegador"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
  });
}

export async function saveDiskToBrowserStorage(slotId, rawArrayBuffer, meta = {}) {
  const cleanId = safeHostname(slotId);
  const compressed = await gzipBuffer(rawArrayBuffer);
  const db = await openDiskDb();
  const record = {
    id: cleanId,
    name: meta.name || cleanId,
    image: meta.image || "saved-disk",
    family: meta.family || "alpine",
    memMiB: meta.memMiB || 256,
    uncompressedBytes: rawArrayBuffer.byteLength,
    compressedBytes: compressed.byteLength,
    savedAt: new Date().toISOString(),
    data: compressed,
  };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Error guardando disco en IndexedDB"));
  });
  db.close();
  return {
    id: record.id,
    name: record.name,
    image: record.image,
    family: record.family,
    memMiB: record.memMiB,
    uncompressedBytes: record.uncompressedBytes,
    compressedBytes: record.compressedBytes,
    savedAt: record.savedAt,
  };
}

export async function listSavedDisks() {
  try {
    const db = await openDiskDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows
      .map(({ data: _omit, ...meta }) => meta)
      .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  } catch {
    return [];
  }
}

export async function loadDiskFromBrowserStorage(slotId, { onProgress } = {}) {
  const db = await openDiskDb();
  const record = await new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const req = tx.objectStore(IDB_STORE).get(slotId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (!record) {
    throw new Error(`No existe el disco guardado "${slotId}"`);
  }
  const buffer = isGzipBytes(record.data)
    ? await gunzipBuffer(record.data, {
        expectedBytes: record.uncompressedBytes,
        label: `disco ${record.name}`,
        onProgress,
      })
    : record.data.buffer.slice(record.data.byteOffset, record.data.byteOffset + record.data.byteLength);
  return {
    meta: {
      id: record.id,
      name: record.name,
      image: record.image,
      family: record.family,
      memMiB: record.memMiB,
      uncompressedBytes: buffer.byteLength,
      compressedBytes: record.compressedBytes,
      savedAt: record.savedAt,
    },
    buffer,
  };
}

export async function deleteSavedDisk(slotId) {
  const db = await openDiskDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).delete(slotId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

// --- Manifest & V86 Loader ---

export async function loadBrowserManifest(baseUrl = DEFAULT_BASE_URL) {
  const url = resolveUrl("manifest.json", baseUrl);
  if (manifestCache.has(url)) {
    return manifestCache.get(url);
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudo cargar manifest.json desde ${url} (${res.status})`);
  }
  const data = await res.json();
  manifestCache.set(url, data);
  return data;
}

export async function listBrowserImages(baseUrl = DEFAULT_BASE_URL) {
  const manifest = await loadBrowserManifest(baseUrl);
  return manifest.images || [];
}

async function loadV86Constructor(manifest, baseUrl) {
  if (typeof globalThis.V86 === "function") {
    return globalThis.V86;
  }
  const modUrl = resolveUrl(manifest.assets.libv86 || "vendor/libv86.mjs", baseUrl);
  if (!v86CtorCache.has(modUrl)) {
    v86CtorCache.set(
      modUrl,
      import(modUrl).then((m) => m.V86 || m.default),
    );
  }
  const ctor = await v86CtorCache.get(modUrl);
  if (typeof ctor !== "function") {
    throw new Error(`No se pudo cargar V86 desde ${modUrl}`);
  }
  return ctor;
}

// --- BrowserVm Class ---

export class BrowserVm {
  constructor(config) {
    this.id = config.id;
    this.name = config.name;
    this.image = config.image;
    this.imageId = config.imageId || null;
    this.family = config.family || "alpine";
    this.display = config.display || "serial"; // "serial" | "vga"
    this.bootMedium = config.bootMedium || "linux-ext4"; // "linux-ext4" | "linux-cdrom" | "floppy" | "cdrom"
    this.customCmdline = config.customCmdline || null;
    this.networkRelay = config.networkRelay !== undefined ? config.networkRelay : "wisps://wisp.mercurywork.shop/";
    this.vmIp = config.vmIp || "192.168.86.100";
    this.source = config.source; // "prebuilt" | "saved-disk" | "local-ext4" | "local-iso"
    this.memMiB = config.memMiB || 256;
    this.diskSizeBytes = config.diskSizeBytes || 0;
    this.diskMiB = Math.max(1, Math.round(this.diskSizeBytes / (1024 * 1024)));
    this.cols = config.cols || 110;
    this.rows = config.rows || 32;
    this.baseUrl = config.baseUrl || DEFAULT_BASE_URL;
    this.manifest = config.manifest;
    this.V86 = config.V86;
    this.screenContainer = config.screenContainer || null;
    this.bootBuffers = config.bootBuffers; // { bios, vgaBios, kernel, initramfs }
    this.hdaBuffer = config.hdaBuffer || null; // ArrayBuffer (writable in-place!)
    this.floppyBuffer = config.floppyBuffer || null;
    this.cdromBuffer = config.cdromBuffer || null;
    this.localFile = config.localFile || null; // File/Blob for large local ext4/iso
    this.cachedDisk = Boolean(config.cachedDisk);

    this.state = "preparing";
    this.ready = false;
    this.bootStartedAt = performance.now();
    this.bootMs = null;
    this.bytesRead = 0;
    this.bytesWritten = 0;
    this.snapshotBuffer = null;
    this.snapshotSavedAt = null;
    this.emulator = null;

    this.logs = [];
    this.historyChunks = [];
    this.historyBytes = 0;
    this.pendingBytes = [];
    this.flushScheduled = false;
    this.outputListeners = new Set();
    this.textListeners = new Set();
    this.updateListeners = new Set();
    this.logListeners = new Set();

    this._decoder = new TextDecoder("utf-8", { fatal: false });
    this._serialTail = "";
    this._readyResolvers = [];
    this._execQueue = Promise.resolve();

    if (typeof config.onUpdate === "function") this.updateListeners.add(config.onUpdate);
    if (typeof config.onLog === "function") this.logListeners.add(config.onLog);
    if (typeof config.onOutput === "function") this.outputListeners.add(config.onOutput);
  }

  _emitUpdate() {
    for (const fn of this.updateListeners) {
      try {
        fn(this);
      } catch {
        // ignore listener errors
      }
    }
  }

  pushLog(text) {
    const entry = { ts: new Date().toISOString(), text: String(text) };
    this.logs.push(entry);
    if (this.logs.length > 100) {
      this.logs.splice(0, this.logs.length - 100);
    }
    for (const fn of this.logListeners) {
      try {
        fn(entry, this);
      } catch {
        // ignore
      }
    }
  }

  pushTerminalText(text) {
    this._emitBytes(new TextEncoder().encode(text));
  }

  _emitBytes(uint8) {
    if (!uint8 || uint8.byteLength === 0) return;
    this.historyChunks.push(uint8);
    this.historyBytes += uint8.byteLength;
    while (this.historyBytes > MAX_HISTORY_BYTES && this.historyChunks.length > 1) {
      const removed = this.historyChunks.shift();
      this.historyBytes -= removed.byteLength;
    }
    for (const fn of this.outputListeners) {
      try {
        fn(uint8);
      } catch {
        // ignore
      }
    }
    const decoded = this._decoder.decode(uint8, { stream: true });
    if (decoded) {
      if (!this.ready) {
        this._serialTail = (this._serialTail + decoded).slice(-2048);
        if (
          this._serialTail.includes(READY_OSC) ||
          /(?:~#|\/ #|root@[^:]+:[^#]*# )/.test(this._serialTail)
        ) {
          this._markReady();
        }
      }
      for (const fn of this.textListeners) {
        try {
          fn(decoded);
        } catch {
          // ignore
        }
      }
    }
  }

  _markReady() {
    if (this.ready) return;
    this.ready = true;
    this.bootMs = Math.round(performance.now() - this.bootStartedAt);
    this.pushLog(`Linux listo en ${(this.bootMs / 1000).toFixed(2)} s (VirtIO-9p /mnt/host activo)`);
    const resolvers = this._readyResolvers.splice(0);
    for (const res of resolvers) res(this);
    this._emitUpdate();
  }

  onOutput(fn) {
    this.outputListeners.add(fn);
    return () => this.outputListeners.delete(fn);
  }

  onUpdate(fn) {
    this.updateListeners.add(fn);
    return () => this.updateListeners.delete(fn);
  }

  onLog(fn) {
    this.logListeners.add(fn);
    return () => this.logListeners.delete(fn);
  }

  getHistory() {
    if (this.historyChunks.length === 0) return new Uint8Array(0);
    const out = new Uint8Array(this.historyBytes);
    let offset = 0;
    for (const chunk of this.historyChunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  getStats() {
    return {
      id: this.id,
      name: this.name,
      image: this.image,
      imageId: this.imageId,
      family: this.family,
      display: this.display,
      bootMedium: this.bootMedium,
      source: this.source,
      state: this.state,
      ready: this.ready,
      memMiB: this.memMiB,
      diskMiB: this.diskMiB,
      diskSizeBytes: this.diskSizeBytes,
      bytesRead: this.bytesRead,
      bytesWritten: this.bytesWritten,
      bootMs: this.bootMs,
      cachedDisk: this.cachedDisk,
      hasSnapshot: Boolean(this.snapshotBuffer),
      snapshotBytes: this.snapshotBuffer ? this.snapshotBuffer.byteLength : 0,
      has9p: this.bootMedium === "linux-ext4" && Boolean(this.emulator?.fs9p),
      networkRelay: this.networkRelay || null,
      vmIp: this.networkRelay ? this.vmIp : null,
      canExportDisk: this.bootMedium === "linux-ext4",
      logs: this.logs.slice(-50),
    };
  }

  buildCmdline() {
    const host = safeHostname(this.name);
    const shellCmd = [
      `echo ${host}>/proc/sys/kernel/hostname`,
      `export TERM=xterm-256color HOME=/root LANG=C.UTF-8 PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
      `stty rows ${this.rows} cols ${this.cols} 2>/dev/null||true`,
      `cd /root 2>/dev/null||cd /`,
      `printf '\\033]0;node-vmm-ready\\007'`,
      `[ -x /bin/bash ]&&exec /bin/bash -i;exec /bin/sh -i`,
    ].join(";");
    const args = [
      "console=ttyS0,115200",
      "noapic",
      "acpi=off",
      "tsc=reliable",
      "mitigations=off",
      "random.trust_cpu=on",
      "quiet",
      "loglevel=3",
      "node_vmm.interactive=1",
      `node_vmm.epoch=${Math.floor(Date.now() / 1000)}`,
      `node_vmm.tty_cols=${this.cols}`,
      `node_vmm.tty_rows=${this.rows}`,
      `node_vmm.cmd_b64=${toBase64Utf8(shellCmd)}`,
    ];
    if (this.networkRelay) {
      args.push(
        "node_vmm.iface=eth0",
        `node_vmm.ip=${this.vmIp}/24`,
        "node_vmm.gw=192.168.86.1",
        "node_vmm.dns=192.168.86.1",
      );
    }
    return args.join(" ");
  }

  start() {
    this.bootStartedAt = performance.now();
    this.state = "starting";
    this.ready = false;
    this._serialTail = "";
    this.bootMs = null;
    this.bytesRead = 0;
    this.bytesWritten = 0;

    const originLabel =
      this.source === "local-iso"
        ? `ISO local (${this.localFile?.name || "disco.iso"}, sin subir)`
        : this.source === "local-ext4"
          ? `imagen local (${this.localFile?.name || "disk.ext4"}, sin subir)`
          : this.source === "saved-disk"
            ? `disco persistente en IndexedDB (${this.name})`
            : `${this.image} (${this.diskMiB} MiB ext4 · ${this.cachedDisk ? "caché offline" : "descargado + cacheado"})`;

    this.pushLog(`Arrancando ${this.name} en WebAssembly: ${originLabel}`);
    this.pushTerminalText(
      `\x1b[1m[node-vmm · Browser WASM]\x1b[0m Arrancando \x1b[1m${this.name}\x1b[0m (${this.memMiB} MiB RAM · 0 instalación · 0 servidor)\r\n` +
        `\x1b[90m  Origen: ${originLabel}\x1b[0m\r\n` +
        `\x1b[90m  Kernel: Linux 6.6 x86 + ext4 + VirtIO-9p (/mnt/host)\x1b[0m\r\n`,
    );

    const isGui = this.display === "vga";
    const opts = {
      wasm_path: resolveUrl(this.manifest.assets.wasm || "vendor/v86.wasm", this.baseUrl),
      memory_size: this.memMiB * 1024 * 1024,
      vga_memory_size: (isGui ? 8 : 4) * 1024 * 1024,
      bios: { buffer: this.bootBuffers.bios.slice(0) },
      vga_bios: { buffer: this.bootBuffers.vgaBios.slice(0) },
      autostart: true,
      disable_keyboard: !isGui,
      disable_mouse: !isGui,
      disable_speaker: true,
    };

    if (this.screenContainer) {
      opts.screen_container = this.screenContainer;
    }

    if (this.networkRelay) {
      opts.net_device = {
        type: this.bootMedium === "linux-ext4" ? "virtio" : "ne2k",
        relay_url: this.networkRelay,
        router_ip: "192.168.86.1",
        vm_ip: this.vmIp,
        dns_method: this.networkRelay === "fetch" ? "static" : "doh",
      };
    }

    if (this.bootMedium === "floppy") {
      opts.fda = { buffer: this.floppyBuffer.slice(0) };
      opts.boot_order = 0x312; // Floppy -> CD -> HD
    } else if (this.bootMedium === "linux-cdrom") {
      opts.bzimage = { buffer: this.bootBuffers.kernel.slice(0) };
      opts.initrd = { buffer: this.bootBuffers.initramfs.slice(0) };
      opts.cmdline = this.customCmdline || "loglevel=3 cde noapic acpi=off vga=791";
      opts.cdrom = { buffer: this.cdromBuffer.slice(0) };
      opts.boot_order = 0x213;
    } else if (this.bootMedium === "cdrom" || this.source === "local-iso") {
      opts.cdrom = this.cdromBuffer
        ? { buffer: this.cdromBuffer.slice(0) }
        : { buffer: this.localFile, async: true };
      opts.boot_order = 0x213; // CD -> Floppy -> HD
    } else {
      opts.bzimage = { buffer: this.bootBuffers.kernel.slice(0) };
      opts.initrd = { buffer: this.bootBuffers.initramfs.slice(0) };
      opts.cmdline = this.buildCmdline();
      opts.filesystem = {};
      if (this.hdaBuffer) {
        opts.hda = { buffer: this.hdaBuffer };
      } else if (this.localFile) {
        opts.hda = { buffer: this.localFile, async: true };
      }
    }

    const emulator = new this.V86(opts);
    this.emulator = emulator;

    let seenFirstByte = false;
    let lastStatsEmit = 0;

    emulator.add_listener("emulator-started", () => {
      this.state = "running";
      this.pushLog(
        isGui
          ? "Motor v86 WASM gráfico en ejecución (VGA + mouse + teclado activos)"
          : "Motor v86 WASM en ejecución (booteando Linux 6.6...)",
      );
      if (isGui) {
        this.bootMs = Math.round(performance.now() - this.bootStartedAt);
        this.ready = true;
        // Auto-send Enter after 1.5s on boot menus (KolibriOS / TinyCore Syslinux) so desktop opens faster
        setTimeout(() => {
          if (this.emulator && this.state === "running") {
            this.pressEnter();
          }
        }, 1600);
      }
      this._emitUpdate();
    });

    emulator.add_listener("ide-read-end", (args) => {
      const bytes = Array.isArray(args) ? Number(args[1] || 0) : 0;
      if (bytes > 0) {
        this.bytesRead += bytes;
        const now = performance.now();
        if (now - lastStatsEmit > 350) {
          lastStatsEmit = now;
          this._emitUpdate();
        }
      }
    });

    emulator.add_listener("ide-write-end", (args) => {
      const bytes = Array.isArray(args) ? Number(args[1] || 0) : 0;
      if (bytes > 0) {
        this.bytesWritten += bytes;
      }
    });

    emulator.add_listener("serial0-output-byte", (byte) => {
      if (!seenFirstByte) {
        seenFirstByte = true;
        this.pushLog(`Primer byte en consola serial (${((performance.now() - this.bootStartedAt) / 1000).toFixed(2)} s)`);
      }
      this.pendingBytes.push(byte & 0xff);
      if (!this.flushScheduled) {
        this.flushScheduled = true;
        queueMicrotask(() => {
          this.flushScheduled = false;
          if (this.pendingBytes.length === 0) return;
          const chunk = new Uint8Array(this.pendingBytes);
          this.pendingBytes.length = 0;
          this._emitBytes(chunk);
        });
      }
    });

    this._emitUpdate();
    return this;
  }

  waitUntilReady(timeoutMs = 60000) {
    if (this.ready) return Promise.resolve(this);
    if (this.state === "exited") {
      return Promise.reject(new Error("La VM está detenida"));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this._readyResolvers.indexOf(onReady);
        if (idx >= 0) this._readyResolvers.splice(idx, 1);
        reject(new Error(`Timeout esperando a que Linux arranque (${timeoutMs} ms)`));
      }, timeoutMs);
      const onReady = (vm) => {
        clearTimeout(timer);
        resolve(vm);
      };
      this._readyResolvers.push(onReady);
    });
  }

  write(data) {
    if (!this.emulator || this.state !== "running") return false;
    this.emulator.serial0_send(String(data));
    return true;
  }

  sendCtrlC() {
    return this.write("\x03");
  }

  lockMouse() {
    if (this.emulator && typeof this.emulator.lock_mouse === "function") {
      this.emulator.lock_mouse();
    }
  }

  setKeyboardEnabled(enabled) {
    if (this.emulator && typeof this.emulator.keyboard_set_status === "function") {
      this.emulator.keyboard_set_status(Boolean(enabled));
    }
  }

  setMouseEnabled(enabled) {
    if (this.emulator && typeof this.emulator.mouse_set_status === "function") {
      this.emulator.mouse_set_status(Boolean(enabled));
    }
  }

  sendScancodes(codes) {
    if (this.emulator && typeof this.emulator.keyboard_send_scancodes === "function") {
      this.emulator.keyboard_send_scancodes(codes);
    }
  }

  pressEnter() {
    this.sendScancodes([0x1c, 0x9c]);
  }

  resize(cols, rows) {
    if (cols) this.cols = cols;
    if (rows) this.rows = rows;
    if (this.ready && this.state === "running") {
      this.write(`stty rows ${this.rows} cols ${this.cols}\n`);
    }
  }

  exec(command, { timeoutMs = 30000 } = {}) {
    const run = async () => {
      await this.waitUntilReady(Math.max(timeoutMs, 45000));
      if (!this.emulator || this.state !== "running") {
        throw new Error("La VM no está en ejecución");
      }

      const tok = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      const beginMarker = `__NVB_${tok}__`;
      const endRe = new RegExp(`(?:\\r?\\n)?__NVE_${tok}_(\\d+)__\\r?\\n`);
      const t0 = performance.now();

      return await new Promise((resolve, reject) => {
        let acc = "";
        let started = false;
        let finished = false;

        const cleanup = () => {
          finished = true;
          clearTimeout(timer);
          this.textListeners.delete(onText);
        };

        const timer = setTimeout(() => {
          cleanup();
          reject(new Error(`Timeout ejecutando comando en VM (${timeoutMs} ms)`));
        }, timeoutMs);

        const onText = (chunk) => {
          if (finished) return;
          acc += chunk;

          if (!started) {
            const idx = acc.indexOf(beginMarker);
            if (idx === -1) return;
            const after = acc.slice(idx + beginMarker.length);
            const nl = after.indexOf("\n");
            if (nl === -1) return;
            started = true;
            acc = after.slice(nl + 1);
          }

          const match = endRe.exec(acc);
          if (match) {
            const rawOut = acc.slice(0, match.index).replace(/\r\n/g, "\n").replace(/\r/g, "");
            const exitCode = Number(match[1]);
            cleanup();
            resolve({
              stdout: rawOut,
              exitCode,
              durationMs: Math.round(performance.now() - t0),
            });
          }
        };

        this.textListeners.add(onText);
        const safeCmd = String(command).replace(/\r?\n/g, "; ");
        const line = `stty -echo 2>/dev/null; printf '__NVB_%s__\\n' '${tok}'; ( ${safeCmd} ) 2>&1; __ec=$?; printf '\\n__NVE_%s_%s__\\n' '${tok}' "$__ec"; stty echo 2>/dev/null\n`;
        this.write(line);
      });
    };

    const next = this._execQueue.then(run, run);
    this._execQueue = next.catch(() => undefined);
    return next;
  }

  // --- VirtIO-9p Bidirectional Host<->Guest Shared Files (/mnt/host) ---

  _requireFs9p() {
    if (!this.emulator?.fs9p) {
      throw new Error("El sistema de archivos compartido VirtIO-9p (/mnt/host) no está disponible en esta VM");
    }
    return this.emulator.fs9p;
  }

  _normalizeSharedPath(p) {
    let clean = String(p || "/").replace(/\\/g, "/").replace(/^\/mnt\/host\/?/, "/");
    if (!clean.startsWith("/")) clean = "/" + clean;
    clean = clean.replace(/\/+/g, "/");
    return clean;
  }

  async writeFile(filePath, content) {
    const fs9p = this._requireFs9p();
    const norm = this._normalizeSharedPath(filePath);
    const bytes =
      content instanceof Uint8Array
        ? content
        : content instanceof ArrayBuffer
          ? new Uint8Array(content)
          : new TextEncoder().encode(String(content));

    const parts = norm.split("/").filter(Boolean);
    if (parts.length === 0) {
      throw new Error("Ruta de archivo inválida");
    }
    const fileName = parts.pop();

    // Ensure parent directories exist
    let parentId = 0;
    let curPath = "";
    for (const dir of parts) {
      curPath += "/" + dir;
      const found = fs9p.SearchPath(curPath);
      if (found.id === -1) {
        parentId = fs9p.CreateDirectory(dir, parentId);
      } else {
        parentId = found.id;
      }
    }

    // Overwrite cleanly if file already exists
    const existing = fs9p.SearchPath(norm);
    if (existing.id !== -1) {
      fs9p.Unlink(existing.parentid, fileName);
    }

    await fs9p.CreateBinaryFile(fileName, parentId, bytes);
    this.pushLog(`Archivo escrito en /mnt/host${norm} (${bytes.byteLength} bytes)`);
    return `/mnt/host${norm}`;
  }

  async readFile(filePath) {
    const fs9p = this._requireFs9p();
    const norm = this._normalizeSharedPath(filePath);
    const data = await fs9p.read_file(norm);
    if (!data) {
      throw new Error(`No existe /mnt/host${norm}`);
    }
    return data instanceof Uint8Array ? data : new Uint8Array(data);
  }

  async readTextFile(filePath) {
    const bytes = await this.readFile(filePath);
    return new TextDecoder("utf-8").decode(bytes);
  }

  deleteSharedFile(filePath) {
    const fs9p = this._requireFs9p();
    const norm = this._normalizeSharedPath(filePath);
    const found = fs9p.SearchPath(norm);
    if (found.id === -1) return false;
    const name = norm.split("/").filter(Boolean).pop();
    fs9p.Unlink(found.parentid, name);
    return true;
  }

  listSharedFiles(dirPath = "/") {
    const fs9p = this._requireFs9p();
    const norm = this._normalizeSharedPath(dirPath);
    const names = fs9p.read_dir(norm) || [];
    const out = [];
    for (const name of names) {
      const childPath = norm === "/" ? `/${name}` : `${norm}/${name}`;
      const found = fs9p.SearchPath(childPath);
      if (found.id === -1) continue;
      const inode = fs9p.GetInode(found.id);
      const isDir = (inode.mode & 0xf000) === 0x4000;
      out.push({
        name,
        path: childPath,
        guestPath: `/mnt/host${childPath}`,
        size: inode.size || 0,
        isDir,
      });
    }
    return out.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
  }

  // --- Lifecycle, Snapshots & Disk Persistence ---

  async pause() {
    if (!this.emulator || this.state !== "running") return;
    await this.emulator.stop();
    this.state = "paused";
    this.pushLog("VM WASM pausada");
    this._emitUpdate();
  }

  async resume() {
    if (!this.emulator || this.state !== "paused") return;
    await this.emulator.run();
    this.state = "running";
    this.pushLog("VM WASM reanudada");
    this._emitUpdate();
  }

  async saveSnapshot() {
    if (!this.emulator || (this.state !== "running" && this.state !== "paused")) {
      throw new Error("La VM debe estar en ejecución o pausada para guardar un snapshot");
    }
    const t0 = performance.now();
    const buf = await this.emulator.save_state();
    const ms = Math.round(performance.now() - t0);
    this.snapshotBuffer = buf;
    this.snapshotSavedAt = new Date().toISOString();
    const mb = (buf.byteLength / 1024 / 1024).toFixed(1);
    this.pushLog(`Snapshot CPU+RAM guardado (${mb} MiB en ${ms} ms)`);
    this.pushTerminalText(`\r\n\x1b[1;36m[snapshot] CPU + RAM guardado (${mb} MiB · ${ms} ms)\x1b[0m\r\n`);
    this._emitUpdate();
    return { buffer: buf, bytes: buf.byteLength, ms };
  }

  async restoreSnapshot(buffer = this.snapshotBuffer) {
    if (!this.emulator || !buffer) {
      throw new Error("No hay snapshot disponible para restaurar");
    }
    const t0 = performance.now();
    let raw = buffer;
    if (buffer instanceof Blob) {
      raw = await buffer.arrayBuffer();
    }
    if (isGzipBytes(raw)) {
      raw = await gunzipBuffer(raw, { label: "snapshot" });
    }
    await this.emulator.restore_state(raw);
    this.snapshotBuffer = raw;
    if (this.state === "paused") {
      await this.emulator.run();
      this.state = "running";
    }
    const ms = Math.round(performance.now() - t0);
    this.pushLog(`Snapshot CPU+RAM restaurado en ${ms} ms`);
    this.pushTerminalText(`\r\n\x1b[1;32m[snapshot] Estado restaurado en ${ms} ms\x1b[0m\r\n`);
    this._emitUpdate();
    return { ms };
  }

  async exportSnapshotBlob({ compress = true } = {}) {
    const buf = this.snapshotBuffer || (await this.saveSnapshot()).buffer;
    if (compress) {
      const gz = await gzipBuffer(buf);
      return new Blob([gz], { type: "application/gzip" });
    }
    return new Blob([buf], { type: "application/octet-stream" });
  }

  async importSnapshot(fileOrBuffer) {
    return this.restoreSnapshot(fileOrBuffer);
  }

  async getRawDiskArrayBuffer() {
    if (this.source === "local-iso") {
      throw new Error("No se puede exportar .ext4 de un CD-ROM ISO");
    }
    if (this.hdaBuffer) {
      return this.hdaBuffer.slice(0);
    }
    const hda = this.emulator?.disk_images?.hda;
    if (hda && typeof hda.get_as_file === "function") {
      const file = hda.get_as_file(`${safeHostname(this.name)}.ext4`);
      return await file.arrayBuffer();
    }
    throw new Error("El disco de esta VM no soporta exportación directa");
  }

  async exportDiskBlob({ compress = false } = {}) {
    const raw = await this.getRawDiskArrayBuffer();
    if (compress) {
      const gz = await gzipBuffer(raw);
      return new Blob([gz], { type: "application/gzip" });
    }
    return new Blob([raw], { type: "application/octet-stream" });
  }

  async saveDiskToStorage(slotName = this.name) {
    const raw = await this.getRawDiskArrayBuffer();
    const saved = await saveDiskToBrowserStorage(slotName, raw, {
      name: slotName,
      image: this.image,
      family: this.family,
      memMiB: this.memMiB,
    });
    this.pushLog(
      `Disco guardado en navegador (IndexedDB "${saved.id}": ${(saved.compressedBytes / 1024 / 1024).toFixed(2)} MiB comprimido)`,
    );
    this._emitUpdate();
    return saved;
  }

  restart({ cols, rows } = {}) {
    if (cols) this.cols = cols;
    if (rows) this.rows = rows;
    this.stop();
    this.start();
  }

  stop() {
    if (this.emulator) {
      try {
        this.emulator.destroy();
      } catch {
        // ignore
      }
      this.emulator = null;
    }
    this.ready = false;
    if (this.state !== "exited") {
      this.state = "exited";
      this.pushLog("VM WASM detenida");
      this._emitUpdate();
    }
  }
}

// --- High-level Factory Functions ---

let vmSeq = 0;

/**
 * Creates and boots a Linux microVM 100% inside the browser with zero install.
 *
 * @param {object} [options]
 * @param {string} [options.image="alpine"] Preset id ("alpine" | "python" | "debian") or full OCI image name
 * @param {string} [options.savedDiskId] Boot a disk previously persisted in browser IndexedDB
 * @param {File|Blob} [options.localFile] Mount a local .ext4, .ext4.gz, .img, or .iso file with zero upload
 * @param {string} [options.name] Hostname / VM display name
 * @param {number} [options.memMiB] Guest RAM in MiB
 * @param {number} [options.cols=110] Initial TTY columns
 * @param {number} [options.rows=32] Initial TTY rows
 * @param {HTMLElement|null} [options.screenContainer=null] Optional VGA DOM element
 * @param {string} [options.baseUrl] Base URL of the static assets bundle (defaults to this SDK's origin)
 * @param {boolean} [options.autostart=true] Start immediately
 * @param {boolean} [options.waitForReady=false] Resolve only once Linux shell is ready
 * @param {function} [options.onProgress] Download/decompression progress callback
 * @param {function} [options.onOutput] Raw serial output Uint8Array callback
 * @param {function} [options.onUpdate] Lifecycle/stats change callback
 * @param {function} [options.onLog] Log entry callback
 */
export async function createBrowserVm(options = {}) {
  const baseUrl = options.baseUrl || DEFAULT_BASE_URL;
  const manifest = await loadBrowserManifest(baseUrl);
  const V86 = await loadV86Constructor(manifest, baseUrl);
  const onProgress = options.onProgress;

  // Fetch & cache BIOS + Linux 6.6 kernel + 9p initramfs in parallel
  const assetSpecs = [
    ["bios", manifest.assets.bios, "SeaBIOS", manifest.assets.sizes?.biosBytes || 0],
    ["vgaBios", manifest.assets.vgaBios, "VGABIOS", manifest.assets.sizes?.vgaBiosBytes || 0],
    ["kernel", manifest.assets.kernel, "Linux 6.6 kernel", manifest.assets.sizes?.kernelBytes || 0],
    ["initramfs", manifest.assets.initramfs, "initramfs (ext4 + 9p)", manifest.assets.sizes?.initramfsBytes || 0],
  ];

  const bootBuffers = {};
  await Promise.all(
    assetSpecs.map(async ([key, rel, label, expectedBytes]) => {
      const { buffer } = await fetchCachedBuffer(resolveUrl(rel, baseUrl), {
        label,
        expectedBytes,
        onProgress,
      });
      bootBuffers[key] = buffer;
    }),
  );

  vmSeq += 1;
  const id = `vm-${Date.now().toString(36)}-${vmSeq}`;
  let source = "prebuilt";
  let imageName = options.image || "alpine";
  let imageId = null;
  let family = "alpine";
  let display = options.display || "serial";
  let bootMedium = "linux-ext4";
  let customCmdline = null;
  let memMiB = Number(options.memMiB) || 256;
  let hdaBuffer = null;
  let floppyBuffer = null;
  let cdromBuffer = null;
  let localFile = null;
  let diskSizeBytes = 0;
  let cachedDisk = false;
  let defaultName = `linux-${vmSeq}`;

  if (options.localFile) {
    localFile = options.localFile;
    const fname = String(localFile.name || "disk.ext4");
    const lower = fname.toLowerCase();
    imageName = fname;
    defaultName = fname.replace(/\.(ext4|img|raw|iso)(\.gz)?$/i, "").slice(0, 20) || `local-${vmSeq}`;
    if (lower.endsWith(".iso")) {
      source = "local-iso";
      family = "gui";
      display = "vga";
      bootMedium = "cdrom";
      diskSizeBytes = localFile.size;
    } else if (lower.endsWith(".gz")) {
      source = "local-ext4";
      hdaBuffer = await gunzipBuffer(localFile, { label: fname, onProgress });
      diskSizeBytes = hdaBuffer.byteLength;
      localFile = null;
    } else {
      source = "local-ext4";
      if (localFile.size <= 384 * 1024 * 1024) {
        hdaBuffer = await localFile.arrayBuffer();
        diskSizeBytes = hdaBuffer.byteLength;
      } else {
        diskSizeBytes = localFile.size;
      }
    }
  } else if (options.savedDiskId) {
    source = "saved-disk";
    const loaded = await loadDiskFromBrowserStorage(options.savedDiskId, { onProgress });
    hdaBuffer = loaded.buffer;
    diskSizeBytes = hdaBuffer.byteLength;
    imageName = `${loaded.meta.image} (guardado)`;
    family = loaded.meta.family || "alpine";
    memMiB = Number(options.memMiB) || loaded.meta.memMiB || 256;
    defaultName = loaded.meta.name || options.savedDiskId;
    cachedDisk = true;
  } else {
    const preset =
      manifest.images.find(
        (img) =>
          img.id === imageName ||
          img.image === imageName ||
          img.shortLabel.toLowerCase() === String(imageName).toLowerCase(),
      ) || manifest.images[0];
    if (!preset) {
      throw new Error(`No hay imagen "${imageName}" en manifest.json`);
    }
    source = "prebuilt";
    imageId = preset.id;
    imageName = preset.image;
    family = preset.family || "alpine";
    display = preset.display || "serial";
    bootMedium = preset.bootMedium || "linux-ext4";
    customCmdline = preset.cmdline || null;
    memMiB = Number(options.memMiB) || preset.memMiB || 256;
    defaultName = `${preset.id}-${vmSeq}`;

    if (preset.kernelUrl && preset.initramfsUrl) {
      const [kRes, iRes] = await Promise.all([
        fetchCachedBuffer(resolveUrl(preset.kernelUrl, baseUrl), { label: `${preset.shortLabel} kernel`, onProgress }),
        fetchCachedBuffer(resolveUrl(preset.initramfsUrl, baseUrl), { label: `${preset.shortLabel} initrd`, onProgress }),
      ]);
      bootBuffers.kernel = kRes.buffer;
      bootBuffers.initramfs = iRes.buffer;
    }

    const diskUrl = resolveUrl(preset.url, baseUrl);
    const { buffer: fetchedBuf, cached } = await fetchCachedBuffer(diskUrl, {
      label: preset.label,
      expectedBytes: preset.compressedBytes,
      onProgress,
    });
    cachedDisk = cached;

    let rawBuf = fetchedBuf;
    if (preset.compression === "gzip" || (bootMedium !== "cdrom" && bootMedium !== "linux-cdrom" && isGzipBytes(fetchedBuf))) {
      rawBuf = await gunzipBuffer(fetchedBuf, {
        expectedBytes: preset.uncompressedBytes,
        label: preset.label,
        onProgress,
      });
    }
    if (bootMedium === "floppy") {
      floppyBuffer = rawBuf;
    } else if (bootMedium === "cdrom" || bootMedium === "linux-cdrom") {
      cdromBuffer = rawBuf;
    } else {
      hdaBuffer = rawBuf;
    }
    diskSizeBytes = rawBuf.byteLength;
  }

  const vm = new BrowserVm({
    id,
    name: options.name || defaultName,
    image: imageName,
    imageId,
    family,
    display,
    bootMedium,
    customCmdline,
    networkRelay: options.networkRelay !== undefined ? options.networkRelay : "wisps://wisp.mercurywork.shop/",
    vmIp: options.vmIp || `192.168.86.${100 + (vmSeq % 120)}`,
    source,
    memMiB,
    diskSizeBytes,
    cols: options.cols || 110,
    rows: options.rows || 32,
    baseUrl,
    manifest,
    V86,
    screenContainer: options.screenContainer || null,
    bootBuffers,
    hdaBuffer,
    floppyBuffer,
    cdromBuffer,
    localFile,
    cachedDisk,
    onOutput: options.onOutput,
    onUpdate: options.onUpdate,
    onLog: options.onLog,
  });

  if (options.autostart !== false) {
    vm.start();
    if (options.waitForReady) {
      await vm.waitUntilReady(options.readyTimeoutMs || 60000);
    }
  }
  return vm;
}

/**
 * One-shot helper mirroring `node-vmm`'s `run()`: boots a browser Linux VM,
 * runs a command, returns stdout + exitCode, and tears down the VM.
 */
export async function runBrowserCommand({ image = "alpine", cmd = "uname -a", timeoutMs = 45000, ...rest } = {}) {
  const t0 = performance.now();
  const vm = await createBrowserVm({ image, ...rest, autostart: true, waitForReady: true });
  try {
    const res = await vm.exec(cmd, { timeoutMs });
    return {
      ...res,
      bootMs: vm.bootMs,
      totalMs: Math.round(performance.now() - t0),
    };
  } finally {
    vm.stop();
  }
}

export default {
  DEFAULT_BASE_URL,
  CACHE_NAME,
  loadBrowserManifest,
  listBrowserImages,
  createBrowserVm,
  runBrowserCommand,
  BrowserVm,
  getBrowserCacheStats,
  clearBrowserCache,
  saveDiskToBrowserStorage,
  loadDiskFromBrowserStorage,
  listSavedDisks,
  deleteSavedDisk,
};
