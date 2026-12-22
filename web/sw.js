// Generated from the binary's embedded files, including every background.
importScripts("/assets.js");

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("bonsai-assets-") && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// A navigation can reach the previous worker while its replacement installs.
// Reuse assets without another check only for the page we served from cache.
// Another tab may already be loading a newer build.
let savedPageId;
async function loadAsset(path, event) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(path);
  if (!saved) return fetch(path);
  const page = path === "/index.html";
  if (!page && event.clientId && event.clientId === savedPageId) return saved;

  try {
    const response = await fetch(path, {
      cache: "no-store",
      headers: { "If-None-Match": `"${cacheName}"` },
      signal: AbortSignal.timeout(3000),
    });
    // Leave the complete offline copy intact until its replacement installs.
    if (response.ok) return response;
  } catch {
    // A timeout or network failure can use the same fallback as a 304.
  }
  if (page) savedPageId = event.resultingClientId;
  return saved;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Tree query parameters belong to the page. Never cache API traffic.
  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  if (!assets.includes(path)) return;
  event.respondWith(loadAsset(path, event));
});
