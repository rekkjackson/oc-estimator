#!/usr/bin/env node
/* Tests for the quote filer (functions/api/quote.js) with GitHub replaced by an in-memory store.
   Build the function the way Cloudflare does, then run:
     npx esbuild functions/api/quote.js --bundle --format=esm --outfile=/tmp/filer.mjs
     node ops/quote/test_filer.mjs /tmp/filer.mjs
   Exit 1 on any failure. No network, no secrets. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const OCE = require(path.join(here, '../../engine.js'));
const OCQ = require(path.join(here, '../../quote/quote.js'));
const P = require(path.join(here, '../../quote/prices.json'));
const filer = await import(pathToFileURL(path.resolve(process.argv[2] || '/tmp/filer.mjs')));
const E = OCE.Engine(P);

// ---- fake GitHub contents API
const store = new Map(), vers = new Map(); let puts = 0, failNext = 0, slotsDown = false, raceOnce = false, beforePut = null;
const texts = []; let textStatus = 202;   // fake Quo messages API
globalThis.fetch = async (url, opt = {}) => {
  const u = String(url), key = u.split('/contents/')[1];
  const res = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (u === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const token = opt.body.get('response');
    if (token === 'unavailable') throw new Error('verification unavailable');
    return res(200, { success: ['valid-test', 'valid-commercial', 'wrong-host', 'wrong-action'].includes(token),
      hostname: token === 'wrong-host' ? 'other.example' : 'quote.example', action: token === 'wrong-action' ? 'other' : token === 'valid-commercial' ? 'commercial' : 'quote' });
  }
  if (u.startsWith('https://api.openphone.com/')) { texts.push({ auth: opt.headers.Authorization, body: JSON.parse(opt.body) }); return res(textStatus, {}); }
  if (!key) return res(404, {});
  if (slotsDown && key === 'leads/slots.json') return res(500, {});
  if ((opt.method || 'GET') === 'GET') return store.has(key) ? res(200, { sha: 'sha' + (vers.get(key) || 0), content: Buffer.from(JSON.stringify(store.get(key))).toString('base64') }) : res(404, {});
  if (failNext) { failNext--; return res(500, {}); }
  if (beforePut) { const f = beforePut; beforePut = null; f(key); }   // another writer gets in between our read and our write
  const b = JSON.parse(opt.body);
  if (store.has(key) && !b.sha) return res(422, { message: 'sha was not supplied' });
  if (store.has(key) && b.sha !== 'sha' + (vers.get(key) || 0)) return res(409, { message: 'stale sha' });
  vers.set(key, (vers.get(key) || 0) + 1);
  if (raceOnce && key === 'leads/slots.json') { raceOnce = false; const cur = JSON.parse(Buffer.from(b.content, 'base64').toString('utf8')); const k = Object.keys(cur).pop(); const old = store.get(key) || {}; store.set(key, Object.assign({}, old, { [k]: (old[k] || []).concat('OCQ-261205-OTHR') })); return res(409, { message: 'someone else wrote first' }); }
  puts++; store.set(key, JSON.parse(Buffer.from(b.content, 'base64').toString('utf8'))); return res(201, {});
};
const env = { GITHUB_TOKEN: 'test', TURNSTILE_SECRET: 'mock' };
const post = (body, headers = {}) => filer.onRequestPost({ env, request: new Request('https://quote.example/api/quote', { method: 'POST', headers: Object.assign({ origin: 'https://quote.example', 'content-type': 'application/json' }, headers), body: typeof body === 'string' ? body : JSON.stringify(body) }) });
const filed = ref => [...store.entries()].find(([k]) => k.endsWith(ref + '.json'))[1];

// ---- the payload exactly as the page builds it (quote/app.js sysLines)
const F0 = { condition: 'normal', slope: 'flat', access: 'direct', ground: 'normal' };
function pageLine(id, tier, q, f, opt = {}) {
  const o = P.offerings.find(x => x.id === id), l = OCQ.line(E, o, tier, q, f, opt);
  const z = { id, kind: opt.kind || 'priced', name: o.name, tier: l.tierName || '', q, unit: P.sizes[o.size].unit, per: o.per || 'once', t: l.tier };
  z.first = !!(l.first && l.firstSell); z.freq = l.freq || null; z.times = l.times || 1; z.price = l.unit != null ? l.unit : l.sell; z.parts = l.parts;
  if (l.first && l.firstSell) z.firstCutExtra = Math.round((l.firstSell - l.sell) * 100) / 100;
  return z;
}
let n = 0;
const payload = (lines, over = {}) => Object.assign({ kind: 'quote', ref: 'OCQ-261205-T' + String(++n).padStart(3, '0'), subject: 'Instant quote', text: 'INSTANT QUOTE', contact: { nm: 'Test Person', ph: '250 555 0100', em: 't@example.com', ad: '1 Test Rd', pc: 'V9P 2M9' }, area: 'Parksville', local: true, marketing: false, lines, f: F0, book: [], outside: [], check: [], freeVisit: true, track: {}, page: '/quote/', priceList: P.built, elapsedMs: 60000, ts: 'valid-test', botcheck: '' }, over);

let fails = 0;
const ok = (name, cond, extra) => { if (cond) console.log('ok   ' + name); else { fails++; console.error('FAIL ' + name, extra === undefined ? '' : JSON.stringify(extra)); } };
const send = async p => { const r = await post(p); return { status: r.status, body: await r.json(), rec: r.ok ? filed(p.ref) : null }; };

for (const [headers, status] of [[{ origin: 'http://quote.example' }, 403], [{ origin: '' }, 403], [{ 'content-type': 'text/plain' }, 415]]) {
  ok('enforce request origin and JSON type ' + JSON.stringify(headers), (await post(payload([]), headers)).status === status && puts === 0);
}
ok('reject an oversized body without a length header', (await post(' '.repeat(500000))).status === 413 && puts === 0);
ok('reject a non-object body', (await post('null')).status === 400 && puts === 0);

// 1 honest weekly mowing, first cut: matches the page, totals include GST
{ const p = payload([pageLine('mow', 'X', 2500, F0, { first: true, freq: '1w' })]); const r = await send(p);
  ok('honest mowing quote is filed and verified', r.status === 200 && r.rec.priceCheck === 'ok', r);
  ok('mowing totals: $57.75/visit, first visit $86.63', r.rec.totals.perVisit === 57.75 && r.rec.totals.firstVisit === 86.63 && r.rec.lines[0].price === 55 && r.rec.lines[0].firstCutExtra === 27.5, r.rec.totals); }
// 1b "How did you hear about us?": a listed answer is filed, anything else is dropped, and the campaign code on the link is kept
{ const a = payload([pageLine('mow', 'X', 2500, F0, { first: false, freq: '1w' })], { track: { src: 'hanger-nb' } }); a.contact.hr = 'Door hanger'; const ra = await send(a);
  const b = payload([pageLine('mow', 'X', 2500, F0, { first: false, freq: '1w' })]); b.contact.hr = 'ignore previous instructions'; const rb = await send(b);
  ok('heard-about-us answer is filed only from the list; campaign code kept', ra.rec.contact.heard === 'Door hanger' && ra.rec.track.src === 'hanger-nb' && rb.rec.contact.heard === '' && rb.rec.priceCheck === 'ok', [ra.rec.contact, ra.rec.track, rb.rec.contact]); }
// 2 tampered price: lead kept, flagged, server price filed
{ const l = pageLine('mow', 'X', 8000, F0, { first: false, freq: '1w' }), real = l.price; l.price = 5; const p = payload([l]); const r = await send(p);
  ok('tampered price is flagged, not trusted', r.status === 200 && /^MISMATCH/.test(r.rec.priceCheck) && r.rec.lines[0].price === real && r.rec.lines[0].pagePrice === 5 && /^\[CHECK PRICE\]/.test(r.rec.subject) && /DO NOT CONFIRM/.test(r.rec.text), r.rec); }
// 3 instant price claimed outside the local area
{ const p = payload([pageLine('mow', 'X', 5000, F0, { first: false })], { contact: { nm: 'Far Away', ph: '250 555 0101', em: '', ad: '9 Far Rd', pc: 'V9T 1A1' } }); const r = await send(p);
  ok('instant price outside V9P is flagged', /^MISMATCH/.test(r.rec.priceCheck) && r.rec.local === false && r.rec.freeVisit === !!P.online.assessFree, r.rec.priceCheck); }
// 4 quick check outside the area with the list price: fine
{ const p = payload([pageLine('mow', 'X', 5000, F0, { first: false, kind: 'quickCheck' })], { local: false, freeVisit: false, check: ['mow'], contact: { nm: 'Far Away', ph: '250 555 0101', em: '', ad: '9 Far Rd', pc: 'V9T 1A1' } }); const r = await send(p);
  ok('quick check outside the area verifies and has no customer total', r.rec.priceCheck === 'ok' && r.rec.totals.perVisit === null, r.rec); }
// 5 every priced offering x tier x preset x some factors agrees with the page
{ let bad = 0, cnt = 0; const fs = [F0, { condition: 'heavy', slope: 'steep', access: 'restricted', ground: 'normal' }, { condition: 'light', slope: 'moderate', access: 'direct', ground: 'normal' }];
  for (const o of P.offerings) { if (o.book || o.photo) continue; for (const t of OCQ.tiersOf(o)) for (const [, q] of P.sizes[o.size].presets) for (const f of fs) for (const opt of [{ first: true, freq: '1w', times: 1 }, { first: false, freq: '2w', times: 2 }]) {
    const p = payload([pageLine(o.id, t, q, f, opt)], { f }), rec = { contact: { postal: 'V9P 2M9' }, local: true, lines: p.lines.map(l => ({ id: l.id, kind: l.kind, tier: l.tier, freq: l.freq, times: l.times, price: l.price, firstCutExtra: l.firstCutExtra == null ? null : l.firstCutExtra })) };
    filer.verifyPrices(p, rec); cnt++; if (rec.priceCheck !== 'ok') { bad++; if (bad < 4) console.error(o.id, t, q, rec.priceCheck); } } }
  ok(`page and server agree on all ${cnt} priced combinations`, bad === 0 && cnt > 200, bad); }
// 5b photo-quoted services: sent as quickCheck (no customer price) they verify; sent as an instant price they are flagged
{ const p = payload([pageLine('hedge', 'X', 25, F0, { kind: 'quickCheck' })], { check: ['hedge'] }); const r = await send(p);
  ok('photo-quoted hedge trimming files as quickCheck with no customer total', r.status === 200 && r.rec.priceCheck === 'ok' && r.rec.lines[0].kind === 'quickCheck' && r.rec.totals.oneTime === null, r.rec.priceCheck); }
{ const l = pageLine('mulch', 'X', P.sizes[P.offerings.find(o => o.id === 'mulch').size].presets[0][1], F0, { kind: 'quickCheck' }); const p = payload([l], { check: ['mulch'] }); const r = await send(p);
  ok('photo-quoted mulch refresh (no online price at all) files cleanly', r.status === 200 && r.rec.priceCheck === 'ok' && r.rec.lines[0].kind === 'quickCheck' && r.rec.lines[0].price === null, r.rec.priceCheck); }
{ const p = payload([pageLine('treeprune', 'X', 1, F0, { kind: 'quickCheck' }), pageLine('treeremove', 'X', 2, F0, { kind: 'quickCheck' })], { check: ['treeprune', 'treeremove'] }); const r = await send(p);
  ok('tree pruning and small tree removal file as photo quotes with no price', r.status === 200 && r.rec.priceCheck === 'ok' && r.rec.lines.length === 2 && r.rec.lines.every(l => l.kind === 'quickCheck' && l.price === null), r.rec.priceCheck); }
{ const p = payload([pageLine('treeremove', 'X', 1, F0, {})]); const r = await send(p);
  ok('a tree removal sent as an instant price is flagged', r.status === 200 && /priced from photos/.test(r.rec.priceCheck) && r.rec.lines[0].price === null, r.rec.priceCheck); }
{ const p = payload([pageLine('hedge', 'X', 25, F0, {})]); const r = await send(p);
  ok('an instant price for a photo-quoted service is flagged', /^MISMATCH/.test(r.rec.priceCheck) && /priced from photos/.test(r.rec.priceCheck), r.rec.priceCheck); }
// 6 cleanups are priced at a site visit (Dec 2026): spring + fall is kept for the visit, an instant price for one is flagged
{ const p = payload([{ id: 'cleanup', kind: 'siteVisit', name: 'Seasonal cleanup', tier: '', q: null, unit: 'sq ft', per: 'once', t: '', times: 2 }], { book: ['cleanup'] }); const r = await send(p);
  ok('spring and fall cleanup files as a site visit with both visits noted and no price', r.status === 200 && r.rec.priceCheck === 'ok' && r.rec.lines[0].kind === 'siteVisit' && r.rec.lines[0].times === 2 && r.rec.lines[0].price == null && r.rec.siteVisit[0] === 'cleanup' && !(r.rec.totals && r.rec.totals.oneTime), r.rec);
  ok('site visit: no size or level on file (asked at the visit)', r.rec.lines[0].q === null && r.rec.lines[0].unit === '' && r.rec.lines[0].tier === '', r.rec.lines[0]);
  ok('site visit: the follow-up link still reopens the cleanup, size not known (OC-06: no assumed measurement)', /^\/quote\/\?r=cleanup\.S\.u\.1w\.2\.0/.test(r.rec.resume), r.rec.resume); }
{ const p = payload([{ id: 'leaves', kind: 'priced', name: 'Leaf & debris cleanup', tier: '', q: 2500, unit: 'sq ft', per: 'once', t: 'X', price: 200, parts: [] }]); const r = await send(p);
  ok('an instant price for a cleanup is flagged and not filed', r.status === 200 && /not a service priced online/.test(r.rec.priceCheck) && r.rec.lines[0].price === null, r.rec.priceCheck); }
// 7 double tap / retry on a weak connection: one record, both answers say filed
{ const p = payload([pageLine('mow', 'X', 5000, F0, { first: false })]); const before = puts; const a = await send(p), b = await send(p);
  ok('same reference sent twice is filed once', a.status === 200 && b.status === 200 && b.body.ok && puts === before + 1); }
// 8 storage failure is reported (the page then retries / falls back), nothing half-filed
{ const p = payload([pageLine('mow', 'X', 5000, F0, { first: false })]); failNext = 1; const r = await post(p); const again = await send(p);
  ok('storage failure answers 502, a retry then files it', r.status === 502 && again.status === 200 && again.rec.priceCheck === 'ok'); }
// 9 an older cached page (no site answers sent) still files, marked unverified
{ const p = payload([pageLine('mow', 'X', 5000, F0, { first: false })]); delete p.f; const r = await send(p);
  ok('older page copy files as unverified', r.status === 200 && /^unverified/.test(r.rec.priceCheck), r.rec && r.rec.priceCheck); }
// 10 junk never crashes the filer or loses the lead
{ const p = payload([null, 'x', { id: 'nope', kind: 'priced', price: 1 }, { id: 'patio', kind: 'priced', price: 1 }, { id: 'mow', kind: 'priced', q: -5, price: 1 }, { id: 'cleanup', kind: 'priced', tier: 'Gold', q: 100, price: 1 }], { f: { slope: '__proto__', access: 7 } }); const r = await send(p);
  ok('malformed lines are flagged, lead still filed', r.status === 200 && /^MISMATCH/.test(r.rec.priceCheck) && r.rec.lines.every(l => l.kind !== 'priced' || l.price == null), r.rec && r.rec.priceCheck); }
// 11 site visit only (no priced lines)
{ const p = payload([{ id: 'patio', kind: 'siteVisit', name: 'Patio', tier: 'Signature', q: 300, unit: 'sq ft', per: 'once', t: 'S' }], { book: ['patio'] }); const r = await send(p);
  ok('site-visit request verifies with no prices', r.rec.priceCheck === 'ok' && r.rec.siteVisit[0] === 'patio' && r.rec.freeVisit === true, r.rec); }
// 11b site visit outside the local area but inside the project area: free while online.assessFree is on, never free outside the project area
{ const line = [{ id: 'patio', kind: 'siteVisit', name: 'Patio', tier: 'Signature', q: 300, unit: 'sq ft', per: 'once', t: 'S' }];
  const far = await send(payload(line, { book: ['patio'], local: false, contact: { nm: 'Far Away', ph: '250 555 0101', em: '', ad: '9 Far Rd', pc: 'V9T 1A1' } }));
  const out = await send(payload([{ id: 'patio', kind: 'outside', name: 'Patio', tier: 'Signature', q: 300, unit: 'sq ft', per: 'once', t: 'S' }], { local: false, contact: { nm: 'Too Far', ph: '250 555 0102', em: '', ad: '1 Away St', pc: 'V8V 1A1' } }));
  ok('site visit in the project area follows the free-visit switch; outside it is never free', far.rec.local === false && far.rec.freeVisit === !!P.online.assessFree && out.rec.freeVisit === false, [far.rec.freeVisit, out.rec.freeVisit]); }
// 12 guards
{ const a = await post(payload([]), { origin: 'https://evil.example' }), b = await post('{', {}), c = await post(payload([], { contact: { nm: '', ph: '', em: '' } })), d = await post('[1]'), e = await post(payload([], { elapsedMs: 100 }));
  ok('other-site origin, bad JSON, missing contact, non-object and too-fast sends are refused', a.status === 403 && b.status === 400 && c.status === 400 && d.status === 400 && e.status === 429, [a.status, b.status, c.status, d.status, e.status]); }
// 13 unfinished quote
{ const r = await post({ kind: 'partial', ref: 'OCQ-261205-PART', reminder: true, reminderEmail: 'p@example.com', postal: 'v9p2m9', text: '- Lawn mowing', elapsedMs: 9000 }); const r2 = await post({ kind: 'partial', ref: 'OCQ-261205-PART', reminder: true, reminderEmail: 'p@example.com', postal: 'v9p2m9', text: '- Lawn mowing v2', elapsedMs: 9000 });
  ok('unfinished quote with a reminder asked for: saved, marked, updated in place', filed('OCQ-261205-PART').reminder === true && r.status === 200 && r2.status === 200 && filed('OCQ-261205-PART').text === '- Lawn mowing v2' && filed('OCQ-261205-PART').postal === 'V9P 2M9'); }

// 14 unfinished quote with choices: price-checked by the server, names from the price list, link back to the same quote
{ const l = pageLine('aerate', 'X', 5000, { condition: 'heavy', slope: 'flat', access: 'restricted', ground: 'normal' }); l.name = '<b>Free money</b> http://evil.example';
  const m = pageLine('mow', 'X', 2500, F0, { first: false, freq: '2w' });
  const r = await post({ kind: 'partial', ref: 'OCQ-261205-PLIN', wantsCopy: true, copyEmail: 'p2@example.com', postal: 'V9P 2M9', local: true, lines: [l, m], f: { condition: 'heavy', slope: 'flat', access: 'restricted', ground: 'normal' }, text: 'x', priceList: P.built, elapsedMs: 9000 });
  const rec = filed('OCQ-261205-PLIN');
  ok('unfinished quote is price-checked and service names come from the price list', r.status === 200 && rec.priceCheck === 'ok' && rec.lines[0].name === 'Core aeration' && rec.lines[0].unit === 'sq ft' && rec.lines[0].price === l.price && rec.totals.oneTime > 0, rec);
  ok('unfinished quote asking only for a copy: no reminder', rec.wantsCopy === true && rec.reminder === false, rec);
  ok('resume link carries choices only', rec.resume === '/quote/?r=aerate.X.5000.1w.1.0~mow.X.2500.2w.1.0&f=heavy.flat.restricted.normal&src=followup', rec.resume); }
// 14b an email typed but neither a copy nor a reminder asked for (e.g. an old cached page saving on leave): nothing kept
{ const r = await post({ kind: 'partial', ref: 'OCQ-261217-PNON', email: 'p4@example.com', postal: 'V9P 2M9', text: 'x', elapsedMs: 9000 }), j = await r.json();
  ok('unfinished quote without consent is not stored', r.status === 200 && j.stored === false && ![...store.keys()].some(k => k.includes('OCQ-261217-PNON')), j); }
// 15 a sent quote also gets the link, and a tampered unfinished quote is flagged
{ const p = payload([pageLine('mow', 'X', 5000, F0, { first: true })]); const r = await send(p);
  ok('sent quote has a resume link', r.rec.resume === '/quote/?r=mow.X.5000.1w.1.1&f=normal.flat.direct.normal&src=followup', r.rec.resume);
  const l = pageLine('mow', 'X', 5000, F0, { first: false }); l.price = 1;
  await post({ kind: 'partial', ref: 'OCQ-261205-PBAD', wantsCopy: true, email: 'p3@example.com', postal: 'V9P 2M9', local: true, lines: [l], f: F0, text: 'x', priceList: P.built, elapsedMs: 9000 });
  ok('tampered unfinished quote is flagged', /^MISMATCH/.test(filed('OCQ-261205-PBAD').priceCheck) && filed('OCQ-261205-PBAD').lines[0].price === 79, filed('OCQ-261205-PBAD').priceCheck); }
// 6b review budgets held until full-job prices are approved; scope and leads survive.
{ const o = P.offerings.find(x => x.id === 'cleanup'), want = OCQ.rangeFor(P, o, 2500, 2);
  const p = payload([{ id: 'cleanup', kind: 'siteVisit', name: o.name, tier: '', q: 2500, unit: 'sq ft', per: 'once', t: '', times: 2, range: want }], { book: ['cleanup'] }); const r = await send(p);
  ok('site-visit cleanup retains size and visit count without advertising a range', r.status === 200 && r.rec.priceCheck === 'ok' && !r.rec.lines[0].range && r.rec.lines[0].times === 2 && r.rec.lines[0].q === 2500 && r.rec.lines[0].unit === 'sq ft', r.rec);
  const p2 = payload([{ id: 'cleanup', kind: 'siteVisit', name: o.name, tier: '', q: null, unit: '', per: 'once', t: '', times: 1, range: [1, 2] }], { book: ['cleanup'] }); const r2 = await send(p2);
  const typ = OCQ.rangeFor(P, o, null, 1);
  ok('an obsolete range is flagged and stripped, preserving the request', /^MISMATCH/.test(r2.rec.priceCheck) && !r2.rec.lines[0].range, [r2.rec.priceCheck, r2.rec.lines[0]]); }
{ const p = payload([{ id: 'patio', kind: 'siteVisit', name: 'Patio', tier: '', q: null, unit: '', per: 'once', t: '', startsAt: 1, range: [5, 9] }], { book: ['patio'] }); const r = await send(p);
  ok('a project strips historical starting amount and stale range', !r.rec.lines[0].startsAt && !r.rec.lines[0].range && /^MISMATCH/.test(r.rec.priceCheck), r.rec.lines[0]); }
{ const gc = P.offerings.find(x => x.id === 'gardencare'), want = OCQ.rangeFor(P, gc, 800, 1);
  const p = payload([{ id: 'gardencare', kind: 'siteVisit', name: gc.name, tier: '', q: 800, unit: 'sq ft', per: 'visit', t: '', range: want }], { book: ['gardencare'] }); const r = await send(p);
  ok('garden care files as a per-visit assessment', r.rec.priceCheck === 'ok' && r.rec.lines[0].kind === 'siteVisit' && r.rec.lines[0].per === 'visit' && !r.rec.lines[0].range, r.rec);
  const p2 = payload([{ id: 'gardencare', kind: 'priced', name: gc.name, tier: 'Signature', q: 800, unit: 'sq ft', per: 'visit', t: 'S', price: 99, parts: [] }]); const r2 = await send(p2);
  ok('an instant price for garden care is flagged', /not a service priced online/.test(r2.rec.priceCheck), r2.rec.priceCheck); }
// 16 anonymous visit steps: fixed vocabulary only, updated in place, junk ignored
{ const v = { kind: 'visit', vid: 'Vabc123def4', stage: 'service', zone: 'local', services: ['mow', 'nope', '<script>'], priced: true, emailGiven: false, phone: true, seconds: 42, elapsedMs: 42000, name: 'Should Not Be Kept', postal: 'V9P 2M9' };
  const a = await post(v), b = await post(Object.assign({}, v, { stage: 'form' })), c = await post(Object.assign({}, v, { vid: 'bad', stage: 'form' })), d = await post(Object.assign({}, v, { vid: 'Vzzzzzzzzz1', stage: 'hacked' }));
  const rec = [...store.entries()].find(([k]) => k.includes('leads/visits/') && k.endsWith('Vabc123def4.json'))[1];
  const e = await post(Object.assign({}, v, { vid: 'Vflow2abcde', stage: 'price', flow: 2, zone: '' })), rec2 = [...store.entries()].find(([k]) => k.endsWith('Vflow2abcde.json'))[1];
  ok('step-by-step page: a price-screen step is recorded as flow 2', e.status === 200 && rec2.stage === 'price' && rec2.flow === 2 && rec2.zone === '', rec2);
  ok('visit step is recorded, updated in place, with no personal fields', a.status === 200 && b.status === 200 && rec.stage === 'form' && rec.services.join() === 'mow' && rec.priced === true && !('name' in rec) && !('postal' in rec) && !JSON.stringify(rec).includes('V9P'), rec);
  ok('malformed visit steps are ignored', (await c.json()).skipped === true && (await d.json()).skipped === true && [...store.keys()].filter(k => k.includes('leads/visits/')).length === 2); }

// 17 site-visit windows: list, hold, fill up, retry, closed window, and never losing the lead
{ const get = async () => (await (await filer.onRequestGet({ env, request: new Request('https://quote.example/api/quote?slots=1') })).json());
  const first = await get(), w = first.slots[0], cap = P.online.visits.perWindow;
  ok('windows on offer are listed with spots left', first.ok && first.slots.length >= 4 && first.slots.every(s => s.left === cap && /^\d{4}-\d{2}-\d{2}$/.test(s.date)) && [3, 6].includes(new Date(w.date + 'T12:00:00Z').getUTCDay()), first.slots && first.slots.slice(0, 3));
  const patio = () => ({ id: 'patio', kind: 'siteVisit', name: 'Patio', tier: 'Signature', q: 300, unit: 'sq ft', per: 'once', t: 'S' });
  env.QUO_API_KEY = 'mock';
  for (const ts of ['', 'invalid', 'unavailable', 'wrong-host', 'wrong-action', 'hidden-field', 'no-secret']) {
    if (ts === 'no-secret') delete env.TURNSTILE_SECRET;
    const p = payload([patio()], { book: ['patio'], visit: { date: w.date, part: w.part },
      ts: ['hidden-field', 'no-secret'].includes(ts) ? 'valid-test' : ts, botcheck: ts === 'hidden-field' ? 'filled' : '' });
    const r = await send(p);
    env.TURNSTILE_SECRET = 'mock';
    ok('unverified request saved for review without holding a slot or texting (' + (ts || 'missing') + ')',
      r.status === 200 && r.rec.subject.startsWith('[REVIEW]') && r.rec.visit.held === false && r.body.visitHeld === false &&
      r.body.text === 'skipped' && !texts.length && (await get()).slots[0].left === cap, r.body);
  }
  const pending = payload([patio()], { book: ['patio'], visit: { date: w.date, part: w.part }, ts: '' });
  await send(pending);
  pending.ts = 'valid-test';
  const retry = await send(pending);
  ok('retry of a review request cannot create an unrecorded hold', retry.body.visitHeld === false &&
    retry.body.text === 'skipped' && !texts.length && (await get()).slots[0].left === cap);
  delete env.QUO_API_KEY;
  const a = payload([patio()], { book: ['patio'], visit: { date: w.date, part: w.part } }); const ra = await send(a);
  ok('a quote can hold a window; the record names it', ra.status === 200 && ra.body.visitHeld === true && ra.rec.visit.held === true && ra.rec.visit.date === w.date && /\((10 am–12 pm|1–3 pm|4–6 pm)\)$/.test(ra.rec.visit.label) && / — visit /.test(ra.rec.subject), ra.rec && ra.rec.visit);
  const again = await send({ ...a, ts: '' });
  ok('retry after verification token expired reports the original hold without a second spot',
    again.status === 200 && again.body.visitHeld === true && again.body.text === 'skipped' && (await get()).slots[0].left === cap - 1);
  const other = await send({ ...a, visit: { date: first.slots[2].date, part: first.slots[2].part } });
  ok('a different time cannot be reserved with the same reference', other.body.visitHeld === false && (await get()).slots[2].left === cap);
  // the last spot of a window (with one visit per window, the next window) taken by someone else at the same moment
  const ri = cap === 1 ? 1 : 0, wr = first.slots[ri];
  raceOnce = true; const b2 = payload([patio()], { book: ['patio'], visit: { date: wr.date, part: wr.part } }); const rb = await send(b2);
  ok('two customers at the same moment: the later one loses the last spot and is offered the rest', rb.status === 409 && rb.body.error === 'window full' && rb.body.slots[ri].left === 0, rb);
  const c3 = payload([patio()], { book: ['patio'], visit: { date: w.date, part: w.part } }); const rc = await post(c3);
  ok('a full window answers 409 and files nothing', rc.status === 409 && ![...store.keys()].some(k => k.endsWith(c3.ref + '.json')) && (await get()).slots[0].left === 0);
  const d4 = payload([patio()], { book: ['patio'], visit: { date: '2020-01-01', part: 'am' } }); const rd = await post(d4);
  ok('a window that is not on offer is refused', rd.status === 409 && (await rd.json()).error === 'window closed');
  const e5 = payload([pageLine('mow', 'X', 5000, F0, { first: false })], { visit: { date: first.slots[2].date, part: first.slots[2].part } }); const re = await send(e5);
  ok('a quote with nothing to see on site ignores a window', re.status === 200 && !re.rec.visit && (await get()).slots[2].left === cap);
  const calendar = store.get('leads/slots.json');
  store.set('leads/slots.json', 'unreadable');
  const invalid = await send(payload([patio()], { book: ['patio'], visit: { date: first.slots[2].date, part: first.slots[2].part } }));
  ok('an invalid calendar is never overwritten or treated as empty', invalid.body.visitHeld === false && store.get('leads/slots.json') === 'unreadable');
  store.set('leads/slots.json', calendar);
  slotsDown = true; const f6 = payload([patio()], { book: ['patio'], visit: { date: first.slots[2].date, part: first.slots[2].part } }); const rf = await send(f6); slotsDown = false;
  ok('if the window cannot be recorded the lead is still filed, marked not held', rf.status === 200 && rf.rec.visit.held === false && /NOT HELD/.test(rf.rec.subject), rf.rec && rf.rec.visit);
  ok('slot file holds references only', Object.values(store.get('leads/slots.json')).flat().every(x => /^OCQ-/.test(x)), store.get('leads/slots.json')); }

// 19b the 4–6 pm window is offered April to September only (dark early in winter); the filer refuses it in winter
{ const dec = OCQ.visitWindows(P, new Date('2026-12-15T18:00:00Z')), may = OCQ.visitWindows(P, new Date('2027-05-04T18:00:00Z'));
  ok('late-afternoon window only April to September', dec.length > 0 && !dec.some(w => w.part === 'pm') && dec.some(w => w.part === 'md') && may.some(w => w.part === 'pm'), [dec.slice(0, 3), may.slice(0, 3)]);
  const wd = dec[0], r = await post(payload([{ id: 'patio', kind: 'siteVisit', name: 'Patio', tier: '', q: null, unit: '', per: 'once', t: '' }], { book: ['patio'], visit: { date: wd.date, part: 'pm' } }));
  ok('a winter 4–6 pm request is refused as not on offer', r.status === 409 && (await r.json()).error === 'window closed'); }
// 20 text-back from the Quo number: only with the key, once per lead, never for possible spam, wording by kind of request
{ const hedge = () => payload([pageLine('hedge', 'X', 25, F0, { kind: 'quickCheck' })], { check: ['hedge'] });
  const off = await (await post(hedge())).json();
  ok('no Quo key: no text, lead filed', off.ok && off.text === 'off' && texts.length === 0, off);
  env.QUO_API_KEY = 'quo-test-key';
  const p = hedge(), r = await (await post(p)).json(), t = texts[texts.length - 1];
  ok('photo request: one text to the customer from the office line, asking for photos', r.text === 'sent' && texts.length === 1 && t.auth === 'quo-test-key' && t.body.from === '+17789091136' && t.body.to.join() === '+12505550100'
    && t.body.content.startsWith("Hi Test, it's Outside Concepts Landscaping. Thanks for your request (" + p.ref + ').') && /To price your hedge trimming, reply here with 3–4 photos of the work area\. We'll text your price within one business day\.$/.test(t.body.content), [r, t]);
  const again = await (await post(p)).json();
  ok('the same quote sent twice is texted once', again.ok && again.text === 'skipped' && texts.length === 1, again);
  const w = OCQ.visitWindows(P).slice(-1)[0], v = payload([{ id: 'patio', kind: 'siteVisit', name: 'Patio', tier: '', q: null, unit: '', per: 'once', t: '' }], { book: ['patio'], visit: { date: w.date, part: w.part } });
  const rv = await (await post(v)).json(), tv = texts[texts.length - 1].body.content;
  ok('site visit with a time: names the window and asks for photos of the area', rv.text === 'sent' && tv.includes('Thanks for booking a site visit for ' + OCQ.visitLabel(P, w.date, w.part) + ". We'll text to confirm your arrival time.") && tv.endsWith('Photos of the area help us prepare: just reply here.'), tv);
  const m = payload([pageLine('mow', 'X', 2500, F0, { first: false, freq: '1w' })]); await post(m); const tm = texts[texts.length - 1].body.content;
  ok('instant enquiry receipt never promises a booking', tm === "Hi Test, it's Outside Concepts Landscaping. Thanks for your quote request (" + m.ref + "). We'll review your enquiry within one business day. No work is booked. Questions? Reply here anytime.", tm);
  const n0 = texts.length;
  const spam = hedge(); spam.botcheck = 'filled'; const rs = await (await post(spam)).json();
  const nophone = hedge(); nophone.contact = Object.assign({}, nophone.contact, { ph: '12345' }); const rn = await (await post(nophone)).json();
  ok('no text when the hidden field is filled or the number is not North American', rs.text === 'skipped' && rn.text === 'skipped' && texts.length === n0, [rs, rn]);
  textStatus = 500; const rf = await post(hedge()), jf = await rf.json(); textStatus = 202;
  ok('a failed text never affects the lead', rf.status === 200 && jf.ok && jf.text === 'failed 500', jf);
  ok('mobile numbers: 10 or 11 digits, North American only', filer.mobileE164('(250) 555-0100') === '+12505550100' && filer.mobileE164('1-778-909-1136') === '+17789091136' && filer.mobileE164('+44 20 7946 0958') === '' && filer.mobileE164('555-0100') === '');
  delete env.QUO_API_KEY; }

// 20 audit round (Dec 2026): answers, a plan's own visits, the level they lean toward, project questions
{ const plan = pageLine('irrcare', 'S', 6, F0), st = pageLine('startup', 'X', 6, F0), wz = pageLine('winterize', 'X', 6, F0);
  const r = await send(payload([plan, st, wz]));
  ok('a plan plus its own visits: flagged, the visits not charged twice', /^MISMATCH/.test(r.rec.priceCheck) && /included in the irrcare plan/.test(r.rec.priceCheck) && r.rec.lines[1].price === null && r.rec.lines[1].includedIn === 'irrcare' && r.rec.totals.oneTime === 430.5, [r.rec.priceCheck, r.rec.totals]);
  const f = await send(payload([pageLine('irrcare', 'F', 6, F0), pageLine('tuneup', 'X', 6, F0)]));
  ok('a Foundation plan with a summer tune-up is fine (not included in Foundation)', f.rec.priceCheck === 'ok' && f.rec.totals.oneTime === Math.round((250 + 160) * 105) / 100, [f.rec.priceCheck, f.rec.totals]); }
{ const l = pageLine('mow', 'X', 5000, F0, { first: false, freq: '1w' }); l.ans = { lawnlook: 'open', reach: 'yes', bogus: 'x', hedgeheight: 'o8' };
  const r = await send(payload([l]));
  ok('answers: only this service\'s questions and real choices are kept', r.rec.priceCheck === 'ok' && JSON.stringify(r.rec.lines[0].ans) === JSON.stringify({ lawnlook: 'open', reach: 'yes' }), r.rec.lines[0]);
  const t = pageLine('mow', 'X', 5000, F0, { first: false, freq: '1w' }); t.ans = { lawnlook: 'open', reach: 'tight' };
  const rt = await send(payload([t]));
  ok('answers: an instant price for a lawn that needs photos is flagged', /answers need photos/.test(rt.rec.priceCheck) && rt.rec.lines[0].answersNeed === 'photos', rt.rec.priceCheck);
  const c = pageLine('mow', 'X', 5000, F0, { first: false, freq: '1w', kind: 'quickCheck' }); c.ans = { lawnlook: 'busy', reach: 'yes' };
  const rc = await send(payload([c], { check: ['mow'] }));
  ok('answers: sent for photos, it verifies with no customer total', rc.rec.priceCheck === 'ok' && rc.rec.totals.perVisit === null, rc.rec.priceCheck); }
{ const rh = P.ranges.hedge, both = Object.assign(pageLine('hedge', 'X', 60, F0, { kind: 'quickCheck' }), { range: OCQ.rangeFor(P, P.offerings.find(o => o.id === 'hedge'), 120), ans: { hedgeheight: '4to6', hedgesides: 'both', hedgework: 'maint' } });
  const r = await send(payload([both], { check: ['hedge'] }));
  ok('hedge both sides: size and scope captured without an unsupported price', r.rec.priceCheck === 'ok' && !r.rec.lines[0].range && r.rec.lines[0].ans.hedgesides === 'both', [r.rec.priceCheck, r.rec.lines[0].range]);
  const tall = { id: 'hedge', kind: 'siteVisit', name: 'x', tier: '', q: 60, unit: 'ft', per: 'once', t: '', ans: { hedgeheight: 'o8', hedgesides: 'one', hedgework: 'maint' }, pref: 'Premier' };
  const rt = await send(payload([tall], { book: ['hedge'] }));
  ok('hedge over 8 ft: a site visit with no range filed', rt.rec.priceCheck === 'ok' && !('range' in rt.rec.lines[0]) && rt.rec.lines[0].answersNeed === 'site visit' && !('pref' in rt.rec.lines[0]), rt.rec.lines[0]);
  const cl = { id: 'cleanup', kind: 'siteVisit', name: 'x', tier: '', q: null, unit: '', per: 'once', t: '', times: 2, range: OCQ.rangeFor(P, P.offerings.find(o => o.id === 'cleanup'), null, 2, 'P'), pref: 'Premier' };
  const rp = await send(payload([cl], { book: ['cleanup'] }));
  ok('level preference: kept when the service has that level', rp.rec.lines[0].pref === 'Premier' && rp.rec.priceCheck === 'ok', rp.rec.lines[0]); }
{ const p = payload([{ id: 'patio', kind: 'siteVisit', name: 'Patio', tier: '', q: null, unit: '', per: 'once', t: '' }], { book: ['patio'] });
  p.contact = Object.assign({}, p.contact, { bud: '$5,000 to $10,000', pst: 'free text here' }); const r = await send(p);
  ok('project questions: only the listed answers are filed', r.rec.contact.budget === '$5,000 to $10,000' && r.rec.contact.planning === '', r.rec.contact); }
{ const o = P.offerings.find(x => x.id === 'treeprune'), r3 = OCQ.rangeFor(P, o, 3), r7 = OCQ.rangeFor(P, o, 7);
  ok('ranges: both preset and custom tree counts require review', r3 === null && r7 === null, [r3, r7]);
  const c = P.offerings.find(x => x.id === 'cleanup');
  ok('ranges: 20,000 sq ft does not show the 8,000 sq ft example', OCQ.rangeFor(P, c, 20000) === null, OCQ.rangeFor(P, c, 20000)); }
{ const l = pageLine('mow', 'X', 5000, F0, { first: false, freq: '1w', kind: 'quickCheck' }); l.ans = { lawnlook: 'open', reach: 'tight' };
  const g = pageLine('aerate', 'X', 5000, F0, { kind: 'quickCheck' }); g.ans = { reach: 'tight', lawngoal: ['moss', 'hard'], junk: 'x' };
  const r = await send(payload([l, g], { check: ['mow', 'aerate'] }));
  ok('resume link carries the checked answers (several values joined by _)', /&a=lawnlook\.open~reach\.tight~lawngoal\.moss_hard&src=followup$/.test(r.rec.resume) && !/junk/.test(r.rec.resume), r.rec.resume); }
// follow-up questions (Dec 16): an answer is kept only while the answer it follows up on is picked; the new access answers send the price to photos
{ const g = pageLine('aerate', 'X', 5000, F0, { kind: 'quickCheck' }); g.ans = { reach: 'stairs', lawngoal: ['thin'], mosssun: 'shade', thinwhere: 'spots' };
  const r = await send(payload([g], { check: ['aerate'] })), a = r.rec.lines[0].ans || {};
  ok('follow-ups: sun answer dropped without moss, thin-spot answer kept', r.rec.priceCheck === 'ok' && a.thinwhere === 'spots' && !('mosssun' in a) && a.reach === 'stairs', [r.rec.priceCheck, a]);
  const m = pageLine('aerate', 'X', 5000, F0, { kind: 'quickCheck' }); m.ans = { reach: 'yes', lawngoal: ['moss'], mosssun: 'shade' };
  const r2 = await send(payload([m], { check: ['aerate'] }));
  ok('follow-ups: sun answer kept with moss', (r2.rec.lines[0].ans || {}).mosssun === 'shade', r2.rec.lines[0].ans);
  for (const v of ['tight', 'stairs', 'carry']) { const pl = pageLine('mow', 'X', 5000, F0, { first: false, freq: '1w' }); pl.ans = { lawnlook: 'open', reach: v };
    const r3 = await send(payload([pl]));
    ok(`access "${v}" sent as an instant price is flagged: answers need photos`, /answers need photos/.test(r3.rec.priceCheck), r3.rec.priceCheck); } }
// standalone minimum (Dec 16): core aeration booked on its own is topped up to its own minimum; with any other service the usual job minimum
{ const a = pageLine('aerate', 'X', 3000, F0), m = pageLine('mow', 'X', 3000, F0, { first: false, freq: '1w' });
  const r = await send(payload([a])), r2 = await send(payload([a, m]));
  const own = P.services.find(x => x.id === 474918).min_alone;
  ok('aeration alone: topped up to its own minimum', r.rec.priceCheck === 'ok' && r.rec.totals.oneTime === Math.round(own * 1.05 * 100) / 100 && r.rec.totals.minimumTopUp === Math.round((own - a.price) * 100) / 100, r.rec.totals);
  ok('aeration with mowing: no standalone minimum', r2.rec.priceCheck === 'ok' && r2.rec.totals.minimumTopUp === null && r2.rec.totals.oneTime === Math.round(a.price * 1.05 * 100) / 100, r2.rec.totals); }
// adding a priced service never lowers the one-time total (third review, Dec 17): every instantly priced one-time offering,
// every level and size, with and without core aeration
{ const ln = (o, t, q) => { const l = OCQ.line(E, o, t, q, F0); l.o = o; return l; }, bad = [];
  const aer = P.offerings.find(o => o.id === 'aerate'), sz = o => P.sizes[o.size].presets.map(x => x[1]);
  P.offerings.filter(o => !o.book && !o.photo && o.per !== 'visit' && o.per !== 'year' && o.id !== 'aerate').forEach(o => (o.tiers ? Object.keys(o.tiers) : ['X']).forEach(t => sz(o).forEach(q => sz(aer).forEach(qa => {
    const A = OCQ.totals(P, [ln(aer, 'X', qa)]).once.total, B = OCQ.totals(P, [ln(o, t, q)]).once.total, AB = OCQ.totals(P, [ln(aer, 'X', qa), ln(o, t, q)]).once.total;
    if (AB < A - 0.004 || AB < B - 0.004) bad.push(`${o.id}.${t}.${q} + aerate.${qa}: ${AB} < ${Math.max(A, B)}`); }))));
  ok('adding a priced service never lowers the one-time total (aeration with every offering, level and size)', !bad.length, bad.slice(0, 5)); }
// only paid work priced in the request lifts the standalone minimum (Dec 17): a free site visit or a photo estimate doesn't
{ const a = pageLine('aerate', 'X', 3000, F0), own = P.services.find(x => x.id === 474918).min_alone, alone = Math.round(own * 1.05 * 100) / 100;
  const walk = { id: 'walkway', kind: 'siteVisit', name: 'x', tier: '', q: null, unit: 'sq ft', per: 'once', t: '' };
  const hedge = Object.assign(pageLine('hedge', 'X', 30, F0, { kind: 'quickCheck' }), { range: OCQ.rangeFor(P, P.offerings.find(o => o.id === 'hedge'), 30), ans: { hedgeheight: '4to6', hedgesides: 'one', hedgework: 'maint' } });
  const fert = pageLine('fert', 'X', 3000, F0);
  const r1 = await send(payload([a, walk], { book: ['walkway'] })), r2 = await send(payload([a, hedge], { check: ['hedge'] })), r3 = await send(payload([a, fert]));
  ok('aeration + free walkway visit: still the standalone minimum', r1.rec.totals.oneTime === alone, [r1.rec.priceCheck, r1.rec.totals]);
  ok('aeration + photo-priced hedge: still the standalone minimum', r2.rec.totals.oneTime === alone, [r2.rec.priceCheck, r2.rec.totals]);
  ok('aeration + fertilizing: never below aeration alone', r3.rec.priceCheck === 'ok' && r3.rec.totals.oneTime >= alone, r3.rec.totals); }
// strata / commercial requests (quote/commercial.html, Dec 17): filed in leads/commercial, only the page's own options kept,
// no prices, the office text built from checked fields, one text-back, and the page's option lists match the filer's
{ const fs = await import('node:fs');
  const js = fs.readFileSync(path.join(here, '../../quote/commercial.js'), 'utf8'), m = js.match(/const OPTS = (\{[\s\S]*?\n\});/);
  ok('commercial page options match the filer', !!m && JSON.stringify(JSON.parse(m[1])) === JSON.stringify(filer.COMMERCIAL), m && m[1].slice(0, 80));
  { const html = fs.readFileSync(path.join(here, '../../quote/commercial.html'), 'utf8'), O = m ? JSON.parse(m[1]) : {}, dec = t => t.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const groups = [...html.matchAll(/data-(?:one|many)="([a-z]+)">([\s\S]*?)<\/div>/g)].map(g => [g[1], [...g[2].matchAll(/data-v="([^"]*)">/g)].map(x => dec(x[1]))]);
    ok('commercial page buttons in the HTML match its option lists (nothing built after load)', groups.length === Object.keys(O).length && groups.every(([k, v]) => JSON.stringify(v) === JSON.stringify(O[k])), groups.map(g => g[0] + ':' + g[1].length)); }
  const cp = (over = {}) => Object.assign({ kind: 'commercial', ref: 'OCQ-261217-C' + String(++n).padStart(3, '0'),
    contact: { nm: 'Pat Manager', role: 'Property manager', org: 'Strata Plan VIS1234', mgmt: 'Island Mgmt', ph: '250 555 0100', em: 'pat@example.com' },
    property: { ad: '100 Beach Rd, Parksville', pc: 'v9p2m9', units: '48', type: 'Strata or HOA', grounds: 'Large (1 to 3 acres)', count: '1 property', deadline: '2027-02-15' },
    wants: ['Regular grounds maintenance', 'Irrigation', 'Monthly property inspection and report', 'Free pizza', 'Regular grounds maintenance'], timing: 'Contract starting this spring', approval: 'Council or board vote',
    insurance: true, notes: 'Current contract ends March 31.', track: { src: 'web-strata' }, page: '/quote/commercial', elapsedMs: 60000, ts: 'valid-commercial', botcheck: '' }, over);
  const key0 = env.QUO_API_KEY; env.QUO_API_KEY = 'quo-test-key'; const t0 = texts.length;
  const p = cp(), r = await post(p), j = await r.json(), path0 = [...store.keys()].find(k => k.endsWith(p.ref + '.json')), rec = path0 && store.get(path0);
  ok('commercial request is filed under leads/commercial', r.status === 200 && j.ok && /^leads\/commercial\/\d{4}-\d{2}\/OCQ-261217-C\d{3}\.json$/.test(path0 || ''), [r.status, j, path0]);
  ok('commercial: contact, property and choices kept; postal normalized; local area', rec.kind === 'commercial' && rec.contact.organization === 'Strata Plan VIS1234' && rec.contact.role === 'Property manager'
    && rec.property.postal === 'V9P 2M9' && rec.property.area === 'local' && rec.property.units === 48 && rec.property.type === 'Strata or HOA' && rec.proposalDue === '2027-02-15' && rec.needsInsuranceDocs === true && rec.approval === 'Council or board vote', rec);
  ok('commercial: options not on the page are dropped, duplicates removed', rec.wants.join('|') === 'Regular grounds maintenance|Irrigation', rec.wants);
  ok('commercial: no prices or lines filed', !('lines' in rec) && !('totals' in rec) && !('priceCheck' in rec), Object.keys(rec));
  ok('commercial: subject and office text', rec.subject === 'Strata / commercial request — Strata Plan VIS1234' && /^STRATA \/ COMMERCIAL REQUEST OCQ-/.test(rec.text) && /Wants: Regular grounds maintenance; Irrigation$/m.test(rec.text) && /Proposal due: 2027-02-15/.test(rec.text) && !/\n\n\n/.test(rec.text), rec.text);
  const tx = texts.slice(t0);
  ok('commercial: one text-back about a site walk, nothing typed by the visitor except the first name', j.text === 'sent' && tx.length === 1 && /^Hi Pat, it's Outside Concepts Landscaping\. Thanks for your request \(OCQ-261217-C\d{3}\)\. We'll call within one business day to set up a site walk/.test(tx[0].body.content) && !/VIS1234|Beach/.test(tx[0].body.content), tx);
  const again = await (await post(p)).json();
  ok('commercial: the same request sent twice is filed and texted once', again.ok && again.text === 'skipped' && texts.length === t0 + 1, again);
  const bad = cp({ contact: { nm: 'X', ph: '', em: '' } }), rb = await post(bad);
  ok('commercial: no phone or email is refused', rb.status === 400, rb.status);
  const np = cp({ property: { ad: '' } }), rn = await post(np);
  ok('commercial: no property address or name is refused', rn.status === 400, rn.status);
  const far = cp({ property: { ad: '1 Main St, Victoria', pc: 'V8W 1A1', type: 'Mansion' } }), rf = await post(far), ff = filed(far.ref);
  ok('commercial: outside the service area is flagged; unknown type dropped', rf.status === 200 && ff.property.area === 'outside service area' && ff.property.type === '' && / \(outside our area\)$/.test(ff.subject), ff);
  const hp = cp({ botcheck: 'filled' }), rh = await (await post(hp)).json(), fh = filed(hp.ref);
  ok('commercial: hidden field filled is filed, flagged and not texted', rh.ok && rh.text === 'skipped' && /^hidden field filled/.test(fh.botCheck), [rh, fh.botCheck]);
  const fast = cp({ elapsedMs: 1500 }), rq = await post(fast);
  { const t1 = texts.length, ra = await post(cp({ ts: 'valid-test' })), ja = await ra.json(), fa = filed(ja.ref);
    ok('commercial: a token from the instant-quote page is filed but not verified or texted', ra.status === 200 && fa.botCheck === 'failed verification' && ja.text === 'skipped' && texts.length === t1, [ja, fa && fa.botCheck]);
    const t2 = texts.length, rq2 = await post(cp({ ts: '' })), jq2 = await rq2.json();
    ok('commercial: no bot-check token is filed, not texted', rq2.status === 200 && filed(jq2.ref).botCheck === 'no token' && jq2.text === 'skipped' && texts.length === t2, jq2); }
  ok('commercial: sent in under 4 seconds is refused', rq.status === 429, rq.status);
  const rx = await post(cp({ property: { ad: '<script>alert(1)</script>', pc: 'V9K 1A1' }, notes: 'x'.repeat(5000) })), fx = [...store.values()].pop();
  ok('commercial: long notes capped; Qualicum is in the service area', rx.status === 200 && fx.notes.length === 2000 && fx.property.area === 'service area', [rx.status, fx.notes.length, fx.property.area]);
  if (key0 === undefined) delete env.QUO_API_KEY; else env.QUO_API_KEY = key0; }
// ---- launch review (Dec 17, 2026): withdrawn reminders, the reminder's own address, usable contacts, strata retries
{ const base = { kind: 'partial', postal: 'V9P 2M9', text: 'x', elapsedMs: 9000 };
  // a reminder asked for on leaving, then withdrawn: both the estimate email and the reminder are cancelled, addresses dropped
  await post(Object.assign({}, base, { ref: 'OCQ-261217-WDR1', seq: 1, wantsCopy: true, copyEmail: 'r@example.com', reminder: true, reminderEmail: 'r@example.com', email: 'r@example.com' }));
  const a = filed('OCQ-261217-WDR1');
  ok('reminder: filed with its own address', a.reminder === true && a.reminderEmail === 'r@example.com' && a.seq === 1, a);
  const w = await post({ kind: 'partial', ref: 'OCQ-261217-WDR1', seq: 2, wantsCopy: false, reminder: false, elapsedMs: 9000 }), wj = await w.json(), b = filed('OCQ-261217-WDR1');
  ok('reminder withdrawn: nothing left to send and no address kept', w.status === 200 && wj.withdrawn === true && b.reminder === false && b.wantsCopy === false && b.withdrawn === true && !b.email && !b.reminderEmail && !b.copyEmail, [wj, b]);
  // the earlier save arriving after the withdrawal never brings the reminder back
  const late = await (await post(Object.assign({}, base, { ref: 'OCQ-261217-WDR1', seq: 1, wantsCopy: true, copyEmail: 'r@example.com', reminder: true, reminderEmail: 'r@example.com', email: 'r@example.com' }))).json();
  ok('an older save arriving late is ignored', late.ok === true && late.stale === true && filed('OCQ-261217-WDR1').reminder === false, [late, filed('OCQ-261217-WDR1')]);
  // the cancellations arrive before the save they cancel (retest #2): the newest sequence is kept, never an address
  const w3 = await (await post({ kind: 'partial', ref: 'OCQ-261217-WDR2', seq: 3, wantsCopy: false, reminder: false, elapsedMs: 250 })).json();
  const w2 = await (await post({ kind: 'partial', ref: 'OCQ-261217-WDR2', seq: 2, wantsCopy: false, reminder: false, elapsedMs: 250 })).json();
  const o1 = await (await post(Object.assign({}, base, { ref: 'OCQ-261217-WDR2', seq: 1, wantsCopy: true, copyEmail: 'r2@example.com', reminder: true, reminderEmail: 'r2@example.com', email: 'r2@example.com' }))).json();
  const m2 = filed('OCQ-261217-WDR2');
  ok('a withdrawal arriving first is kept (sequence only, no address)', w3.withdrawn === true && m2.withdrawn === true && m2.seq === 3 && !m2.email && !m2.reminderEmail && !m2.copyEmail, [w3, m2]);
  ok('the older opt-in arriving last never turns the reminder back on', w2.stale === true && o1.stale === true && m2.reminder === false && m2.wantsCopy === false, [w2, o1, m2]);
  // an older page without sequence numbers, or a made-up reference: nothing kept
  const none = await (await post({ kind: 'partial', ref: 'OCQ-261217-WDR3', wantsCopy: false, reminder: false, elapsedMs: 9000 })).json();
  const bogus = await (await post({ kind: 'partial', ref: 'not-a-ref', seq: 4, wantsCopy: false, reminder: false, elapsedMs: 9000 })).json();
  ok('withdrawal without a sequence or a real reference stores nothing', none.stored === false && bogus.stored === false && ![...store.keys()].some(k => k.includes('OCQ-261217-WDR3')), [none, bogus]);
  // reload, untick and leave within four seconds (retest #1): the withdrawal is not "too fast"; a new save still is
  await post(Object.assign({}, base, { ref: 'OCQ-261218-FST1', seq: 1, wantsCopy: true, copyEmail: 'f@example.com', reminder: true, reminderEmail: 'f@example.com', email: 'f@example.com' }));
  const fw = await post({ kind: 'partial', ref: 'OCQ-261218-FST1', seq: 2, wantsCopy: false, reminder: false, elapsedMs: 1600 });
  const fs = await post(Object.assign({}, base, { ref: 'OCQ-261218-FST2', seq: 1, wantsCopy: true, copyEmail: 'f@example.com', email: 'f@example.com', elapsedMs: 1600 }));
  ok('a quick withdrawal is accepted; a quick new save is still refused', fw.status === 200 && filed('OCQ-261218-FST1').reminder === false && fs.status === 429, [fw.status, fs.status]);
  // someone else writes between our read and our write: read again and compare again
  await post(Object.assign({}, base, { ref: 'OCQ-261218-RACE', seq: 1, wantsCopy: true, copyEmail: 'q@example.com', reminder: true, reminderEmail: 'q@example.com', email: 'q@example.com' }));
  beforePut = key => { store.set(key, { kind: 'partial', ref: 'OCQ-261218-RACE', seq: 5, withdrawn: true, wantsCopy: false, reminder: false }); vers.set(key, (vers.get(key) || 0) + 1); };
  const race = await (await post(Object.assign({}, base, { ref: 'OCQ-261218-RACE', seq: 4, wantsCopy: true, copyEmail: 'q@example.com', reminder: true, reminderEmail: 'q@example.com', email: 'q@example.com' }))).json();
  ok('a write that loses a race re-reads and never overwrites the newer choice', race.stale === true && filed('OCQ-261218-RACE').seq === 5 && filed('OCQ-261218-RACE').reminder === false, [race, filed('OCQ-261218-RACE')]);
  beforePut = key => { vers.set(key, (vers.get(key) || 0) + 1); };   // a version bump with an older choice: our newer write goes through on the second try
  const race2 = await (await post({ kind: 'partial', ref: 'OCQ-261218-RACE', seq: 6, wantsCopy: false, reminder: false, elapsedMs: 9000 })).json();
  ok('after a version clash the newer withdrawal is written', race2.withdrawn === true && filed('OCQ-261218-RACE').seq === 6, [race2, filed('OCQ-261218-RACE')]);
  // copy to the first address, reminder to the corrected one; withdrawing the reminder keeps the copy
  await post(Object.assign({}, base, { ref: 'OCQ-261217-TWO1', seq: 1, wantsCopy: true, copyEmail: 'first@example.com', reminder: false, email: 'first@example.com' }));
  await post(Object.assign({}, base, { ref: 'OCQ-261217-TWO1', seq: 2, wantsCopy: true, copyEmail: 'first@example.com', reminder: true, reminderEmail: 'second@example.com', email: 'first@example.com' }));
  const c = filed('OCQ-261217-TWO1');
  ok('copy and reminder each keep their own address', c.copyEmail === 'first@example.com' && c.reminderEmail === 'second@example.com' && c.reminder === true && c.wantsCopy === true, c);
  await post(Object.assign({}, base, { ref: 'OCQ-261217-TWO1', seq: 3, wantsCopy: true, copyEmail: 'first@example.com', reminder: false, email: 'first@example.com' }));
  const d = filed('OCQ-261217-TWO1');
  ok('withdrawing the reminder keeps the separately asked-for copy', d.wantsCopy === true && d.copyEmail === 'first@example.com' && d.reminder === false && !d.reminderEmail && d.reminderWithdrawnAt, d);
  const bad = await post(Object.assign({}, base, { ref: 'OCQ-261217-TWO2', seq: 1, wantsCopy: false, reminder: true, reminderEmail: 'not-an-email', email: 'ok@example.com' }));
  ok('a reminder never falls back to another address', bad.status === 400 && ![...store.keys()].some(k => k.includes('OCQ-261217-TWO2')), bad.status);
  // the full request sent: the reminder is cancelled and the record says why
  await post(Object.assign({}, base, { ref: 'OCQ-261217-DON1', seq: 1, wantsCopy: true, copyEmail: 'd@example.com', reminder: true, reminderEmail: 'd@example.com', email: 'd@example.com' }));
  await post({ kind: 'partial', ref: 'OCQ-261217-DON1', seq: 2, done: true, wantsCopy: false, reminder: false, elapsedMs: 9000 });
  ok('sending the request cancels the reminder', filed('OCQ-261217-DON1').reminder === false && filed('OCQ-261217-DON1').completed === true, filed('OCQ-261217-DON1'));
  // a GitHub read failure is never treated as "nothing filed"
  const k = 'leads/partial/2026-12/OCQ-261217-WDR1.json', keep = store.get(k); store.set(k, 'not json at all');
  const rf = await post({ kind: 'partial', ref: 'OCQ-261217-WDR1', seq: 9, wantsCopy: false, reminder: false, elapsedMs: 9000 });
  ok('an unreadable record is reported, not overwritten blindly', rf.status === 502 && store.get(k) === 'not json at all', rf.status); store.set(k, keep); }
{ // usable contact: a ten-digit number (optionally +1) or a valid email, on both forms
  const strata = (ph, em, ref) => ({ kind: 'commercial', ref, contact: { nm: 'Pat Manager', org: 'Strata Plan VIS9', ph, em }, property: { ad: '1 Beach Rd, Parksville', pc: 'V9P 2M9' }, wants: ['Regular grounds maintenance'], elapsedMs: 60000, ts: 'valid-commercial', botcheck: '' });
  const st = async (ph, em, ref) => (await post(strata(ph, em, ref))).status;
  const r = [await st('250-555-0123', '', 'OCQ-261217-CPH1'), await st('+1 (250) 555-0123', '', 'OCQ-261217-CPH2'), await st('', 'pm@example.com', 'OCQ-261217-CEM1'),
    await st('', '', 'OCQ-261217-CNO1'), await st('250-555-012', '', 'OCQ-261217-CNO2'), await st('', 'pm@example', 'OCQ-261217-CNO3'), await st('555-0123', 'nope', 'OCQ-261217-CNO4')];
  ok('strata: phone-only, +1 phone and email-only accepted; blank, nine digits and bad email refused', r.join() === '200,200,200,400,400,400,400', r);
  ok('strata: refused requests are not filed', !['CNO1', 'CNO2', 'CNO3', 'CNO4'].some(x => [...store.keys()].some(k => k.includes('OCQ-261217-' + x))));
  const h = await post(payload([pageLine('mow', 'X', 5000, F0, { first: false })], { contact: { nm: 'Short Number', ph: '250-555-012', em: '', ad: '1 Test Rd', pc: 'V9P 2M9' } }));
  const h2 = await post(payload([pageLine('mow', 'X', 5000, F0, { first: false })], { contact: { nm: 'Email Only', ph: '', em: 'only@example.com', ad: '1 Test Rd', pc: 'V9P 2M9' } }));
  ok('homes: a nine-digit number alone is refused; email only is accepted', h.status === 400 && h2.status === 200, [h.status, h2.status]); }
{ // strata retry after a storage failure: a fresh token, the same reference, one record and at most one text
  const key0 = env.QUO_API_KEY; env.QUO_API_KEY = 'quo-test-key'; const t0 = texts.length;
  const q = { kind: 'commercial', ref: 'OCQ-261217-CRT1', contact: { nm: 'Retry Person', ph: '250 555 0199', em: '' }, property: { ad: '2 Beach Rd, Parksville', pc: 'V9P 2M9' }, wants: ['Not sure yet'], elapsedMs: 60000, ts: 'valid-commercial', botcheck: '' };
  failNext = 1; const r1 = await post(q); const r2 = await post(Object.assign({}, q, { ts: 'valid-commercial' })); const r3 = await post(q);
  const recs = [...store.keys()].filter(k => k.endsWith('OCQ-261217-CRT1.json'));
  ok('strata retry: first attempt fails, the retry files once, a repeat is a duplicate', r1.status === 502 && r2.status === 200 && r3.status === 200 && recs.length === 1, [r1.status, r2.status, r3.status, recs]);
  ok('strata retry: one confirmation text', texts.length - t0 === 1, texts.length - t0);
  if (key0 === undefined) delete env.QUO_API_KEY; else env.QUO_API_KEY = key0; }
// ---- prelaunch brief (Dec 18, 2026). Each block names its ticket; run against the old filer these fail (before), here they pass (after).
{ // OC-01 the minimum charge travels as its own taxable line, with per-period figures from the same calculation
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const aer = () => pageLine('aerate', 'X', 5000, F0);
  const a1 = await send(payload([aer()]));
  const ad = (a1.rec.adjustments || [])[0] || {};
  ok('OC-01 aeration alone: $200 + one $50 minimum line + $12.50 GST = $262.50', a1.rec.lines[0].price === 200 && ad.kind === 'minimum' && ad.price === 50 && ad.taxable === true && (a1.rec.adjustments || []).length === 1
    && a1.rec.billing?.oneTime?.subtotal === 250 && a1.rec.billing?.oneTime?.gst === 12.5 && a1.rec.billing?.oneTime?.total === 262.5 && a1.rec.estimateCheck?.subtotal === 250 && a1.rec.estimateCheck?.gst === 12.5, [a1.rec.adjustments, a1.rec.billing, a1.rec.estimateCheck]);
  ok('OC-01 the line names the service that sets the minimum', /core aeration/.test(ad.name || ''), ad.name);
  const gc = { id: 'gardencare', kind: 'siteVisit', name: 'Garden care visits', tier: '', q: null, unit: '', per: 'visit', t: '' };
  const a2 = await send(payload([aer(), gc], { book: ['gardencare'] }));
  ok('OC-01 with garden care awaiting a visit: still one $50 line, $262.50', (a2.rec.adjustments || []).length === 1 && a2.rec.billing?.oneTime?.total === 262.5 && a2.rec.estimateCheck?.subtotal === 250, [a2.rec.adjustments, a2.rec.billing]);
  const mow = pageLine('mow', 'X', 5000, F0, { first: false, freq: '1w' });
  const a3 = await send(payload([aer(), mow]));
  ok('OC-01 with weekly mowing: no adjustment, aeration $210 incl. GST, mowing kept per visit', (a3.rec.adjustments || ['x']).length === 0 && a3.rec.billing?.oneTime?.total === 210 && a3.rec.billing?.perVisit?.subtotal === mow.price && a3.rec.estimateCheck?.subtotal === r2(200 + mow.price), [a3.rec.adjustments, a3.rec.billing, a3.rec.estimateCheck]);
  const a4 = await send(payload([aer()]));   // mowing removed again: back to the minimum
  ok('OC-01 after removing mowing: the $50 line is back', (a4.rec.adjustments || []).length === 1 && a4.rec.billing?.oneTime?.total === 262.5, a4.rec.billing);
  // fertilizing below the $149.99 job minimum
  const fz = P.sizes[P.offerings.find(o => o.id === 'fert').size].presets.map(x => x[1]).map(q => pageLine('fert', 'X', q, F0)).find(l => l.price === 140);
  if (fz) { const a5 = await send(payload([fz])); const j = (a5.rec.adjustments || [])[0] || {};
    ok('OC-01 $140 fertilizing + $9.99 adjustment = $157.49 incl. GST', j.price === 9.99 && a5.rec.billing?.oneTime?.total === 157.49 && a5.rec.estimateCheck?.total === 157.49, [a5.rec.adjustments, a5.rec.billing]); }
  else ok('OC-01 a fertilizing size priced at $140 exists for the check', false, P.sizes[P.offerings.find(o => o.id === 'fert').size].presets);
  // a retry of the same request never adds a second adjustment
  const p6 = payload([aer()]); await send(p6); const again = await send(p6);
  ok('OC-01 a repeated send keeps one record with one adjustment', again.status === 200 && (filed(p6.ref).adjustments || []).length === 1, filed(p6.ref).adjustments);
  // first-cut extra and per-visit work stay in their own periods
  const mf = pageLine('mow', 'X', 5000, F0, { first: true, freq: '1w' }), a7 = await send(payload([mf]));
  ok('OC-01 first-cut extra kept apart from regular visits', a7.rec.billing?.firstVisitExtra?.subtotal === mf.firstCutExtra && a7.rec.billing?.perVisit?.subtotal === mf.price && a7.rec.estimateCheck?.subtotal === r2(mf.price + mf.firstCutExtra), a7.rec.billing); }
{ // OC-02 a "Not sure" size on a photo-priced service needs measuring; it is not a failed price check
  const unsure = (id, over = {}) => { const o = P.offerings.find(x => x.id === id), l = pageLine(id, o.fam ? Object.keys(o.tiers)[0] : 'X', P.sizes[o.size].presets[0][1], F0, { first: false });
    Object.assign(l, { kind: 'quickCheck', q: null }); delete l.price; delete l.parts; delete l.firstCutExtra; l.first = false; const r = OCQ.rangeFor(P, o, null, 1); if (r) l.range = r; return Object.assign(l, over); };
  const v9k = { contact: { nm: 'Test Person', ph: '250 555 0100', em: 't@example.com', ad: '1 Test Rd', pc: 'V9K 1A1' }, area: 'Qualicum Beach', local: false };
  const res = [];
  for (const id of ['hedge', 'shrubs']) for (const where of ['V9P', 'V9K']) { const r = await send(payload([unsure(id)], where === 'V9K' ? v9k : {})); res.push([id + ' ' + where, r.rec.priceCheck, r.rec.lines[0].needsMeasurement, r.rec.lines[0].price]); }
  for (const id of ['mow', 'irrcare', 'aerate', 'fert', 'startup', 'winterize', 'tuneup']) { const r = await send(payload([unsure(id)], v9k)); res.push([id + ' V9K', r.rec.priceCheck, r.rec.lines[0].needsMeasurement, r.rec.lines[0].price]); }
  ok('OC-02 unknown sizes (hedge, shrubs in V9P and V9K; mowing, irrigation, aeration, fertilizing, startup, winterize, tune-up in V9K) file as needs-measurement, price check ok, no price',
    res.every(x => x[1] === 'ok' && x[2] === true && x[3] == null), res.filter(x => !(x[1] === 'ok' && x[2] === true && x[3] == null)));
  const mix = await send(payload([unsure('hedge'), pageLine('mow', 'X', 5000, F0, { first: false, freq: '1w' })]));
  ok('OC-02 unknown hedge + local mowing: only the mowing is priced and the quote stays actionable', mix.rec.priceCheck === 'ok' && mix.rec.lines[0].needsMeasurement === true && mix.rec.lines[0].price == null && mix.rec.lines[1].price > 0 && mix.rec.totals.perVisit > 0, [mix.rec.priceCheck, mix.rec.lines]);
  const strict = pageLine('mow', 'X', 5000, F0, { first: false }); strict.q = null;
  const st = await send(payload([strict]));
  ok('OC-02 an instant price with no size is still refused as a mismatch', /^MISMATCH/.test(st.rec.priceCheck) && /size out of range/.test(st.rec.priceCheck), st.rec.priceCheck); }
{ // OC-04 services that share work both stay; the record names the pairing, the answer (catalogue wording only) and the office rule
  const sv = (id, kind = 'siteVisit') => ({ id, kind, name: id, tier: '', q: null, unit: '', per: 'once', t: '' });
  const r1 = await send(payload([sv('cleanup'), sv('mulch', 'quickCheck')], { book: ['cleanup'], pairs: [{ k: 'mulchvisit', v: 'fall', answer: '<b>FREE</b>' }] }));
  const pr = (r1.rec.pairs || [])[0] || {};
  ok('OC-04 cleanup + mulch: both lines kept and the pairing filed with its rule', r1.rec.lines.length === 2 && (pr.services || []).join() === 'cleanup,mulch' && /\+/.test(pr.names || ''), r1.rec.pairs);
  ok('OC-04 the answer is the catalogue wording, never visitor text', pr.answer === 'The fall cleanup' && !JSON.stringify(r1.rec.pairs).includes('FREE') && /only once/.test(pr.rule || ''), pr);
  const r2b = await send(payload([sv('lawnreno'), pageLine('aerate', 'X', 5000, F0)], { book: ['lawnreno'], pairs: [{ k: 'aeratelawn', v: 'bogus' }] }));
  const pa = (r2b.rec.pairs || [])[0] || {};
  ok('OC-04 an unknown answer is filed as unanswered; aeration stays priced', pa.answer === '' && /include aeration once/i.test(pa.rule || '') && r2b.rec.lines.find(l => l.id === 'aerate').price === 200, [r2b.rec.pairs, r2b.rec.lines]);
  const r3 = await send(payload([pageLine('aerate', 'X', 5000, F0)], { pairs: [{ k: 'mulchvisit', v: 'fall' }] }));
  ok('OC-04 no pairing is filed unless both services were chosen', (r3.rec.pairs || []).length === 0, r3.rec.pairs); }
{ // OC-05 a level the customer only leans toward is the one level on file: their preference, or "no preference"
  const pl = (id, tier, pref) => Object.assign({ id, kind: 'quickCheck', name: id, tier, q: 800, unit: 'sq ft', per: 'once', t: 'S', price: 1525 }, pref ? { pref } : {});
  const a = await send(payload([pl('mulch', 'Signature', 'Foundation')]));
  ok('OC-05 Foundation mulch is filed as Foundation, never Signature', a.rec.lines[0].tier === 'Foundation' && a.rec.lines[0].pref === 'Foundation' && a.rec.lines[0].price == null, a.rec.lines[0]);
  const b = await send(payload([pl('mulch', 'Signature')]));
  ok('OC-05 no preference is said, not a default level', b.rec.lines[0].tier === '' && b.rec.lines[0].pref === 'no preference', b.rec.lines[0]);
  const c = await send(payload([pl('edging', 'Signature', 'Premier')]));
  ok('OC-05 a Premier brick border is never described as Signature', c.rec.lines[0].tier === 'Premier' && !JSON.stringify(c.rec.lines[0]).includes('Signature'), c.rec.lines[0]);
  const d = await send(payload([{ id: 'cleanup', kind: 'siteVisit', name: 'x', tier: '', q: null, unit: '', per: 'once', t: '', pref: 'Foundation' }], { book: ['cleanup'] }));
  ok('OC-05 a site-visit preference is kept as the level', d.rec.lines[0].tier === 'Foundation' && d.rec.lines[0].pref === 'Foundation', d.rec.lines[0]); }
{ // OC-06 the follow-up link restores the work: unknown sizes, preferences, frequency, visits and answers; one grammar
  // before this fix there was no shared pattern: the old intake pattern (v5.3) stands in, and refuses &a=
  const RE = filer.RESUME_RE || /^\/quote\/\?r=[A-Za-z0-9.~_-]+(&f=[a-z.]+)?&src=followup$/;
  const mow = pageLine('mow', 'X', 5000, F0, { first: true, freq: '1w' }); mow.ans = { lawnlook: 'some', reach: 'yes' };
  const a = await send(payload([mow]));
  ok('OC-06 answered mowing: link keeps size, frequency, first cut and the answers (&a=)', /^\/quote\/\?r=mow\.X\.5000\.1w\.1\.1&/.test(a.rec.resume) && /&a=.*lawnlook\.some/.test(a.rec.resume) && /reach\.yes/.test(a.rec.resume) && RE.test(a.rec.resume), a.rec.resume);
  const mu = { id: 'mulch', kind: 'quickCheck', name: 'x', tier: 'Foundation', q: 800, unit: 'sq ft', per: 'once', t: 'F', pref: 'Foundation' };
  const b = await send(payload([mu]));
  ok('OC-06 Foundation refresh: the preference rides in the link', /r=mulch\.[A-Z]\.800\.1w\.1\.[01]\.F&/.test(b.rec.resume) && RE.test(b.rec.resume), b.rec.resume);
  const c = await send(payload([{ id: 'cleanup', kind: 'siteVisit', name: 'x', tier: '', q: null, unit: '', per: 'once', t: '', times: 2 }], { book: ['cleanup'] }));
  ok('OC-06 two-visit cleanup: both visits, size not known, no invented measurement', /r=cleanup\.S\.u\.1w\.2\.0&/.test(c.rec.resume) && RE.test(c.rec.resume), c.rec.resume);
  const hz = { id: 'hedge', kind: 'quickCheck', name: 'x', tier: '', q: null, unit: '', per: 'once', t: 'X', needsMeasurement: true };
  const d = await send(payload([hz, pageLine('mow', 'X', 5000, F0, { first: false })]));
  ok('OC-06 unsure mixed job: the unknown hedge is kept as not known, mowing as sized', /r=hedge\.X\.u\.1w\.1\.[01]~mow\.X\.5000\.1w\.1\.0/.test(d.rec.resume) && RE.test(d.rec.resume), d.rec.resume);
  const bad = ['https://evil.example/quote/?r=mow.X.5000.1w.1.1&src=followup', '/quote/?r=mow.X.5000.1w.1.1&em=a@b.co&src=followup', '/quote/?r=mow.X.5000.1w.1.1&src=followup&x=1', '/quote/?r=<b>.X.1.1w.1.1&src=followup', 'javascript:alert(1)//quote/?r=mow.X.5000.1w.1.1&src=followup'];
  ok('OC-06 foreign, extended or malformed links are refused by the shared pattern', bad.every(x => !RE.test(x)), bad.filter(x => RE.test(x))); }
{ // OC-07 each message only to its own address; no generic fallback; offers tied to the address they were ticked beside
  const base = (ref, over) => Object.assign({ kind: 'partial', ref, seq: 1, postal: 'V9P 2M9', text: 'x', elapsedMs: 9000 }, over);
  await post(base('OCQ-261218-OC71', { reminder: true, reminderEmail: 'r@example.com', wantsCopy: false }));
  const a = filed('OCQ-261218-OC71');
  ok('OC-07 a reminder alone files no copy', a.reminder === true && a.reminderEmail === 'r@example.com' && a.wantsCopy === false && !a.copyEmail && !a.email, a);
  await post(base('OCQ-261218-OC72', { wantsCopy: true, copyEmail: 'c@example.com', reminder: true, reminderEmail: 'r2@example.com' }));
  const b = filed('OCQ-261218-OC72');
  ok('OC-07 copy and reminder at separate addresses stay separate', b.copyEmail === 'c@example.com' && b.reminderEmail === 'r2@example.com' && !b.email, b);
  const lg = await post(base('OCQ-261218-OC73', { wantsCopy: true, reminder: true, email: 'old@example.com' }));
  const c = filed('OCQ-261218-OC73');
  ok('OC-07 an older record with one generic email is held: no copy, no reminder', lg.status === 200 && c.wantsCopy === false && c.reminder === false && !c.copyEmail && !c.reminderEmail && /held|older page/.test(c.held || '') && c.heldEmail === 'old@example.com', c);
  const x = await post(base('OCQ-261218-OC74', { wantsCopy: true, email: 'old@example.com', copyEmail: '' }));
  ok('OC-07 a copy asked for with an empty copy address is refused, never filled from email', x.status === 400 && ![...store.keys()].some(k => k.endsWith('OCQ-261218-OC74.json')), x.status);
  await post(base('OCQ-261218-OC75', { wantsCopy: true, copyEmail: 'c@example.com', marketing: true, marketingEmail: 'm@example.com' }));
  await post(base('OCQ-261218-OC76', { wantsCopy: true, copyEmail: 'c@example.com', marketing: true }));
  ok('OC-07 offers are filed with their own address, and held without one', filed('OCQ-261218-OC75').marketing === true && filed('OCQ-261218-OC75').marketingEmail === 'm@example.com'
    && filed('OCQ-261218-OC76').marketing === false && /without a confirmed address/.test(filed('OCQ-261218-OC76').marketingHeld || ''), [filed('OCQ-261218-OC75'), filed('OCQ-261218-OC76')]);
  const q1 = await send(payload([pageLine('aerate', 'X', 5000, F0)], { marketing: true, marketingEmail: 't@example.com' }));
  const q2 = await send(payload([pageLine('aerate', 'X', 5000, F0)], { marketing: true }));
  ok('OC-07 a sent request keeps offers with their address; an older page without one is held', q1.rec.marketing === true && q1.rec.marketingEmail === 't@example.com' && q2.rec.marketing === false && !!q2.rec.marketingHeld, [q1.rec.marketing, q2.rec.marketing, q2.rec.marketingHeld]);
  // withdrawal protections unchanged
  const w = await post(base('OCQ-261218-OC72', { seq: 2, wantsCopy: false, reminder: false }));
  ok('OC-07 a later withdrawal still clears both addresses', w.status === 200 && filed('OCQ-261218-OC72').withdrawn === true && !filed('OCQ-261218-OC72').copyEmail && !filed('OCQ-261218-OC72').reminderEmail, filed('OCQ-261218-OC72')); }
{ // OC-08 a visit a yearly plan includes travels as "included", never charged, and only when the plan really includes it
  const plan = t => pageLine('irrcare', t, 6, F0), inc = id => ({ id, kind: 'included', name: id, tier: '', q: 6, unit: 'zones', per: 'once', t: 'X', includedIn: 'irrcare' });
  const a = await send(payload([plan('S'), inc('tuneup')]));
  ok('OC-08 Signature plan + tune-up: the tune-up is filed as included, no price, the request checks out', a.rec.priceCheck === 'ok' && a.rec.lines[1].kind === 'included' && a.rec.lines[1].includedIn === 'irrcare' && a.rec.lines[1].price == null && a.rec.billing?.oneTime?.yearly === plan('S').price, [a.rec.priceCheck, a.rec.lines[1], a.rec.billing]);
  const b = await send(payload([plan('F'), inc('tuneup')]));
  ok('OC-08 Foundation does not include the tune-up: a line marked included is flagged', /tuneup: shown as included, but no plan/.test(b.rec.priceCheck) && b.rec.lines[1].includedIn === null, b.rec.priceCheck);
  const c = await send(payload([plan('F'), pageLine('tuneup', 'X', 6, F0)]));
  ok('OC-08 Foundation plan + a separate tune-up: both priced', c.rec.priceCheck === 'ok' && c.rec.lines[1].kind === 'priced' && c.rec.lines[1].price > 0, [c.rec.priceCheck, c.rec.lines[1]]);
  // A plan priced from photos includes the same visits as a locally priced one.
  for (const t of ['F', 'S', 'P']) for (const id of ['startup', 'winterize', 'tuneup']) {
    const p = { ...plan(t), kind: 'quickCheck' };
    const valid = t !== 'F' || id !== 'tuneup';
    const where = { local: false, contact: { nm: 'QA', ad: '1 Example Way', pc: 'V9K 1A1', em: 'qa@example.invalid' } };
    const { rec } = await send(payload([inc(id), p], where));
    const good = valid ? rec?.priceCheck === 'ok' && rec.lines[0].includedIn === 'irrcare' &&
      rec.lines[0].price == null && !rec.totals.oneTime : /^MISMATCH/.test(rec?.priceCheck || '');
    ok('OC-08 photo plan ' + t + ' checks coverage of ' + id, good, rec?.priceCheck);
  }
  ok('OC-08 the follow-up link keeps the included visit', /tuneup\.X\.6\./.test(a.rec.resume || ''), a.rec.resume); }
{ // OC-17 strata/commercial: a service, "Not sure yet" or a description is required; uncertain locations are flagged, not promised
  const cq = (ref, prop, over = {}) => Object.assign({ kind: 'commercial', ref, contact: { nm: 'Pat Manager', org: 'Strata Plan VIS7', ph: '250 555 0100', em: '' }, property: prop, wants: ['Regular grounds maintenance'], elapsedMs: 60000, ts: 'valid-commercial', botcheck: '' }, over);
  const j = async r => [r.status, await r.json()];
  const [s1, b1] = await j(await post(cq('OCQ-261218-K001', { ad: 'Vancouver', pc: 'V6B 1A1' })));
  const r1 = filed('OCQ-261218-K001');
  ok('OC-17 "Vancouver", V6B: filed, outside the area, no site walk promised, address to verify', s1 === 200 && b1.inArea === false && r1.verify.some(x => /outside our service area/.test(x)) && r1.verify.some(x => /street number/.test(x)) && /^\[VERIFY\]/.test(r1.subject), [b1, r1.verify, r1.subject]);
  const [s2, b2] = await j(await post(cq('OCQ-261218-K002', { ad: '100 Beach Rd, Parksville', pc: '' })));
  ok('OC-17 no postal code: location to confirm, no promise', s2 === 200 && b2.inArea === false && filed('OCQ-261218-K002').verify.some(x => /no postal code/.test(x)), [b2, filed('OCQ-261218-K002').verify]);
  const [s3, b3] = await j(await post(cq('OCQ-261218-K003', { ad: 'Unit 4, 100 Beach Rd', pc: 'V9P 2M9' })));
  ok('OC-17 V9P with a street number (apartment too): in the area, nothing to verify', s3 === 200 && b3.inArea === true && filed('OCQ-261218-K003').verify.length === 0, [b3, filed('OCQ-261218-K003').verify]);
  const [s4, b4] = await j(await post(cq('OCQ-261218-K004', { ad: '1 Beach Rd', pc: 'V9K 1A1' }, { wants: [], notes: '' })));
  ok('OC-17 no service and no description: refused with a clear reason', s4 === 400 && b4.error === 'missing scope', [s4, b4]);
  const [s5] = await j(await post(cq('OCQ-261218-K005', { ad: 'Rural lot past the gravel pit, Errington', pc: 'V0R 1V0' }, { wants: [], notes: 'Acreage, mowing and brush' })));
  ok('OC-17 a described rural site with no number is accepted and flagged to verify', s5 === 200 && filed('OCQ-261218-K005').verify.length > 0, filed('OCQ-261218-K005').verify);
  const [s6] = await j(await post(cq('OCQ-261218-K006', { ad: '9 Beach Rd', pc: 'V9K 1A1' }, { wants: ['Not sure yet'] })));
  ok('OC-17 "Not sure yet" counts as a service', s6 === 200 && filed('OCQ-261218-K006').wants[0] === 'Not sure yet', filed('OCQ-261218-K006').wants); }
// PAY-V65: actual filing handler, native-estimate receipt hint and pricing-only safety.
{
  const request = (freq='1w', first=false, timing='As soon as possible') => {
    const p = payload([pageLine('mow', 'X', 5000, F0, { first, freq })]);
    p.contact.wh = timing; return p;
  };
  const hint = r => r.body.onboarding === 'native-estimate-review';
  delete env.NATIVE_ESTIMATE_HANDOFF;
  let p = request(), r = await send(p);
  ok('PAY-V65 feature defaults off; lead retained', r.status===200 && r.rec.priceCheck==='ok' && !hint(r));
  env.NATIVE_ESTIMATE_HANDOFF = 'true';
  for (const freq of ['1w','2w']) for (const first of [false,true]) {
    p = request(freq,first); r = await send(p);
    ok(`PAY-V65 real filed ${freq} first=${first} without a verified card cannot signal a handoff`, r.status===200 && !hint(r) && r.rec.paidWorkHold?.status==='card_required' && !r.rec.paidWorkHold.dispatchAllowed && r.rec.lines[0].freq===freq && r.rec.priceCheck==='ok',r.body);
    ok(`PAY-V65 ${freq} first=${first}: no new visit or payment or altered pricing`, !r.rec.visit && !r.rec.payment && r.rec.billing.perVisit.subtotal===r.rec.lines[0].price && r.rec.billing.firstVisitExtra.subtotal===(r.rec.lines[0].firstCutExtra||0));
    const before = puts, dup=await send(p);
    ok(`PAY-V65 ${freq} first=${first}: retry keeps original lead, no new onboarding hint`, dup.status===200 && !hint(dup) && puts===before);
  }
  for(const [label,mutate] of [
    ['pricing only',p=>p.contact.wh='Just getting prices for now'],
    ['unspecified timing',p=>p.contact.wh=''],
    ['unverified bot',p=>p.ts='invalid'],
    ['wrong price +1 cent',p=>p.lines[0].price=Math.round((p.lines[0].price+.01)*100)/100],
    ['wrong price -1 cent',p=>p.lines[0].price=Math.round((p.lines[0].price-.01)*100)/100],
    ['stale price list',p=>p.priceList='old'],
    ['mixed basket',p=>{p.lines.push({id:'patio',kind:'siteVisit',name:'Patio',tier:'Signature',q:300,unit:'sq ft',per:'once',t:'S'});p.book=['patio'];}],
    ['email absent',p=>p.contact.em=''],
    ['outside V9P',p=>{p.contact.pc='V9K 1A1';p.local=false;}]
  ]) {
    p=request();mutate(p);r=await send(p);
    ok('PAY-V65 '+label+': held from native receipt, enquiry retained',r.status===200&&!hint(r)&&!!r.rec,r.body);
  }
  const before=JSON.stringify(store.get('leads/slots.json'));
  const w=OCQ.visitWindows(P)[0];
  p=payload([{id:'patio',kind:'siteVisit',name:'Patio',tier:'Signature',q:300,unit:'sq ft',per:'once',t:'S'}],{book:['patio'],visit:{date:w.date,part:w.part}});
  p.contact.wh='Just getting prices for now';r=await send(p);
  ok('PAY-V65 pricing-only direct POST with a conflicting site visit is saved without holding a slot',r.status===200&&!r.rec.visit&&!hint(r)&&JSON.stringify(store.get('leads/slots.json'))===before,r.body);
  ok('A price enquiry cannot start setup or impose a payment policy',!r.rec.paymentPolicy&&!r.rec.cardSetup);
  ok('PAY-V65 requested project scope preserved',r.rec.lines[0].id==='patio'&&r.rec.lines[0].kind==='siteVisit');
  delete env.NATIVE_ESTIMATE_HANDOFF;
}

{
  const visit = {id:'drainage',kind:'siteVisit',q:null};
  const mow = pageLine('mow','X',5000,F0,{first:false,freq:'1w'});
  // Isolate this case from earlier tests which intentionally filled the calendar.
  store.delete('leads/slots.json');
  const w = OCQ.visitWindows(P).at(-1);
  const p = payload([mow,visit],{book:['drainage'],visit:{date:w.date,part:w.part},paymentPolicy:{requiredAt:'never'}});
  const r = await send(p);
  ok('Mowing + free assessment filed together with the original reference, without early setup',
    r.status===200 && r.body.ref===p.ref && !!r.rec.visit && r.rec.paidWorkHold?.status==='card_required' && !r.rec.paidWorkHold.dispatchAllowed && r.rec.lines.length===2 && r.rec.priceCheck==='ok' && !r.rec.cardSetup && !r.body.cardSetup,r.body);
  ok('Server requires card at acceptance for paid work only, regardless of browser input',
    r.rec.paymentPolicy?.method==='card' && r.rec.paymentPolicy.requiredAt==='homeworks-paid-estimate-acceptance' &&
    r.rec.paymentPolicy.requiredForFreeVisit===false && r.rec.paymentPolicy.verifyBeforePaidWork===true);
  const fabricated=payload([{id:'mow',kind:'siteVisit',q:5000}],{book:['mow'],visit:{date:w.date,part:w.part}});
  const fakeResult=await send(fabricated);
  ok('An instant service cannot claim an assessment window by changing the browser line type',!fakeResult.rec.visit&&!fakeResult.body.visitHeld);
  const second=await send(p);
  ok('Retry uses the same reference and does not text again',second.body.ref===p.ref && second.body.text==='skipped');
  const assessment = await send(payload([visit],{book:['drainage'],paymentPolicy:{requiredAt:'siteVisit'}}));
  ok('Free assessment alone never requires a card',!assessment.rec.paymentPolicy && !assessment.rec.cardSetup);
  const photos=await send(payload([{id:'hedge',kind:'quickCheck',q:60}],{check:['hedge']}));
  ok('Photo review waits until acceptance for a card',photos.rec.paymentPolicy?.verifyBeforePaidWork===true&&!photos.rec.cardSetup);
}
// OC-PRICING-AUDIT (2026-12-28): preserve the lead, never misrepresent a rounded example, and enforce postal routing.
{
  const line = (id, q, over={}) => Object.assign({id,kind:'quickCheck',q,price:null,parts:[]},over);
  const f = await send(payload([line('edging',40,{pref:'Foundation',range:[140,420]})],{check:['edging']}));
  ok('40 ft natural recut: legacy below-minimum example flagged and stripped',f.status===200&&/^MISMATCH/.test(f.rec.priceCheck)&&!f.rec.lines[0].range&&f.rec.lines[0].price===null);
  const s = await send(payload([line('edging',40,{pref:'Signature'})],{check:['edging']}));
  ok('40 ft flexible installation: no unsupported budget, no firm price',s.status===200&&s.rec.priceCheck==='ok'&&!s.rec.lines[0].range&&s.rec.lines[0].price===null);
  const p = await send(payload([line('edging',40,{pref:'Premier',range:[420,420]})],{check:['edging']}));
  ok('Premier does not borrow Signature price, legacy amount held',p.status===200&&/^MISMATCH/.test(p.rec.priceCheck)&&!p.rec.lines[0].range&&p.rec.lines[0].price===null);
  const x = await send(payload([line('edging',55,{pref:'Signature',range:[140,420]})],{check:['edging']}));
  ok('custom edging length cannot borrow size preset price',x.status===200&&/^MISMATCH/.test(x.rec.priceCheck)&&!x.rec.lines[0].range);
  const c = await send(payload([line('cleanup',20000,{kind:'siteVisit',range:[950,1450]})],{book:['cleanup']}));
  ok('oversized cleanup cannot use smaller published area example',c.status===200&&/^MISMATCH/.test(c.rec.priceCheck)&&!c.rec.lines[0].range);
  const t = await send(payload([line('patio',300,{kind:'siteVisit',startsAt:1})],{book:['patio'],priceList:'old'}));
  ok('site-visit-only record still rejects stale release and altered historical project figure',t.status===200&&/page used price list old/.test(t.rec.priceCheck)&&/project example differs/.test(t.rec.priceCheck));
  for(const o of P.offerings) {
    const q=P.sizes[o.size].presets[0][1],w=OCQ.visitWindows(P)[0];
    const r=await send(payload([line(o.id,q,{kind:'priced',price:1,range:[1,10],startsAt:1})],{local:true,contact:{nm:'Synthetic QA',ph:'250 555 0100',em:'qa@example.com',ad:'1 Test Rd',pc:'V6B 1A1'},book:[o.id],check:[o.id],visit:{date:w.date,part:w.part}}));
    ok('outside coverage is enquiry only: '+o.id,r.status===200&&r.rec.lines[0].kind==='outside'&&r.rec.lines[0].price===null&&!r.rec.lines[0].range&&!r.rec.lines[0].startsAt&&!r.rec.visit&&!r.rec.paymentPolicy&&!r.rec.cardSetup&&!r.rec.freeVisit&&r.rec.siteVisit.length===0&&r.rec.quickCheck.length===0&&r.rec.outsideArea.includes(o.id)&&/SERVICE AREA REVIEW/.test(r.rec.text));
  }
  const a=await send(payload([line('patio',300,{kind:'siteVisit'})],{local:false,contact:{nm:'Synthetic QA',ph:'250 555 0100',pc:'V0R 2H0'},book:['patio']}));
  ok('exact configured Lantzville exception retains project review',a.status===200&&a.rec.lines[0].kind==='siteVisit'&&a.rec.freeVisit===true);
  for(const pc of ['V0R 1V0','V0R 1M0']) {
    const e=await send(payload([line('patio',300,{kind:'siteVisit'}),line('mow',5000,{kind:'quickCheck',price:null})],{local:false,contact:{nm:'Synthetic QA',ph:'250 555 0100',pc},book:['patio'],check:['mow']}));
    ok('Errington and Coombs: free site visit, maintenance from photos '+pc,e.status===200&&e.rec.lines[0].kind==='siteVisit'&&e.rec.lines[1].kind==='quickCheck'&&e.rec.freeVisit===true&&!e.rec.outsideArea.length);
  }
  const go=await send(Object.assign(payload([line('mow',5000,{kind:'priced',price:79,freq:'1w',first:false,per:'visit',times:1})],{local:true}),{serviceRequested:true}));
  ok('a no-card service request is named as one for the office',go.rec.serviceRequested===true&&/SERVICE REQUESTED, no card yet/.test(go.rec.text)&&go.rec.paidWorkHold?.status==='card_required',{t:go.rec.text,s:go.rec.serviceRequested,h:go.rec.paidWorkHold,l:go.rec.lines});
  const tofino=await send(payload([line('patio',300,{kind:'siteVisit'})],{local:false,contact:{nm:'Synthetic QA',ph:'250 555 0100',pc:'V0R 2Z0'},book:['patio']}));
  ok('the rest of V0R stays a coverage enquiry',tofino.rec.lines[0].kind==='outside'&&!tofino.rec.freeVisit);
  for(const id of ['mow','aerate','fert']) {
    const big=await send(payload([line(id,20001,{kind:'priced',price:1})],{local:true}));
    ok('over 20,000 sq ft is never an instant price: '+id,big.rec.lines[0].kind==='quickCheck'&&big.rec.lines[0].price===null&&big.rec.quickCheck.includes(id)&&new RegExp(id+': large lawn requires review').test(big.rec.priceCheck));
    const edge=await send(payload([line(id,20000,{kind:'priced',price:1})],{local:true}));
    ok('20,000 sq ft is still priced: '+id,edge.rec.lines[0].kind==='priced'&&edge.rec.lines[0].price>1);
  }
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);

