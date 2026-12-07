// Caché sencilla: la app, el modelo y onnxruntime quedan guardados para funcionar sin conexión.
const C = 'arbitro-v4';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const cacheFirst = u.pathname.endsWith('.onnx') || u.hostname === 'cdn.jsdelivr.net' || u.pathname.includes('/cards/');
  e.respondWith((async () => {
    const cache = await caches.open(C);
    if (cacheFirst) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request); if (r.ok) cache.put(e.request, r.clone()); return r;
    }
    try { const r = await fetch(e.request); if (r.ok && u.origin === location.origin) cache.put(e.request, r.clone()); return r; }
    catch { return (await cache.match(e.request)) || Response.error(); }
  })());
});
