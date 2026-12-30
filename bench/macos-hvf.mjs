// npm run -s bench:macos-hvf > hvf.json
// Requires an entitled arm64 Node, a local kernel and mkfs.ext4. No sudo.
// NODE_VMM_BENCH_COLD, NODE_VMM_BENCH_WARM and NODE_VMM_BENCH_CYCLES
// control fresh caches per image, hits per cache and HTTP cycles per server.
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error("bench:macos-hvf requires Apple Silicon and macOS");
}

// SDK and mke2fs progress both use stdout. Route them to stderr in the
// entitled child so stdout contains only a complete, parseable report.
if (!process.send) {
  const signed = path.join(os.homedir(), ".cache", "node-vmm", "node-hvf-signed");
  const child = fork(new URL(import.meta.url), [], {
    execPath: process.env.NODE_VMM_HVF_NODE || (existsSync(signed) ? signed : process.execPath),
    stdio: ["ignore", 2, 2, "ipc"],
  });
  let report;
  child.once("message", (message) => { report = message; });
  child.once("exit", (code) => {
    if (code !== 0 || !report) process.exitCode = code || 1;
    else console.log(JSON.stringify(report, null, 2));
  });
} else {
  process.send(await benchmark());
}

function count(name, fallback) {
  const value = Number(process.env["NODE_VMM_BENCH_" + name] ?? fallback);
  assert(Number.isSafeInteger(value) && value > 0, name + " must be a positive integer");
  return value;
}

function elapsed(start) {
  return Number((performance.now() - start).toFixed(3));
}

function stats(samples, field) {
  const sorted = samples.map((s) => s[field]).sort((a, b) => a - b);
  const n = sorted.length;
  const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2;
  return { n, min: sorted[0], median: Number(median.toFixed(3)), p95: sorted[Math.ceil(0.95 * n) - 1], max: sorted[n - 1] };
}

async function benchmark() {
  const { probeHvf, requireKernelPath, runImage, startVm } = await import("../dist/src/index.js");
  const probe = probeHvf();
  assert(probe.available, probe.reason || "HVF unavailable. Check the Node hypervisor entitlement.");
  const kernelPath = await requireKernelPath();
  const cold = count("COLD", 3);
  const warm = count("WARM", 5);
  const cycles = count("CYCLES", 20);
  const machine = { cpus: 1, memMiB: 256, diskMiB: 768, platformArch: "arm64", prebuilt: "off" };
  const report = {
    date: new Date().toISOString(),
    host: { cpu: os.cpus()[0].model, macOS: execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim(), node: process.version },
    kernel: { name: path.basename(kernelPath), sha256: createHash("sha256").update(await readFile(kernelPath)).digest("hex") },
    machine, cold, warm, cycles,
    boot: [],
  };
  for (const image of ["alpine:3.20", "ubuntu:24.04", "node:22-alpine"]) {
    const node = image === "node:22-alpine";
    const cmd = node ? `node -e "console.log('node-vmm-bench-ok',process.arch)"` : "echo node-vmm-bench-ok";
    const group = { image, cmd, network: "none", cold: [], warm: [] };
    for (let i = 0; i < cold; i++) {
      const cacheDir = await mkdtemp(path.join(os.tmpdir(), "node-vmm-bench-hvf-"));
      try {
        const opts = { ...machine, kernelPath, image, cacheDir };
        for (let j = 0; j <= warm; j++) {
          const kind = j === 0 ? "cold" : "warm";
          // Wall time includes SDK setup, command, shutdown and cleanup.
          // The starting log separates host preparation from VM execution.
          let prepareMs;
          const start = performance.now();
          const result = await runImage({ ...opts, cmd, network: "none", timeoutMs: 60_000 }, {
            logger: (line) => { if (line.startsWith("node-vmm starting ")) prepareMs = elapsed(start); },
          });
          const totalMs = elapsed(start);
          assert.equal(result.builtRootfs, j === 0, "unexpected cache state");
          assert.equal(result.guestStatus, 0, result.console);
          assert.equal(result.guestOutput.trim(), node ? "node-vmm-bench-ok arm64" : "node-vmm-bench-ok");
          assert.ok(prepareMs !== undefined);
          const panic = result.console.includes("Kernel panic");
          // Only opt in when measuring old revisions with no guest poweroff.
          if (process.env.NODE_VMM_BENCH_ALLOW_RESET === "1" && result.exitReason === "reset") {
            console.error("WARNING: guest reset after command completion", { panic });
          } else {
            assert.equal(result.exitReason, "shutdown", result.console);
            assert.equal(panic, false, result.console);
          }
          group[kind].push({ totalMs, prepareMs, runs: result.runs, guestStatus: result.guestStatus, exitReason: result.exitReason, panic });
          console.error(image, kind, totalMs, "ms", result.exitReason);
        }
        const blobs = (await readdir(path.join(cacheDir, "blobs"))).sort();
        if (group.blobs) assert.deepEqual(blobs, group.blobs, "OCI image changed between samples");
        group.blobs = blobs;
        if (node && i === cold - 1) report.slirp = await measureSlirp(startVm, opts, cycles);
      } finally {
        await rm(cacheDir, { recursive: true, force: true });
      }
    }
    group.coldMs = stats(group.cold, "totalMs");
    group.warmMs = stats(group.warm, "totalMs");
    report.boot.push(group);
  }
  return report;
}

function request(port, id, timeoutMs) {
  return new Promise((resolve, reject) => {
    // Each sample opens a fresh TCP connection and must echo its own path.
    const req = http.get({ host: "127.0.0.1", port, path: "/" + id, agent: false, signal: AbortSignal.timeout(timeoutMs) }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", reject);
  });
}

async function measureSlirp(startVm, options, cycles) {
  const cmd = `node -e "require('http').createServer((req,res)=>res.end('hvf'+req.url)).listen(3000,'0.0.0.0')"`;
  const vm = await startVm({ ...options, cmd, network: "slirp", ports: ["0:3000"], timeoutMs: 90_000 });
  // Surface a worker error during startup via wait(), even if the port never opens.
  const done = vm.wait();
  done.catch(() => {});
  try {
    const port = vm.network.ports?.[0]?.hostPort;
    assert.ok(port > 0 && vm.network.mode === "slirp" && !vm.builtRootfs);
    const deadline = performance.now() + 30_000;
    for (;;) {
      if (vm.state() === "exited") throw new Error((await done).console);
      try {
        assert.deepEqual(await request(port, "ready", 2000), { status: 200, body: "hvf/ready" });
        break;
      } catch (error) {
        if (performance.now() >= deadline) throw error;
        await sleep(50);
      }
    }

    const samples = [];
    for (let i = 0; i < cycles; i++) {
      const start = performance.now();
      await vm.pause();
      const pauseMs = elapsed(start);
      assert.equal(vm.state(), "paused");
      await sleep(50);
      const resumeStart = performance.now();
      await vm.resume();
      const resumeMs = elapsed(resumeStart);
      assert.equal(vm.state(), "running");
      const response = await request(port, i, 10_000);
      const resumeToHttpMs = elapsed(resumeStart);
      assert.deepEqual(response, { status: 200, body: "hvf/" + i });
      samples.push({ pauseMs, resumeMs, resumeToHttpMs });
      console.error("slirp", samples.at(-1));
    }
    // This negative probe is deliberately outside all timed cycles.
    await vm.pause();
    assert.equal(vm.state(), "paused");
    await assert.rejects(request(port, "paused", 250), { name: "AbortError" });
    await vm.resume();
    assert.deepEqual(await request(port, "after", 10_000), { status: 200, body: "hvf/after" });
    assert.equal((await vm.stop()).exitReason, "host-stop");
    return {
      image: options.image, pausedForMs: 50, blockedWhilePaused: true, samples,
      pauseMs: stats(samples, "pauseMs"), resumeMs: stats(samples, "resumeMs"),
      resumeToHttpMs: stats(samples, "resumeToHttpMs"),
    };
  } finally {
    if (vm.state() !== "exited") await vm.stop();
    await done;
  }
}
