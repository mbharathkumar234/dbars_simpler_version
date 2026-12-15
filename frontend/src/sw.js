// Vite injects content-hashed public files. No API or account responses are cached.
const files = __PUBLIC_FILES__;
const prefix = "dbars-search-";
const version = prefix + files.find(file => file.startsWith("assets/index-") && file.endsWith(".js"));
self.addEventListener("install", event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(["/offline.html", "/index.html", "/manifest.webmanifest", "/bus-192.png", "/bus-512.png", ...files])));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (files.includes(url.pathname.slice(1))) {
    event.respondWith(caches.match(req).then(hit => hit || fetch(req)));
  } else if (req.mode === "navigate" && ["/", "/predict", "/vote", "/login"].includes(url.pathname)) {
    event.respondWith(fetch(req).catch(() => caches.match(url.pathname === "/vote" ? "/offline.html" : "/index.html")));
  }
});
