/* OC Lockup offline cache. Bump VERSION on every release. */
const VERSION = 'ocl-2026.12.25-2';
const CORE = ['./', 'index.html', 'app.css', 'icons.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', '../icons/logo-white.png',
  '../fonts/barlow-latin-400-normal.woff2', '../fonts/barlow-latin-500-normal.woff2', '../fonts/barlow-latin-600-normal.woff2', '../fonts/barlow-semi-condensed-latin-600-normal.woff2', '../fonts/barlow-semi-condensed-latin-700-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('ocl-') && k !== VERSION) await caches.delete(k); await self.clients.claim(); })()); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return; // GitHub API goes straight to the network
  // app files: network first (so updates arrive), saved copy when offline
  e.respondWith(fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); } return r; })
    .catch(() => caches.open(VERSION).then(c => c.match(req, {ignoreSearch:true})).then(hit => hit || (req.mode === 'navigate' ? caches.open(VERSION).then(c=>c.match(new URL("index.html",self.registration.scope))) : undefined))));
});
