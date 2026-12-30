import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".gz": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".ext4": "application/octet-stream",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || `${HOST}:${PORT}`}`);
  let relPath = decodeURIComponent(url.pathname);
  if (relPath === "/" || relPath.endsWith("/")) {
    relPath += "index.html";
  }

  const fullPath = path.resolve(DIST_DIR, `.${relPath}`);
  if (!fullPath.startsWith(DIST_DIR) || !existsSync(fullPath) || statSync(fullPath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const stat = statSync(fullPath);
  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME[ext] || "application/octet-stream";
  const baseHeaders = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": ext === ".html" || ext === ".json" ? "no-cache" : "public, max-age=3600",
  };

  if (req.method === "HEAD") {
    res.writeHead(200, { ...baseHeaders, "Content-Length": stat.size });
    res.end();
    return;
  }

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    const start = match[1] === "" ? Math.max(0, stat.size - Number(match[2])) : Number(match[1]);
    const end = match[2] === "" ? stat.size - 1 : Math.min(stat.size - 1, Number(match[2]));
    if (start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      ...baseHeaders,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Content-Length": end - start + 1,
    });
    createReadStream(fullPath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, { ...baseHeaders, "Content-Length": stat.size });
  createReadStream(fullPath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`node-vmm static browser playground serving ${DIST_DIR}`);
  console.log(`  http://${HOST}:${PORT}/`);
});
