const cachePrefix = "niuniu-inspection-";
const cacheName = cachePrefix + "v3";
const base = new URL("./", self.location.href);
const assets = [
  "./", "index.html", "style.css", "app.mjs", "records.mjs", "manifest.webmanifest",
  "icons/app-192.png", "icons/app-512.png", "icons/apple-touch-icon.png",
].map((file) => new URL(file, base).href);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map((url) => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter((key) => key.startsWith(cachePrefix) && key !== cacheName);
    await Promise.all(previous.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  if (!assets.includes(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(url.href)) ?? fetch(event.request);
  })());
});
