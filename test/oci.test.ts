import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, readlink, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { create as createTar } from "tar";

import { extractOciImageToDir, parseImageReference, pullOciImage, type PulledOciImage } from "../src/oci.js";
import { runCommand } from "../src/process.js";
import { buildRootfs } from "../src/rootfs.js";

async function tempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "node-vmm-oci-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function descriptor(body: string) {
  return {
    mediaType: "application/vnd.oci.image.layer.v1.tar+gzip",
    digest: "sha256:" + createHash("sha256").update(body).digest("hex"),
    size: Buffer.byteLength(body),
  };
}

function fakeRegistry(t: TestContext, layers: string[], getBlob: (body: string) => Promise<Response>) {
  const config = JSON.stringify({ config: { Cmd: ["echo", "ok"] } });
  const blobs = new Map([config, ...layers].map((body) => [descriptor(body).digest, body]));
  const manifest = {
    schemaVersion: 2,
    config: { ...descriptor(config), mediaType: "application/vnd.oci.image.config.v1+json" },
    layers: layers.map(descriptor),
  };
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.host, "fixture.invalid");
    if (url.pathname === "/v2/test/manifests/latest") return new Response(JSON.stringify(manifest));
    const body = blobs.get(path.posix.basename(url.pathname));
    assert.ok(body !== undefined, "unexpected blob " + url.pathname);
    return getBlob(body);
  };
}

test("OCI pulls overlap, deduplicate digests, preserve manifest order and recheck cached contents", async (t) => {
  const cacheDir = await tempDir(t);
  const layers = ["first", "second", "first", "third", "fourth"];
  const options = { image: "fixture.invalid/test", cacheDir };
  let active = 0;
  let peak = 0;
  let requests = 0;
  fakeRegistry(t, layers, async (body) => {
    requests++;
    peak = Math.max(peak, ++active);
    await sleep(body === "first" ? 40 : 15);
    active--;
    return new Response(body);
  });
  const image = await pullOciImage(options);
  assert.ok(peak > 1 && peak <= 3, "peak concurrent requests: " + peak);
  assert.equal(requests, 5);
  assert.deepEqual(image.config.cmd, ["echo", "ok"]);
  assert.deepEqual(await Promise.all(image.layers.map((layer) => readFile(layer.path, "utf8"))), layers);
  assert.deepEqual(await pullOciImage(options), image);
  assert.equal(requests, 5);
  await writeFile(image.layers[0].path, "different");
  await assert.rejects(pullOciImage(options), /OCI blob digest mismatch/);
});

test("OCI rejects a bad stream without publishing it or leaving unfinished writes", async (t) => {
  const cacheDir = await tempDir(t);
  let active = 0;
  fakeRegistry(t, ["a", "b", "c", "d"], async (body) => {
    active++;
    await sleep(body === "a" ? 0 : 20);
    active--;
    return new Response(body === "a" ? "bad" : body);
  });
  await assert.rejects(pullOciImage({ image: "fixture.invalid/test", cacheDir }), /OCI blob digest mismatch/);
  assert.equal(active, 0);
  const files = await readdir(path.join(cacheDir, "blobs"));
  assert.ok(!files.some((file) => file.includes(".tmp-")));
  assert.ok(!files.includes(descriptor("a").digest.replace(":", "_")));
});

test("OCI enforces the byte limit while streaming even without a content length", async (t) => {
  const cacheDir = await tempDir(t);
  const previous = process.env.NODE_VMM_OCI_MAX_BLOB_BYTES;
  process.env.NODE_VMM_OCI_MAX_BLOB_BYTES = "64";
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_VMM_OCI_MAX_BLOB_BYTES;
    else process.env.NODE_VMM_OCI_MAX_BLOB_BYTES = previous;
  });
  fakeRegistry(t, ["a"], async (body) => new Response(body === "a" ? "a".repeat(65) : body));
  await assert.rejects(pullOciImage({ image: "fixture.invalid/test", cacheDir }), /exceeds 64 bytes/);
  const files = await readdir(path.join(cacheDir, "blobs"));
  assert.ok(!files.some((file) => file.includes(".tmp-")));
  assert.ok(!files.includes(descriptor("a").digest.replace(":", "_")));
});

test("OCI worker and in-process extraction apply whiteouts, opaque directories and guest links in layer order", {
  skip: process.platform === "win32",
}, async (t) => {
  const base = await tempDir(t);
  const image: PulledOciImage = {
    ref: parseImageReference("fixture.invalid/test"),
    config: { env: [], entrypoint: [], cmd: [], workingDir: "/" },
    layers: [],
  };
  for (const name of ["lower", "upper"]) {
    const cwd = path.join(base, name);
    await mkdir(path.join(cwd, "etc"), { recursive: true });
    await chmod(path.join(cwd, "etc"), 0o755);
    if (name === "lower") {
      await writeFile(path.join(cwd, "old"), "remove");
      await writeFile(path.join(cwd, "etc/old"), "remove");
      await writeFile(path.join(cwd, "keep"), "keep");
    } else {
      await writeFile(path.join(cwd, ".wh.old"), "");
      await writeFile(path.join(cwd, "etc/.wh..wh..opq"), "");
      await writeFile(path.join(cwd, "etc/passwd"), "new");
      await chmod(path.join(cwd, "etc/passwd"), 0o644);
      await symlink("/keep", path.join(cwd, "etc/link"));
    }
    const file = cwd + ".tar.gz";
    await createTar({ file, cwd, gzip: true }, await readdir(cwd));
    image.layers.push({ ...descriptor(name), path: file });
  }
  const worker = fileURLToPath(new URL("../src/oci-extract-worker.js", import.meta.url));
  const umask = process.umask();
  for (const mode of ["async", "worker"]) {
    const dir = path.join(base, mode);
    await mkdir(dir);
    if (mode === "async") {
      await extractOciImageToDir(image, dir);
    } else {
      await runCommand("/bin/sh", ["-c", 'umask 077; exec "$@"', "extract", process.execPath, worker, dir], {
        input: JSON.stringify(image),
        capture: true,
      });
      assert.equal((await stat(path.join(dir, "etc"))).mode & 0o777, 0o755);
      assert.equal((await stat(path.join(dir, "etc/passwd"))).mode & 0o777, 0o644);
      assert.equal(process.umask(), umask);
    }
    assert.deepEqual((await readdir(dir)).sort(), ["etc", "keep"]);
    assert.deepEqual((await readdir(path.join(dir, "etc"))).sort(), ["link", "passwd"]);
    assert.equal(await readlink(path.join(dir, "etc/link")), "../keep");
    assert.equal(await readFile(path.join(dir, "etc/link"), "utf8"), "keep");
    assert.equal(await readFile(path.join(dir, "etc/passwd"), "utf8"), "new");
  }
  const limited = path.join(base, "limited");
  await mkdir(limited);
  await assert.rejects(runCommand(process.execPath, [worker, limited], {
    input: JSON.stringify(image),
    capture: true,
    env: { ...process.env, NODE_VMM_OCI_MAX_EXTRACT_BYTES: "1" },
  }), /OCI layer extraction is too large/);
});

test("Darwin rejects invalid disk sizes before building or opening the output", {
  skip: process.platform !== "darwin",
}, async (t) => {
  const dir = await tempDir(t);
  const output = path.join(dir, "existing.ext4");
  await writeFile(output, "existing");
  for (const diskMiB of [-1, 0, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(buildRootfs({
      image: "fixture.invalid/test", output, contextDir: dir, tempDir: dir, cacheDir: dir,
      diskMiB, buildArgs: {}, env: {},
    }), /diskMiB must be a positive integer/);
  }
  assert.equal(await readFile(output, "utf8"), "existing");
});
