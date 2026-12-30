import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

import { buildRootfsImage } from "../dist/src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const APP_DIR = path.join(__dirname, "app");
const SDK_DIR = path.join(__dirname, "sdk");
const DIST_DIR = path.join(__dirname, "dist");
const CACHE_DIR = process.env.NODE_VMM_BROWSER_CACHE || path.join(os.homedir(), ".cache", "node-vmm", "browser-wasm");
const IMAGES_CACHE_DIR = path.join(CACHE_DIR, "images");
const OCI_CACHE_DIR = process.env.NODE_VMM_OCI_CACHE || path.join(os.homedir(), ".cache", "node-vmm", "web-vms");

const SEABIOS_URL = "https://raw.githubusercontent.com/copy/v86/master/bios/seabios.bin";
const VGABIOS_URL = "https://raw.githubusercontent.com/copy/v86/master/bios/vgabios.bin";
const KOLIBRI_URL = "https://i.copy.sh/kolibri.img";
const DSL_URL = "https://i.copy.sh/dsl-4.11.rc2.iso";
const ALPINE_X86_MAIN = "https://dl-cdn.alpinelinux.org/alpine/v3.20/main/x86";
const LINUX_VIRT_APK = "linux-virt-6.6.142-r0.apk";
const BUSYBOX_STATIC_APK = "busybox-static-1.36.1-r31.apk";
const KVER = "6.6.142-0-virt";
const INITRAMFS_NAME = "initramfs-browser-9p-v2.cpio.gz";

// Ordered module load list for ext4 on v86 IDE (/dev/sda) + VirtIO-9p (/mnt/host) + NICs
const INITRAMFS_MODULES = [
  "kernel/lib/crc64.ko.gz",
  "kernel/lib/crc64-rocksoft.ko.gz",
  "kernel/block/t10-pi.ko.gz",
  "kernel/drivers/scsi/sd_mod.ko.gz",
  "kernel/drivers/ata/ata_generic.ko.gz",
  "kernel/lib/crc16.ko.gz",
  "kernel/crypto/crc32c_generic.ko.gz",
  "kernel/lib/libcrc32c.ko.gz",
  "kernel/fs/mbcache.ko.gz",
  "kernel/fs/jbd2/jbd2.ko.gz",
  "kernel/fs/ext4/ext4.ko.gz",
  "kernel/fs/netfs/netfs.ko.gz",
  "kernel/fs/fscache/fscache.ko.gz",
  "kernel/net/9p/9pnet.ko.gz",
  "kernel/net/9p/9pnet_virtio.ko.gz",
  "kernel/fs/9p/9p.ko.gz",
  "kernel/net/core/failover.ko.gz",
  "kernel/drivers/net/net_failover.ko.gz",
  "kernel/drivers/net/virtio_net.ko.gz",
  "kernel/drivers/net/ethernet/8390/8390.ko.gz",
  "kernel/drivers/net/ethernet/8390/ne2k-pci.ko.gz",
];

const STATIC_IMAGES = [
  {
    id: "alpine",
    label: "Alpine 3.20 (x86 · Terminal)",
    shortLabel: "Alpine 3.20",
    image: "alpine:3.20",
    family: "alpine",
    display: "serial",
    bootMedium: "linux-ext4",
    diskMiB: 128,
    memMiB: 256,
    fileBase: "alpine-3.20-x86",
    slugCache: "alpine-3.20-386-128m",
    description: "Linux 6.6 + Alpine 3.20 liviano (~3.3 MiB comprimido). Arranque rápido, VirtIO-9p y caché offline.",
    badge: "Terminal · 3.3 MiB",
    shell: "/bin/sh",
  },
  {
    id: "python",
    label: "Python 3.12 · Alpine (Terminal)",
    shortLabel: "Python 3.12",
    image: "python:3.12-alpine",
    family: "python",
    display: "serial",
    bootMedium: "linux-ext4",
    diskMiB: 192,
    memMiB: 320,
    fileBase: "python-3.12-alpine-x86",
    slugCache: "python-3.12-alpine-386-192m",
    description: "Python 3.12 completo (stdlib, sqlite3, json, math) corriendo 100% offline en WebAssembly.",
    badge: "Python 3.12 offline",
    shell: "/bin/sh",
  },
  {
    id: "debian",
    label: "Debian 12 Slim (Terminal)",
    shortLabel: "Debian 12",
    image: "debian:bookworm-slim",
    family: "debian",
    display: "serial",
    bootMedium: "linux-ext4",
    diskMiB: 320,
    memMiB: 384,
    fileBase: "debian-12-slim-x86",
    slugCache: "debian-bookworm-slim-386-320m",
    description: "Debian Bookworm GNU/Linux con bash, perl, coreutils y dpkg montado directo en tu navegador.",
    badge: "GNU/Linux · bash",
    shell: "/bin/bash",
  },
];

const STATIC_DESKTOPS = [
  {
    id: "kolibri",
    label: "KolibriOS (Escritorio GUI)",
    shortLabel: "KolibriOS Desktop",
    image: "kolibrios-gui",
    family: "gui",
    display: "vga",
    bootMedium: "floppy",
    urlSource: KOLIBRI_URL,
    cacheName: "kolibri.img",
    outFile: "kolibri.img.gz",
    compress: true,
    memMiB: 128,
    diskMiB: 2,
    description: "Escritorio gráfico completo (mouse, ventanas, paint, terminal y juegos) en menos de 2 segundos.",
    badge: "Escritorio · <1 MiB",
  },
  {
    id: "dsl",
    label: "Damn Small Linux (Escritorio X11)",
    shortLabel: "DSL Linux X11",
    image: "dsl-4.11-x11",
    family: "gui",
    display: "vga",
    bootMedium: "cdrom",
    urlSource: DSL_URL,
    cacheName: "dsl-4.11.rc2.iso",
    outFile: "dsl-4.11.iso",
    compress: false,
    memMiB: 256,
    diskMiB: 50,
    description: "Escritorio Linux X11 completo (Fluxbox, Firefox, terminal, editor, paint y archivos) 100% en WASM.",
    badge: "Linux X11 GUI",
  },
];

function resolvePathWithE2fsprogs() {
  const candidates = [
    "/opt/homebrew/opt/e2fsprogs/sbin",
    "/usr/local/opt/e2fsprogs/sbin",
    path.join(os.homedir(), "brew", "opt", "e2fsprogs", "sbin"),
    "/usr/sbin",
    "/sbin",
  ];
  const existing = candidates.filter((dir) => existsSync(dir));
  return [...existing, process.env.PATH || ""].filter(Boolean).join(":");
}

async function downloadFile(url, destPath) {
  if (existsSync(destPath) && statSync(destPath).size > 0) {
    return;
  }
  console.log(`[browser-build] downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: ${res.status} ${res.statusText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(destPath, buf);
}

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(readFileSync(filePath));
}

function buildInitramfs(stageDir, outPath) {
  const modList = INITRAMFS_MODULES.map((m) => path.basename(m, ".gz")).join(" ");
  const initScript = `#!/bin/busybox sh
/bin/busybox mount -t proc proc /proc
/bin/busybox mount -t sysfs sysfs /sys
/bin/busybox mount -t devtmpfs devtmpfs /dev 2>/dev/null || true

for mod in ${modList}; do
  /bin/busybox insmod "/modules/$mod" 2>/dev/null || true
done

/bin/busybox mkdir -p /newroot
DEV=""
i=0
while [ $i -lt 60 ]; do
  if [ -b /dev/sda1 ]; then DEV=/dev/sda1; break; fi
  if [ -b /dev/sda ]; then DEV=/dev/sda; break; fi
  if [ -b /dev/hda1 ]; then DEV=/dev/hda1; break; fi
  if [ -b /dev/hda ]; then DEV=/dev/hda; break; fi
  /bin/busybox usleep 100000
  i=$((i + 1))
done

if [ -z "$DEV" ]; then
  echo "[node-vmm-browser] No root block device found (/dev/sda)" > /dev/console
  exec /bin/busybox sh
fi

if ! /bin/busybox mount -t ext4 -o rw "$DEV" /newroot 2>/dev/null; then
  /bin/busybox mount -o rw "$DEV" /newroot 2>/dev/null || {
    echo "[node-vmm-browser] Failed to mount $DEV" > /dev/console
    exec /bin/busybox sh
  }
fi

# Auto-mount v86 VirtIO-9p host shared folder into /mnt/host
/bin/busybox mkdir -p /newroot/mnt/host 2>/dev/null || true
/bin/busybox mount -t 9p -o trans=virtio,version=9p2000.L,cache=none host9p /newroot/mnt/host 2>/dev/null || true

for candidate in /init /sbin/init /bin/bash /bin/sh; do
  if [ -x "/newroot$candidate" ]; then
    exec /bin/busybox switch_root /newroot "$candidate"
  fi
done
exec /bin/busybox switch_root /newroot /bin/sh
`;
  const initFile = path.join(stageDir, "init");
  writeFileSync(initFile, initScript, { mode: 0o755 });
  chmodSync(initFile, 0o755);

  const cpio = spawnSync("sh", ["-c", "find . | cpio -o -H newc --quiet"], {
    cwd: stageDir,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (cpio.status !== 0) {
    throw new Error(`cpio failed: ${cpio.stderr?.toString("utf8")}`);
  }
  const gz = gzipSync(cpio.stdout, { level: 9 });
  writeFileSync(outPath, gz);
}

async function ensureKernelAndBios() {
  mkdirSync(CACHE_DIR, { recursive: true });
  mkdirSync(IMAGES_CACHE_DIR, { recursive: true });

  const seabiosPath = path.join(CACHE_DIR, "seabios.bin");
  const vgabiosPath = path.join(CACHE_DIR, "vgabios.bin");
  const kernelPath = path.join(CACHE_DIR, "vmlinuz-virt");
  const initramfsPath = path.join(CACHE_DIR, INITRAMFS_NAME);

  await Promise.all([
    downloadFile(SEABIOS_URL, seabiosPath),
    downloadFile(VGABIOS_URL, vgabiosPath),
  ]);

  if (!existsSync(kernelPath) || !existsSync(initramfsPath)) {
    const linuxApk = path.join(CACHE_DIR, LINUX_VIRT_APK);
    const busyboxApk = path.join(CACHE_DIR, BUSYBOX_STATIC_APK);
    await Promise.all([
      downloadFile(`${ALPINE_X86_MAIN}/${LINUX_VIRT_APK}`, linuxApk),
      downloadFile(`${ALPINE_X86_MAIN}/${BUSYBOX_STATIC_APK}`, busyboxApk),
    ]);

    const stageDir = path.join(CACHE_DIR, `initrd-9p-stage-${process.pid}`);
    rmSync(stageDir, { recursive: true, force: true });
    mkdirSync(path.join(stageDir, "bin"), { recursive: true });
    mkdirSync(path.join(stageDir, "modules"), { recursive: true });
    mkdirSync(path.join(stageDir, "proc"), { recursive: true });
    mkdirSync(path.join(stageDir, "sys"), { recursive: true });
    mkdirSync(path.join(stageDir, "dev"), { recursive: true });
    mkdirSync(path.join(stageDir, "newroot"), { recursive: true });

    try {
      if (!existsSync(kernelPath)) {
        const vmlinuz = execFileSync("tar", ["-xOzf", linuxApk, "boot/vmlinuz-virt"], {
          maxBuffer: 32 * 1024 * 1024,
        });
        writeFileSync(kernelPath, vmlinuz);
      }

      const busyboxBuf = execFileSync("tar", ["-xOzf", busyboxApk, "bin/busybox.static"], {
        maxBuffer: 16 * 1024 * 1024,
      });
      const bbPath = path.join(stageDir, "bin", "busybox");
      writeFileSync(bbPath, busyboxBuf, { mode: 0o755 });
      chmodSync(bbPath, 0o755);

      for (const rel of INITRAMFS_MODULES) {
        const tarPath = `lib/modules/${KVER}/${rel}`;
        const koGz = execFileSync("tar", ["-xOzf", linuxApk, tarPath], {
          maxBuffer: 16 * 1024 * 1024,
        });
        const ko = gunzipSync(koGz);
        writeFileSync(path.join(stageDir, "modules", path.basename(rel, ".gz")), ko);
      }

      buildInitramfs(stageDir, initramfsPath);
      console.log(
        `[browser-build] built ${INITRAMFS_NAME} (${(statSync(initramfsPath).size / 1024 / 1024).toFixed(2)} MiB, with 9p)`,
      );
    } finally {
      rmSync(stageDir, { recursive: true, force: true });
    }
  }

  return { seabiosPath, vgabiosPath, kernelPath, initramfsPath };
}

async function ensureExt4Image(spec) {
  const rawPath = path.join(IMAGES_CACHE_DIR, `${spec.slugCache}.ext4`);
  const gzPath = path.join(IMAGES_CACHE_DIR, `${spec.slugCache}.ext4.gz`);

  if (!existsSync(rawPath) || statSync(rawPath).size === 0) {
    console.log(`[browser-build] building ${spec.image} (${spec.diskMiB} MiB ext4, linux/386) with node-vmm...`);
    const prevPath = process.env.PATH || "";
    process.env.PATH = resolvePathWithE2fsprogs();
    try {
      const tmpPath = `${rawPath}.tmp-${process.pid}`;
      rmSync(tmpPath, { force: true });
      await buildRootfsImage({
        image: spec.image,
        output: tmpPath,
        disk: spec.diskMiB,
        platformArch: "386",
        initMode: "interactive",
        cmd: spec.shell,
        cacheDir: OCI_CACHE_DIR,
      });
      execFileSync("mv", ["-f", tmpPath, rawPath]);
    } finally {
      process.env.PATH = prevPath;
    }
  } else {
    console.log(`[browser-build] reusing cached ext4 ${path.basename(rawPath)}`);
  }

  const rawStat = statSync(rawPath);
  const needGz = !existsSync(gzPath) || statSync(gzPath).mtimeMs < rawStat.mtimeMs;
  if (needGz) {
    console.log(`[browser-build] compressing ${path.basename(rawPath)} -> .ext4.gz (level 6)...`);
    const tmpGz = `${gzPath}.tmp-${process.pid}`;
    const res = spawnSync("gzip", ["-6", "-c", rawPath], {
      maxBuffer: 128 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    });
    if (res.status !== 0) {
      throw new Error(`gzip failed for ${rawPath}`);
    }
    writeFileSync(tmpGz, res.stdout);
    execFileSync("mv", ["-f", tmpGz, gzPath]);
  }

  return {
    rawPath,
    gzPath,
    uncompressedBytes: rawStat.size,
    compressedBytes: statSync(gzPath).size,
    sha256: sha256File(gzPath),
  };
}

function resolveVendorRoot() {
  const candidates = [
    path.join(__dirname, "node_modules"),
    path.resolve(REPO_ROOT, "..", "node-vmm-web", "node_modules"),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "v86", "build", "v86.wasm")) && existsSync(path.join(dir, "@xterm", "xterm", "lib", "xterm.js"))) {
      return dir;
    }
  }
  throw new Error(
    `Browser vendor dependencies (v86, @xterm/xterm) not found. Run 'cd browser && npm ci' first.`,
  );
}

function copyDirFlat(srcDir, dstDir) {
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirFlat(src, dst);
    } else {
      copyFileSync(src, dst);
    }
  }
}

async function main() {
  const onlyImages = process.env.BROWSER_IMAGES
    ? process.env.BROWSER_IMAGES.split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  const targetImages = onlyImages
    ? STATIC_IMAGES.filter((img) => onlyImages.includes(img.id))
    : STATIC_IMAGES;

  const vendorRoot = resolveVendorRoot();
  const kernelAssets = await ensureKernelAndBios();

  rmSync(DIST_DIR, { recursive: true, force: true });
  mkdirSync(path.join(DIST_DIR, "vendor"), { recursive: true });
  mkdirSync(path.join(DIST_DIR, "assets"), { recursive: true });
  mkdirSync(path.join(DIST_DIR, "images"), { recursive: true });
  mkdirSync(path.join(DIST_DIR, "sdk"), { recursive: true });

  // 1. Copy static app & ESM SDK
  if (existsSync(APP_DIR)) {
    copyDirFlat(APP_DIR, DIST_DIR);
  }
  if (existsSync(SDK_DIR)) {
    copyDirFlat(SDK_DIR, path.join(DIST_DIR, "sdk"));
  }
  writeFileSync(path.join(DIST_DIR, ".nojekyll"), "");

  // 2. Copy vendor files (v86 + xterm.js)
  const vendorCopies = [
    [path.join(vendorRoot, "v86", "build", "libv86.js"), "libv86.js"],
    [path.join(vendorRoot, "v86", "build", "libv86.mjs"), "libv86.mjs"],
    [path.join(vendorRoot, "v86", "build", "v86.wasm"), "v86.wasm"],
    [path.join(vendorRoot, "@xterm", "xterm", "lib", "xterm.js"), "xterm.js"],
    [path.join(vendorRoot, "@xterm", "xterm", "css", "xterm.css"), "xterm.css"],
    [path.join(vendorRoot, "@xterm", "addon-fit", "lib", "addon-fit.js"), "addon-fit.js"],
    [path.join(vendorRoot, "@xterm", "addon-web-links", "lib", "addon-web-links.js"), "addon-web-links.js"],
  ];
  for (const [src, name] of vendorCopies) {
    copyFileSync(src, path.join(DIST_DIR, "vendor", name));
  }

  // 3. Copy BIOS + Linux 6.6 kernel + 9p initramfs
  copyFileSync(kernelAssets.seabiosPath, path.join(DIST_DIR, "assets", "seabios.bin"));
  copyFileSync(kernelAssets.vgabiosPath, path.join(DIST_DIR, "assets", "vgabios.bin"));
  copyFileSync(kernelAssets.kernelPath, path.join(DIST_DIR, "assets", "vmlinuz-virt"));
  copyFileSync(kernelAssets.initramfsPath, path.join(DIST_DIR, "assets", "initramfs.cpio.gz"));

  // 4. Build/compress ext4 images and write manifest.json
  const manifestImages = [];
  for (const spec of targetImages) {
    const built = await ensureExt4Image(spec);
    const outFile = `${spec.fileBase}.ext4.gz`;
    copyFileSync(built.gzPath, path.join(DIST_DIR, "images", outFile));
    manifestImages.push({
      id: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      image: spec.image,
      family: spec.family,
      display: spec.display || "serial",
      bootMedium: spec.bootMedium || "linux-ext4",
      description: spec.description,
      badge: spec.badge,
      shell: spec.shell,
      diskMiB: spec.diskMiB,
      memMiB: spec.memMiB,
      url: `images/${outFile}`,
      compression: "gzip",
      compressedBytes: built.compressedBytes,
      uncompressedBytes: built.uncompressedBytes,
      sha256: built.sha256,
    });
  }

  // 4b. Download & bundle open-source GUI desktop OS images (KolibriOS + Tiny Core X11)
  const targetDesktops = onlyImages
    ? STATIC_DESKTOPS.filter((d) => onlyImages.includes(d.id))
    : STATIC_DESKTOPS;
  for (const desk of targetDesktops) {
    const rawCache = path.join(IMAGES_CACHE_DIR, desk.cacheName);
    await downloadFile(desk.urlSource, rawCache);
    const rawSize = statSync(rawCache).size;
    const dstPath = path.join(DIST_DIR, "images", desk.outFile);
    let outSize = rawSize;
    if (desk.compress) {
      const gz = gzipSync(readFileSync(rawCache), { level: 9 });
      writeFileSync(dstPath, gz);
      outSize = gz.byteLength;
    } else {
      copyFileSync(rawCache, dstPath);
    }
    const entry = {
      id: desk.id,
      label: desk.label,
      shortLabel: desk.shortLabel,
      image: desk.image,
      family: desk.family,
      display: desk.display,
      bootMedium: desk.bootMedium,
      cmdline: desk.cmdline || undefined,
      description: desk.description,
      badge: desk.badge,
      diskMiB: Math.max(1, Math.round(rawSize / 1024 / 1024)),
      memMiB: desk.memMiB,
      url: `images/${desk.outFile}`,
      compression: desk.compress ? "gzip" : "none",
      compressedBytes: outSize,
      uncompressedBytes: rawSize,
      sha256: sha256File(dstPath),
    };
    if (desk.extractKernel && desk.extractInitrd) {
      const kName = `${desk.id}-vmlinuz`;
      const iName = `${desk.id}-initrd.gz`;
      const kBuf = execFileSync("tar", ["-xOf", rawCache, desk.extractKernel], { maxBuffer: 32 * 1024 * 1024 });
      const iBuf = execFileSync("tar", ["-xOf", rawCache, desk.extractInitrd], { maxBuffer: 32 * 1024 * 1024 });
      writeFileSync(path.join(DIST_DIR, "assets", kName), kBuf);
      writeFileSync(path.join(DIST_DIR, "assets", iName), iBuf);
      entry.kernelUrl = `assets/${kName}`;
      entry.initramfsUrl = `assets/${iName}`;
    }
    manifestImages.push(entry);
  }

  const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  const manifest = {
    version: pkg.version,
    builtAt: new Date().toISOString(),
    runtime: {
      engine: "v86-wasm",
      kernel: "Linux 6.6.142-0-virt (i686)",
      features: ["zero-install", "offline-cache", "virtio-9p", "ram-snapshots", "indexeddb-persistence", "local-disk-mount", "esm-sdk"],
    },
    assets: {
      wasm: "vendor/v86.wasm",
      libv86: "vendor/libv86.mjs",
      bios: "assets/seabios.bin",
      vgaBios: "assets/vgabios.bin",
      kernel: "assets/vmlinuz-virt",
      initramfs: "assets/initramfs.cpio.gz",
      sizes: {
        wasmBytes: statSync(path.join(DIST_DIR, "vendor", "v86.wasm")).size,
        biosBytes: statSync(path.join(DIST_DIR, "assets", "seabios.bin")).size,
        vgaBiosBytes: statSync(path.join(DIST_DIR, "assets", "vgabios.bin")).size,
        kernelBytes: statSync(path.join(DIST_DIR, "assets", "vmlinuz-virt")).size,
        initramfsBytes: statSync(path.join(DIST_DIR, "assets", "initramfs.cpio.gz")).size,
      },
    },
    images: manifestImages,
  };

  writeFileSync(path.join(DIST_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  const totalBytes =
    manifest.assets.sizes.wasmBytes +
    manifest.assets.sizes.biosBytes +
    manifest.assets.sizes.vgaBiosBytes +
    manifest.assets.sizes.kernelBytes +
    manifest.assets.sizes.initramfsBytes +
    manifestImages.reduce((acc, i) => acc + i.compressedBytes, 0);

  console.log(`\n[browser-build] Static bundle ready at ${DIST_DIR}`);
  console.log(`  Kernel + initramfs + BIOS + WASM: ${((totalBytes - manifestImages.reduce((a, i) => a + i.compressedBytes, 0)) / 1024 / 1024).toFixed(2)} MiB`);
  for (const img of manifestImages) {
    console.log(
      `  Image ${img.id.padEnd(8)} (${img.image}): ${(img.compressedBytes / 1024 / 1024).toFixed(2)} MiB gz -> ${img.diskMiB} MiB ext4`,
    );
  }
  console.log(`  Total static payload: ${(totalBytes / 1024 / 1024).toFixed(2)} MiB`);
}

main().catch((err) => {
  console.error("[browser-build] FAILED:", err);
  process.exit(1);
});
