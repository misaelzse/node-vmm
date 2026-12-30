<p align="center">
  <img src="docs/assets/hero.svg" alt="node-vmm — Run real Linux microVMs from Node.js on Linux/KVM, Windows/WHP, and macOS/HVF" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/misaelzapata/node-vmm/actions/workflows/ci.yml"><img src="https://github.com/misaelzapata/node-vmm/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://www.npmjs.com/package/@misaelzapata/node-vmm"><img src="https://img.shields.io/badge/npm-v0.1.4-cb3837.svg?style=flat" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/@misaelzapata/node-vmm"><img src="https://img.shields.io/badge/install-npm%20i%20%40misaelzapata%2Fnode--vmm-cb3837.svg?style=flat" alt="npm install" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D18.19-339933.svg?style=flat" alt="Node.js" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat" alt="License: MIT" /></a>
  <a href="docs/sdk.md"><img src="https://img.shields.io/badge/types-TypeScript-blue.svg?style=flat" alt="Types" /></a>
  <a href="docs/testing.md"><img src="https://img.shields.io/badge/coverage-100%25-brightgreen.svg?style=flat" alt="Coverage" /></a>
  <a href="#requirements"><img src="https://img.shields.io/badge/runtime-Linux%2FKVM%20%7C%20Windows%2FWHP%20%7C%20macOS%2FHVF%20%7C%20Browser%20WASM-2ea44f.svg?style=flat" alt="Runtime" /></a>
  <a href="https://misaelzse.github.io/node-vmm/"><img src="https://img.shields.io/badge/playground-Zero--Install%20Browser%20WASM-8b5cf6.svg?style=flat" alt="Zero-Install Browser Playground" /></a>
</p>

**Run real Node apps and lightweight Linux microVMs from TypeScript or JavaScript.**

`node-vmm` is an ESM SDK and CLI that turns OCI images (`alpine`, `ubuntu`,
`debian`, `node`, `bun`), Dockerfiles, or Git repos into bootable ext4 rootfs
images, then runs them through compact native **Linux/KVM**, **Windows/WHP**,
and **macOS/HVF** backends. It is built for sandbox-like workloads where Node
developers want process-shaped ergonomics with real kernel VM isolation: run
code, boot app servers, open interactive Linux shells, publish ports,
pause/resume in milliseconds, and throw writable overlays away.

Linux/KVM is the primary release path. Windows Hypervisor Platform is a working
backend for x86_64 Linux guests (boot, interactive console, DNS/networking, TCP
port forwarding, RNG, clock, `apk`, pause, resume, and stop). On Windows,
prebuilt rootfs downloads and already-prepared ext4 disks boot without WSL2;
WSL2 remains the fallback for fresh OCI rootfs creation when no prebuilt disk
is available. macOS/HVF is a working Apple Silicon backend for ARM64 Linux
guests: Alpine, Ubuntu 24.04, Debian Bookworm, and Node OCI rootfs builds,
PL011 interactive console on `/dev/ttyAMA0`, Slirp networking, TCP port
forwarding, `apk`/`apt-get`, ~1.4 ms pause/resume, attached disks, and SMP are
covered by the macOS HVF test gate and benchmark suite.

## Architecture

<p align="center">
  <img src="docs/assets/architecture.svg" alt="node-vmm Cross-Platform Architecture" width="100%" />
</p>

## Why node-vmm?

- **JS-first API:** import it from TypeScript/JavaScript or use the `node-vmm`
  CLI.
- **Real app & distro inputs:** build from OCI images (`alpine:3.20`,
  `ubuntu:24.04`, `debian:bookworm-slim`, `node:22-alpine`), Dockerfiles, local
  folders, or Git repos.
- **No Docker Engine dependency:** the builder pulls OCI layers and assembles
  rootfs images directly.
- **Minimal Ubuntu & Debian out of the box:** `/init` automatically configures
  networking via kernel socket `ioctl`s even when `iproute2`/`net-tools` are
  absent, provides full controlling-TTY job control (`Ctrl-C`) via `setsid`,
  and powers off cleanly without a kernel panic delay.
- **Docker-style ports:** publish guest TCP ports such as `3000:3000`.
- **Cross-host runtime:** Linux uses KVM; Windows uses Windows Hypervisor
  Platform; Apple Silicon macOS uses Hypervisor.framework.
- **Windows-friendly disks:** common Alpine, Node, and Bun images can start
  from prebuilt ext4 rootfs assets before falling back to WSL2 rootfs creation.
- **macOS-friendly boot path:** ARM64 OCI images build locally with Homebrew
  `mkfs.ext4`, and `--net auto` uses bundled libslirp by default.
- **Fast warm lifecycle:** pause/resume already-running app VMs in milliseconds
  and reuse prepared rootfs templates with sparse copy-on-write overlays.
- **Release-gated apps:** plain Node, Express, Fastify, Next.js, Vite React, and
  Vite Vue are booted and checked over HTTP in the KVM gate.

## See It In Action

### Zero-Install Browser Playground & ESM SDK (100% Client-Side WebAssembly)

No Node.js, no Docker, no native hypervisor, no backend required — open the
static playground directly in any modern browser at
**[misaelzse.github.io/node-vmm](https://misaelzse.github.io/node-vmm/)** (or
build your own static bundle with `npm run build:browser`):

- **3 prebuilt `node-vmm` ext4 distros cached offline in the browser:**
  `alpine:3.20` (**3.3 MiB** gzipped → 128 MiB writable ext4),
  `python:3.12-alpine` (**16.9 MiB** → 192 MiB ext4 with full offline Python 3.12
  + SQLite), and `debian:bookworm-slim` (**28.1 MiB** → 320 MiB ext4).
- **Zero-upload local disk mounting:** drag & drop any `.ext4`, `.ext4.gz`,
  `.img`, or `.iso` straight onto the browser tab.
- **Bidirectional `/mnt/host` shared filesystem (VirtIO-9p):** upload files into
  Linux and download files Linux writes without any server.
- **Sub-100 ms RAM snapshots & IndexedDB disk persistence:** freeze/restore CPU+RAM
  in ~75–125 ms, export `.v86state.gz` snapshots or raw `.ext4` disks (bootable
  natively with `node-vmm run --rootfs`), and persist disks in browser IndexedDB.
- **Embeddable Zero-Install Browser SDK (`browser/sdk/node-vmm-browser.mjs`):**

```html
<script type="module">
  import { createBrowserVm } from "https://misaelzse.github.io/node-vmm/sdk/node-vmm-browser.mjs";

  const vm = await createBrowserVm({ image: "alpine", waitForReady: true });
  await vm.writeFile("/hello.txt", "Hello from browser JS!\n");
  const { stdout, exitCode } = await vm.exec("uname -sr && cat /mnt/host/hello.txt");
  console.log({ exitCode, stdout });
  vm.stop();
</script>
```

<p align="center">
  <img src="docs/assets/browser-wasm-zero-install.png" alt="node-vmm Zero-Install Browser Playground landing page with Alpine 3.20, Python 3.12, and Debian 12" width="100%" />
</p>

<p align="center">
  <img src="docs/assets/browser-wasm-python-9p.png" alt="Python 3.12 running 100% client-side in Chrome WebAssembly with VirtIO-9p /mnt/host shared files, RAM snapshots, and IndexedDB persistence" width="100%" />
</p>

### Interactive Ubuntu 24.04 & Alpine MicroVMs from a Browser (`xterm.js` + `node-vmm`)

Running multiple ARM64 microVMs (`ubuntu:24.04` + `alpine:3.20`) side-by-side on
Apple Silicon HVF with Slirp networking, HTTPS `curl`, live `apt-get` installs,
and full-color interactive `htop` over WebSocket + PL011 UART:

<p align="center">
  <img src="docs/assets/browser-ubuntu-vm.png" alt="Ubuntu 24.04 LTS microVM running in Chrome via node-vmm and xterm.js" width="100%" />
</p>

<p align="center">
  <img src="docs/assets/browser-ubuntu-htop.png" alt="Interactive htop running inside Ubuntu 24.04 ARM64 microVM in Chrome" width="100%" />
</p>

### CLI Launch Demo (Git Repo → Rootfs → Live VM)

<p align="center">
  <img src="docs/assets/node-vmm-launch.gif" alt="node-vmm launch demo: building and booting a Node app inside a microVM" width="88%" />
</p>

> Full walkthrough of the demo commands in [docs/demo.md](docs/demo.md).

## Performance Snapshot

<p align="center">
  <img src="docs/assets/execution-paths.svg" alt="node-vmm Execution Paths: Cold Build, Warm Rootfs Cache, and Live Pause/Resume" width="100%" />
</p>

There are two distinct warm paths:

- **Pause/resume:** the VM stays resident in memory; `resumeToHttpMs` measures
  how long an already-started app server takes to answer after `resume()`.
- **Prepared rootfs cache:** `run --image` skips OCI extraction and rootfs
  materialization, booting a fresh Linux kernel against a throwaway sparse CoW
  overlay.

### Cross-Platform Speed Comparison

<p align="center">
  <img src="docs/assets/bench-cross-platform.svg" alt="Cross-Platform Speed: Linux/KVM vs Windows/WHP vs macOS/HVF" width="100%" />
</p>

### Real JavaScript App Servers (Linux/KVM)

<p align="center">
  <img src="docs/assets/bench-frameworks.svg" alt="Real JavaScript Framework Apps: Pause/Resume vs Cold Boot to HTTP" width="100%" />
</p>

| App | Pause/resume to HTTP | Cold boot to HTTP | Speedup |
| --- | ---: | ---: | ---: |
| Vite React | 5 ms | 2.01 s | 402× |
| Fastify | 8 ms | 1.16 s | 145× |
| plain Node HTTP | 10 ms | 1.15 s | 115× |
| Express | 16 ms | 1.16 s | 72× |
| Vite Vue | 25 ms | 3.31 s | 132× |
| Next.js hello-world | 50 ms | 2.60 s | 52× |

### macOS/HVF (Apple Silicon M1 Pro)

Measured on Apple M1 Pro (`macOS 27.2.1`, Node `v24.9.0`, 1 vCPU, 256 MiB RAM,
768 MiB disk) using [`npm run bench:macos-hvf`](bench/macos-hvf.mjs) with 3
cold builds (fresh OCI caches), 15 warm cached runs per image, and 20 live
Slirp pause/resume HTTP cycles.

<p align="center">
  <img src="docs/assets/bench-macos-hvf.svg" alt="macOS/HVF Optimization Impact on Apple M1 Pro" width="100%" />
</p>

| Workload | Baseline (`v0.1.4`) | Current (optimized) | Improvement |
| --- | ---: | ---: | ---: |
| `alpine:3.20` warm cached boot (median / p95, n=15) | 322 ms / 381 ms | **319 ms / 340 ms** | **-11% p95** (clean `shutdown`) |
| `ubuntu:24.04` warm cached boot (median / p95, n=15) | 1,393 ms / 1,836 ms *(panic/reset)* | **343 ms / 470 ms** *(clean shutdown)* | **4.1× faster** |
| `node:22-alpine` warm `node -e` (median / p95, n=15) | 645 ms / 966 ms | **399 ms / 461 ms** | **1.6× faster** |
| `alpine:3.20` cold OCI build+boot (median, n=3) | 3.23 s | **2.63 s** | **1.2× faster** |
| `ubuntu:24.04` cold OCI build+boot (median, n=3) | 9.14 s | **6.57 s** | **1.4× faster** |
| `node:22-alpine` cold OCI build+boot (median, n=3) | 15.25 s | **8.74 s** | **1.7× faster** |
| Live `pause()` median / p95 (20 cycles) | 1.8 ms / 1,799 ms | **1.5 ms / 1.9 ms** | **961× faster p95** |
| Live `resume()` median / p95 (20 cycles) | 5.9 ms / 14.5 ms | **1.5 ms / 2.0 ms** | **7.3× faster p95** |
| Live `resume → HTTP` median / p95 (Slirp) | 27.1 ms / 1,636 ms | **13.2 ms / 19.4 ms** | **84× faster p95** |

> Full raw JSON reports and Linux/KVM + Windows/WHP tables are in
> [docs/performance.md](docs/performance.md) (see
> [`bench/results/macos-hvf-before.json`](bench/results/macos-hvf-before.json)
> and
> [`bench/results/macos-hvf-after.json`](bench/results/macos-hvf-after.json)).

### Linux/KVM & Windows/WHP Prepared Rootfs Cache

| Platform | Path | Image / command | Cache | Wall time |
| --- | --- | --- | --- | ---: |
| Linux/KVM | Warm cached rootfs | `alpine:3.20`, `echo` | hit | 330-519 ms |
| Linux/KVM | Warm cached rootfs + `--fast-exit` | `alpine:3.20`, `echo` | hit | 357-416 ms |
| Linux/KVM | Warm cached rootfs | `node:22-alpine`, `node -e` | hit | 551-630 ms |
| Linux/KVM | Cold build into cache | `alpine:3.20`, `echo` | miss | 4.091 s |
| Linux/KVM | Cold build into cache | `node:22-alpine`, `node -e` | miss | 9.498 s |
| Windows/WHP | Warm command | `alpine:3.20`, `true` | hit | 618-621 ms |
| Windows/WHP | Cold command (WSL2 fallback) | `alpine:3.20`, `tty`/`stty` | miss | 12.280 s |
| Windows/WHP | Live Node HTTP server | `node:22-alpine` | running | pause 8 ms, resume-to-HTTP 58 ms |

Cold runs include `mkfs.ext4`, OCI pull/extract, rootfs materialization, guest
Linux boot, and command execution. Warm runs reuse the prepared ext4 rootfs from
`--cache-dir/rootfs` and boot it with a temporary sparse overlay, so guest writes
do not mutate the cached base.

Build times depend on network, npm, and OCI cache state; full methodology and
raw samples live in [docs/performance.md](docs/performance.md).

## Quick Start

```bash
npm install @misaelzapata/node-vmm

export NODE_VMM_KERNEL="$(node-vmm kernel fetch)"
sudo -n node-vmm doctor
sudo node-vmm run \
  --image alpine:3.20 \
  --cmd "uname -a && echo hello"
```

The Linux runtime needs `/dev/kvm` and root privileges for rootfs mounting,
network setup, and most VM runs. Use passwordless `sudo -n` in CI/release gates;
interactive local runs can use regular `sudo`.

```ts
import kvm from "@misaelzapata/node-vmm";

const result = await kvm.run({
  image: "alpine:3.20",
  cmd: "echo hello from a VM",
  disk: 256,
  net: "none",
});

console.log(result.guestOutput);
```

For the Node sandbox use case, run JavaScript directly:

```ts
const result = await kvm.runCode({
  image: "node:22-alpine",
  code: "console.log(process.version, 40 + 2)",
  sandbox: true,
  memory: 512,
  net: "none",
});
```

For repeated sandbox work, prepare once and run hot:

```ts
const template = await kvm.prepare({
  image: "alpine:3.20",
  cmd: "true",
  disk: 256,
  net: "none",
});

await template.run({ cmd: "echo hot path" });
await template.close();
```

Or use the sandbox-shaped API:

```ts
const sandbox = await kvm.createSandbox({
  image: "alpine:3.20",
  disk: 256,
  net: "none",
});

const result = await sandbox.process.exec("echo hello");
await sandbox.delete();
```

### Windows Quick Start

On Windows there are three moving parts, and the split is simple:

- **WHP runs the VM.** This is the actual hypervisor backend.
- **Prebuilt rootfs disks avoid WSL2.** For published release assets such as
  `alpine:3.20`, `node:20-alpine`, `node:22-alpine`, and
  `oven/bun:1-alpine`, `node-vmm` downloads a checked ext4 disk and boots it
  directly.
- **WSL2 is the fallback builder.** It is only used when `node-vmm` needs Linux
  filesystem tools to create a fresh ext4 disk from an OCI image that was not
  already cached or available as a prebuilt asset.

For the smoothest first run, enable WHP first. Install WSL2 when you also want
the fallback builder for images that do not have a published prebuilt disk.

One-time Windows setup:

```powershell
# Run PowerShell as Administrator.
# Enable Windows Hypervisor Platform if it is not already enabled.
Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All
```

Restart Windows if the command asks for it. Optional WSL2 fallback setup:

```powershell
wsl --install -d Ubuntu
wsl --set-default-version 2
wsl --update
wsl -d Ubuntu -u root -- sh -lc "apt-get update && apt-get install -y e2fsprogs util-linux python3 coreutils g++"
```

Now run a VM from Windows:

```powershell
npm install @misaelzapata/node-vmm

$env:NODE_VMM_KERNEL = node-vmm kernel fetch
node-vmm doctor

node-vmm run `
  --image alpine:3.20 `
  --interactive `
  --net auto `
  --cpus 1 `
  --mem 256
```

Without WSL2, `doctor` can report a missing `rootfs-builder`; that does not
block `--rootfs` runs or an `--image` run that succeeds through the prebuilt
rootfs path.

What happens on the first `--image` run for a supported prebuilt image:

1. `node-vmm` checks the prepared rootfs cache.
2. On a miss, it tries the package-versioned GitHub Release asset, for example
   `alpine-3.20.ext4.gz` plus `alpine-3.20.ext4.manifest.json`.
3. If the prebuilt asset verifies, WHP boots it directly from Windows with no
   WSL2 process.
4. If the prebuilt is missing or the image is unsupported, `node-vmm` falls back
   to WSL2 OCI rootfs creation when WSL2 is installed.

Already have a rootfs disk? Then WSL2 is not involved:

```powershell
node-vmm run `
  --rootfs .\alpine.ext4 `
  --interactive `
  --net none `
  --cpus 1 `
  --mem 256
```

The current Windows path has been validated with Alpine boot, `apk add htop`,
`apk add nodejs && node`, DNS, Slirp networking, TCP port forwarding, RNG,
clocksource setup, pause/resume/stop, and interactive `Ctrl-C` delivery inside
the guest.

### macOS Quick Start

On Apple Silicon macOS, HVF runs ARM64 Linux guests. The default macOS network
path is Slirp, so `--net auto` works without Linux TAP setup.

One-time macOS setup:

```bash
xcode-select --install
brew install e2fsprogs pkg-config libslirp glib
export PATH="$(brew --prefix e2fsprogs)/sbin:$PATH"
```

From a repo checkout, build and let the HVF test runner create a signed Node
copy with the `com.apple.security.hypervisor` entitlement:

```bash
npm ci --ignore-scripts
npm run build
npm run test:macos-hvf
```

Now run an Alpine or lightweight Ubuntu VM through the signed Node binary:

```bash
SIGNED_NODE="$HOME/.cache/node-vmm/node-hvf-signed"
KERNEL="$(node dist/src/main.js kernel fetch)"

# Lightweight Alpine interactive shell
"$SIGNED_NODE" dist/src/main.js run \
  --image alpine:3.20 \
  --kernel "$KERNEL" \
  --interactive \
  --net auto \
  --disk 512 \
  --cpus 1 \
  --mem 256

# Lightweight Ubuntu 24.04 interactive shell with apt-get & Ctrl-C ready
"$SIGNED_NODE" dist/src/main.js run \
  --image ubuntu:24.04 \
  --kernel "$KERNEL" \
  --interactive \
  --net auto \
  --disk 2048 \
  --cpus 1 \
  --mem 512
```

The current macOS path has been validated with Alpine, Ubuntu 24.04, and Debian
Bookworm ARM64 boot, local OCI rootfs creation (with clean guest permissions
for `_apt`), `/dev/ttyAMA0` interactive console with `setsid` job control and
`Ctrl-C`, `apk`/`apt-get` installs, DNS, Slirp networking, TCP port forwarding,
~1.4 ms pause/resume, SMP, and attached disks. Run `npm run bench:macos-hvf` to
benchmark your Apple Silicon machine locally.

## Docs At A Glance

- [CLI](#cli)
- [SDK API](docs/sdk.md)
- [Dockerfile and framework tutorials](docs/tutorials.md)
- [Snapshots and pause/resume](docs/snapshots.md)
- [Testing and release gates](docs/testing.md)
- [Performance measurements](docs/performance.md)
- [Publishing checklist](docs/publishing.md)
- [Windows WHP status](docs/windows.md)
- [macOS HVF status](docs/macos.md)

## Requirements

Linux/KVM runtime:

- Linux with `/dev/kvm`
- KVM enabled in BIOS/UEFI and loaded by the host kernel
- Node.js 18.19+
- Linux x64 npm installs use the bundled native prebuild by default
- `python3`, `make`, and `g++` are only needed when forcing or falling back to a
  local `node-gyp` build
- `libslirp-dev` and `libglib2.0-dev` are needed when forcing a local build
  that should support `network: "slirp"` / `--net slirp`
- `mkfs.ext4`, `mount`, `umount`, `truncate`, `install`
- `ip`, `iptables`, `sysctl` for `network: "auto"` / `--net auto`
- `git` for `--repo` / SDK repo builds
- root privileges through `sudo` for rootfs creation, mount/umount, and TAP/NAT
  setup
- `/dev/kvm` access for VM execution; many workflows are simplest as `sudo`
- Kernel downloads are SHA-256 checked. For custom kernel URLs, set
  `NODE_VMM_KERNEL_SHA256` or publish a `.sha256` sidecar next to the `.gz`.

Windows/WHP runtime:

- Windows 11 or Windows Server with Windows Hypervisor Platform enabled
- virtualization enabled in BIOS/UEFI
- Node.js 18.19+
- Windows x64 npm installs use the bundled WHP native prebuild and dependency
  DLLs by default; Visual Studio Build Tools are only needed when forcing or
  falling back to a local `node-gyp` build
- no Linux `sudo`; WHP runs as a normal Windows user
- native Slirp networking for `--net auto` and TCP port forwarding
- WSL2 is currently used only when Windows needs to build a fresh rootfs from an
  OCI image and no prebuilt or cached rootfs can satisfy the request
- inside WSL2, the builder needs common Linux filesystem tools such as
  `truncate`, `mkfs.ext4`, `mount`, `umount`, `python3`, and `install`
- `g++` inside WSL2 is only needed if the packaged Linux console helper prebuild
  is missing or stale

Windows without WSL2:

- works today when you pass an existing ext4 disk with
  `run --rootfs ./existing.ext4`
- also works when the prepared rootfs is already cached or when the release
  prebuilt rootfs download succeeds
- keeps the same WHP runtime features: boot, interactive console, networking,
  TCP ports, pause, resume, and stop
- fresh `run --image ...` for unsupported images still needs WSL2 until the
  native Windows ext4 writer ships

macOS/HVF runtime:

- Apple Silicon macOS with Hypervisor.framework
- Node.js 18.19+
- Darwin arm64 npm installs can use the bundled HVF native prebuild and dylibs
  when present; Xcode Command Line Tools, Python, and `node-gyp` are only needed
  when forcing or falling back to a local native build
- a Node binary signed with `com.apple.security.hypervisor`; `npm run
  test:macos-hvf` creates `~/.cache/node-vmm/node-hvf-signed`
- `e2fsprogs`, `pkg-config`, `libslirp`, and `glib` from Homebrew for local
  rootfs and native builds
- native Slirp networking for `--net auto` and TCP port forwarding
- local OCI rootfs builds for ARM64 images; Dockerfile and repo rootfs builds
  still require Linux
- ARM64 Linux `Image` kernels; Linux/KVM and Windows/WHP use x86_64 `vmlinux`
  instead

## What Can Run

| Workflow | Linux/KVM | Windows/WHP | macOS/HVF | Extra host dependency |
| --- | --- | --- | --- | --- |
| Import SDK / inspect `features()` | Yes | Yes | Yes | None |
| Build from OCI image | Yes | Yes, prebuilt first then WSL2 fallback | Yes, ARM64 local build | Linux: sudo/ext4 tools; Windows: WSL2 only on fallback; macOS: Homebrew `mkfs.ext4` |
| Build from Dockerfile or Git repo | Yes | Planned | Planned | Linux: sudo/ext4 tools |
| Run prepared rootfs with `--net none` | Yes | Yes | Yes | Linux needs `/dev/kvm`; Windows needs WHP; macOS needs signed Node with HVF entitlement |
| Run supported prebuilt image from cold cache | Yes | Yes, no WSL2 if release asset exists | Planned for ARM64 assets | Network access to GitHub Releases |
| Run `--image alpine:3.20` from cache | Yes | Yes | Yes | Cache must already contain the prepared rootfs |
| Run unsupported `--image ...` from cold cache | Yes | Yes, with WSL2 | Yes, when the OCI image has arm64 layers | OCI network access and ext4 builder |
| Interactive shell / getty console | Yes | Yes | Yes | Host terminal |
| `apk add`, DNS, outbound network | Yes | Yes | Yes | Linux TAP/NAT or explicit Slirp; Slirp on Windows/macOS |
| TCP port forwarding | Yes | Yes | Yes | Linux TAP/NAT or explicit Slirp; Slirp on Windows/macOS |
| Pause, resume, stop | Yes | Yes | Yes | Native backend |
| RNG device for guest entropy | Yes | Yes | Host kernel entropy path | Native backend |
| Multi-vCPU native runner | Yes | Yes | Yes | Full Linux guest SMP parity remains backend work |
| Persistent rootfs writes | Yes | Yes | Yes | Run an explicit `--rootfs` without `--sandbox` |
| Reset-on-exit rootfs writes | Yes | Yes | Yes | Use `--sandbox` / `--restore` or cached/prebuilt image runs |
| Persistent named root disks | Yes | Yes | Yes | `--persist` / SDK `persist` stores a root disk under `--cache-dir/disks`; `--reset` recreates it |
| Attached data disks | Yes | Yes | Yes | `--attach-disk` / SDK `attachDisks` maps existing disk files after `/dev/vda`, starting at `/dev/vdb` |
| Next.js, Vite React/Vue, Express, Fastify app servers | Yes | Smoke path in progress | Smoke path in progress | Rootfs/image support for the app |

## Running Without Sudo

Yes, VM execution can run without `sudo` when the host user can open `/dev/kvm`
and the VM does not need root-only setup. The root-only parts are rootfs
creation/mounting and `--net auto`; `--net slirp` avoids TAP/iptables setup when
the Linux native addon was built with libslirp.

One simple workflow is:

```bash
# One-time host setup. Log out/in afterward if your session does not pick up the group.
sudo usermod -aG kvm "$USER"
newgrp kvm
test -r /dev/kvm -a -w /dev/kvm

# Build the disk once with root because this mounts an ext4 image.
export NODE_VMM_KERNEL="$(node-vmm kernel fetch)"
sudo node-vmm build --image node:22-alpine --output ./node22.ext4 --disk 512
sudo chown "$USER:$USER" ./node22.ext4

# Run from the prepared disk without sudo. Keep networking off.
node-vmm run \
  --rootfs ./node22.ext4 \
  --cmd "node -e 'console.log(40 + 2)'" \
  --sandbox \
  --net none
```

Use `--sandbox` for this path: the base rootfs is opened read-only and writes go
to a user-owned sparse overlay that is deleted afterward. `--net auto` still
needs `sudo`; use `--net none` for rootless runs.

## Cache And Reuse

`run --image` keeps two caches under `--cache-dir`:

- OCI blobs in `blobs/`
- prepared ext4 rootfs images in `rootfs/`

The default cache directory is `/tmp/node-vmm/oci-cache`. On a cache hit,
`node-vmm` boots the cached base rootfs with a temporary sparse overlay, so
commands like `apk add htop` are fast on repeat runs and do not mutate the base
image. Use `node-vmm build --output ./app.ext4` plus `run --rootfs ./app.ext4`
when you want an explicit disk artifact you can move, inspect, or version
outside the cache.

## Disk Persistence, Reset, And Attached Disks

The public disk model has one ext4 root disk, optional sparse overlays, and
optional attached data disks:

- `node-vmm run --rootfs ./state.ext4` without `--sandbox` opens that disk as
  writable, so guest changes persist in `state.ext4`.
- `node-vmm run --rootfs ./state.ext4 --sandbox` resets on exit by writing guest
  changes to a temporary overlay and deleting it afterward.
- `node-vmm run --image ...` uses the prepared-rootfs cache when possible and
  automatically adds an overlay, so cache and prebuilt base disks are not
  mutated by guest writes.
- `--persist NAME` / SDK `persist: "name"` creates or reuses a stateful root
  disk under `--cache-dir/disks`. For example, `--persist node-work` creates
  `disks/node-work.ext4` plus `disks/node-work.json` metadata. The name must be
  a simple letters/numbers/`.`/`_`/`-` value.
- `--disk-path PATH` / SDK `diskPath` creates or reuses an explicit stateful
  root disk path. It cannot be combined with `persist` or `rootfsPath`.
- `--disk-size MIB` / SDK `diskSizeMiB` chooses the ext4 size at build, cold
  cache, or persistent-disk materialization time. Numeric `--disk MIB` still
  works as a legacy alias. Persistent and explicit root disks can grow by
  truncating the host file and asking the guest to run `resize2fs` when present;
  shrinking is rejected.
- `--attach-disk PATH`, `--attach-disk-ro PATH`, and SDK `attachDisks` attach
  existing data disk files after the root disk, starting at `/dev/vdb`.
  Attached disks are not formatted or mounted for the guest; create the
  filesystem you want inside the VM or ahead of time.

Write and resize rules are intentionally boring:

- `--persist`, `--disk-path`, and writable `--rootfs` run the guest against the
  real root disk file as `/dev/vda`; writes to `/dev/vda` remain there.
- `--image` without `--persist`/`--disk-path` protects the shared cached or
  prebuilt base image with a sparse overlay. The overlay receives writes and is
  removed after the run unless you explicitly keep it for debugging.
- `--reset` only applies to `--persist` or `--disk-path`. It recreates that
  stateful root disk from the currently selected source image/rootfs.
- A named persistent disk remembers the source it came from in its `.json`
  metadata. Reusing the same name with a different image/rootfs fails until you
  pass `--reset`, which prevents accidental state reuse across unrelated guests.
- Growing a root disk extends the host file first. On the next boot, node-vmm
  passes `node_vmm.resize_rootfs=1`; the guest init script runs
  `resize2fs /dev/vda` when the image provides it. Attached data disks are never
  resized automatically.

Examples:

```bash
# Named persistent root disk in the node-vmm cache.
node-vmm run \
  --image node:22-alpine \
  --persist node-work \
  --disk-size 2048 \
  --cmd "node -e \"console.log(process.version)\"" \
  --net auto

# Recreate that named disk from the current image.
node-vmm run --image node:22-alpine --persist node-work --reset --cmd "true"

# Explicit root disk path.
node-vmm run \
  --image alpine:3.20 \
  --disk-path ./work.ext4 \
  --disk-size 1024 \
  --cmd "echo persisted > /root/marker" \
  --net none

# Existing extra data disk plus a read-only seed disk.
node-vmm run \
  --rootfs ./root.ext4 \
  --attach-disk ./data.ext4 \
  --attach-disk-ro ./seed.ext4 \
  --cmd "lsblk && mount /dev/vdb /mnt" \
  --net none
```

## Kernel

`node-vmm` can download a default guest kernel artifact for local development:

```bash
export NODE_VMM_KERNEL="$(node-vmm kernel fetch)"
node-vmm kernel find
```

`node-vmm kernel fetch` downloads and gunzips the default `vmlinux` into
`~/.cache/node-vmm/kernels`. You can still pass `--kernel ./vmlinux` explicitly,
and `NODE_VMM_KERNEL` is the primary environment override. Downloaded kernels
must match a built-in SHA-256, `NODE_VMM_KERNEL_SHA256`, or a `.sha256` sidecar.
`NODE_VMM_KERNEL_MAX_GZIP_BYTES` and `NODE_VMM_KERNEL_MAX_BYTES` cap compressed
and decompressed kernel size.

## CLI

The npm package exposes the `node-vmm` CLI through `package.json#bin`. Install it
globally, run it with `npx`, or use the local project binary:

```bash
npm install -g @misaelzapata/node-vmm
node-vmm --help

npx @misaelzapata/node-vmm kernel fetch

npm install @misaelzapata/node-vmm
npx @misaelzapata/node-vmm features
```

On Linux x64 and Windows x64 the package includes native prebuilds under
`prebuilds/<platform>-x64/`, so normal installs do not compile the addon. Set
`NODE_VMM_FORCE_NATIVE_BUILD=1` before `npm rebuild @misaelzapata/node-vmm` if
you want to rebuild it locally.

```bash
sudo node-vmm doctor

sudo node-vmm build \
  --image alpine:3.20 \
  --output ./alpine.ext4 \
  --disk 256

sudo node-vmm boot \
  --disk ./alpine.ext4 \
  --net none

sudo node-vmm run \
  --image alpine:3.20 \
  --cmd /bin/sh \
  --interactive
```

In an interactive console, `exit` or `Ctrl-D` exits the guest shell normally.
On macOS/HVF, `Ctrl-C` is delivered to the guest TTY so foreground commands are
interrupted without tearing down the VM.

```bash
sudo node-vmm run \
  --rootfs ./alpine.ext4 \
  --cmd "echo hot path" \
  --sandbox \
  --net none

sudo node-vmm run \
  --dockerfile ./Dockerfile \
  --context . \
  --cmd "node -e 'console.log(process.version)'"

sudo node-vmm build \
  --repo https://github.com/user/app.git \
  --ref main \
  --subdir apps/web \
  --output ./app.ext4 \
  --disk 4096
```

`--repo` clones into temporary storage, uses `--subdir` or `--context` as the
Docker build context, builds with the repo Dockerfile, and removes the checkout
after the rootfs is written.

### Publishing App Ports

For server apps, use Docker-style TCP publishing with `-p`/`--publish`.
Automatic networking uses a TAP device and NAT, so it requires `sudo`:

```bash
sudo node-vmm run \
  --image node:22-alpine \
  --cmd "node -e \"require('node:http').createServer((_, r) => r.end('ok\\n')).listen(3000, '0.0.0.0')\"" \
  --net auto \
  -p 3000:3000

curl http://127.0.0.1:3000
```

The syntax matches Docker's common TCP form:

- `-p 3000` publishes guest port `3000` on a random local port.
- `-p 8080:3000` publishes `127.0.0.1:8080` to guest port `3000`.
- `-p 127.0.0.1:8080:3000/tcp` binds an explicit host address.

Only TCP is proxied in the current Linux/KVM release.

## SDK

The root export provides the stable high-level SDK:

- default `kvm`
- `kvm.run(options)`
- `kvm.start(options)` / `kvm.startVm(options)`
- `kvm.runCode(options)`
- `kvm.boot(options)`
- `kvm.build(options)`
- `kvm.prepare(options)`
- `kvm.createSandbox(options)`
- `kvm.createSnapshot(options)`
- `kvm.restoreSnapshot(options)`
- `kvm.doctor()`
- `kvm.features()`
- short named exports: `run`, `boot`, `build`, `prepare`, `createSandbox`
- live VM exports: `start`, `startVm`, `startImage`
- `createNodeVmmClient(options)`
- `buildRootfsImage(options)`
- `bootRootfs(options)`
- `runImage(options)`
- `prepareSandbox(options)`

## Next.js

Use `node-vmm` only from server code. For example, an App Router route handler:

```ts
// app/api/sandbox/route.ts
import kvm from "@misaelzapata/node-vmm";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const { code } = await request.json();
  const result = await kvm.runCode({
    image: "node:22-alpine",
    code,
    language: "javascript",
    sandbox: true,
    memory: 512,
    net: "none",
    timeoutMs: 10_000,
  });

  return Response.json({
    stdout: result.guestOutput,
    status: result.guestStatus ?? 0,
    runs: result.runs,
  });
}
```

Run Next with the kernel resolved once:

```bash
export NODE_VMM_KERNEL="$(node-vmm kernel fetch)"
npm run dev
```

Do not import `@misaelzapata/node-vmm` from Client Components or edge routes;
the native addon belongs in the Node.js server runtime.

## Framework Apps

For app servers, build from the app's Dockerfile and publish the HTTP port:

```bash
sudo node-vmm build --dockerfile Dockerfile --context . --output ./app.ext4 --disk 4096
sudo node-vmm run --rootfs ./app.ext4 --net auto -p 3000:3000 --sandbox --timeout-ms 0
curl http://127.0.0.1:3000
```

The release gate boots real generated apps for plain Node HTTP, Express,
Fastify, Next.js, Vite React, and Vite Vue. See
[Framework tutorials](docs/tutorials.md) for Dockerfile templates and server
code.

Subpath exports are also available for advanced users:

```ts
import { pullOciImage } from "@misaelzapata/node-vmm/oci";
import { buildRootfs } from "@misaelzapata/node-vmm/rootfs";
import { runKvmVm } from "@misaelzapata/node-vmm/kvm";
import { materializePersistentDisk } from "@misaelzapata/node-vmm/disk";
```

`node-vmm` is ESM-only. CommonJS projects can use dynamic import:

```js
const { features } = await import("@misaelzapata/node-vmm");
```

For full API notes, Next.js usage, testing, and publishing, see:

- [SDK API](docs/sdk.md)
- [Feature matrix](docs/features.md)
- [Framework tutorials](docs/tutorials.md)
- [Launch demo](docs/demo.md)
- [Testing and coverage](docs/testing.md)
- [Performance](docs/performance.md)
- [Snapshots and fast restore](docs/snapshots.md)
- [Windows WHP backend](docs/windows.md)
- [macOS HVF backend](docs/macos.md)
- [Publishing](docs/publishing.md)

## Current v1 Support

- x86_64 KVM on Linux, 1-64 active vCPUs
- working x86_64 WHP backend on Windows for Linux guest VMs
- working arm64 HVF backend on Apple Silicon macOS for Linux guest VMs
- x86_64 ELF `vmlinux` kernels for KVM/WHP and ARM64 Linux `Image` kernels for
  HVF
- UART console with batch and interactive modes
- Windows getty/ttyS0 interactive console with VT input, arrow keys, `Ctrl-C`
  delivered to the guest, and low idle CPU usage
- macOS PL011 `/dev/ttyAMA0` interactive console with boot loading progress,
  host TTY sizing, and guest `Ctrl-C` delivery
- virtio-mmio block root disk at `/dev/vda`
- CLI/SDK attached data disks after `/dev/vda`, starting at `/dev/vdb`
- virtio-mmio RNG for guest entropy
- sparse copy-on-write `--sandbox` restore mode
- prebuilt rootfs downloads for common Alpine, Node, and Bun images before WSL2
  fallback
- core `snapshot create` / `snapshot restore` bundle commands
- virtio-mmio network through TAP/NAT on Linux and Slirp on Windows/macOS
- Docker-style TCP port forwarding on Linux/KVM, Windows/WHP, and macOS/HVF
- WHP and HVF pause/resume/stop lifecycle controls
- WHP clocksource/timer path and HVF host UTC init path for Alpine guests
- OCI download progress and rootfs cache reuse
- OCI manifest/index resolution, gzip layers, cache, and basic whiteouts
- Dockerfile builds for common Node/JS app patterns without Docker Engine

`--cpus` / `cpus` is wired through the CLI, SDK, native KVM runtime, ACPI/MP
tables, and snapshot manifests. Values must be integers from `1` to `64`.

Next release work: native no-WSL Windows rootfs creation for unsupported images,
broader Dockerfile instruction coverage, migration, jailer, bzImage boot,
stronger full Linux guest SMP parity on WHP, reusable attached-disk creation and
format helpers, and the long-lived in-guest exec agent.
