/* Offline cache. Bump VERSION on every release. */
const VERSION = 'oce-2026.12.30-140';
const APP_RELEASE = '2026.12.30a';
const CORE = ['./', 'index.html', 'app.css', 'engine.js', 'questions.js', 'choices.js', 'atlas.js', 'hw.js', 'design-import.js', 'app.js', 'data/lookbook.json', 'data/plantpics.json', 'data/palette.json', 'plants/choisya.jpg', 'plants/excelsa.jpg', 'plants/feathergrass.jpg', 'plants/fountaingrass.jpg', 'plants/heath.jpg', 'plants/jmaple.jpg', 'plants/laurel.jpg', 'plants/lavender.jpg', 'plants/leyland.jpg', 'plants/magnolia.jpg', 'plants/rhodo.jpg', 'plants/salal.jpg', 'plants/salvia.jpg', 'plants/swordfern.jpg', 'plants/yew.jpg', 'plants/p-abelia-glossy.jpg', 'plants/p-astilbe.jpg', 'plants/p-azalea.jpg', 'plants/p-bleeding-heart.jpg', 'plants/p-blue-hair-grass.jpg', 'plants/p-brunnera.jpg', 'plants/p-burning-bush-dwarf.jpg', 'plants/p-coneflower.jpg', 'plants/p-coral-bells.jpg', 'plants/p-cypress-hinoki.jpg', 'plants/p-cypress-japanese-false.jpg', 'plants/p-dogwood-shrub.jpg', 'plants/p-feather-reed-grass-karl-foerster.jpg', 'plants/p-fern-autumn.jpg', 'plants/p-fern-japanese-painted.jpg', 'plants/p-fern-lady.jpg', 'plants/p-fern-western-maidenhair.jpg', 'plants/p-fuchsia-hardy.jpg', 'plants/p-gaura.jpg', 'plants/p-hardy-geranium.jpg', 'plants/p-heather-summer.jpg', 'plants/p-heavenly-bamboo.jpg', 'plants/p-hellebore.jpg', 'plants/p-hydrangea.jpg', 'plants/p-iris.jpg', 'plants/p-japanese-holly.jpg', 'plants/p-japanese-maple-laceleaf-and-dwarf.jpg', 'plants/p-juniper-groundcover.jpg', 'plants/p-juniper-shrub.jpg', 'plants/p-juniper-upright.jpg', 'plants/p-laurel-english-compact.jpg', 'plants/p-magnolia-compact.jpg', 'plants/p-maiden-grass.jpg', 'plants/p-nootka-cypress.jpg', 'plants/p-penstemon.jpg', 'plants/p-peony.jpg', 'plants/p-pieris.jpg', 'plants/p-pine-dwarf.jpg', 'plants/p-rose-shrub.jpg', 'plants/p-sedge.jpg', 'plants/p-skimmia.jpg', 'plants/p-snowberry.jpg', 'plants/p-spruce-dwarf.jpg', 'plants/p-viburnum.jpg', 'plants/p-yarrow.jpg', 'icons/examples/garden-install.jpg', 'icons/examples/hedge-shaped.jpg', 'icons/examples/curved-bed-mulch.jpg', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/logo-white.png', 'icons/logo-full.png', 'icons/contours.svg', 'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-500-normal.woff2', 'fonts/barlow-latin-600-normal.woff2', 'fonts/barlow-semi-condensed-latin-600-normal.woff2', 'fonts/barlow-semi-condensed-latin-700-normal.woff2', 'data/master.enc', 'data/plants.enc', 'icons/examples/theme-deer.jpg', 'icons/examples/theme-pollinator.jpg', 'icons/examples/theme-shade.jpg', 'plants/p-blue-oat-grass.jpg', 'plants/p-boxwood.jpg', 'plants/p-cypress-siberian.jpg', 'plants/p-emerald-cedar.jpg', 'plants/p-flowering-currant.jpg', 'plants/p-hakone-grass.jpg', 'plants/p-lilac.jpg', 'plants/p-lithodora.jpg', 'plants/p-oregon-grape-dwarf.jpg', 'plants/p-oregon-grape-tall.jpg', 'icons/examples/theme-colour.jpg'];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // Revalidate every core asset, rather than accidentally pre-caching yesterday's HTTP response.
    await c.addAll(CORE.filter(p=>!isPhoto(p)).map(path => new Request(new URL(path, self.location.href), { cache: 'reload' })));
    const app = await c.match('app.js');
    if (!app || !(await app.text()).includes("const APP_VERSION = '" + APP_RELEASE + "';")) throw Error('Release assets are not yet consistent');
    const clients = await self.clients.matchAll();
    if (!clients.length) self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (/^oce-\d/.test(k) && k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // The recovery page must always be fetched from the network; it is not part of the offline app shell.
  if (url.origin === location.origin && url.pathname.endsWith('/update.html')) { e.respondWith(fetch(req, { cache: 'no-store' })); return; }
  const isData = url.pathname.endsWith('.enc') && url.origin === location.origin;
  if (isData) {
    // network first for price data. Only a good answer replaces the saved copy: a 404, 500 or 503 (or no signal) is
    // answered from the saved copy, marked as a fallback so the app never takes it for a fresh refresh (repair register 14)
    e.respondWith((async () => {
      const saved = async () => { const hit = await (await caches.open(VERSION)).match(req, { ignoreSearch: true }); if (!hit) return null; const h = new Headers(hit.headers); h.set('x-oce-fallback', '1'); return new Response(await hit.blob(), { status: 200, headers: h }); };
      try {
        const r = await fetch(req);
        if (r.ok) { const cp = r.clone(); const c = await caches.open(VERSION); await c.put(req, cp); return r; }
        return (await saved()) || r;
      } catch (err) { const s = await saved(); if (s) return s; throw err; }
    })());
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
  e.respondWith(caches.open(VERSION).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || (url.origin !== location.origin ? caches.open('oce-img').then(c => c.match(req)) : undefined)).then(hit => hit || fetch(req).then(r => {
    if (url.origin === location.origin && r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); }
    return r;
  }).catch(() => req.mode === 'navigate' ? caches.open(VERSION).then(c => c.match('index.html')) : undefined)));
});

const isPhoto=p=>/\.jpg$/i.test(p);
let pendingPhotos=null;
async function cachePhotos(){
 const queue=CORE.filter(isPhoto),total=queue.length,c=await caches.open(VERSION);
 let done=0;
 async function report(){for(const client of await self.clients.matchAll())client.postMessage({type:'atlas-photos',release:APP_RELEASE,total,done})}
 async function run(){
  while(queue.length){
   const path=queue.shift();
   try{
    if(!await c.match(path)){
     const r=await fetch(new Request(new URL(path,self.location.href)));
     if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))continue;
     await c.put(path,r);
    }
    done++;if(done%10===0)await report();
   }catch{}
  }
 }
 await Promise.all([run(),run(),run()]);
 await report();
}
self.addEventListener('message',e=>{
 if(e.data==='skip')self.skipWaiting();
 if(e.data==='photos')e.waitUntil(pendingPhotos||=cachePhotos().finally(()=>{pendingPhotos=null}));
});

