/* Offline cache. Bump VERSION on every release. */
const VERSION = 'oce-2026.12.09-87';
const CORE = ['./', 'index.html', 'app.css', 'engine.js', 'questions.js', 'choices.js', 'atlas.js', 'hw.js', 'app.js', 'data/lookbook.json', 'data/plantpics.json', 'data/palette.json', 'plants/choisya.jpg', 'plants/excelsa.jpg', 'plants/feathergrass.jpg', 'plants/fountaingrass.jpg', 'plants/heath.jpg', 'plants/jmaple.jpg', 'plants/laurel.jpg', 'plants/lavender.jpg', 'plants/leyland.jpg', 'plants/magnolia.jpg', 'plants/rhodo.jpg', 'plants/salal.jpg', 'plants/salvia.jpg', 'plants/swordfern.jpg', 'plants/yew.jpg', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/logo-white.png', 'icons/logo-full.png', 'icons/contours.svg', 'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-500-normal.woff2', 'fonts/barlow-latin-600-normal.woff2', 'fonts/barlow-semi-condensed-latin-600-normal.woff2', 'fonts/barlow-semi-condensed-latin-700-normal.woff2', 'data/master.enc', 'data/plants.enc'];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(CORE);
    const clients = await self.clients.matchAll();
    if (!clients.length) self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!k.startsWith(VERSION) && k !== 'oce-img') await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isData = url.pathname.endsWith('.enc') && url.origin === location.origin;
  if (isData) {
    // network first for price data, fall back to the saved copy
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); return r; }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  if (url.origin !== location.origin && req.destination === 'image') {
    // banners live in Homeworks and can be replaced under the same file name: always ask the network first
    // (bypassing the browser cache), keep the saved copy for when there is no signal
    e.respondWith((async () => {
      const c = await caches.open('oce-img');
      try {
        const r = await Promise.race([fetch(req.url, { mode: 'no-cors', cache: 'no-cache' }), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000))]);
        if (r && (r.ok || r.type === 'opaque')) { c.put(req.url, r.clone()); return r; }
      } catch (err) { }
      return (await c.match(req.url)) || fetch(req);
    })());
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || (url.origin !== location.origin ? caches.open('oce-img').then(c => c.match(req)) : undefined)).then(hit => hit || fetch(req).then(r => {
    if (url.origin === location.origin && r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); }
    return r;
  }).catch(() => req.mode === 'navigate' ? caches.match('index.html') : undefined)));
});

self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
