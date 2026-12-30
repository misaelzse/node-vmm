const SHELL_CACHE = "node-vmm-shell-v2";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./sdk/node-vmm-browser.mjs",
  "./vendor/xterm.css",
  "./vendor/xterm.js",
  "./vendor/addon-fit.js",
  "./vendor/addon-web-links.js",
  "./vendor/libv86.js",
  "./vendor/libv86.mjs",
  "./vendor/v86.wasm",
];

const BASE_PATH = new URL("./", self.location).pathname;
const VM_PREFIX = `${BASE_PATH}_vm/`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("node-vmm-shell-") && k !== SHELL_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToUint8Array(b64) {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function askWindowForVmHttp(payload) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const win of windows) {
    try {
      const reply = await new Promise((resolve) => {
        const ch = new MessageChannel();
        const timer = setTimeout(() => resolve(null), 15000);
        ch.port1.onmessage = (ev) => {
          clearTimeout(timer);
          resolve(ev.data || null);
        };
        win.postMessage({ type: "vmm-http-req", ...payload }, [ch.port2]);
      });
      if (reply && reply.handled) {
        return reply;
      }
    } catch {
      // try next client
    }
  }
  return null;
}

async function handleVmProxyRequest(req, vmId, port, guestPath) {
  const headers = {};
  req.headers.forEach((v, k) => {
    const lk = k.toLowerCase();
    if (lk !== "host" && lk !== "connection" && lk !== "accept-encoding") {
      headers[k] = v;
    }
  });

  let bodyBase64 = "";
  if (req.method !== "GET" && req.method !== "HEAD") {
    const buf = await req.arrayBuffer();
    if (buf.byteLength > 0) {
      bodyBase64 = arrayBufferToBase64(buf);
    }
  }

  const reply = await askWindowForVmHttp({
    vmId,
    port,
    method: req.method,
    path: guestPath,
    headers,
    bodyBase64,
  });

  if (!reply) {
    return new Response(
      `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:24px;background:#09090b;color:#fafafa"><h3>VM "${vmId}" no encontrada</h3><p>Mantené abierta la pestaña principal del playground con la VM encendida.</p></body>`,
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  if (reply.error) {
    return new Response(
      `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:24px;background:#09090b;color:#fafafa"><h3>No hay servidor escuchando en :${port}</h3><pre style="color:#a1a1aa">${reply.error}</pre><p>Hacé click en "Levantar servidor :${port}" o corré <code>python3 -m http.server ${port}</code> dentro de Linux.</p></body>`,
      { status: 502, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  const respHeaders = new Headers();
  for (const [k, v] of Object.entries(reply.headers || {})) {
    const lk = k.toLowerCase();
    if (lk !== "content-length" && lk !== "transfer-encoding" && lk !== "connection") {
      try {
        respHeaders.set(k, String(v));
      } catch {
        // ignore invalid header
      }
    }
  }
  if (!respHeaders.has("Content-Type")) {
    respHeaders.set("Content-Type", "text/html; charset=utf-8");
  }
  respHeaders.set("Cache-Control", "no-store");

  const bodyBytes = base64ToUint8Array(reply.bodyBase64);
  return new Response(bodyBytes, {
    status: Number(reply.status) || 200,
    headers: respHeaders,
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Virtual inbound HTTP bridge to running WASM Linux servers: /_vm/<vmId>/<port>/<path>
  if (url.pathname.startsWith(VM_PREFIX)) {
    const tail = url.pathname.slice(VM_PREFIX.length);
    const parts = tail.split("/");
    const vmId = decodeURIComponent(parts[0] || "");
    const port = Number(parts[1] || 8000);
    const guestPath = "/" + parts.slice(2).join("/") + (url.search || "");
    if (vmId && port > 0 && port < 65536) {
      event.respondWith(handleVmProxyRequest(req, vmId, port, guestPath));
      return;
    }
  }

  if (req.method !== "GET") return;

  // Large binary assets/images are cached explicitly by node-vmm-browser.mjs in Cache API
  if (url.pathname.includes("/images/") || url.pathname.includes("/assets/")) {
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, clone)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req)),
  );
});
