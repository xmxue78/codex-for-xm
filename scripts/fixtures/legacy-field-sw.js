const cacheName = "wuyi-shell-" + "__VERSION__";
const urls = ["__PRECACHE__"];
const shell = "/field/index.html";

self.addEventListener("install",event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls)).then(() => self.skipWaiting()));
});
self.addEventListener("activate",event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith("wuyi-shell-") && name !== cacheName).map(name => caches.delete(name)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch",event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate" && (url.pathname === "/" || url.pathname === shell)) {
    event.respondWith(fetch(request).catch(() => caches.match(shell,{ cacheName })));
  } else if (urls.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname,{ cacheName }).then(hit => hit || fetch(request)));
  }
});
