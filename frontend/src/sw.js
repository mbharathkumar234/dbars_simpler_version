// Vite injects content-hashed public files. No API or account responses are cached.
const files = __PUBLIC_FILES__;
const prefix = "dbars-search-";
const version = prefix + files.find(file => file.startsWith("assets/index-") && file.endsWith(".js"));
self.addEventListener("install", event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(["/offline.html", "/index.html", "/manifest.webmanifest", "/bus-192.png", "/bus-512.png", "/bus-maskable-192.png", "/bus-maskable-512.png", "/bus.svg", "/bus-180.png", ...files])));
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
    event.respondWith(caches.match(req, { cacheName: version }).then(hit => hit || fetch(req)));
  } else if (req.mode === "navigate" && ["/", "/predict", "/vote", "/login"].includes(url.pathname)) {
    // Serve HTML and its hashed chunks from the same installed release.
    // The browser checks for a new worker independently of this navigation.
    const shell = url.pathname === "/vote" && !self.navigator.onLine ? "/offline.html" : "/index.html";
    event.respondWith(caches.match(shell, { cacheName: version }).then(hit => hit || fetch(req)));
  }
});
