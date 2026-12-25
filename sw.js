// Dzięki temu plikowi aplikacja otwiera się bez internetu.
// Najpierw próbuje sieci (żeby pobrać nową wersję), a gdy jej brak, bierze kopię z telefonu.
const CACHE = 'oplaty-3';
const FILES = ['./', 'index.html', 'style.css', 'icons.js', 'sync.js', 'app.js', 'onest.woff2', 'onest-ext.woff2', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('oplaty-') && n !== CACHE).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    net.catch(() => {});
    const slow = new Promise(r => setTimeout(r, 2500));
    const first = await Promise.race([net.catch(() => null), slow]);
    return first || await cache.match(e.request, { ignoreSearch: true }) || net;
  })());
});
