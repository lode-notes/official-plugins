const CACHE = 'lode-browser-editor-' + CACHE_VERSION;
const SHELL = SHELL_PATHS;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('lode-browser-editor-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || event.request.method !== 'GET' || !SHELL.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (event.request.mode === 'navigate') {
      try {
        const response = await fetch(event.request);
        // Do not serve the offline shell in place of an authentication challenge.
        if (!response.ok) return response;
      } catch {
        // The installed shell is available even if the host is offline.
      }
    }
    return await cache.match(url.pathname) ?? fetch(event.request);
  })());
});
