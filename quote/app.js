/* Outside Concepts — website instant quote. Maintenance services are priced by the field estimator's own engine on
   prices.json (built from estimating master v7): list price plus GST, nothing added. Cleanups, projects and installs are
   shown without a price and booked as a site visit (free while online.assessFree is on). Sizes are picked from picture cards
   (sizes.<size>.look in offerings.json), with the exact figure one tap away. */
'use strict';
// Optional fallback: a Web3Forms access key sends requests to the office inbox when /api/quote isn't available.
const WEB3FORMS_KEY = '';
// On Cloudflare Pages (quote.outsideconcepts.ca / *.pages.dev) requests go to /api/quote, which files them for the office.
const API = /\.github\.io$/.test(location.hostname) ? '' : '/api/quote';
const T0 = Date.now();
const OFFICE = 'office@outsideconcepts.ca', PHONE = '(778) 909-1136', TEL = '+17789091136';
// postal code area (first three characters). Served = in our regular area; others we confirm.
const AREAS = { V9P: ['Parksville, Nanoose Bay and Fairwinds', true], V9K: ['Qualicum Beach', true], V9T: ['North Nanaimo and Lantzville', true], V9V: ['North Nanaimo and Lantzville', true],
  V9R: ['Nanaimo', true], V9S: ['Nanaimo', true], V9X: ['South Nanaimo and Cedar', true], V0R: ['Errington, Coombs, Lantzville and rural areas', false] };
const PC_RE = /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]) ?(\d[ABCEGHJ-NPRSTV-Z]\d)$/;
const EM_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

let P = null, E = null;
const newRef = () => 'OCQ-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
const S = { c: {}, sel: [], pc: '', em: '', mk: false, f: { condition: 'normal', slope: 'flat', access: 'direct', ground: 'normal' }, sent: null, ref: newRef(), partials: 0, partialKey: '', visit: null, slots: null, slotsBusy: false, vid: 'V' + (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 10), back: false, returning: false, projOpen: null, exact: {} };
const $ = q => document.querySelector(q);
const KEEP = 'ocq-draft-1', KEEP_PC = 'ocq-postal-1';
// The quote page uses no offline worker. If this browser picked one up from the estimator on the same address, remove it and
// its saved pages so customers never see an old copy. (Not on GitHub Pages, where the estimator's own worker must stay.)
try { if (!/github\.io$/.test(location.hostname) && 'serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(rs => { if (!rs.length) return; rs.forEach(r => r.unregister()); if (window.caches) caches.keys().then(ks => ks.forEach(k => caches.delete(k))); }).catch(() => {}); } catch (x) { /* nothing to remove */ }
function keep() { try { if (S.sent) sessionStorage.removeItem(KEEP); else sessionStorage.setItem(KEEP, JSON.stringify({ at: Date.now(), sel: S.sel, pc: S.pc, f: S.f, em: S.em, mk: S.mk, c: S.c, ref: S.ref, vid: S.vid, visit: S.visit })); } catch (x) { /* private mode: nothing kept */ }
  // the postal code alone is remembered on this device, so a follow-up link or a later visit opens straight to prices
  try { const pc = P && pcNorm(S.pc); if (pc) localStorage.setItem(KEEP_PC, pc); } catch (x) { /* nothing kept */ } }
function restore() {
  try { const d = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); if (!d || Date.now() - d.at > 12 * 3600e3) return false;
    const sel = (Array.isArray(d.sel) ? d.sel : []).filter(x => x && off(x.id)).map(x => { const o = off(x.id), pre = P.sizes[o.size].presets, q = Math.max(1, Math.min(LIMIT[o.m] || 100000, Math.round(+x.q) || pre[0][1]));
      return { id: o.id, tier: o.tiers ? (o.tiers[x.tier] ? x.tier : Object.keys(o.tiers)[0]) : 'X', q, preset: pre.findIndex(p => p[1] === q), first: x.first !== false, freq: x.freq === '2w' ? '2w' : '1w', times: x.times === 2 ? 2 : 1 }; });
    S.sel = sel; S.pc = typeof d.pc === 'string' ? d.pc.slice(0, 10) : ''; S.em = typeof d.em === 'string' ? d.em.slice(0, 160) : ''; S.mk = d.mk === true;
    Object.keys(S.f).forEach(k => { if (d.f && P.factors[k] && Object.prototype.hasOwnProperty.call(P.factors[k], d.f[k])) S.f[k] = d.f[k]; });
    if (d.c && typeof d.c === 'object') ['nm', 'ph', 'em', 'ad', 'wh', 'hr', 'nt', 'pc2'].forEach(k => { if (typeof d.c[k] === 'string') S.c[k] = d.c[k].slice(0, 1500); });
    if (/^OCQ-\d{6}-[A-Z0-9]{4}$/.test(d.ref || '')) S.ref = d.ref;
    if (/^V[a-z0-9]{10}$/.test(d.vid || '')) S.vid = d.vid;
    if (d.visit && /^\d{4}-\d{2}-\d{2}$/.test(d.visit.date || '') && /^[a-z]{2}$/.test(d.visit.part || '')) S.visit = { date: d.visit.date, part: d.visit.part };
    return true; } catch (x) { return false; }
}
// a follow-up email links back to the same quote: ?r=<service.level.size.frequency.visits.firstcut>~…&f=<site answers>
// (choices only, nothing personal). Applied once, then removed from the address so a reload keeps later edits.
function fromLink(r, f) {
  const sel = [];
  String(r).split('~').slice(0, 20).forEach(tok => { const [id, t, q, fr, tm, fi] = tok.split('.'), o = off(id); if (!o || sel.some(x => x.id === id)) return;
    const pre = P.sizes[o.size].presets, qq = Math.max(1, Math.min(LIMIT[o.m] || 100000, Math.round(+q) || pre[0][1]));
    sel.push({ id, tier: o.tiers ? (o.tiers[t] ? t : o.tiers.S ? 'S' : Object.keys(o.tiers)[0]) : 'X', q: qq, preset: pre.findIndex(x => x[1] === qq), first: fi !== '0', freq: fr === '2w' ? '2w' : '1w', times: tm === '2' ? 2 : 1 }); });
  if (!sel.length) return false;
  S.sel = sel; const fv = String(f || '').split('.');
  ['condition', 'slope', 'access', 'ground'].forEach((k, i) => { if (P.factors[k] && Object.prototype.hasOwnProperty.call(P.factors[k], fv[i])) S.f[k] = fv[i]; });
  S.back = true;
  try { const u = new URL(location.href); u.searchParams.delete('r'); u.searchParams.delete('f'); history.replaceState(null, '', u.pathname + u.search); } catch (x) { /* address left as is */ }
  return true;
}
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + (+n || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => '$' + Math.round(+n || 0).toLocaleString('en-CA');
const num = n => (+n || 0).toLocaleString('en-CA');
// "1 tree", "2 trees": count units drop their s for one (sq ft and ft are unchanged)
const unitOf = (z, q) => +q === 1 ? String(z.unit).replace(/s$/, '') : z.unit;
const params = new URLSearchParams(location.search);
const track = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'src', 'gclid'].forEach(k => { if (params.get(k)) track[k] = params.get(k).slice(0, 80); });
// "How did you hear about us?": the choices, and the one a campaign code on the link (?src=hanger-nb, ?src=mail-qb …) stands for
const HEARD = ['Google search', 'A neighbour or friend', 'Door hanger', 'Mail flyer', 'Saw your truck or a job sign', 'Facebook', 'Other'];
const heardFrom = () => { const c = String(track.src || track.utm_source || '').toLowerCase();
  return /^(hanger|door)/.test(c) ? HEARD[2] : /^(mail|flyer|postcard)/.test(c) ? HEARD[3] : /^(google|gbp|lsa|g$)/.test(c) || track.gclid ? HEARD[0] : /^(fb|facebook|meta)/.test(c) ? HEARD[5] : /^(ref|neighbo)/.test(c) ? HEARD[1] : /^(sign|truck)/.test(c) ? HEARD[4] : ''; };
const off = id => P.offerings.find(o => o.id === id);
const LIMIT = { area: 100000, len: 5000, count: 200, zones: 60 };
const pcNorm = v => { const m = String(v || '').toUpperCase().replace(/[\s-]+/g, '').match(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/); return m && PC_RE.test(m[1] + ' ' + m[2]) ? m[1] + ' ' + m[2] : ''; };
const AREA_CODES = { 'V0R 2H0': ['Lantzville', true] };
const areaOf = pc => { const x = AREA_CODES[pc] || AREAS[pc.slice(0, 3)]; return x ? { name: x[0], served: x[1] } : { name: '', served: false }; };
const fee = () => money0(P.assessFee || 45);
// a site-visit service (photo-quoted services are priced from photos instead, even where they used to be booked)
const isBook = o => !!o.book && !o.photo;
const PHOTOS = () => (P.online && P.online.photos) || { text: 'Text 3–4 photos to ' + PHONE + ' and we send your price within one business day.' };
// instant prices only in the local area; elsewhere maintenance is priced after a quick check (photos or a visit)
const LOCAL = () => (P.online && P.online.localFSA) || ['V9P'];
const LOCAL_NAME = () => (P.online && P.online.localName) || 'Parksville and Nanoose Bay';
function mode() { const pc = pcNorm(S.pc); return !pc ? 'unknown' : LOCAL().includes(pc.slice(0, 3)) ? 'local' : 'far'; }
const ON = () => P.online || {};
// project area (Nanaimo to Qualicum Beach); unknown postal code = not decided yet
const projOK = () => { const pc = pcNorm(S.pc); return !pc || (ON().projectFSA || []).includes(pc.slice(0, 3)) || (ON().projectCodes || []).includes(pc); };
// site visit: free everywhere we take projects while online.assessFree is on (growth year, Derek 2026-12-11).
// Switch it off in ops/quote/offerings.json to go back to: free in the local area, the assessFee credited elsewhere.
const freeVisit = () => !!ON().assessFree || (mode() === 'local' && !!ON().assessFreeLocal);
const freeHere = () => mode() === 'local' ? 'In your area the site visit is free.' : 'The site visit is free.';
// one line on how site-visit services are priced, for the lists that mix them with priced services
const visitWhy = () => !projOK() ? 'we let you know whether we can get to you' : freeVisit() ? (mode() === 'local' ? 'the visit is free in your area' : 'the visit is free') : `${fee()} assessment, credited to your work`;
const visitShort = () => freeVisit() ? 'Free site visit' : fee() + ' assessment, credited';
const visitLong = () => freeVisit() ? 'a free site visit' : `a ${fee()} assessment, credited to your project`;
const springOn = () => ON().spring && new Date().toISOString().slice(0, 10) < ON().spring.until;
function proof(cls) {
  const pr = ON().proof; if (!pr) return '';
  const g = pr.google, bits = [];
  if (g && g.rating && g.count) bits.push(`<a href="${esc(g.url)}" target="_blank" rel="noopener"><span class="st" aria-hidden="true">★</span> ${esc(g.rating)} on Google <span class="muted">(${esc(g.count)} reviews)</span></a>`);
  (pr.items || []).forEach(t => bits.push(`<span>${esc(t)}</span>`));
  return bits.length ? `<div class="proof${cls ? ' ' + cls : ''}">${bits.join('')}</div>` : '';
}
// ---- site-visit windows: the owner's estimating days, a few weeks ahead; the server knows how many spots are left
const DAYNAME = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
function loadSlots() {
  if (S.slotsBusy) return; S.slotsBusy = true;
  const local = () => OCQ.visitWindows(P).map(w => ({ date: w.date, part: w.part, left: null }));
  const done = list => { S.slots = list; S.slotsBusy = false; if (S.visit && !list.some(w => w.date === S.visit.date && w.part === S.visit.part && w.left !== 0)) S.visit = null; if (!S.sent) render(); };
  if (!API) { setTimeout(() => done(local()), 0); return; }
  fetch(API + '?slots=1').then(r => r.json()).then(j => done(j && j.ok && Array.isArray(j.slots) ? j.slots : local())).catch(() => done(local()));
}
function visitPicker() {
  const V = ON().visits; if (!V) return '';
  if (!S.slots) { loadSlots(); return `<div class="visit"><span class="l">Pick a time for your site visit</span><p class="help">Loading available times…</p></div>`; }
  if (!S.slots.length) return '';
  const days = []; S.slots.forEach(w => { let d = days.find(x => x.date === w.date); if (!d) days.push(d = { date: w.date, w: [] }); d.w.push(w); });
  const on = w => !!S.visit && S.visit.date === w.date && S.visit.part === w.part;
  return `<div class="visit" id="visit"><span class="l">Pick a time for your site visit <span class="muted small">(optional)</span></span>
    <p class="help">We do site visits ${V.days.map(d => DAYNAME[d]).join(' and ')}. Choose a window and we’ll confirm your exact arrival time.</p>
    <div role="group" aria-label="Site visit time">${days.map(d => `<div class="vday"><b>${esc(OCQ.visitLabel(P, d.date, d.w[0].part).split(', ').slice(0, 2).join(', '))}</b><div class="vw">${d.w.map(w => { const win = V.windows.find(x => x.id === w.part), full = w.left === 0;
      return `<button type="button" class="vbtn" data-visit="${w.date}|${w.part}" aria-pressed="${on(w)}"${full ? ' disabled' : ''}><span>${esc(win.name[0].toUpperCase() + win.name.slice(1))}</span><small>${esc(win.hours)}</small><i>${full ? 'Full' : w.left == null ? '' : w.left === 1 ? '1 spot left' : w.left + ' spots left'}</i></button>`; }).join('')}</div></div>`).join('')}
    <button type="button" class="vbtn none" data-visit="" aria-pressed="${!S.visit}">No preference: contact me to arrange a time</button></div></div>`;
}
const SEASON = () => ON().season || { label: 'the growing season', visits: { '1w': 32, '2w': 16 } };

// a photo that fails to load is removed (no inline handlers: the page runs under a strict content policy)
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG') t.remove(); }, true);
fetch('prices.json?v=' + Date.now().toString().slice(0, 7)).then(r => r.json()).then(d => {
  P = d; E = OCE.Engine(P); tsInit();
  // a link that names services starts fresh; otherwise pick up where this tab left off
  const linked = (params.get('s') || '').split(',').map(s => s.trim()).filter(off);
  if (params.get('r') && fromLink(params.get('r'), params.get('f'))) { /* quote reopened from a follow-up link */ }
  else if (linked.length) { linked.forEach(id => add(id, false)); S.view = 'linked'; } else restore();
  const pc = pcNorm(params.get('pc')); if (pc) S.pc = pc;
  if (!S.pc) { try { const kpc = pcNorm(localStorage.getItem(KEEP_PC)); if (kpc) { S.pc = kpc; S.returning = true; } } catch (x) { /* nothing kept */ } }
  render();
}).catch(() => { $('#app').innerHTML = `<div class="note">Prices didn't load. Please call <a href="tel:${TEL}">${PHONE}</a> or email <a href="mailto:${OFFICE}">${OFFICE}</a>.</div>`; });

function add(id, scroll, times) {
  if (S.sel.some(s => s.id === id)) { if (times) S.sel.find(s => s.id === id).times = times; return; }
  const o = off(id), pre = P.sizes[o.size].presets, di = Math.min(o.firstPreset ? 0 : 1, pre.length - 1);  // most services start on the middle size; tree work starts at one tree
  S.sel.push({ id, tier: o.tiers ? (o.tiers.S ? 'S' : Object.keys(o.tiers)[0]) : 'X', q: pre[di][1], preset: di, first: true, freq: '1w', times: times || 1 });
  if (scroll) setTimeout(() => { const el = document.getElementById('c-' + id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 30);
}
// Homeworks' newer image host resizes on request: smaller files on phones
const sized = (u, w) => /^https:\/\/files\.copilotcrm\.com\//.test(u || '') ? u.split('?')[0] + '?width=' + w + '&format=auto' : u;
const FROM = {};
function fromPrice(o) {
  if (o.photo) return 'Priced from photos';
  if (o.book) return freeVisit() && projOK() ? 'Free site visit' : 'Book a site visit';
  if (FROM[o.id] == null) {
    const q = P.sizes[o.size].presets[0][1], t = o.tiers ? (o.tiers.F ? 'F' : Object.keys(o.tiers)[0]) : 'X';
    let v = OCQ.line(E, o, t, q, {}).sell;
    if (o.per !== 'visit' && P.online && P.online.jobMin && P.job_min) v = Math.max(v, P.job_min);
    FROM[o.id] = 'from ' + money0(v) + (o.per === 'visit' ? '/visit' : o.per === 'year' ? '/year' : '');
  }
  return mode() === 'far' ? 'Priced from photos' : FROM[o.id];
}
function lines() { const far = mode() === 'far'; return S.sel.map(s => { const o = off(s.id); const l = OCQ.line(E, o, s.tier, s.q, S.f, { first: s.first, freq: s.freq, times: s.times }); l.o = o; l.s = s; if (far && !isBook(o)) l.check = true; if (isBook(o) && !projOK()) l.outside = true; return l; }); }
function factorsNeeded() { const k = new Set(); if (mode() !== 'far') S.sel.forEach(s => { const o = off(s.id); if (!o.book && !o.photo) (o.factors || []).forEach(x => k.add(x)); }); return ['condition', 'slope', 'ground', 'access'].filter(x => k.has(x)); }
const onlyBook = () => S.sel.length && S.sel.every(s => isBook(off(s.id)));
const anyCheck = () => S.sel.some(s => off(s.id).photo || (mode() === 'far' && !isBook(off(s.id))));
const anyBook = () => S.sel.some(s => isBook(off(s.id)));

const listOf = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const FOCUS_KEYS = ['need', 'save', 'tog', 'rm', 'f', 'v', 'pre', 'i', 'tier', 't', 'q', 'first', 'freq', 'times', 'pkg', 'exact'];
function focusSel() {
  const a = document.activeElement; if (!a || !a.dataset || !$('#app').contains(a)) return a && a.id ? '#' + a.id : null;
  const k = FOCUS_KEYS.filter(x => a.dataset[x] != null).map(x => `[data-${x}="${CSS.escape(a.dataset[x])}"]`).join('');
  return k || (a.id ? '#' + a.id : null);
}
function render() {
  const fsel = focusSel(); renderInner(); keep();
  if (fsel) { const el = document.querySelector(fsel); if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (el.id === 'pc') el.setSelectionRange(el.value.length, el.value.length); } }
}
function tile(o) {
  return `<button class="tile${isBook(o) ? ' bk' : ''}" data-tog="${o.id}" aria-pressed="${S.sel.some(s => s.id === o.id)}">
      <span class="ph">${o.img ? `<img src="${esc(sized(o.img, 480))}" alt="" loading="lazy" decoding="async" style="object-position:${esc(o.imgPos || 'center')}">` : ''}${o.realPhoto ? '<span class="ourwork">Our work</span>' : ''}<span class="ck" aria-hidden="true">✓</span></span>
      <span class="nm">${esc(o.name)}</span><span class="fr">${fromPrice(o)}</span></button>`;
}
function renderInner() {
  const L = lines(), T = OCQ.totals(P, L);
  if (S.sent) { renderSent(T); return; }
  let h = proof();
  // 1 — where (decides instant price vs quick check)
  const m = mode(), pcN = pcNorm(S.pc);
  if (S.back) h += `<div class="note back">Welcome back. ${pcN ? 'Here’s the quote you started. Change anything you like.' : 'Enter your postal code to see the quote you started.'}</div>`;
  if (springOn()) h += `<div class="spring">🌱 ${esc(ON().spring.text)}</div>`;
  h += `<h2><span class="n">1</span> Where's the property?</h2><div class="card">
    <label class="l" for="pc">Postal code</label><input class="f pcin" id="pc" autocomplete="postal-code" autocapitalize="characters" maxlength="10" placeholder="V9P 1A1" value="${esc(S.pc)}">
    <div id="area" class="help" aria-live="polite">${areaLine(pcN ? areaOf(pcN) : null, S.pc)}</div></div>`;
  // services appear once we know the area (one field; decides instant price, quick check or site visit)
  if (!pcN) { $('#app').innerHTML = h + `<p class="muted" style="margin-top:14px">${S.view === 'linked' && S.sel.length ? `Enter your postal code to continue with ${esc(listOf(S.sel.map(x => off(x.id).name)))}.` : 'Enter your postal code to see the services and prices for your area.'}</p>`; $('#bar').hidden = true; bind(); return; }
  // 2 — what they need: six problem tiles first (a short list of matching services each); "browse all" keeps the full menu
  const NEEDS = ON().needs || [];
  // 'linked' = opened from a website page that names its services: straight to those, the full list behind one button
  if (S.view === 'linked' && !S.sel.length) S.view = null;
  if (S.view == null || (S.view && S.view !== 'all' && S.view !== 'linked' && !NEEDS.some(n => n.id === S.view))) S.view = S.sel.length || !NEEDS.length ? 'all' : '';
  h += `<h2><span class="n">2</span> ${S.view === 'linked' ? (S.sel.length > 1 ? 'Your services' : 'Your service') : 'What do you need help with?'}</h2>`;
  if (m === 'far') h += `<div class="note">Outside ${esc(LOCAL_NAME())} we price maintenance from a few photos of your yard (or we stop by, no charge). Cleanups, projects and installs are priced at a ${ON().assessFree && projOK() ? 'free ' : ''}site visit.</div>`;
  if (S.view === '') {
    h += `<div class="needs">` + NEEDS.map(n => `<button class="need" data-need="${esc(n.id)}"><span class="ph">${n.img ? `<img src="${esc(sized(n.img, 480))}" alt="" decoding="async">` : ''}</span><span class="nt"><b>${esc(n.title)}</b><small>${esc(n.sub || '')}</small></span><span class="go" aria-hidden="true">›</span></button>`).join('') + `</div>`;
    h += `<p class="browse"><button class="lnk" data-need="all">Know what you want? Browse all services ›</button></p>`;
    if (!S.sel.length) { $('#app').innerHTML = h; $('#bar').hidden = true; bind(); return; }
  }
  if (S.view === 'linked') h += `<div class="linkedhd"><p>We've started your quote with <b>${esc(listOf(S.sel.map(x => off(x.id).name)))}</b>. Check the details below.</p><button class="lnk" data-need="all">+ Add another service</button></div>`;
  const need = S.view && S.view !== 'all' && S.view !== 'linked' && NEEDS.find(n => n.id === S.view);
  if (need) {
    const ids = need.ids.filter(off), pk = ON().package, inPk = pk && pk.ids.every(id => S.sel.some(s => s.id === id));
    h += `<div class="needhd"><button class="lnk" data-need="">‹ Something else</button><h3>${esc(need.title)}</h3>${need.pkg ? `<p>${esc(SEASON().label[0].toUpperCase() + SEASON().label.slice(1))}, billed per visit. Change or cancel any time with 14 days’ notice.</p>` : ''}${ids.some(id => isBook(off(id))) ? `<p>${ids.every(id => isBook(off(id))) ? 'These are' : 'Some of these are'} priced at a site visit, because every yard is different: ${visitWhy()}.${ids.some(id => off(id).photo) ? ' Smaller touch-ups are priced from photos.' : ''}</p>` : ''}</div>`;
    h += `<div class="tiles">` + ids.map(id => tile(off(id))).join('') + `</div>`;
    if (need.pkg && pk) h += `<button class="pkg" data-pkg="1" aria-pressed="${inPk}"><b>${inPk ? '✓ ' : '+ '}${esc(pk.label)}</b><span>${esc(pk.text)}</span></button>`;
    h += `<p class="browse"><button class="lnk" data-need="all">See all services ›</button></p>`;
  } else if (S.view === 'all') {
    if (NEEDS.length) h += `<p class="browse up"><button class="lnk" data-need="">‹ Help me choose</button></p>`;
    const groups = [...new Set(P.offerings.map(o => o.group))], book = P.groupsBook || [];
    groups.filter(g => !book.includes(g)).forEach(g => {
      if (g === 'Season plans') {
        const pk = ON().package, inPk = pk && pk.ids.every(id => S.sel.some(s => s.id === id));
        h += `<div class="seasonhd"><h3>Season plans</h3><p>${esc(SEASON().label[0].toUpperCase() + SEASON().label.slice(1))}, billed per visit. Change or cancel any time with 14 days’ notice.</p></div><div class="tiles">` + P.offerings.filter(o => o.group === g).map(tile).join('') + `</div>`;
        if (pk) h += `<button class="pkg" data-pkg="1" aria-pressed="${inPk}"><b>${inPk ? '✓ ' : '+ '}${esc(pk.label)}</b><span>${esc(pk.text)}</span></button>`;
      } else h += `<h3>${esc(g)}</h3><div class="tiles">` + P.offerings.filter(o => o.group === g).map(tile).join('') + `</div>`;
    });
    // projects and installs: one row that opens. Local visitors come for season plans first; elsewhere projects are the main offer, so it starts open
    const projs = P.offerings.filter(o => book.includes(o.group)), projOpen = S.projOpen != null ? S.projOpen : (m !== 'local' || S.sel.some(x => isBook(off(x.id))));
    h += `<details class="proj" id="proj"${projOpen ? ' open' : ''}><summary><span class="pt"><b>Patios, walls, new lawns and garden projects</b><small>${projs.length} project services · ${freeVisit() ? 'free site visit' + (mode() === 'local' ? ' in your area' : '') : `${fee()} site assessment, credited to your project`}</small></span></summary>
      <div class="projhd"><h3>Projects and installs, ${esc(ON().projectName || '')}</h3><p>Every yard is different, so we price these on site. ${freeVisit() ? freeHere() : `Book a ${fee()} assessment and we credit it to your project.${mode() === 'unknown' && ON().assessFreeLocal ? ' Free in ' + esc(LOCAL_NAME()) + '.' : ''}`}</p></div>`;
    groups.filter(g => book.includes(g)).forEach(g => { h += `<h3>${esc(g)}</h3><div class="tiles">` + P.offerings.filter(o => o.group === g).map(tile).join('') + `</div>`; });
    h += `</details>`;
  }
  if (!S.sel.length) { $('#app').innerHTML = h + `<p class="muted" style="margin-top:18px">Tap one or more services${m === 'far' ? '' : ' to see prices'}.</p>`; $('#bar').hidden = true; bind(); return; }
  // quick site questions (only when a priced service uses them)
  const fq = factorsNeeded();
  if (fq.length) h += `<div class="card"><b>A couple of quick questions about your yard</b>
    ${fq.map(k => { const F = P.factorLabels[k]; return `<div class="q"><span class="l">${esc(F.label)}</span><div class="opts" role="group" aria-label="${esc(F.label)}">${F.opts.map(([v, t]) => `<button data-f="${k}" data-v="${v}" aria-pressed="${S.f[k] === v}">${esc(t)}</button>`).join('')}</div></div>`; }).join('')}
  </div>`;
  // per service
  L.forEach(l => { h += l.book ? bookCard(l) : l.check ? checkCard(l) : priceCard(l); });
  // 4 — quote
  const instant = T.once.lines.length || T.visit.lines.length;
  h += `<h2><span class="n">3</span> ${instant ? 'Your quote' : onlyBook() ? 'Your site visit' : 'Your request'}</h2><div class="card">${summary(T)}
    <div class="emq" id="emq">${S.saved && S.saved === S.em ? `<div class="ok small">✓ Saved. We'll email ${instant ? 'your quote' : 'these details'} to <b>${esc(S.saved)}</b> (usually within an hour or two). Ready to go ahead? Book below.</div>` : `
      <label class="l" for="em0">${instant ? 'Email me this quote' : 'Email me these details'} <span class="muted small">(optional)</span></label>
      <div class="emrow"><input class="f" id="em0" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com" value="${esc(S.em)}"><button class="btn ghost" type="button" data-save="1">Email it</button></div>
      <div class="err small" id="emerr" role="alert"></div>`}
      <label class="chk"><input type="checkbox" id="mk" ${S.mk ? 'checked' : ''}> <span>Also send me seasonal reminders and offers. Unsubscribe any time.</span></label>
      <p class="help">We keep your email with these choices to send you your quote, and may follow up once if you don't book. We never share or sell it.</p>
    </div></div>`;
  // 4 — book
  const bookIn = T.book.some(l => !l.outside), onlyOut = T.book.length && T.book.every(l => l.outside) && !instant && !T.check.length;
  const cta = onlyOut ? 'Send my enquiry' : onlyBook() ? (freeVisit() ? 'Book my free site visit' : `Book my ${fee()} assessment`) : !instant ? 'Send my request' : bookIn ? 'Send my quote and book the site visit' : 'Send my quote request';
  h += `<h2 id="book"><span class="n">4</span> ${onlyBook() ? 'Book your site visit' : instant ? 'Book it' : 'Send your request'}</h2><form class="card" id="req" novalidate>
    <div class="grid2"><div><label class="l" for="nm">Name</label><input class="f" id="nm" autocomplete="name" required></div>
    <div><label class="l" for="ph">Phone</label><input class="f" id="ph" type="tel" autocomplete="tel" required></div></div>
    <div class="grid2"><div><label class="l" for="ad">Property address</label><input class="f" id="ad" autocomplete="street-address" required></div>
    <div><label class="l" for="pc2">Postal code</label><input class="f" id="pc2" autocomplete="postal-code" autocapitalize="characters" maxlength="10" required></div></div>
    <label class="l" for="em">Email</label><input class="f" id="em" type="email" autocomplete="email">
    ${T.book.some(l => !l.outside) ? visitPicker() : ''}
    <label class="l" for="wh">When would you like it done? <span class="muted small">(optional)</span></label>
    <select class="f" id="wh"><option>As soon as possible</option><option>Within the next month</option><option>Next season</option><option>Just getting prices for now</option></select>
    <label class="l" for="hr">How did you hear about us? <span class="muted small">(optional)</span></label>
    <select class="f" id="hr"><option value="">Choose one</option>${HEARD.map(h => `<option>${esc(h)}</option>`).join('')}</select>
    <label class="l" for="nt">Anything we should know? <span class="muted small">(optional: gate codes, dogs, questions)</span></label><textarea class="f" id="nt" maxlength="1500"></textarea>
    <input id="hp" name="oc_x7q" tabindex="-1" autocomplete="one-time-code" aria-hidden="true" style="position:absolute;left:-5000px;width:1px;height:1px">
    <div class="err" id="err" role="alert"></div>
    <button class="btn" id="go" style="width:100%;margin-top:6px">${cta}</button>
    ${T.book.some(l => !l.outside) && !freeVisit() ? `<p class="nopay"><b>No payment now.</b> The ${fee()} assessment is paid at the visit and credited in full when you go ahead.</p>` : '<p class="nopay"><b>No payment now.</b> We confirm the details with you before anything is booked.</p>'}
    ${proof('sm')}
    <p class="help">By sending, you're asking us to contact you by phone, text or email about this request. We don't share or sell your details.</p>
    <p class="help" style="text-align:center;margin-top:10px">Prefer to talk? Call <a href="tel:${TEL}">${PHONE}</a></p>
  </form>`;
  $('#app').innerHTML = h;
  // sticky total
  const bar = $('#bar'); bar.hidden = false;
  let main, sub;
  if (T.once.total) { main = money0(T.once.total); sub = 'one-time, incl. GST' + (T.visit.total ? ' · + ' + money0(T.visit.total) + '/visit' : ''); }
  else if (T.visit.total) { main = money0(T.visit.total); sub = 'per visit, incl. GST'; }
  else if (T.check.length) { main = 'From photos'; sub = 'we send your price within one business day'; }
  else if (T.book.every(l => l.outside)) { main = 'Enquiry'; sub = 'outside our project area'; }
  else if (freeVisit()) { main = 'Free'; sub = 'site visit'; }
  else { main = fee(); sub = 'site assessment, credited to your project'; }
  if (T.book.length && (T.once.total || T.visit.total || T.check.length)) sub += ' · site visit for the rest';
  if (m === 'unknown' && (T.once.total || T.visit.total)) sub += ' · ' + LOCAL_NAME() + ' price';
  bar.innerHTML = `<div class="in"><div class="t"><b>${main}</b><small>${sub}</small></div><a class="btn" href="#book">${onlyBook() ? 'Book' : 'Book it'}</a></div>`;
  bind();
}
function areaLine(ar, raw) {
  if (!raw) return `Instant prices for ${esc(LOCAL_NAME())}. Further away, we price from a few photos.`;
  if (!ar) return raw.replace(/\s/g, '').length >= 6 ? 'That postal code doesn’t look right (example: V9P 1A1).' : '';
  if (LOCAL().includes(raw.toUpperCase().replace(/\s/g, '').slice(0, 3))) return `✓ ${esc(ar.name)}: our crews are in your area every week. Instant prices below, and site visits are free.`;
  return ar.served ? `✓ ${esc(ar.name)}: we work in your area. We price maintenance from a few photos of your yard${ON().assessFree ? ', and site visits are free' : ''}.` : `${ar.name ? esc(ar.name) + ': w' : 'W'}e'll confirm we can get to you and take a quick look before pricing.`;
}
// size: picture cards (what the property looks like, in plain words; the figure in small print), the exact figure one tap away
function sizeBlock(o, s, optional) {
  const Z = P.sizes[o.size], look = Array.isArray(Z.look) && Z.look.length === Z.presets.length ? Z.look : null;
  const head = `<span class="l">${esc(Z.label)}${optional ? ' <span class="muted small">(rough is fine, helps us plan)</span>' : ''}</span>`;
  const numIn = `<span class="num"><input id="q-${o.id}" inputmode="numeric" data-q="${o.id}" value="${s.q}" aria-label="${esc(Z.label)} in ${esc(Z.unit)}"> ${esc(Z.unit)}</span>`;
  if (!look) return head + `<div class="presets" role="group" aria-label="${esc(Z.label)}">${Z.presets.map(([n, v], i) => `<button data-pre="${o.id}" data-i="${i}" aria-pressed="${s.preset === i}">${esc(n)}<br><small>${num(v)} ${esc(unitOf(Z, v))}</small></button>`).join('')}
        ${numIn}</div>${Z.help ? `<div class="help">${esc(Z.help)}</div>` : ''}`;
  const exact = S.exact[o.id] || s.preset < 0;
  return head + `<p class="help pick">Tap the picture closest to your property.</p>
      <div class="szs n${look.length}" role="group" aria-label="${esc(Z.label)}">${Z.presets.map(([n, v], i) => `<button class="sz" data-pre="${o.id}" data-i="${i}" aria-pressed="${s.preset === i}">
        <img src="${esc(look[i].img)}" alt="" width="200" height="150" loading="lazy" decoding="async"><span class="ck" aria-hidden="true">✓</span>
        <b>${esc(n)}</b><span>${esc(look[i].t)}</span><small>about ${num(v)} ${esc(unitOf(Z, v))}</small></button>`).join('')}</div>
      ${exact ? `<div class="exact"><label class="small" for="q-${o.id}">${s.preset < 0 ? 'Your size' : 'Or enter the exact size'}</label>${numIn}${Z.help ? `<div class="help">${esc(Z.help)}</div>` : ''}</div>`
        : `<button type="button" class="lnk sm" data-exact="${o.id}">Know the exact size? Enter it</button>`}`;
}
function banner(o, s, tierName) { const ban = (o.tierImg && o.tierImg[s.tier]) || o.img; return ban ? `<img class="ban" src="${esc(sized(ban, 1000))}" alt="${esc(o.name)}${tierName ? ' — ' + tierName : ''}" loading="lazy" decoding="async">` : ''; }
function included(o, s) { const t = (o.tierScope || {})[s.tier] || o.scope; return t ? `<details><summary>What's included</summary><p>${esc(t)}</p></details>` : ''; }
function priceCard(l) {
  const o = l.o, s = l.s;
  const priceTxt = `${money(l.sell)}<small>${o.per === 'visit' ? 'per visit' : o.per === 'year' ? 'per year' : l.times === 2 ? '2 visits, plus GST' : 'plus GST'}</small>`;
  return `<div class="card svc" id="c-${o.id}">${banner(o, s, l.tierName)}<div class="hd"><b>${esc(o.name)}</b><div class="price">${priceTxt}</div><button class="x" data-rm="${o.id}" aria-label="Remove ${esc(o.name)}">×</button></div>
      <div class="lead">${esc(o.lead)}${o.note ? ' ' + esc(o.note) : ''}</div>
      ${o.includes ? `<p class="inc"><span aria-hidden="true">✓</span> ${esc(o.includes)}</p>` : ''}
      ${sizeBlock(o, s, false)}
      ${o.tiers ? `<span class="l">Choose a level</span><div class="tiers" role="group" aria-label="Level">${(() => { const cur = OCQ.line(E, o, s.tier, s.q, S.f).sell, each = l.times === 2 ? ' each visit' : '';
        return Object.keys(o.tiers).map(t => { const p = OCQ.line(E, o, t, s.q, S.f), d = Math.round((p.sell - cur) * 100) / 100;
          return `<button class="tier" data-tier="${o.id}" data-t="${t}" aria-pressed="${s.tier === t}"><b>${OCQ.TIER_NAME[t]}</b><span>${esc(o.tiers[t])}</span><em>${money(p.sell)}${each ? `<small>${each}</small>` : ''}</em>${s.tier === t ? '<i class="dl on">Your choice</i>' : d ? `<i class="dl">${d > 0 ? money(d) + ' more' : money(-d) + ' less'}${each}</i>` : ''}</button>`; }).join(''); })()}</div>` : ''}
      ${o.biweekly ? `<div class="q"><span class="l">How often?</span><div class="opts" role="group" aria-label="How often"><button data-freq="${o.id}" data-v="1w" aria-pressed="${l.freq !== '2w'}">Weekly · ${money(OCQ.line(E, o, s.tier, s.q, S.f, { freq: '1w' }).sell)}</button><button data-freq="${o.id}" data-v="2w" aria-pressed="${l.freq === '2w'}">Every 2 weeks · ${money(OCQ.line(E, o, s.tier, s.q, S.f, { freq: '2w' }).sell)}</button></div>
        ${l.freq === '2w' ? `<p class="help">Every two weeks the grass is longer at each visit, so each visit is 1.3× the weekly price. No extra first-cut charge.</p>` : ''}</div>` : ''}
      ${o.twice ? `<div class="q"><span class="l">How many cleanups?</span><div class="opts" role="group" aria-label="How many cleanups"><button data-times="${o.id}" data-v="1" aria-pressed="${(s.times || 1) === 1}">Once</button><button data-times="${o.id}" data-v="2" aria-pressed="${s.times === 2}">Spring and fall (2 visits)</button></div></div>` : ''}
      ${o.firstCut && l.freq !== '2w' ? `<div class="q first"><span class="l">Is this the first cut of the season, or has it been more than two weeks?</span>
        <div class="opts" role="group" aria-label="First cut of the season"><button data-first="${o.id}" data-v="1" aria-pressed="${!!l.first}">Yes, the grass is long</button><button data-first="${o.id}" data-v="0" aria-pressed="${!l.first}">No, it's been cut recently</button></div>
        <p class="help"><b>Why the first cut costs more:</b> long grass takes extra passes, more trimming and more cleanup. The first visit is ${money(l.firstSell)} (1.5× a regular visit), once. Every visit after that is ${money(l.sell)}.</p></div>` : ''}
      ${included(o, s)}
      ${l.flags.length ? `<div class="note">${l.flags.map(esc).join('<br>')}</div>` : ''}
    </div>`;
}
function seasonEst(l) { const n = SEASON().visits[l.freq === '2w' ? '2w' : '1w']; return { n, total: (l.first && l.firstSell ? l.firstSell + (n - 1) * l.sell : n * l.sell) }; }
function seasonLine(l) { const e = seasonEst(l); return `<p class="help season">Season estimate: about ${e.n} visits, ${SEASON().label} ≈ <b>${money0(e.total)}</b> plus GST, billed per visit.</p>`; }
function checkCard(l) {
  const o = l.o, s = l.s;
  return `<div class="card svc" id="c-${o.id}">${banner(o, s, l.tierName)}<div class="hd"><b>${esc(o.name)}</b><div class="price bkp">Priced from photos<small>no charge</small></div><button class="x" data-rm="${o.id}" aria-label="Remove ${esc(o.name)}">×</button></div>
      <div class="lead">${esc(o.lead)}</div>
      <p class="inc"><span aria-hidden="true">📷</span> ${o.photo ? 'Hedges, shrubs, trees and garden touch-ups vary a lot, so we price them from photos instead of guessing.' : `Outside ${esc(LOCAL_NAME())} we price from photos.`} After you send, ${esc(PHOTOS().text[0].toLowerCase() + PHOTOS().text.slice(1))}</p>
      ${o.tiers ? `<span class="l">Which level interests you?</span><div class="tiers" role="group" aria-label="Level">${Object.keys(o.tiers).map(t => `<button class="tier" data-tier="${o.id}" data-t="${t}" aria-pressed="${s.tier === t}"><b>${OCQ.TIER_NAME[t]}</b><span>${esc(o.tiers[t])}</span></button>`).join('')}</div>` : ''}
      ${sizeBlock(o, s, true)}
      ${included(o, s)}
    </div>`;
}
function bookCard(l) {
  const o = l.o, s = l.s;
  return `<div class="card svc" id="c-${o.id}">${banner(o, s, l.tierName)}<div class="hd"><b>${esc(o.name)}</b><div class="price bkp">${l.outside ? 'Outside our area<small>we\'ll let you know</small>' : `Priced on site<small>${visitShort()}</small>`}</div><button class="x" data-rm="${o.id}" aria-label="Remove ${esc(o.name)}">×</button></div>
      <div class="lead">${esc(o.lead)}${o.note ? ' ' + esc(o.note) : ''}</div>
      ${o.includes ? `<p class="inc"><span aria-hidden="true">✓</span> ${esc(o.includes)}</p>` : ''}
      ${l.outside ? `<div class="note">We do site visits from ${esc(ON().projectName || 'Nanaimo to Qualicum Beach')}. Send your details anyway and we'll tell you honestly whether we can help or who we'd recommend.</div>` : ''}
      ${o.tiers ? `<span class="l">Which level interests you?</span><div class="tiers" role="group" aria-label="Level">${Object.keys(o.tiers).map(t => `<button class="tier" data-tier="${o.id}" data-t="${t}" aria-pressed="${s.tier === t}"><b>${OCQ.TIER_NAME[t]}</b><span>${esc(o.tiers[t])}</span></button>`).join('')}</div>` : ''}
      ${sizeBlock(o, s, true)}
      ${o.twice ? `<div class="q"><span class="l">How many cleanups?</span><div class="opts" role="group" aria-label="How many cleanups"><button data-times="${o.id}" data-v="1" aria-pressed="${(s.times || 1) === 1}">Once</button><button data-times="${o.id}" data-v="2" aria-pressed="${s.times === 2}">Spring and fall (2 visits)</button></div></div>` : ''}
      ${included(o, s)}
    </div>`;
}

function summary(T) {
  let h = '<table class="sum">';
  const row = (a, b, cls) => `<tr${cls ? ` class="${cls}"` : ''}><td>${a}</td><td>${b}</td></tr>`;
  const desc = l => `${esc(l.name)}${l.tierName ? ' — ' + l.tierName : ''}<br><span class="muted small">${num(l.q)} ${esc(unitOf(P.sizes[l.o.size], l.q))}${l.o.includes ? ' · haul-away included' : ''}${l.per === 'year' ? ' · yearly plan' : ''}${l.freq === '2w' ? ' · every 2 weeks' : l.freq === '1w' ? ' · weekly' : ''}${l.times === 2 ? ' · spring and fall, ' + money(l.unit) + ' each' : ''}</span>`;
  if (T.visit.lines.length) {
    h += row('<b>Regular visits</b>', '');
    T.visit.lines.forEach(l => { h += row(desc(l), money(l.sell) + '<br><span class="muted small">per visit</span>'); });
    h += row('GST (5%)', money(T.visit.gst), 's') + row('Each visit', money(T.visit.total), 't');
    if (T.visit.firstExtra) h += row(`First visit <span class="muted small">(includes the first cut of the season)</span>`, money(T.visit.firstTotal), 's');
    h += row(`<span class="muted small">${esc(SEASON().label[0].toUpperCase() + SEASON().label.slice(1))}, billed per visit. Change or cancel any time with 14 days’ notice.</span>`, '', 's');
  }
  if (T.once.lines.length) {
    h += row('<b>One-time work</b>', '');
    T.once.lines.forEach(l => { h += row(desc(l), money(l.sell)); });
    if (T.once.minTop) h += row(`Minimum charge <span class="muted small">(one-time work under ${money(P.job_min)})</span>`, money(T.once.minTop), 's');
    h += row('GST (5%)', money(T.once.gst), 's') + row('Total', money(T.once.total), 't');
  }
  if (T.check.length) {
    h += row('<b>Priced from photos</b> <span class="muted small">(no charge)</span>', '');
    T.check.forEach(l => { h += row(`${esc(l.name)}${l.tierName ? ' — ' + l.tierName : ''}<br><span class="muted small">about ${num(l.q)} ${esc(unitOf(P.sizes[l.o.size], l.q))}${l.per === 'visit' ? ' · regular visits' : ''}</span>`, 'From photos'); });
  }
  if (T.book.length) {
    h += row('<b>Priced at a site visit</b>', '');
    T.book.forEach(l => { h += row(`${esc(l.name)}${l.tierName ? ' — ' + l.tierName : ''}<br><span class="muted small">about ${num(l.q)} ${esc(unitOf(P.sizes[l.o.size], l.q))}${l.o.twice && l.s.times === 2 ? ' · spring and fall' : ''}</span>`, l.outside ? 'Outside our area' : 'On site'); });
    if (T.book.some(l => !l.outside)) h += row('Site visit', freeVisit() ? 'Free' : fee() + '<br><span class="muted small">credited to your project</span>', 't');
  }
  h += '</table>';
  const proj = T.book.some(l => !l.outside && (P.groupsBook || []).includes(l.o.group));
  if (T.book.some(l => !l.outside)) h += `<div class="note"><b>How site visits work:</b> we come by, ${proj ? 'measure and talk through options with you' : 'look at the work with you'}, then send a written price. ${freeVisit() ? freeHere() : `The ${fee()} assessment is credited in full when you go ahead.`}${ON().planFee && proj ? ` Most projects are priced from the visit at no charge. A larger project that needs a full design gets a price range at the visit first; if you then want a detailed plan and proposal, that is ${money0(ON().planFee)}, credited in full when you go ahead.` : ''}</div>`;
  if (T.check.length) h += `<div class="note"><b>Priced from photos:</b> ${esc(PHOTOS().text)} Include your reference number. Prefer we come by? Just say so, no charge.</div>`;
  if ((T.visit.lines.length || T.once.lines.length) && mode() === 'unknown') h += `<div class="note">These are ${esc(LOCAL_NAME())} prices. Add your postal code at the top to confirm yours.</div>`;
  if (T.visit.lines.length || T.once.lines.length) h += `<p class="help">Prices are our regular list prices plus GST, with no travel or fuel charges added${P.online && P.online.jobMin ? `; one-time work has a ${money(P.job_min)} minimum` : ''}. They're based on what you've told us; we confirm the scope at your property, and if anything's different you get the new price before we start. Quote valid ${P.valid_days} days. Prices from ${esc(P.built)}.</p>`;
  return h;
}

function chosen(L) {
  return L.map(l => '- ' + l.name + (l.tierName ? ' (' + l.tierName + ')' : '') + ': ' + num(l.q) + ' ' + unitOf(P.sizes[l.o.size], l.q) + ' = '
    + (l.book ? (l.outside ? 'OUTSIDE PROJECT AREA (enquiry only)' : 'priced on site') + (l.o.twice && l.s.times === 2 ? ' (spring + fall, 2 visits)' : '') : l.check ? 'PRICE FROM PHOTOS (' + (l.o.photo ? 'photo-quoted service' : 'outside local area') + ')' + (l.sell != null ? ' — list price ' + money(l.sell) + (l.per === 'visit' ? '/visit' : '') + ', not shown to customer' : '') : money(l.sell) + (l.per === 'visit' ? '/visit' + (l.freq === '2w' ? ' every 2 weeks' : l.freq === '1w' ? ' weekly' : '') + (l.first && l.firstSell ? ' (first cut ' + money(l.firstSell) + ')' : '') : l.per === 'year' ? '/year' : l.times === 2 ? ' (spring + fall, ' + money(l.unit) + ' each)' : ''))
    + (!l.book && !l.check && l.o.includes ? ' [customer was told: green waste haul-away included]' : ''));
}
function quoteText(L, T, c) {
  const pc = pcNorm(c.pc), ar = pc ? areaOf(pc) : null;
  const out = ['INSTANT QUOTE ' + S.ref, 'Name: ' + c.nm, 'Phone: ' + c.ph, 'Email: ' + c.em, 'Address: ' + c.ad + (pc ? ' ' + pc : '') + (ar && ar.name ? ' (' + ar.name + ')' : ''), 'Timing: ' + c.wh,
    'Marketing emails: ' + (S.mk ? 'yes (ticked)' : 'no')];
  if (c.hr) out.push('Heard about us: ' + c.hr);
  if (c.nt) out.push('Notes: ' + c.nt);
  const fk = factorsNeeded(); if (fk.length) out.push('Site: ' + fk.map(k => k + ' ' + S.f[k]).join(', '));
  out.push('', ...chosen(L));
  if (T.visit.total) out.push('Per visit incl. GST: ' + money(T.visit.total) + (T.visit.firstExtra ? ' (first visit ' + money(T.visit.firstTotal) + ')' : ''));
  if (T.once.total) out.push('One-time total incl. GST: ' + money(T.once.total) + (T.once.minTop ? ' (includes minimum charge)' : ''));
  if (T.check.length) out.push('Price from photos (customer was asked to text photos to the office line): ' + T.check.map(l => l.name).join(', '));
  if (T.book.some(l => !l.outside)) out.push('Projects: book ' + (freeVisit() ? 'FREE site visit' + (mode() === 'local' ? ' (V9P)' : '') : fee() + ' site assessment (credited)'));
  if (T.book.some(l => l.outside)) out.push('Projects outside Nanaimo–Qualicum: enquiry only, reply honestly');
  out.push('', 'Price list ' + P.built + ' · page ' + location.pathname);
  if (Object.keys(track).length) out.push('Source: ' + Object.entries(track).map(([k, v]) => k + '=' + v).join(' '));
  return out.join('\n');
}
// structured lines for the office systems (Homeworks hand-off): what was chosen and, for priced lines, the exact
// per-visit price and budgeted hours per Homeworks item, as the engine computed them
function sysLines(L) {
  return L.map(l => { const o = l.o, z = { id: o.id, kind: l.book ? (l.outside ? 'outside' : 'siteVisit') : l.check ? 'quickCheck' : 'priced', name: o.name, tier: l.tierName || '', q: l.q, unit: P.sizes[o.size].unit, per: o.per || 'once', t: l.tier };
    if (l.book && o.twice) z.times = l.s.times === 2 ? 2 : 1;
    if (!l.book) { z.first = !!(l.first && l.firstSell); z.freq = l.freq || null; z.times = l.times || 1; z.price = l.unit != null ? l.unit : l.sell; z.parts = l.parts; if (l.first && l.firstSell) z.firstCutExtra = Math.round((l.firstSell - l.sell) * 100) / 100; }
    return z; });
}
const headline = T => T.once.total ? money0(T.once.total) + (T.visit.total ? ' + ' + money0(T.visit.total) + '/visit' : '') : T.visit.total ? money0(T.visit.total) + '/visit' : T.check.length ? 'priced from photos' : 'site visit';

// ---- abandoned quote: if the visitor gave an email and leaves without sending, save it once (max 3 updates)
function savePartial(wantsCopy) {
  const em = EM_RE.test(S.em) ? S.em : EM_RE.test((S.c.em || '').trim()) ? S.c.em.trim() : '';
  if (!API || S.sent || !S.sel.length || S.partials >= 3 || !em) return;
  const L = lines(), T = OCQ.totals(P, L), pc = pcNorm(S.pc) || pcNorm(S.c.pc2), ar = pc ? areaOf(pc) : null;
  const key = [em, pc, S.mk, L.map(l => l.id + l.tier + l.q).join()].join('|');
  if (key === S.partialKey && !wantsCopy) return;
  S.partialKey = key; S.partials++;
  const body = { kind: 'partial', ref: S.ref, wantsCopy: !!(wantsCopy || S.saved), email: em, postal: pc, area: ar ? ar.name : '', marketing: S.mk, total: headline(T), local: mode() === 'local', lines: sysLines(L), f: S.f,
    text: chosen(L).join('\n'), track, page: location.pathname + location.search, priceList: P.built, elapsedMs: Date.now() - T0, botcheck: ($('#hp') || {}).value || '' };
  try { fetch(API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {}); } catch (x) { /* best effort */ }
}
const STAGES = ['postal', 'service', 'form', 'sent'];
let stepSent = '', stepN = 0;
function step() {
  if (!API || !P) return;
  const m = mode(); if (m === 'unknown') return;
  const started = ['nm', 'ph', 'ad'].some(k => (S.c[k] || '').trim());
  const stage = S.sent && S.sent.how === 'form' ? 'sent' : !S.sel.length ? 'postal' : started ? 'form' : 'service';
  const services = S.sel.map(x => x.id), key = stage + '|' + services.join();
  if (key === stepSent || stepN >= 5 || STAGES.indexOf(stage) < STAGES.indexOf(stepSent.split('|')[0])) return;
  stepSent = key; stepN++;
  const body = { kind: 'visit', vid: S.vid, stage, zone: m === 'local' ? 'local' : projOK() ? 'far' : 'outside', services, priced: m === 'local' && S.sel.some(x => !off(x.id).book),
    emailGiven: EM_RE.test(S.em) || EM_RE.test((S.c.em || '').trim()), returning: S.returning || S.back, phone: matchMedia('(max-width: 700px)').matches, seconds: Math.round((Date.now() - T0) / 1000),
    ref: S.sent || S.saved ? S.ref : '', track, elapsedMs: Date.now() - T0, botcheck: ($('#hp') || {}).value || '' };
  try { fetch(API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {}); } catch (x) { /* best effort */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { savePartial(); step(); } });
addEventListener('pagehide', () => { savePartial(); step(); });

// the bot-check token for this send: ready now, or wait up to 8 s (then '' and the filer decides; the email fallback catches it)
function tsToken() {
  if (!ON().turnstileSiteKey) return Promise.resolve('');
  if (tsTok) { const t = tsTok; tsTok = ''; setTimeout(() => { try { turnstile.reset(tsWidget); } catch (x) { /* next token on its way */ } }, 50); return Promise.resolve(t); }
  if (tsWidget == null || tsErr) return Promise.resolve('');
  return new Promise(res => { tsWait = t => { tsTok = ''; setTimeout(() => { try { turnstile.reset(tsWidget); } catch (x) { /* ignore */ } }, 50); res(t); };
    if (tsNeedsTap) tsShow(true);
    const give = () => { if (tsWait) { if (tsNeedsTap && Date.now() - t0 < 90000) return setTimeout(give, 1000); tsWait = null; tsErr = tsErr || 'bot check timed out'; tsShow(false); res(''); } };
    const t0 = Date.now(); setTimeout(give, 3000); });
}
let sending = false, apiErr = '';
// ?debug=1 shows each step of a send on screen (for troubleshooting on a phone)
const DEBUG = params.get('debug') === '1', T1 = Date.now();
function dbg(m) { if (!DEBUG) return; let el = document.getElementById('dbg'); if (!el) { el = document.createElement('pre'); el.id = 'dbg'; el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;max-height:40vh;overflow:auto;margin:0;padding:8px;background:#111;color:#9f9;font:12px monospace;z-index:99;white-space:pre-wrap'; document.body.appendChild(el); }
  el.textContent += ((Date.now() - T1) / 1000).toFixed(1) + 's ' + m + '\n'; }
let tsWidget = null, tsWait = null, tsTok = '', tsErr = '', tsNeedsTap = false;
// Turnstile runs in the background as soon as the page opens, so a token is usually ready before Send.
// If Cloudflare wants a tap, its box shows in a centred panel (#ts lives outside the re-rendered app).
function tsShow(on) { const el = $('#ts'); if (!el) return; el.classList.toggle('on', !!on); if (on) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', 'true'); }
function tsInit() {
  dbg('bot check: ' + (ON().turnstileSiteKey ? 'starting' : 'off'));
  const key = ON().turnstileSiteKey; if (!key || tsWidget != null || window.__tsLoading) return;
  window.__tsLoading = true;
  window.ocTsReady = () => { try { tsWidget = turnstile.render('#tsbox', { sitekey: key, execution: 'render', appearance: 'interaction-only', 'refresh-expired': 'auto',
    callback: t => { dbg('bot check token ready'); tsTok = t; tsErr = ''; tsShow(false); if (tsWait) { const w = tsWait; tsWait = null; w(t); } },
    'expired-callback': () => { tsTok = ''; },
    // a tap is only asked for when they press Send, never while they're still choosing
    'before-interactive-callback': () => { dbg('bot check wants a tap'); tsNeedsTap = true; if (tsWait) tsShow(true); }, 'after-interactive-callback': () => { tsNeedsTap = false; tsShow(false); },
    'error-callback': code => { dbg('bot check error ' + code); tsErr = 'bot check error ' + (code || ''); tsShow(false); if (tsWait) { const w = tsWait; tsWait = null; w(''); } return true; } }); }
    catch (x) { tsWidget = null; tsErr = 'bot check did not start'; } };
  const sc = document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ocTsReady'; sc.async = true;
  sc.onerror = () => { tsErr = 'bot check did not load'; dbg(tsErr); }; document.head.appendChild(sc);
}
async function submit(e) {
  e.preventDefault();
  if (sending) return;
  const c = { nm: $('#nm').value.trim(), ph: $('#ph').value.trim(), em: $('#em').value.trim(), ad: $('#ad').value.trim(), pc: $('#pc2').value.trim(), wh: $('#wh').value, hr: HEARD.includes($('#hr').value) ? $('#hr').value : '', nt: $('#nt').value.trim().slice(0, 1500) };
  const err = $('#err');
  dbg('send pressed');
  const bad = (id, msg) => { err.textContent = msg; const el = $('#' + id); if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); } };
  if (!c.nm) return bad('nm', 'Please add your name.');
  if (!/\d{3}.*\d{3}.*\d{4}/.test(c.ph) && !/@/.test(c.em)) return bad('ph', 'Please add a phone number or email so we can reach you.');
  if (c.em && !EM_RE.test(c.em)) return bad('em', 'That email address doesn’t look right.');
  if (!c.ad) return bad('ad', 'Please add the property address.');
  if (!pcNorm(c.pc)) return bad('pc2', 'Please add the property’s postal code (example: V9P 1A1).');
  c.pc = pcNorm(c.pc); apiErr = '';
  if (c.pc !== pcNorm(S.pc)) { const before = mode(); S.pc = c.pc; if (mode() !== before) { render(); const e2 = $('#err'); if (e2) e2.textContent = 'We updated your quote for that postal code. Please check it, then send.'; const b = $('#book'); if (b) b.scrollIntoView({ block: 'start' }); return; } }
  const L = lines(), T = OCQ.totals(P, L), ar = areaOf(c.pc);
  const subject = `Instant quote — ${c.nm} — ${ar.name || c.pc} — ${headline(T)}${T.check.length && (T.once.total || T.visit.total) ? ' — photos' : ''}${T.book.length ? ' — site visit' : ''}`;
  let text = quoteText(L, T, c);
  const wantsVisit = T.book.some(l => !l.outside) && S.visit ? S.visit : null, visitLabel = wantsVisit ? OCQ.visitLabel(P, wantsVisit.date, wantsVisit.part) : '';
  if (visitLabel) text += '\nSite visit window requested: ' + visitLabel;
  sending = true; const btn = $('#go'); if (btn) btn.disabled = true;
  const unlock = () => { sending = false; const b2 = $('#go'); if (b2) b2.disabled = false; };
  if (API) {
    err.textContent = ON().turnstileSiteKey && !tsTok ? 'Checking you’re a real person…' : 'Sending…';
    const ts = await tsToken(); err.textContent = 'Sending…'; dbg('token ' + (ts ? 'ok' : 'none') + (tsErr ? ' · ' + tsErr : ''));
    // same reference on every attempt, so a request that did arrive is never filed twice
    const body = JSON.stringify({ kind: 'quote', ref: S.ref, subject, text, contact: c, area: ar.name, local: mode() === 'local', marketing: S.mk, lines: sysLines(L), f: S.f, book: T.book.filter(l => !l.outside).map(l => l.id), outside: T.book.filter(l => l.outside).map(l => l.id), freeVisit: freeVisit(), check: T.check.map(l => l.id), visit: wantsVisit, track, page: location.pathname + location.search, priceList: P.built, elapsedMs: Date.now() - T0, ts, botcheck: ($('#hp') || {}).value || '' });
    for (let attempt = 1; attempt <= 2; attempt++) {
      const ctl = new AbortController(), tmo = setTimeout(() => ctl.abort(), 12000);
      let again = false;
      try {
        const r = await fetch(API, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body });
        clearTimeout(tmo);
        const j = await r.json().catch(() => ({}));
        dbg('filer answered ' + r.status + ' ' + (j.error || (j.ok ? 'ok' : '')));
        if (r.ok && j.ok) { sending = false; S.sent = { how: 'form', c, visit: visitLabel }; render(); scrollTo(0, 0); step(); return; }
        if (r.status === 409) {   // the window filled (or closed) while they were typing: nothing was sent, offer the others
          sending = false; S.visit = null; S.slots = Array.isArray(j.slots) ? j.slots : null; render();
          const e2 = $('#err'); if (e2) e2.textContent = 'That site visit time was just taken. Please pick another time above, or choose no preference, then send again.';
          const vb = $('#visit'); if (vb) vb.scrollIntoView({ block: 'center' });
          return;
        }
        apiErr = r.status + ' ' + (j.error || '') + (tsErr ? ' (' + tsErr + ')' : '');
        again = r.status >= 500;
      } catch (x) { clearTimeout(tmo); apiErr = (x && x.name === 'AbortError' ? 'timed out after 12 s' : 'network ' + (x && x.message || '')); dbg('send failed: ' + apiErr); again = true; }
      if (!again || attempt === 2) break;
      const e3 = $('#err'); if (e3) e3.textContent = 'Weak connection. Trying once more…';
      await new Promise(res => setTimeout(res, 1500));
    }
  }
  if (WEB3FORMS_KEY) {
    err.textContent = 'Sending…';
    try {
      const r = await fetch('https://api.web3forms.com/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ access_key: WEB3FORMS_KEY, subject, from_name: 'Outside Concepts instant quote', replyto: c.em || undefined, name: c.nm, email: c.em, phone: c.ph, message: text, botcheck: '' }) });
      const j = await r.json();
      if (!j.success) throw new Error(j.message || 'not sent');
      sending = false; S.sent = { how: 'form', c }; render(); scrollTo(0, 0); return;
    } catch (x) { unlock(); err.innerHTML = `That didn't send. Please call <a href="tel:${TEL}">${PHONE}</a> or <a href="${mailto(subject, text)}">email it instead</a>.`; return; }
  }
  if (apiErr) text += '\n(Website filing failed: ' + apiErr.trim() + ')';
  location.href = mailto(subject, text);
  sending = false; S.sent = { how: 'mail', c, subject, text }; render(); scrollTo(0, 0);
}
const mailto = (subject, text) => 'mailto:' + OFFICE + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text.length > 1800 ? text.slice(0, 1800) + '\n…' : text);

function renderSent(T) {
  $('#bar').hidden = true;
  const c = S.sent.c, next = T.book.some(l => !l.outside) ? 'to book your site visit' : T.book.length && !T.check.length && !T.once.lines.length && !T.visit.lines.length ? 'about your project' : T.check.length ? 'with your price' : 'to confirm and book';
  $('#app').innerHTML = S.sent.how === 'form'
    ? `<div class="ok" id="done" role="status" tabindex="-1"><b>Thanks, ${esc(c.nm.split(' ')[0])} — your request is in.</b><br>Reference ${S.ref}. We'll be in touch within one business day ${next}.${EM_RE.test(c.em || '') ? ` A confirmation email is on its way to <b>${esc(c.em)}</b> (usually within an hour or two).` : ''}${S.sent.visit ? `<br>You asked for <b>${esc(S.sent.visit)}</b>. We’ll confirm your exact arrival time by text or email.` : ''}</div>`
    : `<div class="ok" id="done" role="status" tabindex="-1"><b>Almost done: your email app should have opened with your quote.</b><br>Press <b>Send</b> to get it to us. Reference ${S.ref}.</div>
       <p>Didn't open? <a class="btn ghost" href="${mailto(S.sent.subject, S.sent.text)}">Open email again</a> or call <a href="tel:${TEL}">${PHONE}</a>.</p>`;
  if (S.sent.how === 'form' && T.check.length) $('#app').innerHTML += `<div class="note photos"><b>📷 Next: send us a few photos.</b><br>${esc(PHOTOS().text)} Please include <b>${S.ref}</b>.${PHOTOS().phone ? ` <a class="btn ghost" href="sms:${esc(PHOTOS().phone.replace(/\D/g, '').replace(/^(\d{10})$/, '+1$1'))}?&body=${encodeURIComponent('Photos for ' + S.ref)}">Text photos now</a>` : ''}</div>`;
  $('#app').innerHTML += `<div class="card" style="margin-top:14px">${summary(T)}</div><p><button class="btn ghost" id="again">Start a new quote</button> <button class="btn ghost" id="prt">Print</button></p>`;
  $('#again').onclick = () => { S.sent = null; S.sel = []; S.view = null; S.saved = null; S.back = false; S.visit = null; S.slots = null; S.exact = {}; stepSent = ''; stepN = 0; S.ref = newRef(); S.partials = 0; S.partialKey = ''; render(); scrollTo(0, 0); };
  $('#prt').onclick = () => print();
  const done = $('#done'); if (done) done.focus({ preventScroll: true });
}

function bind() {
  document.querySelectorAll('[data-tog]').forEach(b => b.onclick = () => { const id = b.dataset.tog; if (S.sel.some(s => s.id === id)) S.sel = S.sel.filter(s => s.id !== id); else add(id, true); render(); });
  document.querySelectorAll('[data-need]').forEach(b => b.onclick = () => { S.view = b.dataset.need; render(); const h2 = document.querySelectorAll('#app h2')[1]; if (h2) h2.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { S.sel = S.sel.filter(s => s.id !== b.dataset.rm); render(); });
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { S.f[b.dataset.f] = b.dataset.v; render(); });
  document.querySelectorAll('[data-freq]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.freq).freq = b.dataset.v; render(); });
  document.querySelectorAll('[data-times]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.times).times = +b.dataset.v; render(); });
  document.querySelectorAll('[data-pkg]').forEach(b => b.onclick = () => { const pk = ON().package; const all = pk.ids.every(id => S.sel.some(s => s.id === id));
    if (all) S.sel = S.sel.filter(s => !pk.ids.includes(s.id)); else pk.ids.forEach(id => add(id, false, id === 'cleanup' ? 2 : 0)); render(); });
  document.querySelectorAll('[data-first]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.first).first = b.dataset.v === '1'; render(); });
  document.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.pre), o = off(s.id); s.preset = +b.dataset.i; s.q = P.sizes[o.size].presets[s.preset][1]; render(); });
  document.querySelectorAll('[data-exact]').forEach(b => b.onclick = () => { const id = b.dataset.exact; S.exact[id] = true; render(); const q = document.getElementById('q-' + id); if (q) { q.focus(); q.select(); } });
  document.querySelectorAll('[data-tier]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.tier).tier = b.dataset.t; render(); });
  document.querySelectorAll('[data-q]').forEach(inp => inp.onchange = () => {
    const s = S.sel.find(x => x.id === inp.dataset.q), o = off(s.id);
    let v = Math.round(+String(inp.value).replace(/[^\d.]/g, '')) || 0;
    v = Math.max(1, Math.min(LIMIT[o.m] || 100000, v)); s.q = v; s.preset = P.sizes[o.size].presets.findIndex(p => p[1] === v); render();
    const again = document.querySelector(`[data-q="${s.id}"]`); if (again) again.focus();
  });
  // postal code and email: update in place (no re-render while typing)
  const pj = $('#proj'); if (pj) pj.addEventListener('toggle', () => { S.projOpen = pj.open; });
  document.querySelectorAll('[data-visit]').forEach(b => b.onclick = () => { const [date, part] = b.dataset.visit.split('|'); S.visit = date ? { date, part } : null; render(); });
  const pc = $('#pc');
  // re-render whenever the pricing mode or the project-area answer changes
  const zone = () => mode() + '|' + projOK();
  if (pc) pc.oninput = () => { const before = zone(); S.pc = pc.value; const n = pcNorm(S.pc); if (zone() !== before) { if (n) S.pc = n; render(); return; } $('#area').innerHTML = areaLine(n ? areaOf(n) : null, S.pc.trim()); };
  if (pc) pc.onchange = () => { const n = pcNorm(pc.value); if (n && n !== S.pc) { S.pc = n; render(); } };
  const em0 = $('#em0'); if (em0) em0.oninput = em0.onchange = () => { S.em = em0.value.trim(); const em = $('#em'); if (em && S.c.em == null) em.value = S.em; };
  const mk = $('#mk'); if (mk) mk.onchange = () => { S.mk = mk.checked; if (S.saved) { S.partialKey = ''; savePartial(true); } };
  const sv = document.querySelector('[data-save]');
  if (sv) sv.onclick = () => { const v = ($('#em0').value || '').trim(); if (!EM_RE.test(v)) { $('#emerr').textContent = 'That email doesn’t look right.'; return; }
    S.em = v; S.partials = Math.min(S.partials, 2); S.partialKey = ''; savePartial(true); S.saved = v; render(); };
  if (em0) em0.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (sv) sv.click(); } };
  const f = $('#req');
  if (f) {
    f.onsubmit = submit;
    // the contact email and postal code follow step 2 until the visitor changes them here
    ['nm', 'ph', 'em', 'ad', 'wh', 'hr', 'nt', 'pc2'].forEach(k => { const el = $('#' + k), mirror = { em: S.em, pc2: pcNorm(S.pc), hr: heardFrom() }[k];
      if (S.c[k] != null) el.value = S.c[k]; else if (mirror) el.value = mirror;
      el.oninput = el.onchange = () => { S.c[k] = el.value; el.removeAttribute('aria-invalid'); keep(); }; });

  }
}
