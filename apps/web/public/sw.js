// Offline fallback only. This worker never caches pages, scripts or game data: it answers a
// failed page load with /offline.html and leaves every other request to the browser.
// Bump the cache name when offline.html changes so the new copy replaces the old one.
const CACHE = "poke-lounge-offline-v1";
const CACHE_PREFIX = "poke-lounge-offline-";
const OFFLINE_URL = "/offline.html";
// What the proxy in front of the site answers while the origin is down or restarting.
const ORIGIN_DOWN = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.add(new Request(OFFLINE_URL, { cache: "reload" }));
      // Nothing from an older worker is reused, so the new one can take over at once.
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(CACHE_PREFIX) && key !== CACHE) await caches.delete(key);
      }
      // Start the page request while the worker boots, so it adds no delay to navigation.
      await self.registration.navigationPreload?.enable();
      await self.clients.claim();
    })(),
  );
});

async function offlinePage() {
  const cached = await caches.match(OFFLINE_URL);
  if (!cached) return null;
  // Same document, but not a successful answer for the address that failed.
  return new Response(cached.body, {
    status: 503,
    statusText: "Service Unavailable",
    headers: cached.headers,
  });
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.mode !== "navigate" || request.method !== "GET") return;

  event.respondWith(
    (async () => {
      let response;
      try {
        response = (await event.preloadResponse) ?? (await fetch(request));
        if (!ORIGIN_DOWN.has(response.status)) return response;
      } catch {
        // The server could not be reached at all.
      }
      return (await offlinePage()) ?? response ?? Response.error();
    })(),
  );
});
