/* Outside Concepts — website instant quote, step by step (one question per screen on a phone):
     1 need → 2 where → 3 details (one service at a time) → 4 your price → 5 book → 6 your details → done.
   Maintenance services are priced by the field estimator's own engine on prices.json (built from the estimating master):
   list price plus GST and applicable minimums. Review services have no displayed budget until their full-job prices
   are verified; scope is confirmed at a site visit or from photos. Each screen is a history entry, so the phone's
   Back button steps back; choices are
   kept in this tab so a reload or a follow-up link picks up where the visitor left off. */
'use strict';
// On Cloudflare Pages (quote.outsideconcepts.ca / *.pages.dev) requests go to /api/quote, which files them for the office.
const API = /\.github\.io$/.test(location.hostname) ? '' : '/api/quote';
const T0 = Date.now();
const pageNonce = document.currentScript?.nonce;
const OFFICE = 'office@outsideconcepts.ca', PHONE = '(778) 909-1136', TEL = '+17789091136';
// postal code area (first three characters). Served = in our regular area; others we confirm.
const AREAS = { V9P: ['Parksville, Nanoose Bay and Fairwinds', true], V9K: ['Qualicum Beach', true], V9T: ['North Nanaimo and Lantzville', true], V9V: ['North Nanaimo and Lantzville', true],
  V9R: ['Nanaimo', true], V9S: ['Nanaimo', true], V9X: ['South Nanaimo and Cedar', true], V0R: ['Rural area', false] };
const PC_RE = /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]) ?(\d[ABCEGHJ-NPRSTV-Z]\d)$/;
const EM_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
// a usable phone number: 10 digits (Canada and the US), optionally +1 first and an extension after
const phoneOK = v => /^1?[2-9]\d{2}[2-9]\d{6}$/.test(String(v || '').replace(/\s*(?:ext\.?|x|#)\s*\d{1,6}\s*$/i, '').replace(/\D/g, ''));
const STEPS = ['need', 'where', 'details', 'price', 'book', 'contact'];
const STEP_NAME = { need: 'Services', where: 'Location', details: 'Details', price: 'Estimate', book: 'Timing', contact: 'Your details' };
const STAGE_SHORT = { need: 'Services', where: 'Location', details: 'Details', price: 'Estimate', book: 'Timing', contact: 'Contact' };

let P = null, E = null;
const newRef = () => 'OCQ-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
const S = { c: {}, sel: [], pc: '', em: '', mk: false, remind: false, remindTo: '', saved: null, pseq: 0, filed: false, sentChoice: '', started: Date.now(), f: { condition: 'normal', slope: 'flat', access: 'direct', ground: 'normal' }, sent: null, ref: newRef(), partials: 0, partialKey: '', visit: null, slots: null, slotsBusy: false,
  ans: {}, vid: 'V' + (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 10), back: false, returning: false, projOpen: null, exact: {}, step: 'need', di: 0, view: null, emOpen: false, pair: {}, dropped: [], mkTo: '', mkBy: '', remindCopy: false };
const $ = q => document.querySelector(q);
const KEEP = 'ocq-draft-2', KEEP_PC = 'ocq-postal-1', CARD_KEEP = 'ocq-card-67';
let resumeCard = false, cardAvailable = false, clearRetiredReminder = false;
function loadCardAvailability() {
  if(!API || !['https://oc-quote.pages.dev','https://quote.outsideconcepts.ca'].includes(location.origin) || window.top!==window.self) return;
  fetch('/api/card-setup',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
    cardAvailable=j?.enabled===true;
    // Do not replace a live dialog or the customer's submission in progress.
    if(cardAvailable&&P&&!S.callMode&&!sending&&!S.sent&&S.step==='contact'&&!$('#card-consent')&&cardContactAvailable(lines(),OCQ.totals(P,lines()))){
      const active=document.activeElement?.id;
      render();
      if(['nt','ph','hr','mk2'].includes(active)&&$('.quick-extras'))$('.quick-extras').open=true;
      if(['nm','em','ad','ph','hr','nt'].includes(active))document.getElementById(active)?.focus({preventScroll:true});
    }
  }).catch(()=>{});
}
function cardProof() { return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
// A start date is optional. Only the deliberate setup action signals service intent.
function instantOrder(L,T) {
  return mode()==='local' && pcNorm(S.pc).startsWith('V9P ') &&
    (T.once.total>0 || T.visit.total>0) && (!T.book.length || freeVisit()) &&
    L.every(l=>!l.outside && (l.book || l.check || (!l.s.unsure &&
      ['mow','aerate','fert','irrcare','startup','tuneup','winterize'].includes(l.id))));
}
function cardContactAvailable(L,T) {
  return cardAvailable && instantOrder(L,T) && whNow(L)!==PRICING_ONLY;
}

// The quote page uses no offline worker. If this browser picked one up from the estimator on the same address, remove it and
// its saved pages so customers never see an old copy. (Not on GitHub Pages, where the estimator's own worker must stay.)
try { if (!/github\.io$/.test(location.hostname) && 'serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(rs => { if (!rs.length) return; rs.forEach(r => r.unregister()); if (window.caches) caches.keys().then(ks => ks.forEach(k => caches.delete(k))); }).catch(() => {}); } catch (x) { /* nothing to remove */ }
function keep() { try { if (S.sent) sessionStorage.removeItem(KEEP); else sessionStorage.setItem(KEEP, JSON.stringify({ at: Date.now(), resumeCard, callMode:S.callMode, sel: S.sel, pc: S.pc, f: S.f, em: S.em, mk: S.mk, remind: S.remind, remindTo: S.remindTo, saved: S.saved, savedKey: S.savedKey, pair: S.pair, dropped: S.dropped, mkTo: S.mkTo, mkBy: S.mkBy, remindCopy: S.remindCopy, pseq: S.pseq, filed: S.filed, sentChoice: S.sentChoice, started: S.started, c: S.c, ref: S.ref, vid: S.vid, visit: S.visit, step: S.step, di: S.di, view: S.view, ans: S.ans })); } catch (x) { /* private mode: nothing kept */ }
  // the postal code alone is remembered on this device, so a follow-up link or a later visit skips that step
  try { const pc = P && pcNorm(S.pc); if (pc) localStorage.setItem(KEEP_PC, pc); } catch (x) { /* nothing kept */ } }
function selOf(x, tierPick) {
  const o = off(x.id), pre = P.sizes[o.size].presets, q = Math.max(1, Math.min(LIMIT[o.m] || 100000, Math.round(+x.q) || pre[0][1]));
  const todo = x.todo && typeof x.todo === 'object' ? { size: x.todo.size === true, first: x.todo.first === true } : {};
  return { id: o.id, tier: o.tiers ? (o.tiers[x.tier] ? x.tier : tierPick(o)) : 'X', q, preset: pre.findIndex(p => p[1] === q), first: x.first !== false && !todo.first, freq: x.freq === '2w' ? '2w' : '1w', times: x.times === 2 ? 2 : 1, unsure: x.unsure === true, todo,
    pref: o.tiers && o.tiers[x.pref] ? x.pref : '', shared: typeof x.shared === 'string' && off(x.shared) ? x.shared : null, noShare: x.noShare === true,
    byPkg: x.byPkg === 'added' || x.byPkg === 'times' ? x.byPkg : '' };
}
function restore() {
  try { const d = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); if (!d || Date.now() - d.at > 12 * 3600e3) return false;
    S.sel = (Array.isArray(d.sel) ? d.sel : []).filter(x => x && off(x.id)).map(x => selOf(x, o => Object.keys(o.tiers)[0]));
    S.pc = typeof d.pc === 'string' ? d.pc.slice(0, 10) : ''; S.em = typeof d.em === 'string' ? d.em.slice(0, 160) : ''; S.mk = d.mk === true;
    // The retired contact-screen choice is not restored; preserve independently requested email copies and panel reminders.
    clearRetiredReminder = d.remindCopy === true && d.remind === true && d.filed === true;
    S.remindTo = d.remindCopy !== true && typeof d.remindTo === 'string' && EM_RE.test(d.remindTo) ? d.remindTo.slice(0, 160) : ''; S.remind = d.remind === true && !!S.remindTo; S.remindCopy = false;
    // offers belong to the address they were ticked beside (an older save without one: not ticked)
    S.mkBy = ['panel', 'contact'].includes(d.mkBy) ? d.mkBy : ''; S.mkTo = typeof d.mkTo === 'string' && EM_RE.test(d.mkTo) ? d.mkTo.slice(0, 160) : ''; if (S.mk && !S.mkBy) S.mk = false;
    S.saved = typeof d.saved === 'string' && EM_RE.test(d.saved) ? d.saved.slice(0, 160) : null; S.pseq = Number.isInteger(d.pseq) && d.pseq > 0 ? d.pseq : 0; S.filed = d.filed === true; S.savedKey = typeof d.savedKey === 'string' ? d.savedKey.slice(0, 60000) : ''; S.pair = cleanPair(d.pair); S.dropped = Array.isArray(d.dropped) ? d.dropped.filter(x => typeof x === 'string' && off(x)).slice(0, 40) : [];
    S.sentChoice = typeof d.sentChoice === 'string' ? d.sentChoice.slice(0, 400) : ''; if (typeof d.started === 'number' && d.started <= Date.now() && Date.now() - d.started < 12 * 3600e3) S.started = d.started;
    Object.keys(S.f).forEach(k => { if (d.f && P.factors[k] && Object.prototype.hasOwnProperty.call(P.factors[k], d.f[k])) S.f[k] = d.f[k]; });
    if (d.ans && typeof d.ans === 'object') S.ans = cleanAns(d.ans);
    if (d.c && typeof d.c === 'object') ['nm', 'ph', 'em', 'ad', 'wh', 'hr', 'nt', 'bud', 'pst'].forEach(k => { if (typeof d.c[k] === 'string') S.c[k] = d.c[k].slice(0, 1500); });
    if (/^OCQ-\d{6}-[A-Z0-9]{4}$/.test(d.ref || '')) {S.ref = d.ref;resumeCard=d.resumeCard===true;}
    if (/^V[a-z0-9]{10}$/.test(d.vid || '')) S.vid = d.vid;
    if (d.visit && /^\d{4}-\d{2}-\d{2}$/.test(d.visit.date || '') && /^[a-z]{2}$/.test(d.visit.part || '')) S.visit = { date: d.visit.date, part: d.visit.part };
    if (STEPS.includes(d.step)) S.step = d.step; if(['measure','quote'].includes(d.callMode))S.callMode=d.callMode; S.di = Math.max(0, Math.min(30, +d.di || 0)); if (typeof d.view === 'string') S.view = d.view.slice(0, 20);
    return true; } catch (x) { return false; }
}
// a follow-up email links back to the same quote: ?r=<service.level.size.frequency.visits.firstcut>~…&f=<site answers>
// (choices only, nothing personal). Applied once, then removed from the address so a reload keeps later edits.
// "Not sure": the example size the page shows (never taken as the customer's measurement)
const exampleQ = o => { const pre = P.sizes[o.size].presets; return pre[Math.min(o.firstPreset ? 0 : 1, pre.length - 1)][1]; };
// the follow-up link grammar (the filer's RESUME_RE): id.level.size.freq.visits.firstcut[.pref], size "u" = not known
const TOK_RE = /^[a-z0-9]+\.[A-Z]\.(u|\d{1,6})\.(1w|2w)\.[12]\.[01](\.[A-Z])?$/;
function fromLink(r, f, a, paired) {
  const sel = [], toks = String(r).split('~');
  // a foreign or damaged link restores nothing (the page starts a new quote and says so)
  if (toks.length > 30 || (paired && !/^[a-z0-9]+\.[A-Za-z0-9]+(~[a-z0-9]+\.[A-Za-z0-9]+){0,19}$/.test(paired)) || !toks.every(t => TOK_RE.test(t)) || !/^[a-z.]*$/.test(f || '') || !/^[a-z0-9._~]*$/.test(a || '')) { S.linkFail = true; return false; }
  toks.forEach(tok => { const [id, t, q, fr, tm, fi, pf] = tok.split('.'), o = off(id); if (!o || sel.some(x => x.id === id)) return;
    const unsure = q === 'u';
    sel.push(selOf({ id, tier: t, q: unsure ? exampleQ(o) : q, unsure, freq: fr, times: tm === '2' ? 2 : 1, first: fi !== '0', pref: pf || '' }, o2 => o2.tiers.S ? 'S' : Object.keys(o2.tiers)[0])); });
  if (!sel.length || sel.length !== toks.length) { S.linkFail = true; return false; }
  S.sel = sel; const fv = String(f || '').split('.');
  ['condition', 'slope', 'access', 'ground'].forEach((k, i) => { if (P.factors[k] && Object.prototype.hasOwnProperty.call(P.factors[k], fv[i])) S.f[k] = fv[i]; });
  // answers to the services' questions: id.value~id.value_value (only real choices are kept)
  const raw = {}; String(a || '').split('~').slice(0, 40).forEach(t => { const [k, v] = t.split('.'); if (k && v) raw[k] = v.includes('_') ? v.split('_') : v;
    const Q = (ON().asks || {})[k]; if (Q && Q.multi && !Array.isArray(raw[k])) raw[k] = [raw[k]]; });
  S.ans = cleanAns(raw);
  S.pair = {};
  const options = new Map(String(paired || '').split('~').map(tok => tok.split('.')));
  for (const x of pairsOn()) {
    const value = options.get(x.k);
    if (!pairAsk(x) || !x.opts.some(([v]) => v === value)) continue;
    // Edging levels already travel on the service. Only its explicit uncertainty is separate.
    if (!x.prefOf || (value === 'unsure' && !pairVal(x))) S.pair[x.k] = value;
  }
  S.back = true;
  try { const u = new URL(location.href); u.searchParams.delete('r'); u.searchParams.delete('f'); u.searchParams.delete('a'); u.searchParams.delete('p'); history.replaceState(null, '', u.pathname + u.search); } catch (x) { /* address left as is */ }
  return true;
}
function cleanAns(raw) { const out = {}; P.offerings.forEach(o => Object.assign(out, OCQ.answers(P, o, raw))); return out; }
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + (+n || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => '$' + Math.round(+n || 0).toLocaleString('en-CA');
const num = n => (+n || 0).toLocaleString('en-CA');
const cap = t => t ? t[0].toUpperCase() + t.slice(1) : '';
// "1 tree", "2 trees": count units drop their s for one (sq ft and ft are unchanged)
const unitOf = (z, q) => +q === 1 ? String(z.unit).replace(/s$/, '') : z.unit;
const params = new URLSearchParams(location.search);
const track = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'src', 'gclid'].forEach(k => { if (params.get(k)) track[k] = params.get(k).slice(0, 80); });
// Carry only campaign attribution, never quote answers, postal codes or return state.
const campaign = new URLSearchParams(track).toString();
if (campaign) document.querySelectorAll('.aud a').forEach(a => { a.search = campaign; });
// "How did you hear about us?": the choices, and the one a campaign code on the link (?src=hanger-nb, ?src=mail-qb …) stands for
const HEARD = ['Google search', 'A neighbour or friend', 'Door hanger', 'Mail flyer', 'Saw your truck or a job sign', 'Facebook', 'Other'];
const heardFrom = () => { const c = String(track.src || track.utm_source || '').toLowerCase();
  return /^(hanger|door)/.test(c) ? HEARD[2] : /^(mail|flyer|postcard)/.test(c) ? HEARD[3] : /^(google|gbp|lsa|g$)/.test(c) || track.gclid ? HEARD[0] : /^(fb|facebook|meta)/.test(c) ? HEARD[5] : /^(ref|neighbo)/.test(c) ? HEARD[1] : /^(sign|truck)/.test(c) ? HEARD[4] : ''; };
const off = id => P.offerings.find(o => o.id === id);
const LIMIT = { area: 100000, len: 5000, count: 200, zones: 60 };
const pcNorm = v => { const m = String(v || '').toUpperCase().replace(/[\s-]+/g, '').match(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/); return m && PC_RE.test(m[1] + ' ' + m[2]) ? m[1] + ' ' + m[2] : ''; };
const AREA_CODES = { 'V0R 2H0': ['Lantzville', true], 'V0R 1V0': ['Errington', true], 'V0R 1M0': ['Coombs', true] };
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
const projOK = () => { const pc = pcNorm(S.pc); return !pc || OCQ.inProjectArea(P, pc); };
// site visit: free everywhere we take projects while online.assessFree is on (growth year, Derek 2026-12-11).
// Switch it off in ops/quote/offerings.json to go back to: free in the local area, the assessFee credited elsewhere.
const freeVisit = () => projOK() && (!!ON().assessFree || (mode() === 'local' && !!ON().assessFreeLocal));
const freeHere = () => mode() === 'local' ? 'In your area the site visit is free.' : 'The site visit is free.';
const visitShort = () => freeVisit() ? 'Free site visit' : fee() + ' assessment, credited';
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
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dUTC = v => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return Date.UTC(+m[1], +m[2] - 1, +m[3]); };
// a month-style calendar of the visit days: tap a day, then one of its time windows
function visitPicker() {
  const V = ON().visits; if (!V) return '';
  if (!S.slots) { loadSlots(); return `<div class="visit"><span class="l">Pick a time for your site visit</span><p class="help">Loading available times…</p></div>`; }
  if (!S.slots.length) return '';
  const days = []; S.slots.forEach(w => { let d = days.find(x => x.date === w.date); if (!d) days.push(d = { date: w.date, w: [] }); d.w.push(w); });
  const free = d => d.w.filter(w => w.left !== 0).length, on = w => !!S.visit && S.visit.date === w.date && S.visit.part === w.part;
  if (!S.vday || !days.some(d => d.date === S.vday)) S.vday = S.visit && days.some(d => d.date === S.visit.date) ? S.visit.date : (days.find(free) || days[0]).date;
  const t0 = dUTC(days[0].date), t1 = dUTC(days[days.length - 1].date), wd = t => (new Date(t).getUTCDay() + 6) % 7;   // weeks run Monday to Sunday
  const months = [...new Set(days.map(d => MONTHS[+d.date.slice(5, 7) - 1]))].join(' – ');
  let cells = '';
  for (let t = t0 - wd(t0) * 864e5; t <= t1 + (6 - wd(t1)) * 864e5; t += 864e5) {
    const ds = new Date(t).toISOString().slice(0, 10), d = days.find(x => x.date === ds), n = new Date(t).getUTCDate(), mo = n === 1 ? `<small>${MONTHS[new Date(t).getUTCMonth()].slice(0, 3)}</small>` : '';
    if (!d) { cells += `<span class="cd off" aria-hidden="true">${mo}${n}</span>`; continue; }
    const k = free(d), long = OCQ.visitLabel(P, ds, d.w[0].part).split(', ').slice(0, 2).join(', ');
    cells += `<button type="button" class="cd" data-vday="${ds}" aria-pressed="${S.vday === ds}"${k ? '' : ' disabled'} aria-label="${esc(long)}${k ? '' : ', full'}${S.visit && S.visit.date === ds ? ', your choice' : ''}">${mo}<b>${n}</b><i>${!k ? 'Full' : S.visit && S.visit.date === ds ? '✓' : ''}</i></button>`;
  }
  const d = days.find(x => x.date === S.vday);
  return `<div class="visit" id="visit"><span class="l">Pick a time for your site visit <span class="muted small">(optional)</span></span>
    <p class="help">We do site visits ${V.days.map(x => DAYNAME[x]).join(' and ')}. Tap a day, then a time window. We’ll confirm your exact arrival time.</p>
    <div class="cal"><div class="calhd">${esc(months)}</div><div class="calg">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<span class="cw" aria-hidden="true">${x}</span>`).join('')}${cells}</div></div>
    ${d ? `<div class="vday"><b>${esc(OCQ.visitLabel(P, d.date, d.w[0].part).split(', ').slice(0, 2).join(', '))}</b><div class="vw" role="group" aria-label="Time window">${d.w.map(w => { const win = V.windows.find(x => x.id === w.part), full = w.left === 0;
      return `<button type="button" class="vbtn" data-visit="${w.date}|${w.part}" aria-pressed="${on(w)}"${full ? ' disabled' : ''}><span>${esc(cap(win.name))}</span><small>${esc(win.hours)}</small><i>${full ? 'Taken' : w.left == null || (V.perWindow || 1) === 1 ? '' : w.left === 1 ? '1 spot left' : w.left + ' spots left'}</i></button>`; }).join('')}</div></div>` : ''}
    <button type="button" class="vbtn none" data-visit="" aria-pressed="${!S.visit}">No preference: contact me to arrange a time</button></div>`;
}
const SEASON = () => ON().season || { label: 'the growing season', visits: { '1w': 32, '2w': 16 } };

// a photo that fails to load is removed (no inline handlers: the page runs under a strict content policy)
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG') t.remove(); }, true);
fetch(['oc-quote.pages.dev','quote.outsideconcepts.ca'].includes(location.hostname)?'/api/master-release?view=quote':'prices.json',{cache:'no-store',signal:AbortSignal.timeout(12000)}).then(r=>{if(!r.ok)throw Error('price list unavailable');return r.json()}).then(d => {
  P = OCQ.wording(d);
  E = OCE.Engine(P);
  // a link that names services starts fresh; otherwise pick up where this tab left off
  const linked = (params.get('s') || '').split(',').map(s => s.trim()).filter(off);
  const originalFragment=location.hash;
  let start = null;
  if (params.get('r') && fromLink(params.get('r'), params.get('f'), params.get('a'), params.get('p'))) start = 'price';   // quote reopened from a follow-up link
  else if (linked.length) { linked.forEach(id => add(id)); S.view = 'linked'; start = 'details';
    // applied once: a reload then picks up the choices made since (the source tag stays on the address)
    try { const u = new URL(location.href); u.searchParams.delete('s'); history.replaceState(null, '', u.pathname + u.search); } catch (x) { /* address left as is */ } }
  else restore();
  const pc = pcNorm(params.get('pc')); if (pc) S.pc = pc;
  if (!S.pc) { try { const kpc = pcNorm(localStorage.getItem(KEEP_PC)); if (kpc) { S.pc = kpc; S.returning = true; } } catch (x) { /* nothing kept */ } }
  // The fragment routes back to an existing request. It contains no contact
  // details or credentials. A reference alone cannot authorize any action.
  const resume=/^#resume-(OCQ-\d{6}-[A-Z0-9]{4})$/.exec(originalFragment||'');
  if(resume&&start==='price'&&S.sel.length===1&&S.sel[0].id==='mow'){
    S.ref=resume[1];resumeCard=true;history.replaceState(null,'',location.pathname);
  }
  if (start) { S.step = pcNorm(S.pc) ? start : 'where'; S.di = 0; }
  if (!S.callMode && ['price', 'book', 'contact'].includes(S.step) && S.sel.length) { const ds = detailSteps(), k = ds.findIndex(id => { const l = lines().find(x => x.id === id); return l && pending(l); });
    if (k >= 0) { S.step = 'details'; S.di = k; } }
  if (!S.sel.length) S.step = 'need';
  history.replaceState({ st: S.step, di: S.di, call:S.callMode }, '');
  render(); loadCardAvailability();
  if (clearRetiredReminder) { clearRetiredReminder = false; saveChoice(); }
}).catch(showEnquiry);

function showEnquiry() {
  const root=$('#app');
  const contact='<a href="tel:'+TEL+'">'+PHONE+'</a> or <a href="mailto:'+OFFICE+'">'+OFFICE+'</a>';
  if(!API){root.innerHTML='<p>For pricing, contact '+contact+'.</p>';return;}
  const ref=newRef();
  root.innerHTML='<h1>Request a quote</h1><p>Instant pricing is temporarily unavailable. Leave your details and we’ll follow up.</p>'+
    '<form id="enquiry"><label>Name<input required autocomplete="name" maxlength="120" name="nm"></label>'+
    '<label>Phone or email<input required maxlength="160" name="reply"></label>'+
    '<label>What would you like done?<textarea required maxlength="1800" name="nt"></textarea></label>'+
    '<input type="text" hidden name="botcheck" autocomplete="off"><div id="tsbox"></div>'+
    '<button type="submit" class="primary">Request a follow-up</button><p role="status"></p></form><p>Or contact '+contact+'.</p>';
  const form=$('#enquiry'), status=form.querySelector('[role=status]'), submit=form.querySelector('button');
  // The static copy is used only for the public spam check, never for a quote.
  fetch('prices.json',{cache:'no-store'}).then(r=>r.json()).then(p=>{
    if(form.isConnected){ P={online:{turnstileSiteKey:p.online?.turnstileSiteKey}}; tsInit(); }
  }).catch(()=>{});
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    const field=n=>form.elements.namedItem(n).value.trim();
    const reply=field('reply'), phone=phoneOK(reply), nm=field('nm'), nt=field('nt');
    if(!nm||!nt||(!phone&&!EM_RE.test(reply))){status.textContent='Enter your name, a phone number or email, and a brief description.';return;}
    submit.disabled=true;status.textContent='Sending…';
    try{
      const ts=P?.online?await tsToken():'';
      const payload={kind:'callback',ref,contact:{nm,nt,...(phone?{ph:reply}:{em:reply})},ts,
        botcheck:field('botcheck'),elapsedMs:Date.now()-T0,page:location.pathname};
      const res=await fetch(API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
      const receipt=await res.json();
      if(!res.ok||!receipt.ok||receipt.ref!==ref)throw Error();
      root.innerHTML='<h1>Request received</h1><p>We’ll follow up about your project. Your reference is '+esc(ref)+'.</p>';
    }catch{status.textContent='We couldn’t confirm your request. Please try again or contact us below.';submit.disabled=false;}
  };
}


function add(id, times) {
  S.dropped = (S.dropped || []).filter(x => x !== id);
  if (S.sel.some(s => s.id === id)) { if (times) S.sel.find(s => s.id === id).times = times; return; }
  // A newly added service should not inherit an earlier pairing. Undo restores the original selection.
  for (const x of ON().overlap || []) if (x.a === id || x.b === id) delete S.pair[x.k];
  const o = off(id), pre = P.sizes[o.size].presets, di = Math.min(o.firstPreset ? 0 : 1, pre.length - 1);  // most services start on the middle size; tree work starts at one tree
  S.sel.push({ id, tier: o.tiers ? (o.tiers.S ? 'S' : Object.keys(o.tiers)[0]) : 'X', q: pre[di][1], preset: di, first: false, freq: '1w', times: times || 1, unsure: false, todo: { size: true, first: true }, pref: '', shared: null, noShare: false });
}
// another service already sized in the same unit, and whether the two are always the same area (mowing and aeration of
// one lawn, the visits of one sprinkler system). Equal units alone don't make the same work area: rock and gravel, tree
// pruning and removal, cleanup and leaves are offered the size with one tap instead (OC-12).
const shareSrc = s => S.sel.find(x => x.id !== s.id && !x.shared && off(x.id).size === off(s.id).size && !(x.todo && x.todo.size) && !x.unsure);
const sameArea = (a, b) => (((P.online || {}).sameArea || {}).groups || []).some(g => g.includes(a) && g.includes(b));
// Before every screen: a yearly irrigation plan takes the visits it already includes off the list (no paying twice), and a
// service measured like one already sized (aeration after mowing, mulch after garden care) uses that size until changed.
function tidy() {
  S.sel.forEach(s => {
    const o = off(s.id);
    if (s.shared) { const src = S.sel.find(x => x.id === s.shared);
      if (src && !(src.todo && src.todo.size) && !src.unsure && P.sizes[off(src.id).size] === P.sizes[o.size]) { s.q = src.q; s.preset = src.preset; s.unsure = false; if (s.todo) s.todo.size = false; } else s.shared = null; }
    else if (s.todo && s.todo.size && !s.noShare) {
      // filled in only for services that are always the same area (OC-12); any other match is offered, never assumed
      const src = shareSrc(s);
      if (src && sameArea(s.id, src.id)) { s.shared = src.id; s.q = src.q; s.preset = src.preset; s.unsure = false; s.todo.size = false; }
    }
  });
  // a yearly irrigation plan's visits are no longer taken off the list here: lines() marks them included (OC-08)
}
// Homeworks' newer image host resizes on request: smaller files on phones
const sized = (u, w) => /^https:\/\/files\.copilotcrm\.com\//.test(u || '') ? u.split('?')[0] + '?width=' + w + '&format=auto' : u;
// a range under 10% wide reads as one figure (the higher end)
const rangeTxt = r => r[1] <= r[0] * 1.1 ? 'about ' + money0(r[1]) : money0(r[0]) + ' to ' + money0(r[1]);
const FROM = {};
// the small line under a service tile: what kind of price they will get
function fromPrice(o) {
  if (!projOK()) return 'Service area review';
  if (o.id === 'edging') return 'Choose natural recutting or new installation';
  if (o.photo) return 'Priced from photos';
  if (o.book) return freeVisit() && projOK() ? 'Free site visit' : 'Book a site visit';
  if (mode() === 'far') return 'Priced from photos';
  if (FROM[o.id] == null) {
    const q = P.sizes[o.size].presets[0][1], t = o.tiers ? (o.tiers.F ? 'F' : Object.keys(o.tiers)[0]) : 'X';
    let v = OCQ.line(E, o, t, q, {}).sell;
    if (o.per !== 'visit' && P.online && P.online.jobMin && P.job_min) v = Math.max(v, P.job_min);
    const alone = (P.services || []).find(x => x.id === o.svc && +x.min_alone > v);
    // a service with its own standalone minimum leads with that figure, and shows the lower rate as what other work saves
    FROM[o.id] = (alone ? money0(+alone.min_alone) + ' a visit · ' : '') + 'from ' + (Math.round(v) === v ? money0(v) : money(v)) + (o.per === 'visit' ? '/visit' : o.per === 'year' ? '/year' : '') + (alone ? ' with mowing' : '');
  }
  return FROM[o.id];
}
// one line per chosen service. The answers to its questions can move it: to photos (tight access, a lawn full of obstacles)
// or to a site visit (a hedge over 8 ft, a hard cut back, a grade change). Both sides of a hedge double its length for the range.
function lines() { const far = mode() === 'far', cov = OCQ.covered(P, S.sel); return S.sel.map(s => { const o = off(s.id); const l = OCQ.line(E, o, s.tier, s.q, S.f, { first: s.first, freq: s.freq, times: s.times }); l.o = o; l.s = s;
  l.ans = OCQ.answers(P, o, S.ans); l.fx = OCQ.effect(P, o, l.ans);
  if (far && !isBook(o)) l.check = true;
  // Large mowing sites need an office review, not an instant binding price.
  if (OCQ.largeLawn(s.id, s.q)) { l.check=true; l.largeLawn=true; }
  // No service is promised outside the approved area. Keep the enquiry; don't offer money or a visit.
  if (!projOK()) { l.outside = true; l.book = true; l.check = false; }
  if (!l.book && !l.check && l.fx.check) { l.check = true; l.byAns = 'check'; }
  if (!l.outside && l.fx.visit && !isBook(o)) { l.book = true; l.check = false; l.byAns = 'visit'; }
  if (!l.outside && !l.largeLawn && (l.book || l.check) && !(l.byAns === 'visit')) l.range = OCQ.rangeFor(P, o, s.unsure ? null : Math.round(s.q * l.fx.mult), o.twice ? s.times : 1, s.pref);
  // priced from photos or at a visit, with a level the customer only leans toward: the level is their preference or none.
  // The default level the page calculates with (s.tier) is never shown or sent as theirs.
  if ((l.book || l.check) && prefLevel(o)) { l.tierName = o.tiers[s.pref] ? OCQ.TIER_NAME[s.pref] : ''; l.noPref = !o.tiers[s.pref]; }
  // OC-08: a visit the chosen yearly plan includes stays selected (with its zones) and is shown as included, never charged.
  // Worked out from the plan as it is now, so a different level or removing the plan brings the visit back as it was.
  if (!l.outside && cov[s.id]) { const pl = S.sel.find(x => x.id === cov[s.id]); l.included = cov[s.id]; l.planName = (OCQ.TIER_NAME[pl.tier] ? OCQ.TIER_NAME[pl.tier] + ' ' : '') + off(pl.id).name.replace(/ \(yearly\)$/, '').toLowerCase(); }
  return l; }); }
// services whose level is a preference confirmed later (photos or a visit), not a level chosen and priced here
const prefLevel = o => !!(o && o.pref && o.tiers);
const prefTitle = (o, t) => o.id === 'edging' ? ({F:'Natural edge recut',S:'Flexible edging installation',P:'Brick or paver border'}[t]) : OCQ.TIER_NAME[t];
// the yard questions: only those that change the price of a service priced here (slope on mowing does; access on mowing doesn't)
function factorsNeeded() {
  const k = new Set(); if (mode() === 'far') return [];
  lines().filter(l => !l.book && !l.check).forEach(l => (l.o.factors || []).forEach(x => { if (k.has(x) || !P.factors[x]) return;
    const vals = Object.keys(P.factors[x]), at = v => OCQ.line(E, l.o, l.s.tier, l.s.q, Object.assign({}, S.f, { [x]: v }), { freq: l.s.freq }).sell;
    if (vals.some(v => Math.abs(at(v) - at(vals[0])) > 0.004)) k.add(x); }));
  return ['condition', 'slope', 'ground', 'access'].filter(x => k.has(x)); }
const onlyBook = () => S.sel.length && S.sel.every(s => isBook(off(s.id)));
const listOf = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

// ---- screen 3: which questions each service needs (nothing for projects, which are measured at the visit)
function asks(l) {
  const o = l.o, qs = OCQ.asksOf(P, o);
  if (l.included) return null;   // included in the plan: nothing to ask (its zones are kept as they were)
  if (l.outside && !l.byAns) return null;
  let a;
  if (l.book && !l.byAns) a = P.ranges && P.ranges[o.id] || o.twice ? { size: !!(P.ranges && P.ranges[o.id]), unsure: true, twice: !!o.twice } : qs.length ? {} : null;
  else if (l.check || l.byAns) a = { size: true, unsure: true, tiers: !!o.tiers && !o.photo && !o.pref };
  else a = { size: true, tiers: !!o.tiers, freq: !!o.biweekly, first: !!o.firstCut && l.freq !== '2w', twice: !!o.twice, unsure: !!o.unsureZones };
  if (!a) return null;
  // the service's own questions, and (site-visit and photo work with levels) which level they lean toward, with no price
  a.qs = qs; a.pref = !!(o.pref && o.tiers && (l.book || l.check) && !a.tiers);
  return a;
}
// the details screens in order: one per service with questions, then the yard questions if a priced service uses them
// what is still unanswered on a service's details screen ('' when nothing)
function pending(l) {
  const a = asks(l), t = l.s.todo || {};
  if (!a) return '';
  if (a.size && t.size) return 'size';
  if (OCQ.unanswered(P, l.o, S.ans).length) return 'ask';
  return a.first && t.first ? 'first' : '';
}
// For mowing alone, show slope beside the mowing questions. Keep one shared yard step for mixed requests.
function inlineSlope(factors) {
  return S.sel.length === 1 && S.sel[0].id === 'mow' && factors.length === 1 && factors[0] === 'slope';
}
function detailSteps() {
  const out = lines().filter(asks).map(l => l.id), factors = factorsNeeded();
  if (factors.length && !inlineSlope(factors)) out.push('yard');
  return out;
}

// ---- navigation: each screen (and each details screen) is a history entry
// a new screen starts at its heading, for keyboard and screen-reader users (the opening screen's own title is the banner)
function focusHeading() { const h = S.view === '' && S.step === 'need' && document.body.dataset.hero === '1' ? $('.hero h1') : $('#app h2'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }
function go(st, di, replace) {
  S.sizeEdit = null; S.undo = null; S.pkUndo = null; S.pkAsk = false; S.covNote = null; S.step = st; S.di = di || 0; S.emOpen = false;
  if (S.step === 'details' && !detailSteps().length) { S.step = STEPS[STEPS.indexOf('details') + (STEPS.indexOf(st) >= STEPS.indexOf(currentFrom) ? 1 : -1)] || 'price'; S.di = 0; }
  try { history[replace ? 'replaceState' : 'pushState']({ st: S.step, di: S.di }, ''); } catch (x) { /* history not available */ }
  render(); scrollTo(0, 0); step();
  focusHeading();
}
let currentFrom = 'need';
function next() {
  currentFrom = S.step;
  if (S.step === 'need') return go(pcNorm(S.pc) ? 'details' : 'where');
  if (S.step === 'where') { if (!pcNorm(S.pc)) { const e = $('#pcerr'); if (e) e.textContent = 'Please enter your postal code (example: V9P 1A1).'; const i = $('#pc'); if (i) i.focus(); return; } return go('details'); }
  if (S.step === 'details') { const ds = detailSteps(), cl = lines().find(x => x.id === ds[S.di]); if (cl && pending(cl)) return; return S.di + 1 < ds.length ? go('details', S.di + 1) : go('price'); }
  if (!dateOK())return;
  if (S.step === 'price') return go($('#wh') ? 'contact' : 'book');
  if (S.step === 'book') return go('contact');
  if (S.step === 'contact') { const f = $('#req'); if (f) f.requestSubmit ? f.requestSubmit() : submit({ preventDefault() {} }); }
}
function back() {
  currentFrom = S.step;
  if (S.step==='contact'&&mowingPaymentScope(lines(),OCQ.totals(P,lines())))return go('price');
  if (S.step === 'details' && S.di > 0) return go('details', S.di - 1);
  if (S.step === 'details') return go('where');
  if (S.step === 'price') { const n = detailSteps().length; return n ? go('details', n - 1) : go('where'); }
  const i = STEPS.indexOf(S.step); if (i > 0) go(STEPS[i - 1]);
}
addEventListener('popstate', e => { const st = e.state && e.state.st; if (!P || S.sent || !STEPS.includes(st)) return; if(sending)return; S.callMode=['quote','measure'].includes(e.state.call)?e.state.call:'';currentFrom = S.step; S.step = st; S.di = +e.state.di || 0; if (S.step !== 'need' && !S.sel.length) S.step = 'need'; render(); scrollTo(0, 0); });

const FOCUS_KEYS = ['need', 'tog', 'f', 'v', 'pre', 'i', 'tier', 't', 'q', 'first', 'freq', 'times', 'pkg', 'exact', 'unsure', 'visit', 'vday', 'edit'];
function focusSel() {
  const a = document.activeElement; if (!a || !a.dataset || !$('#app').contains(a)) return a && a.id ? '#' + a.id : null;
  const k = FOCUS_KEYS.filter(x => a.dataset[x] != null).map(x => `[data-${x}="${CSS.escape(a.dataset[x])}"]`).join('');
  return k || (a.id ? '#' + a.id : null);
}
function render() {
  const fsel = focusSel(); renderInner(); keep();
  if (fsel) { const el = document.querySelector(fsel); if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (el.id === 'pc') el.setSelectionRange(el.value.length, el.value.length); } }
}
// service photos that have a small 480 x 360 AVIF beside the 800 x 600 WebP (the WebP stays for details and older browsers)
const CARD_AVIF = /^img\/work\/irrigation-(yearly|startup|tuneup|winterize)\.webp$/;
function tile(o) {
  // included in the chosen plan (picked already or not): shown as included; Remove on the price screen takes a picked one off
  const inc = OCQ.covered(P, S.sel.some(s => s.id === o.id) ? S.sel : [...S.sel, { id: o.id }])[o.id];
  return `<button class="tile${isBook(o) ? ' bk' : ''}${inc ? ' inc' : ''}" data-tog="${o.id}" aria-pressed="${S.sel.some(s => s.id === o.id)}"${inc ? ' disabled' : ''}>
      <span class="ph">${o.img ? `${CARD_AVIF.test(o.img) ? `<picture><source type="image/avif" srcset="${esc(o.img.replace('.webp', '-card.avif'))}">` : ''}<img src="${esc(sized(o.img, 480))}" alt="" width="800" height="600" loading="lazy" decoding="async" style="object-position:${esc(o.imgPos || 'center')}">${CARD_AVIF.test(o.img) ? '</picture>' : ''}` : ''}${o.realPhoto ? '<span class="ourwork">Our work</span>' : ''}<span class="ck" aria-hidden="true">✓</span></span>
      <span class="nm">${esc(o.name)}</span><span class="fr">${inc ? '✓ Included in your plan' : fromPrice(o)}</span></button>`;
}
// progress and the step's own Back link (the browser's Back does the same)
function head() {
  const ds = detailSteps();

  // Timing is part of the estimate on the short mowing path.
  const flow=S.sel.length===1&&S.sel[0].id==='mow'&&['details','price','contact'].includes(S.step)&&mowingPaymentScope(lines(),OCQ.totals(P,lines()))?STEPS.filter(x=>x!=='book'):STEPS;
  const at = flow.indexOf(S.step);
  const frac = 100 * (at + (S.step === 'details' && ds.length ? (S.di + 1)/ds.length : 1)) / flow.length;
  const stages = `<ol class="stages" aria-label="Stages">${flow.map((k, j) => `<li class="${j < at ? 'done' : j === at ? 'on' : ''}"${j === at ? ' aria-current="step"' : ''}>${esc(STAGE_SHORT[k])}</li>`).join('')}</ol>`;
  return `<div class="stephd">${S.step !== 'need' ? '<button class="lnk backl" data-back="1">‹ Back</button>' : S.view && S.view !== 'all' ? '<button class="lnk backl" data-need="">‹ All categories</button>' : '<span></span>'}<span class="stepn">${esc(STEP_NAME[S.step])}</span></div>
    <div class="prog" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(frac)}"><i style="width:${frac.toFixed(1)}%"></i></div>${stages}`;
}
function renderInner() {
  if (S.sel.length) tidy();
  // No security widget on service, price or timing screens. The iframe belongs to the live form.
  tsDetach();
  const L = lines(), T = OCQ.totals(P, L);
  document.body.dataset.step = S.sent ? 'done' : S.step;
  document.body.dataset.hero = !S.sent && S.step === 'need' && !S.view && !S.sel.length ? '1' : '0';   // the banner only on the very first screen
  if(S.sent?.callback)return;
  if (S.sent) { renderSent(T, L); return; }
  if(API&&S.callMode&&S.sel.length&&pcNorm(S.pc)&&!resumeCard)return callView(L,T);
  S.callMode='';
  if (S.step !== 'need' && !S.sel.length) S.step = 'need';
  if (S.step === 'details') { const ds = detailSteps(); if (!ds.length) S.step = 'price'; else if (S.di >= ds.length) S.di = ds.length - 1; }
  if (['details', 'price', 'book', 'contact'].includes(S.step) && !pcNorm(S.pc)) S.step = 'where';
  let h = head(), bar = null;
  if (S.undo) { const now = priceNow(), moved = S.undo.before && now && now !== S.undo.before;
    h += `<div class="note undo" role="status">Removed ${esc(off(S.undo.s.id).name)}.${moved ? ` <b>Your price is now ${esc(now)}</b> (was ${esc(S.undo.before)}).` : ''} <button class="lnk sm" data-undo="1">Undo</button></div>`; }
  // on the plan's own screen: the visits it includes, worked out from the level picked now (OC-08)
  { const cur = S.step === 'details' ? detailSteps()[S.di] : null, inc = cur ? L.filter(l => l.included === cur) : [];
    if (inc.length) h += `<div class="note cov" role="status">✓ ${esc(listOf(inc.map(l => l.name)))} ${inc.length > 1 ? 'are' : 'is'} included in your ${esc(inc[0].planName)}, so ${inc.length > 1 ? 'they aren’t' : 'it isn’t'} charged separately. You don’t pay twice.</div>`; }
  if (S.step === 'need') ({ h, bar } = screenNeed(h));
  else if (S.step === 'where') ({ h, bar } = screenWhere(h));
  else if (S.step === 'details') ({ h, bar } = screenDetails(h, L));
  else if (S.step === 'price') ({ h, bar } = screenPrice(h, L, T));
  else if (S.step === 'book') ({ h, bar } = screenBook(h, L, T));
  else ({ h, bar } = screenContact(h, L, T));
  $('#app').innerHTML = h;
  if(document.body.dataset.hero==='0'){const heading=$('#app h2');if(heading){heading.setAttribute('role','heading');heading.setAttribute('aria-level','1');}}
  if ($('#req')) tsInit();
  const b = $('#bar');
  if (!bar) b.hidden = true;
  else { b.hidden = false; b.innerHTML = `<div class="in"><div class="t" aria-live="polite">${bar.main ? `<b>${bar.main}</b>` : ''}<small>${bar.sub || ''}</small></div><button class="btn" id="nextb" type="button"${bar.guide ? ' data-guide="1"' : ''}${bar.off ? ' aria-disabled="true"' : ''}>${esc(bar.btn || 'Next')}</button></div>`; }
  if(API&&S.step==='price'&&!resumeCard){
    const btn=$('#nextb');
    btn.insertAdjacentHTML('beforebegin','<button type="button" class="call-now" data-phone-help="quote">Call me</button>');
  }
  bind();
}
// what the bottom bar shows from screen 3 on: the instant total, or the range, or the visit
const onceKind = T => T.once.lines.every(l => l.per === 'year') ? 'yearly' : T.once.lines.some(l => l.per === 'year') ? 'one-time + yearly plan' : 'one-time';
function barSum(L, T) {
  const rest = L.some(l => l.book && !l.outside) ? ' · the rest priced at your visit' : L.some(l => l.check) ? ' · the rest priced from photos' : '';
  const forWhat = rest && T.visit.lines.length ? ' for ' + listOf(T.visit.lines.map(l => l.name.toLowerCase())) : '';
  if (T.once.total) return { main: money(T.once.total), sub: onceKind(T) + ', incl. GST' + (T.visit.total ? ' · + ' + money(T.visit.total) + '/visit' + forWhat : '') + rest };
  if (T.visit.total) return { main: money(T.visit.total), sub: 'per visit' + forWhat + ', incl. GST' + rest };
  const r = L.filter(l => l.range); if (r.length === 1 && L.length === 1) return { main: levelFig(r[0], r[0].s.pref) || rangeTxt(r[0].range), sub: (r[0].s.unsure ? 'example size, ' : 'work budget example, ') + 'plus GST' + (r[0].o.per === 'visit' ? ', per visit' : '') };
  if (L.every(l => l.outside)) return { main: 'Enquiry', sub: 'we’ll confirm coverage' };
  if (L.some(l => l.book && !l.outside)) return { main: freeVisit() ? 'Free' : fee(), sub: freeVisit() ? 'site visit' : 'site assessment, credited' };
  return { main: 'From photos', sub: 'we send your price within one business day' };
}

const pkText = pk => mode() === 'far' && pk.textFar ? pk.textFar : pk.text;
// the season package (OC-14): ticked only with every service in it and both cleanups. Partly there, the button says what it
// adds. Taking it off removes only what the package added (a second cleanup goes back to one); services picked one by one
// stay unless the customer confirms, and Undo puts the list back exactly as it was.
function pkState() { const pk = ON().package; if (!pk) return null;
  const miss = pk.ids.filter(off).filter(id => { const x = S.sel.find(y => y.id === id); return !x || (off(id).twice && x.times !== 2); });
  return { pk, full: !miss.length, some: miss.length < pk.ids.filter(off).length, miss }; }
const pkMiss = st => listOf(st.miss.map(id => !off(id).twice ? off(id).name.toLowerCase() : S.sel.some(y => y.id === id) ? 'a second cleanup (spring and fall)' : 'spring and fall cleanups'));
function pkButton() { const st = pkState(); if (!st) return '';
  let h = `<button class="pkg" data-pkg="1" aria-pressed="${st.full}"><b>${st.full ? '✓ ' + esc(st.pk.label) : st.some ? '+ Complete my package' : '+ ' + esc(st.pk.label)}</b><span>${st.some && !st.full ? 'Adds ' + esc(pkMiss(st)) + '. ' : ''}${esc(pkText(st.pk))}</span></button>`;
  if (S.pkAsk) h += `<div class="note" role="status" id="pkask">You picked these services one by one. Take all of them off your list?<div class="opts"><button type="button" data-pkrm="all">Remove them</button><button type="button" data-pkrm="keep">Keep them</button></div></div>`;
  if (S.pkUndo) h += `<div class="note undo" role="status">${esc(S.pkUndo.t)} <button class="lnk sm" data-pkundo="1">Undo</button></div>`;
  return h; }
// Keep original photos for detailed views and for browsers without AVIF.
function needPicture(n) {
  if (!n.img) return '';
  const thumb = /^img\/work\/(season|lawn|gardens|cleanup|sprinklers|project)\.webp$/.test(n.img)
    ? '<source type="image/avif" srcset="' + n.img.replace('.webp', '-card.avif') + '">' : '';
  return `<picture>${thumb}<img src="${esc(sized(n.img, 480))}" alt="" width="512" height="384" decoding="async" fetchpriority="low" style="object-position:${esc(n.imgPos || 'center')}"></picture>`;
}
// ---- 1: what do you need? six problem tiles, each opens a short list of services; "browse all" keeps the full menu
const serviceMenu = {
  season: ['Season plans', 'Mowing, beds & sprinklers'],
  lawn: ['Lawn care', 'Mowing, feeding & repair'],
  gardens: ['Gardens & trees', 'Beds, hedges & pruning'],
  cleanup: ['Yard cleanup', 'Spring, fall & storm debris'],
  irrigation: ['Irrigation', 'Start-ups, care & winterizing'],
  project: ['New projects', 'Patios, walls & planting']
};
function screenNeed(h) {
  if (S.back) h += `<div class="note back">Welcome back. Here’s the quote you started.</div>`;
  if (S.linkFail && !S.sel.length) h += `<div class="note back" role="status">That link couldn’t reopen a saved quote, so this is a new quote. Pick what you need below, or call <a href="tel:${TEL}">${PHONE}</a>.</div>`;
  const NEEDS = (ON().needs || []).slice().sort((a,b) => Number(b.id === 'lawn') - Number(a.id === 'lawn'));
  if (S.view === 'linked') S.view = 'all';
  if (S.view == null || (S.view && S.view !== 'all' && !NEEDS.some(n => n.id === S.view))) S.view = S.sel.length || !NEEDS.length ? 'all' : '';
  const need = S.view && S.view !== 'all' && NEEDS.find(n => n.id === S.view);
  if (S.view === '') {
    // the opening question (the banner shows it on the first visit; the heading stays for screen readers and returning visitors)
    h += `<h2 class="needq">What’s your Outside Concept?</h2><p class="needlead">Tap what you’d love for your yard.</p>`;
    h += '<div class="service-prompt">What can we help with?</div><div class="needs">' + NEEDS.map(n => {
      const [title, sub] = serviceMenu[n.id] || [n.title,n.sub || ''];
      return `<button class="need" data-need="${esc(n.id)}"><span class="ph">${needPicture(n)}</span><span class="nt"><b>${esc(title)}</b><small>${esc(sub)}</small></span><span class="next-arr" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 15 15 5M5 5h10v10"/></svg></span></button>`;
    }).join('') + '</div>';
    if (springOn()) h += `<div class="spring">🌱 ${esc(ON().spring.text)}</div>`;
    h += `<p class="browse"><button class="lnk" data-need="all">Know what you want? Browse all services ›</button></p>`;
    // stratas, commercial properties and property managers: no prices, a site walk and a written proposal (commercial.html)
    h += `<a class="biz" href="commercial${campaign ? '?' + esc(campaign) : ''}"><span><b>Strata, commercial or property manager?</b><small>A free site walk and a written proposal you can take to council.</small></span><span class="go" aria-hidden="true">›</span></a>` + proof();
  }
  if (need) {
    const ids = need.ids.filter(off), pk = ON().package;
    if (need.id === 'lawn') ids.sort((a,b) => Number(b === 'mow') - Number(a === 'mow'));
    h += `<div class="needhd"><h2>${esc(need.id === 'lawn' ? 'Lawn care' : need.title)}</h2>${need.note ? `<div class="note">${esc(need.note).replace(PHONE, `<a href="tel:${TEL}">${PHONE}</a>`)}</div>` : ''}<p>Pick one or more services.</p>${need.pkg ? `<p>${esc(cap(SEASON().label))}, billed per visit. Change or cancel any time with 14 days’ notice.</p>` : ''}</div>`;
    h += `<div class="tiles group-${esc(need.id)}">` + ids.map(id => tile(off(id))).join('') + `</div>`;
    if (need.pkg && pk) h += pkButton();
    if (need.pkg) h += timeline(tlRows([...ids, ...(pk ? pk.ids : [])]), 'Your season at a glance');
    h += baBlock(baFor(null, need.id), 2, 'Recent work');
    h += `<p class="browse"><button class="lnk" data-need="all">See all services ›</button></p>`;
  } else if (S.view === 'all') {
    if (NEEDS.length) h += `<p class="browse up"><button class="lnk" data-need="">‹ Help me choose</button></p>`;
    h += `<h2>All services</h2>`;
    const groups = [...new Set(P.offerings.map(o => o.group))], book = P.groupsBook || [];
    groups.filter(g => !book.includes(g)).forEach(g => {
      if (g === 'Season plans') {
        const pk = ON().package;
        h += `<div class="seasonhd"><h3>Season plans</h3><p>${esc(cap(SEASON().label))}, billed per visit. Change or cancel any time with 14 days’ notice.</p></div><div class="tiles">` + P.offerings.filter(o => o.group === g).map(tile).join('') + `</div>`;
        if (pk) h += pkButton();
      } else h += `<h3>${esc(g)}</h3><div class="tiles">` + P.offerings.filter(o => o.group === g).map(tile).join('') + `</div>`;
    });
    // projects: one row that opens (open when one is already picked, or outside the local area where projects are the main offer)
    const projs = P.offerings.filter(o => book.includes(o.group)), projOpen = S.projOpen != null ? S.projOpen : (mode() === 'far' || S.sel.some(x => book.includes(off(x.id).group)));
    h += `<details class="proj" id="proj"${projOpen ? ' open' : ''}><summary><span class="pt"><b>Patios, walls, new lawns and garden projects</b><small>${projs.length} project services · ${freeVisit() ? 'free site visit' : `${fee()} site assessment, credited to your project`}</small></span></summary>
      <div class="projhd"><h3>Projects and installs, ${esc(ON().projectName || '')}</h3><p>Every yard is different, so we price these on site. ${freeVisit() ? 'The site visit is free.' : `Book a ${fee()} assessment and we credit it to your project.`}</p></div>`;
    groups.filter(g => book.includes(g)).forEach(g => { h += `<h3>${esc(g)}</h3><div class="tiles">` + P.offerings.filter(o => o.group === g).map(tile).join('') + `</div>`; });
    h += `</details>`;
  }
  const n = S.sel.length;
  return { h, bar: S.view === '' && !n ? null : { main: n ? n + (n === 1 ? ' service' : ' services') : '', sub: n ? esc(listOf(S.sel.map(x => off(x.id).name))) : 'Tap a service to start', btn: n ? (pcNorm(S.pc) ? 'Continue' : 'Next') : 'Next', off: !n } };
}

// ---- 2: where is the property? decides instant price, range or outside the area
function areaLine(ar, raw) {
  if (!raw) return 'We’ll check service availability and pricing for your area.';
  if (!ar) return raw.replace(/\s/g, '').length >= 6 ? 'That postal code doesn’t look right (example: V9P 1A1).' : '';
  if (LOCAL().includes(raw.toUpperCase().replace(/\s/g, '').slice(0, 3))) return `✓ We serve ${esc(ar.name)}. Instant prices and free site visits.`;
  return ar.served ? `✓ ${esc(ar.name)}: we work in your area. We price maintenance from a few photos of your yard${ON().assessFree ? ', and site visits are free' : ''}.` : `${ar.name ? esc(ar.name) + ': w' : 'W'}e'll confirm we can get to you and take a quick look before pricing.`;
}
function screenWhere(h) {
  const pcN = pcNorm(S.pc);
  const first = off(S.sel[0].id);
  const summary = S.sel.length > 1 ? first.name + ' + ' + (S.sel.length-1) + ' more' : first.name;
  h += `<h2>Where is the property?</h2><div class="card location-card">
    <div class="job-preview">${first.img ? `<img src="${esc(sized(first.img,480))}" alt="" width="96" height="72">` : ''}
    <span><small>Your selection</small><b>${esc(summary)}</b></span><button class="lnk sm" type="button" data-back="1">Edit</button></div>
    <label class="l" for="pc">Postal code</label><input class="f pcin" id="pc" autocomplete="postal-code" autocapitalize="characters" maxlength="10" placeholder="V9P 1A1" value="${esc(S.pc)}" enterkeyhint="next">
    <div id="area" class="help" aria-live="polite">${areaLine(pcN ? areaOf(pcN) : null, S.pc)}</div><div class="err small" id="pcerr" role="alert"></div>
    <p class="help">Your name, phone and address are sent only when you submit the request.</p></div>`;
  return { h, bar: { main: '', sub: pcN ? esc(areaOf(pcN).name || pcN) : 'Enter your postal code', btn: 'Next', off: !pcN } };
}

// ---- 3: a couple of details, one service per screen
function sizeBlock(o, s, a) {
  const Z = P.sizes[o.size], look = Array.isArray(Z.look) && Z.look.length === Z.presets.length ? Z.look : null;
  // the same size as another service they already measured: say so, one tap to give a different one
  const src = s.shared && S.sel.some(x => x.id === s.shared) ? off(s.shared) : null;
  const shared = src ? `<p class="note shared" role="status">Using the same ${esc((src.sizeLegend || Z.legend || Z.label).toLowerCase())} as your ${esc(src.name.toLowerCase())}: <b>${num(s.q)} ${esc(unitOf(Z, s.q))}</b>. <button class="lnk sm inl" data-unshare="${o.id}">Different ${Z.unit === 'sq ft' ? 'area' : 'size'}</button></p>` : '';
  if (src) return shared;
  const os = !src && s.todo && s.todo.size && !s.noShare ? shareSrc(s) : null, oo = os && off(os.id);
  const offer = oo ? `<p class="note shared"><button type="button" class="btn ghost sm" data-share="${o.id}" data-src="${oo.id}">Use the same ${num(os.q)} ${esc(unitOf(Z, os.q))} as your ${esc(oo.name.toLowerCase())}?</button> <span class="muted small">Only if it’s the same area. Otherwise pick a size below.</span></p>` : '';
  const head = offer +  `<span class="l">${esc(Z.label)}${a.unsure ? ' <span class="muted small">(a rough guess is fine)</span>' : ''}</span>`;
  const qe = (S.qErr || {})[o.id];
  const numIn = `<span class="num"><input id="q-${o.id}" inputmode="numeric" data-q="${o.id}" value="${esc(qe ? qe.raw : s.todo && s.todo.size ? '' : s.q)}" aria-label="${esc(Z.label)} in ${esc(Z.unit)}"${qe ? ` aria-invalid="true" aria-describedby="qerr-${o.id}"` : ''}> ${esc(Z.unit)}</span>
    <div class="err small" id="qerr-${o.id}" role="alert">${qe ? esc(qe.msg) : ''}</div>`;
  const pressed = i => !s.unsure && !(s.todo && s.todo.size) && s.preset === i;
  const unsure = a.unsure ? `<button class="sz unsure" data-unsure="${o.id}" aria-pressed="${!!s.unsure}"><span class="ck" aria-hidden="true">✓</span><b>Not sure</b><span>We’ll measure at the visit</span></button>` : '';
  const guide = Z.guide ? `<figure class="szguide"><img src="${esc(Z.guide.img)}" alt="A sprinkler controller with its numbered stations highlighted" width="720" height="648" loading="lazy" decoding="async"><figcaption>${esc(Z.guide.t)}</figcaption></figure>` : '';
  if (!look) return head + guide + `<div class="presets" role="group" aria-label="${esc(Z.label)}">${Z.presets.map(([n, v], i) => `<button data-pre="${o.id}" data-i="${i}" aria-pressed="${pressed(i)}">${esc(n)}<br><small>${num(v)} ${esc(unitOf(Z, v))}</small></button>`).join('')}
        ${a.unsure ? `<button data-unsure="${o.id}" aria-pressed="${!!s.unsure}">Not sure</button>` : ''}${numIn}</div>${Z.help ? `<div class="help">${esc(Z.help)}</div>` : ''}`;
  // "3 or more" (a card marked more): ask for the real count, so seven trees never show the figure for three
  const more = !s.unsure && !(s.todo && s.todo.size) && (s.preset < 0 ? s.q > Z.presets[Z.presets.length - 1][1] && look[look.length - 1].more : look[s.preset] && look[s.preset].more);
  const ex = !s.unsure && !!S.exact[o.id], exact = !s.unsure && (ex || more || (!(s.todo && s.todo.size) && s.preset < 0));
  const on = i => pressed(i) && !ex, rd = '<i class="rd" aria-hidden="true"></i>';
  const q = o.sizeQ || Z.q || Z.label, lg = o.sizeLegend || Z.legend, legend = lg ? `<span class="legend"><i aria-hidden="true"></i>${esc(lg)}</span>` : '';
  const notSure = a.unsure ? `<button class="sz2" data-unsure="${o.id}" aria-pressed="${!!s.unsure}">${ICON.tape}<span><b>Not sure?</b><small>${isBook(o) ? 'We’ll measure at your free visit.' : 'We’ll work it out from your photos.'}</small></span>${rd}</button>` : '';
  const enter = `<button class="sz2" data-exact="${o.id}" aria-pressed="${ex}">${ICON.ruler}<span><b>Enter the exact ${Z.unit === 'sq ft' ? 'area' : 'size'}</b><small>Use your measurements.</small></span>${rd}</button>`;
  return offer + `<div class="szq"><div><span class="l">${esc(q)}</span><p class="help pick">${o.id === 'mow' ? 'Only the grass, not beds or driveway. Pick the closest size.' : 'Pick the closest match. A rough guess is fine.' + (Z.help ? ' ' + esc(Z.help) : '')}</p></div>${legend}</div>
      ${API&&o.id==='mow'&&!resumeCard?'<button type="button" class="measure-help" data-phone-help="measure">Not sure? Help me measure <span>Request a call</span></button>':''}
      <div class="szs n${look.length}${Z.render ? ' rnd' : ''}" role="group" aria-label="${esc(q)}">${Z.presets.map(([n, v], i) => `<button class="sz" data-pre="${o.id}" data-i="${i}" aria-pressed="${on(i)}">
        <span class="szimg"><img src="${esc(look[i].img)}" alt="" loading="lazy" decoding="async"></span>
        <span class="szt"><b>${esc(n)}</b>${rd}</span><span class="szd">${esc(look[i].t)}</span>${look[i].q === false ? '' : `<small>About ${num(v)} ${esc(unitOf(Z, v))}</small>`}</button>`).join('')}</div>
      <div class="szx${notSure ? '' : ' one'}">${notSure}${enter}</div>
      ${exact || qe ? `<div class="exact"><label class="small" for="q-${o.id}">${more && !ex ? 'How many exactly?' : ex ? 'Your measurement' : 'Your size'}</label>${numIn}</div>` : ''}`;
}
// a typed size: a whole positive number, with commas as thousands separators allowed (5,000 or 5000). Anything else
// ("25 x 40", "5k", "-10", text, blank, more than we price online) gets a plain message and changes nothing.
function sizeOf(raw, max, unit) {
  const t = String(raw == null ? '' : raw).trim();
  if (!t) return { err: 'Enter a number, or choose Not sure.' };
  if (/x|×|\*/i.test(t)) return { err: `Enter one number for the total ${unit === 'sq ft' ? 'area (length × width worked out)' : 'size'}, for example 1,000.` };
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(t)) return { err: 'Enter a whole number, like 5000 or 5,000 (no letters or minus signs).' };
  const v = Math.round(+t.replace(/,/g, ''));
  if (v < 1) return { err: 'Enter a number above zero.' };
  if (v > max) return { err: `That’s more than we price online (up to ${num(max)} ${unit}). Choose Not sure, or call us.` };
  return { v };
}
// small line icons for the two extra size choices
const ICON = {
  tape: '<svg viewBox="0 0 36 36" class="ico" aria-hidden="true" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="M5 27h16a3 3 0 0 0 3-3v-7a10 10 0 1 0-20 0v8q0 2 1 2Z" fill="#e5f2df"/><circle cx="14" cy="17" r="5.6" fill="#fff"/><path d="M14 14v3l2 1M24 22h8v5H20M28 22v2M32 20v9"/></svg>',
  ruler: '<svg viewBox="0 0 36 36" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-43 18 18)"><rect x="3" y="12" width="30" height="12" rx="2" fill="#e5f2df"/><path d="M8 12v6m5-6v3m5-3v6m5-6v3m5-3v6"/></g></svg>'
};
// ---- pictures that explain: icons for what's included, our own before-and-after photos, the season at a glance,
// what to photograph, and what happens after sending. All drawn here (no extra requests) except the job photos.
const LG = '#e5f2df', svgI = (p, cls, vb) => `<svg viewBox="${vb || '0 0 24 24'}" class="${cls || 'ii'}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const INC = {
  mow: `<path d="M4 15h11l2-4H6z" fill="${LG}"/><circle cx="7" cy="18" r="2"/><circle cx="15" cy="18" r="2"/><path d="M17 11l4-7"/>`,
  edge: `<path d="M12 3v8"/><path d="M6 11h12a6 6 0 0 1-12 0z" fill="${LG}"/><path d="M3 21h18"/>`,
  blow: `<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>`,
  haul: `<path d="M2 7h11v9H2z" fill="${LG}"/><path d="M13 10h4l3 3v3h-7z"/><circle cx="6" cy="17.5" r="1.8" fill="#fff"/><circle cx="16" cy="17.5" r="1.8" fill="#fff"/>`,
  weed: `<path d="M12 21v-9M12 12c0-4-3-6-7-6 0 4 3 6 7 6zM12 12c0-4 3-6 7-6 0 4-3 6-7 6z" fill="${LG}"/><path d="M8 21h8"/>`,
  leaf: `<path d="M5 19C5 10 11 5 20 4c-1 9-6 15-15 15z" fill="${LG}"/><path d="M5 19l9-9"/>`,
  prune: `<circle cx="6" cy="18" r="2.6"/><circle cx="12.5" cy="20" r="2.6"/><path d="M7.8 16 19 4.5M11 17.7l8-8.2"/>`,
  flower: `<circle cx="12" cy="5.5" r="2.4" fill="${LG}"/><circle cx="15.5" cy="9" r="2.4" fill="${LG}"/><circle cx="12" cy="12.5" r="2.4" fill="${LG}"/><circle cx="8.5" cy="9" r="2.4" fill="${LG}"/><path d="M12 15v6"/>`,
  water: `<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" fill="${LG}"/>`,
  check: `<rect x="5" y="4" width="14" height="17" rx="2" fill="${LG}"/><path d="M9.5 4h5v3h-5zM9 13l2 2 4-4"/>`,
  clock: `<circle cx="12" cy="12" r="8.5" fill="${LG}"/><path d="M12 7.5V12l3 2"/>`,
  rake: `<path d="M12 3v12M6 15h12M7 15v4M10 15v4M14 15v4M17 15v4"/>`,
  dig: `<path d="M20 4l-9 9"/><path d="M11 13l-2-2-5 5 1.5 3.5L9 21l5-5z" fill="${LG}"/><path d="M18 2l4 4"/>`,
  stone: `<path d="M3 18c0-4 3-7 7-7 2-3 7-3 9 1 2 1 3 3 2 6z" fill="${LG}"/>`,
  soil: `<path d="M2 19c3-8 6-11 10-11s7 3 10 11z" fill="${LG}"/><path d="M8 15h1.5M12.5 12h1.5M14.5 16h1.5"/>`,
  tree: `<path d="M12 21v-6"/><path d="M12 3c-4 0-6 3-6 6s2 6 6 6 6-3 6-6-2-6-6-6z" fill="${LG}"/>`,
  camera: `<rect x="3" y="7" width="18" height="13" rx="2" fill="${LG}"/><path d="M8 7l2-3h4l2 3"/><circle cx="12" cy="13.5" r="3.4" fill="#fff"/>`,
  plus: `<circle cx="12" cy="12" r="9" fill="${LG}"/><path d="M12 8v8M8 12h8"/>`,
  note: `<path d="M5 3h10l4 4v14H5z" fill="${LG}"/><path d="M9 11h6M9 15h6"/>`,
  flag: `<path d="M6 21V4"/><path d="M6 4h11l-2 4 2 4H6" fill="${LG}"/>`,
  feed: `<path d="M5 8h14l-3 7H8z" fill="${LG}"/><path d="M12 8V4M9 19h.01M12 20h.01M15 19h.01"/>`,
  aerate: `<path d="M3 10h18"/><path d="M6 13v4M10 13v6M14 13v4M18 13v6"/><path d="M3 6c3-2 6 2 9 0s6-2 9 0"/>`,
  saw: `<path d="M3 15 15 3l3 3L6 18z" fill="${LG}"/><path d="M6 12l1.2 1.2M9 9l1.2 1.2M12 6l1.2 1.2M17 7l4 4"/>`,
  bed: `<path d="M3 11h18v8H3z" fill="${LG}"/><path d="M3 15h18M8 11c0-3 2-5 2-5M15 11c0-3 2-5 2-5"/>`,
  lawn: `<path d="M3 20h18M5 20c0-4 1-7 3-9M9 20c0-5 1-8 0-12M13 20c0-4 2-7 4-8M17 20c0-3 1-5 3-6"/>`
};
// a service's own list for the level shown, with the full wording behind "Full details"
function included(o, s) {
  // Never advertise a default tier's scope when the customer has not chosen it.
  if (prefLevel(o) && !o.tiers[s.pref]) return '';
  const tier = (o.pref && s.pref) || s.tier;
  // "{zones}" in a plan's wording is the customer's own zone count
  const full = String((o.tierScope || {})[tier] || o.scope || '').replace('{zones}', num(s.q) + ' ' + unitOf(P.sizes[o.size] || { unit: 'zones' }, s.q)), tiered = o.incl && !Array.isArray(o.incl);
  const I = Array.isArray(o.incl) ? o.incl : tiered ? (o.incl[tier] || o.incl.S || Object.values(o.incl)[0]) : null;
  const more = full ? `<details><summary>${I ? 'Full details' : 'What’s included'}</summary><p>${esc(full)}</p></details>` : '';
  if (!I) return more;
  const tn = prefLevel(o) ? prefTitle(o, tier) : OCQ.TIER_NAME[o.incl[tier] ? tier : 'S'] || '';
  const hd = !tiered ? 'What’s included' : o.pref && s.pref ? `${tn} usually includes` : isBook(o) || !asksTier(o) ? 'What’s usually included' : `${tn} includes`;
  return `<div class="incl"><span class="l">${esc(hd)}</span><ul>${I.map(x => { const [k, t] = String(x).split('|'); return `<li>${svgI(INC[k] || INC.check)}<span>${esc(t)}</span></li>`; }).join('')}</ul>${more}</div>`;
}
const asksTier = o => { const l = lines().find(x => x.id === o.id), a = l && asks(l); return !!(a && a.tiers); };
// our own jobs: the best match for a service (or a need), a before and an after side by side
function baFor(id, need) { return (ON().ba || []).filter(b => need ? (b.needs || []).includes(need) : b.ids.includes(id)).sort((a, b) => need ? 0 : a.ids.indexOf(id) - b.ids.indexOf(id)); }
function baBlock(list, max, title) {
  list = list.slice(0, max); if (!list.length) return '';
  const im = (b, w) => `<span><img src="img/ba/${esc(b.id)}-${w}.webp" alt="${w === 'before' ? 'Before' : 'After'}: ${esc(b.t.toLowerCase())}" width="720" height="540" loading="lazy" decoding="async"><i class="${w}">${w === 'before' ? 'Before' : 'After'}</i></span>`;
  return `<div class="ba"><span class="l">${esc(title || 'Our work')}</span>${list.map(b => `<figure><div class="bai">${im(b, 'before')}${im(b, 'after')}</div><figcaption>${esc(b.t)}</figcaption></figure>`).join('')}</div>`;
}
// the season at a glance: one bar per service, March to November
function tlRows(ids) { const TL = SEASON().timeline; if (!TL) return [];
  return TL.rows.filter(r => ids.includes(r.id)).map(r => { const x = S.sel.find(y => y.id === r.id); return Object.assign({}, r, { seg: (x && r.tierSeg && r.tierSeg[x.tier]) || r.seg, d: (x && r.tierD && r.tierD[x.tier]) || r.d }, x && off(x.id).twice && x.times !== 2 ? { d: 'spring or fall' } : {}); }); }
function timeline(rows, title) {
  const TL = SEASON().timeline; if (!TL || !rows.length) return '';
  const pc = m => (Math.max(3, Math.min(12, m)) - 3) / 9 * 100;
  return `<div class="tl"><span class="l">${esc(title)}</span><div class="tlg" role="img" aria-label="${esc(rows.map(r => r.t + ', ' + r.d).join('; '))}">
    <div class="tlm" aria-hidden="true"><span></span>${['Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'].map(m => `<span>${m}</span>`).join('')}</div>
    ${rows.map(r => `<div class="tlr" aria-hidden="true"><span class="tln"><b>${esc(r.t)}</b> <small>${esc(r.d)}</small></span><span class="tlb">${r.seg.map(([a, b]) => `<i style="left:${pc(a).toFixed(1)}%;width:${(pc(b) - pc(a)).toFixed(1)}%"></i>`).join('')}</span></div>`).join('')}</div>
    <p class="help">${esc(TL.note || '')}</p></div>`;
}
// what to photograph, with a tip for the kinds of work being priced
const PGI = {
  wide: `<rect x="3" y="9" width="42" height="30" rx="4" fill="#fff"/><path d="M8 33h32"/><path d="M13 33v-7l6-5 6 5v7z" fill="${LG}"/><circle cx="33" cy="26" r="4.5" fill="${LG}"/><path d="M33 30.5V33M3 15V11a2 2 0 0 1 2-2h4M39 9h4a2 2 0 0 1 2 2v4"/>`,
  angle: `<rect x="3" y="14" width="28" height="21" rx="3"/><rect x="16" y="8" width="28" height="21" rx="3" fill="#fff"/><path d="M21 25v-5l4-3 4 3v5z" fill="${LG}"/><path d="M33 25h7M8 42c8 3 24 3 32-1M36 38l4 3-4 3"/>`,
  close: `<circle cx="20" cy="20" r="13" fill="#fff"/><path d="M29.5 29.5 42 42" stroke-width="3.2"/><path d="M14 26c0-7 4-11 12-12-1 8-5 12-12 12z" fill="${LG}"/><path d="M14 26l7-7"/>`,
  access: `<path d="M6 43V9M42 43V9M3 43h42"/><path d="M10 15h13v25H10z" fill="${LG}"/><path d="M10 22h13M10 31h13M28 27h10M34 23l4 4-4 4"/>`
};
function photoGuide(L) {
  const G = PHOTOS().guide; if (!G) return '';
  const tips = [...new Set(L.filter(l => l.check).map(l => (PHOTOS().tips || {})[l.o.size]).filter(Boolean))];
  return `<div class="pg"><span class="l">What to photograph</span><ol>${G.map(g => `<li>${svgI(PGI[g.k] || '', 'pgi', '0 0 48 48')}<b>${esc(g.t)}</b><small>${esc(g.d)}</small></li>`).join('')}</ol>${tips.map(t => `<p class="help tip">${esc(t)}</p>`).join('')}</div>`;
}
// after sending: the steps from here, the first ones already done
function nextSteps(T, L) {
  const visitIn = T.book.some(l => !l.outside), instant = T.once.lines.length || T.visit.lines.length, plan = T.visit.lines.length || T.once.lines.some(l => l.per === 'year');
  const onlyOut = T.book.length && T.book.every(l => l.outside) && !instant && !T.check.length;
  const st = [{ t: 'Request sent', d: 'Reference ' + S.ref, done: true }];
  st.push(S.sent.texted ? { t: 'We texted you', d: 'From ' + PHONE + '. Save the number: that’s us.', done: true } : { t: onlyOut ? 'We reply' : 'We get in touch', d: onlyOut ? 'Honestly: whether we can help, or who we’d recommend.' : S.sent.c.ph&&!S.sent.c.em?'Within one business day by phone.':S.sent.c.em&&!S.sent.c.ph?'Within one business day by email.':'Within one business day, by phone or email.' });
  if (T.check.length) st.push({ t: 'Send 3–4 photos', d: S.sent.texted ? 'Just reply to our text.' : 'Text them to ' + PHONE + '.' }, { t: 'Your price', d: 'Within one business day of your photos.' });
  if (S.sent.c.wh === PRICING_ONLY) {
    st.push({ t: 'Pricing information', d: instant&&!T.check.length&&!T.book.length?'Your price is shown above. We’ll reconfirm it if you decide to proceed. No work is booked.':'We’ll confirm any remaining information needed for your price. No visit or work is booked.' });
    return nextStepsList(st);
  }
  if (visitIn) st.push({ t: 'Your site visit', d: S.sent.pendingVisit ? 'We’ll check availability and confirm a time with you.' : S.sent.visit ? S.sent.visit + '. We confirm the arrival time.' : 'At a time that suits you.' }, { t: 'Your written price', d: 'Sent after the visit.' });
  if (S.sent.nativeReview) st.push({ t: 'Review your official estimate', d: 'We’ll send your Homeworks estimate. A saved card is required to accept.' }, { t: 'Agree on service', d: 'Work starts after you accept the estimate, we verify your card and we confirm availability.' });
  else if (mowingPaymentScope(L, T)) st.push({ t: 'Your estimate', d: 'We’ll check the details and send it from Homeworks, our estimate system.' }, { t: 'Accept it and save your card', d: 'Then we confirm your start date. No card on file, no booking.' });
  else if (!onlyOut && paidEstimate(L)) st.push({ t: 'Before paid work', d: 'Accept your estimate in Homeworks with a card on file. We’ll confirm a start date with you.' });
  return nextStepsList(st);
}
function nextStepsList(st) {
  const now = st.findIndex(x => !x.done);
  return `<div class="card nx"><h2>What happens next</h2><ol class="steps">${st.map((x, i) => `<li class="${x.done ? 'done' : i === now ? 'now' : ''}"><span class="n" aria-hidden="true">${x.done ? '✓' : i + 1}</span><span><b>${esc(x.t)}</b><small>${esc(x.d)}</small>${x.done ? '<span class="sr-only"> (done)</span>' : ''}</span></li>`).join('')}</ol></div>`;
}
// small drawings for the yard questions
const FPIC = (() => {
  const slope = y => { const yt = y[0] + (y[1] - y[0]) * 40 / 56; return `<path d="M4 ${y[0]}L60 ${y[1]}V38H4z" fill="${LG}"/><path d="M44 ${yt.toFixed(1)}v-5"/><circle cx="44" cy="${(yt - 9).toFixed(1)}" r="4.2" fill="#fff"/>`; };
  const fence = (a, b) => `<path d="M3 36h58"/><path d="M4 12v24M4 18h${a - 4}M4 28h${a - 4}M${a} 10v26M${b} 10v26M${b} 18H60M${b} 28H60M60 12v24"/>`;
  const blades = (h, n) => Array.from({ length: n }, (_, i) => { const x = 8 + i * (48 / (n - 1)); return `M${x.toFixed(1)} 34q${i % 2 ? 2 : -2} -${h / 2} ${i % 2 ? 1 : -1} -${h}`; }).join('');
  return {
    'slope:flat': slope([30, 30]), 'slope:moderate': slope([34, 22]), 'slope:steep': slope([37, 8]),
    'access:direct': fence(16, 48) + `<path d="M23 23h18M37 19l4 4-4 4"/>`,
    'access:restricted': fence(28, 36) + `<path d="M29 23h6"/><path d="M8 36v-4h6v-4h6" stroke-width="1.4"/>`,
    'condition:light': `<path d="M4 34h56"/><path d="${blades(5, 9)}"/>`,
    'condition:normal': `<path d="M4 34h56"/><path d="${blades(11, 9)}"/>`,
    'condition:heavy': `<path d="M4 34h56"/><path d="${blades(26, 11)}"/><path d="M20 30c0-4 2-6 6-6-1 4-3 6-6 6zM44 31c0-4 2-6 6-6-1 4-3 6-6 6z" fill="${LG}"/>`,
    'ground:normal': `<path d="M4 12h56v24H4z" fill="#f3ece0"/><path d="M4 12h56" stroke-width="3" stroke="${'#8fbf7f'}"/><path d="M14 22h.01M30 28h.01M46 20h.01M22 31h.01M52 30h.01"/>`,
    'ground:roots': `<path d="M4 12h56v24H4z" fill="#f3ece0"/><path d="M4 12h56" stroke-width="3" stroke="#8fbf7f"/><path d="M12 13c3 6-2 9 4 17M28 13c-2 6 4 9 0 20M46 13c5 5-1 9 6 15M28 22c4 0 6 2 9 1"/>`,
    'ground:rock': `<path d="M4 12h56v24H4z" fill="#f3ece0"/><path d="M4 12h56" stroke-width="3" stroke="#8fbf7f"/><ellipse cx="16" cy="24" rx="6" ry="4" fill="#fff"/><ellipse cx="34" cy="29" rx="7" ry="4.5" fill="#fff"/><ellipse cx="49" cy="20" rx="5" ry="3.5" fill="#fff"/>`
  };
})();
function banner(o, s, tierName) { const ban = (o.tierImg && o.tierImg[(o.pref && s.pref) || s.tier]) || o.img; const pos = ban === o.img && o.imgPos ? ` style="object-position:${esc(o.imgPos)}"` : ''; return ban ? `<img class="ban" src="${esc(sized(ban, 1000))}" alt="${esc(o.name)}${tierName ? ' — ' + tierName : ''}" loading="lazy" decoding="async"${pos}>` : ''; }
// one line's price as the customer sees it: [big figure, small print]
// Published Foundation/Signature work-budget examples only; never infer a Premier price.
function levelFig(l, t) {
  if (!l.range || !t || !l.o.pref || !l.o.tiers || !l.o.tiers[t]) return '';
  const ks = Object.keys(l.o.tiers), i = ks.indexOf(t);
  return i === 0 ? 'about ' + money0(l.range[0]) : i === 1 ? 'about ' + money0(l.range[1]) : '';
}
function shown(l) {
  const o = l.o;
  if (l.included) return ['Included', 'in your ' + l.planName + ', no extra charge'];
  if (l.outside) return ['Service area review', 'we’ll confirm coverage'];
  if(l.largeLawn) return ['Personalized estimate', 'large lawn — we’ll confirm the scope'];
  if (l.book || l.check) {
    if (o.id === 'edging' && !l.s.pref) return ['Choose an edging type', 'natural recut, flexible edging or brick border'];
    if (l.range) { const both = o.per === 'visit' ? ', per visit' : l.times === 2 || (o.twice && l.s.times === 2) ? ', both visits' : '';
      const lv = levelFig(l, l.s.pref), tn = lv ? OCQ.TIER_NAME[l.s.pref] + ', ' : '';
      return [lv || rangeTxt(l.range), tn + (l.s.unsure ? exampleOf(o) + ', plus GST' : l.fx && l.fx.heavy ? 'budget example, plus GST; yours is likely higher' : 'work budget example, plus GST') + both]; }
    return l.book ? ['Priced on site', visitShort()] : ['Priced from photos', 'free photo review'];
  }
  // the only one-time line, under its own visit minimum: lead with what the visit costs (the estimate's figure)
  if (o.per !== 'visit' && o.per !== 'year') { const T = OCQ.totals(P, lines()); if (T.once.minTop && T.once.floorSvc && T.once.floorSvc === o.svc && T.once.lines.length === 1) { const pr = pendRec(); return [money(T.once.floor), `a visit, plus GST · ${money(l.sell)} ${pr.length ? pendText(pr) : 'with mowing or garden care'}`]; } }
  const zn = l.s.unsure && o.unsureZones ? `, for ${num(l.q)} zones (we count yours at the first visit)` : '';
  return [money(l.sell), (o.per === 'visit' ? 'per visit, plus GST' : o.per === 'year' ? 'per year, plus GST' : l.times === 2 ? '2 visits, plus GST' : 'plus GST') + zn];
}
// the size a "Not sure" range is worked out for, said plainly
function exampleOf(o) { const Z = P.sizes[o.size], pr = Z.presets[Math.min(o.firstPreset ? 0 : 1, Z.presets.length - 1)]; return `example for about ${num(pr[1])} ${unitOf(Z, pr[1])}`; }
// one-time work under the job minimum: what it actually comes to, on its own and with the rest of the order
// recurring work on this request that isn't priced yet (waiting for a site visit or photos): it will waive the one-time
// minimum once confirmed, but until then the minimum applies (OC-15)
const pendRec = L => (L || lines()).filter(l => (l.book || l.check) && !l.outside && (l.o.per === 'visit' || l.o.per === 'year'));
const pendName = P0 => listOf(P0.map(l => l.o.name.toLowerCase().replace(/ visits$/, '')));
const pendText = P0 => 'once your ' + pendName(P0) + (P0.length > 1 ? ' are' : ' is') + ' confirmed';
// the service whose visit minimum applies (the line carrying it)
function floorName(T) { const l = T.once.lines.find(x => x.o && x.o.svc === T.once.floorSvc) || T.once.lines[0]; return (l && (l.name || (l.o && l.o.name))) || 'this service'; }
function minNote(l, T) {
  if (l.book || l.check || l.o.per === 'visit' || !(P.online && P.online.jobMin && P.job_min)) return '';
  const T1 = OCQ.totals(P, [l]);
  if (T.once.minTop && T.once.floorSvc) return `<p class="help mint"><b>A visit with ${esc(floorName(T).toLowerCase())} has a ${money(T.once.floor)} minimum</b>, because the trip and setup are the same however small the lawn: <b>${money(T.once.total)} including GST</b>${T.once.lines.length > 1 ? ' for your one-time work' : ''}. Other one-time work on the same visit counts toward it. ${pendRec().length ? `Your ${esc(pendName(pendRec()))} ${pendRec().length > 1 ? 'are' : 'is'} still to be priced, so this minimum applies until ${pendRec().length > 1 ? 'they are' : 'it is'} confirmed; then it’s the usual price${T.once.lines.length === 1 ? ' (' + money(l.sell) + ' plus GST)' : ''}.` : `With mowing, garden care or a yearly plan, it’s the usual price${T.once.lines.length === 1 ? ' (' + money(l.sell) + ' plus GST)' : ''}. A free site visit or a photo estimate doesn’t count until that work is booked.`}</p>`;
  if (T.once.minTop) return `<p class="help mint"><b>One-time work has a ${money(P.job_min)} minimum.</b> Your one-time work comes to ${money(T.once.sub)}, so the minimum applies: <b>${money(T.once.total)} including GST</b>. Another one-time service would count toward the minimum.</p>`;
  if (T1.once.minTop) return `<p class="help mint">On its own this would be ${money(T1.once.total)} including GST (our ${money(T1.once.floor)} minimum${T1.once.floorSvc ? ' for a visit with ' + esc(l.o.name.toLowerCase()) : ''}). ${T.once.floor < T1.once.floor ? 'With your mowing, garden care or yearly plan, that minimum doesn’t apply.' : 'Your one-time work is already over that minimum.'}</p>`;
  return '';
}
function confirmHow(l) {
  if (l.outside) return `We do site visits from ${esc(ON().projectName || 'Nanaimo to Qualicum Beach')}. Send your details anyway and we'll tell you honestly whether we can help or who we'd recommend.`;
  if (l.book) return `We confirm the full price at ${freeVisit() ? 'a free' : 'a'} site visit, including applicable site requirements, delivery and disposal, before work starts.`;
  if (l.largeLawn) return 'We price lawns over 20,000 sq ft from a few photos (no charge), so the price fits the time it really takes.';
  if (l.check) return l.o.photo || l.byAns ? 'We confirm the full price from photos (no charge), including applicable materials, delivery, disposal and access.' : `Outside ${esc(LOCAL_NAME())} we confirm the price from a few photos (no charge).`;
  return '';
}
function factorQuestions(fq) {
  return fq.map(k => { const F = P.factorLabels[k]; return `<div class="q"><span class="l">${esc(F.label)}</span><div class="opts fps" role="group" aria-label="${esc(F.label)}">${F.opts.map(([v, t]) => { const [a, b] = String(t).split(' — ');
      return `<button class="fp" data-f="${k}" data-v="${v}" aria-pressed="${S.f[k] === v}">${FPIC[k + ':' + v] ? svgI(FPIC[k + ':' + v], 'fpi', '0 0 64 40') : ''}<b>${esc(a)}</b>${b ? `<small>${esc(b)}</small>` : ''}</button>`; }).join('')}</div></div>`; }).join('');
}
function screenDetails(h, L) {
  const ds = detailSteps(), id = ds[S.di];
  if (id === 'yard') {
    const fq = factorsNeeded();
    const who = L.filter(l => !l.book && !l.check && (l.o.factors || []).some(k => fq.includes(k))).map(l => l.name);
    h += `<h2>${fq.includes('slope') && fq.includes('access') ? 'Slope and access' : 'About the yard'}</h2><p class="help">These apply to ${esc(listOf(who))}.</p><div class="card">${factorQuestions(fq)}
      <p class="help">These change the time on site, so they change the price.</p></div>`;
    return { h, bar: Object.assign(barSum(L, OCQ.totals(P, L)), { btn: outcomeBtn(L) }) };
  }
  const l = L.find(x => x.id === id), o = l.o, s = l.s, a = asks(l), todo = pending(l), T = OCQ.totals(P, L);
  const [big, small] = todo === 'size' ? ['Pick a size', l.book || l.check ? 'to help us price your request' : 'to see your price'] : shown(l);
  // the count is of services only: the yard screen comes and goes with the answers, so it is never counted
  const sv = ds.filter(x => x !== 'yard');
  h += `<h2>${esc(o.name)}${sv.length > 1 ? ` <span class="muted small">${sv.indexOf(id) + 1} of ${sv.length}</span>` : ''}</h2>`;
  h += `<div class="card svc" id="c-${o.id}">${banner(o, s, l.tierName)}<div class="hd"><p class="lead">${esc(o.lead)}</p><div class="price${l.book || l.check ? ' bkp' : ''}">${esc(big)}<small>${esc(small)}</small></div></div>`;
  if (l.book || l.check) h += `<p class="help">${confirmHow(l)}</p>`;
  if (o.includes && !o.incl) h += `<p class="inc"><span aria-hidden="true">✓</span> ${esc(o.includes)}</p>`;
  if (a.twice) h += `<div class="q"><span class="l">How many cleanups?</span><div class="opts" role="group" aria-label="How many cleanups"><button data-times="${o.id}" data-v="1" aria-pressed="${(s.times || 1) === 1}">Once</button><button data-times="${o.id}" data-v="2" aria-pressed="${s.times === 2}">Spring and fall (2 visits)</button></div></div>`;
  const oneLawn = o.id === 'mow' && S.sel.length === 1;
  const folded = oneLawn && todo !== 'size' && !s.unsure && !s.shared && S.sizeEdit !== s && !S.exact[id] && s.preset >= 0;
  if (folded) {
    const Z = P.sizes[o.size];
    h += `<button type="button" class="size-choice" data-resize="${o.id}"><span><small>Lawn size</small><b>${esc(Z.presets[s.preset][0])} · ${num(s.q)} sq ft</b></span><span>Change</span></button>`;
  } else if (a.size) h += sizeBlock(o, s, a);
  if (a.qs && a.qs.length && !(oneLawn && todo === 'size')) h += askBlock(l, a);
  if (oneLawn && todo !== 'size') {
    const factors = factorsNeeded();
    if (inlineSlope(factors)) h += factorQuestions(factors);
  }
  if (a.pref) h += prefBlock(o, s);
  if (l.fx.depth && o.m === 'area' && !s.unsure && todo !== 'size') { const [d0, d1] = l.fx.depth, yd = d => (s.q * d / 324).toFixed(1);
    h += `<p class="help mat">About <b>${yd(d0)} to ${yd(d1)} yd³</b> of mulch for ${num(s.q)} sq ft (${d0} to ${d1} in of new mulch). Mulch works best about 2 to 3 in deep in all, kept clear of stems and trunks, so we check what’s there before adding more.${d1 < 3 && l.range ? ' The typical range assumes about 3 in, so a top-up often comes in lower.' : ''}</p>`; }
  if (todo !== 'size') {
  if (!l.book && !l.check) h += minNote(l, T);
  if (a.tiers) h += `<span class="l">Choose a level</span><div class="tiers" role="group" aria-label="Level">${(() => { const cur = OCQ.line(E, o, s.tier, s.q, S.f).sell, each = l.times === 2 ? ' each visit' : '';
    return Object.keys(o.tiers).map(t => { const p = OCQ.line(E, o, t, s.q, S.f), d = Math.round((p.sell - cur) * 100) / 100;
      return `<button class="tier" data-tier="${o.id}" data-t="${t}" aria-pressed="${s.tier === t}"><b>${OCQ.TIER_NAME[t]}</b><span>${esc(o.tiers[t])}</span>${l.check ? '' : `<em>${money(p.sell)}${each ? `<small>${each}</small>` : ''}</em>${s.tier === t ? '<i class="dl on">Your choice</i>' : !l.check && d ? `<i class="dl">${d > 0 ? money(d) + ' more' : money(-d) + ' less'}${each}</i>` : ''}`}</button>`; }).join(''); })()}</div>`;
  if (a.tiers && !l.check) h += planCompare(o, s);
  if (a.freq) h += `<div class="q"><span class="l">How often?</span><div class="opts" role="group" aria-label="How often"><button data-freq="${o.id}" data-v="1w" aria-pressed="${l.freq !== '2w'}">Weekly · ${money(OCQ.line(E, o, s.tier, s.q, S.f, { freq: '1w' }).sell)}</button><button data-freq="${o.id}" data-v="2w" aria-pressed="${l.freq === '2w'}">Every 2 weeks · ${money(OCQ.line(E, o, s.tier, s.q, S.f, { freq: '2w' }).sell)}</button></div>
    ${l.freq === '2w' ? `<p class="help">Every two weeks the grass is longer at each visit, so each visit is ${o.biweekly}× the weekly price. No extra first-cut charge.</p>` : ''}</div>`;
  if (a.first) h += `<div class="q first"><span class="l">Is this the first cut of the season, or has it been more than two weeks?</span>
    <div class="opts" role="group" aria-label="First cut of the season"><button data-first="${o.id}" data-v="1" aria-pressed="${!(s.todo && s.todo.first) && !!l.first}">Yes, the grass is long</button><button data-first="${o.id}" data-v="0" aria-pressed="${!(s.todo && s.todo.first) && !l.first}">No, it's been cut recently</button></div>
    <p class="help"><b>Regular visits ${money(l.sell)}.</b> For long grass, the first visit is ${money(l.firstSell || l.sell * o.firstCut)} (${o.firstCut}×, once).</p></div>`;
  if (!l.book && !l.check && o.per === 'visit') h += '<p class="help">Billed per visit.</p>';
  }
  h += `<div class="err small" id="dterr" role="alert"></div>` + included(o, s) + baBlock(baFor(o.id), 1, 'Our work');
  h += `<p class="rmrow"><button class="lnk sm rm" data-rm="${o.id}">Don’t want ${esc(o.name.toLowerCase())}? Remove it</button></p>`;
  h += (l.flags && l.flags.length ? `<div class="note">${l.flags.map(esc).join('<br>')}</div>` : '') + `</div>`;
  const last = S.di + 1 >= ds.length, sum = !l.book && !l.check && (T.once.total || T.visit.total) ? barSum(L, T) : { main: esc(big), sub: esc(small) };
  const hint = oneLawn && todo && todo !== 'size' && !l.book && !l.check ? esc(big) : '';
  return { h, bar: todo ? { main: hint, sub: hint ? 'per visit, plus GST' : todo === 'size' ? 'Pick the closest size' + (a.unsure ? ' or Not sure' : '') : todo === 'ask' ? 'Answer the questions above' : 'Is the grass long?', btn: hint ? 'Next question' : last ? outcomeBtn(L) : 'Next', guide: !!hint, off: !hint }
    : Object.assign(sum, { btn: last ? outcomeBtn(L) : nextName(ds[S.di + 1]) }) };
}
// Show the visits actually included. The binding plan price is already above.
function planCompare(o, s) {
  const C=o.compare && o.compare[s.tier];
  if(!C)return '';
  const visits=Object.entries(C).map(([id,n])=>(n>1?n+' × ':'')+off(id).name.toLowerCase());
  // the same visits added to THIS request instead of the plan (one visit minimum at most, with the rest of the order):
  // the exact change today. Separate bookings on other days are a different comparison and never called a saving here (OC-15)
  const cur = OCQ.totals(P, lines()), rest = lines().filter(l => l.o.id !== o.id && !(C[l.o.id] && l.included));
  const vis = Object.entries(C).flatMap(([id, n]) => { const v = off(id), x = OCQ.line(E, v, 'X', s.q, S.f); x.o = v; return Array.from({ length: n }, () => x); });
  const alt = OCQ.totals(P, rest.concat(vis)), curPre = cur.once.pre, altPre = alt.once.pre, d = Math.round((altPre - curPre) * 100) / 100;
  const diff=d>0?'costs less than':d<0?'costs more than':'is the same price as';
  return `<p class="help cmp"><b>Included in ${esc(OCQ.TIER_NAME[s.tier])}</b> · ${esc(listOf(visits))}. On this request the plan ${diff} adding these visits individually. Minimums may apply to separate orders.</p>`;
}
// the Next button on a details screen names the screen it opens
function nextName(id) { return id === 'yard' ? 'Next: about the yard' : id && off(id) ? 'Next: ' + off(id).name.toLowerCase() : 'Next'; }
// a service's own questions (shared ones keep their answer across services), with the advice for the answers given
function askBlock(l, a) {
  return a.qs.filter(q => OCQ.askOn(q, S.ans)).map(q => { const v = S.ans[q.id], on = x => q.multi ? Array.isArray(v) && v.includes(x) : v === x;
    const notes = q.opts.filter(x => on(x[0]) && x[2] && x[2].note).map(x => {
      // The approved catalogue retains historical examples, but do not refer to
      // them while full-job range verification is on hold.
      if (q.id === 'gardenstate' && ['overgrown','neglected'].includes(x[0])) return 'Overgrown beds usually need extra work, and we may suggest a one-time cleanup before regular care. We confirm at the visit.';
      if (q.id === 'debris' && x[0] === 'lots') return 'Heavy leaf fall can take several loads. We confirm the work and disposal at the visit.';
      if (q.id === 'shrubsize' && x[0] === 'tall') return 'Larger shrubs usually take more time and may need additional access or equipment. We confirm the scope from your photos or at a visit.';
      return x[2].note;
    });
    return `<div class="q ask${q.multi ? ' multi' : ''}${q.if ? ' fu' : ''}" id="ask-${q.id}"><span class="l">${esc(q.q)}${q.req ? '' : ' <span class="muted small">(optional)</span>'}</span>${q.help ? `<p class="help">${esc(q.help)}</p>` : ''}
      <div class="opts" role="group" aria-label="${esc(q.q)}">${q.opts.map(([x, t]) => `<button data-ask="${q.id}" data-v="${esc(x)}" aria-pressed="${on(x)}">${esc(t)}</button>`).join('')}</div>
      ${notes.map(n => `<p class="help tip">${esc(n)}</p>`).join('')}</div>`; }).join('');
}
function prefBlock(o, s) {
  const l = lines().find(x => x.id === o.id);
  const fig = t => {
    if (!l || l.outside || l.byAns === 'visit' || s.todo?.size) return '';
    const range = OCQ.rangeFor(P, o, s.unsure ? null : Math.round(s.q * l.fx.mult), o.twice ? s.times : 1, t);
    return range ? levelFig({...l,range}, t) : 'Price after review';
  };
  const prompt = o.id === 'edging' ? 'What kind of edging do you want?' : 'Which level are you leaning toward?';
  return `<span class="l">${prompt} <span class="muted small">(optional: confirmed ${isBook(o) ? 'at the visit' : 'from photos'})</span></span><p class="help">We confirm your chosen scope, materials, delivery and site requirements before quoting.</p><div class="tiers" role="group" aria-label="Level you are leaning toward">${Object.keys(o.tiers).map(t =>
    `<button class="tier pref" data-pref="${o.id}" data-t="${t}" aria-pressed="${s.pref === t}"><b>${esc(prefTitle(o, t))}</b><span>${esc(o.tiers[t])}</span>${fig(t) ? `<em>${esc(cap(fig(t)))}</em>` : ''}${s.pref === t ? '<i class="dl on">Your preference</i>' : ''}</button>`).join('')}</div>`;
}
// the next button names what comes next: a price, an estimate, or (photos only) the request
function outcomeBtn(L) { return L.some(l => !l.book && !l.check) ? 'See my price' : L.some(l => l.range) ? 'See my estimate' : 'Next'; }

// ---- 4: your price, one line per service
function sizeNote(l) { const z = P.sizes[l.o.size]; return l.s.unsure ? 'size to measure' : num(l.q) + ' ' + unitOf(z, l.q); }
function priceRow(l) {
  const o = l.o, [big, small] = o.id === 'edging' && l.check && !l.s.pref ? ['Priced from photos', 'free photo review'] : shown(l), ds = detailSteps(), di = ds.indexOf(o.id);
  const bits = [];
  if (l.included) bits.push(sizeNote(l));
  else if (!l.book && !l.check) { bits.push(sizeNote(l)); if (l.tierName) bits.push(l.tierName); if (l.freq === '2w') bits.push('every 2 weeks'); else if (l.freq === '1w') bits.push('weekly'); if (l.times === 2) bits.push('spring and fall'); adjOf(l).forEach(a => bits.push('includes ' + a.word)); }
  else if (!l.outside) { if (asks(l) && asks(l).size) bits.push(sizeNote(l)); if (prefLevel(o) && o.tiers[l.s.pref]) bits.push(prefTitle(o, l.s.pref)); else if (o.id === 'edging') bits.push('Type to confirm'); if (o.twice && l.s.times === 2) bits.push('spring and fall'); }
  return `<div class="pline" id="p-${o.id}"><div class="pn"><b>${esc(o.name)}</b>${bits.length ? `<small>${esc(bits.join(' · '))}</small>` : ''}<span class="acts">${di >= 0 ? `<button class="lnk sm" data-edit="${di}" aria-label="Change ${esc(o.name)}">Change</button>` : ''}<button class="lnk sm rm" data-rm="${o.id}" aria-label="Remove ${esc(o.name)}">Remove</button></span></div>
    <div class="pp${l.book || l.check ? ' r' : ''}"><b>${esc(big)}</b><small>${esc(small)}</small></div>${l.outside || l.check || (l.book && !l.range) ? `<p class="help">${l.book && !l.outside ? `Priced at ${freeVisit() ? 'your free' : 'the'} site visit.` : confirmHow(l)}</p>` : ''}</div>`;
}
// the photo request with its actual reason; with a site visit already planned the photos are optional (OC-13)
function photoAsk(T) { const visit = T.book.some(l => !l.outside);
  return visit ? 'We can confirm it at your site visit, so photos are optional. If you’d like your price sooner, text 3–4 photos of the work area and access to ' + esc(PHONE) + '.'
    : 'After you send, ' + esc(PHOTOS().text[0].toLowerCase() + PHOTOS().text.slice(1)); }
// ---- what the yard answers did to an instant price: per priced line, the change from each answer that isn't the plain case
// (flat, easy access, normal work, normal soil = factor 1). Same engine call as the price itself, so it always adds up.
const FWORD = { slope: { moderate: 'some slope', steep: 'steep slope' }, access: { restricted: 'tight access' }, condition: { light: 'tidy already', heavy: 'overgrown' }, ground: { roots: 'lots of roots', rock: 'rocky soil' } };
const FWHY = { slope: w => 'the ' + w, access: () => 'the tight access', condition: () => 'an overgrown yard', ground: w => w };
const plainF = k => Object.keys(P.factors[k] || {}).find(v => P.factors[k][v] === 1);
function adjOf(l) {
  if (l.book || l.check || l.outside) return [];
  const fk = factorsNeeded();
  return (l.o.factors || []).filter(k => fk.includes(k) && S.f[k] && S.f[k] !== plainF(k)).map(k => {
    const at = v => OCQ.line(E, l.o, l.s.tier, l.s.q, Object.assign({}, S.f, { [k]: v }), { first: l.s.first, freq: l.s.freq, times: l.s.times }).sell;
    return { k, v: S.f[k], word: (FWORD[k] || {})[S.f[k]] || S.f[k], d: Math.round((l.sell - at(plainF(k))) * 100) / 100 };
  }).filter(a => Math.abs(a.d) > 0.004);
}
// "Your property": the sizes and answers the estimate is built on, and what each answer changed, in plain words
function propertyCard(L) {
  const facts = [], seen = new Set();
  L.filter(l => !l.outside && asks(l) && asks(l).size).forEach(l => { const Z = P.sizes[l.o.size], key = l.o.size + ':' + (l.s.unsure ? '?' : l.q);
    if (seen.has(key)) return; seen.add(key);
    facts.push(`${esc(Z.label || Z.legend)}: ${l.s.unsure ? 'not sure yet, we measure it' : 'about ' + esc(num(l.q)) + ' ' + esc(unitOf(Z, l.q))}`); });
  const fk = factorsNeeded();
  fk.forEach(k => { const F = P.factorLabels[k], o = F && F.opts.find(x => x[0] === S.f[k]); if (o) facts.push(`${esc({ slope: 'Slope', access: 'Access', condition: 'Work', ground: 'Digging' }[k] || F.label)}: ${esc(String(o[1]).split(' — ')[0])}`); });
  const said = new Set();
  L.filter(l => !l.outside).forEach(l => OCQ.asksOf(P, l.o).filter(q => q.short && l.ans && l.ans[q.id] && !said.has(q.id)).forEach(q => { said.add(q.id);
    const v = l.ans[q.id], labs = (Array.isArray(v) ? v : [v]).map(x => (q.opts.find(y => y[0] === x) || [])[1]).filter(Boolean);
    if (labs.length) facts.push(`${esc(q.short)}: ${esc(labs.join(', '))}`); }));
  if (!facts.length) return '';
  const adj = L.flatMap(l => adjOf(l).map(a => Object.assign({ l }, a)));
  const byK = {}; adj.forEach(a => { (byK[a.k + ':' + a.v] = byK[a.k + ':' + a.v] || []).push(a); });
  const why = Object.values(byK).map(as => { const a = as[0], up = a.d > 0;
    const each = as.map(x => `${up ? '+' : '−'}${money(Math.abs(x.d))}${x.l.o.per === 'visit' ? ' a visit' : ''} on ${esc(x.l.name.toLowerCase())}`);
    return up ? `Your price includes extra time for ${esc((FWHY[a.k] || (w => w))(a.word))}: ${listOf(each)}.` : `Your price is lower because the yard is ${esc(a.word)}: ${listOf(each)}.`; });
  return `<div class="card prop" id="prop"><span class="l">Your property</span><ul class="facts">${facts.map(f => `<li>${f}</li>`).join('')}</ul>${why.map(w => `<p class="help adj">${w}</p>`).join('')}
    <p class="help">Built on what you told us. If anything’s different when we arrive, you get the new price before we start.</p></div>`;
}
function totalsTable(T) {
  let h = '';
  const row = (a, b, cls) => `<tr${cls ? ` class="${cls}"` : ''}><td>${a}</td><td>${b}</td></tr>`;
  if (T.visit.lines.length) {
    h += row('Regular visits', money(T.visit.sub), 's') + row('GST (5%)', money(T.visit.gst), 's') + row('Each visit', money(T.visit.total), 't');
    if (T.visit.firstExtra) h += row(`First visit <span class="muted small">(includes the first cut of the season)</span>`, money(T.visit.firstTotal), 's');
  }
  if (T.once.lines.length) {
    const k = onceKind(T), nm = k === 'yearly' ? 'Yearly plan' : k === 'one-time' ? 'One-time work' : 'One-time work and yearly plan';
    h += row(nm, money(T.once.sub), 's');
    if (T.once.minTop) h += row(`Minimum charge <span class="muted small">(${T.once.floorSvc ? 'a visit with ' + esc(floorName(T).toLowerCase()) + ': ' + money(T.once.floor) : 'one-time work under ' + money(P.job_min)})</span>`, money(T.once.minTop), 's');
    h += row('GST (5%)', money(T.once.gst), 's') + row(nm === 'Yearly plan' ? 'Plan price' : nm === 'One-time work' ? 'One-time total' : 'Plan and one-time work', money(T.once.total), 't');
  }
  return h ? `<table class="sum">${h}</table>` : '';
}
// Informational only: the quote never collects cards or confirms acceptance.
// Match the narrow fully priced mowing scope; no payment API or eligibility decision here.
function mowingPaymentScope(L, T) {
  return mode() === 'local' && pcNorm(S.pc).startsWith('V9P ') && L.length === 1 &&
    L[0].id === 'mow' && !L[0].book && !L[0].check && !L[0].outside && !L[0].s.unsure &&
    ['1w', '2w'].includes(L[0].freq) && T.visit.lines.length === 1 && T.visit.total > 0 &&
    !T.book.length && !T.check.length;
}
function mowingPaymentNotice(L, T, timing) {
  if (!mowingPaymentScope(L, T)) return '';
  if (timing === PRICING_ONLY) return '<div class="note" id="payment-method-info"><b>Pricing only.</b> No card is needed to ask for prices.</div>';
  if (cardContactAvailable(L,T)) return ''; // review screen gives the payment terms at the decision
  return '<div class="note" id="payment-method-info"><b>Card on file when you accept.</b> This is an enquiry only. We need a verified card before we book paid work.</div>';
}
function paidEstimate(L) {
  return projOK() && L.some(l => !l.outside && !l.included && l.id !== 'drainage');
}
function contactPaymentNotice(L, T) {
  const timing = whNow(L);
  if (mowingPaymentScope(L, T)) return mowingPaymentNotice(L, T, timing);
  if (timing === PRICING_ONLY || !paidEstimate(L)) return '';
  const free = freeVisit() && T.book.some(l => !l.outside);
  return `<p class="nopay" id="acceptance-info">${free ? 'Your site visit is free.' : 'No charge to request a quote.'} We need a verified card before we book paid work.</p>`;
}
function screenPrice(h, L, T) {
  const instant = T.once.lines.length || T.visit.lines.length;
  if (S.back) h += `<div class="note back">Welcome back. Here’s the quote you started. Tap Change on any line to adjust it.</div>`;
  // mixed orders in three plain groups, so a per-visit mowing price is never read as the whole package
  const grp = [['Your price now', L.filter(l => !l.book && !l.check)], [`Confirmed at your ${freeVisit() ? 'free ' : ''}site visit`, L.filter(l => l.book && !l.outside)], ['Service area review', L.filter(l => l.outside)], ['Priced from your photos', L.filter(l => l.check)]].filter(g => g[1].length);
  const rows = grp.length > 1 ? grp.map(([t, ls]) => `<h3 class="grp">${esc(t)}</h3>` + ls.map(priceRow).join('')).join('') : L.map(priceRow).join('');
  h += `<h2>${instant ? 'Your price' : L.some(l => l.range) ? 'Your estimate' : 'Your request'}</h2><div class="card">${rows}${totalsTable(T)}`;
  if (T.once.minTop && T.once.floorSvc) h += `<p class="help">A visit with ${esc(floorName(T).toLowerCase())} has a ${money(T.once.floor)} minimum, so ${money(T.once.minTop)} is added. Other one-time work on the same visit counts toward it; ${pendRec(L).length ? esc(pendText(pendRec(L))) + `, it’s ${money(T.once.sub)} plus GST. Until then this minimum is the price.` : `with mowing, garden care or a yearly plan it’s ${money(T.once.sub)} plus GST.`}${L.some(l => (l.book || l.check) && !pendRec(L).includes(l)) ? ' If the work from your site visit or photos is booked for the same visit, it counts toward the minimum too.' : ''}</p>`;
  else if (T.once.minTop) h += `<p class="help">One-time work has a ${money(P.job_min)} minimum, so ${money(T.once.minTop)} is added to reach it. Another one-time service would count toward it.</p>`;
  if (T.check.length) h += `<div class="note"><b>📷 Priced from photos:</b> ${esc(listOf(T.check.map(l => l.name)))}. ${photoAsk(T)}</div>`;
  if (T.visit.lines.length) h += `<p class="help">${esc(cap(SEASON().label))}, billed per visit. Change or cancel any time with 14 days’ notice.</p>`;
  if (L.some(l => l.range)) h += `<p class="help">${esc('Work-budget examples are not all-in quotes. We confirm the full amount including applicable delivery, disposal and site conditions before work starts.')}${L.some(l => l.range && l.s.unsure) ? ' Where you chose Not sure, the range is an example for a typical size; we measure and confirm.' : ''}</p>`;
  if (mowingPaymentScope(L,T)) h += `<p class="help">No travel or fuel fees. Valid ${P.valid_days} days. Later start dates can be requested; we’ll reconfirm the price before acceptance.</p>
    <label for="wh" class="l">When would you like to start?</label>
    <select class="f" id="wh"><option value="">Choose a start time (optional)</option>${whOpts(L).map(w=>`<option${whNow(L)===w?' selected':''}>${esc(w)}</option>`).join('')}</select>`;
  else if (instant) h += `<p class="help">Instant prices are our regular list prices plus GST, with no travel or fuel charges added${P.online && P.online.jobMin ? `; one-time work has a ${money(P.job_min)} minimum` : ''}. We confirm the scope at your property, and if anything's different you get the new price before we start. Valid ${P.valid_days} days. For a later start, we’ll reconfirm the price before acceptance. Prices from ${esc(P.built)}.</p>`;
  if(API&&!resumeCard)h+='<div class="call-option"><button class="btn ghost" type="button" data-phone-help="quote">Call me about my quote</button><p class="help">A home phone is fine. No email, card or photos needed for a call.</p></div>';
  h += `</div>` + (cardAvailable && mowingPaymentScope(L,T) && whNow(L)!==PRICING_ONLY?'':mowingPaymentNotice(L,T,whNow(L))) + propertyCard(L);
  { const rows = tlRows(L.map(l => l.id)); if (rows.length >= 2 || (rows.length && L.some(l => l.o.per === 'visit' || l.o.per === 'year'))) h += timeline(rows, 'When the work happens'); }
  { const seen = new Set(), ba = L.filter(l => !asks(l) && !l.outside).flatMap(l => baFor(l.id)).filter(b => !seen.has(b.id) && seen.add(b.id)); h += baBlock(ba, 2, 'Our work'); }   // projects have no details screen: show our work here
  h += overlapNotes() + recBlock();
  h += `<p class="browse"><button class="lnk" data-addmore="1">+ Add another service</button></p>`;
  // emailing the quote is a small extra, not a second form
  const cur = copyCurrent(), what = instant ? 'quote' : 'details';
  h += `<div class="emq" id="emq">${S.saved && S.saved === S.em && cur ? `<div class="ok small" role="status">✓ ${S.emUpd ? `Updated. We'll email your updated ${what}` : `We'll email ${instant ? 'your quote' : 'these details'}`} to <b>${esc(S.saved)}</b> within one business day.</div>`
    : S.saved && S.saved === S.em && !S.emOpen ? `<p class="small">You changed your ${what} after we saved it for <b>${esc(S.saved)}</b>. Save the update so the email matches what you see now.</p>
      <button class="btn ghost" type="button" data-resave="1"${S.emBusy ? ' disabled aria-busy="true"' : ''}>${S.emBusy ? 'Saving…' : 'Email updated ' + what}</button> <button class="lnk sm" type="button" data-emopen="1">Use a different email</button>
      <div class="err small" id="emerr" role="alert">${S.emErr ? `We couldn’t save the update just now. Check your connection and press “Email updated ${what}” again, or call <a href="tel:${TEL}">${PHONE}</a>.` : ''}</div>`
    : S.emOpen ? `<label class="l" for="em0">Your email</label>
      <div class="emrow"><input class="f" id="em0" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com" value="${esc(S.em)}"><button class="btn ghost" type="button" data-save="1"${S.emBusy ? ' disabled aria-busy="true"' : ''}>${S.emBusy ? 'Sending…' : 'Email it'}</button></div>
      <div class="err small" id="emerr" role="alert">${S.emErr ? `We couldn’t save that just now. Check your connection and try again, or call <a href="tel:${TEL}">${PHONE}</a>.` : ''}</div>
      <label class="chk"><input type="checkbox" id="rm" ${S.remind && S.remindTo === S.em ? 'checked' : ''}> <span>Also send one reminder to this email if I don’t book.</span></label>
      <label class="chk"><input type="checkbox" id="mk" ${mkAddr() && mkAddr() === S.em ? 'checked' : ''}> <span>Also send me seasonal reminders and offers. Unsubscribe any time.</span></label>
      <p class="help">We keep your email with these choices only to send you this quote, and one reminder if you tick that box. We never share or sell it.</p>`
    : `<button class="lnk sm" data-emopen="1">Not ready? Email me this ${instant ? 'quote' : 'summary'}</button>`}</div>`;
  const sum = barSum(L, T);
  return { h, bar: Object.assign(sum, { btn: mowingPaymentScope(L,T) ? 'Continue online' : T.book.some(l => !l.outside) ? 'Choose a visit time' : 'Next: timing' }) };
}

// services chosen together that share some work (online.overlap): both stay on the quote. Say what each level includes,
// ask the one question that settles it (timing, edge type, scope, which lawn), and tell the estimator to count shared
// work once. Nothing here changes a price on the page: the final quote reconciles it.
const PAIR_KEYS = () => (ON().overlap || []).reduce((a, x) => (a[x.k] = x, a), {});
function cleanPair(d) { const out = {}, K = PAIR_KEYS(); if (d && typeof d === 'object') Object.keys(d).forEach(k => { const x = K[k]; if (x && x.opts.some(o => o[0] === d[k])) out[k] = d[k]; }); return out; }
// the level the customer actually has: the level priced for instant work, the stated preference for photo or visit work ('' = none)
function levelOf(id) { const s = S.sel.find(x => x.id === id), o = off(id); if (!s || !o || !o.tiers) return '';
  return isBook(o) || o.photo || (lines().find(l => l.id === id) || {}).check ? (o.tiers[s.pref] ? s.pref : '') : s.tier; }
function pairsOn() { const sel = id => S.sel.find(s => s.id === id); return (ON().overlap || []).filter(x => sel(x.a) && sel(x.b) && off(x.a) && off(x.b)); }
function pairAsk(x) { const s = x.onlyTwice && S.sel.find(y => y.id === x[x.onlyTwice]); return !!x.q && (!x.onlyTwice || (s && s.times === 2)); }
function pairVal(x) { if (x.prefOf) { const s = S.sel.find(y => y.id === x[x.prefOf]); return s && s.pref ? s.pref : S.pair[x.k] === 'unsure' ? 'unsure' : ''; } return S.pair[x.k] || ''; }
const pairText = x => typeof x.t === 'string' ? x.t : (x.t[levelOf(x.levelOf === 'b' ? x.b : x.a)] || x.t['']);
function overlapNotes() {
  return pairsOn().map(x => { const v = pairVal(x), ask = pairAsk(x);
    return `<div class="note ovl"><b>${esc(off(x.a).name)} + ${esc(off(x.b).name.toLowerCase())}:</b> ${esc(pairText(x))}${ask ? `
      <div class="q"><span class="l" id="pq-${x.k}">${esc(x.q)} <span class="muted small">(optional)</span></span><div class="opts" role="group" aria-labelledby="pq-${x.k}">${x.opts.map(([k, t]) =>
        `<button type="button" data-pair="${x.k}" data-v="${k}" aria-pressed="${v === k}">${esc(t)}</button>`).join('')}</div></div>` : ''}</div>`; }).join('');
}
// for the office: each pairing, what the customer said, and the rule for the final quote
function pairsOut() { return pairsOn().map(x => { const v = pairAsk(x) ? pairVal(x) : '', o = x.opts.find(y => y[0] === v);
  return { a: x.a, b: x.b, k: x.k, v, answer: o ? o[1] : pairAsk(x) ? 'not answered' : '', note: x.office }; }); }
function pairLines() { return pairsOut().map(p => 'PAIRED: ' + off(p.a).name + ' + ' + off(p.b).name + (p.answer ? ' (' + (pairsOn().find(x => x.k === p.k).q || '') + ' ' + p.answer + ')' : '') + '. Office: ' + p.note); }
// "while we're there": at most two related services they haven't picked (online.recommend), each one tap to add
function recBlock() {
  const R = ON().recommend || {}, seen = new Set(), out = [];
  // what the answers found (standing water for days → a drainage look) comes before the usual pairings
  const ans = {}; S.sel.forEach(s => Object.assign(ans, OCQ.answers(P, off(s.id), S.ans)));   // only answers to services chosen now (OC-10)
  (ON().recommendIf || []).forEach(r => { const o = off(r.id); if (!o || seen.has(r.id) || S.sel.some(x => x.id === r.id) || S.dropped.includes(r.id) || !OCQ.askOn({ if: r.if }, ans) || (isBook(o) && !projOK())) return;
    seen.add(r.id); out.push({ o, t: r.t }); });
  S.sel.forEach(s => (R[s.id] || []).forEach(r => { const o = off(r.id);
    if (!o || seen.has(r.id) || S.sel.some(x => x.id === r.id) || S.dropped.includes(r.id) || OCQ.covered(P, [...S.sel, { id: r.id }])[r.id] || (isBook(o) && !projOK())) return;
    seen.add(r.id); out.push({ o, t: r.t }); }));
  if (!out.length) return '';
  return `<div class="recs"><span class="l">While we’re there</span>${out.slice(0, 2).map(r => `<div class="rec"><div><b>${esc(r.o.name)}</b><small>${esc(r.t)}</small><span class="fr">${fromPrice(r.o)}</span></div><button class="btn ghost sm" data-recadd="${r.o.id}" aria-label="Add ${esc(r.o.name)}">Add</button></div>`).join('')}</div>`;
}
// a build project (patio, wall, new lawn, garden bed...): asks budget and planning stage, mentions the design fee.
// A quick look such as the drainage assessment (projectQs: false) is a plain site visit.
const isProject = o => !!o && (P.groupsBook || []).includes(o.group) && o.projectQs !== false;
// ---- 5: book: a visit window, a start time, and what happens with photos
// timing choices for what is selected now; an earlier answer that no longer fits (a season start after recurring work was
// removed) is dropped, and an unanswered choice stays unspecified (OC-09)
const PRICING_ONLY = 'Just getting prices for now';
function whOpts(L) { const plan = (L || lines()).some(l => l.o.per === 'visit' || l.o.per === 'year');
  return plan ? ['Start of the season (mid-March)', 'As soon as possible', 'Within the next month', PRICING_ONLY] : ['As soon as possible', 'Within the next month', 'Next season', PRICING_ONLY]; }
const whNow = L => whOpts(L).includes(S.c.wh)||dayPattern.test(S.c.wh)||S.c.wh==='I’m not sure yet' ? S.c.wh : '';
function screenBook(h, L, T) {
  const visitIn = T.book.some(l => !l.outside), plan = L.some(l => l.o.per === 'visit' || l.o.per === 'year');
  h += `<h2>${visitIn ? 'When can we come by?' : 'When would you like it done?'}</h2><div class="card">`;
  if (visitIn) h += visitPicker();
  if (visitIn && S.visit && whNow(L) === PRICING_ONLY) h += `<div class="note" role="status" id="pronly">You picked a visit time and “just getting prices”. Do you still want the site assessment?
    <div class="opts"><button type="button" data-pronly="keep">Yes, keep the visit</button><button type="button" data-pronly="drop">No, just prices for now</button></div></div>`;
  const W = whOpts(L), cur = W.includes(S.c.wh) ? S.c.wh : '';
  h += `<label class="l" for="wh">${plan ? 'When would you like your season plan to start?' : visitIn ? 'When would you like the work done?' : 'When would you like it done?'}</label>
    <select class="f" id="wh"><option value=""${cur ? '' : ' selected'}>Choose one (optional)</option>${W.map(w => `<option${w === cur ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select>`;
  const PQ = ON().projectQs, projIn = T.book.some(l => !l.outside && isProject(l.o));
  if (PQ && projIn) h += [['bud', PQ.budget], ['pst', PQ.stage]].filter(x => x[1]).map(([k, Q]) => { const cur = Q.opts.includes(S.c[k]) ? S.c[k] : '';
    return `<label class="l" for="${k}">${esc(Q.q)} <span class="muted small">(optional)</span></label><select class="f" id="${k}"><option value=""${cur ? '' : ' selected'}>Choose one</option>${Q.opts.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`; }).join('')
    + `<p class="help">It helps us bring the right ideas and samples to the visit. Every budget is welcome.</p>`;
  if (T.check.length) h += `<div class="note"><b>📷 Photos:</b> ${esc(listOf(T.check.map(l => l.name)))} ${T.check.length > 1 ? 'are' : 'is'} priced from photos. ${photoAsk(T)}${photoGuide(L)}</div>`;
  if (visitIn) { const proj = T.book.some(l => !l.outside && isProject(l.o));
    h += `<p class="help"><b>How site visits work:</b> we come by, ${proj ? 'measure and talk through options with you' : 'look at the work with you'}, then send a written price. ${freeVisit() ? freeHere() : `The ${fee()} assessment is credited in full when you go ahead.`}${ON().planFee && proj ? ` A larger project that needs a full design gets a price range at the visit first; a detailed plan and proposal is then ${money0(ON().planFee)}, credited in full when you go ahead.` : ''}</p>`; }
  if(API&&!resumeCard)h+='<div class="call-option"><button type="button" class="btn ghost" data-phone-help="quote">Call me instead</button><p class="help">No photos or card needed. A call won’t reserve a visit.</p></div>';
  h += `</div>`;
  return { h, bar: Object.assign(barSum(L, T), { btn: 'Next: your details' }) };
}

// ---- 6: your details, then send
function reviewInstantOrder(L,T) {
  if (mowingPaymentScope(L,T)) return `<div class="card-review-service" id="sending">
    <img src="img/work/mow.webp" alt="" width="66" height="54">
    <div><b>${L[0].freq==='2w'?'Biweekly':'Weekly'} lawn mowing</b><span>${esc(num(L[0].q))} sq. ft.</span></div>
    <div class="price">${money(T.visit.total)}<small>per visit incl. GST</small></div>
  </div>${T.visit.firstExtra?`<p class="help">First visit with recovery cut <b>${money(T.visit.firstTotal)}</b> incl. GST.</p>`:''}`;
  return `<div class="mini" id="sending">${L.map(l=>{
    const [amount,period]=shown(l);
    const name=l.id==='mow'?(l.freq==='2w'?'Biweekly lawn mowing':'Weekly lawn mowing'):l.name;
    return `<div class="mrow"><span><b>${esc(name)}</b> · ${esc(sizeNote(l))}<small>${esc([l.tierName,amount,period].filter(Boolean).join(' · '))}</small></span></div>`;
  }).join('')}${totalsTable(T)}</div>`;
}
function reviewRequests(L,T,windowLabel) {
  const priced=L.filter(l=>!l.book&&!l.check);
  const names=lines=>esc(lines.map(l=>l.o.name).join(' · '));
  const instant=reviewInstantOrder(priced,{...T,check:[],book:[]});
  return `<span class="l">Your instant quote</span>${instant}
    <section class="separate-review" aria-label="Quoted separately">
      ${T.book.length?`<div><b>Free site visit</b><span>${names(T.book)}</span><small>${windowLabel?esc(windowLabel)+' · Time to confirm':'We’ll confirm a time with you.'}</small></div>`:''}
      ${T.check.length?`<div><b>Photo review</b><span>${names(T.check)}</span><small>${T.book.length?'We can also check this at your visit.':'We’ll follow up for photos.'}</small></div>`:''}
    </section>`;
}
function screenContact(h, L, T) {
  const instant = T.once.lines.length || T.visit.lines.length, onlyOut = T.book.length && T.book.every(l => l.outside) && !instant && !T.check.length;
  const visitIn = T.book.some(l => !l.outside);
  const cta = onlyOut ? 'Send my enquiry' : whNow(L) === PRICING_ONLY && !(visitIn && S.visit) ? 'Send my pricing request' : visitIn ? (freeVisit() ? (instant ? 'Request quote & free visit' : 'Request my free visit') : 'Request my site visit') : instant && !T.check.length ? 'Send me the estimate' : 'Send my request';
  const vw = visitIn && S.visit ? (OCQ.visitLabel(P, S.visit.date, S.visit.part) || '') : '';
  const ar = areaOf(pcNorm(S.pc));
  const quick=cardContactAvailable(L,T);
  if(quick) {
    const mixed=!!(T.book.length||T.check.length);
    const scope=mixed?'For '+esc(L.filter(l=>!l.check&&!l.book&&!l.included).map(l=>l.o.name).join(' · '))+' only. ':'';
    const alternative=visitIn?'Send me the estimate and arrange my free visit':T.check.length?'Send me the estimate and review my photos':'Send me the estimate';
    h+=`<h2>Review your quote</h2><form class="card fast-quote" id="req" novalidate>
      ${mixed?reviewRequests(L,T,vw):reviewInstantOrder(L,T)}
      <div class="quick-row"><span>${esc(whNow(L)?startLabel(whNow(L)):'Start date to confirm')}</span><button type="button" class="lnk sm" data-back="1">Edit quote</button></div>
      ${!API||resumeCard?'':'<button type="button" class="btn ghost" data-phone-help="quote">Prefer a call? No card needed</button>'}
      <div class="quick-fields">
        <div><label class="l" for="nm">Name</label><input class="f" id="nm" autocomplete="name" required></div>
        <div><label class="l" for="em">Email</label><input class="f" id="em" aria-describedby="reachh" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false"></div>
      </div>
      <label class="l" for="ad">Service address</label><input class="f" id="ad" autocomplete="street-address" placeholder="Street number and name" required>
      <div class="quick-row"><span>${esc(pcNorm(S.pc))}</span><button type="button" class="lnk sm" data-gopc="1">Change postal code</button></div>
      <label class="l" for="ph">Home or mobile phone</label><input class="f" id="ph" type="tel" autocomplete="tel" aria-describedby="reachh">
      <p class="help" id="reachh">Enter an email or phone number so we can reach you. Saving a card needs an email.</p>
      <details class="quick-extras"${S.c.nt||S.mk?' open':''}><summary>Notes &amp; preferences (optional)</summary>
        <label class="l" for="nt">Notes</label><textarea class="f" id="nt" placeholder="Please leave out gate codes" maxlength="1500"></textarea>
        <label class="l" for="hr">How did you hear about us?</label>
        <select class="f" id="hr"><option value="">Choose one</option>${HEARD.map(x=>`<option>${esc(x)}</option>`).join('')}</select>
        <label class="chk"><input type="checkbox" id="mk2" ${S.mk&&(S.mkBy==='contact'||mkAddr()===contactEm())?'checked':''}><span>Send me seasonal reminders and offers by email. Unsubscribe any time.</span></label>
      </details>
      <div id="choiceerr" class="err" role="alert"></div>
      <input id="hp" name="oc_x7q" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-5000px;width:1px;height:1px">
      <div class="quick-row due"><b>Due today</b><b>$0.00</b></div>
      <label class="chk confirm"><input type="checkbox" id="card-consent" autocomplete="off"><span>${scope?'<b>'+scope+'</b>':''}I authorize Outside Concepts to save my card through Homeworks and Stripe. No charge, estimate acceptance or booking today.</span></label>
      <div id="tsbox" class="verify-inline"></div>
      <div id="err" class="err" role="alert" tabindex="-1"></div>
      <button class="btn" id="card-continue" type="submit">Save my card and request service</button>
      <p class="help center">We email you a code, then you save your card on Stripe’s secure page. Nothing is booked until you accept your estimate.</p>
      <div class="no-card"><p class="help center"><b>No card handy?</b> ${mixed?(visitIn?'Your free visit doesn’t need one. ':'Your photo review doesn’t need one. '):''}Paid work can’t be booked until your card is saved.</p>
      <button class="lnk" id="go" type="button">${resumeCard?'Stop setup':alternative}</button></div>
      <p class="help center">We’ll only contact you about this request unless you opt in.</p>
    </form>`;
    return {h,bar:null};
  }
  h += `<h2>Your details</h2><div class="card mini" id="sending"><span class="l">You’re sending</span>${L.map(l => { const [big, small] = shown(l);
      return `<div class="mrow"><span><b>${esc(l.o.name)}</b> <small>${esc(big)}${small ? ' · ' + esc(small) : ''}</small></span><button class="lnk sm rm" data-rm="${l.o.id}" aria-label="Remove ${esc(l.o.name)}">Remove</button></div>`; }).join('')}
    ${totalsTable(T)}${T.once.minTop ? `<p class="help">${T.once.floorSvc ? 'A visit with ' + esc(floorName(T).toLowerCase()) + ' has a ' + money(T.once.floor) + ' minimum' : 'One-time work has a ' + money(P.job_min) + ' minimum'}, included above.</p>` : ''}
    <button class="lnk sm" data-addmore="1">+ Add another service</button></div>${contactPaymentNotice(L, T)}<form class="card" id="req" novalidate>
    ${!API||resumeCard?'':'<button type="button" class="btn ghost call-other" data-phone-help="quote">Prefer a call? Request one here</button>'}
    <label class="l" for="nm">Name</label><input class="f" id="nm" autocomplete="name" required>
    <label class="l" for="ph">Home or mobile phone</label><input class="f" id="ph" type="tel" autocomplete="tel" aria-describedby="reachh">
    <label class="l" for="em">Email</label><input class="f" id="em" type="email" autocomplete="email" aria-describedby="reachh">
    <p class="help" id="reachh">Enter a phone number or email so we can reach you. Both is best.</p>
    <div class="err small" id="choiceerr" role="alert"></div>
    <label class="l" for="ad">Property address</label><input class="f" id="ad" autocomplete="street-address" required>
    ${vw ? `<p class="help">Requested site visit: <b>${esc(vw)}</b>. We’ll confirm the arrival time by phone or email. <button type="button" class="lnk sm inl" data-gobook="1" aria-label="Change the site visit time">Change</button></p>` : ''}
    <p class="help">Postal code ${esc(pcNorm(S.pc))}${ar.name ? ' (' + esc(ar.name) + ')' : ''} · <button type="button" class="lnk sm inl" data-gopc="1" aria-label="Change the postal code">Change</button></p>
    <label class="l" for="nt">Anything we should know? <span class="muted small">(optional: access, dogs, questions; please don't send gate codes)</span></label><textarea class="f" id="nt" maxlength="1500"></textarea>
    <label class="l" for="hr">How did you hear about us? <span class="muted small">(optional)</span></label>
    <select class="f" id="hr"><option value="">Choose one</option>${HEARD.map(x => `<option>${esc(x)}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="mk2" ${S.mk && (S.mkBy === 'contact' || mkAddr() === contactEm()) ? 'checked' : ''}> <span>Send me seasonal reminders and offers by email. Unsubscribe any time.</span></label>
    <input id="hp" name="oc_x7q" tabindex="-1" autocomplete="one-time-code" aria-hidden="true" style="position:absolute;left:-5000px;width:1px;height:1px">
    <div id="tsbox" class="verify-inline"></div>
    <div class="err" id="err" role="alert" tabindex="-1"></div>
    <button class="btn" id="go" style="width:100%;margin-top:6px">${cta}</button>
    ${T.book.some(l => !l.outside) && !freeVisit() ? `<p class="nopay"><b>No payment now.</b> The ${fee()} assessment is paid at the visit and credited in full when you go ahead.</p>` : '<p class="nopay"><b>No payment now.</b> We confirm the details with you before anything is booked.</p>'}
    ${proof('sm')}
    <p class="help">By sending, you're asking us to contact you by phone, text or email about this request. We don't share or sell your details.</p>
    <p class="help" style="text-align:center;margin-top:10px">Prefer to talk? Call <a href="tel:${TEL}">${PHONE}</a></p>
  </form>`;
  return { h, bar: null };
}

// ---- what the office gets
// the answers to a service's questions, as words; the level they lean toward; why the line moved to photos or a visit
function ansText(l) {
  const a = OCQ.asksOf(P, l.o).filter(q => l.ans && l.ans[q.id]).map(q => { const v = l.ans[q.id], lab = x => (q.opts.find(y => y[0] === x) || [])[1] || x;
    return q.q.replace(/\?$/, '') + ': ' + (Array.isArray(v) ? v.map(lab).join(', ') : lab(v)); });
  if (l.s.pref && l.o.tiers && l.o.tiers[l.s.pref]) a.push('leaning toward ' + OCQ.TIER_NAME[l.s.pref]);
  if (l.byAns === 'visit') a.push('ANSWERS NEED A SITE VISIT');
  if (l.byAns === 'check') a.push('ANSWERS NEED PHOTOS (tight access or a detailed lawn)');
  if (l.s.unsure && l.o.unsureZones && !l.book && !l.check) a.push('ZONE COUNT NOT KNOWN, priced for ' + num(l.q) + ' zones');
  if (l.s.shared) a.push('same size as ' + off(l.s.shared).name.toLowerCase());
  return a.length ? ' {' + a.join('; ') + '}' : '';
}
function chosen(L) {
  return L.map(l => l.included ? '- ' + l.name + ': ' + sizeNote(l) + ' — INCLUDED in the ' + l.planName + ' (not charged; the customer asked for this visit)' : '- ' + l.name + (l.book ? (asks(l) && asks(l).size && !l.s.unsure ? ': about ' + num(l.q) + ' ' + unitOf(P.sizes[l.o.size], l.q) : '') : (l.tierName ? ' (' + l.tierName + ')' : l.noPref ? ' (no level preference)' : '') + ': ' + num(l.q) + ' ' + unitOf(P.sizes[l.o.size], l.q)) + ' = '
    + (l.book ? (l.outside ? 'OUTSIDE PROJECT AREA (enquiry only)' : 'priced on site') + (l.o.twice && l.s.times === 2 ? ' (spring + fall, 2 visits)' : '') : l.check ? 'PRICE FROM PHOTOS (' + (l.o.photo ? 'photo-quoted service' : 'outside local area') + ')' + (l.sell != null ? ' — list price ' + money(l.sell) + (l.per === 'visit' ? '/visit' : '') + ', not shown to customer' : '') : money(l.sell) + (l.per === 'visit' ? '/visit' + (l.freq === '2w' ? ' every 2 weeks' : l.freq === '1w' ? ' weekly' : '') + (l.first && l.firstSell ? ' (first cut ' + money(l.firstSell) + ')' : '') : l.per === 'year' ? '/year' : l.times === 2 ? ' (spring + fall, ' + money(l.unit) + ' each)' : ''))
    + (l.range ? ' [customer was shown ' + (levelFig(l, l.s.pref) ? '"' + levelFig(l, l.s.pref) + '" for ' + OCQ.TIER_NAME[l.s.pref] + ', from the work-budget example ' : 'a work-budget example ') + money0(l.range[0]) + '–' + money0(l.range[1]) + (l.o.per === 'visit' ? ' per visit' : '') + (l.s.unsure ? ' as an example; SIZE UNKNOWN' : '') + ']' : '')
    + (!l.book && !l.check && l.o.includes ? ' [customer was told: green waste haul-away included]' : '') + ansText(l));
}
function quoteText(L, T, c) {
  const pc = pcNorm(c.pc), ar = pc ? areaOf(pc) : null;
  const out = ['INSTANT QUOTE ' + S.ref, 'Name: ' + c.nm, 'Phone: ' + c.ph, 'Email: ' + c.em, 'Address: ' + c.ad + (pc ? ' ' + pc : '') + (ar && ar.name ? ' (' + ar.name + ')' : ''), 'Timing: ' + (c.wh || 'not given') + (c.wh === PRICING_ONLY ? ' (pricing only: no booking unless they ask)' : ''),
    ...(c.wh !== PRICING_ONLY && L.some(l => !l.outside && !l.book && !l.check && !l.included) ? ['Request: customer asked to go ahead with the priced service'] : []),
    'Marketing emails: ' + (S.mk ? 'yes (ticked)' : 'no')];
  if (c.hr) out.push('Heard about us: ' + c.hr);
  if (c.nt) out.push('Notes: ' + c.nt);
  if (c.bud) out.push('Project budget: ' + c.bud);
  if (c.pst) out.push('Planning stage: ' + c.pst);
  const fk = factorsNeeded(); if (fk.length) out.push('Site: ' + fk.map(k => k + ' ' + S.f[k]).join(', '));
  out.push('', ...chosen(L), ...pairLines());
  if (T.visit.total) out.push('Per visit incl. GST: ' + money(T.visit.total) + (T.visit.firstExtra ? ' (first visit ' + money(T.visit.firstTotal) + ')' : ''));
  if (T.once.total) out.push('One-time total incl. GST: ' + money(T.once.total) + (T.once.minTop ? ' (includes minimum charge)' : ''));
  if (T.once.floorSvc && L.some(l => l.book || l.check)) out.push('NOTE: quoted at the ' + money(T.once.floor) + ' minimum for a visit with ' + floorName(T).toLowerCase() + '. If the site-visit or photo work is booked for the same visit, it counts toward that minimum (one-time work now ' + money(T.once.sub) + ' + GST).');
  if (T.check.length) out.push('Price from photos (customer was asked to text photos to the office line): ' + T.check.map(l => l.name).join(', '));
  if (T.book.some(l => !l.outside)) out.push('Site visit: book ' + (freeVisit() ? 'FREE site visit' + (mode() === 'local' ? ' (V9P)' : '') : fee() + ' site assessment (credited)'));
  if (T.book.some(l => l.outside)) out.push('Projects outside Nanaimo–Qualicum: enquiry only, reply honestly');
  out.push('', 'Price list ' + P.built + ' · page ' + location.pathname);
  if (Object.keys(track).length) out.push('Source: ' + Object.entries(track).map(([k, v]) => k + '=' + v).join(' '));
  return out.join('\n');
}
// structured lines for the office systems (Homeworks hand-off): what was chosen and, for priced lines, the exact
// per-visit price and budgeted hours per Homeworks item, as the engine computed them. Ranges are what the customer saw.
function sysLines(L) {
  return L.map(l => { const o = l.o, z = { id: o.id, kind: l.book ? (l.outside ? 'outside' : 'siteVisit') : l.check ? 'quickCheck' : 'priced', name: o.name, tier: l.tierName || '', q: l.q, unit: P.sizes[o.size].unit, per: o.per || 'once', t: l.tier };
    if (l.book) { z.tier = ''; z.t = ''; z.q = asks(l) && asks(l).size && !l.s.unsure ? l.q : null; if (o.twice) z.times = l.s.times === 2 ? 2 : 1; }   // level: at the visit
    if (!l.book) { z.first = !!(l.first && l.firstSell); z.freq = l.freq || null; z.times = l.times || 1; z.price = l.unit != null ? l.unit : l.sell; z.parts = l.parts; if (l.first && l.firstSell) z.firstCutExtra = Math.round((l.firstSell - l.sell) * 100) / 100; }
    // size not known: no size and no figure worked out from an example size (the office measures, or prices from photos)
    if (l.check && l.s.unsure) { z.q = null; delete z.price; delete z.parts; delete z.firstCutExtra; z.first = false; z.needsMeasurement = true; }
    if(l.largeLawn){delete z.price;delete z.parts;delete z.firstCutExtra;z.first=false;}
    if (l.range) z.range = l.range;
    if (l.ans && Object.keys(l.ans).length) z.ans = l.ans;
    if (l.s.pref && o.tiers && o.tiers[l.s.pref]) z.pref = OCQ.TIER_NAME[l.s.pref];
    // a level the customer only leans toward: that level, or "no preference", and no figure worked out at a default level
    if ((l.book || l.check) && prefLevel(o)) { z.tier = l.tierName || ''; z.t = o.tiers[l.s.pref] ? l.s.pref : ''; z.pref = z.tier || 'no preference'; if (l.check) { delete z.price; delete z.parts; delete z.firstCutExtra; z.first = false; } }
    if (l.included) { z.kind = 'included'; z.includedIn = l.included; z.tier = ''; delete z.price; delete z.parts; delete z.firstCutExtra; z.first = false; }
    if (l.byAns) z.why = l.byAns;
    if (l.s.unsure && o.unsureZones && !l.book && !l.check) z.zonesUnsure = true;
    return z; });
}
// the customer's price in one line, from the same totals as every screen (for "your price is now …" after a removal)
function priceNow() { if (!S.sel.length) return ''; const T = OCQ.totals(P, lines()), p = [];
  if (T.once.total) p.push(money(T.once.total) + ' one-time incl. GST'); if (T.visit.total) p.push(money(T.visit.total) + ' a visit incl. GST'); return p.join(' + '); }
const headline = T => T.once.total ? money0(T.once.total) + (T.visit.total ? ' + ' + money0(T.visit.total) + '/visit' : '') : T.visit.total ? money0(T.visit.total) + '/visit' : T.check.length ? 'priced from photos' : 'site visit';

// ---- unfinished quote: saved only when the visitor asked for it ("Email it", or a reminder box ticked), at most 3 updates.
// A copy goes only to the address confirmed with Email it; a reminder (with the estimate) only to the address shown beside
// the box when it was ticked. Unticking is sent too, so the filed choice is always the latest: seq orders this browser's
// saves and the server keeps the newest. Typing an email and leaving saves nothing.
const remindAddr = () => S.remind && EM_RE.test(S.remindTo || '') ? S.remindTo : '';
// everything the emailed copy says (sizes, levels, frequency, first cut, preferences, site factors, answers, prices):
// the saved copy is current only while this matches what was last stored
function savedContent(L, T) { L = L || lines(); T = T || OCQ.totals(P, L); const pc = pcNorm(S.pc);
  return JSON.stringify([pc, headline(T), mode(), sysLines(L), S.f, chosen(L), pairsOut()]); }
const copyCurrent = () => !!S.saved && S.savedKey === savedContent();
// Resolves true when the server stored the choice, false when the save failed, null when there was nothing to send.
// "Email it" shows its ✓ on true alone. The 3-save limit is for routine updates (prices, size, leaving the page): a changed
// choice (copy, reminder, offers) is always sent, so what is filed matches the boxes on screen.
function savePartial(opt) {
  opt = opt || {};
  // A copy only for "Email it"; a reminder only if explicitly selected in the estimate panel.
  const remindTo = remindAddr(), copyTo = opt.copyTo || S.saved || '', consent = !!(copyTo || remindTo), mkTo = mkAddr(), choice = [copyTo, remindTo, mkTo].join('|');
  if (!API || S.callMode || S.sent || (consent ? !S.sel.length : !S.filed)) return Promise.resolve(null);
  const L = lines(), T = OCQ.totals(P, L), pc = pcNorm(S.pc), ar = pc ? areaOf(pc) : null, content = savedContent(L, T);
  const key = [copyTo, remindTo, mkTo, content].join('|');
  if (key === S.partialKey && !opt.force) return Promise.resolve(null);
  // routine updates are capped; a change to a quote someone asked us to email is sent (up to 6), so the copy is never an older price
  if (consent && !opt.force && choice === S.sentChoice && (S.partials >= 6 || (S.partials >= 3 && !(copyTo && content !== S.savedKey)))) return Promise.resolve(null);
  S.partialKey = key; if (consent) { S.partials++; S.filed = true; } S.pseq = (S.pseq || 0) + 1; keep();
  // time since this estimate was started (kept across reloads), not since this page load
  const base = { kind: 'partial', ref: S.ref, seq: S.pseq, done: !!opt.done, elapsedMs: Date.now() - (S.started || T0), botcheck: ($('#hp') || {}).value || '' };
  const body = !consent ? Object.assign(base, { wantsCopy: false, reminder: false })
    : Object.assign(base, { wantsCopy: !!copyTo, copyEmail: copyTo, reminder: !!remindTo, reminderEmail: remindTo, postal: pc, area: ar ? ar.name : '', marketing: !!mkTo, marketingEmail: mkTo,
      total: headline(T), local: mode() === 'local', lines: sysLines(L), f: S.f, text: chosen(L).concat(pairLines()).join('\n'), pairs: pairsOut(), track, page: location.pathname + location.search, priceList: P.built });
  const fail = () => { if (S.partialKey === key) S.partialKey = ''; return false; };   // a failed save is retried on the next change
  try {
    const ac = typeof AbortController === 'function' ? new AbortController() : null, tm = ac && setTimeout(() => ac.abort(), 15000);
    return fetch(API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac ? ac.signal : undefined })
      .then(r => r.ok ? r.json() : null).then(j => { if (S.ref !== base.ref || S.pseq !== base.seq) return false; if (j && j.ok === true && j.stored !== false && !j.stale) { S.sentChoice = choice; if (copyTo) S.savedKey = content; keep(); return true; } return fail(); }, fail)
      .finally(() => clearTimeout(tm));
  } catch (x) { return Promise.resolve(fail()); }
}
// a choice the visitor just made (reminder on or off, offers): saved now; a failed save is shown and tried again
let choiceTry = 0, choiceTimer = null;
function saveChoice() {
  clearTimeout(choiceTimer);
  return savePartial().then(r => {
    const msg = r === false ? 'That change hasn’t saved yet. We’re trying again; please check your connection.' : '';
    ['emerr', 'choiceerr'].forEach(id => { const e = $('#' + id); if (e && (msg || e.dataset.save)) { e.textContent = msg; e.dataset.save = msg ? '1' : ''; } });
    if (r === false && choiceTry < 3) { choiceTry++; choiceTimer = setTimeout(saveChoice, 4000); }
    if (r !== false) choiceTry = 0;
    return r;
  });
}
// the reminder box: asked for one address, the one shown beside it; a different address there later clears the choice
function setRemind(on, addr) {
  if (on && !EM_RE.test(addr || '')) return false;
  S.remind = !!on; S.remindTo = on ? addr : ''; S.remindCopy = false; keep(); saveChoice(); return true;
}
// offers by email: to the address beside the box when it was ticked (the contact screen's box: the address on the form)
const mkAddr = () => !S.mk ? '' : S.mkBy === 'contact' ? (EM_RE.test(contactEm()) ? contactEm() : '') : S.mkTo;
function setMk(on, by, addr) {
  if (on && by === 'panel' && !EM_RE.test(addr || '')) return false;
  S.mk = !!on; S.mkBy = on ? by : ''; S.mkTo = on && by === 'panel' ? addr : ''; keep(); if (S.filed) saveChoice(); return true;
}
function addrChanged(v, where) {
  // offers ticked beside the estimate panel's address end when that address changes
  if (S.mk && S.mkBy === 'panel' && where !== 'contact' && v !== S.mkTo) { S.mk = false; S.mkBy = ''; S.mkTo = ''; ['mk', 'mk2'].forEach(id => { const b = $('#' + id); if (b) b.checked = false; }); if (S.filed) saveChoice(); }
  if (!S.remind || v === S.remindTo) return;
  S.remind = false; S.remindTo = ''; S.remindCopy = false; saveChoice();
  const b = $('#rm'); if (b) b.checked = false;
}
const contactEm = () => (S.c.em != null ? S.c.em : S.em || '').trim();
// ---- anonymous step counter (no name, email, address or postal code): how far a visitor got, screen by screen
const STAGES = ['service', 'postal', 'details', 'price', 'book', 'form', 'sent'];
let stepSent = '', stepN = 0, stageMax = -1;
function stageNow() {
  if (S.sent && S.sent.how === 'form') return 'sent';
  if (!S.sel.length) return '';
  const started = ['nm', 'ph', 'ad'].some(k => (S.c[k] || '').trim());
  return started ? 'form' : { need: 'service', where: 'service', details: 'details', price: 'price', book: 'book', contact: 'book' }[S.step] || '';
}
// sent when the area is known and at the milestones (price shown, form started, sent), and when the visitor leaves
function step(leaving) {
  if (!API || !P) return;
  const st = stageNow(), i = STAGES.indexOf(st); if (i < 0) return;
  stageMax = Math.max(stageMax, i);
  const stage = STAGES[stageMax], m = mode();
  const milestone = ['details', 'price', 'form', 'sent'].includes(stage) || (stage === 'service' && m !== 'unknown');
  if (!leaving && !milestone) return;
  const services = S.sel.map(x => x.id), key = stage + '|' + services.join() + '|' + m;
  if (key === stepSent || stepN >= 8) return;
  stepSent = key; stepN++;
  const body = { kind: 'visit', flow: 2, vid: S.vid, stage: stage === 'service' && m !== 'unknown' ? 'postal' : stage, zone: m === 'unknown' ? '' : m === 'local' ? 'local' : projOK() ? 'far' : 'outside', services, priced: m === 'local' && S.sel.some(x => !off(x.id).book && !off(x.id).photo),
    emailGiven: EM_RE.test(S.em) || EM_RE.test((S.c.em || '').trim()), returning: S.returning || S.back, phone: matchMedia('(max-width: 700px)').matches, seconds: Math.round((Date.now() - T0) / 1000),
    ref: S.sent || S.saved ? S.ref : '', track, elapsedMs: Date.now() - T0, botcheck: ($('#hp') || {}).value || '' };
  try { fetch(API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {}); } catch (x) { /* best effort */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { savePartial(); step(true); } });
addEventListener('pagehide', () => { savePartial(); step(true); });

// Warm the challenge before the send, refresh aged tokens and wait for
// a loading widget. A missing result can save the lead but never start setup.
async function tsToken(strict=false) {
  if (!ON().turnstileSiteKey || !$('#tsbox')) return '';
  if(tsTok && Date.now()-tsAt<260000){
    const t=tsTok;tsTok='';return t;
  }
  return new Promise(resolve=>{
    const start=Date.now();let timer;
    const finish=t=>{
      if(tsWait!==finish)return;
      clearTimeout(timer);tsWait=null;tsTok='';resolve(t);
    };
    const timeout=()=>{
      if(tsWait!==finish)return;
      if(tsNeedsTap&&Date.now()-start<90000){timer=setTimeout(timeout,1000);return;}
      tsErr='check timed out';finish('');
    };
    tsWait=finish;timer=setTimeout(timeout,strict?15000:3500);
    if(tsWidget==null){
      if(tsErr && !window.turnstile)window.__tsLoading=false;
      if(tsErr && window.turnstile?.render && window.ocTsReady){tsErr='';window.ocTsReady();return;}
      tsErr='';tsInit();
    }else if(tsErr||tsTok||tsAt){
      tsErr='';tsAt=0;tsTok='';tsNeedsTap=false;
      try{turnstile.reset(tsWidget);}catch{tsErr='check unavailable';finish('');}
    }
    if(tsNeedsTap)showCheck();
  });
}
let sending = false;
// ?debug=1 shows each step of a send on screen (for troubleshooting on a phone)
const DEBUG = params.get('debug') === '1', T1 = Date.now();
function dbg(m) { if (!DEBUG) return; let el = document.getElementById('dbg'); if (!el) { el = document.createElement('pre'); el.id = 'dbg'; el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;max-height:40vh;overflow:auto;margin:0;padding:8px;background:#111;color:#9f9;font:12px monospace;z-index:99;white-space:pre-wrap'; document.body.appendChild(el); }
  el.textContent += ((Date.now() - T1) / 1000).toFixed(1) + 's ' + m + '\n'; }
let tsAt=0, tsWidget = null, tsWait = null, tsTok = '', tsErr = '', tsNeedsTap = false;
// Keep the real provider iframe in the form. Cloudflare alone controls whether
// interaction is necessary. A slow or failed check must never imply mail was sent.
function showCheck() {
  if(!tsWait)return;
  const box=$('#tsbox'),err=$('#err');
  if(err)err.textContent='Complete the check above to continue.';
  box?.scrollIntoView({block:'center'});
}
let tsRender=0;
function tsDetach(){
  ++tsRender;
  if(tsWait)tsWait('');
  if(tsWidget!=null){try{window.turnstile.remove(tsWidget);}catch{}}
  tsWidget=null;tsNeedsTap=false;tsTok='';tsAt=0;tsErr='';
}
function tsInit() {
  const key=ON().turnstileSiteKey;
  if(!key || !API || tsWidget!=null || !$('#tsbox'))return;
  window.ocTsReady=()=>{
    const box=$('#tsbox');
    if(!box||tsWidget!=null)return;
    const epoch=++tsRender;
    const current=()=>epoch===tsRender&&box.isConnected;
    const fail=reason=>{
      if(!current())return true;
      tsErr=reason;tsNeedsTap=false;tsTok='';tsAt=0;
      dbg(reason);if(tsWait)tsWait('');return true;
    };
    try{
      tsWidget=window.turnstile.render(box,{
        sitekey:key,action:'quote',execution:'render',appearance:'interaction-only',
        size:'flexible',retry:'never','refresh-expired':'auto','refresh-timeout':'manual',
        'response-field':false,
        callback:t=>{
          if(!current())return;
          tsAt=Date.now();tsNeedsTap=false;tsTok=t;tsErr='';
          if(tsWait)tsWait(t);
        },
        'expired-callback':()=>{if(current()){tsTok='';tsAt=0;}},
        'before-interactive-callback':()=>{if(current()){tsNeedsTap=true;showCheck();}},
        'after-interactive-callback':()=>{if(current())tsNeedsTap=false;},
        'timeout-callback':()=>fail('check timed out'),
        'error-callback':code=>fail('check failed '+String(code||'').replace(/[^0-9]/g,'').slice(0,6))
      });
    }catch{tsWidget=null;fail('check could not start');}
  };
  if(window.turnstile?.render){window.ocTsReady();return;}
  if(window.__tsLoading)return;
  window.__tsLoading=true;
  const sc=document.createElement('script');
  sc.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ocTsReady';
  sc.async=true;if(pageNonce)sc.nonce=pageNonce;
  sc.onerror=()=>{
    tsErr='check could not load';window.__tsLoading=false;sc.remove();
    if(tsWait)tsWait('');
  };
  document.head.appendChild(sc);
}
function finishSavedRequest(){
  tsDetach();
  S.sent={how:'form',c:S.c,cardDeferred:true};S.remind=false;
  try{sessionStorage.removeItem(CARD_KEEP);sessionStorage.removeItem(KEEP);}catch{}
  $('#app').innerHTML=`<div class="ok" id="done" role="status" tabindex="-1"><b role="heading" aria-level="1">No card added</b><p>Your request is saved. We’ll send your estimate, and you can save a card when you accept it. No paid work is booked until then.</p><p>Keep your reference ${esc(S.ref)}</p></div>`;
  $('#bar').hidden=true;$('#done').focus();
}
async function submit(e, cardIntent=false) {
  e.preventDefault();
  if (sending) return;
  const PQ = ON().projectQs || {}, pq = (k, Q) => Q && Q.opts.includes(S.c[k]) && S.sel.some(x => isProject(off(x.id))) ? S.c[k] : '';
  const c = { nm: $('#nm').value.trim(), ph: $('#ph').value.trim(), em: $('#em').value.trim(), ad: $('#ad').value.trim(), pc: pcNorm(S.pc), wh: S.c.wh || '', hr: HEARD.includes($('#hr').value) ? $('#hr').value : '', nt: $('#nt').value.trim().slice(0, 1500),
    bud: pq('bud', PQ.budget), pst: pq('pst', PQ.stage) };
  const err = $('#err');
  dbg('send pressed');
  const bad = (id, msg) => { err.textContent = msg; const el = $('#' + id); if (el) { if(el.closest('details'))el.closest('details').open=true;fieldError(el,msg); } };
  if (!c.nm) return bad('nm', 'Please add your name.');
  if (cardIntent&&!c.em)return bad('em','Enter your email to save a card. No email? Choose “Send me the estimate” below.');
  if (!c.ph && !c.em) return bad('em', 'Enter your email or add a phone number.');
  if (c.ph && !phoneOK(c.ph)) return bad('ph', 'That phone number looks incomplete. Include the area code, or leave it blank and use your email.');
  if (c.em && !EM_RE.test(c.em)) return bad('em', 'That email address doesn’t look right.');
  if (!c.ad) return bad('ad', 'Please add the property address.');
  if (!c.pc) { go('where'); return; }
  c.requestedStart=whNow(lines());
  c.wh = whNow(lines());   // unanswered stays unspecified (never "as soon as possible" or a season start by default)
  let limited = false;
  const L = lines(), T = OCQ.totals(P, L), ar = areaOf(c.pc);
  const serviceRequested = c.wh !== PRICING_ONLY && L.some(l=>!l.outside&&!l.book&&!l.check&&!l.included);
  let card=null;
  if(cardIntent===true){
    if(!cardContactAvailable(L,T))return;
    const agree=$('#card-consent');
    if(!agree?.checked){err.textContent='Tick the box to save your card, or choose “'+$('#go').textContent+'” below.';agree?.setAttribute('aria-invalid','true');agree?.focus();return;}
    if(!EM_RE.test(c.em)||c.em.length>160||c.em.includes('..')||!/^[a-z0-9_+%-][a-z0-9._+%-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(c.em))return bad('em','Enter your email to get a code.');
    if(c.nm.length<3)return bad('nm','Enter your full name.');
    if(!/\d/.test(c.ad)||!/[a-zA-Z]{2}/.test(c.ad))return bad('ad','Include your street number and name.');
    const embedded=c.ad.match(/\b([a-z]\d[a-z] *\d[a-z]\d)\b/i);
    if(embedded&&pcNorm(embedded[1])!==c.pc)return bad('ad','The postal codes differ. Check the address or tap Change postal code.');
    try{
      card=JSON.parse(sessionStorage.getItem(CARD_KEEP)||'null');
      if(!card||card.ref!==S.ref||!card.proof)card={ref:S.ref,month:'20'+S.ref.slice(4,6)+'-'+S.ref.slice(6,8),proof:cardProof(),stage:'send_code'};
      sessionStorage.setItem(CARD_KEEP,JSON.stringify(card));
    }catch{return bad('em','This browser cannot resume Stripe. You can still ask for prices.');}
  }
  const subject = `Instant quote — ${c.nm} — ${ar.name || c.pc} — ${headline(T)}${T.check.length && (T.once.total || T.visit.total) ? ' — photos' : ''}${T.book.length && headline(T) !== 'site visit' ? ' — site visit' : ''}`;
  let text = quoteText(L, T, c);
  const wantsVisit = c.wh !== PRICING_ONLY && T.book.some(l => !l.outside) && S.visit ? S.visit : null, visitLabel = wantsVisit ? OCQ.visitLabel(P, wantsVisit.date, wantsVisit.part) : '';
  if (visitLabel) text += '\nSite visit window requested: ' + visitLabel;
  sending=true;
  const controls=Array.from($('#req').querySelectorAll('input,button,textarea,select')).filter(el=>!el.disabled);
  controls.forEach(el=>el.disabled=true);
  const unlock=()=>{sending=false;controls.forEach(el=>el.disabled=false);};
  if (API) {
    err.textContent = ON().turnstileSiteKey && !tsTok ? 'Checking you’re a real person…' : 'Sending…';
    const ts = await tsToken(!!card);err.textContent = 'Saving your request…'; dbg('token ' + (ts ? 'ok' : 'none') + (tsErr ? ' · ' + tsErr : ''));
    // same reference on every attempt, so a request that did arrive is never filed twice
    const payload = { kind: 'quote', ref: S.ref, subject, text, contact: c, area: ar.name, local: mode() === 'local', marketing: !!mkAddr(), marketingEmail: mkAddr(), lines: sysLines(L), pairs: pairsOut(), f: S.f, book: T.book.filter(l => !l.outside).map(l => l.id), outside: T.book.filter(l => l.outside).map(l => l.id), freeVisit: freeVisit(), check: T.check.map(l => l.id), visit: wantsVisit, track, page: location.pathname + location.search, priceList: P.built, elapsedMs: Date.now() - T0, ts, botcheck: ($('#hp') || {}).value || '' };
    if(serviceRequested)payload.serviceRequested=true;
    if(card&&resumeCard)payload.resumeCard=true;
    if(card){
      payload.cardConsent={version:'card-save-v2',accepted:true,proof:card.proof,verifyEmail:true,requestService:true};
      if(T.book.length||T.check.length)payload.cardConsent.pricedServices=payload.lines.filter(l=>l.kind==='priced').map(l=>l.id);
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      // Verification tokens are single-use, including after a failed storage attempt.
      if (attempt > 1) payload.ts = await tsToken(!!card);
      const body = JSON.stringify(payload);
      const ctl = new AbortController(), tmo = setTimeout(() => ctl.abort(), 12000);
      let again = false;
      try {
        const r = await fetch(API, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body });
        clearTimeout(tmo);
        const j = await r.json().catch(() => ({}));
        dbg('filer answered ' + r.status + ' ' + (j.error || (j.ok ? 'ok' : '')));
        // sent: no reminder is needed any more (a copy already asked for still goes)
        if (r.ok && j.ok === true && j.ref === S.ref) { if (S.filed && S.remind) { S.remind = false; S.remindTo = ''; savePartial({ force: true, done: true }); }
          if(card&&j.ref===S.ref&&j.cardSetup?.ref===S.ref&&j.cardSetup.month===card.month){
            // Only the exact server-filed receipt authorizes progression. Keep the capability
            // in this tab, never in the redirect URL. The quote draft is no longer needed.
            try{sessionStorage.setItem(CARD_KEEP,JSON.stringify({...card,stage:'send_code',filed:true,hint:c.em[0]+'•••@'+c.em.split('@')[1]}));sessionStorage.removeItem(KEEP);location.assign('/quote/card-return.html');return;}catch{/* saved lead still gets normal receipt */}
          }
          if(card&&j.ref===S.ref&&j.retryCheck===true){
            resumeCard=true;unlock();keep();
            $('#card-continue').textContent='Retry verification';
            $('#go').textContent='Stop setup';
            err.textContent=tsErr==='check could not load'?'Request saved. The check couldn’t load, so no code was sent.':'Request saved. The security check didn’t finish, so no code was sent.';
            err.focus();return;
          }
          if(card){try{sessionStorage.removeItem(CARD_KEEP);}catch{}}
          sending = false; S.sent = { how: 'form', c, cardDeferred:!!card, visit: visitLabel, vw: j.visitHeld === true ? wantsVisit : null, pendingVisit: !!wantsVisit && j.visitHeld !== true, texted: j.text === 'sent', serviceRequested, nativeReview: c.wh !== PRICING_ONLY && j.ref === S.ref && j.onboarding === 'native-estimate-review' }; render(); scrollTo(0, 0); step(); return; }
        if(card&&r.status===409&&!['window full','window closed'].includes(j.error)){unlock();err.textContent='No code sent. Check that the details match your saved request.';err.focus();return;}
        if (r.status === 409) {   // the window filled (or closed) while they were typing: nothing was sent, offer the others
          sending = false; S.visit = null; S.slots = Array.isArray(j.slots) ? j.slots : null; S.c.nm = c.nm; S.c.ph = c.ph; S.c.em = c.em; S.c.ad = c.ad; S.c.nt = c.nt;
          go('book'); const vb = $('#visit'); if (vb) { vb.insertAdjacentHTML('afterbegin', '<div class="err" role="alert">That site visit time was just taken. Please pick another time, or choose no preference, then send again.</div>'); vb.scrollIntoView({ block: 'center' }); }
          return;
        }
        limited = r.status === 429;
        again = r.status >= 500;
      } catch (x) { clearTimeout(tmo); dbg('send failed'); again = true; }
      if (!again || attempt === 2) break;
      const e3 = $('#err'); if (e3) e3.textContent = 'Weak connection. Trying once more…';
      await new Promise(res => setTimeout(res, 1500));
    }
  }
  unlock();
  // Keep this form and its original reference for a safe retry, including after a lost receipt.
  const message = limited ? 'Too many attempts. Please wait a few minutes and try again.'
    : 'We couldn’t confirm your request. Your details are still here. Try again below.';
  err.innerHTML = `${message} Or call <a href="tel:${TEL}">${PHONE}</a> with reference ${esc(S.ref)}.`;
  err.focus();
}

// "Add to my calendar" for a requested visit window (a small .ics file; times are local to the property)
function icsHref(vw) {
  const V = ON().visits || {}, w = (V.windows || []).find(x => x.id === vw.part); if (!w) return '';
  const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:to|[–-])\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(w.hours || ''); if (!m) return '';
  const h24 = (h, ap) => (+h % 12) + (/pm/i.test(ap) ? 12 : 0), d = vw.date.replace(/-/g, '');
  const t = (h, mi) => String(h).padStart(2, '0') + (mi || '00') + '00';
  const a = t(h24(m[1], m[3] || m[6]), m[2]), b = t(h24(m[4], m[6]), m[5]);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Outside Concepts//Quote//EN', 'BEGIN:VEVENT', 'UID:' + S.ref + '@outsideconcepts.ca', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART:' + d + 'T' + a, 'DTEND:' + d + 'T' + b, 'SUMMARY:Outside Concepts site visit (requested)', 'DESCRIPTION:Reference ' + S.ref + '. We confirm your exact arrival time by text or email. ' + PHONE, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
}
function renderSent(T, L) {
  $('#bar').hidden = true;
  const c = S.sent.c, next = c.wh === PRICING_ONLY ? 'about your pricing enquiry' : (S.sent.serviceRequested || S.sent.nativeReview || mowingPaymentScope(L, T)) ? 'with your estimate' : T.book.some(l => !l.outside) ? 'to book your site visit' : T.book.length && !T.check.length && !T.once.lines.length && !T.visit.lines.length ? 'about your project' : T.check.length ? 'with your price' : 'to review your enquiry';
  let h = `<div class="ok" id="done" role="status" tabindex="-1"><b role="heading" aria-level="1">Thanks, ${esc(c.nm.split(' ')[0])} — your request is in.</b><br>Reference ${S.ref}. We'll be in touch within one business day ${next}.${EM_RE.test(c.em || '') ? ` We’ll email a confirmation to <b>${esc(c.em)}</b> within one business day.` : ''}${c.wh !== PRICING_ONLY && S.sent.visit ? `<br>You asked for <b>${esc(S.sent.visit)}</b>. ${S.sent.pendingVisit ? 'This time is a request only. We’ll contact you to confirm availability.' : 'We’ll confirm your exact arrival time by text or email.'}` : ''}${S.sent.texted ? `<br>We’ve just texted you from <b>${PHONE}</b>. Save the number: that’s us.` : ''}</div>`;
  if(c.requestedStart&&c.requestedStart!==PRICING_ONLY)h+='<p class="note">Preferred start: '+esc(startLabel(c.requestedStart))+'. No work booked.</p>';
  if (S.sent.how === 'form' && c.wh !== PRICING_ONLY && S.sent.vw) { const href = icsHref(S.sent.vw); if (href) h += `<p><a class="btn ghost" id="ics" href="${href}" download="outside-concepts-visit.ics">Add the visit to my calendar</a></p>`; }
  if (S.sent.how === 'form' && T.check.length && S.sent.texted) h += `<div class="note photos"><b>📷 Next: reply to our text with 3–4 photos.</b><br>We text your price within one business day.${photoGuide(L)}</div>`;
  else if (S.sent.how === 'form' && T.check.length) h += `<div class="note photos"><b>📷 Next: send us a few photos.</b><br>Can’t text photos? Call <a href="tel:${TEL}">${PHONE}</a> for help.<br>${esc(PHOTOS().text)} Please include <b>${S.ref}</b>.${photoGuide(L)}${PHOTOS().phone ? ` <a class="btn ghost" href="sms:${esc(PHOTOS().phone.replace(/\D/g, '').replace(/^(\d{10})$/, '+1$1'))}?&body=${encodeURIComponent('Photos for ' + S.ref)}">Text photos now</a>` : ''}</div>`;
  if (S.sent.how === 'form') { h += nextSteps(T, L); if (c.wh === PRICING_ONLY) h += '<div class="note"><b>Pricing enquiry only.</b> No payment method is needed. No visit or work has been booked by this request.</div>'; else if (S.sent.nativeReview) h += '<div class="note"><b>No payment has been taken.</b> We’ll confirm your estimate and availability.</div>'; else if (S.sent.serviceRequested) h += '<div class="note"><b>No card yet, so no paid work is booked.</b> We’ll send your estimate. You save a card when you accept it, then we confirm your start date.</div>'; else h += mowingPaymentNotice(L, T, c.wh); }
  if(S.sent.cardDeferred)h=`<div class="ok" id="done" role="status" tabindex="-1"><b role="heading" aria-level="1">Request saved. No code sent.</b><p>Card setup couldn’t start, so no paid work is booked. We’ll send your estimate, and you can save a card when you accept it.</p><p>Reference ${esc(S.ref)}</p></div>`;
  h += `<h2>What you asked for</h2><div class="card">${L.map(priceRow).join('')}${totalsTable(T)}</div><p><button class="btn ghost" id="again">Start a new quote</button> <button class="btn ghost" id="prt">Print</button></p>`;
  $('#app').innerHTML = h;
  $('#app').querySelectorAll('[data-edit],[data-rm]').forEach(b => b.remove());
  $('#again').onclick = () => { resumeCard=false; S.sent = null; S.sel = []; S.view = null; S.saved = null; S.savedKey = ''; S.pair = {}; S.dropped = []; S.emUpd = false; S.emErr = false; S.emOpen = false; S.em = ''; S.mk = false; S.mkTo = ''; S.mkBy = ''; S.remindCopy = false; S.remind = false; S.remindTo = ''; S.filed = false; S.pseq = 0; S.back = false; S.visit = null; S.slots = null; S.exact = {}; S.qErr = {}; S.ans = {}; S.f = { condition: 'normal', slope: 'flat', access: 'direct', ground: 'normal' }; S.linkFail = false; S.undo = null; S.sentChoice = ''; S.started = Date.now(); S.emBusy = false; stepSent = ''; stepN = 0; stageMax = -1; S.ref = newRef(); S.partials = 0; S.partialKey = ''; S.c = {}; go('need'); };
  $('#prt').onclick = () => print();
  const done = $('#done'); if (done) done.focus({ preventScroll: true });
}

// A call is an office task only. It never submits the quote, reserves a window
// or begins card setup. Keep the same OCQ reference on refresh and retry.
const dayPattern=/^20\d\d-\d\d-\d\d$/;
function localDay(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function startLabel(v){
 if(!dayPattern.test(v))return v||'To discuss by phone';
 const d=new Date(v+'T12:00:00Z');
 return Number.isFinite(+d)?d.toLocaleDateString('en-CA',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}):'Choose a date';
}
function setupTiming(){
 const sel=$('#wh'); if(!sel)return;
 const value=S.c.wh||'';
 const exact=dayPattern.test(value);
 if(value==='I’m not sure yet'&&![...sel.options].some(o=>o.value===value))sel.add(new Option(value,value,false,true));
 sel.add(new Option('Choose a specific date','specific'));
 if(exact||value==='specific')sel.value='specific';
 sel.insertAdjacentHTML('afterend','<div id="start-wrap" hidden><label for="preferred-date" class="l">Preferred start date</label><input class="f" type="date" id="preferred-date" min="'+localDay()+'"><div id="date-error" class="err" role="alert"></div><p class="help">We’ll confirm availability with you.</p></div>');
 const block=$('#start-wrap'),field=$('#preferred-date');
 if(exact)field.value=value;
 block.hidden=sel.value!=='specific';
 sel.onchange=()=>{
   if(sel.value==='specific'){
     block.hidden=false;S.c.wh=field.value||'specific';keep();field.focus();return;
   }
   S.c.wh=sel.value;keep();
   if(S.callMode)block.hidden=true;
   else render();
 };
 field.oninput=field.onchange=()=>{S.c.wh=field.value||'specific';$('#date-error').textContent='';field.removeAttribute('aria-invalid');keep();};
}
function dateOK(){
 if($('#wh')?.value!=='specific')return true;
 const d=$('#preferred-date');
 if(d.value&&d.value>=localDay()&&d.validity.valid)return true;
 $('#date-error').textContent='Choose today or a later date, or select a different start option.';
 d.setAttribute('aria-invalid','true');d.setAttribute('aria-describedby','date-error');d.focus();d.scrollIntoView({block:'center'});return false;
}
function fieldError(input,msg){
 const id=input.id+'-issue';
 let hint=document.getElementById(id);
 if(!hint){
   hint=document.createElement('div');hint.id=id;hint.className='field-issue';
   input.after(hint);input.setAttribute('aria-describedby',((input.getAttribute('aria-describedby')||'')+' '+id).trim());
   input.addEventListener('input',()=>{if($('#err')?.textContent===hint.textContent)$('#err').textContent='';hint.textContent='';input.removeAttribute('aria-invalid');});
 }
 hint.textContent=msg;input.setAttribute('aria-invalid','true');input.focus({preventScroll:true});input.scrollIntoView({block:'center'});
}
function showCall(mode){
 if(!API||sending||resumeCard)return;
 S.callMode=mode;
 try{history.pushState({st:S.step,di:S.di,call:mode},'');}catch{}
 render();window.scrollTo(0,0);$('#call-title')?.focus({preventScroll:true});
}
// The official ALTCHA component and worker are both served from this site.
// No third-party network request, cookie, contact data or extra customer step.
let phoneLibrary;
function loadPhoneLibrary(){
  if(phoneLibrary)return phoneLibrary;
  phoneLibrary=new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    sc.type='module';sc.src='/quote/verification/widget-3.9.2.js';
    if(pageNonce)sc.nonce=pageNonce;
    const fail=()=>{sc.remove();phoneLibrary=null;reject(Error('Verification unavailable'));};
    sc.onerror=fail;
    sc.onload=()=>{
      if(!customElements.get('altcha-widget')||!window.$altcha?.algorithms)return fail();
      window.$altcha.algorithms.set('PBKDF2/SHA-256',()=>new Worker('/quote/verification/worker-3.9.2.js'));
      resolve();
    };
    document.head.appendChild(sc);
  });
  return phoneLibrary;
}
async function phoneCheck(payload,controller){
  const signal=controller.signal;
  let widget=null,aborted;
  const stop=new Promise((_,reject)=>{
    aborted=()=>reject(Error('Check cancelled'));
    signal.addEventListener('abort',aborted,{once:true});
  });
  const wait=p=>Promise.race([p,stop]);
  try{
    const elapsedMs=Math.max(0,Date.now()-S.started);
    if(elapsedMs<4100)await wait(new Promise(ok=>setTimeout(ok,4100-elapsedMs)));
    const [r]=await wait(Promise.all([
      fetch(API,{method:'POST',headers:{'content-type':'application/json'},signal,cache:'no-store',
        body:JSON.stringify({kind:'callbackCheck',ref:payload.ref,botcheck:payload.botcheck,elapsedMs:Date.now()-S.started})}),
      loadPhoneLibrary()
    ]));
    if(!r.ok)throw Error('Check unavailable');
    const j=await wait(r.json());
    if(!j.ok||!j.id||j.challenge?.parameters?.data?.ref!==payload.ref||
       j.challenge.parameters.data.id!==j.id||j.challenge.parameters.data.action!=='quoteCallback')throw Error('Check mismatch');
    widget=document.createElement('altcha-widget');
    widget.setAttribute('auto','off');widget.setAttribute('display','invisible');
    widget.setAttribute('language','en');widget.hidden=true;
    widget.setAttribute('configuration',JSON.stringify({humanInteractionSignature:false}));
    const mounted=new Promise(ok=>widget.addEventListener('load',ok,{once:true}));
    document.body.appendChild(widget);
    await wait(mounted);
    await wait(widget.configure({challenge:j.challenge,humanInteractionSignature:false,workers:2,minDuration:0}));
    const result=await wait(widget.verify({controller}));
    if(signal.aborted||!result?.solution)throw Error('No verification');
    return {id:j.id,solution:result.solution};
  }finally{
    signal.removeEventListener('abort',aborted);
    widget?.remove();
  }
}

function callView(L,T){
 const measure=S.callMode==='measure';
 const services=L.map(l=>esc(l.o.name)).join(', ');
 const when=whNow(L);
 const choices=whOpts(L).concat('I’m not sure yet');
 const sum=measure?null:barSum(L,T);
 $('#bar').hidden=true;$('#bar').innerHTML='';
 document.body.dataset.step='callback';
 $('#app').innerHTML=`<button class="lnk backl" id="call-back" type="button">‹ Back to my choices</button>
 <h2 id="call-title" tabindex="-1" role="heading" aria-level="1">${measure?'Get help with lawn size':'Request a call'}</h2>
 <form class="card call-form" id="call-form" novalidate>
 <div class="call-summary"><b>${services}</b> · ${esc(pcNorm(S.pc))}
 ${measure?'<p>We’ll help you work out the size by phone. No measurements or photos needed now.</p>':T.visit.total||T.once.total?'<p>'+sum.main+' '+sum.sub+'</p>':''}</div>
 <label class="l" for="nm">Your name</label><input class="f" id="nm" autocomplete="name" maxlength="65" required>
 <label class="l" for="ph">Home or mobile phone</label><input class="f" id="ph" type="tel" inputmode="tel" placeholder="Include area code" maxlength="24" autocomplete="tel" required>
 <label class="l" for="wh">When would you like work to start?</label>
 <select id="wh" class="f"><option value="">Discuss it on the call</option>${choices.map(x=>'<option'+(when===x?' selected':'')+'>'+esc(x)+'</option>').join('')}</select>
 <details class="call-notes"${S.c.nt||S.c.ad?' open':''}><summary>Address or notes (optional)</summary>
 <label class="l" for="ad">Street address</label><input class="f" id="ad" autocomplete="street-address" maxlength="180">
 <label class="l" for="nt">Anything we should know?</label><textarea class="f" id="nt" maxlength="500" placeholder="Please leave out gate codes"></textarea></details>
 <p class="help">We’ll call about your request within one business day. No email or card needed. This won’t book work or a visit.</p>
 <input id="hp" name="oc_x7q" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-5000px;width:1px;height:1px">
 <p id="call-state" role="status" aria-live="polite"></p>
 <button type="button" class="lnk" id="cancel-check" hidden>Cancel check and edit my details</button>
 <div id="err" tabindex="-1" class="err" role="alert"></div>
 <button type="submit" id="send-call" class="btn">Request a call</button>
 <details class="call-notes" id="office-choice">
 <summary>Having trouble with the check?</summary>
 <p class="help">Send these details to our office instead. We’ll review your request before arranging a phone call. No email or card needed.</p>
 <button type="submit" id="send-review" class="btn ghost">Send to the office for review</button>
 </details></form>`;
 for(const k of ['nm','ph','ad','nt']){
   const el=$('#'+k);el.value=S.c[k]||'';
   el.oninput=el.onchange=()=>{S.c[k]=el.value;keep();if(k==='nm'||k==='ph')step();};
 }
 setupTiming();
 $('#call-back').onclick=()=>{
   if(sending)return;
   S.callMode='';go(S.step,S.di,true);
 };
 const form=$('#call-form'),btn=$('#send-call'),cancel=$('#cancel-check'),status=$('#call-state');
 form.onsubmit=async e=>{
   e.preventDefault();if(sending)return;
   const err=$('#err');
   const nm=$('#nm').value.trim(),ph=$('#ph').value.trim();
   if(!/\p{L}/u.test(nm))return fieldError($('#nm'),'Please enter your name.');
   if(!/^1?[2-9]\d{2}[2-9]\d{6}$/.test(ph.replace(/[\s+.()-]/g,'')))return fieldError($('#ph'),'Enter your 10-digit phone number, including the area code.');
   if(!dateOK())return;
   const wh=whNow(L),ref=S.ref;
   const office=e.submitter?.id==='send-review',choice=$('#office-choice'),review=$('#send-review');
   const payload={kind:'quoteCallback',ref,measure,services:L.map(l=>l.id),contact:{nm,ph,wh,pc:pcNorm(S.pc),ad:$('#ad').value.trim(),nt:$('#nt').value.trim()},
     lines:measure?[]:sysLines(L),priceList:P.built,local:mode()==='local',f:S.f,pairs:pairsOut(),botcheck:$('#hp').value,elapsedMs:Math.max(0,Date.now()-S.started)};
   sending=true;keep();
   const controls=[...form.elements,$('#call-back')].filter(el=>el!==cancel);
   controls.forEach(el=>el.disabled=true);
   err.textContent='';
   let cancelled=false,expired=false;
   const retryCheck=(server=false)=>{
     const cause=server?'The automatic check wasn’t accepted.':expired?'The check ran out of time.':'The automatic check didn’t finish.';
     status.textContent='';
     btn.textContent='Try again to request a call';
     choice.open=true;
     err.innerHTML='Your request hasn’t been sent. '+cause+' Your details are still here. Try again, send to the office below or call <a href="tel:'+TEL+'">'+PHONE+'</a>.';
     err.focus();err.scrollIntoView({block:'center'});
   };
   if(office){
     // A separate, explicit request for manual review. No automatic callback
     // is claimed or initiated from this path, even on a successful save.
     payload.kind='callbackReview';payload.reviewConsent=true;
     status.textContent='Sending to our office for review…';
     review.textContent='Sending…';
     try{
       const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)});
       const saved=await r.json();
       if(!form.isConnected)return;
       if(r.status!==202||saved.ok!==true||saved.ref!==ref||saved.reviewReceived!==true||saved.callbackConfirmed!==false)throw Error('review not confirmed');
       tsDetach();S.sent={how:'form',officeReview:true,c:payload.contact};S.callMode='';keep();step();
       $('#bar').hidden=true;
       $('#app').innerHTML=`<div role="status" id="done" tabindex="-1" class="card call-receipt">
         <h2 role="heading" aria-level="1">Our office received your request</h2>
         <p>Thanks, ${esc(nm)}. We’ll review your request for ${services} before arranging a call to <b>${esc(ph)}</b>.</p>
         <p>${measure?'You asked for help measuring the lawn.<br>':''}Requested start<br><b>${esc(startLabel(wh))}</b></p>
         <p>No need to send it again. No work or visit has been booked. No payment is due.</p>
         <p>Reference <b>${esc(ref)}</b></p><a href="tel:${TEL}">Call us at ${PHONE}</a></div>`;
       window.scrollTo(0,0);$('#done').focus({preventScroll:true});
     }catch{
       err.innerHTML='We couldn’t confirm that our office received your request. Your details are here. Please call <a href="tel:'+TEL+'">'+PHONE+'</a> and give reference '+esc(ref)+'.';
       err.focus();err.scrollIntoView({block:'center'});
     }finally{
       sending=false;controls.forEach(el=>el.disabled=false);
       if(form.isConnected){status.textContent='';review.textContent='Retry office review';}
     }
     return;
   }
   choice.open=false;
   status.textContent='Checking your request automatically. No extra steps needed.';
   btn.textContent='Checking…';
   const controller=new AbortController();
   const timeout=setTimeout(()=>{expired=true;controller.abort();},45000);
   cancel.hidden=false;
   cancel.onclick=()=>{cancelled=true;controller.abort();};
   try{
     try{payload.callbackCheck=await phoneCheck(payload,controller);}catch{/* never submit without proof */}
     finally{clearTimeout(timeout);cancel.hidden=true;cancel.onclick=null;}
     if(!form.isConnected)return;
     if(cancelled){status.textContent='Check cancelled. Nothing was sent. You can edit your details.';btn.textContent='Request a call';return;}
     if(expired||!payload.callbackCheck){retryCheck();return;}
     status.textContent='Sending your callback request…';
     btn.textContent='Sending…';
     payload.elapsedMs=Math.max(0,Date.now()-S.started);
     const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(35000)});
     const j=await res.json();
     if(!res.ok||j.ok!==true||j.ref!==ref||j.callbackConfirmed!==true){
       if(res.status===403&&j.error==='verify'){retryCheck(true);return;}
       if(res.status===429){err.textContent='Your request hasn’t been sent. Please wait a moment and try again or call '+PHONE+'.';err.focus();return;}
       throw Error('unconfirmed');
     }
     tsDetach();S.sent={how:'form',callback:true,c:payload.contact};S.callMode='';keep();step();
     $('#bar').hidden=true;
     $('#app').innerHTML=`<div role="status" id="done" tabindex="-1" class="card call-receipt"><h2 role="heading" aria-level="1">We’ll call you</h2>
       <p>Thanks, ${esc(nm)}. We’ll call <b>${esc(ph)}</b> within one business day about ${services}.</p>
       <p>${measure?'We’ll help you measure the lawn.<br>':''}Requested start<br><b>${esc(startLabel(wh))}</b></p>
       <p>This is a callback only. No work or visit has been booked. No payment is due.</p>
       <p>Reference <b>${esc(ref)}</b></p><a href="tel:${TEL}">Call us at ${PHONE}</a></div><p><a class="btn ghost" href="./">Start a new quote</a></p>`;
     window.scrollTo(0,0);$('#done').focus({preventScroll:true});
   }catch{
     err.innerHTML='We couldn’t confirm your callback. Your details are still here. Try again or call <a href="tel:'+TEL+'">'+PHONE+'</a> with reference '+esc(ref)+'.';err.focus();
   }finally{
     sending=false;controls.forEach(el=>el.disabled=false);
     cancel.hidden=true;cancel.onclick=null;
     if(form.isConnected){
       if(!cancelled)status.textContent='';
       if(btn.textContent==='Sending…'||btn.textContent==='Checking…')btn.textContent='Try again to request a call';
       if(cancelled)$('#nm').focus();
     }
   }
 };
}

function bind() {
  document.querySelectorAll('[data-phone-help]').forEach(b=>b.onclick=()=>showCall(b.dataset.phoneHelp));

  const nb = $('#nextb'); if (nb) nb.onclick = () => { if (nb.dataset.guide || nb.getAttribute('aria-disabled') === 'true') { if (S.step === 'where') next();
    const e = $('#dterr'); if (S.step === 'details' && e) { const l = lines().find(x => x.id === detailSteps()[S.di]), t = l && pending(l); const qa = t === 'ask' ? (ON().asks || {})[OCQ.unanswered(P, l.o, S.ans)[0]] : null;
    e.textContent = nb.dataset.guide ? '' : t === 'size' ? 'Tap the picture closest to your property' + (asks(l).unsure ? ', or Not sure,' : '') + ' to continue.' : qa ? 'Please answer: ' + qa.q.replace(/\?$/, '').toLowerCase() + '?' : 'Please answer: is the grass long?';
    const el = qa ? document.getElementById('ask-' + OCQ.unanswered(P, l.o, S.ans)[0]) : t === 'first' ? $('.q.first') : $('.exact input[aria-invalid=true]') || $('.szq') || $('.presets');
    if (el) {
      el.scrollIntoView({block:'center'});
      const target = el.matches('input') ? el : el.querySelector('button') || $('.szs button');
      if (target) target.focus({preventScroll:true});
    } } return; } next(); };
  document.querySelectorAll('[data-back]').forEach(b => b.onclick = back);
  document.querySelectorAll('[data-tog]').forEach(b => b.onclick = () => { const id = b.dataset.tog; S.pkUndo = null; S.pkAsk = false; if (S.sel.some(s => s.id === id)) S.sel = S.sel.filter(s => s.id !== id); else add(id); render(); });
  document.querySelectorAll('[data-need]').forEach(b => b.onclick = () => { S.view = b.dataset.need; render(); scrollTo(0, 0); focusHeading(); });
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { S.f[b.dataset.f] = b.dataset.v; render(); });
  document.querySelectorAll('[data-freq]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.freq).freq = b.dataset.v; render(); });
  document.querySelectorAll('[data-times]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.times).times = +b.dataset.v;
    for (const x of pairsOn()) if (!pairAsk(x)) delete S.pair[x.k];
    render(); });
  document.querySelectorAll('[data-pkg]').forEach(b => b.onclick = () => { const st = pkState(), before = JSON.parse(JSON.stringify(S.sel)); S.pkAsk = false; S.pkUndo = null;
    if (!st.full) { st.miss.forEach(id => { const x = S.sel.find(y => y.id === id); if (x) { x.times = 2; if (!x.byPkg) x.byPkg = 'times'; } else { add(id, off(id).twice ? 2 : 0); S.sel.find(y => y.id === id).byPkg = 'added'; } }); return render(); }
    const mine = S.sel.filter(x => st.pk.ids.includes(x.id) && x.byPkg);
    if (!mine.length) { S.pkAsk = true; return render(); }
    S.sel = S.sel.filter(x => x.byPkg !== 'added' || !st.pk.ids.includes(x.id)); S.sel.forEach(x => { if (x.byPkg === 'times' && st.pk.ids.includes(x.id)) { x.times = 1; x.byPkg = ''; } });
    const kept = S.sel.filter(x => st.pk.ids.includes(x.id)).map(x => off(x.id).name.toLowerCase() + (off(x.id).twice ? ' (one visit)' : ''));
    S.pkUndo = { sel: before, t: 'Took off what the package added.' + (kept.length ? ' Kept your own picks: ' + listOf(kept) + '.' : '') }; render(); });
  document.querySelectorAll('[data-pkrm]').forEach(b => b.onclick = () => { const pk = ON().package, before = JSON.parse(JSON.stringify(S.sel)); S.pkAsk = false;
    if (b.dataset.pkrm === 'all') { S.sel = S.sel.filter(x => !pk.ids.includes(x.id)); S.pkUndo = { sel: before, t: 'Removed ' + listOf(pk.ids.filter(off).map(id => off(id).name.toLowerCase())) + '.' }; } render(); });
  document.querySelectorAll('[data-pkundo]').forEach(b => b.onclick = () => { if (S.pkUndo) S.sel = S.pkUndo.sel.map(x => selOf(x, () => 'S')); S.pkUndo = null; render(); });
  document.querySelectorAll('[data-first]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.first); s.first = b.dataset.v === '1'; if (s.todo) s.todo.first = false; render(); });
  // a size picture updates the price in place; the customer moves on with Next when they've read it (no automatic advance)
  document.querySelectorAll('[data-resize]').forEach(b => b.onclick = () => {
    const s = S.sel.find(x => x.id === b.dataset.resize);
    if (!s) return;
    S.sizeEdit = s;
    render();
    const selected = $('.sz[aria-pressed=true]');
    if (selected) { selected.focus({preventScroll:true}); selected.scrollIntoView({block:'nearest'}); }
  });
  document.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.pre), o = off(s.id); S.sizeEdit = null; if (S.qErr) delete S.qErr[s.id]; s.preset = +b.dataset.i; s.q = P.sizes[o.size].presets[s.preset][1]; s.unsure = false; S.exact[s.id] = false; if (s.todo) s.todo.size = false; render();
    const choice = $('.size-choice');
    if (choice) {
      choice.focus({preventScroll:true});
      const hd = $('#c-mow .hd'); if (hd) hd.scrollIntoView({block:'start'});
    }
  });
  document.querySelectorAll('[data-unsure]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.unsure), o = off(s.id), pre = P.sizes[o.size].presets, di = Math.min(o.firstPreset ? 0 : 1, pre.length - 1);
    s.unsure = true; s.preset = di; s.q = pre[di][1]; S.exact[s.id] = false; if (s.todo) s.todo.size = false; render(); });
  document.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => { const id = b.dataset.ask, v = b.dataset.v, Q = (ON().asks || {})[id]; if (!Q) return;
    if (Q.multi) { const cur = Array.isArray(S.ans[id]) ? S.ans[id] : []; S.ans[id] = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v]; if (!S.ans[id].length) delete S.ans[id]; }
    else S.ans[id] = v;
    render(); const e = $('#dterr'); if (e) e.textContent = ''; });
  document.querySelectorAll('[data-pair]').forEach(b => b.onclick = () => { const x = PAIR_KEYS()[b.dataset.pair], v = b.dataset.v; if (!x) return;
    if (x.prefOf) { const s = S.sel.find(y => y.id === x[x.prefOf]); if (!s) return; if (v === 'unsure') { s.pref = ''; S.pair[x.k] = S.pair[x.k] === 'unsure' ? '' : 'unsure'; } else { s.pref = s.pref === v ? '' : v; S.pair[x.k] = ''; } }
    else S.pair[x.k] = S.pair[x.k] === v ? '' : v;
    keep(); render(); });
  document.querySelectorAll('[data-pref]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.pref); s.pref = s.pref === b.dataset.t ? '' : b.dataset.t; render(); });
  document.querySelectorAll('[data-share]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.share), src = S.sel.find(x => x.id === b.dataset.src);
    if (s && src) { s.shared = src.id; s.noShare = false; s.q = src.q; s.preset = src.preset; s.unsure = false; S.exact[s.id] = false; s.todo = Object.assign(s.todo || {}, { size: false }); delete (S.qErr || {})[s.id]; }
    render(); });
  document.querySelectorAll('[data-unshare]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.unshare); s.shared = null; s.noShare = true; s.todo = Object.assign(s.todo || {}, { size: true }); render(); });
  document.querySelectorAll('[data-recadd]').forEach(b => b.onclick = () => { const id = b.dataset.recadd;
    add(id); const ns = S.sel.find(x => x.id === id), C = (ON().covers || {})[id];
    // a yearly plan in place of single visits: the lowest level that includes every visit they picked (same price)
    if (C) { const want = S.sel.map(x => x.id).filter(x => Object.values(C).some(t => t.includes(x))), t = Object.keys(C).find(k => want.every(x => C[k].includes(x))); if (t) ns.tier = t; }
    currentFrom = 'price'; tidy(); const ds = detailSteps(), k = ds.indexOf(id), l = lines().find(x => x.id === id);
    if (k >= 0 && l && pending(l)) go('details', k); else render(); });
  document.querySelectorAll('[data-exact]').forEach(b => b.onclick = () => { const id = b.dataset.exact; S.exact[id] = true; render(); const q = document.getElementById('q-' + id); if (q) { q.focus(); q.select(); } });
  document.querySelectorAll('[data-tier]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.tier).tier = b.dataset.t; render(); });
  document.querySelectorAll('[data-q]').forEach(inp => inp.onchange = () => {
    const s = S.sel.find(x => x.id === inp.dataset.q), o = off(s.id), Z = P.sizes[o.size], r = sizeOf(inp.value, LIMIT[o.m] || 100000, Z.unit);
    S.qErr = S.qErr || {};
    // only a confirmed valid size moves the price; anything else is explained at the field and holds Next (OC-11)
    if (r.err) { S.qErr[s.id] = { msg: r.err, raw: String(inp.value).slice(0, 30) }; s.todo = Object.assign(s.todo || {}, { size: true }); }
    else { delete S.qErr[s.id]; const v = r.v; s.q = v; s.unsure = false; s.shared = null; if (s.todo) s.todo.size = false; s.preset = Z.presets.findIndex(p => p[1] === v); }
    render();
    const again = document.querySelector(`[data-q="${s.id}"]`); if (again) again.focus();
  });
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { currentFrom = 'price'; go('details', +b.dataset.edit); });
  document.querySelectorAll('[data-addmore]').forEach(b => b.onclick = () => { S.view = 'all'; currentFrom = S.step; go('need'); });
  // remove a service from anywhere; Undo puts it back as it was
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { const i = S.sel.findIndex(x => x.id === b.dataset.rm); if (i < 0) return;
    const was = S.step === 'details' ? detailSteps()[S.di] : null, gone = { s: S.sel[i], i, step: S.step, di: S.di, before: priceNow() };
    S.sel.splice(i, 1); if (!S.dropped.includes(gone.s.id)) S.dropped.push(gone.s.id);
    if (!S.sel.length) { S.view = ''; go('need'); S.undo = gone; render(); return; }
    if (S.step === 'details' && was === gone.s.id) { const ds = detailSteps(); if (!ds.length) { go('price', 0, true); S.undo = gone; render(); return; } S.di = Math.min(S.di, ds.length - 1); }
    else if (S.step === 'details') { const ds = detailSteps(), k = ds.indexOf(was); if (k >= 0) S.di = k; }
    S.undo = gone; render(); step(); });
  document.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { const u = S.undo; if (!u || S.sel.some(x => x.id === u.s.id)) return; S.sel.splice(Math.min(u.i, S.sel.length), 0, u.s); S.undo = null; S.dropped = S.dropped.filter(x => x !== u.s.id);
    if (u.step !== S.step) go(u.step, u.di, true); else { if (u.step === 'details') S.di = u.di; render(); } });
  document.querySelectorAll('[data-gobook]').forEach(b => b.onclick = () => { currentFrom = S.step; go('book'); });
  document.querySelectorAll('[data-gopc]').forEach(b => b.onclick = () => { currentFrom = S.step; go('where'); });
  document.querySelectorAll('[data-emopen]').forEach(b => b.onclick = () => { S.emOpen = true; S.emErr = false; render(); const e = $('#em0'); if (e) e.focus(); });
  const pj = $('#proj'); if (pj) pj.addEventListener('toggle', () => { S.projOpen = pj.open; });
  document.querySelectorAll('[data-vday]').forEach(b => b.onclick = () => { S.vday = b.dataset.vday; render(); });
  document.querySelectorAll('[data-visit]').forEach(b => b.onclick = () => { const [date, part] = b.dataset.visit.split('|'); S.visit = date ? { date, part } : null; render(); });
  // postal code: updated in place while typing (no re-render), the Next button wakes up once it is complete
  const pc = $('#pc');
  if (pc) {
    pc.oninput = () => { S.pc = pc.value; const n = pcNorm(S.pc); $('#area').innerHTML = areaLine(n ? areaOf(n) : null, S.pc.trim()); $('#pcerr').textContent = '';
      const nbb = $('#nextb'); if (nbb) { if (n) nbb.removeAttribute('aria-disabled'); else nbb.setAttribute('aria-disabled', 'true'); }
      const sub = $('#bar small'); if (sub) sub.textContent = n ? (areaOf(n).name || n) : 'Enter your postal code'; };
    pc.onchange = () => { const n = pcNorm(pc.value); if (n) { S.pc = n; pc.value = n; keep(); } };
    pc.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const n = pcNorm(pc.value); if (n) S.pc = n; next(); } };
  }
  setupTiming();
  document.querySelectorAll('[data-pronly]').forEach(b => b.onclick = () => { if (b.dataset.pronly === 'drop') S.visit = null; else S.c.wh = ''; keep(); render(); });
  ['bud', 'pst'].forEach(k => { const el = $('#' + k); if (el) el.onchange = () => { S.c[k] = el.value; keep(); }; });
  const em0 = $('#em0'); if (em0) em0.oninput = em0.onchange = () => { S.em = em0.value.trim(); addrChanged(S.em); };
  const mk = $('#mk'); if (mk) mk.onchange = () => { const ok = setMk(mk.checked, 'panel', (($('#em0') || {}).value || '').trim()); if (!ok) { mk.checked = false; $('#emerr').textContent = 'Enter your email above first.'; } };
  const mk2 = $('#mk2'); if (mk2) mk2.onchange = () => setMk(mk2.checked, 'contact');
  const rm = $('#rm'); if (rm) rm.onchange = () => { const ok = setRemind(rm.checked, (($('#em0') || {}).value || '').trim()); if (!ok) { rm.checked = false; $('#emerr').textContent = 'Enter your email above first.'; } };
  const sv = document.querySelector('[data-save]');
  if (sv) sv.onclick = async () => { const v = ($('#em0').value || '').trim(); if (S.emBusy) return; if (!EM_RE.test(v)) { $('#emerr').textContent = 'That email doesn’t look right.'; return; }
    // the ✓ appears only after the server confirms it stored the quote; otherwise the visitor sees an error and can retry
    S.em = v; addrChanged(v); S.partials = Math.min(S.partials, 2); S.emBusy = true; S.emErr = false; render();
    const ref = S.ref, ok = await savePartial({ copyTo: v, force: true });
    if (S.ref !== ref) return;
    S.emBusy = false; if (ok) { S.saved = v; S.emUpd = false; S.emOpen = false; } else { S.emErr = true; S.emOpen = true; } if (S.sent) return; render(); if (!ok && $('#em0')) $('#em0').focus(); };
  const rs = document.querySelector('[data-resave]');
  if (rs) rs.onclick = async () => { if (S.emBusy || !S.saved) return; S.emBusy = true; S.emErr = false; render();
    const ref = S.ref, ok = await savePartial({ copyTo: S.saved, force: true });
    if (S.ref !== ref) return;
    S.emBusy = false; if (ok) S.emUpd = true; else S.emErr = true; if (S.sent) return; render(); const f = $(ok ? '#emq' : '[data-resave]'); if (f && !ok) f.focus(); };
  if (em0) em0.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (sv) sv.click(); } };
  const f = $('#req');
  if (f) {
    const consent=$('#card-consent'),send=$('#card-continue');
    if(consent&&send){
      consent.checked=false;
      consent.onchange=()=>{consent.removeAttribute('aria-invalid');if(consent.checked&&/^Tick the box/.test($('#err').textContent))$('#err').textContent='';};
      // The card is the main action, also for the Enter key. The estimate-only choice is always its own button.
      f.onsubmit=e=>{e.preventDefault();if(!sending)submit(e,true);};
      $('#go').onclick=e=>{e.preventDefault();if(!sending){if(resumeCard)finishSavedRequest();else submit(e,false);}};
    }else f.onsubmit=e=>{if(resumeCard){e.preventDefault();$('#err').textContent='Choose your original service and timing to continue card setup.';}else submit(e,false);};
    // the contact email follows the "email me this quote" box until the visitor changes it here
    ['nm', 'ph', 'em', 'ad', 'hr', 'nt'].forEach(k => { const el = $('#' + k), mirror = { em: S.em, hr: heardFrom() }[k];
      if (S.c[k] != null) el.value = S.c[k]; else if (mirror) el.value = mirror;
      el.oninput = el.onchange = () => { S.c[k] = el.value; el.removeAttribute('aria-invalid');
        if (k === 'em') addrChanged(contactEm(), 'contact');
        keep(); if (k !== 'hr' && k !== 'nt') step(); }; });
  }
}
