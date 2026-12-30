const SHELL_CACHE = "node-vmm-shell-v1";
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

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => undefined),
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

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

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
