// Cross-origin isolation (COOP / COEP for SharedArrayBuffer + WASM threads) + PWA offline cache.
// Note: ../models/* is outside web/ scope, so index.html caches model files directly in MODEL_CACHE.
const SHELL_CACHE = "tinyasr-shell-v3";
const MODEL_CACHE = "tinyasr-models-v1";
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];

function withCoi(res) {
  if (!res || res.status === 0) return res;
  const h = new Headers(res.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "cross-origin");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener("install", ev => {
  ev.waitUntil(
    caches.open(SHELL_CACHE)
      .then(c => c.addAll(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", ev => {
  ev.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== SHELL_CACHE && k !== MODEL_CACHE && k !== "tinyasr-pwa-v1").map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", ev => {
  const r = ev.request;
  if (r.method !== "GET") return;
  if (r.cache === "only-if-cached" && r.mode !== "same-origin") return;

  const url = new URL(r.url);
  if (url.origin !== self.location.origin) {
    ev.respondWith(fetch(r).then(withCoi));
    return;
  }

  // Heavy binary assets (WASM & models): cache-first for fast offline reuse
  if (/\.(wasm|gz|tzf|onnx|bin|tpar)$/i.test(url.pathname)) {
    ev.respondWith((async () => {
      const hit = await caches.match(r);
      if (hit) return withCoi(hit);
      const cache = await caches.open(MODEL_CACHE);
      const res = await fetch(r);
      if (res.ok) cache.put(r, res.clone());
      return withCoi(res);
    })());
    return;
  }

  // App shell (HTML / manifest / icons): network-first with offline cache fallback
  ev.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      const res = await fetch(r);
      if (res.ok) cache.put(r, res.clone());
      return withCoi(res);
    } catch (err) {
      const hit = await cache.match(r) || (r.mode === "navigate" ? await cache.match("./index.html") : null);
      if (hit) return withCoi(hit);
      throw err;
    }
  })());
});
