const CACHE_NAME = "cronobeat-shell-v1";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(["/", "/online", "/setup", "/icons/icon-192.png", "/icons/icon-512.png"]).catch(() => {})
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never cache API calls or audio streams — always hit network for live online rooms
  if (url.pathname.startsWith("/api/") || url.origin !== self.location.origin) {
    return;
  }
  event.respondWith(
    fetch(req).catch(() => caches.match(req).then((cached) => cached || caches.match("/")))
  );
});
