#!/usr/bin/env node
/* Offline cache check (repair register 14, Dec 2026): a 404, 500 or 503, or no signal, never replaces the saved price
   data; the saved copy is served and marked as a fallback so the app does not count it as a fresh refresh.
   node ops/test/sw.js   (exit 1 on any failure) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8');
const store = new Map(); let downloaded = [], appText = '', deleted = [];
const cache = { addAll: async reqs => { downloaded = reqs; store.set('app.js',{body:appText,status:200,headers:[]}); }, put: async (req, r) => { store.set(typeof req === 'string' ? req : req.url, { body: await r.clone().text(), status: r.status, headers: [...r.headers] }); },
  match: async req => { const x = store.get(typeof req === 'string' ? req : req.url); return x ? new Response(x.body, { status: x.status, headers: x.headers }) : undefined; } };
const H = {}; let next = null;
const ctx = { self: {location:{href:'https://x.test/sw.js'},addEventListener: (t, f) => { H[t] = f; }, clients: { matchAll: async () => [], claim: async () => { } }, skipWaiting() { } }, caches: { open: async () => cache, match: r => cache.match(r), keys: async () => ['oce-2026.old','oce-img','other-app-cache'], delete: async k => { deleted.push(k); } },
  fetch: async () => { if (next instanceof Error) throw next; return next; }, location: { origin: 'https://x.test' }, URL, Request, Response, Headers, Promise, setTimeout };
vm.createContext(ctx); vm.runInContext(src, ctx);
const req = { method: 'GET', url: 'https://x.test/data/master.enc', destination: '', mode: 'cors' };
async function hit(resp) { next = resp; let p; H.fetch({ request: req, respondWith: x => { p = x; } }); const r = await p; return { status: r.status, body: await r.text(), fallback: r.headers.get('x-oce-fallback') }; }
(async () => {
  let fails = 0, n = 0; const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, JSON.stringify(d)); } };
  const g = await hit(new Response('GOOD', { status: 200 })); check('a good answer is served and saved', g.body === 'GOOD' && !g.fallback, g);
  for (const s of [404, 500, 503]) { const r = await hit(new Response('ERR', { status: s })); check(`HTTP ${s} serves the saved copy, marked as a fallback`, r.status === 200 && r.body === 'GOOD' && r.fallback === '1', r); }
  const o = await hit(new Error('offline')); check('no signal serves the saved copy', o.body === 'GOOD' && o.fallback === '1', o);
  check('the saved copy is still the good one', (await (await cache.match(req)).text()) === 'GOOD');
  const g2 = await hit(new Response('NEWER', { status: 200 })); check('a newer good answer replaces it', g2.body === 'NEWER' && (await (await cache.match(req)).text()) === 'NEWER');
  const release = src.match(/const APP_RELEASE = '([^']+)'/)[1];
  const install = () => { let p; H.install({waitUntil:x=>p=x}); return p; };
  appText="const APP_VERSION = 'old';"; let rejected=false; try {await install();}catch(e){rejected=true;}
  check('inconsistent release cannot activate', rejected);
  appText="const APP_VERSION = '"+release+"';"; await install();
  check('every app file is revalidated against network', downloaded.length>10 && downloaded.every(r=>r.cache==='reload'));
  let active; H.activate({waitUntil:x=>active=x}); await active;
  check('only old estimator software caches are removed', deleted.length===1 && deleted[0]==='oce-2026.old',deleted);
  console.log(JSON.stringify({ checked: n, failed: fails })); process.exit(fails ? 1 : 0);
})();

