/* Outside Concepts field estimator v2 */
(function () {
'use strict';
const APP_VERSION = '2026.12.31a';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n || 0);
const money0 = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(n || 0);
// what an on-site assessment costs the client: "free" unless the master turns the fee back on
const assessPrice = s => E.assessFee(s) ? money0(E.assessFee(s)) : 'free';
const num = (n, d = 2) => (Math.round((+n || 0) * 10 ** d) / 10 ** d).toString();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const TN = { F: 'Foundation', S: 'Signature', P: 'Premier', X: '' };
const ICON = {
  jobs: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  client: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  site: '<path d="M3 20h18M5 20V10l7-5 7 5v10"/><path d="M10 20v-6h4v6"/>',
  present: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
const AREA_PRESETS = ['Front yard', 'Back yard', 'Side yard', 'Front beds', 'Back beds', 'Lawn', 'Patio area', 'Driveway edge', 'Slope', 'Whole property'];
const TILES = [['Easy maintenance', 'Keep it tidy (maintenance)'], ['Privacy', 'Privacy or screening'], ['Colour', 'Colour and seasonal interest'], ['Deer resistant', 'Deer damage'], ['Lower water', 'Save water'], ['Outdoor living', 'Patio or outdoor living'], ['Better lawn', 'Patchy, thin or weedy lawn'], ['Tidy beds', 'Fresh mulch, tidy beds'], ['Drainage', 'Water pooling, soggy areas'], ['Sprinklers', 'Sprinklers not working'], ['Overgrown', 'Overgrown garden'], ['Big redesign', 'Big redesign']];
const FIELD_LABEL = { visits: 'Visits per season', area: 'Area (sq ft)', len: 'Length or edge (ft)', height: 'Height (ft)', count: 'Count', zones: 'Zones', exc: 'Dig depth (in)', depth: 'Depth (in)', hours: 'Person-hours', vol: 'Haul volume (yd³)', extraHours: 'Extra hours (setup, travel)' };

// ---------- storage (IndexedDB with localStorage fallback) ----------
const DB = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('oce', 2);
        let blocked=false; r.onblocked=()=>{blocked=true;rej(Error('Storage is blocked by another open window. Close the other window and retry.'));};
        r.onupgradeneeded = () => { const d = r.result; ['jobs', 'photos', 'kv'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' }); }); };
        r.onsuccess = () => { const db=r.result;if(blocked){db.close();return;}db.onversionchange=()=>{db.close();dbp=null;};res(db); }; r.onerror = () => rej(r.error||new Error('Storage open failed'));
      } catch (e) { rej(e); }
    });
    dbp=dbp.catch(err=>{dbp=null;throw err;});
    return dbp;
  }
  // a request's result once the transaction completes: a missing record reads as undefined, never as the request itself
  const tx = async (st, mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(st, mode); const s = t.objectStore(st); const out = fn(s); t.oncomplete = () => res(typeof IDBRequest !== 'undefined' && out instanceof IDBRequest ? out.result : out); t.onerror = () => rej(t.error||new Error('Storage transaction failed')); t.onabort=()=>rej(t.error||new Error('Storage transaction aborted')); }); };
  return {
    put: (st, v) => tx(st, 'readwrite', s => s.put(v)),
    // Atomically reject a second import of the same design revision, including concurrent tabs.
    importDesignJob: async j => { const db=await open(); return new Promise((res,rej)=>{ const t=db.transaction('jobs','readwrite'), st=t.objectStore('jobs'); let result={created:false,id:null}; const req=st.getAll(); req.onsuccess=()=>{ const other=req.result.find(x=>OCDesignImport.same(x.designImport,j.designImport)); if(other){result.id=other.id;result.different=!OCDesignImport.sameRows(other.designImport,j.designImport);return} st.add(j);result={created:true,id:j.id}; }; t.oncomplete=()=>res(result); t.onerror=()=>rej(t.error||new Error('Design import failed')); t.onabort=()=>rej(t.error||new Error('Design import aborted')); }); },
    putMany: (st, vs) => tx(st, 'readwrite', s => { vs.forEach(v => s.put(v)); }),
    get: (st, k) => tx(st, 'readonly', s => s.get(k)),
    del: (st, k) => tx(st, 'readwrite', s => s.delete(k)),
    all: (st) => tx(st, 'readonly', s => s.getAll()),
    // write an estimate only if the stored copy is still the revision this tablet last read or wrote; else return it
    // existed: this tablet has seen the estimate stored, so finding nothing means it was deleted elsewhere: never re-create it
    casJob: async (j, base, existed) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('jobs', 'readwrite'), st = t.objectStore('jobs'); let out = 'ok';
      const g = st.get(j.id); g.onsuccess = () => { const cur = g.result; if (!cur && existed) { out = { deleted: true }; return; } if (cur && (cur.rev || 0) !== base) { out = { stale: cur }; return; } st.put(j); };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('write aborted')); }); },
  };
})();
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };

// ---------- state ----------
let M, PL, E, PIDX;
let jobs = [], job = null, view = 'jobs', areaId = null, itemId = null, tierTab = null, sheet = null, photoCache = {};
let CLIENT = false; // client is looking at the proposal: tabs and settings hidden, a PIN gets the estimator back
let RET = null, saveTimer = null, CUST = null, CAL = null, LB = { examples: {}, reviews: {} }; // cached Homeworks customer list

function blankJob() {
  return { id: uid(), priceBasis:freshBasis(), created: new Date().toISOString(), updated: new Date().toISOString(), title: '', status: 'draft',
    client: { name: '', email: '', phone: '', cell: '' }, prop: { street: '', city: 'Parksville', zip: '', notes: '' },
    wants: { text: '', tiles: [] }, notes: '',
    settings: Object.assign({ level: 1, crew: 2, minOn: true, hourly: 'flat' }, ls.get('oce-defaults', {})),
    areas: [] };
}
// ---------- saving (audit 07, repair register 02, Dec 2026) ----------
// Edits are written a moment later, one write at a time. Each edited estimate waits in PENDING until it is stored, so
// switching estimates never loses the last edit. Every stored estimate carries a revision number: a write only lands on
// the revision this tablet last read or wrote, so an older copy (another window, a stale object) can never overwrite newer
// work: it is kept beside it instead. A failed write stays pending, is retried, and blocks automatic reloads until stored.
// A deleted estimate cancels its pending writes and is never written again. An estimate already sent keeps its sent
// price; editing it starts a revision.
const PENDING = new Map(), BASE = new Map(), DELETED = new Set();
let WRITING = Promise.resolve(), INFLIGHT = 0, DIRTY = false, retryT = null, LAST_SAVE_ERROR = '';
const known = j => { BASE.set(j.id, j.rev || 0); return j; };
// touch(): a change that is not an edit of the estimate (send status, an override reason) — saved, but it does not start a revision (retest 120)
function touch() { if (!job) return; job.updated = new Date().toISOString(); PENDING.set(job.id, job); clearTimeout(saveTimer); saveTimer = setTimeout(writePending, 250); updateHeader(); }
function save() { if (!job) return; CONF_MEMO.k = null; LAST_EDIT = Date.now(); job.updated = new Date().toISOString(); if (job.issued && !job.revising) job.revising = job.updated; PENDING.set(job.id, job); clearTimeout(saveTimer); saveTimer = setTimeout(writePending, 250); updateHeader(); }
async function writeJob(j) {
  if (DELETED.has(j.id)) return true;
  const existed = BASE.has(j.id) || (j.rev || 0) > 0, base = BASE.has(j.id) ? BASE.get(j.id) : (j.rev || 0), old = j.rev;
  j.rev = base + 1;
  let r; try { r = await DB.casJob(j, base, existed); } catch (e) { j.rev = old; throw e; }
  if (r === 'ok') { BASE.set(j.id, j.rev); return true; }
  if (r.deleted) { j.rev = old; forgetJobs([j.id]); toast('That estimate was deleted in another window, so the change was not saved.'); return true; }
  // the stored estimate moved on without this tablet's copy: keep both, show the stored one
  j.rev = old; const cur = r.stale, c = JSON.parse(JSON.stringify(j)); c.id = uid(); c.rev = 0; c.client.name = (c.client.name || 'Client') + ' (edited elsewhere)';
  ['hw', 'hwPending', 'issued', 'revising', 'override'].forEach(k => delete c[k]); if (c.status === 'sent' || c.status === 'verified') c.status = 'draft';
  await DB.put('jobs', c); known(c); jobs.push(c);
  const i = jobs.indexOf(j); if (i >= 0) jobs[i] = cur; if (job === j) job = cur; known(cur); if(!cur.priceBasis&&typeof priorBasis==='function'&&initialBasis)cur.priceBasis=priorBasis(initialBasis.prices,initialBasis.cal,cur.settings);
  toast('This estimate was changed somewhere else. Your version is kept beside it as "(edited elsewhere)".');
  if (typeof render === 'function') setTimeout(render, 0);
  return true;
}
function writePending() {
  saveTimer = null; clearTimeout(retryT);
  const list = [...PENDING.values()]; PENDING.clear();
  if (!list.length) return WRITING.then(() => !DIRTY);
  INFLIGHT++;
  const run = WRITING.then(async () => {
    let failed = 0;
    for (const j of list) { try { await writeJob(j); } catch (e) { failed++; LAST_SAVE_ERROR = e?.name || 'StorageError'; if (!DELETED.has(j.id) && !PENDING.has(j.id)) PENDING.set(j.id, j); } }
    DIRTY = failed > 0; saveBar();
    if (failed) retryT = setTimeout(writePending, 4000); else savedTick();
    return !failed;
  }).finally(() => { INFLIGHT--; });
  WRITING = run.catch(() => false);
  return run;
}
// written now, without counting as an edit (sending, recording the sent price)
function persist(j) { PENDING.set(j.id, j); return writePending(); }
// a new estimate goes in as revision 0
async function storeNew(j) { j.rev = 0; await DB.put('jobs', j); known(j); }
function localDraftFailure(err) {
  const name = err?.name || 'StorageError';
  return name === 'QuotaExceededError' ? 'Local storage quota exceeded. No new draft was saved. Save a backup of existing estimates, then check available device/browser storage or try on your field tablet. Do not clear site data without a verified backup.' : 'Could not save a local draft (' + name + '). No new draft was saved. Check device/browser storage and retry.';
}
async function createSavedJob(j) {
  try { await storeNew(j); jobs.push(j); designImportMessage(''); return true; }
  catch (err) { designImportMessage(localDraftFailure(err)); toast(DESIGN_IMPORT_MESSAGE); return false; }
}
// Emergency backup is a separate explicitly labelled file, not a claim that storage recovered.
async function recoveryBackup() {
  try {
    let stored = [], photos = [], partial = false;
    const readRecovery=async st=>{let time;try{return await Promise.race([DB.all(st),new Promise((_,reject)=>{time=setTimeout(()=>reject(Error('Recovery read timed out')),2000);})]);}finally{clearTimeout(time);}};
    try { stored = await readRecovery('jobs'); } catch (_) { partial = true; }
    try { photos = await readRecovery('photos'); } catch (_) { partial = true; }
    const all = stored.filter(j => !DELETED.has(j.id));
    for (const j of jobs.concat([...PENDING.values()])) {
      if (!DELETED.has(j.id) && !all.some(x => x.id === j.id && JSON.stringify(x) === JSON.stringify(j))) all.push(j);
    }
    const payload = {format:'oc-backup',v:1,recovery:true,partial,saved:new Date().toISOString(),app:APP_VERSION,jobs:typeof backupInputs==="function"?backupInputs(all):all,photos,customers:CUST,calibration:CAL,pricebook:typeof PB==="function"?PB():{}};
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload)],{type:'application/json'})), a = document.createElement('a');
    a.href=url; a.download='oc-estimator-RECOVERY-'+new Date().toISOString().slice(0,10)+'.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
    toast(partial?'Partial recovery file downloaded. Some stored data could not be read.':'Recovery file downloaded (including unsaved edits). Verify the file before closing.');
  } catch (err) { toast('Recovery could not be exported. Keep the app open: '+(err?.name||'StorageError')); }
}
// deleting: cancel pending writes, wait for any write in progress, then remove the estimates and only the photos no other
// estimate uses (repair register 01, 02)
// another window deleted these: drop them here too, without writing anything
function forgetJobs(ids) {
  ids.forEach(id => { PENDING.delete(id); DELETED.add(id); BASE.delete(id); });
  jobs = jobs.filter(j => !ids.includes(j.id));
  if (job && ids.includes(job.id)) { job = null; view = 'jobs'; sheet = null; }
  if (typeof render === 'function') setTimeout(render, 0);
}
// windows of the app on this tablet tell each other about deletes, so an open window drops the estimate at once
const CHAN = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('oce-jobs') : null;
if (CHAN) CHAN.onmessage = e => { const m = e.data || {}; if (m.t === 'deleted' && Array.isArray(m.ids)) forgetJobs(m.ids.filter(id => !DELETED.has(id))); };
async function removeJobs(ids) {
  ids.forEach(id => { PENDING.delete(id); DELETED.add(id); });
  if (CHAN) CHAN.postMessage({ t: 'deleted', ids });
  await WRITING;
  const keep = new Set(jobs.filter(j => !ids.includes(j.id)).flatMap(j => j.areas.flatMap(a => a.photos || [])));
  for (const id of ids) { const j = jobs.find(x => x.id === id); if (j) for (const a of j.areas) for (const pid of (a.photos || [])) if (!keep.has(pid)) await DB.del('photos', pid).catch(() => { }); await DB.del('jobs', id); BASE.delete(id); }
  jobs = jobs.filter(j => !ids.includes(j.id));
}
// a photo leaves storage only when no estimate refers to it
async function dropPhoto(pid) { if (!jobs.some(j => j.areas.some(a => (a.photos || []).includes(pid)))) await DB.del('photos', pid).catch(() => { }); }
// a red bar while changes are not stored on the tablet
function saveBar() {
  let el = document.getElementById('saveBar');
  if (!DIRTY) { LAST_SAVE_ERROR = ''; if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'saveBar'; el.setAttribute('role', 'alert'); el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99;background:#9b2c2c;color:#fff;padding:10px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between'; el.innerHTML = '<span>Changes are not saved on this tablet yet. Retrying…</span><div class="bar"><button class="s o" data-act="retrySave" style="background:#fff;color:#9b2c2c">Retry now</button><button class="s o" data-act="recoveryBackup" style="background:#fff;color:#9b2c2c">Save recovery file</button></div>'; document.body.appendChild(el); }
  el.querySelector('span').textContent = LAST_SAVE_ERROR === 'QuotaExceededError' ? 'Storage quota exceeded. Changes are NOT saved. Save a recovery file before closing.' : 'Changes are not saved on this tablet yet. Retrying…';
}
// a quiet confirmation under the client name that the last change is stored on the tablet
let tickT = null;
function savedTick() { const el = $('#hSub'); if (!el || !job) return; el.dataset.base = (job.prop.street && addrLine({ street: job.prop.street, unit: job.prop.unit }, false)) || 'No address yet'; el.textContent = el.dataset.base + ' · Saved'; clearTimeout(tickT); tickT = setTimeout(() => { el.textContent = el.dataset.base; }, 1500); }
// write straight away when the app is hidden, switched away from or closed
function flushSave() { clearTimeout(saveTimer); return writePending(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
window.addEventListener('pagehide', flushSave);
const area = () => job && job.areas.find(a => a.id === areaId);
const itemOf = () => { const a = area(); return a && a.items.find(i => i.id === itemId); };

// ---------- plants index ----------
function buildPlants() {
  const cols = PL.cols;
  PIDX = { rows: PL.rows.map((r, i) => { const o = { i }; cols.forEach((c, j) => o[c] = r[j]); o.n = potNum(o.pot); o.genus = o.variety.split(/[\s']/)[0]; return o; }), byVar: {} };
  PIDX.rows.forEach(r => (PIDX.byVar[r.variety] = PIDX.byVar[r.variety] || []).push(r));
  // a row's key is its pot and size (numbered when two rows share both), so a saved plant still points at the same
  // pot after Green Thumb's list is replaced. Row numbers move with every export and are never saved.
  Object.values(PIDX.byVar).forEach(l => { const seen = {}; l.forEach(r => { const b = potKey(r); seen[b] = (seen[b] || 0) + 1; r.k = seen[b] > 1 ? b + '|' + seen[b] : b; }); l.sort((a, b) => a.n - b.n); });
  PIDX.byIdx = i => PIDX.rows[i];
  // two rows of one plant can share a pot and size (the list repeats a plant per nursery location). If the numbered
  // twin has gone, the saved plant falls back to the first row of that pot and size rather than reading as gone.
  if (typeof linkPalette === 'function') linkPalette(); // a new stock list is matched to the palette again
  PIDX.row = (variety, k) => { const l = PIDX.byVar[variety] || []; return l.find(r => r.k === k) || (/\|\d+$/.test(String(k)) && String(k).split('|').length === 3 ? l.find(r => r.k === String(k).replace(/\|\d+$/, '')) : null) || null; };
  PIDX.pick = plantRow;
}
const potKey = r => `${r.pot}|${r.size && r.size !== '-' ? r.size : ''}`;
const MANUAL_POTS = ['#1', '#2', '#3', '#5', '#7', '#10', '#15'];
// The stock row a saved plant uses on one level.
//   priced by hand (not on Green Thumb's list): the pot and supplier price typed on the schedule
//   on the list: the live row, so price and stock are always current
//   left the list since it was picked: its last known pot and price, marked gone
function plantRow(pl, t) {
  if (pl.manual) { const c = +pl.manual.cost > 0 ? +pl.manual.cost : 0; return { variety: pl.variety, type: pl.type || '', pot: pl.manual.pot || '#5', size: '-', price: [c, c, c, c], qty: 0, manual: true, unpriced: !c }; }
  const k = (pl.pick || {})[t];
  if (k == null) return null;
  if (typeof k === 'number') return PIDX.rows[k] || null; // saved before plants were stored by name: relinkPlants converts these
  const r = PIDX.row(pl.variety, k);
  if (r) return r;
  const l = (pl.last || {})[t];
  return l ? { variety: pl.variety, type: pl.type || '', pot: l.pot, size: l.size, price: l.price, qty: 0, k, gone: true } : null;
}
const picksFor = v => ({ F: autoPot(v, 'F'), S: autoPot(v, 'S'), P: autoPot(v, 'P') });
// Sizes by level. Trees, shrubs and hedges step up in size from Foundation to Premier. Perennials and groundcovers
// are the same size on every level: most come in one pot, and a bigger perennial is not a better bed.
const levelPicks = (v, role) => { if (role !== 'small') return picksFor(v); const k = autoPot(v, 'S'); return { F: k, S: k, P: k }; };
// a plant's quantity on one level: a planned bed carries one per level, a hand-picked plant one for all
const plQty = (pl, t) => +(pl.qt && pl.qt[t] != null ? pl.qt[t] : pl.qty) || 0;
const plAny = pl => ['F', 'S', 'P'].some(t => plQty(pl, t) > 0);
// spacing by level: Foundation wider, Signature standard, Premier close
const LEVEL_DENSITY = { F: 0.8, S: 1, P: 1.25 };
// Re-point every saved plant at the current stock list. Runs when the app opens, when price data updates and when a
// backup is restored. Old estimates (saved by row number) are converted once: if the row no longer holds the same
// plant, the size is picked again and the line is marked to check.
function fixPlants(j) {
  const out = { moved: 0, gone: 0, touched: false };
  if (!PIDX || !j) return out;
  (j.areas || []).forEach(a => (a.items || []).forEach(it => {
    if (it.kind !== 'planting') return;
    (it.plants || []).forEach(pl => {
      if (pl.manual) return;
      pl.pick = pl.pick || {}; pl.last = pl.last || {};
      ['F', 'S', 'P'].forEach(t => {
        let k = pl.pick[t];
        if (typeof k === 'number') {
          const r = PIDX.rows[k];
          if (r && r.variety === pl.variety) k = r.k; else { k = autoPot(pl.variety, t); pl.chk = true; out.moved++; }
          pl.pick[t] = k; out.touched = true;
        }
        if (k == null) return;
        const r = PIDX.row(pl.variety, k);
        if (!r) { out.gone++; return; }
        const snap = { pot: r.pot, size: r.size, price: r.price };
        if (JSON.stringify(pl.last[t]) !== JSON.stringify(snap)) { pl.last[t] = snap; out.touched = true; }
      });
    });
  }));
  return out;
}
async function relinkPlants(quiet) {
  let moved = 0, gone = 0;
  for (const j of jobs) { const r = fixPlants(j); moved += r.moved; gone += r.gone; if (r.touched) await persist(j).catch(() => { }); }
  if (!quiet && moved) toast(`${moved} plant size${moved === 1 ? '' : 's'} re-matched to the new stock list. Look for "check size" on the plant schedule.`);
  return { moved, gone };
}
// Pot size as a number of gallons, read from Green Thumb's pot column.
//   "#7", "#10 Graft", "#20 - 4-6 ft", "#25s Pom Pom"  -> the number after the #
//   "#1/2"                                              -> 0.5
//   "10 cm" (plugs and small groundcover pots)          -> 0.5, never 10: a 10 cm pot is not a 10 gallon tree
//   "B&B", "WB", "Root Bag", '36" Box'                  -> 99 (large stock)
function potNum(p) {
  const s = String(p == null ? '' : p).trim();
  if (/\bcm\b/i.test(s)) return 0.5;
  const fr = s.match(/^#\s*(\d+)\s*\/\s*(\d+)/); if (fr && +fr[2] > 0) return +fr[1] / +fr[2];
  const g = s.match(/^#\s*(\d+(?:\.\d+)?)/); if (g) return +g[1];
  return 99;
}
function autoPot(variety, tier) {
  let l = (PIDX.byVar[variety] || []); const st = l.filter(r => r.qty > 0); if (st.length) l = st;
  if (!l.length) return null;
  let pick;
  if (tier === 'F') { const c = l.filter(r => r.n <= 2); pick = c.length ? c[c.length - 1] : l[0]; }
  else if (tier === 'S') { pick = l.slice().sort((a, b) => Math.abs(a.n - 3) - Math.abs(b.n - 3) || b.n - a.n)[0]; }
  else { const c = l.filter(r => r.n >= 5); pick = c.length ? c.sort((a, b) => Math.abs(a.n - 7) - Math.abs(b.n - 7))[0] : l[l.length - 1]; }
  return pick.k;
}

// ---------- titles, tiers ----------
// Custom work by the hour (Dec 2026): stumps to cut up, soaked wood, anything the price list has no service for.
// Not in the master: added here on the Homeworks "Project (Custom)" item, priced as person-hours at the Standard rate
// (or time and materials). The crew names the line.
const CUSTOM_ID = 179206;
function withCustom(m) {
  if (m && Array.isArray(m.services) && !m.services.some(x => x.id === CUSTOM_ID))
    m.services.push({ id: CUSTOM_ID, name: 'Custom work (by the hour)', kind: 'hours', unit: 'hour', min: 0, base: 0, tasks: [], on: [], slots: [], local_card: true, scope: [] });
  return m;
}
// plain words people search with on site, for services whose names do not use them
const ADD_WORDS = { 474981: 'brush fence fenceline ditch tall grass field clearing clear overgrown bush', 474982: 'blackberry blackberries bramble ivy broom invasive knotweed',
  474983: 'limbs branches fallen deadfall storm wood pile', 474984: 'haul pile dump green waste brush pile', 478121: 'tree arbutus fell cut down',
  474947: 'shrub bush remove dig out', [CUSTOM_ID]: 'custom hourly hours labour labor stump stumps chop split wood odd job other' };
const CLEARING = [[CUSTOM_ID, 'Anything else, by your hour guess: stumps to cut up, soaked wood, odd jobs'], [474981, 'Brush, tall grass, fencelines and ditches, by area'],
  [474982, 'Blackberry, ivy, broom'], [474983, 'Fallen limbs and storm debris'], [478121, 'Trees to take down (check if an arbutus needs a permit)'], [474947, 'Shrubs to dig out'], [474984, 'Piles to load and haul away']];
function itemTitle(it) {
  if (it.label && it.kind === 'svc') return it.label;
  if (it.kind === 'family') return (E.FAM[it.fam] || { name: 'Service package missing from the price data' }).name;
  if (it.kind === 'planting') return it.name || (it.hedge ? 'Hedge planting' : 'Planting');
  return (E.S[it.svc] || {}).name || 'Service';
}
function tierSvcs(it, t) { return it.kind === 'family' ? (((E.FAM[it.fam] || { tiers: {} }).tiers)[t] || []) : it.kind === 'svc' ? [it.svc] : [474944]; }
function tierWhat(it, t) {
  // lv 2 (planting items made since the levels were reworked): a level is how finished the bed is on day one
  if (it.kind === 'planting' && it.hedge) return hedgeLine(it, t) ? (hedgeWhen(it, t) || hedgeLine(it, t)) + (t !== 'F' && it.finish !== false ? '. Garden soil and a bark mulch finish along the hedge.' : '.') : 'Hedge: enter the length and choose the plant.';
  if (it.kind === 'planting' && it.lv === 2) { const fin = it.finish !== false ? ', with garden soil and a bark mulch finish' : ''; return { F: 'Young plants at wider spacing. The bed fills in over a few seasons.', S: 'Established plants at standard spacing' + fin + '.', P: 'Mature plants set close for a full bed in the first year, with a feature plant' + (fin ? ', garden soil and a bark mulch finish' : '') + '.' }[t]; }
  if (it.kind === 'planting') return { F: 'Starter sizes (#1 to #2 pots)', S: 'Established sizes (#2 to #3 pots)', P: 'Feature sizes (#5 to #7 pots)' }[t];
  const sids = tierSvcs(it, t), fam = it.kind === 'family' ? (E.FAM[it.fam] || { name: '' }).name : '';
  const ac = it.kind === 'family' && self.OCA ? OCA.card(it.fam, t) : (self.OCA && OCA.SVC[it.svc]); if (ac && !((E.S[sids[0]] || {}).kind === 'assess' && it.mode === 'custom')) return ac[0];
  if (it.kind === 'family' && it.fam === 'lawnreno') return sids.map(s => (E.S[s] || { name: 'missing service' }).name.replace('Lawn ', '').replace(' & Thickening', '')).join(', ');
  const s = E.S[sids[0]]; if (!s) return '';
  if (s.kind === 'assess') return it.mode === 'custom' ? 'Custom design and materials' : 'Custom build, priced after assessment';
  let n = s.name; if (n.includes('|')) { const [a0, b0] = n.split('|').map(x => x.trim()); n = ['Foundation', 'Signature', 'Premier'].includes(b0) ? (a0 === fam ? b0 + ' level' : a0) : b0; } else if (fam && n.startsWith(fam)) n = n.slice(fam.length).trim();
  return n;
}
// calibration factors for a job: the same for its lines, crew sheet, delivery and travel (audit 05: they disagreed)
// A tablet-wide list is an advisory reference only. Freeze existing effective inputs
// once, outside the jobs store, so upgrading never edits or reprices saved records.
const PB = () => ls.get('oce-pricebook', {});
const freshBasis = () => ({v:1,materials:{},factors:{},book:M?.built||'',legacy:false});
function priorBasis(list,cal,settings) {
  const b=freshBasis(); b.legacy=true;
  for(const [k,x] of Object.entries(list||{})) if(E.MAT[k] && Number.isFinite(+x?.p) && +x.p>=0)
    b.materials[k]={p:+x.p,d:String(x.d||'')};
  for(const [k,x] of Object.entries(cal?.factors||{})) if(settings?.useCal!==false && Number.isFinite(x?.f)&&x.f>0) b.factors[k]=x.f;
  return b;
}
let initialBasis, basisStorageIssue=false;
async function preserveDraftInputs(){
  const old=jobs.filter(j=>!j.priceBasis);
  if(!old.length)return;
  const slot='fieldBasis1';
  try{
    const stored=await DB.get('kv',slot);
    initialBasis=stored?.v || {prices:PB(),cal:CAL};
    if(!stored)await DB.put('kv',{id:slot,v:initialBasis});
    basisStorageIssue=false;
  }catch{basisStorageIssue=true;initialBasis ||= {prices:PB(),cal:CAL};}
  for(const j of old)j.priceBasis=priorBasis(initialBasis.prices,initialBasis.cal,j.settings);
}
function basisOf(j){return j?.priceBasis || freshBasis()}
function backupInputs(all){
  return all.map(j=>j.priceBasis?j:{...j,priceBasis:priorBasis(initialBasis?.prices||PB(),initialBasis?initialBasis.cal:CAL,j.settings)});
}
const calFor=j=>{const o=basisOf(j).factors;return j?.settings?.useCal!==false && o && Object.keys(o).length ? o : null};
const calMap=()=>calFor(job);
function mpFor(j) {
  const o={};
  for(const [k,x] of Object.entries({...basisOf(j).materials,...j?.mp}))o[k]=+x.p;
  return o;
}
function localInfo(j){
  const b=basisOf(j),old=Object.keys(b.materials||{}).length||Object.keys(b.factors||{}).length;
  const mismatched=b.book && b.book!==M.built;
  if(!old&&!mismatched&&!basisStorageIssue&&!Object.keys(j.mp||{}).length)return '';
  const master=TOT({...j,priceBasis:freshBasis(),mp:{},issued:null,status:'draft'},null,true),current=TOT(j);
  return '<div class="flag"><b>Estimate price review</b><br>'+ (basisStorageIssue?'Local settings could not be preserved. Save a backup. ':'')+
    (mismatched?'Created with '+esc(b.book)+'. ':'')+(old?'Earlier tablet inputs retained. ':'')+
    (Object.keys(j.mp||{}).length?'Includes job-specific material inputs. ':'')+
    'Estimate '+money(current.total)+' · same scope using current book without local price or calibration inputs '+money(master.total)+'. Both include GST.'+
    (Object.keys(b.materials||{}).length?'<details><summary>Saved tablet rates</summary>'+Object.entries(b.materials).map(([k,v])=>esc(E.MAT[k]?.name||k)+' · '+money(v.p)+' / '+esc(E.MAT[k]?.unit||'unit')+' · '+esc(v.d||'date unknown')+'<br>').join('')+'</details>':'')+'</div>';
}
function acknowledgeBasis(j){
 if(!j||!j.areas?.length)return true;
 const b=basisOf(j);
 if(!Object.keys(b.materials||{}).length&&!Object.keys(b.factors||{}).length&&!Object.keys(j.mp||{}).length&&(!b.book||b.book===M.built))return true;
 const t=TOT(j);if(t.frozen)return true;
 const ref=TOT({...j,priceBasis:freshBasis(),mp:{},issued:null,status:'draft'},null,true);
 return window.confirm('Review local estimate inputs.\nThis estimate '+money(t.total)+' including GST.\nCurrent book for this scope '+money(ref.total)+' including GST.\nContinue using this estimate? No price release will be made.');
}
function allowJobPrice(id,next){
  const old=TOT(job),copy={...job,mp:{...job.mp}};
  if(next)copy.mp[id]=next;else delete copy.mp[id];
  const revised=TOT(copy,null,true);
  if(old.total===revised.total&&!old.frozen)return true;
  return window.confirm('This edit affects this estimate only.\nCurrent total '+money(old.total)+'\nProposed total '+money(revised.total)+' including GST.\nApprove this draft change? No price release or order will be sent.');
}
const optsJ = (j, a) => ({ level: j.settings.level, hourly: j.settings.hourly, f: a.f, cal: calFor(j), mp: mpFor(j) });
const opts = a => optsJ(job, a);
// Plan fee (Derek, 2026-12-11, after the estimate history review: new customers quoted $10,000 or more closed 2 of 13).
// The site visit stays free. A new customer whose project is likely over $10,000, or needs a drawn plan or phases, pays
// for the detailed plan and proposal; it is credited in full on the project estimate. job.plan: 'charge' puts the fee
// on an estimate (it can stand alone, with no other item), 'credit' takes it off the project estimate.
const PLAN_FEE = 300;
// Winter rate (Dec 2026, for slow-season work such as farm cleanups): job.winter takes WINTER_PCT off the work, disposal
// and travel, in exchange for flexible scheduling November to March, on dry days that suit the crew.
const WINTER_PCT = 0.10;
// the plan fee is for projects (Derek, 2026-12-19): an estimate of maintenance work only (mowing, garden and irrigation care,
// cleanups, pruning, lawn treatments and the like) carries no plan fee or credit
const MAINT = new Set([474902, 474904, 474905, 474906, 474907, 474908, 474909, 474910, 474911, 474912, 474913, 474914, 474915, 474916, 474917, 474918, 474919, 474920, 474921, 474922, 474953, 474954, 474955, 474956, 474959, 474960, 474961, 474975, 474981, 474982, 474983, 474984, 474985, 474986, 474987, 474988]);
const maintOnly = j => { const its = (j.areas || []).flatMap(a => a.items); return its.length > 0 && its.every(it => it.kind !== 'planting' && (it.kind === 'family' ? Object.values(((E && E.FAM[it.fam]) || { tiers: {} }).tiers).flat() : [it.svc]).every(sid => MAINT.has(+sid))); };
const planAmt = j => !j || maintOnly(j) ? 0 : j.plan === 'charge' ? PLAN_FEE : j.plan === 'credit' ? -PLAN_FEE : 0;
// what the client pays: the engine's settle() over the work, delivery, winter rate and plan fee. The minimum applies to
// one-time work only; a recurring visit keeps its own price (Derek, 2026-12-18). A plan fee credit comes off after the minimum.
const ISSUED_KEYS = ['sub', 'top', 'pre', 'gst', 'total', 'deposit', 'winter', 'plan', 'logiSum', 'once', 'visit', 'list'];
const TOT = (j, force, live) => {
  const t = E.jobTotals(j, PIDX, force, calFor(j), mpFor(j));
  const lg = j.areas ? logistics(j, force) : [];
  t.logi = lg;
  t.cost += lg.reduce((x, y) => x + y.cost, 0);
  // pickups and dump runs are crew time: they go in the labour budget, crew days and the hours sent to Homeworks (audit 05)
  t.logiHours = lg.reduce((x, y) => x + (y.on && y.hrs ? y.q * y.hrs : 0), 0); t.ph += t.logiHours;
  t.crewDays = (j.settings.crew > 0) ? t.ph / (j.settings.crew * M.day_bh) : 0;
  Object.assign(t, E.settle({ once: t.once, visit: t.visit, logi: lg.reduce((x, y) => x + y.sell, 0), winterPct: j.winter ? WINTER_PCT : 0, plan: planAmt(j), floor: t.floor, minOn: j.settings.minOn, tm: t.tm, items: t.items }));
  t.margin = t.pre - t.cost; t.mpct = t.pre ? t.margin / t.pre : 0;
  lg.filter(x => x.on && x.feeMissing).forEach(x => t.issues.push({ aid: null, iid: 'logi:' + x.key, t: 'X', msg: `Travel fee missing: ${j.prop.city || 'the community'} is not in the travel table. Enter the fee per appointment, or switch travel off` }));
  const designOpen=j.designImport?OCDesignImport.unresolved(j):0; if(designOpen) t.issues.push({aid:null,iid:'design:review',t:'X',msg:'Check measurement: '+designOpen+' imported design item(s) need scope review'});
  t.list = t.pre;
  // a sent estimate keeps the price it was sent at (audit 07). Estimates sent before this version are recorded on first open.
  if (!force && !live && (j.status === 'sent' || j.status === 'verified') && !j.issued) { j.issued = { at: (j.hw && j.hw.at) || new Date().toISOString(), number: j.hw && j.hw.number, tot: Object.fromEntries(ISSUED_KEYS.map(k => [k, t[k]])) }; j.issued.until = new Date(Date.parse(j.issued.at) + (M.valid_days || 30) * 864e5).toISOString(); persist(j); }
  if (!force && !live && j.issued && !j.revising) { t.live = { pre: t.pre, total: t.total }; Object.assign(t, j.issued.tot); t.frozen = j.issued; }
  return t;
};
// pricing confidence: hours-weighted from each task's baseline confidence. Returns the score and, item by item,
// exactly which labour rates and material prices are holding it down, so each one can be checked or confirmed.
const UNSURE = /ALLOWANCE|BALLPARK|PROXY|BOOK RATE|PUBLIC LIST|REFERENCE|QUOTE REQUIRED/i;
const CONF_CHECKED = 0.95, CONF_PRICE = 0.97, CONF_GATE = 0.95;
// Extreme deviations are often a supplier pack/roll price entered as a price per estimating unit.
// Never mark them confirmed without an explicit, price-and-unit-bound review.
function materialOutlier(mt, price) {
  return price != null && Number.isFinite(+price) && mt.landed != null && +mt.landed > 0 &&
    (+price > +mt.landed * 2 || +price < +mt.landed / 2);
}
function materialReviewOK(mt, entry) {
  const r = entry?.review;
  return !!r && +r.price === +entry.p && +r.book === +mt.landed && r.unit === mt.unit && typeof r.reason === 'string' && r.reason.trim().length >= 8;
}
let GATE = false, GATE_PASS = false, OVR_TXT = '';
// an override stays good while the price and confidence are unchanged
// an override is for this exact estimate: same confidence, total, customer, address and scope (repair register 07)
const ovrSig = j => Math.round(confidence(j).score * 1000) + '|' + TOT(j).total.toFixed(2) + '|' + sigOf([j.client.name, j.client.email, j.client.phone, j.prop.street, j.prop.unit || '', j.prop.city, j.prop.zip, j.notes, j.areas.map(a => [a.f, a.items.map(it => [it.kind, it.svc, it.fam, it.m, it.q, it.pick, it.lv, it.finish, it.plants, it.extra, it.sel, it.cfg, it.qa, it.sep, it.rateAdjust])]), j.tok]);
// how sure a material price is: confirmed on site, supplier quote, published list or book rate, or an allowance
function matConf(mt, confirmed) { if (confirmed) return CONF_PRICE; const st = mt.status || ''; if (!UNSURE.test(st) && mt.landed != null) return 0.95; if (/PUBLIC LIST|PUBLISHED|BOOK RATE/i.test(st)) return 0.85; return 0.7; }
function matSource(st) { st = st || ''; return /QUOTE REQUIRED/i.test(st) ? 'No price source: quote needed' : /BALLPARK|PROXY|REFERENCE/i.test(st) ? 'Web estimate' : /PUBLIC LIST|PUBLISHED/i.test(st) ? 'Published list price' : /BOOK RATE/i.test(st) ? 'Book rate' : 'Company allowance'; }
// cached per job version: the report is used by several parts of one screen
let CONF_MEMO = { k: null, v: null };
function confidence(j) {
  const k = M.built + '|' + j.id + '|' + j.updated + '|' + (localStorage.getItem('oce-pricebook') || '') + '|' + (j === job ? JSON.stringify(calMap() || {}) : '');
  if (CONF_MEMO.k === k) return CONF_MEMO.v;
  const v = confidence0(j); CONF_MEMO = { k, v }; return v;
}
function confidence0(j) {
  const optsA = a => optsJ(j, a);
  const ok = (j.tok || {}), mpJ = mpFor(j), pb = typeof basisOf==='function'?basisOf(j).materials||{}:PB();
  // dollar-weighted: labour hours at the base rate, materials at cost. 95% = every rate validated or checked, every price confirmed
  const LR = (M.rates && M.rates.Standard) || 80;
  let w = 0, h = 0, prov = 0, wd = 0, hd = 0;
  const labour = [], mats = {};
  j.areas.forEach(a => a.items.forEach(it => {
    const t = E.chosenTier(it), r = E.priceItem(it, t, optsA(a), PIDX);
    r.parts.forEach(p => {
      if (p.mode === 'assess') return;
      const s = E.S[p.sid] || {};
      const add = (task, name, hrs, c0, q, unit, info = {}) => {
        const row = info.row || task, key = [a.id, it.id, t, p.sid, row].join('|');
        const signature = sigOf([M.version, task, info.context || [it.m, a.f, it.qa, it.cfg, j.settings, calFor(j)], hrs, q, unit, c0, info.adjustment || null]);
        if (info.adjustment || info.stale) c0 = Math.min(c0, .7);
        const checked = !info.stale && !!ok[key] && ok[key].sig === signature;
        const c = checked ? Math.max(c0, CONF_CHECKED) : c0;
        w += hrs * c; h += hrs; wd += hrs * LR * c; hd += hrs * LR;
        if (c0 < CONF_CHECKED && hrs > 0) { if (!checked) prov += hrs; labour.push({ key, task, row, sid: p.sid, name, hrs, c: c0, checked, q, unit, aid: a.id, iid: it.id, t, item: itemTitle(it), area: a.name, signature, info }); }
      };
      const lift = c => Math.max(c, p.mode === 'tm' ? CONF_CHECKED : 0, s.conf || 0); // hourly billing: the client pays actual hours
      if (p.tasks && p.tasks.length) p.tasks.forEach(x => add(x.id, plainTask(x.id, x.name), x.effectiveH ?? x.h, lift((E.T[x.id] || {}).conf || 0.7), x.actualQ ?? x.q, x.unit, x));
      else if (p.ph) { const cal = (M.calibrated_services || []).includes(p.sid); const ts = (s.tasks || []).map(t2 => (E.T[t2] || {}).conf || 0.7); const qk = { 'sq ft': 'area', 'linear ft': 'len', count: 'count', zones: 'zones' }[s.unit]; add('svc:' + p.sid, s.name, p.ph, p.mode === 'tm' ? CONF_CHECKED : s.conf != null ? s.conf : cal ? 0.85 : ts.length ? ts.reduce((x, y) => x + y, 0) / ts.length : 0.7, p.rateReview?.q ?? (qk ? +((it.m || {})[qk]) || 0 : 0), p.rateReview?.unit || (s.unit === 'linear ft' ? 'lin ft' : s.unit), p.rateReview || {}); }
      (p.mats || []).forEach(m => { const mt = E.MAT[m.id]; if (!mt) return;
        const own = (j.mp || {})[m.id], entry = own || pb[m.id], outlier = materialOutlier(mt, mpJ[m.id]), reviewed = outlier && !!own && materialReviewOK(mt, own);
        const confirmed = !!own && mpJ[m.id] != null && (!outlier || reviewed);
        if ((m.cost || 0) > 0 && !/INCLUDED/i.test(mt.status || '')) { const mc = outlier && !reviewed ? 0.7 : matConf(mt, confirmed); wd += m.cost * mc; hd += m.cost; }
        if (!(UNSURE.test(mt.status || '') || mt.landed == null || entry)) return;
        const e = mats[m.id] = mats[m.id] || { id: m.id, name: mt.name, unit: mt.unit, book: mt.landed, src: matSource(mt.status), status: mt.status, ord: 0, cost: 0, where: new Set(), confirmed, outlier, reviewed, review: reviewed ? own.review : null, price: mpJ[m.id] != null ? mpJ[m.id] : mt.landed, mine: own ? 'job' : pb[m.id] ? 'list' : '' };
        e.ord += m.ord || 0; e.cost += m.cost || 0; e.where.add(itemTitle(it)); });
    });
  }));
  // Review each occurrence independently: the same task in two areas may have completely different conditions.
  const mlist = Object.values(mats).map(x => Object.assign(x, { where: [...x.where] })).sort((x, y) => (x.confirmed - y.confirmed) || (y.cost - x.cost));
  const llist = labour.sort((x, y) => (x.checked - y.checked) || (y.hrs - x.hrs));
  const outliers = mlist.filter(x => x.outlier && !x.reviewed);
  const score = Math.min(hd ? wd / hd : 0, outliers.length ? 0.94 : 1), open = llist.filter(x => !x.checked).length + mlist.filter(x => !x.confirmed).length;
  // projected: every open labour row checked and every open price confirmed
  const proj = hd ? (wd + llist.filter(x => !x.checked).reduce((acc, x) => acc + x.hrs * LR * (CONF_CHECKED - x.c), 0) + mlist.filter(x => !x.confirmed).reduce((acc, x) => acc + x.cost * (CONF_PRICE - matConf(E.MAT[x.id] || {}, false)), 0)) / hd : 0;
  return { score, outliers, hours: h, prov, mats: mlist.filter(x => !x.confirmed).map(x => x.name), labour: llist, materials: mlist, open, proj };
}

// ---------- header / nav ----------
function updateHeader() {
  if (!job || !E) { $('#hTitle').textContent = 'Estimator'; $('#hSub').textContent = ''; $('#hTotal').textContent = ''; return; }
  $('#hTitle').textContent = job.client.name || 'New estimate';
  $('#hSub').textContent = (job.prop.street && addrLine({ street: job.prop.street, unit: job.prop.unit }, false)) || 'No address yet';
  // price comes last in the proposal: keep it out of the header while the client is looking
  const t = TOT(job); $('#hTotal').textContent = view === 'present' ? '' : t.total ? money0(t.total) : '';
}
function nav() {
  const tabs = [['jobs', 'Jobs'], ['client', 'Client'], ['site', 'Site'], ['present', 'Present'], ['send', 'Send']];
  let nb = 0; try { if (job && E) nb = blockCount(TOT(job)); } catch (e) { }
  $('#nav').innerHTML = tabs.map(([k, l]) => `<button data-act="go" data-v="${k}" class="${view === k || (k === 'site' && (view === 'area' || view === 'item')) ? 'on' : ''}" ${!job && k !== 'jobs' ? 'disabled' : ''}>${svg(k)}${l}${nb && (k === 'send' || k === 'site') ? `<span class="nbadge" aria-label="${nb} missing">${nb}</span>` : ''}</button>`).join('');
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 2600); }


// ---------- Homeworks customer matching (offline list saved on the tablet) ----------
// active customers only; the address counts only when the street, unit and town all match (repair register 03)
function custMatches() {
  if (!CUST || !job) return [];
  const T = job.typed || { name: job.client.name, email: job.client.email, phone: job.client.phone, street: job.prop.street, unit: job.prop.unit, city: job.prop.city };
  const n = (T.name || '').trim().toLowerCase(), em = (T.email || '').trim().toLowerCase(), ph = String(T.phone || '').replace(/\D/g, '').slice(-10), want = { street1: T.street || '', street2: T.unit || job.prop.unit || '', city: T.city || '' }, wn = OCHW.normAddr(want);
  if (n.length < 2 && !em && ph.length < 10 && wn.length < 4) return [];
  const sc = c => { let x = 0; const fn = (c.n || '').toLowerCase();
    if (em && (c.e || '').toLowerCase() === em) x += 5;
    if (ph.length === 10 && String(c.ph || '').replace(/\D/g, '').slice(-10) === ph) x += 4;
    if (n.length >= 2) { if (fn === n) x += 4; else if (fn.includes(n)) x += 2; else if (n.split(/\s+/).every(w => w.length > 1 && fn.includes(w))) x += 2; }
    if (wn.length >= 4 && [{ street1: c.a, street2: c.a2, city: c.c }, ...(c.p || []).map(p => ({ street1: p.a, street2: p.a2, city: p.c }))].some(a => OCHW.normAddr(a) === wn && OCHW.sameTown(want, a))) x += 2;
    return x; };
  return CUST.list.filter(c => !c.s || c.s === 'ACTIVE').map(c => [sc(c), c]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, 5).map(x => x[1]);
}
// live refresh of the customer list straight from Homeworks when the tablet is connected
let CUSTBUSY = false;
const custStale = mins => !CUST || !CUST.saved || Date.now() - new Date(CUST.saved).getTime() > mins * 60000;
async function custRefresh(silent) {
  if (CUSTBUSY || !navigator.onLine || !(window.OCHW && OCHW.status().connected)) { if (!silent) toast(navigator.onLine ? 'Connect Homeworks in Settings first' : 'Needs signal'); return; }
  CUSTBUSY = true; const cm = document.getElementById('cm'); if (cm && !silent) cm.innerHTML = '<div class="mut sm">Checking Homeworks…</div>';
  try { const list = await OCHW.customerList(); CUST = { saved: new Date().toISOString(), list }; await DB.put('kv', { id: 'customers', v: CUST }); if (!silent) toast(`${list.length} Homeworks customers loaded`); }
  catch (err) { if (!silent) toast('Could not read Homeworks customers: ' + err.message); }
  CUSTBUSY = false; const cm2 = document.getElementById('cm'); if (cm2) cm2.innerHTML = custMatchHtml();
}
function custMatchHtml() {
  if (!job) return '';
  const c = job.client;
  if (c.hwId) { const h = CUST && CUST.list.find(x => x.id === c.hwId); return `<div class="ok">Linked to Homeworks customer${h ? ': ' + esc(h.n) : ''} (#${esc(c.hwId)}). <button class="s o" data-act="hwUnlink">Unlink</button></div>`; }
  const live = window.OCHW && OCHW.status().connected;
  if (!CUST) return live ? `<div class="mut sm">Loading Homeworks customers… <button class="lnk" data-act="custRefresh">Load now</button></div>` : `<div class="mut sm">Connect Homeworks in Settings to match existing customers here.</div>`;
  const m = custMatches();
  if (!m.length) return (c.name || '').trim().length >= 2 ? `<div class="mut sm">No Homeworks match. A new customer is created when you send.${live ? ' <button class="lnk" data-act="custRefresh">Check Homeworks again</button>' : ''}</div>` : '';
  return `<div class="mut sm">Already in Homeworks?</div>${m.map(x => `<div class="it"><div class="n"><b>${esc(x.n)}</b><div class="mut sm">${esc([x.e, x.ph].filter(Boolean).join(' · '))}${x.a ? ' · ' + esc(x.a) : ''}${x.p && x.p.length ? ' · ' + x.p.length + ' propert' + (x.p.length > 1 ? 'ies' : 'y') : ''}</div></div><button class="s" data-act="hwUse" data-id="${x.id}">Use</button></div>`).join('')}`;
}
// linking a Homeworks customer: what was typed on site is kept in job.typed, so choosing another customer starts from the
// typed details, never from the first customer's (repair register 03). The property is the one whose street, unit and town
// match what was typed; the typed address is never replaced by another unit or town.
function hwUse(id) {
  const x = CUST.list.find(c => c.id === id); if (!x) return;
  const c = job.client, p = job.prop;
  if (!job.typed) job.typed = { name: c.name, email: c.email, phone: c.phone, street: p.street, unit: p.unit || '', city: p.city, zip: p.zip };
  const T = job.typed;
  c.hwId = x.id; c.name = x.n || T.name || ''; c.email = x.e || T.email || ''; c.phone = x.ph || T.phone || '';
  p.street = T.street; p.unit = T.unit || ''; p.city = T.city; p.zip = T.zip; delete p.hwPropId;
  const props = (x.p || []).map(q => ({ id: q.id, address: { street1: q.a, street2: q.a2 || '', city: q.c }, z: q.z }));
  const pid = OCHW.pickProperty({ address: { street1: T.street || '', street2: T.unit || '', city: T.city || '' } }, props);
  delete p.hwAddr;
  // a linked property brings its own unit along (retest 120, item 3): "100 Sample Road" + "Unit B" stays Unit B
  if (typeof pid === 'number') { const q = props.find(z => z.id === pid); p.hwPropId = pid; p.hwAddr = q.address; p.zip = p.zip || q.z || ''; }
  else if (!T.street && props.length === 1) { const q = props[0]; p.hwPropId = q.id; p.hwAddr = q.address; p.street = q.address.street1; p.unit = q.address.street2; p.city = q.address.city || p.city; p.zip = q.z || p.zip; }
  save();
}
const TYPED = { 'client.name': 'name', 'client.email': 'email', 'client.phone': 'phone', 'prop.street': 'street', 'prop.unit': 'unit', 'prop.city': 'city', 'prop.zip': 'zip' };
const keepTyped = (k, v) => {
  if (job.typed && TYPED[k]) job.typed[TYPED[k]] = v;
  // changing the street, unit or town after linking: the Homeworks property link stays only if it is still that address
  if ((k === 'prop.street' || k === 'prop.unit' || k === 'prop.city') && job.prop.hwPropId) {
    const at = job.prop.hwAddr, here = { street1: job.prop.street || '', street2: job.prop.unit || '', city: job.prop.city || '' };
    if (!at || OCHW.normAddr(here) !== OCHW.normAddr(at) || !OCHW.sameTown(here, at)) { delete job.prop.hwPropId; delete job.prop.hwAddr; toast('Address changed: the Homeworks property link was cleared. It is matched again when you send.'); }
  }
};
function hwUnlink() { const T = job.typed, c = job.client, p = job.prop; if (T) { c.name = T.name; c.email = T.email; c.phone = T.phone; p.street = T.street; p.unit = T.unit || ''; p.city = T.city; p.zip = T.zip; } delete c.hwId; delete p.hwPropId; delete p.hwAddr; delete job.typed; save(); }

// ---------- restoring a backup (repair register 01) ----------
// Everything is checked and staged first, then written. Restoring the same file twice adds nothing the second time. An
// estimate that is already on the tablet in another version comes back beside it as "(from backup)", cleared of anything
// sent, approved or linked. Each restored estimate gets its own photo records, so a hidden photo, a deleted copy or a photo
// missing from the file can never reach another estimate's photos.
function sigOf(x) { const t = JSON.stringify(x); let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h.toString(36) + t.length.toString(36); }
async function restoreBackup(b) {
  const fail = m => Object.assign(new Error(m), { code: 'backup' });
  if (!b || b.format !== 'oc-backup' || !Array.isArray(b.jobs)) throw new Error('not a backup');
  const bad = b.jobs.filter(j => !j || j.id == null || !Array.isArray(j.areas) || !j.client || !j.prop || j.areas.some(a => !a || !Array.isArray(a.items || [])));
  if (bad.length) throw fail(`${bad.length} estimate${bad.length === 1 ? ' is' : 's are'} damaged in that file: nothing was restored`);
  await flushSave();
  const okImg = p => p && p.id != null && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image');
  const bph = new Map((b.photos || []).filter(okImg).map(p => [p.id, p])), have = new Map((await DB.all('photos')).map(p => [p.id, p]));
  const stage = { jobs: [], photos: [] }, out = { nj: 0, nc: 0, np: 0, same: 0, missing: 0 };
  const strip = x => { const y = JSON.parse(JSON.stringify(x)); delete y.rev; delete y.importOf; return y; };
  for (const src of b.jobs) {
    const sg = sigOf(strip(src)), mine = jobs.find(x => x.id === src.id);
    if ((mine && sigOf(strip(mine)) === sg) || jobs.concat(stage.jobs).some(x => x.importOf && x.importOf.id === src.id && x.importOf.sig === sg)) { out.same++; continue; }
    const j = JSON.parse(JSON.stringify(src)), copy = !!mine || stage.jobs.some(x => x.id === src.id);
    if(!j.priceBasis&&typeof priorBasis==='function')j.priceBasis=priorBasis(b.pricebook||{},b.calibration,j.settings);
    if (copy) { delete j.supplyApproval;delete j.privateChoice;delete j.orderInputs; j.id = uid(); j.client.name = (j.client.name || 'Client') + ' (from backup)';
      ['hw', 'hwPending', 'issued', 'revising', 'override', 'tok'].forEach(k => delete j[k]); delete j.client.hwId; delete j.prop.hwPropId; if (j.status === 'sent' || j.status === 'verified') j.status = 'draft'; }
    j.importOf = { id: src.id, sig: sg }; j.rev = 0;
    for (const a of j.areas) {
      const map = {};
      a.photos = (a.photos || []).flatMap(pid => {
        const bp = bph.get(pid), cur = have.get(pid);
        if (bp) { if (!copy && cur && cur.dataUrl === bp.dataUrl && (cur.job == null || cur.job === j.id)) return [pid];
          const nid = (cur || copy) ? uid() : pid; stage.photos.push(Object.assign({}, bp, { id: nid, job: j.id, area: a.id })); map[pid] = nid; return [nid]; }
        if (!copy && cur && cur.job === j.id) return [pid]; // the file left the image out, the tablet still has this estimate's own copy
        out.missing++; return [];
      });
      a.hidePhotos = (a.hidePhotos || []).map(pid => map[pid] || pid).filter(pid => a.photos.includes(pid));
    }
    stage.jobs.push(j); copy ? out.nc++ : out.nj++;
  }
  for (const p of stage.photos) { await DB.put('photos', p); photoCache[p.id] = p.dataUrl; out.np++; }
  for (const j of stage.jobs) { await DB.put('jobs', j); known(j); jobs.push(j); }
  await relinkPlants();
  if (b.customers && !CUST) { CUST = b.customers; await DB.put('kv', { id: 'customers', v: CUST }); }
  if(typeof PB==='function' && typeof priorBasis==='function' && b.pricebook && !Object.keys(PB()).length)ls.set('oce-pricebook',priorBasis(b.pricebook,null,{}).materials);
  if (b.calibration && !CAL) { CAL = b.calibration; await DB.put('kv', { id: 'calib', v: CAL }); }
  return out;
}

// ---------- goal matching ----------
function suggestions() {
  const txt = (job.wants.text || '').toLowerCase(), tiles = job.wants.tiles || [];
  const out = new Map();
  M.goals.forEach(g => {
    let score = g.k.filter(k => txt.includes(k)).length * 2;
    if (TILES.some(([t, gn]) => gn === g.g && tiles.includes(t))) score += 3;
    if (!score) return;
    g.x.forEach((x, i) => {
      const key = x === 'planting' && g.k.includes('hedge') ? 'hedge' : String(x); const prev = out.get(key);
      const s = score - i * 0.3;
      if (!prev || prev.s < s) out.set(key, { key, s, why: g.g });
    });
  });
  return [...out.values()].sort((a, b) => b.s - a.s).slice(0, 14);
}
function targetName(key) {
  if (key === 'planting') return 'Planting (plant picker)';
  if (key === 'hedge') return 'Hedge (by length)';
  if (key.startsWith('f:')) return (E.FAM[key.slice(2)] || { name: key.slice(2) }).name + ' (3 options)';
  return (E.S[+key] || {}).name || key;
}
function inJob(key) { return job.areas.some(a => a.items.some(it => (key === 'planting' && it.kind === 'planting' && !it.hedge) || (key === 'hedge' && !!it.hedge) || (key.startsWith('f:') && it.fam === key.slice(2)) || String(it.svc) === key)); }
function newItem(key) {
  if (key === 'hedge') return { id: uid(), kind: 'planting', hedge: { len: '', h: 6, kind: '', variety: '' }, plants: [], q: { sun: 'P', deer: 'some', water: 'any', height: 'any', seasons: [], native: false, evergreen: false, theme: '' }, pick: 'S', m: {}, lv: 2 };
  if (key === 'planting') return { id: uid(), kind: 'planting', plants: [], q: { sun: 'P', deer: 'some', water: 'any', height: 'any', seasons: [], native: false, evergreen: false, theme: '' }, pick: 'S', m: {}, lv: 2 };
  if (key.startsWith('f:')) return { id: uid(), kind: 'family', fam: key.slice(2), pick: 'S', m: {}, cfg: {} };
  return { id: uid(), kind: 'svc', svc: +key, m: {}, cfg: {} };
}
function addItem(a, key) { const it = newItem(key); if (it.kind !== 'planting') OCQ.apply(it, E); else tilePrefill(it); a.items.push(it); save(); return it; }
function ensureArea(name) { let a = job.areas.find(x => x.name === name); if (!a) { a = { id: uid(), name, f: { condition: 'normal', ground: 'normal', slope: 'flat', wetness: 'dry', access: 'direct' }, photos: [], items: [], notes: '' }; job.areas.push(a); } return a; }

// ---------- measurement fields an item needs ----------
const BLOCK = OCE.BLOCK; // what keeps an estimate from final preview, print, sharing and sending (one rule, from the engine)
// the one readiness decision (audit 03): nothing blocking. Final total, expiry, print, sharing and sending all follow it.
const isReady = t => !blockCount(t);
// measurement fields still empty that this option needs
function needFields(it, t) {
  if (!it || it.kind === 'planting') return [];
  const m = it.m || {}, out = new Set(), empty = k => !(+m[k] > 0);
  const r = E.priceItem(it, t, opts(job.areas.find(a => a.items.includes(it)) || {}), PIDX);
  tierSvcs(it, t).forEach(sid => {
    const s = E.S[sid]; if (!s) return;
    if (s.kind === 'unit') ({ 'sq ft': ['area'], 'linear ft': ['len'], 'count': ['count'], 'zones': ['zones'], 'controllers': ['count'], 'yd³': ['area'] }[s.unit] || ['hours']).filter(empty).forEach(k => out.add(k));
  });
  (r.parts || []).forEach(p => (p.need || []).filter(empty).forEach(k => out.add(k)));
  (r.big || []).forEach(k => out.add(k));
  if (r.flags.some(f => /Enter hours/.test(f)) && empty('hours')) out.add('hours');
  if (r.flags.some(f => /No labour/.test(f))) fieldsFor(it).filter(k => empty(k) && !['exc', 'depth', 'extraHours'].includes(k)).forEach(k => out.add(k));
  return [...out];
}
function blockCount(t) { return new Set((t.issues || []).filter(x => BLOCK.test(x.msg)).map(x => x.iid + '|' + issueText(x))).size; }
function issueText(x) {
  const a = job.areas.find(y => y.id === x.aid), it = a && a.items.find(y => y.id === x.iid); if (!it) return x.msg;
  if (/Check measurement/.test(x.msg)) return x.msg.replace('Check measurement: ', '') + '. Check it.';
  const nf = /Measurement missing|Enter hours|No labour/.test(x.msg) ? needFields(it, x.t).filter(k => !(+(it.m || {})[k] > 0)) : [];
  return nf.length ? 'Enter ' + nf.map(k => FIELD_LABEL[k].replace(/ \(.*\)/, '').toLowerCase()).join(' and ') : x.msg;
}
// tappable list: area, item, option, what is missing, Fix
function issuesHtml(t, all) {
  const raw = (t.issues || []).filter(x => all || BLOCK.test(x.msg)), list = [];
  raw.forEach(x => { const k = x.iid + '|' + issueText(x), y = list.find(z => z.k === k); if (y) y.ts.push(x.t); else list.push(Object.assign({ k, ts: [x.t] }, x)); });
  if (!list.length) return '';
  return `<div class="issues">${list.map(x => { const a = job.areas.find(y => y.id === x.aid), it = a && a.items.find(y => y.id === x.iid);
    if (!it && x.iid === 'design:review') return `<button class="issue" data-act="go" data-v="site"><span><b>Design Studio handoff</b><br><span class="why">${esc(x.msg)}</span></span><span class="go">Review</span></button>`;
    if (!it) return String(x.iid).startsWith('logi:') ? `<button class="issue" data-act="go" data-v="site"><span><b>Delivery, disposal and travel</b><br><span class="why">${esc(x.msg)}</span></span><span class="go">Fix</span></button>` : '';
    const multi = E.itemTiers(it).length > 1;
    return `<button class="issue ${BLOCK.test(x.msg) ? '' : 'info'}" data-act="fixIssue" data-a="${a.id}" data-i="${it.id}" data-t="${x.t}" data-g="${esc(x.msg)}"><span><b>${esc(itemTitle(it))}</b>${multi ? x.ts.map(z => ` <span class="tag ${z}">${TN[z]}</span>`).join('') : ''}<span class="mut sm"> · ${esc(a.name)}</span><br><span class="why">${esc(issueText(x))}</span></span><span class="go">${BLOCK.test(x.msg) ? 'Fix' : 'Open'}</span></button>`; }).join('')}</div>`;
}
function fieldsFor(it) {
  const f = new Set();
  if (it.kind === 'planting') return [];
  E.itemTiers(it).forEach(t => tierSvcs(it, t).forEach(sid => {
    const s = E.S[sid]; if (!s) return;
    const wall = [474976, 474977, 474824].includes(sid);
    if (s.kind === 'unit') {
      // a mulch service priced by the yard takes its depth from the bed questions (finished depth less mulch already there), not from a second depth box
      const byQ = s.unit === 'yd³' && (s.slots || []).some(sl => sl.on && sl.slot.split('.')[0] === 'mulch') && self.OCQ && ((OCQ.BY || {})[sid] || []).includes('beds');
      ({ 'sq ft': ['area'], 'linear ft': ['len'], 'count': ['count'], 'zones': ['zones'], 'controllers': ['count'], 'yd³': byQ ? ['area'] : ['area', 'depth'] }[s.unit] || ['hours']).forEach(x => f.add(x));
      return;
    }
    if (s.kind === 'assess' && it.mode !== 'custom') return;
    const cfg = (it.cfg || {})[sid] || {};
    const onList = (s.kind === 'assess' ? s.custom_on : s.on) || [];
    const anyOn = (s.tasks || []).some(tid => { const st = (cfg.tasks || {})[tid]; return st && st.on != null ? st.on : onList.includes(tid); });
    if (!s.tasks.length || !anyOn) f.add('hours');
    s.tasks.forEach(tid => {
      const st = (cfg.tasks || {})[tid]; const on = st && st.on != null ? st.on : onList.includes(tid); if (!on) return;
      const tk = E.T[tid]; if (!tk) return;
      const u = tk.unit;
      if (u === 'sq ft') f.add(wall && tid === 'COMPACT-LIFT' ? 'len' : 'area');
      else if (u === 'lin ft') f.add('len');
      else if (u === 'sq face ft') { f.add('len'); f.add('height'); }
      else if (u === 'each') f.add('count');
      else if (u === 'zone') f.add('zones');
      else if (u === 'tech hr') f.add('hours');
      else if (u === 'trip') f.add('vol');
      else if (u === 'yd³') { if (tid.startsWith('EXC-')) { f.add(wall ? 'len' : 'area'); f.add('exc'); } else if (tid.startsWith('LOAD-')) f.add('vol'); else f.add(wall ? 'len' : 'area'); }
    });
    (s.slots || []).forEach(sl => { const st = Object.assign({ on: sl.on }, (cfg.slots || {})[sl.slot] || {}); if (!st.on) return; const mt = E.MAT[st.mid || sl.def]; if (!mt) return; if (wall) { f.add('len'); f.add('height'); } else if (['border', 'edgingBlock', 'edgeAssembly'].includes(sl.slot.split('.')[0]) || s.unit === 'linear ft') f.add('len'); else if (['yd³', 'sq ft', 'bag'].includes(mt.unit) || sl.slot.startsWith('slab')) f.add('area'); else if (mt.unit === 'lin ft' || ['border', 'edgingBlock', 'edgeAssembly'].includes(sl.slot.split('.')[0])) f.add('len'); });
  }));
  f.add('extraHours');
  const order = ['visits', 'area', 'len', 'height', 'depth', 'exc', 'count', 'zones', 'vol', 'hours', 'extraHours'];
  return order.filter(x => f.has(x));
}

// ================= VIEWS =================
const SEND_URL = 'https://claude.ai/artifact/EMthnd2uxmn8L4ToAMziKx';

// ---------- clean up: Homeworks drafts ----------
let DR = null;
const ago = d => d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? d + ' days ago' : Math.round(d / 30) + ' months ago';
async function drLoad() {
  DR = DR || { list: [], sel: new Set(), scope: 'app', days: 14, busy: false, msg: '', undo: null };
  DR.busy = true; DR.err = null; renderSheet();
  try { const known = jobs.map(j => j.hw && j.hw.id).filter(Boolean); DR.list = await OCHW.listDrafts(known); DR.sel = new Set(DR.list.filter(e => e.app && e.age >= DR.days).map(e => e.id)); }
  catch (err) { DR.err = err.message; }
  DR.busy = false; renderSheet();
}
function draftSheet() {
  const head = `<div class="sheet-h"><h2>Clean up Homeworks drafts</h2><button class="s o" data-act="closeSheet">Close</button></div>`;
  if (DR.busy) return head + '<div class="mut">Working…</div>';
  if (DR.err) return head + `<div class="flag">${esc(DR.err)}</div><div class="bar"><button class="o" data-act="drOpen">Try again</button></div>`;
  const list = DR.list.filter(e => DR.scope === 'all' || e.app), n = list.filter(e => DR.sel.has(e.id)).length;
  return head + `<div class="mut sm">Draft estimates only. Templates and anything already sent to a client are never listed. Deleted drafts can be restored in Homeworks.</div>
  ${DR.msg ? `<div class="ok-banner">${esc(DR.msg)}${DR.undo && DR.undo.length ? ' <button class="s o" data-act="drUndo">Undo</button>' : ''}</div>` : ''}
  <div class="seg" style="margin:10px 0"><button class="${DR.scope === 'app' ? 'on' : ''}" data-act="drScope" data-v="app">Made by this app (${DR.list.filter(e => e.app).length})</button><button class="${DR.scope === 'all' ? 'on' : ''}" data-act="drScope" data-v="all">All drafts (${DR.list.length})</button></div>
  <div class="bar"><button class="s o" data-act="drSel" data-v="old">Select older than ${DR.days} days</button><button class="s o" data-act="drSel" data-v="all">Select all shown</button><button class="s o" data-act="drSel" data-v="none">Select none</button></div>
  ${list.length ? list.map(e => `<label class="cfrow drrow"><input type="checkbox" data-dr="${e.id}" ${DR.sel.has(e.id) ? 'checked' : ''}><div class="n"><b>#${esc(e.number)} ${esc((e.customer && e.customer.fullName) || 'No customer')}</b>${e.app ? ' <span class="tag">from the app</span>' : ''}<div class="mut sm">${esc(e.title || 'Untitled')} · created ${esc(ago(e.age))} · ${money(+e.subtotal || 0)}</div></div></label>`).join('') : '<div class="mut" style="margin:10px 0">No drafts here.</div>'}
  <div class="bar" style="margin-top:12px"><button class="d" data-act="drDel" ${n ? '' : 'disabled'}>Delete ${n} draft${n === 1 ? '' : 's'}</button></div>`;
}
// ---------- clean up: estimates on this tablet ----------
let JC = null;
function jcOpen() {
  const old = j => (Date.now() - new Date(j.updated || j.created || 0).getTime()) / 86400000;
  JC = { sel: new Set(jobs.filter(j => /^demo client$/i.test((j.client.name || '').trim()) || ((['sent', 'verified', 'drafted'].includes(j.status) || (j.hw && j.hw.complete)) && old(j) > 30)).map(j => j.id)) };
  sheet = { type: 'jclean' }; renderSheet();
}
function jcSheet() {
  const head = `<div class="sheet-h"><h2>Clean up this tablet</h2><button class="s o" data-act="closeSheet">Close</button></div>`;
  const n = JC.sel.size, photos = jobs.filter(j => JC.sel.has(j.id)).reduce((a, j) => a + j.areas.reduce((b, x) => b + (x.photos || []).length, 0), 0);
  const tag = j => j.hw && j.hw.complete ? `<span class="tag">draft #${esc(j.hw.number)} in Homeworks</span>` : j.status === 'exported' ? '<span class="tag">job file saved</span>' : '<span class="tag w">not sent</span>';
  return head + `<div class="mut sm">Removes estimates and their photos from this tablet only. Homeworks is not changed. Preselected: demo estimates, and estimates already in Homeworks that have not changed for 30 days.</div>
  ${[...jobs].sort((a, b) => (a.updated || '').localeCompare(b.updated || '')).map(j => `<label class="cfrow drrow"><input type="checkbox" data-jc="${j.id}" ${JC.sel.has(j.id) ? 'checked' : ''}><div class="n"><b>${esc(j.client.name || j.designImport?.source?.name || 'Unnamed client')}</b> ${tag(j)}<div class="mut sm">${esc((j.prop.street && addrLine({ street: j.prop.street, unit: j.prop.unit }, false)) || 'No address')} · last changed ${esc(ago(Math.floor((Date.now() - new Date(j.updated || 0).getTime()) / 86400000)))} · ${j.areas.reduce((a, x) => a + x.items.length, 0)} items · ${j.areas.reduce((a, x) => a + (x.photos || []).length, 0)} photos</div></div></label>`).join('')}
  <div class="bar" style="margin-top:12px"><button class="o" data-act="backup">Save a backup first</button><button class="d" data-act="jcDel" ${n ? '' : 'disabled'}>Delete ${n} estimate${n === 1 ? '' : 's'}${photos ? ` and ${photos} photo${photos === 1 ? '' : 's'}` : ''}</button></div>`;
}
// ---------- direct send to Homeworks ----------
let HWS = null;
async function hwOpen() {
  if (!navigator.onLine) { toast('Sending needs signal. The estimate is saved on the tablet.'); return; }
  const J = job; const f = await jobFile(); if (job !== J) return; const jf = JSON.parse(await f.text()); jf.photos = [];
  // the totals that go with the file just made (retest 120, item 2): an estimate held at its Homeworks draft makes its next
  // draft from that same copy and those same totals; anything else uses today's lines and today's totals together
  const tf = TOT(J), t = tf.frozen ? null : TOT(J, null, true);
  const tot = tf.frozen ? JSON.parse(JSON.stringify(J.issued.tot)) : Object.fromEntries(ISSUED_KEYS.map(k => [k, t[k]]));
  if (Math.abs((jf.estimate.totals.pre || 0) - (tot.pre || 0)) > 0.005) { toast('The estimate changed while it was being prepared. Open Send again.'); return; }
  HWS = { jf, jobId: J.id, started: J.updated, tot, matches: [], choice: null, prop: null, step: 'find', log: [], busy: false, res: null };
  sheet = { type: 'hw' }; renderSheet(); await hwFind();
}
// redraw the Homeworks panel only if it is still the one open
const hwShow = H => { if (HWS === H && sheet && sheet.type === 'hw') renderSheet(); };
async function hwFind(q) {
  const H = HWS; if (!H) return;
  H.step = 'find'; H.err = null; H.searching = true; hwShow(H);
  try { const found = await OCHW.findCustomers(H.jf.customer, q || null), c = H.jf.customer;
    found.sort((a, b) => OCHW.score(c, b) - OCHW.score(c, a)); H.matches = found;
    H.choice = OCHW.autoPick(c, found); H.prop = null; H.propSet = false; }
  catch (err) { H.err = err.message; }
  H.searching = false; hwShow(H);
}
// the property: the linked one, or the only one whose full address and unit match; otherwise the estimator picks (audit 04)
function hwProps() {
  const c = HWS.jf.customer, m = HWS.matches.find(x => x.id === HWS.choice), props = m ? (m.properties || []).filter(OCHW.propLive) : [];
  if (!HWS.propSet && (HWS.prop == null || (typeof HWS.prop === 'number' && !props.some(p => p.id === HWS.prop)))) HWS.prop = OCHW.pickProperty(c, props);
  return props;
}
function hwSheet() {
  const H = HWS, c = H.jf.customer, e = H.jf.estimate, sent = job.hw;
  const head = `<div class="sheet-h"><h2>Send to Homeworks</h2><button class="s o" data-act="closeSheet">Close</button></div>`;
  if (H.res) { const r = H.res; return head + (r.ok ? `<div class="ok-banner" style="display:block"><b>Draft estimate #${esc(r.number)} is in Homeworks. It has not gone to the client: send it from Homeworks.</b><div>Subtotal ${money(r.subtotal)} · GST ${money(r.tax)} · total ${money(r.total)}</div>${r.match ? '<div>Checked line by line: every line, option, price, hour and the totals match the app.</div>' : `<div class="flag">Not verified. Open the draft in Homeworks and fix these before it goes to the client:<ul>${(r.problems || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`}</div><div class="mut">Review it in Homeworks, then send it to the client from there. Photos stay on this tablet and in the job file.</div>`
    : `<div class="flag big">${esc(r.message)}</div>${r.code === 'closed' ? '<div class="bar"><button data-act="hwNewRev">Start a new revision</button></div>' : r.code === 'unresolved' ? `<div class="bar"><button data-act="hwGo">Check again</button><button class="s o" data-act="hwAbsent">Not in Homeworks: create it</button></div>` : ''}${r.partial ? `<div class="flag">Draft estimate #${esc(r.partial.number)} was created but is not complete. Open it in Homeworks to finish or delete it before sending again.</div>` : ''}<div class="bar"><button class="o" data-act="hwGo">Try again</button></div>`) + `<div class="hwlog">${H.log.map(x => `<div class="${x[1] ? 'w' : ''}">${esc(x[0])}</div>`).join('')}</div>`; }
  if (H.busy) return head + `<div class="mut">Uploading. Keep the app open.</div><div class="hwlog">${H.log.map(x => `<div class="${x[1] ? 'w' : ''}">${esc(x[0])}</div>`).join('')}</div>`;
  const props = H.err || H.searching ? [] : hwProps();
  return head + `<div class="mut">${esc(e.title)} · ${money(e.totals.pre)} before GST · ${e.lines.length} lines</div>
  ${orderCard(job,true)}
  ${sent && sent.complete ? `<div class="flag">This estimate already has draft #${esc(sent.number)} in Homeworks (${esc(new Date(sent.at).toLocaleDateString('en-CA'))}). Sending again makes a second estimate.</div>` : ''}
  <h3>Customer</h3>${H.searching ? '<div class="mut">Searching Homeworks…</div>' : H.err ? `<div class="flag">${esc(H.err)}</div><div class="bar"><button class="o" data-act="hwFind">Try again</button><button class="o" data-act="go" data-v="settings">Settings</button></div>` : `
  ${H.matches.map(m => `<button class="opt ${H.choice === m.id ? 'on' : ''}" data-act="hwPick" data-v="${m.id}"><b>${esc(m.fullName)}</b>${m.status && m.status !== 'ACTIVE' ? ` <span class="tag w">${esc(m.status.toLowerCase().replace('_', ' '))}</span>` : ''}<span class="mut sm">${esc([m.email, m.phone || m.cell, m.address && [m.address.street1, m.address.street2].filter(Boolean).join(' ')].filter(Boolean).join(' · '))}</span></button>`).join('')}
  ${H.choice == null && H.matches.length ? '<div class="flag">More than one close match, or a match in another town. Pick the customer, or create a new one.</div>' : ''}
  <button class="opt ${H.choice === 'new' ? 'on' : ''}" data-act="hwPick" data-v="new"><b>Create new customer</b><span class="mut sm">${esc(c.fullName || 'No name')} · ${esc([c.email, c.phone].filter(Boolean).join(' · ') || 'no contact details')}</span></button>
  <div class="row" style="margin-top:6px"><label>Search another name<input id="hwQ" type="search"></label></div><div class="bar"><button class="s o" data-act="hwFind">Search</button></div>
  <h3>Property</h3>${H.prop == null ? `<div class="flag">No property matches ${esc([c.address.street1, c.address.street2].filter(Boolean).join(' ') || 'the address')} exactly, unit included. Pick one.</div>` : ''}${props.map(p => `<button class="opt ${H.prop === p.id ? 'on' : ''}" data-act="hwProp" data-v="${p.id}"><b>${esc(p.name || 'Property')}</b><span class="mut sm">${esc([p.address && [p.address.street1, p.address.street2].filter(Boolean).join(' '), p.address && p.address.city].filter(Boolean).join(', '))}</span></button>`).join('')}
  ${c.address.street1 ? `<button class="opt ${H.prop === 'new' ? 'on' : ''}" data-act="hwProp" data-v="new"><b>Add property</b><span class="mut sm">${esc([c.address.street1, c.address.street2, c.address.city].filter(Boolean).join(', '))}</span></button>` : ''}
  <button class="opt ${H.prop === 'none' ? 'on' : ''}" data-act="hwProp" data-v="none"><b>No property on the lines</b></button>
  ${!c.fullName && H.choice === 'new' ? '<div class="flag">Add the client name before creating a new customer.</div>' : ''}
  ${job.hwPending && job.hwPending.progress && job.hwPending.progress.draft ? `<div class="flag">An earlier try made draft #${esc(job.hwPending.progress.draft.number)} and did not finish. Sending the same estimate again finishes that draft instead of making another.</div>` : ''}
  <div class="bar" style="margin-top:12px"><button data-act="hwGo" ${(!c.fullName && H.choice === 'new') || H.choice == null || H.prop == null ? 'disabled' : ''}>Create draft estimate</button></div>
  <div class="mut sm">Creates a draft with options not chosen switched off. Internal notes carry quantities, hours and costs.</div>`}`;
}
// one key per version of the estimate and its customer and property choice: a retry of the same version finishes the
// draft the interrupted try made (audit 04)
// a key for one version of the estimate: its lines, words, terms and amounts, the customer's details and the customer and
// property chosen. A retry of the same version finishes the draft the interrupted try made; changing anything that is
// sent, the customer or the address included, is a new version (repair register 07).
function payKey(jf) { const e = jf.estimate, c = jf.customer || {}; return sigOf([e.title, e.notes, e.terms, e.internalNotes, e.totals, e.lines.map(l => [l.name, l.description, l.price, l.quantity, l.include, l.budgetedHours, l.itemId, l.taxPercent1]), [c.fullName, c.email, c.phone, c.address]]); }
const SENDING = new Set();
// a transfer belongs to the estimate and panel it started from: switching estimates, closing the panel or deleting the
// estimate while it runs never moves its result onto anything else (repair register 04)
async function hwGo() {
  const H = HWS; if (!H || H.busy || H.res?.ok) return;
  const J = jobs.find(x => x.id === H.jobId);
  if (!J) { toast('That estimate is no longer on the tablet'); return; }
  if (H.choice == null) { toast('Pick the customer for this estimate'); return; }
  if (H.prop == null) { toast('Pick the property for this estimate'); return; }
  if (SENDING.has(J.id)) return;
  H.log = [];
  // what an earlier, interrupted try already made. The customer and property it created are this estimate's from then on,
  // whatever the panel now preselects (a new customer made by the first try is found by the search on the next). A draft
  // or an unknown draft outcome belongs to the version it was made for: another version waits for a deliberate new revision.
  const key = payKey(H.jf), prev = J.hwPending ? JSON.parse(JSON.stringify(J.hwPending.progress || {})) : {};
  const draftOpen = prev.draft || (prev.pending && prev.pending.step === 'draft');
  if (J.hwPending && J.hwPending.key !== key && draftOpen) {
    H.res = { ok: false, hold: true, code: 'closed', message: `An earlier transfer${prev.draft ? ' to draft #' + prev.draft.number : ''} used a different version of this estimate. Check Homeworks for an existing draft before starting a new revision.` }; hwShow(H); return;
  }
  let cust = H.choice, prop = H.prop;
  // The tablet customer fields and the destination chosen in the panel can differ.
  // Never redirect a pending transfer, even if a search now proposes a different match.
  const dest = prev.destination;
  if (dest && !((cust === dest.customerId || cust === prev.customerId) &&
                (prop === dest.propertyChoice || prop === prev.propertyId))) {
    H.res = { ok:false, hold:true, code:'target', message:'The previous transfer used a different customer or property. Close this panel and select the original destination to resume.' };
    hwShow(H); return;
  }
  if (prev.customerId) { if (cust !== prev.customerId) H.log.push([`Using the customer the earlier try made (#${prev.customerId}), not the one preselected`, true]); cust = prev.customerId; }
  else if (prev.pending && prev.pending.step === 'customer') cust = 'new';
  if (prev.propertyId) prop = prev.propertyId; else if (prev.pending && prev.pending.step === 'property') prop = 'new';
  if (J.hwPending && J.hwPending.key !== key) { delete prev.draft; if (prev.pending && prev.pending.step === 'draft') delete prev.pending; }
  SENDING.add(J.id);
  H.busy = true; H.res = null; hwShow(H);
  const started = H.started;
  H.jf.progress = prev;
  let res;
  try { res = await OCHW.upload(H.jf, cust, prop, (m, w) => { H.log.push([m, w]); hwShow(H); }, async P => { if (DELETED.has(J.id)) return false; J.hwPending = { key, progress: JSON.parse(JSON.stringify(P)), at: new Date().toISOString() }; return await persist(J); }); }
  finally { SENDING.delete(J.id); H.busy = false; }
  H.res = res;
  if (!DELETED.has(J.id)) {
    const at = new Date().toISOString();
    if (res.ok) {
      // created, then checked or not. Sending it to the client and the client accepting happen in Homeworks, later.
      J.hw = { id: res.id, number: res.number, at, complete: true, verified: !!res.verified, problems: res.problems || [] };
      // Keep the current local scope if the estimate was edited during transfer.
      if (res.verified && J.updated === started) linkVerifiedDraft(J, res);
      J.status = res.verified ? 'verified' : 'drafted';
      if (res.verified) {
        delete J.hwPending;
        J.issued = { at, number: res.number, until: new Date(Date.now() + (M.valid_days || 30) * 864e5).toISOString(), tot: H.tot, estimate: JSON.parse(JSON.stringify(H.jf.estimate)), customer: JSON.parse(JSON.stringify(H.jf.customer)), key };
        delete J.revising; if (J.updated !== started) J.revising = J.updated; // edited while it was sending: those edits are a revision
      }
      await persist(J);
    } else if (res.partial || res.draft) { const d = res.partial || res.draft; J.hw = { id: d.id, number: d.number, at, complete: false }; await persist(J); }
  }
  hwShow(H);
}
let JOBQ = '', DESIGN_IMPORTING = false, DESIGN_IMPORT_MESSAGE = '';
function designImportMessage(msg) { DESIGN_IMPORT_MESSAGE = msg; const el = $('#designImportStatus'); if(el){el.textContent=msg;el.hidden=!msg;} }
function vJobs() {
  const list = jobs.slice().sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  return `<h1>Estimates</h1><div data-book-status>${priceStatus()}</div>
  ${jobs.length&&!(Date.now()-Date.parse(ls.get('oce-lastbackup',''))<604800000)?'<div class="flag">Save a backup of estimates and photos from this tablet. Keep it private.</div>':''}
  <div class="bar" style="margin-bottom:12px"><button data-act="newJob">New estimate</button><span class="btn o file">Import design measurements<input type="file" accept="application/json,.json" id="designIn" ${DESIGN_IMPORTING?'disabled':''}></span><button class="o" data-act="demoJob">Try a demo estimate</button>${jobs.length ? '<button class="o" data-act="jcOpen">Clean up</button>' : ''}</div>
  <p id="designImportStatus" role="status" class="mut" ${DESIGN_IMPORT_MESSAGE?'':'hidden'}>${esc(DESIGN_IMPORT_MESSAGE)}</p>
  ${list.length > 6 ? `<input type="search" id="jobFind" placeholder="Find a client or address" value="${esc(JOBQ)}" style="margin-bottom:10px">` : ''}
  <div class="card">${list.length ? list.filter(j => !JOBQ || (h => JOBQ.toLowerCase().split(/[\s,]+/).filter(Boolean).every(w => h.includes(w)))([j.client.name, j.prop.street, j.prop.unit, j.prop.city, j.prop.zip, j.designImport?.source?.name].filter(Boolean).join(' ').toLowerCase())).map(j => {
    let t; try { t = TOT(j); } catch (err) { t = { total: 0 }; } // a damaged estimate still lists and opens for repair
    return `<div class="it"><div class="n"><b>${esc(j.client.name || 'Unnamed client')}</b><div class="mut">${esc((j.prop.street && addrLine({ street: j.prop.street, unit: j.prop.unit }, false)) || 'No address')} · ${esc(new Date(j.updated).toLocaleDateString('en-CA'))} · ${j.areas.reduce((a, x) => a + x.items.length, 0)} items${j.designImport ? ' · <span class="tag w">design handoff</span>' : ''}${j.status === 'exported' ? ' · <span class="tag">job file saved</span>' : ''}${j.hw && j.hw.complete ? ` · <span class="tag ${j.hw.verified === false ? 'w' : ''}">draft #${esc(j.hw.number)} in Homeworks${j.hw.verified === false ? ', check it' : j.hw.verified ? ', checked' : ''}</span>` : j.hw ? ` · <span class="tag w">draft #${esc(j.hw.number)} unfinished</span>` : ''}${j.revising ? ' · <span class="tag w">revision</span>' : ''}${(n => n ? ` <span class="tag miss">${n} missing</span>` : '')((t.issues || []).filter(x => BLOCK.test(x.msg)).length)}</div></div>
      <div class="p money">${money0(t.total)}</div>${j.prop.street ? `<a class="btn s o" href="${esc(mapsUrl(j.prop))}" target="_blank" rel="noopener">Directions</a>` : ''}<button class="s o" data-act="openJob" data-id="${j.id}">Open</button><button class="s o" data-act="dupJob" data-id="${j.id}" aria-label="Duplicate">Copy</button></div>`;
  }).join('') : '<div class="mut">No estimates yet. Start one with New estimate.</div>'}</div>
  <div class="card"><h2>Backup</h2><div class="mut">Estimates live on this tablet only. Save a backup now and then (Drive, email or a computer). Restoring adds any estimates that aren't on the tablet already and keeps the ones that are.</div>
    <div class="bar"><button class="o" data-act="backup">Save backup</button><span class="btn o file">Restore backup<input type="file" accept="application/json,.json" id="restoreIn"></span></div>
    <div class="mut sm">${ls.get('oce-lastbackup', null) ? 'Last backup ' + esc(new Date(ls.get('oce-lastbackup')).toLocaleString('en-CA')) : 'No backup saved from this tablet yet.'}</div></div>
  <div class="mut sm">Saved on this tablet. Works offline. <b>App ${APP_VERSION}</b> · price data ${esc(M.version)} built ${esc(M.built_at || M.built)}${ls.get('oce-datasync', 0) ? ', checked ' + esc(new Date(ls.get('oce-datasync')).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) : ''} · Green Thumb stock ${esc(PL.stock_date)}.</div>`;
}

function vClient() {
  if (custStale(10) && window.OCHW && OCHW.status().connected) setTimeout(() => custRefresh(true), 0);
  const c = job.client, p = job.prop, sg = suggestions();
  const areaOpts = job.areas.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('') + `<option value="__new">New area…</option>`;
  return `<h1>Client and wants</h1>
  <div class="grid"><div class="card"><h2>Client</h2>
    <label>Name<input data-bind="client.name" data-live="cm" value="${esc(c.name)}" autocomplete="off"></label>
    <div id="cm">${custMatchHtml()}</div>
    <div class="row"><label>Email<input type="email" data-bind="client.email" data-live="cm" value="${esc(c.email)}"></label><label>Phone<input type="tel" data-bind="client.phone" value="${esc(c.phone)}"></label></div>
    <label>Street address<input data-bind="prop.street" data-live="cm" value="${esc(p.street)}"></label>
    <label>Unit, suite or lot <span class="mut sm">(if any)</span><input data-bind="prop.unit" data-live="cm" value="${esc(p.unit || '')}"></label>
    <div class="row">${cityField(p)}<label>Postal code<input data-bind="prop.zip" value="${esc(p.zip)}"></label></div>
    <label>Property notes (internal)<textarea data-bind="prop.notes">${esc(p.notes)}</textarea></label></div>
  <div class="card"><h2>What the client wants</h2>
    <label>In their words<textarea data-bind="wants.text" data-live="sugg" placeholder="e.g. tired of the patchy lawn, want a small patio out back and some colour by the front door. Deer come through.">${esc(job.wants.text)}</textarea></label>
    <div class="chips">${TILES.map(([t]) => `<button class="chip ${job.wants.tiles.includes(t) ? 'on' : ''}" data-act="tile" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div></div></div>
  <div class="card" id="sugg">${suggHtml(sg, areaOpts)}</div>`;
}
function suggHtml(sg, areaOpts) {
  if (!sg.length) return '<h2>Suggested services</h2><div class="mut">Type what the client wants or tap the tiles. Matching services appear here.</div>';
  return `<h2>Suggested services</h2>
  <label>Add to area<select id="sgArea">${areaOpts}</select></label>
  ${sg.map(x => `<div class="it"><div class="n"><b>${esc(targetName(x.key))}</b><div class="mut">${esc(x.why)}</div></div>${inJob(x.key) ? '<span class="tag">added</span>' : ''}<button class="s" data-act="addSug" data-k="${esc(x.key)}">Add</button></div>`).join('')}`;
}

// on site: directions, call or text, and quick notes (Dec 2026: there was no way to get directions, and the notes were at the bottom of each area)
const NOTE_CHIPS = ['Gate or side access', 'Dog in the yard', 'Park on the street', 'Heavy leaves', 'Lots of weeds', 'Overgrown shrubs', 'Moss in the lawn', 'Steep or slippery', 'Big debris pile', 'Hose tap nearby'];
const VISIT_CHIPS = ['Call before arriving', 'Wants it done soon', 'Wants spring and fall', 'Watching the budget', 'Send photos after', 'Gate code or lock box'];
// one formatter for every address people read (retest 121): street, unit, town, then postal code where the view shows it.
// Map routing keeps its own line without the unit; the job file and Homeworks keep street1 and street2 separate.
const addrLine = (p, zip = true) => [p.street, p.unit, p.city, zip && p.zip].map(x => String(x || '').trim()).filter(Boolean).join(', ');
const routeLine = p => [p.street, p.city, p.zip].filter(Boolean).join(', ');
const mapsUrl = p => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(routeLine(p) + ', BC, Canada');
const phoneDigits = c => String(c.phone || c.cell || '').replace(/[^\d+]/g, '');
function noteChips(scope) {
  const list = scope === 'job' ? VISIT_CHIPS : NOTE_CHIPS, cur = String((scope === 'job' ? job.notes : (area() || {}).notes) || '').split('\n').map(x => x.trim());
  return `<div class="chips">${list.map(t => { const on = cur.includes(t); return `<button class="chip ${on ? 'on' : ''}" data-act="noteChip" data-s="${scope}" data-t="${esc(t)}" aria-pressed="${on}">${on ? '✓' : '+'} ${esc(t)}</button>`; }).join('')}</div>`;
}
function visitCard() {
  const c = job.client, p = job.prop, ph = phoneDigits(c);
  return `<div class="card visit"><h2>${esc(c.name || 'New client')}</h2>
    <div class="mut">${p.street ? esc(addrLine(p)) : 'No address yet'}${ph ? ' · ' + esc(c.phone || c.cell) : ''}</div>
    <div class="bar">${p.street ? `<a class="btn" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener">Directions</a>` : '<button class="o" data-act="go" data-v="client">Add the address</button>'}${ph ? `<a class="btn o" href="tel:${esc(ph)}">Call</a><a class="btn o" href="sms:${esc(ph)}">Text</a>` : ''}</div>
    <label style="margin-top:6px">Visit notes <span class="mut sm">(just for us)</span><textarea data-bind="notes" rows="3" placeholder="Anything about the visit or the client. Tap the microphone on the keyboard to talk instead of typing.">${esc(job.notes || '')}</textarea></label>
    ${noteChips('job')}
    <div class="bar"><span class="btn o file">Take photos<input type="file" accept="image/*" capture="environment" multiple id="photoInSite"></span></div>
    <div class="mut sm">Photos taken here go in "Whole property". Open an area to file them there instead.</div></div>`;
}
function vSite() {
  const t = TOT(job);
  return `<h1>Site walk</h1>
  ${designImportCard()}
  ${visitCard()}
  <div class="card"><h2>Areas</h2>
  ${job.areas.length ? t.areas.map(({ a, total }) => `<div class="it"><div class="n"><b>${esc(a.name)}</b><div class="mut">${a.items.length} items · ${a.photos.length} photos${factorTags(a.f)}</div></div><div class="p money">${money(total)}</div><button class="s" data-act="openArea" data-id="${a.id}">Open</button></div>`).join('') : '<div class="mut">No areas yet. Add the first area you walk.</div>'}
  <h3>Add area</h3><div class="chips">${AREA_PRESETS.map(n => `<button class="chip" data-act="addArea" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>
  <div class="row"><label>Or name it<input id="newArea" placeholder="e.g. Pool side"></label><div style="align-self:end;margin-bottom:10px"><button class="o w" data-act="addAreaNamed">Add area</button></div></div></div>
  ${logiCard(t)}
  ${totalsCard(t)}`;
}
// Keep the selected file input intact until its bytes are read; some Android/cloud file providers
// grant transient access to the selected file. FileReader is a compatibility fallback.
async function readDesignFile(file){
  if(file.size>5*1024*1024)throw Error('Design handoff exceeds 5 MB.');
  let text;try{text=await file.text();}catch(first){
    try{text=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error||first);reader.onabort=()=>reject(first);reader.readAsText(file)})}
    catch(err){throw Error('Cannot read the selected file ('+(err?.name||'file error')+'). Select a locally downloaded JSON file again.')}
  }
  if(typeof text!=='string'||!text.trim())throw Error('The selected design file is empty. Download it again.');
  try{return JSON.parse(text)}catch{throw Error('The selected file is not valid design JSON.')}
}
async function validateDesignImages(a){if(!a)return;for(let r of [a.plan,a.concept].filter(Boolean)){let img=new Image();img.src=r.data;try{await img.decode()}catch{throw Error('Proposal image could not be decoded. Export again.')}if(img.naturalWidth!==r.width||img.naturalHeight!==r.height)throw Error('Proposal image dimensions do not match the file.')}}
function planLegendHtml(rows){if(!rows?.length)return '';return '<div class="design-key"><b>Plan reference key</b><div class="design-key-grid">'+rows.map(r=>'<div class="design-key-entry"><span class="design-key-no">'+esc(r.code||'—')+'</span><div><b>'+esc(r.name)+'</b><div class="mut sm">'+esc(r.scope==='proposed'?'Proposed':r.scope==='existing'?'Retained':'Context')+' · '+esc(num(r.quantity,r.unit==='count'?0:1))+' '+esc(r.unit)+(r.material?' · '+esc(r.material):'')+'</div></div></div>').join('')+'</div><p class="mut sm">Drawing quantities for reference. Unnumbered entries could not be labelled without obscuring other features. Final priced scope is listed separately.</p></div>'}
function designArtworkHtml(j,review=false) {
  let d=j.designImport,a;try{a=OCDesignImport.artwork(d?.artwork)}catch{return review?'<div class="flag">Invalid artwork. Attach a new handoff.</div>':''}
  if(!a||(!review&&!OCDesignImport.approved(j)))return '';
  const photo=(x,label,caption)=>x?'<figure class="design-art"><img src="'+esc(x.data)+'" alt="'+esc(label)+'" width="'+x.width+'" height="'+x.height+'"><figcaption><b>'+esc(label)+'</b> · '+esc(caption)+'</figcaption>'+(x.kind==='measured-plan'?planLegendHtml(x.legend):'')+'</figure>':'';
  return '<section class="design-artwork">'+photo(a.plan,'Rendered landscape plan','Proposed and retained design · not a survey or construction drawing.')+photo(a.concept,a.concept?.kind==='ai'?'AI-generated concept vision':'Artist’s concept vision','Illustrative, not completed work or a guarantee of appearance.'+(a.concept?.caption?' '+a.concept.caption:''))+'</section>';
}
function designArtReview(j) {
  const d=j.designImport,ok=OCDesignImport.approved(j),has=!!d.artwork;
  return '<div class="card"><h2>Proposal artwork</h2>'+(has?designArtworkHtml(j,true)+'<div class="mut sm">'+(ok?'Approved for current estimate.':'Compare the rendered design with the current estimate, selected materials and retained/omitted objects. Only approve when they agree. Changes to work or choices require review again.')+'</div><div class="bar">'+(ok?'<button class="s o" data-act="designArtOff">Hide artwork from proposal</button>':'<button class="s" data-act="designArtApprove" '+(OCDesignImport.unresolved(j)?'disabled':'')+'>Approve artwork for proposal</button>')+'</div>':'<div class="mut">This import contains measurements only. Export the same saved design revision with rendered plan artwork enabled, then attach the file here. No priced items are replaced.</div>')+'<div class="bar"><span class="btn o file">Attach / replace artwork<input type="file" accept="application/json,.json" id="designArtIn"></span></div></div>';
}
function designComparison(row,it){const c=OCDesignImport.comparison(row,it);if(!c)return '';return '<div class="mut sm">Original plan: '+esc(num(c.original,2))+' '+esc(c.unit)+' · Estimator: '+(c.current===null?'not entered':esc(num(c.current,2))+' '+esc(c.unit))+(c.adjusted?' · <span class="tag w">Adjusted</span>':'')+(c.edgeInput===null?'':' · length input '+esc(num(c.edgeInput,2))+' ft (not imported)')+'</div>'}
function designImportCard() {
  const d=job.designImport;if(!d||!Array.isArray(d.rows))return '';
  const items=job.areas.flatMap(a=>a.items.map(it=>({a,it}))),pending=OCDesignImport.unresolved(job);
  const hasExtra=d.rows.some(r=>r.type==='additional'),fallback=[],alerts=[];
  for(const note of d.issues||[]){
    // Packed notes can include ordinary drawing warnings. Keep those visible.
    if(hasExtra&&/^Additional work [1-9]\d* · /.test(note)&&!note.includes(' • '))fallback.push(note);
    else alerts.push(note);
  }
  return designArtReview(job)+'<div class="card" id="designReview"><h2>Design Studio measurements</h2><div class="mut sm">Imported '+esc(d.source.name||'Landscape concept')+' · revision '+esc(d.source.revision)+' · '+d.rows.length+' review items. '+pending+' unresolved. Measurements only; confirm site conditions, service scope and material selections. Generic shapes now show type-based options from the current Master, even without a selected material. No construction layers, earthwork, depth, perimeter, plants or prices are copied to priced work automatically.</div>'+
   alerts.map(x=>'<div class="flag">'+esc(x)+'</div>').join('')+
   (fallback.length?'<details><summary>Original additional work notes</summary>'+fallback.map(x=>'<p>'+esc(x)+'</p>').join('')+'</details>':'')+
   '<details '+(pending?'open':'')+'><summary>Review imported measurements</summary>'+d.rows.map((row,i)=>{
    const linked=items.filter(x=>x.it.designSource===row.id),resolution=row.resolution,choices=OCDesignImport.candidates(row,E),done=row.type!=='additional'&&resolution?.kind==='mapped'&&linked.length===1&&linked[0].it.id===resolution.itemId||resolution?.kind==='manual'&&linked.length===0&&resolution.note?.trim().length>=8;
    return '<div class="it" style="display:block"><b>'+esc(row.name)+'</b> · '+(row.quantity===null?'Quantity unresolved ('+esc(row.unit)+')':esc(row.type==='additional'?String(row.quantity):num(row.quantity,3))+' '+esc(row.unit))+' '+(done?'<span class="tag">Reviewed</span>':'<span class="tag w">Review</span>')+'<div class="mut sm">'+esc([row.type,row.assetId,row.paletteId].filter(Boolean).join(' · '))+(row.perimeterFt!=null?' · perimeter '+num(row.perimeterFt,2)+' ft (reference only)':'')+(row.depthIn!=null?' · depth '+num(row.depthIn,2)+' in (reference only)':'')+'</div>'+(row.note?'<div class="mut sm">'+esc(row.note)+'</div>':'')+(Object.hasOwn(OCDesignImport.directFinishes,row.assetId)?'<div class="mut sm">Master reference: '+esc(OCDesignImport.directFinishes[row.assetId].materialId)+' · '+esc(OCDesignImport.directFinishes[row.assetId].name)+' · '+(choices.length?'matching current default':'manual handling required')+'</div>':'')+(OCDesignImport.finishById[row.assetId]?'<div class="mut sm">Design finish: '+esc(OCDesignImport.finishById[row.assetId].name)+' · compatible services only</div>':'')+
    (linked.length?linked.map(({a,it})=>designComparison(row,it)+'<button class="s o" data-act="fixIssue" data-a="'+esc(a.id)+'" data-i="'+esc(it.id)+'" data-t="X" data-g="">Open '+esc(itemTitle(it))+'</button>').join(' ')+(linked.length>1?'<div class="flag">Duplicate linked items. Remove extras before continuing.</div>':''):
    resolution?.kind==='manual'?'<div class="mut sm">Manual review: '+esc(resolution.note)+'</div><button class="s o" data-act="designReopen" data-i="'+i+'">Reopen review</button>':
    (row.type==='additional'?'<div class="mut sm">Additional work. Check whether it is already included. Add any missing work separately and record how you handled it.</div>':choices.length?'<label>Choose current Master service '+(!row.assetId?'(material not selected in design)':'(verify material and scope)')+'<select id="designSvc'+i+'"><option value="">Select…</option>'+choices.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+' · '+esc(s.unit||s.kind)+'</option>').join('')+'</select></label><button class="s" data-act="designMap" data-i="'+i+'">Add measured draft item</button>':'<div class="mut sm">No current compatible service reference. Use the ordinary estimator planting or custom-work workflow, then record how this row was handled. Retained objects can be marked not proposed below.</div>')+
    '<label>Manual handling / omission reason<input id="designNote'+i+'" maxlength="350" placeholder="e.g. Added in planting schedule; or not in scope"></label><button class="s o" data-act="designManual" data-i="'+i+'">Record manual handling</button> <button class="s o" data-act="designRetain" data-i="'+i+'">'+(row.type==='additional'?'Exclude from this estimate':'Retain / not proposed')+'</button>')+'</div>'
   }).join('')+'</details><p class="mut sm">All rows must be reviewed before presenting or transferring. Confirm all normal estimator measurements and options. Imported exclusions and removals are not priced; add separately where needed. Separate material assembly quantities must not be added to the same service allowance twice.</p></div>';
}
function logiCard(t) {
  const lg = t.logi || [];
  return `<div class="card"><h2>Delivery, disposal and travel</h2><div class="mut sm">Worked out from the options picked. Delivery and dump fees at cost, dump runs at the labour rate, the mini excavator when digging by machine, travel from the master's community table.</div>
  <label style="margin-top:8px">Supplier delivery zone</label><div class="seg">${[1, 2, 3].map(z => `<button class="${zoneFor(job) === z ? 'on' : ''}" data-act="set" data-k="zone" data-v="${z}">Zone ${z}${z === 3 ? ' (hourly)' : ''}</button>`).join('')}</div>
  <table class="tbl" style="margin-top:8px"><tbody>${lg.map(x => `<tr><td><input type="checkbox" data-lgon="${x.key}" ${x.on ? 'checked' : ''}></td><td>${esc(x.label)}<div class="mut sm">${esc(x.why)} · ${money(x.unitPrice)}/${esc(x.unit)}</div>${x.feeAsk ? `<label class="sm" style="margin-top:4px">Fee per appointment<input class="qty" type="number" step="any" min="0" inputmode="decimal" data-lgfee="travel" value="${esc(((job.logi || {}).travel || {}).fee ?? '')}" placeholder="$"></label>` : ''}</td><td class="num"><input class="qty" type="number" step="any" min="0" inputmode="decimal" data-lgq="${x.key}" value="${x.auto ? '' : esc(x.q)}" placeholder="${esc(num(x.q, 2))}"></td><td class="num">${x.on ? money(x.sell) : ''}</td></tr>`).join('')}</tbody></table>
  <div class="kv b"><span>Delivery, disposal and travel</span><span class="money">${money(t.logiSum || 0)}</span></div></div>`;
}
function factorTags(f) { const out = []; for (const k in f) if (M.factors[k][f[k]] !== 1) out.push(`<span class="tag w">${esc(f[k])}</span>`); return out.length ? ' · ' + out.join('') : ''; }
function totalsCard(t) {
  const sent = job.issued;
  return `<div class="card"><h2>Estimate total (current picks)</h2>
  ${t.frozen ? `<div class="ok-banner" style="display:block">Draft${sent.number ? ' #' + esc(sent.number) : ''} is in Homeworks (made ${esc(new Date(sent.at).toLocaleDateString('en-CA'))}${job.hw && job.hw.verified ? ', checked' : ''}). Prices here are held at that draft. It reaches the client only when you send it from Homeworks.${t.live && Math.abs(t.live.total - t.total) > 0.005 ? ` Today's prices would give ${money(t.live.total)}. Edit the estimate to start a revision.` : ''}</div>` : sent && job.revising ? `<div class="flag">Revision of draft${sent.number ? ' #' + esc(sent.number) : ''} (${money(sent.tot.total)}). Make a new draft for Homeworks when it is ready.</div>` : ''}
  ${(t.issues || []).some(x => BLOCK.test(x.msg)) ? `<div class="flag">Missing before this can be sent. Tap to fix.</div>${issuesHtml(t)}` : ''}
  ${t.winter ? `<div class="kv"><span>Winter rate (${Math.round(WINTER_PCT * 100)}% off)</span><span class="money">${money(t.winter)}</span></div>` : ''}
  ${t.plan ? `<div class="kv"><span>${t.plan > 0 ? 'Design and detailed proposal' : 'Plan fee credit'}</span><span class="money">${money(t.plan)}</span></div>` : ''}
  <div class="kv"><span>Subtotal</span><span class="money">${money(t.sub)}</span></div>
  ${t.visit > 0 ? `<div class="mut sm">Includes ${money(t.visit)} of regular visits, charged per visit${t.once > 0 ? '. The minimum applies to the one-time work only' : ''}.</div>` : ''}
  ${t.top ? `<div class="kv"><span>${t.floorSvc ? 'Minimum for a visit with ' + esc(((E.S[t.floorSvc] || {}).name || 'this service').toLowerCase()) : 'Job minimum top-up'}</span><span class="money">${money(t.top)}</span></div>` : ''}
  <div class="kv"><span>GST</span><span class="money">${money(t.gst)}</span></div>
  <div class="kv b"><span>Total</span><span class="money">${money(t.total)}</span></div>
  ${t.tm ? `<div class="kv"><span>T&amp;M deposit (50%)</span><span class="money">${money(t.deposit)}</span></div>` : ''}
  <div class="mut sm" style="margin-top:8px">Internal: ${num(t.ph, 1)} person-hours · ${num(t.crewDays, 1)} crew days at ${job.settings.crew} people · L${job.settings.level}</div>
  ${(() => { const c = confidence(job); if (!c.hours) return ''; const pc = Math.round(c.score * 100); return `<button class="confbtn" data-act="go" data-v="conf"><span class="cf-l">Pricing confidence</span><span class="meter"><span style="width:${pc}%" class="${pc >= 95 ? 'g' : pc >= 85 ? 'y' : 'r'}"></span></span><b>${pc}%</b><span class="cf-n">${c.open ? c.open + ' to check' : 'All checked'}</span></button>`; })()}</div>`;
}

function vArea() {
  const a = area(); if (!a) { view = 'site'; return vSite(); }
  const o = opts(a);
  const seg = (k, vals) => `<div class="seg">${Object.keys(M.factors[k]).map(v => `<button class="${a.f[k] === v ? 'on' : ''}" data-act="factor" data-k="${k}" data-v="${v}">${esc(v)}${M.factors[k][v] !== 1 ? ` ×${M.factors[k][v]}` : ''}</button>`).join('')}</div>`;
  return `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="site">← All areas</button></div>
  <h1>${esc(a.name)}</h1>
  <div class="card"><h2>Photos and notes</h2>
    <div class="photos" id="ph">${a.photos.map(id => `<div><img data-photo="${esc(id)}" alt="Site photo" data-act="markup" data-id="${esc(id)}" style="cursor:pointer"><button class="d" data-act="delPhoto" data-id="${esc(id)}" aria-label="Remove photo">×</button>${(a.hidePhotos || []).includes(id) ? '<span class="tag w" style="position:absolute;left:4px;bottom:4px">hidden</span>' : ''}</div>`).join('')}</div>
    ${a.photos.length ? '<div class="mut sm">Tap a photo to mark it up or hide it from the client view.</div>' : ''}
    <div class="bar"><span class="btn file">Take or add photos<input type="file" accept="image/*" capture="environment" multiple id="photoIn"></span></div>
    <label style="margin-top:12px">Notes <span class="mut sm">(just for us, never shown to the client)</span><textarea data-bind-area="notes" rows="3" placeholder="What you see here. Tap the microphone on the keyboard to talk instead of typing.">${esc(a.notes || '')}</textarea></label>
    ${noteChips('area')}
    <div class="mut sm">Photos are saved on this tablet and in the job file.</div></div>
  <div class="card"><h2>Work in this area</h2>
    ${a.items.length ? a.items.map(it => {
      const ts = E.itemTiers(it), ch = E.chosenTier(it);
      const r = E.priceItem(it, ch, o, PIDX);
      return `<div class="it"><div class="n"><b>${esc(itemTitle(it))}</b><div class="mut">${ts.length > 1 ? ts.map(t => `<span class="tag ${t}">${t === ch ? '● ' : ''}${TN[t]}</span>`).join('') : ''}${r.tm ? '<span class="tag w">T&amp;M</span>' : ''}${r.assess ? '<span class="tag w">assessment</span>' : ''}${(m => { const lab = k => FIELD_LABEL[k].replace(/ \(.*\)/, '').toLowerCase(), miss = m.filter(k => !(+(it.m || {})[k] > 0)), big = m.filter(k => +(it.m || {})[k] > 0); return (miss.length ? `<span class="tag miss">Missing ${esc(miss.map(lab).join(', '))}</span>` : '') + (big.length ? `<span class="tag miss">Check ${esc(big.map(lab).join(', '))}</span>` : ''); })([...new Set(ts.flatMap(x => needFields(it, x)))])}${r.flags.filter(f => !BLOCK.test(f) && !/assessment/.test(f)).length ? `<span class="tag w">note</span>` : ''}</div></div><div class="p money">${money(r.sell)}</div><button class="s" data-act="openItem" data-id="${it.id}">Edit</button></div>`;
    }).join('') : '<div class="mut">Nothing yet. Add work below or from the client suggestions.</div>'}
    <div class="bar"><button data-act="addWork">Add work</button><button class="o" data-act="addPlanting">Add planting</button></div>
    ${(() => { const ad = []; a.items.forEach(it => addonsFor(a, it).forEach(x => { if (!ad.some(y => y.k === x.k)) ad.push(x); })); return ad.length ? `<h3>Often added</h3><div class="chips">${ad.slice(0, 8).map(x => `<button class="chip" data-act="cvAdd" data-a="${a.id}" data-k="${esc(x.k)}">+ ${esc(x.name)}${x.price ? ' · ' + money0(x.price) : ''}</button>`).join('')}</div>` : ''; })()}</div>
  <div class="card"><h2>Site conditions</h2><div class="mut sm" style="margin-bottom:8px">These scale labour on the tasks they affect.</div>
    <label>Green waste to haul from this area (yd³)<input type="number" step="any" min="0" inputmode="decimal" data-bind-area="green" value="${esc(a.green ?? '')}" placeholder="0"><span class="mut sm">Piles, limbs and brush you can see. A pickup box is about 2 yd³; a trailer load to the dump is about 5. Adds to the dump fee and dump runs.</span></label>
    <label>Condition</label>${seg('condition')}<label style="margin-top:10px">Ground</label>${seg('ground')}<label style="margin-top:10px">Slope</label>${seg('slope')}<label style="margin-top:10px">Wetness</label>${seg('wetness')}<label style="margin-top:10px">Machine access</label>${seg('access')}</div>
  <div class="card"><h2>For the client</h2><label>What we noticed <span class="mut sm">(the client sees this under "Your property")</span><textarea data-bind-area="seen" placeholder="e.g. Water pools by the back steps after rain; the cedar hedge is shading the lawn.">${esc(a.seen || '')}</textarea></label>
    <div class="bar"><button class="s o" data-act="renameArea">Rename</button><button class="s d" data-act="delArea">Delete area</button></div></div>`;
}

function defHoursOf(it) { const sid = E.itemTiers(it).flatMap(t => tierSvcs(it, t))[0], s = E.S[sid]; return s && s.kind === 'hours' && !(s.tasks || []).length && s.min > 0 ? String(s.min / M.rates.Standard) : ''; }
function measCard(it, fields, nf) {
  if (!fields.length) return '';
  return `<div class="card${nf.length ? ' needcard' : ''}" id="measCard"><h2>Measurements</h2><div class="row">${fields.map(k => `<label class="${nf.includes(k) ? 'needl' : ''}">${FIELD_LABEL[k]}${nf.includes(k) ? ` <span class="req">${+it.m[k] > 0 ? 'too big?' : 'needed'}</span>` : ''}<input class="${nf.includes(k) ? 'need' : ''}" type="number" inputmode="${['zones', 'count', 'visits'].includes(k) ? 'numeric' : 'decimal'}" step="${['zones', 'count', 'visits'].includes(k) ? '1' : 'any'}" min="0" data-m="${k}" value="${esc(it.m[k] ?? '')}" placeholder="${k === 'exc' ? '4' : k === 'depth' ? '3' : k === 'hours' ? defHoursOf(it) : ''}"></label>`).join('')}</div><div class="bar" style="margin-top:0"><button class="s o" data-act="measure">Measure shapes</button><button class="s o" data-act="mapMeasure">Measure on map</button></div><div class="mut sm">Shared by every option on this item.</div></div>`;
}
const backBar = a => `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="area">← ${esc(a.name)}</button>${RET ? `<button class="s" data-act="go" data-v="${RET}">← Back to ${RET === 'send' ? 'Review and send' : RET === 'present' ? 'the proposal' : RET === 'conf' ? 'confidence' : 'the list'}</button>` : ''}</div>`; // area link, plus a way back to wherever the item was opened from
// the same layer twice on one bed (audit 02): say which, and offer the two ways out
function overlapCard(it) {
  const ov = (TOT(job).issues || []).filter(x => x.iid === it.id && /^Overlap:/.test(x.msg));
  if (!ov.length && !it.sep) return '';
  if (!ov.length) return `<div class="mut sm" style="margin:-4px 0 10px">Marked as a different bed from the other soil or mulch work in this area. <button class="lnk" data-act="sepOff">Undo</button></div>`;
  const pl = (area() || { items: [] }).items.find(x => x !== it && x.kind === 'planting' && x.finish !== false && x.lv === 2);
  return `<div class="flag big">${ov.map(x => esc(x.msg.replace(/^Overlap: /, ''))).join('<br>')}<div class="bar" style="margin-top:8px"><button class="s" data-act="sepOn">${ov.some(x => /care plan|Irrigation/i.test(x.msg)) ? 'Extra visit or another system: keep both' : 'Different bed: keep both'}</button>${pl ? `<button class="s o" data-act="finOff" data-i="${pl.id}">Take the finish off the planting</button>` : ''}</div></div>`;
}
function vItem() {
  const a = area(), it = itemOf(); if (!it) { view = 'area'; return vArea(); }
  if (it.kind === 'planting') return it.hedge ? vHedge(a, it) : vPlanting(a, it);
  const ts = E.itemTiers(it);
  if (!ts.includes(tierTab)) tierTab = E.chosenTier(it);
  const o = opts(a), r = E.priceItem(it, tierTab, o, PIDX);
  const fields = fieldsFor(it), nf = needFields(it, tierTab);
  const other = ts.filter(x => x !== tierTab).map(x => [x, needFields(it, x)]).filter(x => x[1].length);
  const sAssess = tierSvcs(it, tierTab).map(s => E.S[s]).find(s => s && s.kind === 'assess');
  return `${backBar(a)}
  <h1>${esc(itemTitle(it))}</h1>
  ${it.svc === CUSTOM_ID ? `<div class="card"><label>What is the work? <span class="mut sm">(the line name on the estimate)</span><input data-bind-item="label" value="${esc(it.label || '')}" placeholder="e.g. Cut up and haul soaked stumps"></label><div class="mut sm">Enter person-hours below: 2 people for 3 hours is 6. Tick Time and materials to bill actual hours instead of a fixed price.</div></div>` : ''}
  <div class="pricebar sticky"><div><div class="mut">${ts.length > 1 ? TN[tierTab] + ' · ' : ''}${esc(tierWhat(it, tierTab) || '')}</div><b class="money">${money(r.sell)}</b> <span class="mut">before GST</span></div><div class="mut">${r.recurring ? 'per visit · ' : ''}${num(r.ph, 2)} person-hours · labour ${money(r.lab)} · materials ${money(r.mat)}</div></div>
  ${ts.length > 1 ? `<div class="tabs">${ts.map(t => `<button class="${t} ${t === tierTab ? 'on' : ''}" data-act="tier" data-t="${t}">${TN[t]}${it.pick === t ? ' ✓' : ''}</button>`).join('')}</div>
   <div class="bar" style="margin:-4px 0 12px">${it.pick === tierTab ? `<span class="ok" style="margin:0">Client's pick</span>` : `<button class="s o" data-act="pickTier" data-t="${tierTab}">Set ${TN[tierTab]} as the pick</button>`}</div>` : ''}
  ${nf.length ? (() => { const miss = nf.filter(k => !(+it.m[k] > 0)), big = nf.filter(k => +it.m[k] > 0); return `<div class="flag big ed-flag">${miss.length ? `Missing: ${miss.map(k => esc(FIELD_LABEL[k])).join(', ')}. ` : ''}${big.length ? `Looks too big: ${big.map(k => esc(FIELD_LABEL[k]) + ' ' + esc(it.m[k])).join(', ')}. ` : ''}Fix the highlighted ${nf.length > 1 ? 'boxes' : 'box'} under Measurements.</div>`; })() : ''}
  ${other.length ? `<div class="flag">${other.map(([x, f]) => `<button class="s o" data-act="tier" data-t="${x}">${TN[x]}</button> also needs ${f.map(k => esc(FIELD_LABEL[k])).join(', ')}`).join('<br>')}</div>` : ''}
  ${r.flags.filter(f => !/Measurement missing|Enter hours|No labour/.test(f) || !nf.length).length ? `<div class="flag">${r.flags.filter(f => !/Measurement missing|Enter hours|No labour/.test(f) || !nf.length).map(esc).join('<br>')}</div>` : ''}
  ${overlapCard(it)}
  <div class="ed-grid"><div class="ed-col">
  ${nf.length ? measCard(it, fields, nf) : ''}
  ${questionsCard(it)}
  ${!nf.length ? measCard(it, fields, nf) : ''}
  ${sAssess ? `<div class="card"><h2>${TN[tierTab] || ''} custom work</h2><div class="seg"><button class="${it.mode !== 'custom' ? 'on' : ''}" data-act="mode" data-v="assess">Assessment (${assessPrice(sAssess)})</button>${sAssess.custom_on ? `<button class="${it.mode === 'custom' ? 'on' : ''}" data-act="mode" data-v="custom">Custom fixed price</button>` : ''}</div>
    <div class="mut sm" style="margin-top:6px">${it.mode === 'custom' ? 'Priced from the tasks below at the Specialty rate, plus custom materials.' : `Shows the client a ${assessPrice(sAssess)} on-site assessment. Firm price follows the assessment.`}</div></div>` : ''}
  </div><div class="ed-col">
  ${choicesHtml(a, it, tierTab, 'sel') ? `<div class="card"><h2>Client choices${ts.length > 1 ? ' for ' + TN[tierTab] : ''}</h2><div class="mut sm" style="margin-bottom:6px">Picks marked "costs more" change the price; herringbone adds laying time. Shown in the proposal and sent to Homeworks.</div>${choicesHtml(a, it, tierTab, 'sel')}</div>` : ''}
  ${r.parts.map(p => partHtml(it, p)).join('')}
  <div class="card"><h2>Extras on this item</h2>
    ${(it.extra || []).map((x, i) => `<div class="it"><div class="n">${esc(extraName(x))}<div class="mut">${esc(x.t === 'custom' ? 'Custom · cost ' + money(x.cost) + ' · markup ' + Math.round((x.markup ?? 0.25) * 100) + '%' : x.t === 'rent' ? 'Rental' : 'Material')}</div></div>${E.itemTiers(it).length > 1 ? `<select data-xt="${i}" style="width:auto;margin:0">${['all', ...E.itemTiers(it)].map(t => `<option value="${t}" ${(x.tier || 'all') === t ? 'selected' : ''}>${t === 'all' ? 'All options' : TN[t] + ' only'}</option>`).join('')}</select>` : ''}<input class="qty" type="number" step="any" min="0" inputmode="decimal" data-xq="${i}" value="${esc(x.q)}"><button class="s d" data-act="delExtra" data-i="${i}" aria-label="Remove">×</button></div>`).join('') || '<div class="mut">Disposal, rentals, extra materials or anything custom.</div>'}
    <div class="bar"><button class="s o" data-act="addExtra">Add material or rental</button><button class="s o" data-act="addCustom">Add custom material</button></div></div>
  <div class="card"><h2>Pricing method</h2>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px"><input type="checkbox" data-act="tm" ${(it.tm != null ? it.tm : tierSvcs(it, tierTab).some(id => (E.S[id] || {}).tm)) ? 'checked' : ''}> Time and materials (billed hourly at ${money((tierSvcs(it, tierTab).map(id => (E.S[id] || {}).tm_rate).find(Boolean)) || M.tm_rate)}/h, ${Math.round(M.tm_deposit * 100)}% deposit)</label>
    <label style="margin-top:10px">Item notes (internal)<textarea data-bind-item="note">${esc(it.note || '')}</textarea></label>
    <div class="bar"><button class="s o" data-act="moveItem">Move to another area</button><button class="s d" data-act="delItem">Remove item</button></div></div></div></div>`;
}
function questionsCard(it) {
  const gs = OCQ.groupsFor(it, E); if (!gs.length) return '';
  const qa = it.qa || {};
  const nums = [], rest = [];
  const ar = job.areas.find(a => a.items.includes(it)), ts0 = E.itemTiers(it), tq = ts0.includes(tierTab) ? tierTab : E.chosenTier(it);
  const dig = ar ? (E.priceItem(it, tq, opts(ar), PIDX).parts || []).map(p => p.dig).find(Boolean) : null;
  const digSvc = tierSvcs(it, tq).map(x => E.S[x]).find(x => x && (x.tasks || []).some(t => t === 'PATIO-EXC' || t.startsWith('EXC-')));
  gs.forEach(({ g, qs }) => qs.forEach(q => {
    const k = g + '.' + q.id, v = qa[k] != null ? qa[k] : q.sets && ar && ar.f && ar.f[q.sets] ? ar.f[q.sets] : q.def;
    if (q.type === 'num') nums.push(`<label>${esc(q.label)}<input type="number" step="any" min="0" inputmode="decimal" data-qa="${k}" value="${esc(qa[k] ?? '')}" placeholder="${esc(q.m === 'exc' && digSvc ? E.digDepth(digSvc, {}) : (q.defBy && it.kind === 'svc' && q.defBy[it.svc] != null ? q.defBy[it.svc] : q.def))}">${q.help ? `<span class="mut sm">${esc(q.help)}</span>` : ''}</label>`);
    else if (q.type === 'text') rest.push(`<label>${esc(q.label)}<textarea data-qa="${k}">${esc(qa[k] || '')}</textarea></label>`);
    else rest.push(`<label>${esc(q.label)}</label><div class="seg" style="margin-bottom:${q.help ? 4 : 12}px">${q.opts.map(o => `<button class="${String(v) === o[0] ? 'on' : ''}" data-act="qa" data-k="${k}" data-v="${esc(o[0])}">${esc(o[1])}${q.item === 'dig' && o[0] === 'auto' && dig ? ` (${dig.auto === 'machine' ? 'excavator' : 'by hand'})` : ''}</button>`).join('')}</div>${q.help ? `<div class="mut sm" style="margin-bottom:12px">${esc(q.help)}${q.item === 'dig' && dig ? ` This dig: ${num(dig.vol, 1)} yd³.` : ''}</div>` : ''}`);
  }));
  return `<div class="card"><h2>Site questions</h2><div class="mut sm" style="margin-bottom:8px">Each answer adjusts labour, materials or measurements for every option.</div>${nums.length ? `<div class="row">${nums.join('')}</div>` : ''}${rest.join('')}</div>`;
}
function extraName(x) { if (x.t === 'mat') return (E.MAT[x.id] || {}).name || x.id; if (x.t === 'rent') return (E.REN[x.id] || {}).name || x.id; return x.name || 'Custom material'; }
function partHtml(it, p) {
  const s = E.S[p.sid]; if (!s) return '';
  const stale = (p.rateReview?.stale || p.tasks?.some(x=>x.stale));
  const staleHtml = stale ? `<div class="flag">A labour adjustment for this option needs review. <button class="s o" data-act="rateResetOption" data-sid="${p.sid}">Reset stale adjustments to Master</button></div>` : '';
  if (p.mode === 'assess') return `<div class="card"><h2>${esc(s.name)}</h2><div class="mut">${esc(s.lead || '')}</div></div>`;
  const cfg = (it.cfg[p.sid] = it.cfg[p.sid] || { tasks: {}, slots: {} });
  let tasksHtml = '';
  if (s.kind !== 'unit') {
    const onList = (p.mode === 'custom' ? s.custom_on : s.on) || [];
    tasksHtml = s.tasks.length ? `<h3>Tasks</h3><table class="tbl"><thead><tr><th></th><th>Task</th><th class="num">Qty</th><th class="num">Hours</th></tr></thead><tbody>${s.tasks.map(tid => {
      const tk = E.T[tid]; if (!tk) return '';
      const st = cfg.tasks[tid] || {}; const on = p.on ? p.on.includes(tid) : (st.on != null ? st.on : onList.includes(tid));
      const row = p.tasks.find(x => (x.row || x.id) === tid);
      return `<tr><td><input type="checkbox" data-task="${p.sid}|${tid}" ${on ? 'checked' : ''}></td><td>${esc(row ? row.name : tk.name)}<div class="mut sm">${esc(row ? row.unit : tk.unit)}${row && row.factor !== 1 ? ' · ×' + num(row.factor, 2) : ''}</div></td><td class="num"><input class="qty" type="number" step="any" min="0" inputmode="decimal" data-tq="${p.sid}|${tid}" value="${esc(st.q ?? '')}" placeholder="${row ? esc(num(row.q, 2)) : ''}" ${on ? '' : 'disabled'}></td><td class="num">${row ? num(row.effectiveH ?? row.h, 2) : ''}</td></tr>`;
    }).join('')}</tbody></table>` : '';
  } else {
    tasksHtml = `<div class="mut sm">Priced by ${esc(s.unit)} on the service matrix${p.factor && p.factor !== 1 ? `, site factor ×${num(p.factor, 2)}` : ''}. ${num(p.ph, 2)} budgeted hours.</div>`;
  }
  const slotsHtml = (s.slots || []).length ? `<h3>Materials</h3><table class="tbl"><thead><tr><th></th><th>Material</th><th class="num">Qty</th><th class="num">Sell</th></tr></thead><tbody>${s.slots.map(sl => {
    const st = Object.assign({ on: sl.on, mid: sl.def }, cfg.slots[sl.slot] || {});
    const row = p.mats.find(x => x.slot === sl.slot);
    const mt = E.MAT[st.mid] || {};
    return `<tr><td><input type="checkbox" data-slot="${p.sid}|${esc(sl.slot)}" ${st.on ? 'checked' : ''}></td><td><div class="mut sm">${esc(sl.label)}${sl.role === 'optional' ? ' (optional)' : ''}</div>
      ${sl.opts.length > 1 ? `<select data-smid="${p.sid}|${esc(sl.slot)}">${sl.opts.map(id => `<option value="${esc(id)}" ${id === st.mid ? 'selected' : ''}>${esc((E.MAT[id] || {}).name || id)}</option>`).join('')}</select>` : `<div>${esc(mt.name || '')}</div>`}
      ${st.on && mt.unit === 'yd³' ? `<label class="sm" style="margin:6px 0 0">Depth (in)<input type="number" step="any" min="0" inputmode="decimal" data-sdepth="${p.sid}|${esc(sl.slot)}" value="${esc(st.depth ?? '')}" placeholder="${esc(sl.depth || 3)}"></label>` : ''}</td>
      <td class="num"><input class="qty" type="number" step="any" min="0" inputmode="decimal" data-sq="${p.sid}|${esc(sl.slot)}" value="${esc(st.q ?? '')}" placeholder="${row ? esc(num(row.q, 2)) : ''}" ${st.on ? '' : 'disabled'}><div class="mut sm">${row ? 'order ' + esc(num(row.ord, 2)) + ' ' + esc(row.unit) : esc(mt.unit || '')}</div></td>
      <td class="num">${row ? (row.flag ? '<span class="tag w">no price</span>' : money(row.sell)) : ''}</td></tr>`;
  }).join('')}</tbody></table>` : '';
  const rec = s.record || [], chk = (it.chk = it.chk || {})[p.sid] || [];
  const recHtml = rec.length ? `<h3>Record on site</h3><div class="chips">${rec.map((x, i) => `<button class="chip ${chk.includes(i) ? 'on' : ''}" data-act="chk" data-sid="${p.sid}" data-i="${i}">${chk.includes(i) ? '✓ ' : ''}${esc(x)}</button>`).join('')}</div>` : '';
  return `<div class="card"><h2>${esc(s.name)} <span class="mut money">${money(p.sell)}</span></h2>${staleHtml}${recHtml}${p.cal ? `<div class="ok sm">Calibrated ×${num(p.cal, 2)} from ${CAL.factors[p.sid] ? CAL.factors[p.sid].n : '?'} real jobs</div>` : ''}${tasksHtml}${slotsHtml}</div>`;
}

// ---------- planting ----------
// Plant photos, theme pictures and "this or that" pairs come from data/plantpics.json (photos: Green Thumb contractor kit).
let PP = { pics: {}, themes: {}, pairs: [] };
const ppImg = (src, cls) => src ? `<img class="${cls || ''}" src="${esc(src)}" alt="" loading="lazy">` : '';
// Credits for photos that are neither Green Thumb's nor our own (data/plantpics.json "credits"). Kept off the client screens at Dave's request;
// the list lives in Settings and in plants/CREDITS.md, because seven of the photos are licensed on condition of credit.
function photoCredits(imgs) {
  const C = PP.credits || {}, seen = new Set(), ls = (imgs || []).filter(x => C[x] && !seen.has(x) && seen.add(x));
  const lk = (u, t) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t);
  return ls.length ? `<details class="pcred"><summary>Show the list</summary><ul>${ls.map(x => { const c = C[x]; return `<li>${esc(c.n)}${c.tag ? ' (' + esc(c.tag.toLowerCase()) + ')' : ''}: ${lk(c.src, c.t)} by ${esc(c.by)}, via ${esc(c.via)}. ${lk(c.licUrl, c.lic)}. ${esc(c.ch)}.</li>`; }).join('')}</ul></details>` : '';
}
function ttQty(it, g, o) { const len = +((it.ttl || {})[g.id]) || 0; return g.hedge ? (len > 0 ? Math.max(2, Math.ceil(len / (o.spacing || 3)) + 1) : 1) : (g.qty || 1); }
function ttGroup(it, g) {
  const cur = (it.tt || {})[g.id];
  return `<h3>${esc(g.label)}</h3>${g.hedge ? `<label>Hedge length (ft)<input type="number" inputmode="decimal" data-ttl="${esc(g.id)}" value="${esc((it.ttl || {})[g.id] || '')}"></label>` : ''}
    <div class="ttgrid">${g.options.map(o => `<button class="ttcard ${cur === o.id ? 'on' : ''}" data-act="ttPick" data-g="${esc(g.id)}" data-o="${esc(o.id)}" aria-pressed="${cur === o.id}">${ppImg(o.img)}<b>${cur === o.id ? '✓ ' : ''}${esc(o.name)}</b><ul>${o.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>${(PIDX.byVar[o.variety] || []).length ? '' : '<span class="mut sm">Not on the stock list: you enter the price</span>'}</button>`).join('')}</div>`;
}
function plantBriefHtml(it) {
  const b = plantBrief(it);
  return b.hedge || b.theme || b.site.length ? `<div class="pbrief">${b.hedge ? `<div><b>Hedge:</b> ${esc(b.hedge)}</div>` : ''}${b.theme ? `<div><b>Garden style:</b> ${esc(b.theme)}</div>` : ''}${b.site.length ? `<div><b>Chosen for:</b> ${esc(b.site.join(', '))}</div>` : ''}</div>` : '';
}
function plantStrip(it) {
  const seen = new Set(), ps = [];
  (it.plants || []).filter(plAny).forEach(p => {
    const own = (PP.pics || {})[p.variety], img = plantPic(p.variety); if (!img || seen.has(img)) return;
    const e = palEntry(p); seen.add(img); ps.push([img, own ? plainName(p.variety) || botName(p.variety) : (e && (e.cn || e.name)) || botName(p.variety)]);
  });
  return ps.length ? `<h3 style="margin-bottom:0">Plants in this plan</h3><div class="pstrip">${ps.map(([img, n]) => `<figure>${ppImg(img)}<figcaption>${esc(n)}</figcaption></figure>`).join('')}</div><div class="mut sm">${esc(PP.credit || '')}${Object.keys(PP.epics || {}).length ? '. A photo shows the type of plant; the variety we supply can differ.' : ''}</div>` : '';
}
// Which stock rows suit a bed.
//   Tagged rows are checked against the answers. Untagged rows (genera with no sun, deer, water or height tags) have
//   not been checked against anything: the picker shows them marked "unverified"; with q.strict (the automatic plan)
//   they are left out, so a plan never contains a plant nobody has checked for deer or height.
//   Colour season is a preference, not a filter (see plantFit): filtering on it dropped every evergreen with no
//   flowering season, which is the backbone of the bed.
function plantFilter(q) {
  const th = M.themes.find(t => t.id === q.theme);
  return r => {
    if (q.search && !(r.variety.toLowerCase().includes(q.search.toLowerCase()) || r.type.toLowerCase().includes(q.search.toLowerCase()))) return false;
    if (q.type && r.type !== q.type) return false;
    if (q.inStock !== false && !(r.qty > 0)) return false;
    const tagged = !!r.sun;
    if ((q.taggedOnly || q.strict) && !tagged) return false;
    if (tagged) {
      if (q.sun === 'F' && !['F', 'P'].includes(r.sun)) return false;
      if (q.sun === 'S' && !['S', 'P'].includes(r.sun)) return false;
      if (q.deer === 'heavy' && r.deer !== 'R') return false;
      if (q.deer === 'some' && r.deer === 'S') return false;
      if (q.water === 'low' && r.water !== 'L') return false;
      if (q.height === 'small' && r.height !== 'S') return false;
      if (q.height === 'medium' && !['S', 'M'].includes(r.height)) return false;
      if (q.evergreen && r.evergreen !== 'Y') return false;
    }
    if (q.native && r.type !== 'Native Plant') return false;
    if (th) {
      if (th.types && !th.types.includes(r.type)) return false;
      const f = th.f || {};
      if (tagged) {
        if (f.water && !f.water.includes(r.water)) return false;
        if (f.sun && !f.sun.includes(r.sun)) return false;
        if (f.deer && !f.deer.includes(r.deer)) return false;
        if (f.evergreen && !f.evergreen.includes(r.evergreen)) return false;
        if (f.season && !f.season.includes(r.season)) return false;
      } else if (Object.keys(f).length && q.taggedOnly !== false) return false;
    }
    return true;
  };
}
// the colour seasons a row gives, out of the ones asked for
function seasonHit(r, seasons) { const s = String(r.season || '').split(/[^A-Za-z]+/).filter(Boolean); return (seasons || []).filter(x => s.includes(x)); }
// How well a suitable row fits: its light matches the bed exactly (part sun accepts every plant, so the exact
// matches lead), and it gives colour in a season the client asked for.
function plantFit(q, r) { return (r.sun && r.sun === q.sun ? 3 : 0) + seasonHit(r, q.seasons).length * 2.5; }
const SEASON_NAME = { Sp: 'spring', Su: 'summer', Au: 'autumn', Wi: 'winter' };
// What the planting was planned around, for the proposal, the Homeworks estimate and the crew. Only answers that
// were actually given are written: an untouched default is not a fact about the site.
// ---------- names, photos, bloom calendar and care notes ----------
// A plant's everyday name for the client: our own label, else the name Green Thumb prints in brackets, else the
// palette's common name. '' when there is none (the botanical name then stands alone).
function plainName(v) {
  const n = (PP.names || {})[v]; if (n) return n;
  const m = String(v).match(/\(([^)]+)\)\s*$/);
  if (m && /[a-z]/.test(m[1]) && !/\d/.test(m[1])) return m[1];
  const e = PIDX && PIDX.palOf && PIDX.palOf[v];
  return e ? (e.cn || e.name) : '';
}
const botName = v => String(v).replace(/\s*\([^)]*\)\s*$/, '');
const palEntry = pl => (PAL && pl.pe && PAL.entries.find(x => x.id === pl.pe)) || (PIDX && PIDX.palOf && PIDX.palOf[pl.variety]) || null;
// a plant's photo: the variety's own, else the photo of its palette plant (the type of plant, not always the variety)
function plantPic(v) { const e = PIDX && PIDX.palOf && PIDX.palOf[v]; return (PP.pics || {})[v] || (e && (PP.epics || {})[e.id]) || ''; }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SEASON_MONTHS = { Sp: [2, 4], Su: [5, 7], Au: [8, 10], Wi: [11, 1] };
const monthSpan = (set, a, z) => { for (let i = a, n = 0; n < 12; i = (i + 1) % 12, n++) { set.add(i); if (i === z) break; } };
// months in flower (b) and months of other colour: berries, stems, bark, leaf colour (o), read from a palette bloom note
function bloomMonths(note) {
  const b = new Set(), o = new Set(), t = String(note || '');
  t.replace(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\s*-\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))?/g, (m, a, z) => { monthSpan(b, MONTHS.indexOf(a), MONTHS.indexOf(z || a)); return m; });
  if (/winter|bark/i.test(t)) monthSpan(o, 11, 1);
  if (/fall colour/i.test(t)) monthSpan(o, 8, 10);
  return { b, o };
}
// the plants of one level with the months each one flowers or shows other colour. A palette plant uses its bloom
// note; any other plant uses the season tags on the stock list.
function plantCal(it, t) {
  return (it.plants || []).filter(p => plQty(p, t) > 0).map(p => {
    const e = palEntry(p), r = plantRow(p, t) || {};
    let m = e ? bloomMonths(e.bloom) : { b: new Set(), o: new Set() };
    if (!e) String(r.season || '').split(/[^A-Za-z]+/).forEach(x => { const sp = SEASON_MONTHS[x]; if (sp) monthSpan(m.b, sp[0], sp[1]); });
    return { name: plainName(p.variety) || botName(p.variety), b: m.b, o: m.o, ev: e ? e.ev === 'Y' : r.evergreen === 'Y' };
  });
}
function monthRanges(set) {
  if (!set.size) return ''; if (set.size === 12) return 'all year';
  const has = i => set.has(((i % 12) + 12) % 12), out = [];
  for (let i = 0; i < 12; i++) if (has(i) && !has(i - 1)) { let j = i; while (has(j + 1)) j++; out.push(j === i ? MONTH_FULL[i] : MONTH_FULL[i] + ' to ' + MONTH_FULL[j % 12]); }
  return out.join(', ').replace(/, ([^,]*)$/, ' and $1');
}
function bloomSpan(it, t) { const all = new Set(); plantCal(it, t).forEach(r => r.b.forEach(x => all.add(x))); return monthRanges(all); }
function bloomHtml(it, t) {
  const rows = plantCal(it, t); if (!rows.some(r => r.b.size || r.o.size)) return '';
  const all = new Set(); rows.forEach(r => r.b.forEach(x => all.add(x)));
  const cells = r => MONTHS.map((m, i) => `<td><i class="${r.b.has(i) ? 'b' : r.o.has(i) ? 'o' : ''}"></i></td>`).join('');
  return `<h3 style="margin-bottom:4px">Bloom calendar</h3><table class="bcal"><thead><tr><th></th>${MONTHS.map(m => `<th>${m[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><td class="n">${esc(r.name)}${r.ev ? ' <span class="ev">●</span>' : ''}</td>${cells(r)}</tr>`).join('')}${rows.length > 1 ? `<tr class="sum"><td class="n">Something in flower</td>${cells({ b: all, o: new Set() })}</tr>` : ''}</tbody></table><div class="mut sm"><i class="k b"></i> in flower &nbsp; <i class="k o"></i> berries, stems, bark or leaf colour &nbsp; ● evergreen. Typical months for the coast; they shift with the year.</div>`;
}
// What the client is told with a planting item: the watering schedule when there is no irrigation on the plants (the
// one the plant warranty refers to), and what happens if a plant cannot be had on planting day.
const WATERING = ['Weeks 1 and 2: water every day', 'Weeks 3 to 12: every 2 to 3 days', 'After week 12: once a week until the end of September', 'Each time: about 2 litres for a perennial, 5 to 8 for a shrub and 15 to 20 for a tree, poured slowly at the base', 'Hot or windy days: every day. Steady rain: skip that day'];
const SUBSTITUTION = 'If a plant is not available on planting day we use the closest match in the same size and tell you first.';
function plantCare(it) { return { water: (it.q || {}).irr === 'no' ? WATERING : [], notes: [SUBSTITUTION] }; }
function plantCareHtml(it) {
  const c = plantCare(it);
  return `${c.water.length ? `<h3 style="margin-bottom:4px">Watering schedule for the first season</h3><ul class="feat">${c.water.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<div class="mut sm" style="margin-top:6px">${c.notes.map(esc).join(' ')}</div>`;
}
// how old the stock list is: prices and stock are only as good as the last export
function stockNote() {
  if (!PL || !PL.stock_date) return '';
  const d = Math.floor((Date.now() - new Date(PL.stock_date + 'T12:00:00').getTime()) / 864e5);
  return `<div class="mut sm" style="margin-top:6px">Green Thumb stock list of ${esc(PL.stock_date)}${d >= 0 ? ` · ${d} day${d === 1 ? '' : 's'} old` : ''}${d > 21 ? ' <span class="tag w">confirm stock and prices before sending</span>' : ''}</div>`;
}
// goal tiles tapped on the client screen set the matching planting answers on a new planting or hedge item
function tilePrefill(it) {
  const tl = (job && job.wants && job.wants.tiles) || []; it.qset = it.qset || {};
  if (tl.includes('Deer resistant')) { it.q.deer = 'heavy'; it.qset.deer = true; }
  if (tl.includes('Lower water')) { it.q.water = 'low'; it.qset.water = true; }
  if (tl.includes('Colour') && !it.hedge && (M.themes || []).some(t => t.id === 'colour')) it.q.theme = 'colour';
}
// the plants of one level as the client reads them: everyday name first, then the botanical name, pot and size
function plantBullets(it, t) {
  return (it.plants || []).filter(p => plQty(p, t) > 0).map(p => {
    const r = plantRow(p, t), n = plainName(p.variety), bn = botName(p.variety);
    return (n && n.toLowerCase() !== bn.toLowerCase() ? n + ' (' + bn + ')' : bn) + (r ? ', ' + r.pot + (r.size && r.size !== '-' ? ', ' + r.size : '') : '');
  });
}
function plantBrief(it) {
  const q = it.q || {}, set = it.qset || {}, th = (M.themes || []).find(t => t.id === q.theme), site = [];
  const said = (k, dflt) => set[k] || (q[k] != null && q[k] !== dflt);
  if (said('sun', 'P')) site.push({ F: 'full sun', P: 'part sun', S: 'shade' }[q.sun]);
  if (said('deer', 'some')) site.push({ none: 'no deer pressure', some: 'some deer pressure', heavy: 'heavy deer pressure' }[q.deer]);
  if (q.water === 'low') site.push('drought tolerant');
  if (q.height === 'medium') site.push('kept under about 6 ft');
  if (q.height === 'small') site.push('low plants only');
  if ((q.seasons || []).length) site.push(['Sp', 'Su', 'Au', 'Wi'].filter(x => q.seasons.includes(x)).map(x => SEASON_NAME[x]).join(', ').replace(/, ([^,]*)$/, ' and $1') + ' colour');
  if (q.evergreen) site.push('evergreen');
  if (q.native) site.push('native plants');
  const hk = typeof hedgeKind === 'function' ? hedgeKind(it) : null, hedge = hk && +it.hedge.len > 0 ? `${+it.hedge.len} ft of ${hk.name}, to be kept at about ${+it.hedge.h || 6} ft` : '';
  return { hedge, theme: th ? th.name : '', site: site.filter(Boolean), bed: hedge ? 0 : +q.bed > 0 ? +q.bed : 0, irr: q.irr === 'yes' ? 'working irrigation on these plants' : q.irr === 'no' ? 'no irrigation: client waters by hand to the schedule' : '' };
}
// The plant schedule card: every plant with its quantity and size on the level in view, and the kit, finish and
// staking switches. Shared by the planting screen and the hedge screen.
function plantSchedule(a, it) {
  const bedItem = a.items.find(x => x !== it && ((x.kind === 'family' && x.fam === 'beds') || [474938, 474939, 474940, 474941, 474942, 474943].includes(x.svc)));
  return `<div class="card"><h2>Plant schedule</h2>
    ${(it.plants || []).length ? `<table class="tbl"><thead><tr><th>Plant</th><th class="num">Qty</th><th>${TN[tierTab]} size</th><th></th></tr></thead><tbody>${it.plants.map((pl, i) => {
      const opts2 = PIDX.byVar[pl.variety] || [];
      const sel = (pl.pick || {})[tierTab], row = plantRow(pl, tierTab), qNow = plQty(pl, tierTab);
      // large stock (#20 and up, B&B, wire basket, boxed) has no planting rate: hours for one plant are typed here
      const big = row && !row.unpriced && E.plantHours(E.potNum(row.pot)) == null;
      const hrs = big ? `<input type="number" inputmode="decimal" min="0" step="0.25" data-plh="${i}" value="${esc(pl.hrs || '')}" placeholder="Hours to plant each" aria-label="Hours to plant each" class="${+pl.hrs > 0 ? '' : 'need'}" style="margin-top:6px">` : '';
      const tags = [pl.manual ? 'order in' : row && row.gone ? 'no longer listed' : row && !(row.qty > 0) ? 'out of stock' : '', big ? 'large stock' : '', !qNow && pl.qt && plQty(pl, 'P') > 0 ? 'Premier only' : '', pl.chk ? 'check size' : '', pl.unv ? 'unverified' : ''].filter(Boolean).map(x => `<span class="tag w">${x}</span>`).join(' ');
      const size = pl.manual
        ? `<div class="row"><select data-plmpot="${i}" aria-label="Pot size">${MANUAL_POTS.map(x => `<option ${x === (pl.manual.pot || '#5') ? 'selected' : ''}>${x}</option>`).join('')}</select><input type="number" inputmode="decimal" min="0" step="0.01" data-plmc="${i}" value="${esc(pl.manual.cost || '')}" placeholder="Supplier price each" aria-label="Supplier price each"></div>`
        : `<select data-plpot="${i}">${row && row.gone ? `<option value="${esc(sel)}" selected>${esc(row.pot)}${row.size && row.size !== '-' ? ' ' + esc(row.size) : ''} · ${money(row.price[0] * (1 + M.plant_markup))} · no longer listed</option>` : ''}${opts2.map(r => `<option value="${esc(r.k)}" ${r.k === sel ? 'selected' : ''}>${esc(r.pot)}${r.size && r.size !== '-' ? ' ' + esc(r.size) : ''} · ${money(r.price[0] * (1 + M.plant_markup))} · ${r.qty} in stock</option>`).join('')}</select>`;
      return `<tr><td>${ppImg(plantPic(pl.variety), 'pth')}${esc(pl.variety)}<div class="mut sm">${pl.cn ? esc(pl.hg ? pl.cn : (palEntry(pl) || {}).cn || pl.cn) + ' · ' + esc(LAYER_NAME[pl.layer] || '') : esc(pl.type || '') + (pl.role ? (pl.type ? ' · ' : '') + esc({ feature: 'feature', shrub: 'shrub', small: 'perennial / groundcover' }[pl.role]) : '')} ${tags}</div>${pl.pe && !pl.tt ? `<div class="bar" style="margin:4px 0 0;gap:6px"><button class="s ${pl.lock ? '' : 'o'}" data-act="plLock" data-i="${i}" aria-pressed="${!!pl.lock}">${pl.lock ? 'Kept ✓' : 'Keep'}</button><button class="s o" data-act="plSwap" data-i="${i}">Swap</button></div>` : ''}</td><td class="num"><input class="qty" type="number" min="0" step="1" inputmode="numeric" data-plq="${i}" value="${esc(qNow)}"></td>
      <td>${size}${hrs}</td>
      <td><button class="s d" data-act="delPlant" data-i="${i}" aria-label="Remove">×</button></td></tr>`;
    }).join('')}</tbody></table>` : `<div class="mut">${it.hedge ? 'No hedge yet. Enter the length and choose a hedge plant.' : 'No plants yet. Answer the questions, then open the plant picker.'}</div>`}
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px;margin-top:10px"><input type="checkbox" data-act="plKit" ${it.kit !== false ? 'checked' : ''}> Install kit with every plant: bone meal and fertilizer</label>
    ${it.lv === 2 ? `<label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px;margin-top:8px"><input type="checkbox" data-act="plFinish" ${it.finish !== false ? 'checked' : ''}> Signature and Premier include ${E.PLANTING.finish.map(x => `${x.depth} in of ${x.id === 'soil' ? 'garden soil' : 'bark mulch'}`).join(' and ')} ${it.hedge ? 'along the hedge' : 'over the bed'}</label>${bedItem && it.finish !== false ? `<div class="mut sm" style="margin:2px 0 0 32px">This area also has ${esc(itemTitle(bedItem))}. Switch this off if that item already covers the soil and mulch.</div>` : ''}` : ''}
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px;margin-top:8px"><input type="checkbox" data-act="plStakes" ${it.stakes ? 'checked' : ''}> Stake the trees (#${E.PLANTING.stakes.from} and larger)</label>
    <div class="mut sm" style="margin-top:8px">Green Thumb price by quantity break, plus ${Math.round(M.plant_markup * 100)}%. Each option picks the nearest pot size in stock; change any size here. Planting labour goes by pot size, from ${money(E.plantHours(1) * M.rates.Standard)} for a #1 to ${money(E.plantHours(15) * M.rates.Standard)} for a #15, with a ${money(E.PLANTING.min)} minimum. Large stock needs its hours typed in.</div>${stockNote()}</div>`;
}
function vPlanting(a, it) {
  const q = it.q; const o = opts(a);
  if (!['F', 'S', 'P'].includes(tierTab)) tierTab = E.chosenTier(it);
  const r = E.priceItem(it, tierTab, o, PIDX), tq = tierTab, pm = ((r.parts[0] || {}).mats) || [];
  // another item in this area that carries a bed area (its measurement can fill this one), and one that lays soil or mulch
  const areaSrc = a.items.find(x => x !== it && x.m && +x.m.area > 0);
  const seg = (k, vals) => `<div class="seg">${vals.map(([v, l]) => `<button class="${q[k] === v ? 'on' : ''}" data-act="pq" data-k="${k}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  return `${backBar(a)}
  <h1>${esc(itemTitle(it))}</h1>${overlapCard(it)}
  <div class="pricebar sticky"><div><div class="mut">${TN[tierTab]} · ${esc(tierWhat(it, tierTab))}</div><b class="money">${money(r.sell)}</b> <span class="mut">before GST</span></div><div class="mut">${(it.plants || []).reduce((s, p) => s + plQty(p, tq), 0)} plants · plants ${money(pm.filter(m => m.id === 'GTN').reduce((s, m) => s + m.sell, 0))}${pm.some(m => m.kit) ? ' · kit ' + money(pm.filter(m => m.kit).reduce((s, m) => s + m.sell, 0)) : ''}${pm.some(m => m.fin || m.stake) ? ' · soil, mulch, stakes ' + money(pm.filter(m => m.fin || m.stake).reduce((s, m) => s + m.sell, 0)) : ''} · labour ${money(r.lab)} · ${num(r.ph, 1)} h</div></div>
  <div class="tabs">${['F', 'S', 'P'].map(t => `<button class="${t} ${t === tierTab ? 'on' : ''}" data-act="tier" data-t="${t}">${TN[t]}${it.pick === t ? ' ✓' : ''}</button>`).join('')}</div>
  <div class="bar" style="margin:-4px 0 12px">${it.pick === tierTab ? `<span class="ok" style="margin:0">Client's pick</span>` : `<button class="s o" data-act="pickTier" data-t="${tierTab}">Set ${TN[tierTab]} as the pick</button>`}</div>
  ${r.flags.length ? `<div class="flag">${r.flags.map(esc).join('<br>')}</div>` : ''}${(r.parts[0] || {}).cal ? `<div class="ok sm">Planting hours calibrated ×${num(r.parts[0].cal, 2)} from ${CAL && CAL.factors[474944] ? CAL.factors[474944].n : '?'} real jobs</div>` : ''}
  <div class="card"><h2>Planting questions</h2>
    <label>Sun</label>${seg('sun', [['F', 'Full sun'], ['P', 'Part sun'], ['S', 'Shade']])}
    <label style="margin-top:10px">Deer pressure</label>${seg('deer', [['none', 'None'], ['some', 'Some'], ['heavy', 'Heavy']])}
    <label style="margin-top:10px">Water</label>${seg('water', [['any', 'Irrigated or normal'], ['low', 'Drought tolerant']])}
    <label style="margin-top:10px">Height limit</label>${seg('height', [['any', 'Any'], ['medium', 'Under ~6 ft'], ['small', 'Low only']])}
    <label style="margin-top:10px">Colour season</label><div class="chips">${[['Sp', 'Spring'], ['Su', 'Summer'], ['Au', 'Autumn'], ['Wi', 'Winter']].map(([v, l]) => `<button class="chip ${q.seasons.includes(v) ? 'on' : ''}" data-act="pseason" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="chips"><button class="chip ${q.evergreen ? 'on' : ''}" data-act="ptog" data-k="evergreen">Evergreen</button><button class="chip ${q.native ? 'on' : ''}" data-act="ptog" data-k="native">Native</button></div>
    <label style="margin-top:10px">Theme: which look does the client like?</label><div class="thgrid">${M.themes.map(t => `<button class="thcard ${q.theme === t.id ? 'on' : ''}" data-act="ptheme" data-v="${t.id}" aria-pressed="${q.theme === t.id}"><span class="thpics">${(PP.themes[t.id] || []).slice(0, 3).map(x => ppImg(x)).join('')}</span><span>${q.theme === t.id ? '✓ ' : ''}${esc(t.name)}</span></button>`).join('')}</div>
    <label style="margin-top:10px">Irrigation on these plants (sets the warranty wording)</label>${seg('irr', [['yes', 'Yes, working'], ['no', 'No, hand watering']])}
    <label style="margin-top:10px">Bed area (sq ft: sets the plan${it.lv === 2 ? ' and the soil and mulch finish' : ''})<input type="number" inputmode="decimal" data-pqs="bed" value="${esc(q.bed || '')}"></label>
    ${areaSrc && !(+q.bed > 0) ? `<div class="bar" style="margin-top:6px"><button class="s o" data-act="useBed" data-v="${esc(areaSrc.m.area)}">Use ${esc(itemTitle(areaSrc))}: ${esc(areaSrc.m.area)} sq ft</button></div>` : ''}
    <div class="bar"><button data-act="planBuild">${(it.plants || []).length ? 'Rebuild planting plan' : 'Build planting plan'}</button>${(it.plants || []).length && it.planSeed ? '<button class="o" data-act="planShuffle">Try other plants</button>' : ''}<button class="o" data-act="picker">Open plant picker</button></div>
    <div class="mut sm">The plan comes from your plant palette. The theme sets the mix of evergreen backbone, shrubs, perennials, groundcover, grasses and ferns; plants are spaced from their mature spread, a little closer so the bed fills in sooner; Foundation is wider and Premier closer, which also adds a feature tree that fits the bed. Tap Keep on the plants the client likes, then Try other plants changes only the rest; Swap changes one.</div>
    <div class="bar" style="margin-top:8px"><button class="s o" data-act="addPlanting">Add planting for another bed</button><button class="s o" data-act="addKey" data-k="hedge">Add a hedge</button></div></div>
  ${(PP.pairs || []).length ? `<div class="card"><h2>This or that</h2><div class="mut sm">Show the client both and tap the one they like. It goes straight into the plant schedule; tap it again to take it out.</div>${PP.pairs.filter(g => !g.hedge || (it.tt || {})[g.id]).map(g => ttGroup(it, g)).join('')}<div class="mut sm" style="margin-top:8px">${esc(PP.credit || '')}</div></div>` : ''}
  ${plantSchedule(a, it)}
  ${bloomHtml(it, tierTab) ? `<div class="card">${bloomHtml(it, tierTab)}</div>` : ''}
  <div class="card"><label>Name on estimate<input data-bind-item="name" value="${esc(it.name || '')}" placeholder="Planting"></label>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px"><input type="checkbox" data-act="tm" ${it.tm ? 'checked' : ''}> Time and materials</label>
    <label style="margin-top:10px">Item notes (internal)<textarea data-bind-item="note">${esc(it.note || '')}</textarea></label>
    <div class="bar"><button class="s o" data-act="moveItem">Move to another area</button><button class="s d" data-act="delItem">Remove item</button></div></div>`;
}
// The hedge screen: length, height wanted, and one hedge plant chosen from photo cards. The levels are plant sizes.
function vHedge(a, it) {
  const q = it.q, hd = it.hedge, o = opts(a);
  if (!['F', 'S', 'P'].includes(tierTab)) tierTab = E.chosenTier(it);
  const r = E.priceItem(it, tierTab, o, PIDX), pm = ((r.parts[0] || {}).mats) || [];
  const kinds = hedgeKinds(), k = hedgeKind(it), len = +hd.len || 0, target = +hd.h || 6, HR = (PAL || {}).hedge_rules || {};
  const seg = (key, vals) => `<div class="seg">${vals.map(([v, l]) => `<button class="${q[key] === v ? 'on' : ''}" data-act="pq" data-k="${key}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  const sunName = { F: 'full sun', P: 'part sun', S: 'shade' };
  // each hedge plant with what speaks against it for this hedge; the ones that suit come first
  const cards = kinds.map(k2 => {
    const e = ((PAL || {}).entries || []).find(x => x.id === k2.pe) || {}, n = hedgeCount(len, k2), v = hedgeVariety(k2, n || 2, k2.id === hd.kind ? hd.variety : '', target), warn = [];
    if (!v) warn.push('Not on the stock list in a size we plant by rate');
    if (target > k2.h[1]) warn.push(`Best kept under ${k2.h[1]} ft`);
    if (target < k2.h[0]) warn.push(`Wants to grow taller: best from ${k2.h[0]} ft up`);
    if ((q.deer === 'heavy' && e.deer !== 'R') || (q.deer === 'some' && e.deer === 'F')) warn.push('Deer browse it');
    if (e.sun && !e.sun.includes(q.sun || 'P')) warn.push('Not for ' + sunName[q.sun || 'P']);
    const pk = v && target <= k2.h[1] && hedgePicks(k2, v.rows, target, n || 2), yr = x => hedgeYears(k2, x.h, target);
    const when = pk ? (yr(pk.P) === 0 ? (yr(pk.F) === 0 ? `${target} ft from day one` : `${target} ft from day one, or in about ${yr(pk.F)} year${yr(pk.F) > 1 ? 's' : ''} from smaller plants`) : `${target} ft in about ${yr(pk.P)} to ${yr(pk.F)} years`.replace(/(\d+) to \1 years/, '$1 years').replace('about 1 years', 'about 1 year')) : '';
    return { k2, v, warn, html: `<button class="ttcard ${hd.kind === k2.id ? 'on' : ''}" data-act="hgKind" data-k="${esc(k2.id)}" aria-pressed="${hd.kind === k2.id}" ${v ? '' : 'disabled'}>${ppImg(k2.img || (k2.epic && (PP.epics || {})[k2.pe]) || '')}<b>${hd.kind === k2.id ? '✓ ' : ''}${esc(k2.name)}</b><ul>${k2.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul><span class="mut sm">Planted ${num(k2.sp, 2)} ft apart${n ? ': ' + n + ' plants' : ''}${when ? ' · ' + esc(when) : ''}</span>${warn.map(w => `<span class="tag w">${esc(w)}</span>`).join(' ')}</button>` };
  }).sort((x, y) => (x.v ? 0 : 2) + (x.warn.length ? 1 : 0) - ((y.v ? 0 : 2) + (y.warn.length ? 1 : 0)));
  const vs = k ? hedgeVarieties(k) : [], cur = (it.plants || []).find(p => p.hg);
  // the three levels side by side: plant size, years to the height asked for, price
  const lv = cur ? ['F', 'S', 'P'].map(t => { const x = hedgeInfo(it, t), pr = E.priceItem(it, t, o, PIDX); return `<tr><td><b>${TN[t]}</b>${it.pick === t ? ' ✓' : ''}</td><td>${x && x.row ? esc(x.row.pot) + (x.h0 != null ? ' · ' + (x.est ? 'about ' : '') + ftText(x.h0) : '') : ''}</td><td>${x && x.yrs != null ? (x.yrs ? `about ${x.yrs} year${x.yrs > 1 ? 's' : ''}` : 'day one') : x && x.over ? 'does not grow that tall' : ''}</td><td class="num">${money(pr.sell)}</td></tr>`; }).join('') : '';
  return `${backBar(a)}
  <h1>${esc(itemTitle(it))}</h1>
  <div class="pricebar sticky"><div><div class="mut">${TN[tierTab]} · ${esc(tierWhat(it, tierTab))}</div><b class="money">${money(r.sell)}</b> <span class="mut">before GST</span></div><div class="mut">${(it.plants || []).reduce((s, p) => s + plQty(p, tierTab), 0)} plants · plants ${money(pm.filter(m => m.id === 'GTN').reduce((s, m) => s + m.sell, 0))}${pm.some(m => m.kit) ? ' · kit ' + money(pm.filter(m => m.kit).reduce((s, m) => s + m.sell, 0)) : ''}${pm.some(m => m.fin || m.stake) ? ' · soil, mulch, stakes ' + money(pm.filter(m => m.fin || m.stake).reduce((s, m) => s + m.sell, 0)) : ''} · labour ${money(r.lab)} · ${num(r.ph, 1)} h</div></div>
  <div class="tabs">${['F', 'S', 'P'].map(t => `<button class="${t} ${t === tierTab ? 'on' : ''}" data-act="tier" data-t="${t}">${TN[t]}${it.pick === t ? ' ✓' : ''}</button>`).join('')}</div>
  <div class="bar" style="margin:-4px 0 12px">${it.pick === tierTab ? `<span class="ok" style="margin:0">Client's pick</span>` : `<button class="s o" data-act="pickTier" data-t="${tierTab}">Set ${TN[tierTab]} as the pick</button>`}</div>
  ${r.flags.length ? `<div class="flag">${r.flags.map(esc).join('<br>')}</div>` : ''}${(r.parts[0] || {}).cal ? `<div class="ok sm">Planting hours calibrated ×${num(r.parts[0].cal, 2)} from ${CAL && CAL.factors[474944] ? CAL.factors[474944].n : '?'} real jobs</div>` : ''}
  <div class="card"><h2>The hedge</h2>
    <label>Hedge length (ft)<input type="number" inputmode="decimal" min="0" data-hg="len" value="${esc(hd.len || '')}"></label>
    <label style="margin-top:10px">Height the client wants</label><div class="seg">${(HR.heights || [3, 4, 6, 8, 10]).map(v => `<button class="${target === v ? 'on' : ''}" data-act="hgH" data-v="${v}">${v} ft</button>`).join('')}</div>
    <label style="margin-top:10px">Sun</label>${seg('sun', [['F', 'Full sun'], ['P', 'Part sun'], ['S', 'Shade']])}
    <label style="margin-top:10px">Deer pressure</label>${seg('deer', [['none', 'None'], ['some', 'Some'], ['heavy', 'Heavy']])}
    <label style="margin-top:10px">Irrigation on the hedge (sets the warranty wording)</label>${seg('irr', [['yes', 'Yes, working'], ['no', 'No, hand watering']])}</div>
  <div class="card"><h2>Which hedge</h2><div class="mut sm">Show the client the photos and tap the one they like. The count comes from the length and that plant's spacing.</div>
    <div class="ttgrid">${cards.map(c => c.html).join('')}</div>
    ${vs.length > 1 ? `<label>Variety<select data-hgvar="1">${vs.map(x => `<option value="${esc(x.v)}" ${cur && cur.variety === x.v ? 'selected' : ''}>${esc(x.v)} · ${x.sizes} size${x.sizes > 1 ? 's' : ''}</option>`).join('')}</select></label>` : ''}
    ${lv ? `<h3>Size and time to ${target} ft</h3><table class="tbl"><thead><tr><th>Level</th><th>Plants go in at</th><th>${target} ft in</th><th class="num">Price</th></tr></thead><tbody>${lv}</tbody></table><div class="mut sm">Growth is a typical rate for this plant with regular watering and feeding, not a promise. Each level's size can be changed on the plant schedule. Hedge plants ${E.PLANTING.hedge_floor[0][0]} ft and taller carry a minimum planting time by height (${E.PLANTING.hedge_floor.map(([f, h]) => f + ' ft: ' + Math.round(h * 60) + ' min').join(', ')}).</div>` : `<div class="mut">${esc(!len ? 'Enter the hedge length.' : !k ? 'Choose a hedge plant.' : 'That plant is not on the stock list in a size with a planting rate: add it from another hedge card or price it as large stock on a planting item.')}</div>`}
    <div class="mut sm" style="margin-top:8px">${esc(PP.credit || '')}</div></div>
  ${plantSchedule(a, it)}
  <div class="card"><label>Name on estimate<input data-bind-item="name" value="${esc(it.name || '')}" placeholder="Hedge planting"></label>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px"><input type="checkbox" data-act="tm" ${it.tm ? 'checked' : ''}> Time and materials</label>
    <label style="margin-top:10px">Item notes (internal)<textarea data-bind-item="note">${esc(it.note || '')}</textarea></label>
    <div class="bar"><button class="s o" data-act="moveItem">Move to another area</button><button class="s d" data-act="delItem">Remove item</button></div></div>`;
}
function pickerSheet(it) {
  const q = Object.assign({ inStock: true }, it.q, sheet.f || {});
  const rows = PIDX.rows.filter(plantFilter(q));
  const byV = new Map(); rows.forEach(r => { if (!byV.has(r.variety)) byV.set(r.variety, []); byV.get(r.variety).push(r); });
  // best fit first: light that matches the bed exactly and colour in the seasons asked for (the sort keeps list order within a score)
  const list = [...byV.entries()].map(e => [e[0], e[1], plantFit(q, e[1][0])]).sort((a, b) => b[2] - a[2]).slice(0, 80);
  const types = [...new Set(PIDX.rows.map(r => r.type))].sort();
  const has = new Set((it.plants || []).map(p => p.variety));
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 style="margin:0">Plant picker</h2><button class="s o" data-act="closeSheet">Done</button></div>
    <div class="row" style="margin-top:10px"><label>Search<input id="pkSearch" value="${esc(q.search || '')}" placeholder="e.g. lavender, Pieris"></label>
    <label>Type<select id="pkType"><option value="">All types</option>${types.map(t => `<option ${q.type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div>
    <div class="chips"><button class="chip ${q.inStock !== false ? 'on' : ''}" data-act="pkTog" data-k="inStock">In stock</button><button class="chip ${q.taggedOnly ? 'on' : ''}" data-act="pkTog" data-k="taggedOnly">Matches tags only</button></div>
    <div class="row" style="align-items:flex-end"><label>Not on Green Thumb's list? Name the plant<input id="pkOther" placeholder="e.g. Ribes sanguineum 'King Edward VII'"></label><button class="s o" data-act="pkOther" style="margin-bottom:12px">Add as order in</button></div>
    <div class="mut sm">${byV.size} varieties match${byV.size > 80 ? ', showing 80' : ''}. Best fit for this bed first. Plants marked unverified have no sun, deer, water or height tags, so nothing has been checked: they never go into an automatic plan. Stock ${esc(PL.stock_date)}.</div>
    <div id="pkList">${list.map(([v, l]) => {
      const r0 = l[0];
      return `<div class="it">${ppImg(plantPic(v), 'pth')}<div class="n"><b>${esc(v)}</b><div class="mut sm">${esc(r0.type)}${r0.sun ? ` · ${{ F: 'full sun', P: 'part sun', S: 'shade' }[r0.sun] || ''}${r0.deer === 'R' ? ' · deer resistant' : ''}${r0.water === 'L' ? ' · drought tolerant' : ''}${r0.evergreen === 'Y' ? ' · evergreen' : ''}${seasonHit(r0, q.seasons).map(x => ' · ' + SEASON_NAME[x] + ' colour').join('')}` : ' <span class="tag w">unverified</span>'}</div><div class="sm">${l.map(r => `<span class="tag">${esc(r.pot)} ${money0(r.price[0] * (1 + M.plant_markup))} · ${r.qty}</span>`).join(' ')}</div></div>
      ${has.has(v) ? '<span class="tag">added</span>' : `<input class="qty" type="number" min="1" step="1" inputmode="numeric" value="3" data-pkq="${esc(v)}"><button class="s" data-act="pkAdd" data-v="${esc(v)}">Add</button>`}</div>`;
    }).join('') || '<div class="mut">No plants match. Loosen the questions or turn off In stock.</div>'}</div></div>`;
}


// ---------- one-tap planting plan ----------
const ROLE_TYPES = { feature: ['Tree', 'Conifer', 'Camellia', 'Rhodo', 'General', 'Native Plant'], shrub: ['General', 'Rhodo', 'Conifer', 'Camellia', 'Native Plant', 'Heather'], small: ['Perennial', 'Grass', 'Fern', 'Ground Cover', 'Heather', 'Native Plant'] };
function roleOf(r) {
  if (['Edible', 'Palm', 'Exotic', 'Vine'].includes(r.type)) return null;
  if (r.height === 'T' || r.height === 'L' || r.type === 'Tree') return 'feature';
  if (r.height === 'S' || ['Perennial', 'Grass', 'Fern', 'Ground Cover'].includes(r.type)) return 'small';
  return 'shrub';
}
function rng(seed) { let x = seed % 2147483647 || 1; return () => (x = x * 16807 % 2147483647) / 2147483647; }
// ---- the plant palette (data/palette.json) ----
// The company's own list of plants, each with a layer, mature size, bloom, leaf, deer rating, light and themes. The
// automatic plan is built from the palette; Green Thumb's list supplies stock, pots and prices. A stock plant belongs
// to the palette entry whose botanical prefix matches it best; plants outside the palette are never planned
// automatically (the picker still lists them).
let PAL = null;
const SOFT_LAYERS = ['colour', 'cover', 'grass', 'fern', 'bulb'];
const LAYER_NAME = { backbone: 'evergreen backbone', shrub: 'flowering shrub', colour: 'perennial colour', cover: 'groundcover', grass: 'grass or sedge', fern: 'fern', bulb: 'bulb', feature: 'feature tree', hedge: 'hedge', vine: 'vine' };
const LAYER_PLURAL = { backbone: 'evergreen backbone plants', shrub: 'flowering shrubs', colour: 'perennials', cover: 'groundcovers', grass: 'grasses', fern: 'ferns', bulb: 'bulbs', feature: 'feature trees' };
const layerRole = l => l === 'feature' ? 'feature' : SOFT_LAYERS.includes(l) ? 'small' : 'shrub';
function linkPalette() {
  if (!PIDX || !PAL) return;
  const E = PAL.entries.map(e => ({ e, pre: e.prefixes.map(p => p.toLowerCase()), inc: e.inc ? new RegExp(e.inc, 'i') : null, exc: e.exc ? new RegExp(e.exc, 'i') : null }));
  PIDX.palOf = {}; PIDX.palVars = {};
  Object.keys(PIDX.byVar).forEach(v => {
    const lv = v.toLowerCase(); let best = null, bs = 0;
    E.forEach(x => {
      const len = x.pre.reduce((m, p) => lv.startsWith(p) ? Math.max(m, p.length) : m, 0);
      if (!len || (x.inc && !x.inc.test(v)) || (x.exc && x.exc.test(v))) return;
      const sc = len + (x.inc ? 0.5 : 0); if (sc > bs) { bs = sc; best = x.e; }
    });
    if (best) { PIDX.palOf[v] = best; (PIDX.palVars[best.id] = PIDX.palVars[best.id] || []).push(v); }
  });
}
// does a palette plant suit the answers given for the bed
function palOK(e, q) {
  const R = PAL.rules;
  if (q.theme && !e.themes.includes(q.theme)) return false;
  if (!e.sun.includes(q.sun || 'P')) return false;
  if (q.deer === 'heavy' && e.deer !== 'R') return false;
  if (q.deer === 'some' && e.deer === 'F') return false;
  if (q.water === 'low' && e.water !== 'L') return false;
  if (q.evergreen && e.ev === 'N') return false;
  if (q.native && !e.themes.includes('native')) return false;
  if (q.height === 'medium' && e.h[1] > R.h_medium) return false;
  if (q.height === 'small' && e.h[1] > R.h_small) return false;
  return true;
}
// Build a planting plan for one bed from the palette.
//   How many: the theme's recipe gives each layer a share of the plants; each plant takes a footprint from its mature
//             spread (shrubs at 80% of it, perennials at 60%: the palette's spacing rules), and the bed is filled at Signature spacing.
//   Which:    palette plants that suit the answers, best light match first, with stock at the estimate's level.
//   Rules:    groups of at least three for perennials, no plant over its share of the bed, colour in enough seasons,
//             enough evergreen. Feature trees are Premier only and must fit the bed at their mature spread.
//   opt.keep  plan lines to keep (locked): their layers count as filled and their plants are not chosen again
//   opt.avoid palette plants to leave out (a swap)
//   opt.only  { layer, n }: plan just that many plants of one layer (a swap)
function buildPlan(it, seed, opt) {
  opt = opt || {};
  if (!PAL || !PIDX.palVars) return { err: 'The plant palette has not loaded yet. Open the app once with a signal.' };
  const q = it.q || {}, bed = +q.bed || 0, R = PAL.rules;
  if (bed < 10 && !opt.only) return { err: 'Enter the bed area first (sq ft).' };
  const tier = ['F', 'S', 'P'].includes(it.pick) ? it.pick : 'S', asked = q.seasons || [], rnd = rng(seed || 1);
  const keep = opt.keep || [], avoid = new Set(opt.avoid || []);
  const taken = new Set((it.plants || []).filter(p => p.tt).map(p => p.variety).concat(keep.map(p => p.variety)));
  const usedEntry = new Set(keep.map(p => p.pe).filter(Boolean));
  // a variety can be planned up to the stock of the pot the estimate's level uses; large stock is never planned
  const capOf = v => { const r = PIDX.row(v, autoPot(v, tier)); return r && r.qty > 0 && E.plantHours(E.potNum(r.pot)) != null ? r.qty : 0; };
  // a feature tree goes in at the largest pot that still has a planting rate (#5 to #15); smaller pots are not features
  const featKey = v => { const l = (PIDX.byVar[v] || []).filter(r => r.qty > 0 && r.n >= 5 && E.plantHours(r.n) != null); return l.length ? l[l.length - 1].k : null; };
  const capFeat = v => { const k = featKey(v); return k ? PIDX.row(v, k).qty : 0; };
  const mid = e => (e.w[0] + e.w[1]) / 2;
  const cands = (layer, extra) => PAL.entries.filter(e => e.layer === layer && palOK(e, q) && !avoid.has(e.id) && !usedEntry.has(e.id) && (!extra || extra(e))).map(e => {
    const vs = (PIDX.palVars[e.id] || []).filter(v => !taken.has(v)).map(v => ({ v, cap: layer === 'feature' ? capFeat(v) : capOf(v), k: (PP.pics[v] ? 1 : 0) + rnd() })).filter(x => x.cap > 0).sort((a, b) => b.k - a.k);
    if (!vs.length) return null;
    const stock = vs.reduce((a, x) => a + x.cap, 0), hit = e.seasons.filter(x => asked.includes(x)).length;
    return { e, vs, stock, k: (e.sun[0] === (q.sun || 'P') ? 1.5 : 0) + hit * 2.5 + Math.min(2, Math.log10(stock + 1)) + rnd() * 2 };
  }).filter(Boolean).sort((a, b) => b.k - a.k);
  const out = [], miss = [], short = [];
  // turn a chosen palette plant into schedule lines, a second variety of the same plant covering a stock shortfall
  const emit = (c, n, layer) => {
    let left = n; const role = layerRole(layer);
    for (const x of c.vs) {
      if (left <= 0) break;
      const got = Math.min(left, x.cap), fk = role === 'feature' ? featKey(x.v) : null, picks = fk ? { F: fk, S: fk, P: fk } : levelPicks(x.v, role), qt = {};
      ['F', 'S', 'P'].forEach(t => {
        if (role === 'feature') { qt[t] = t === 'P' ? got : 0; return; }
        const r = PIDX.row(x.v, picks[t]), stock = r && r.qty > 0 ? r.qty : got;
        qt[t] = Math.max(1, Math.min(stock, Math.round(got * (t === 'F' ? R.density_F : t === 'P' ? R.density_P : 1))));
      });
      out.push({ variety: x.v, type: PIDX.byVar[x.v][0].type, qty: role === 'feature' ? got : qt.S, qt, role, layer, pe: c.e.id, cn: c.e.cn || c.e.name, pick: picks });
      left -= got;
    }
    return left;
  };
  if (opt.only) {
    const pool = cands(opt.only.layer, opt.only.layer === 'feature' ? e => e.w[1] * e.w[1] <= R.feature_cover * Math.max(bed, 1) : null);
    if (opt.only.layer === 'feature' && pool.length) { pool.slice(0, opt.only.n).forEach(c => emit(c, 1, 'feature')); return { plants: out, miss, short }; }
    if (!pool.length) return { plants: [], miss: [LAYER_PLURAL[opt.only.layer] || opt.only.layer], short: [] };
    const left = emit(pool[0], opt.only.n, opt.only.layer); if (left > 0) short.push(`${left} ${LAYER_PLURAL[opt.only.layer]}`);
    return { plants: out, miss, short };
  }
  // ---- how many plants per layer ----
  const recipe = Object.assign({}, PAL.recipes[q.theme || ''] || PAL.recipes['']);
  const pools = {}; PAL.layers.forEach(l => { pools[l] = recipe[l] > 0 ? cands(l) : []; });
  PAL.layers.forEach(l => { if (recipe[l] > 0 && !pools[l].length) { miss.push(LAYER_PLURAL[l]); recipe[l] = 0; } });
  const total = PAL.layers.reduce((a, l) => a + recipe[l], 0);
  if (!total) return { plants: [], miss, short, err: 'No palette plants in stock suit these answers. Loosen the questions or use the picker.' };
  const share = {}, foot = {}; PAL.layers.forEach(l => {
    share[l] = recipe[l] / total;
    const top = pools[l].slice(0, 4), w = top.length ? top.reduce((a, c) => a + mid(c.e), 0) / top.length : 2, sp = w * (SOFT_LAYERS.includes(l) ? R.soft_spacing : R.woody_spacing);
    foot[l] = Math.max(1, sp * sp);
  });
  const plan = sh => {
    const N = bed / PAL.layers.reduce((a, l) => a + sh[l] * foot[l], 0), count = {};
    PAL.layers.forEach(l => { count[l] = sh[l] > 0 ? Math.max(SOFT_LAYERS.includes(l) ? R.group_min : 1, Math.round(N * sh[l])) : 0; });
    return { N: PAL.layers.reduce((a, l) => a + count[l], 0), count };
  };
  let P1 = plan(share);
  // enough evergreen: if the layers that can be evergreen would not reach the minimum, move share from perennial
  // colour to the evergreen backbone once
  const evOf = (count, picked) => { let ev = 0, all = 0; PAL.layers.forEach(l => (picked[l] || []).forEach(p => { all += p.n; if (p.c.e.ev !== 'N') ev += p.n; })); return all ? ev / all : 1; };
  const choose = count => {
    const maxPer = Math.max(R.group_min, Math.floor(PAL.layers.reduce((a, l) => a + count[l], 0) * R.max_share)), picked = {};
    PAL.layers.forEach(l => {
      const n = Math.max(0, count[l] - keep.filter(p => p.layer === l).reduce((a, p) => a + plQty(p, 'S'), 0)); picked[l] = [];
      if (!n || !pools[l].length) return;
      const soft = SOFT_LAYERS.includes(l);
      let kinds = soft ? Math.max(1, Math.min(4, Math.floor(n / R.group_min))) : Math.max(1, Math.min(4, Math.ceil(n / 3)));
      kinds = Math.min(pools[l].length, Math.max(kinds, Math.ceil(n / maxPer)));
      const each = Math.floor(n / kinds); let extra = n - each * kinds;
      pools[l].slice(0, kinds).forEach(c => { picked[l].push({ c, n: each + (extra-- > 0 ? 1 : 0) }); });
    });
    return picked;
  };
  let picked = choose(P1.count);
  if (evOf(P1.count, picked) < R.evergreen_min && share.backbone > 0 && share.colour > 0 && pools.backbone.length) {
    const move = Math.min(share.colour * 0.5, R.evergreen_min - evOf(P1.count, picked) + 0.05), sh2 = Object.assign({}, share, { backbone: share.backbone + move, colour: share.colour - move });
    P1 = plan(sh2); picked = choose(P1.count);
  }
  // prefer an evergreen plant where a layer has one unused and the bed is still short of evergreen
  const sole = (p, need) => p.c.e.seasons.some(s2 => need.includes(s2) && !PAL.layers.some(l => picked[l].some(y => y !== p && y.c.e.seasons.includes(s2))));
  const needSeasons = () => { const have = ['Sp', 'Su', 'Au', 'Wi'].filter(sn => PAL.layers.some(l => picked[l].some(p => p.c.e.seasons.includes(sn)))); return { have, target: asked.length ? asked : null }; };
  // colour in the seasons asked for, or in enough seasons when none was asked
  const wantSeason = () => { const { have } = needSeasons(); const missing = (asked.length ? asked : ['Sp', 'Su', 'Au', 'Wi']).filter(sn => !have.includes(sn)); return asked.length ? missing : (have.length >= R.seasons_min ? [] : missing); };
  for (let guard = 0; guard < 6; guard++) {
    const want = wantSeason(); if (!want.length) break; let done = false;
    for (const sn of want) {
      for (const l of ['colour', 'shrub', 'cover', 'bulb', 'grass', 'backbone', 'fern']) {
        if (!picked[l] || !picked[l].length) continue;
        const c = pools[l].find(x => x.e.seasons.includes(sn) && !picked[l].some(p => p.c === x)); if (!c) continue;
        const covered = ['Sp', 'Su', 'Au', 'Wi'].filter(s2 => PAL.layers.some(l2 => picked[l2].some(p => p.c.e.seasons.includes(s2))));
        for (let n = picked[l].length - 1; n >= 0; n--) if (!sole(picked[l][n], covered)) { picked[l][n] = { c, n: picked[l][n].n }; done = true; break; }
        if (done) break;
      }
      if (done) break;
    }
    if (!done) break;
  }
  for (let guard = 0; guard < 8 && evOf(P1.count, picked) < R.evergreen_min; guard++) {
    let done = false; const covered = ['Sp', 'Su', 'Au', 'Wi'].filter(s2 => PAL.layers.some(l2 => picked[l2].some(p => p.c.e.seasons.includes(s2))));
    for (const l of ['grass', 'cover', 'colour', 'shrub', 'fern']) {
      const c = pools[l].find(x => x.e.ev !== 'N' && !picked[l].some(p => p.c === x)); if (!c) continue;
      for (let n = picked[l].length - 1; n >= 0; n--) { const p = picked[l][n]; if (p.c.e.ev === 'N' && !sole(p, covered)) { picked[l][n] = { c, n: p.n }; done = true; break; } }
      if (done) break;
    }
    if (!done) break;
  }
  PAL.layers.forEach(l => picked[l].forEach(p => { const left = emit(p.c, p.n, l); if (left > 0) short.push(`${left} ${LAYER_PLURAL[l]}`); }));
  // ---- feature trees: Premier only, one per so many square feet, and only trees that fit the bed when grown ----
  const haveFeat = keep.filter(p => p.layer === 'feature').reduce((a, p) => a + plQty(p, 'P'), 0);
  const nFeat = (q.height || 'any') === 'any' && bed >= R.feature_area ? Math.min(3, Math.max(1, Math.round(bed / R.feature_area))) - haveFeat : 0;
  if (nFeat > 0) {
    // trees are added one at a time while their mature spreads together still fit the share of the bed allowed
    const keptE = keep.filter(p => p.layer === 'feature').map(p => PAL.entries.find(e => e.id === p.pe)).filter(Boolean);
    let room = R.feature_cover * bed - keptE.reduce((a, e) => a + e.w[1] * e.w[1], 0), n = 0;
    const fp = cands('feature', e => e.w[1] * e.w[1] <= room);
    if (!fp.length) miss.push('feature trees that fit this bed');
    for (const c of fp) { if (n >= nFeat) break; const a = c.e.w[1] * c.e.w[1]; if (a > room) continue; emit(c, 1, 'feature'); room -= a; n++; }
  }
  const all = keep.concat(out), tot = all.reduce((a, p) => a + plQty(p, 'S'), 0);
  const ev = tot ? all.reduce((a, p) => a + ((PAL.entries.find(e => e.id === p.pe) || {}).ev !== 'N' && p.pe ? plQty(p, 'S') : 0), 0) / tot : 0;
  const seas = ['Sp', 'Su', 'Au', 'Wi'].filter(sn => all.some(p => plQty(p, 'S') > 0 && ((PAL.entries.find(e => e.id === p.pe) || {}).seasons || []).includes(sn)));
  return { plants: out, miss, short, evergreen: ev, seasons: seas };
}

// ---------- hedge builder ----------
// A hedge is a planting item with one line: a hedge plant, counted from the length and that plant's spacing. The
// three levels are plant sizes, which is how long the hedge takes to reach the height asked for; Signature and
// Premier add soil and mulch along the hedge. Hedge kinds, spacing and growth rates live in data/palette.json.
const hedgeKinds = () => (PAL && PAL.hedges) || [];
const hedgeKind = it => hedgeKinds().find(k => k.id === ((it || {}).hedge || {}).kind) || null;
const hedgeCount = (len, k) => len > 0 ? Math.max(2, Math.ceil(len / (k.sp || 3)) + 1) : 0;
// height in feet from a stock list size ("5-6 ft", "6 ft+", "3m+"); null when it gives none. The engine reads it too.
const sizeFt = size => E.sizeFt(size);
// a stock row's height: from its size when the list gives one, else a usual height for that pot (est)
function hedgeH(k, r) {
  const h = sizeFt(r.size); if (h != null) return { h, est: false };
  const tbl = k.potH || ((PAL || {}).hedge_rules || {}).potH || {}, n = E.potNum(r.pot);
  const e = Object.keys(tbl).map(Number).sort((a, b) => a - b).reduce((v, p) => p <= n ? tbl[p] : v, null);
  return e == null ? null : { h: e, est: true };
}
// stock rows a hedge can be planted from: in stock, a pot with a planting rate, not a standard or shaped form
function hedgeRows(k, variety) {
  const sk = ((PAL || {}).hedge_rules || {}).skip, skip = sk ? new RegExp(sk, 'i') : null;
  return (PIDX.byVar[variety] || []).filter(r => r.qty > 0 && E.plantHours(E.potNum(r.pot)) != null && !(skip && skip.test(r.pot + ' ' + (r.size || ''))))
    .map(r => Object.assign({ r }, hedgeH(k, r))).filter(x => x.h != null);
}
function hedgeVarieties(k) {
  if (!PIDX) return [];
  const rx = new RegExp(k.match, 'i'), ex = k.exc ? new RegExp(k.exc, 'i') : null;
  return Object.keys(PIDX.byVar).filter(v => rx.test(v) && !(ex && ex.test(v)))
    .map(v => { const rows = hedgeRows(k, v); return { v, rows, stock: rows.reduce((a, x) => a + x.r.qty, 0), sizes: new Set(rows.map(x => x.h)).size }; })
    .filter(x => x.rows.length).sort((a, b) => b.sizes - a.sizes || b.stock - a.stock || (a.v < b.v ? -1 : 1));
}
// The variety to plant: the one asked for; else the kind's usual hedging selection when it has enough stock; else the
// one with the most sizes in enough stock, then the one that reaches the height soonest.
function hedgeVariety(k, n, want, target) {
  const vs = hedgeVarieties(k), ok = x => x.rows.some(y => y.r.qty >= n), full = x => new Set(x.rows.filter(y => y.r.qty >= n).map(y => y.h)).size, pre = k.prefer ? new RegExp(k.prefer, 'i') : null;
  const soon = x => { const pk = hedgePicks(k, x.rows, target || 6, n); return pk ? hedgeYears(k, pk.P.h, target || 6) : 99; };
  return vs.find(x => x.v === want) || (pre && vs.find(x => pre.test(x.v) && ok(x))) || vs.slice().sort((a, b) => (ok(b) - ok(a)) || full(b) - full(a) || soon(a) - soon(b) || b.stock - a.stock)[0] || null;
}
// years for a plant of height h0 to reach the height asked for; 0 = already there
const hedgeYears = (k, h0, target) => h0 >= target - (((PAL || {}).hedge_rules || {}).instant || 0.5) ? 0 : Math.max(1, Math.ceil((target - h0) / (k.grow || 1)));
// Sizes for the three levels, from rows with enough stock when there are any.
//   Premier:    the cheapest size already at the height asked for, or the tallest there is
//   Foundation: the cheapest smaller size that still gets there within the longest wait we offer, else the quickest
//   Signature:  a size between the two when there is one, else Foundation's (it then differs by the soil and mulch)
function hedgePicks(k, rows, target, n) {
  const cost = x => x.r.price[0], inst = ((PAL || {}).hedge_rules || {}).instant || 0.5;
  let c = rows.filter(x => x.r.qty >= n); if (!c.length) c = rows.slice();
  if (!c.length) return null;
  const at = c.filter(x => x.h >= target - inst);
  const P = at.length ? at.slice().sort((a, b) => cost(a) - cost(b) || a.h - b.h)[0] : c.slice().sort((a, b) => b.h - a.h || cost(a) - cost(b))[0];
  const below = c.filter(x => x.h < P.h && cost(x) < cost(P));
  const maxY = ((PAL || {}).hedge_rules || {}).max_years || 5, soonEnough = below.filter(x => hedgeYears(k, x.h, target) <= maxY);
  const F = soonEnough.length ? soonEnough.slice().sort((a, b) => cost(a) - cost(b) || b.h - a.h)[0] : below.length ? below.slice().sort((a, b) => b.h - a.h || cost(a) - cost(b))[0] : P;
  const mid = c.filter(x => x.h > F.h && x.h < P.h && cost(x) > cost(F) && cost(x) < cost(P)), half = (F.h + P.h) / 2;
  const S = mid.length ? mid.slice().sort((a, b) => Math.abs(a.h - half) - Math.abs(b.h - half))[0] : F;
  return { F, S, P };
}
// (Re)build the hedge line from the length, height and plant chosen. Plants added by hand stay.
function hedgeApply(it) {
  const hd = it.hedge || {}, k = hedgeKind(it), len = +hd.len || 0, target = +hd.h || 6;
  const others = (it.plants || []).filter(p => !p.hg);
  it.plants = others;
  if (!k) return { err: 'Choose a hedge plant' };
  if (!(len > 0)) return { err: 'Enter the hedge length' };
  if (!PIDX) return { err: 'No plant stock list loaded' };
  const n = hedgeCount(len, k), v = hedgeVariety(k, n, hd.variety, target);
  if (!v) return { err: k.name + ' is not on the stock list in a size with a planting rate' };
  const pk = hedgePicks(k, v.rows, target, n);
  it.plants = others.concat({ variety: v.v, type: pk.S.r.type || '', qty: n, qt: { F: n, S: n, P: n }, role: 'shrub', layer: 'hedge', cn: k.name, hg: k.id, pick: { F: pk.F.r.k, S: pk.S.r.k, P: pk.P.r.k } });
  (it.q = it.q || {}).bed = Math.round(len * (k.strip || 3));
  return { n, variety: v.v };
}
// what one level of a hedge is: count, plant height at planting, years to the height asked for
function hedgeInfo(it, t) {
  const hd = (it || {}).hedge, k = hedgeKind(it), pl = k && (it.plants || []).find(p => p.hg);
  if (!pl) return null;
  const row = plantRow(pl, t), hh = row && !row.unpriced ? hedgeH(k, row) : null, target = +hd.h || 6;
  const over = target > k.h[1];
  return { k, n: plQty(pl, t), len: +hd.len || 0, target, row, over, h0: hh ? hh.h : null, est: hh ? hh.est : true, yrs: hh && !over ? hedgeYears(k, hh.h, target) : null };
}
const ftText = h => (Math.round(h * 2) / 2) + ' ft';
// two sentences for the outputs: what goes in (count and spacing), and when the hedge is at the height asked for
function hedgeLine(it, t) {
  const x = hedgeInfo(it, t);
  return x && x.n ? `${x.n} ${x.k.name} along ${x.len} ft, planted ${x.k.sp} ft apart` : '';
}
function hedgeWhen(it, t) {
  const x = hedgeInfo(it, t); if (!x || !x.n || x.h0 == null) return '';
  const go = `Plants go in about ${ftText(x.h0)} tall`;
  return x.yrs == null ? go : x.yrs ? `${go} and typically reach ${x.target} ft in about ${x.yrs} year${x.yrs > 1 ? 's' : ''} with regular watering` : `${go}: at the ${x.target} ft height from day one`;
}

// ---------- add-work sheet ----------
function addSheet() {
  const q = (sheet.q || '').toLowerCase();
  const fam = M.families.filter(f => !q || f.name.toLowerCase().includes(q));
  const famSvc = new Set(M.families.flatMap(f => Object.values(f.tiers).flat()));
  // Shrub and perennial planting is not offered by count: without a pot size it cannot be priced. It goes through
  // Planting (the plant picker), which also takes a plant that is not on the stock list.
  const words = q.split(/\s+/).filter(Boolean), hit = s => s.name.toLowerCase().includes(q) || String(s.id).includes(q) || (ADD_WORDS[s.id] || '').split(' ').some(w => words.some(x => w.startsWith(x)));
  const svcs = M.services.filter(s => s.id !== 474944 && (!q || hit(s)) && (q || !famSvc.has(s.id)));
  const clr = q ? [] : CLEARING.filter(([id]) => E.S[id]);
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Add work to ${esc(area().name)}</h2><button class="s o" data-act="closeSheet">Close</button></div>
  <label style="margin-top:10px">Search<input id="addSearch" value="${esc(sheet.q || '')}" placeholder="patio, mulch, hedge, irrigation…"></label>
  <div id="addList">${clr.length ? `<h3>Clearing, rural and odd jobs</h3>${clr.map(([id, w]) => `<div class="it"><div class="n"><b>${esc(E.S[id].name)}</b><div class="mut sm">${esc(w)}</div></div><button class="s" data-act="addKey" data-k="${id}">Add</button></div>`).join('')}` : ''}${fam.length ? `<h3>With Foundation / Signature / Premier options</h3>${fam.map(f => `<div class="it"><div class="n"><b>${esc(f.name)}</b><div class="mut sm">${Object.keys(f.tiers).map(t => TN[t]).join(' · ')}</div></div><button class="s" data-act="addKey" data-k="f:${f.id}">Add</button></div>`).join('')}` : ''}
  ${!q || 'planting plants shrubs perennials'.includes(q) ? `<div class="it"><div class="n"><b>Planting</b><div class="mut sm">Questions, plan builder and Green Thumb plant picker. Priced by pot size, three levels</div></div><button class="s" data-act="addKey" data-k="planting">Add</button></div>` : ''}
  ${!q || 'hedge privacy screen cedar laurel yew boxwood'.includes(q) ? `<div class="it"><div class="n"><b>Hedge</b><div class="mut sm">By length: height wanted, the hedge plant, time to privacy. Three levels</div></div><button class="s" data-act="addKey" data-k="hedge">Add</button></div>` : ''}
  <h3>Single services</h3>${svcs.map(s => `<div class="it"><div class="n"><b>${esc(s.name)}</b><div class="mut sm">${s.kind === 'assess' ? 'Assessment, ' + assessPrice(s) : s.kind === 'unit' ? 'Priced by ' + esc(s.unit) : 'Built from tasks'} · ${s.id}</div></div><button class="s" data-act="addKey" data-k="${s.id}">Add</button></div>`).join('')}</div></div>`;
}
function extraSheet() {
  const q = (sheet.q || '').toLowerCase();
  const mats = M.materials.filter(m => !/^RETIRED/.test(m.status || '') && (!q || (m.name + ' ' + m.cat + ' ' + m.id).toLowerCase().includes(q))).slice(0, 50); // retired items stay in the data for old estimates but are not offered
  const rents = M.rentals.filter(r => !q || r.name.toLowerCase().includes(q)).slice(0, 20);
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Add material or rental</h2><button class="s o" data-act="closeSheet">Close</button></div>
  <label style="margin-top:10px">Search<input id="exSearch" value="${esc(sheet.q || '')}" placeholder="disposal, mulch, sod cutter…"></label>
  <div id="exList"><h3>Materials</h3>${mats.map(m => `<div class="it"><div class="n">${esc(m.name)}<div class="mut sm">${esc(m.cat)} · ${esc(m.unit)} · ${m.landed == null ? 'no price' : money(m.landed * (1 + (m.markup || 0))) + ' sell'}</div></div><button class="s" data-act="exAdd" data-t="mat" data-id="${esc(m.id)}">Add</button></div>`).join('')}
  <h3>Rentals</h3>${rents.map(r => `<div class="it"><div class="n">${esc(r.name)}<div class="mut sm">${money(r.sell)} per ${esc(r.period)}</div></div><button class="s" data-act="exAdd" data-t="rent" data-id="${esc(r.id)}">Add</button></div>`).join('')}</div></div>`;
}
function customSheet() {
  return `<div class="in"><h2>Custom material</h2>
  <label>Name<input id="cuName" placeholder="e.g. Basalt column feature"></label>
  <div class="row"><label>Quantity<input id="cuQ" type="number" step="any" inputmode="decimal" value="1"></label><label>Unit<input id="cuU" value="each"></label><label>Cost each (before tax)<input id="cuC" type="number" step="any" inputmode="decimal"></label><label>Markup %<input id="cuM" type="number" step="any" inputmode="decimal" value="25"></label></div>
  <div class="bar"><button data-act="cuSave">Add</button><button class="o" data-act="closeSheet">Cancel</button></div></div>`;
}
function moveSheet() {
  return `<div class="in"><h2>Move to area</h2>${job.areas.filter(a => a.id !== areaId).map(a => `<div class="it"><div class="n">${esc(a.name)}</div><button class="s" data-act="moveTo" data-id="${a.id}">Move</button></div>`).join('') || '<div class="mut">No other areas yet.</div>'}<div class="bar"><button class="o" data-act="closeSheet">Cancel</button></div></div>`;
}


// ---------- plain language for clients (brand manual: avoid jargon) ----------
const PLAIN = { 'PATIO-EXC': 'Excavation to the right depth', 'FABRIC-INSTALL': 'Separation fabric under the base', 'PATIO-BASE': 'Compacted gravel base', 'PATIO-SCREED': 'Levelled bedding layer', 'PATIO-PAVER': 'Pavers laid in your chosen pattern', 'SLAB-LAY24': 'Slabs set level and true', 'PATIO-STONE': 'Natural stone fitted by hand', 'PAVER-RESTRAINT': 'Edge restraint to hold everything tight', 'PATIO-SAND': 'Joint sand and final compaction', 'PAVER-LIFT': 'Existing pavers lifted', 'PAVER-CLEAN': 'Pavers cleaned for reuse',
  'MULCH-INSTALL': 'Fresh mulch spread and finished', 'EDGE-CUT': 'Crisp bed edges recut', 'EDGE-COMP': 'Flexible edging installed', 'EDGE-PLASTIC': 'Edging installed', 'EDGE-BRICK': 'Brick or paver border installed', 'EDGE-METAL': 'Metal edging installed', 'SOIL-INSTALL': 'Quality soil placed and shaped',
  'SOD-REMOVE': 'Old lawn removed', 'SOD-PREP': 'Ground graded and prepared', 'SOD-LAY': 'New sod laid and rolled', 'GRADE-FINE': 'Fine grading', 'EXC-HAND': 'Excavation', 'EXC-MINI': 'Machine excavation', 'BACKFILL-HAND': 'Backfill and compaction', 'COMPACT-LIFT': 'Compacted in layers', 'GRAVEL-PLACE': 'Gravel placed and levelled',
  'WALL-TIE': 'Timber wall built and anchored', 'WALL-BLOCK': 'Block wall built course by course', 'WALL-PREM': 'Detailed wall build', 'DRAIN-PIPE': 'Drain pipe to carry water away',
  'AERATE-PASS': 'Core aeration', 'OVERSEED': 'Overseeding', 'TOPDRESS-025': 'Topdressing', 'TOPDRESS-MACH': 'Topdressing', 'DETHATCH-FULL': 'Dethatching', 'FERT-SPREAD': 'Fertilizer applied',
  'CLEAN-LIGHT': 'Leaves and debris cleared', 'CLEAN-STD': 'Leaves and debris cleared', 'CLEAN-HEAVY': 'Heavy debris cleared', 'BED-FOUND': 'Beds weeded and tidied', 'BED-SIGN': 'Beds weeded, tidied and detailed', 'BED-PREM': 'Fine gardening and detailing', 'MAINT-ROTATE': 'Focused care on one area each visit',
  'HEDGE-LIGHT': 'Hedge trimmed and shaped', 'HEDGE-STD': 'Hedge trimmed and shaped', 'HEDGE-REDUCE': 'Overgrown growth reduced', 'SHRUB-S': 'Shrubs shaped', 'SHRUB-M': 'Shrubs shaped', 'SHRUB-L': 'Large shrubs shaped', 'SHRUB-FEAT': 'Feature shrubs shaped', 'TREE-SMALL': 'Tree pruned for health and shape',
  'IRR-SETUP': 'System check and controller set-up', 'IRR-ZONE-START': 'Each zone started and tested', 'IRR-ZONE-SHUT': 'Each zone drained for winter', 'IRR-DIAG': 'Diagnosis and repair', 'IRR-CONTROLLER': 'Controller installed', 'DRIP-LINE': 'Drip line laid', 'DRIP-EMITTER': 'Emitters placed at each plant', 'DRIP-HEADWORK': 'Filter and pressure regulator', 'IRR-FLUSH': 'Lines flushed and tested',
  'PW-CONC': 'Pressure washing', 'PW-PAVER': 'Pressure washing', 'PW-DETAIL': 'Detail cleaning', 'GUTTER-1': 'Gutters cleared', 'GUTTER-2': 'Gutters and downspouts cleared', 'LIGHT-ROOF': 'Lights hung, tested and taken down after the season', 'OVERGROW-CUT': 'Overgrowth cut back and cleared', 'LIGHT-TREE': 'Trees and shrubs wrapped',
  'LOAD-GREEN': 'Green waste loaded and removed', 'DUMP-RUN': 'Disposal run', 'BLANK-CANVAS': 'Area cleared to a blank canvas', 'INVASIVE-RESET': 'Invasive plants removed', 'WATER-BAG': 'Watering bag set', 'TREE-STAKES': 'Tree staked' };
function plainTask(id, name) { if (PLAIN[id]) return PLAIN[id]; if (/^PLANT-/.test(id)) return 'Planting with care and initial watering'; return name; }
const FACTOR_WORDS = { condition: { light: 'light growth and debris', heavy: 'heavy overgrowth' }, ground: { roots: 'root-filled soil', rock: 'rocky ground' }, slope: { moderate: 'a moderate slope', steep: 'a steep slope' }, wetness: { mixed: 'some wet areas', wet: 'wet ground' }, access: { restricted: 'limited machine access' } };
function observations() {
  const out = [];
  job.areas.forEach(a => { const f = Object.entries(a.f).map(([k, v]) => (FACTOR_WORDS[k] || {})[v]).filter(Boolean); if (f.length) out.push(`${a.name}: ${f.join(', ')}.`); if ((a.seen || '').trim()) out.push(`${a.name}: ${a.seen.trim()}`); });
  return out;
}


// ---------- client choices (finish, colour, pattern) and lookbook ----------
function designMaterialSummary(it,sid){let d=it.designMaterial;if(!d||+d.sid!==+sid)return null;let s=E.S[sid],sl=(s?.slots||[]).find(x=>x.slot===d.slot),cfg=it.cfg?.[sid]?.slots?.[d.slot];if(!sl||cfg?.on===false||(!sl.on&&cfg?.on!==true))return 'Selected material slot is not enabled';let mid=cfg?.mid||sl.def;return E.MAT[mid]?.name||'Material needs review'}
function designChoiceSummary(it,t,sid){let m=designMaterialSummary(it,sid);return m?[m]:OCC.summary(it,t,sid)}
function choicesHtml(a, it, t, act) {
  const fig = (x) => x ? `<figure class="optimg"><img src="${esc(x[0])}" alt="${esc(x[1])}" loading="lazy" decoding="async" onerror="this.parentNode.remove()"><figcaption>${esc(x[1])} <span class="mut">· photo: ${esc(x[2])}</span></figcaption></figure>` : '';
  const sids = tierSvcs(it, t).filter(sid => designMaterialSummary(it,sid)||OCC.groups(sid).length || OCC.FIXED_IMG[sid]); if (!sids.length) return '';
  // one picture tile per option: maker photo, else the colour or a large pattern drawing, else words only
  const tile = (sid, g, o, on) => {
    const src = OCC.tileImg(it, t, sid, g.id, o[0]);
    const vis = src ? `<span class="tv"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'tfill',style:'background:${esc(o[2] || '#dfe3dc')}'}))"></span>`
      : g.kind !== 'text' || o[2] ? `<span class="tv">${OCC.swatch(g.kind === 'text' ? 'colour' : g.kind, o[2], true)}</span>` : '';
    const lbl = o[1].replace(/ \(costs more\)$/, ''), more = / \(costs more\)$/.test(o[1]);
    return `<button class="tile ${vis ? '' : 'tx'} ${on ? 'on' : ''}" aria-pressed="${on}" data-act="${act}" data-a="${a.id}" data-i="${it.id}" data-t="${t}" data-sid="${sid}" data-g="${g.id}" data-v="${esc(o[0])}">${vis}<span class="tl">${esc(lbl)}${more ? '<em>costs more</em>' : ''}</span></button>`;
  };
  return sids.map(sid => designMaterialSummary(it,sid)?'<div class="chg"><b>Selected material</b><div>'+esc(designMaterialSummary(it,sid))+'</div>'+(act==='sel'?'<div class="mut sm">Change in the material configuration below; review design artwork again after edits.</div>':'')+'</div>':OCC.FIXED_IMG[sid] && !OCC.groups(sid).length ? `<div class="chg"><div class="mut sm">${esc(OCC.FIXED[sid] || '')}</div>${fig(OCC.FIXED_IMG[sid])}</div>` : OCC.groups(sid, it, t).map(g => {
    const v = OCC.value(it, t, sid, g.id);
    return `<div class="chg"><div class="chl">${esc(g.label)}</div><div class="tiles">${g.options.map(o => tile(sid, g, o, o[0] === v)).join('')}</div></div>`;
  }).join('')).join('');
}
// service banner from Homeworks: shown whole, never cropped, never enlarged past its real width (keeps it sharp)
function bannerHtml(s) { return s && s.img ? `<div class="banner"><img src="${esc(s.img)}" alt="${esc(s.name || '')}" decoding="async" onload="this.classList.add('ok');this.style.maxWidth=this.naturalWidth+'px'" onerror="this.parentNode.remove()"></div>` : ''; }
function lookbookHtml(sids) {
  const seen = new Set(), ex = sids.flatMap(sid => (LB.examples || {})[sid] || []).filter(x => !seen.has(x.img) && seen.add(x.img)).slice(0, 6), rv = sids.flatMap(sid => (LB.reviews || {})[sid] || []).slice(0, 2);
  return (ex.length ? `<div class="ex">${ex.map(x => `<figure class="${x.kind === 'product' ? 'pd' : ''}"><img src="${esc(x.img)}" alt="${esc(x.caption || 'Example of our work')}" decoding="async" onerror="this.parentNode.remove()"><figcaption><span class="k ${x.kind === 'product' ? 'pd' : ''}">${x.kind === 'product' ? 'Product' : 'Our work'}</span> ${esc((x.caption || '').replace(/ · Outside Concepts Landscaping$/, ''))}</figcaption></figure>`).join('')}</div>` : '')
    + rv.map(r => `<blockquote class="rev">“${esc(r.quote)}”<cite>${esc([r.name, r.town].filter(Boolean).join(', '))}</cite></blockquote>`).join('');
}

// ---------- client presentation (proposal) ----------
function itemKey(it) { return it.kind === 'family' ? 'f:' + it.fam : it.kind === 'planting' ? (it.hedge ? 'hedge' : 'planting') : String(it.svc); }
// materials a client chooses or sees; base, bedding, fabric, joint and similar stay in the internal notes
const CLIENT_MAT = new Set(['seed', 'soil', 'mulch', 'stone', 'edgeBoard', 'edgingBlock', 'pavers', 'border', 'wall', 'wallCaps', 'sod', 'boulders', 'slabUnits', 'timber', 'lights', 'controller']);
function features(it, t, a) {
  if (it.kind === 'planting') {
    // what the level includes first, then the plants (at most 12 lines: a long schedule ends with a count)
    const mats = ((E.priceItem(it, t, opts(a), PIDX).parts[0] || {}).mats) || [], inc = [];
    mats.filter(m => m.fin).forEach(m => inc.push(m.fin === 'soil' ? (it.hedge ? 'Garden blend soil worked in along the hedge' : 'Garden blend soil worked into the bed') : `Bark mulch finish, ${m.depth} in deep`));
    if (mats.some(m => m.kit)) inc.push('Bone meal and fertilizer with every plant');
    if (mats.some(m => m.stake)) inc.push('Trees staked');
    if (it.hedge && hedgeLine(it, t)) inc.unshift(hedgeLine(it, t));
    const pb = plantBullets(it, t), room = 12 - inc.length;
    return inc.concat(pb.length > room ? pb.slice(0, room - 1).concat(`and ${pb.length - room + 1} more plants`) : pb);
  }
  const r = E.priceItem(it, t, opts(a), PIDX), out = [];
  r.parts.forEach(p => {
    const s = E.S[p.sid];
    if (p.mode === 'assess') { out.push('Design and pricing after an on-site assessment'); return; }
    if (s && s.kind === 'unit' && r.parts.length > 1) out.push(s.name.includes('|') ? s.name.split('|').map(x => x.trim()).join(': ') : s.name);
    p.tasks.forEach(x => out.push(plainTask(x.id, x.name))); p.mats.filter(m => CLIENT_MAT.has(String(m.slot || '').split('.')[0]) || m.slot === 'extra' || m.slot === 'custom').forEach(m => out.push(m.name));
    if (!p.tasks.length && !p.mats.length && s && s.kind !== 'unit') out.push(...(s.scope || []).slice(0, 1));
  });
  if (!out.length) r.parts.forEach(p => { const s = E.S[p.sid]; if (s) out.push(...((s.scope || []).slice(0, 1).length ? s.scope.slice(0, 1) : [s.lead]).filter(Boolean)); });
  // drop near-duplicates ("Lawn Topdressing" and "Lawn topdressing mix"): keep the first, plainer line
  const key = x => x.toLowerCase().replace(/[^a-z ]/g, '').replace(/\b(mix|blend|install(ation)?|and|the|a)\b/g, '').replace(/\s+/g, ' ').trim();
  const res = [];
  [...new Set(out)].forEach(x => { const k = key(x); if (!res.some(y => { const ky = key(y); return ky === k || (k.length > 4 && ky.includes(k)) || (ky.length > 4 && k.includes(ky)); })) res.push(x); });
  return res;
}
// Plant warranty: one replacement, on the master's wording and time window. What it depends on follows the answer to
// "Irrigation on these plants": working irrigation, or the watering schedule left with the client.
const PLANT_WARR_IF = { yes: 'as long as the irrigation on them is kept running', no: 'as long as the watering schedule we leave with you is followed' };
function plantWarranty(it) {
  const base = (E.T['PLANT-1G'] || {}).warr || '', cond = PLANT_WARR_IF[(it.q || {}).irr];
  return base && cond ? base.replace(/,?\s*as long as.*$/i, '') + ', ' + cond : base;
}
function guarantees() {
  const g = new Set();
  job.areas.forEach(a => a.items.forEach(it => { if (it.kind === 'planting') { const w = plantWarranty(it); if (w) g.add(w); return; } const t = E.chosenTier(it); tierSvcs(it, t).forEach(sid => { const s = E.S[sid]; (s && s.tasks || []).forEach(tid => { const tk = E.T[tid]; if (tk && tk.warr && !/not guaranteed|^No guarantee/i.test(tk.warr)) g.add(tk.warr); }); }); }));
  return [...g].slice(0, 6);
}
// an added service takes the measurements it uses from the item it pairs with (the same lawn's area), never its extra
// hours, person-hours, depths or haul volume (audit 02: a mowing visit's 1.25 extra hours went onto the aeration)
const CARRY_SKIP = ['extraHours', 'hours', 'exc', 'depth', 'vol', 'visits'];
function carryMeas(src, ni) { const m = {}; fieldsFor(ni).forEach(k => { if (!CARRY_SKIP.includes(k) && src && src.m && +src.m[k] > 0) m[k] = src.m[k]; }); return m; }
function addonsFor(a, it) {
  const have = new Set(job.areas.flatMap(x => x.items.map(itemKey)));
  return (M.addons[itemKey(it)] || []).map(String).filter(k => !have.has(k)).map(k => {
    if (k === 'planting') return { k, name: 'Planting', price: null };
    if (k === 'hedge') return { k, name: 'Hedge', price: null };
    const tmp = newItem(k); tmp.m = carryMeas(it, tmp);
    const r = E.priceItem(tmp, E.chosenTier(tmp), opts(a), PIDX);
    const ok = r.sell > 0 && !r.assess && !r.flags.some(f => /Measurement missing|Enter hours|No labour/.test(f));
    const s0 = E.S[(tierSvcs(tmp, E.chosenTier(tmp)) || [])[0]] || {};
    const start = s0.kind === 'unit' ? Math.max(s0.base || 0, s0.min || 0) : (s0.min || 0);
    return { k, name: targetName(k).replace(' (3 options)', '').replace(/\s*\|\s*/, ': '), price: ok ? r.sell : (start > 0 && !r.assess ? start : null), assess: r.assess };
  });
}
// the delivery and disposal charges actually on the estimate, in the client's words (audit 03: a travel charge read as delivery and disposal)
const andList = l => l.length < 2 ? (l[0] || '') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
function logiWords(t) {
  const on = (t.logi || []).filter(x => x.on && x.sell > 0).map(x => x.key), w = [], any = ks => on.some(k => ks.includes(k));
  if (any(['org', 'orgf', 'agg', 'aggf', 'pal', 'nur', 'excdel'])) w.push('material delivery');
  if (any(['bulkp', 'nurp'])) w.push('material pickup');
  if (any(['exc'])) w.push('equipment rental');
  if (any(['soil', 'conc', 'green', 'dumprun'])) w.push('disposal');
  if (any(['travel'])) w.push('travel to your property');
  return w;
}
function proposalMeasurement(it){
 if(it.svc===478122&&it.m?.count>0){let rows=Number(it.m.rows)||2;return num(it.m.count,0)+' standard 4 × 8 ft bed'+(+it.m.count===1?'':'s')+' · '+num(rows*5.5,1)+' in high'+(it.qa?.['raised.mesh']==='yes'?' · critter mesh':'');}
 const row=job.designImport?.rows?.find(r=>r.id===it.designSource),c=row?OCDesignImport.comparison(row,it):null;
 if(!c)return measureText(it);
 let out=c.current===null?'':num(c.current,0)+' '+c.unit;
 if(c.adjusted)out+=' priced (plan '+num(c.original,0)+' '+c.unit+')';
 if(c.edgeInput!==null)out+=(out?' · ':'')+num(c.edgeInput,0)+' linear ft estimate input';
 if(it.m?.height>0)out+=(out?' · ':'')+num(it.m.height,1)+' ft high';
 return out;
}
function premiumScopeSummary(){return '<div class="premium-summary"><h3>Proposed installation</h3><div class="premium-scope-grid">'+job.areas.flatMap(a=>a.items.map(it=>'<div><b>'+esc(itemTitle(it))+'</b><span>'+esc(proposalMeasurement(it)||'See service details')+'</span></div>')).join('')+'</div></div>'}
function vPresent() {
  const tF = TOT(job, 'F'), tS = TOT(job, 'S'), tP = TOT(job, 'P'), tC = TOT(job);
  const anyTier = job.areas.some(a => a.items.some(it => E.itemTiers(it).length > 1));
  const picks = new Set(); job.areas.forEach(a => a.items.forEach(it => { if (E.itemTiers(it).length > 1) picks.add(E.chosenTier(it)); }));
  const allOn = picks.size === 1 ? [...picks][0] : null;
  // an option whose item is "priced after assessment" can't read cheaper than the option below it: count that item at the highest priced option instead, and show "from"
  const fromAdj = t => { let add = 0; job.areas.forEach(a => a.items.forEach(it => { const ts = E.itemTiers(it); if (!ts.includes(t)) return; const r = E.priceItem(it, t, opts(a), PIDX); if (!r.assess) return; const best = Math.max(0, ...ts.filter(x => x !== t).map(x => { const q = E.priceItem(it, x, opts(a), PIDX); return q.assess ? 0 : q.sell; })); add += Math.max(0, best - r.sell); })); return add * (1 + M.gst); };
  const hasAssess = t => job.areas.some(a => a.items.some(it => { const ts = E.itemTiers(it); if (!ts.includes(t) && ts.length > 1) return false; return E.priceItem(it, ts.includes(t) ? t : ts[0], opts(a), PIDX).assess; }));
  // the sent estimate keeps its date and expiry; anything else is dated today
  const iss = tC.frozen, today = iss ? new Date(iss.at) : new Date(), until = iss && iss.until ? new Date(iss.until) : new Date(today.getTime() + M.valid_days * 864e5);
  const ready = isReady(tC), assessOnly = ready && tC.pre <= 0 && job.areas.some(a => a.items.some(it => E.priceItem(it, E.chosenTier(it), opts(a), PIDX).assess));
  const todo = ready ? [] : (tC.issues || []).filter(x => BLOCK.test(x.msg)).map(x => { const a = job.areas.find(y => y.id === x.aid), it = a && a.items.find(y => y.id === x.iid); return it ? itemTitle(it) : 'Delivery, disposal and travel'; }).filter((v, i, l) => l.indexOf(v) === i);
  const photos = job.areas.flatMap(a => a.photos.filter(id => !(a.hidePhotos || []).includes(id)).map(id => ({ id, a: a.name }))).slice(0, 8);
  const fixed = [], adds = []; const approvedArt=!!job.designImport&&OCDesignImport.approved(job);const compact=approvedArt&&!!job.designImport.artwork.plan&&!job.designImport.artwork.concept&&!anyTier&&job.areas.reduce((n,a)=>n+a.items.length,0)>0&&job.areas.reduce((n,a)=>n+a.items.length,0)<=6&&(job.designImport.artwork.plan.legend||[]).length<=10&&!photos.length&&String(job.wants?.text||'').length<=300;
  const blocks = job.areas.filter(a => a.items.length).map(a => {
    const cards = a.items.map(it => {
      const ts = E.itemTiers(it), ch = E.chosenTier(it), sid = tierSvcs(it, ch)[0], s = E.S[sid] || {};
      const r = E.priceItem(it, ch, opts(a), PIDX);
      addonsFor(a, it).forEach(x => { if (!adds.some(y => y.k === x.k)) adds.push(Object.assign({ a: a.id, from: itemTitle(it) }, x)); });
      if (ts.length === 1) {
        const chx = choicesHtml(a, it, ch, 'cvSel');
        if (!chx) { fixed.push({ it, s, r, a }); return ''; }
        return `<div class="cv-item cv-service cv-single">${bannerHtml(s)}<div class="body"><h2>${esc(itemTitle(it))}</h2><div class="lead">${esc(s.lead || '')}</div>${proposalMeasurement(it)?'<div class="cv-measure">Estimate scope · '+esc(proposalMeasurement(it))+'</div>':''}${OCA.SVC[sid] ? `<ul class="feat key">${OCA.SVC[sid][2].map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}${lookbookHtml([sid])}<div class="choices"><h3>Your choices</h3>${chx}</div></div></div>`;
      }
      let prev = new Set();
      // each level: its own headline points, then either "Everything in <previous>, plus" (only when that is true) or its own list
      let prevT = null;
      const cols = ts.map(t => {
        const f = features(it, t, a), sup = prev.size > 0 && [...prev].every(x => f.includes(x));
        // a planting level with the same plants, sizes and price as the one before it says so (one size in stock)
        const same = it.kind === 'planting' && prevT && sup && f.length === prev.size && Math.abs(E.priceItem(it, t, opts(a), PIDX).sell - E.priceItem(it, prevT, opts(a), PIDX).sell) < 0.005 ? prevT : null;
        const col = { t, same, sup: it.kind !== 'planting' && sup ? prevT : null, f: f.map(x => ({ x, plus: prev.size > 0 && !prev.has(x) })) };
        if (col.sup) col.f = col.f.filter(z => z.plus); else col.f.sort((x, y) => (y.plus ? 1 : 0) - (x.plus ? 1 : 0));
        prev = new Set(f); prevT = t; return col;
      });
      return `<div class="cv-item">${bannerHtml(s)}<div class="body">
        <h2>${esc(itemTitle(it))}</h2><div class="lead">${esc((it.kind === 'family' && OCA.lead(it.fam)) || s.lead || '')}</div>${it.kind === 'family' && OCA.intro(it.fam) ? `<div class="mut" style="margin-top:4px">${esc(OCA.intro(it.fam))}</div>` : ''}
        ${proposalMeasurement(it)?'<div class="cv-measure">Estimate scope · '+esc(proposalMeasurement(it))+'</div>':''}${lookbookHtml([...new Set(ts.flatMap(x => tierSvcs(it, x)))])}${it.kind === 'planting' ? plantBriefHtml(it) + plantStrip(it) + bloomHtml(it, ch) + plantCareHtml(it) : ''}
        <div class="tiers">${cols.map(({ t, f, sup, same }) => `<button class="tier ${t} ${t === ch ? 'on' : ''}" data-act="cvPick" data-a="${a.id}" data-i="${it.id}" data-t="${t}" aria-pressed="${t === ch}">
          <div class="th"><span class="nm">${TN[t]}</span>${t === ch ? '<span class="sel">Selected</span>' : t === 'S' ? '<span class="tag S">Recommended</span>' : ''}</div><div class="what" style="margin-bottom:6px">${esc(tierWhat(it, t))}${E.priceItem(it, t, opts(a), PIDX).recurring ? ' · per visit' : ''}</div>${same ? `<div class="evr">Same as ${TN[same]} for this item</div>` : ''}
          ${(c => c ? `<div class="sm" style="margin:-2px 0 6px">${esc(c[1])}</div><ul class="feat key">${c[2].map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : '')(it.kind === 'family' ? OCA.card(it.fam, t) : null)}${it.kind === 'family' && OCA.card(it.fam, t) ? '' : `${sup ? `<div class="evr">Everything in ${TN[sup]}${f.length ? ', plus:' : ''}</div>` : ''}<ul class="feat">${f.slice(0, it.kind === 'planting' ? 12 : (it.kind === 'family' && OCA.card(it.fam, t) && !sup) ? 4 : 6).map(z => `<li class="${z.plus && !sup ? 'plus' : sup ? 'plus' : ''}">${esc(z.x)}</li>`).join('')}</ul>`}</button>`).join('')}</div>
        ${choicesHtml(a, it, ch, 'cvSel') ? `<div class="choices"><h3>Your ${TN[ch]} choices</h3>${choicesHtml(a, it, ch, 'cvSel')}</div>` : ''}
        ${(s.scope || []).length && it.kind !== 'planting' && !(it.kind === 'family' && OCA.card(it.fam, ch)) ? `<div class="mut" style="margin-top:8px">${esc(s.scope[0])}</div>` : ''}${r.assess ? '<div class="mut">Firm price follows a short on-site assessment.</div>' : ''}${r.tm ? '<div class="mut">Time and materials. The total shown is an estimate.</div>' : ''}</div></div>`;
    }).join('');
    return cards ? `<h2 class="cv-area">${esc(a.name)}</h2>${cards}` : '';
  }).join('');
  const g = guarantees();
  const obs = observations(), days = Math.max(1, Math.ceil(tC.crewDays || 0));
  return `<div class="cv ${compact?'cv-premium':''}">
  <section class="cv-vision"><div class="cover"><div><img class="wm" src="icons/logo-white.png" alt="Outside Concepts Landscaping"><h1>${esc(job.client.name ? 'Landscape proposal for ' + job.client.name : 'Your landscape proposal')}</h1>
    <div class="lead">${esc(addrLine(job.prop, false))}${job.prop.street ? ' · ' : ''}${today.toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })}</div></div>
    ${ready ? '<button class="s o noprint" data-act="print">Save as PDF</button>' : ''}</div>

  ${approvedArt?'<h2 class="cv-area">Your landscape design</h2>'+designArtworkHtml(job):''}${compact?premiumScopeSummary():''}
  ${photos.length || obs.length ? `<h2 class="cv-area">Your property</h2>${photos.length ? `<div class="cv-photos">${photos.map(p => `<figure><img data-photo="${esc(p.id)}" alt="${esc(p.a)}"><figcaption>${esc(p.a)}</figcaption></figure>`).join('')}</div>` : ''}${obs.length ? `<div class="cv-item"><div class="body"><div class="mut">What we noted on site</div><ul>${obs.map(o => `<li>${esc(o)}</li>`).join('')}</ul></div></div>` : ''}` : ''}

  ${job.wants.text || (job.wants.tiles || []).length ? `<h2 class="cv-area">What you asked for</h2><div class="cv-item"><div class="body">${job.wants.text ? `<div class="lead" style="margin:0">“${esc(job.wants.text.trim())}”</div>` : ''}${(job.wants.tiles || []).length ? `<div class="chips" style="margin-top:8px">${job.wants.tiles.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}</div></div>` : ''}

  </section><section class="cv-work">${blocks ? `<h2 class="cv-area" style="font-size:28px">Our recommendation</h2>${anyTier ? `<div class="mut" style="margin:-4px 0 10px">Each part of the work comes in three levels. Tap a level to choose it.</div>` : ''}${blocks}` : ''}
  ${fixed.length ? `<h2 class="cv-area">Also included</h2><div class="cv-item"><div class="body"><ul>${fixed.map(({ it, s, r }) => `<li><b>${esc(itemTitle(it))}</b>${proposalMeasurement(it)?' · '+esc(proposalMeasurement(it)):''}${r.recurring ? ' (per visit)' : ''}${s.lead ? ': ' + esc(s.lead) : ''}${r.assess ? ' (priced after assessment)' : ''}${r.tm ? ' (time and materials)' : ''}</li>`).join('')}</ul></div></div>` : ''}
  ${!job.areas.some(a => a.items.length) ? '<div class="card mut">Add work on the Site tab first.</div>' : ''}

  </section><section class="cv-investment">${(() => { const ex = []; job.areas.forEach(a => a.items.forEach(it => { if (it.kind === 'planting') return; const ch = E.chosenTier(it); const cx = it.kind === 'family' && OCA.excl(it.fam, ch); if (cx) { if (!ex.some(x => x[1] === cx && x[0] === itemTitle(it))) ex.push([itemTitle(it), cx]); return; } tierSvcs(it, ch).forEach(sid => { const s2 = E.S[sid]; const line = s2 && (s2.scope || [])[1]; if (line && !ex.some(x => x[1] === line)) ex.push([itemTitle(it), line]); }); })); const g = []; ex.forEach(([n, l]) => { const y = g.find(z => z[0] === n); if (y) y[1].push(l); else g.push([n, [l]]); });
      return ex.length ? `<h2 class="cv-area">What is and isn't included</h2><div class="cv-item"><div class="body"><ul class="exl">${g.map(([n, ls]) => `<li><b>${esc(n)}.</b> ${ls.map(esc).join(' ')}</li>`).join('')}</ul><div class="mut sm">Anything not listed in your proposal is quoted separately before we start.</div></div></div>` : ''; })()}
  <h2 class="cv-area">Why Outside Concepts</h2>
  <div class="why">
    <div class="cv-item"><div class="body"><h3>You won't have to wonder</h3>If weather, site conditions or a plant's health changes the plan, we tell you first.</div></div>
    <div class="cv-item"><div class="body"><h3>Every visit is an inspection</h3>We watch for broken irrigation, settling paving, drainage problems and hazards, and let you know.</div></div>
    <div class="cv-item"><div class="body"><h3>Done the same way every time</h3>Clear scope, tidy crews and a clean site at the end of each day.</div></div>
  </div>
  ${g.length ? `<div class="cv-item"><div class="body"><h3 style="margin-top:0">Our guarantee</h3><ul>${g.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : ''}
  ${(CO().cred || '').trim() ? `<div class="cv-item"><div class="body"><h3 style="margin-top:0">Credentials</h3><div>${esc(CO().cred.trim())}</div></div></div>` : ''}
  ${(() => { const rv = (CO().reviews || '').split('\n').map(l => l.split('|').map(x => x.trim())).filter(x => x[0]); return rv.length ? `<h3 style="margin:14px 0 6px">What clients say</h3><div class="why">${rv.slice(0, 3).map(([q, n, t]) => `<blockquote class="rev" style="margin:0">“${esc(q.replace(/^["“]|["”]$/g, ''))}”<cite>${esc([n, t].filter(Boolean).join(', '))}</cite></blockquote>`).join('')}</div>` : ''; })()}

  <h2 class="cv-area">What happens after you say yes</h2>
  <div class="cv-item"><div class="body"><ol class="steps">
    <li><b>Official estimate.</b> It arrives by email from Homeworks for you to review and accept.</li>
    <li><b>Scheduling.</b> We confirm a start date we can keep, and tell you right away if weather moves it.</li>
    <li><b>On site.</b> ${ready ? `About ${days} working day${days > 1 ? 's' : ''} for the work shown` : 'We confirm how long it takes with the final price'}${tC.tm ? `. Time-and-materials work needs a ${Math.round(M.tm_deposit * 100)}% deposit before it starts` : ''}.</li>
    <li><b>Walkthrough.</b> We review the finished work with you and leave the site clean.</li>
    <li><b>Follow-up.</b> We check in afterwards and stand behind the guarantee above.</li>
  </ol></div></div>

  ${tC.frozen ? `<div class="mut" style="margin:4px 0 10px">Estimate${tC.frozen.number ? ' #' + esc(tC.frozen.number) : ''}, prepared ${esc(new Date(tC.frozen.at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' }))}. To change a level, we reissue it.</div>` : ''}
  ${anyTier && ready && !tC.frozen ? `<h2 class="cv-area" style="font-size:28px">Your investment</h2><div class="tiers" style="margin:0 0 10px">${[['F', tF], ['S', tS], ['P', tP]].map(([t, x]) => `<button class="tier ${t} ${allOn === t ? 'on' : ''}" data-act="cvAll" data-t="${t}"><div class="nm">${TN[t]}${t === 'S' ? ' <span class="tag S">Recommended</span>' : ''}</div><div class="pr">${hasAssess(t) ? '<span class="sm" style="font-weight:400">from </span>' : ''}${money0(x.total + fromAdj(t))}</div><div class="what">${{ F: 'Practical, durable choices', S: 'Our recommended finish', P: 'Premium materials and finishes' }[t]}${hasAssess(t) ? '. Custom work is priced after a short assessment.' : ''}</div></button>`).join('')}</div>
   <div class="mut">Totals include GST${logiWords(tC).length ? ', ' + andList(logiWords(tC)) : ''}. Choose one level for everything, or mix and match above.</div>` : ''}
  ${!anyTier && ready && logiWords(tC).length ? `<div class="mut" style="margin-top:6px">Includes GST, ${andList(logiWords(tC))}.</div>` : ''}
  ${!ready ? `<div class="cv-total prov"><div><div>Your selection</div><b>Price to follow</b></div><div class="sm">This is the scope we discussed. ${todo.length} part${todo.length === 1 ? ' is' : 's are'} still to be measured or priced (${esc(andList(todo))}), so the final price, timing and expiry date follow with your estimate.</div></div>`
   : assessOnly ? `<div class="cv-total"><div><div>Your selection</div><b>Priced after a free on-site assessment</b></div><div class="sm">We confirm the price once we have assessed the work on site.</div></div>`
   : `<div class="cv-total"><div><div>Your selection</div><b class="money">${money(tC.total)}</b> <span>incl. GST</span></div><div class="sm">Valid until ${until.toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })}.${tC.plan > 0 ? ` Includes the ${money0(tC.plan)} design and proposal fee, credited in full when you go ahead.` : tC.plan < 0 ? ` Your ${money0(-tC.plan)} design and proposal fee is credited in this price.` : ''}${tC.winter ? ` Includes our ${Math.round(WINTER_PCT * 100)}% winter rate for flexible scheduling.` : ''}${tC.tm ? ` Time and materials deposit ${money(tC.deposit)}.` : ''}</div></div>`}

  ${adds.length ? `<h2 class="cv-area cv-add-heading">Often added</h2><div class="adds">${adds.slice(0, 6).map(x => `<div class="cv-item"><div class="body"><b>${esc(x.name)}</b><div class="mut sm">Pairs with ${esc(x.from)}</div><div class="pr2">${x.price ? 'from ' + money0(x.price * (1 + M.gst)) : x.assess ? 'Priced at a site visit' : 'Priced on request'}</div><button class="s o noprint" data-act="cvAdd" data-a="${x.a}" data-k="${esc(x.k)}">Add to my estimate</button></div></div>`).join('')}</div>` : ''}
  <div class="cv-foot"><img src="icons/logo-full.png" alt="Outside Concepts Landscaping"><div class="sm mut">Outside Concepts Landscaping Ltd · outsideconcepts.ca · office@outsideconcepts.ca${(CO().phone || '').trim() ? ' · ' + esc(CO().phone.trim()) : ''}</div>${CO().review ? `<a class="sm" href="${esc(CO().review)}" target="_blank" rel="noopener">Read our Google reviews</a>` : ''}</div></section></div>`;
}

// ---------- Homeworks payload ----------
// Homeworks text fields are formatted (HTML): plain line breaks collapse into one paragraph there.
function scopeText(s, p, extraBullets) {
  const lines = [];
  if (s.lead) lines.push(s.lead);
  (extraBullets || s.scope || []).forEach(b => lines.push('• ' + b));
  if (p && p.tasks && p.tasks.length) lines.push('Includes: ' + [...new Set(p.tasks.map(t => plainTask(t.id, t.name)))].join('; ') + '.');
  if (p && p.mats && p.mats.length) lines.push('Materials: ' + [...new Set(p.mats.map(m => m.name))].join('; ') + '.');
  if (p && p.mode === 'assess') lines.push('Price confirmed after an on-site assessment.');
  if (p && p.mode === 'tm') lines.push('Time and materials. This line is an estimate.');
  return lines.join('\n');
}
// the service card as Homeworks shows it: banner, lead, service scope. The live card replaces this at upload.
function cardHtml(s) {
  if (!s) return '';
  return (s.img ? `<figure class="align-center"><img width="800" src="${esc(s.img)}" alt="${esc(s.name || '')}" style="display:block;width:100%;max-width:800px;height:auto;"></figure>` : '')
    + (s.lead ? `<p><strong>${esc(s.lead)}</strong></p>` : '')
    + ((s.scope || []).length ? `<h3>Service scope</h3><ul>${s.scope.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : '');
}
// client-facing: only the size that defines what is priced; depths, quantities and hours stay internal
// Sharecost delivery zones by driving distance: Zone 1 to North Nanoose Bay, Zone 2 to Whiskey Creek (sharecost.ca/delivery/zones)
const ZONE_BY_TOWN = { nanaimo: 1, lantzville: 1, 'nanoose bay': 1, nanoose: 1, fairwinds: 1, parksville: 2, 'qualicum beach': 2, qualicum: 2, errington: 2, coombs: 2, 'french creek': 2, 'bowser': 3, 'deep bay': 3 };
function zoneFor(j) { if (!j) return 1; if (j.settings.zone) return +j.settings.zone; const c = (j.prop.city || '').trim().toLowerCase(); return ZONE_BY_TOWN[c] || 1; }
const MEAS_TXT = { area: v => `${num(v, 0)} sq ft`, len: v => `${num(v, 0)} linear ft`, height: v => `${num(v, 1)} ft high`, zones: v => `${num(v, 0)} zone${+v === 1 ? '' : 's'}` };
function measureText(it) { return Object.entries(it.m || {}).filter(([k, v]) => MEAS_TXT[k] && v !== '' && v != null && +v > 0).map(([k, v]) => MEAS_TXT[k](+v)).join(', '); }
const li = x => `<li>${x}</li>`;
// "Your estimate": what this line covers on this property, filled from the site walk
function estRows(a, it, t, parts, r) {
  const rows = [], P = parts || [];
  if (a && a.name) rows.push(`<strong>Area:</strong> ${esc(a.name)}`);
  const mt = measureText(it); if (mt) rows.push(`<strong>Measured:</strong> ${esc(mt)}`);
  if (it.kind === 'planting') {
    const br = plantBrief(it);
    if (br.hedge) rows.push(`<strong>Hedge:</strong> ${esc(br.hedge + (hedgeWhen(it, t) ? '. ' + hedgeWhen(it, t) : ''))}`);
    if (br.theme) rows.push(`<strong>Garden style:</strong> ${esc(br.theme)}`);
    if (br.site.length) rows.push(`<strong>Chosen for:</strong> ${esc(br.site.join(', '))}`);
    const inc = features(it, t, job.areas.find(a => a.items.includes(it))).filter(x => !plantBullets(it, t).includes(x) && !/^and \d+ more plants$/.test(x));
    if (inc.length) rows.push(`<strong>Included:</strong> ${esc(inc.join('; '))}`);
    const pb = plantBullets(it, t); if (pb.length) rows.push(`<strong>Plants:</strong> ${esc(pb.join('; '))}`);
    const bs = bloomSpan(it, t); if (bs) rows.push(`<strong>In flower:</strong> ${esc(bs)}`);
    const care = plantCare(it); if (care.water.length) rows.push(`<strong>Watering schedule:</strong> ${esc(care.water.join('; '))}`);
    rows.push(`<strong>Substitutions:</strong> ${esc(care.notes[0])}`);
  }
  if (P.length > 1) rows.push(`<strong>Services:</strong> ${esc([...new Set(P.map(p => { const s = E.S[p.sid]; return s ? s.name.split('|')[0].trim() : ''; }).filter(Boolean))].join('; '))}`);
  const sel = [...new Set(P.flatMap(p => designMaterialSummary(it,p.sid)||OCC.groups(p.sid).length || OCC.FIXED[p.sid] ? designChoiceSummary(it,t,p.sid) : []))];
  if (sel.length) rows.push(`<strong>Your selections:</strong> ${esc(sel.join('; '))}`);
  const live = P.filter(p => p.mode !== 'assess');
  const inc = [...new Set(live.flatMap(p => p.tasks.map(x => plainTask(x.id, x.name))))]; if (inc.length) rows.push(`<strong>Includes:</strong> ${esc(inc.join('; '))}`);
  const mats = [...new Set(live.flatMap(p => p.mats.filter(m => CLIENT_MAT.has(String(m.slot || '').split('.')[0]) || m.slot === 'extra' || m.slot === 'custom').map(m => m.name)))];
  if (mats.length) rows.push(`<strong>Materials:</strong> ${esc(mats.join('; '))}`);
  if (P.some(p => p.mode === 'assess')) { const w = assessPrice(E.S[P.find(p => p.mode === 'assess').sid]); rows.push(P.length > 1 ? `Part of this service is priced after an on-site assessment (${w} assessment visit).` : `Price confirmed after an on-site assessment (${w} assessment visit).`); }
  if (P.some(p => p.mode === 'tm')) rows.push('Time and materials: this line is an estimate. We confirm with you before going over it.');
  if (r && r.recurring) rows.push(`<strong>Visits:</strong> price is per visit${r.visits > 1 ? `, ${r.visits} visits` : ''}.`);
  return rows;
}
const estHtml = rows => rows.length ? `<h3>Your estimate</h3><ul>${rows.map(li).join('')}</ul>` : '';

// internal notes: one block per area and service, selected level in full, other levels on one line
function notesHtml(blocks) {
  return blocks.map(b => (b.h ? `<h3>${esc(b.t)}</h3>${b.sub ? `<p><em>${esc(b.sub)}</em></p>` : ''}` : `<p><strong>${esc(b.t)}</strong>${b.sub ? ' · ' + esc(b.sub) : ''}</p>`) + (b.li && b.li.length ? `<ul>${b.li.map(x => typeof x === 'string' ? li(esc(x)) : `<li>${esc(x.t)}<ul>${x.k.map(y => li(esc(y))).join('')}</ul></li>`).join('')}</ul>` : '')).join('');
}
function notesText(blocks) {
  return blocks.map(b => [(b.h ? b.t.toUpperCase() : b.t) + (b.sub ? ' · ' + b.sub : '')].concat((b.li || []).flatMap(x => typeof x === 'string' ? ['  - ' + x] : ['  - ' + x.t].concat(x.k.map(y => '      ' + y)))).join('\n')).join('\n\n');
}
// These are job quantities. Stock, packs and supplier approvals stay in ATLAS.
function materialBasis(m) {
  const need = num(m.q, 3), basis = num(m.ord, 3);
  const extra = need === basis ? '' : ' · priced for ' + basis + ' ' + m.unit;
  return 'need ' + need + ' ' + m.unit + extra + ' · check stock and packs in ATLAS before buying';
}
function partNote(p) {
  const s = E.S[p.sid] || { name: p.sid, unit: '' };
  return { t: `${s.name} (${p.sid}) · ${p.mode}${p.unitQty ? ' · ' + num(p.unitQty, 2) + ' ' + s.unit : ''}${p.cal ? ' · calibrated ×' + num(p.cal, 2) : ''}${p.factor && p.factor !== 1 ? ' · factor ×' + num(p.factor, 2) : ''} · ${num(p.ph, 2)} h · labour ${money(p.lab)} · materials ${money(p.mat)}`,
    k: p.tasks.map(x => `Task ${x.id}: ${num(x.q, 2)} ${x.unit} → ${num(x.effectiveH ?? x.h, 2)} h @ ${money(x.rate)}${x.factor !== 1 ? ' ×' + num(x.factor, 2) : ''}`)
      .concat(p.mats.map(m => `Material ${m.id} ${m.name}: ${materialBasis(m)}${m.cost != null ? ' · cost ' + money(m.cost) + ' · sell ' + money(m.sell) : ' · NO PRICE'}`)) };
}
const NEXT_UP = { F: 'S', S: 'P' };
// crew sheet: tasks and materials for the chosen options, no prices; pasted into the job's visit notes once the estimate is accepted
function crewSheet(j) {
  const tot = TOT(j, null, true), blocks = [], order = {};
  const addOrd = (k, name, unit, q) => { const o = order[k] = order[k] || { name, unit, q: 0 }; o.q += +q || 0; };
  j.areas.forEach(a => {
    if (!a.items.length) return;
    const o = optsJ(j, a);
    blocks.push({ h: 1, t: a.name, sub: a.notes || '', li: [] });
    a.items.forEach(it => {
      const ch = E.chosenTier(it), r = E.priceItem(it, ch, o, PIDX), tl = ch && ch !== 'X' ? ' | ' + TN[ch] : '';
      const b = { t: itemTitle(it) + tl, sub: `${num(r.ph, 1)} h${r.recurring ? ' per visit' : ''}${r.tm ? ' · time and materials: log the hours' : ''}`, li: [] };
      const mt = measureText(it); if (mt) b.li.push('Measured: ' + mt);
      if (it.kind === 'planting') {
        const br = plantBrief(it);
        if (br.hedge) b.li.push('Hedge: ' + br.hedge);
        if (br.theme) b.li.push('Garden style: ' + br.theme);
        if (br.site.length) b.li.push('Planned for: ' + br.site.join(', '));
        if (br.bed) b.li.push('Bed area: ' + br.bed + ' sq ft');
        if (br.irr) b.li.push('Watering: ' + br.irr);
        const pl = r.parts[0].mats.filter(m => m.id === 'GTN').map(m => { const nm = `${m.name} ${m.pot}${m.size && m.size !== '-' ? ' ' + m.size : ''}`; addOrd('plant:' + nm, nm, 'each', m.q); return `${m.q} × ${nm}${m.orderIn ? ' (order in)' : ''}`; });
        if (pl.length) b.li.push({ t: 'Plants', k: pl });
        const kit = r.parts[0].mats.filter(m => m.kit), other = r.parts[0].mats.filter(m => m.fin || m.stake);
        kit.concat(other).forEach(m => addOrd('pl:' + m.id, m.name, m.unit, Math.round(m.q * 100) / 100));
        if (kit.length) b.li.push('With every plant: ' + kit.map(m => m.name).join(' and '));
        r.parts[0].parts.filter(x => x.extra).forEach(x => b.li.push(x.name));
      } else {
        const tk = [], ms = [];
        r.parts.forEach(p => {
          if (designMaterialSummary(it,p.sid)||OCC.groups(p.sid).length || OCC.FIXED[p.sid]) { const sel = designChoiceSummary(it,ch,p.sid); if (sel.length) b.li.push('Selections: ' + sel.join('; ')); }
          // crew wording (the master's task names), not the client wording; a service priced by size lists itself
          const t1 = (p.tasks || []).filter(x => x.h > 0.005).map(x => `${x.name}: ${num(x.q, 1)} ${x.unit} · ${num(x.h, 1)} h`);
          if (!t1.length && p.ph > 0 && r.parts.length > 1) t1.push(`${(E.S[p.sid] || {}).name || p.sid}${p.unitQty ? ': ' + num(p.unitQty, 1) + ' ' + ((E.S[p.sid] || {}).unit || '') : ''} · ${num(p.ph, 1)} h`);
          tk.push(...t1);
          (p.mats || []).filter(m => m.ord > 0).forEach(m => { addOrd(m.id || m.name, m.name, m.unit, m.ord); ms.push(`${m.name}: ${num(m.ord, 2)} ${m.unit}`); });
        });
        if (tk.length) b.li.push({ t: 'Tasks', k: tk });
        if (ms.length) b.li.push({ t: 'Materials before stock deductions', k: ms });
        const qs = OCQ.summary(it, E); if (qs.length) b.li.push('Site: ' + qs.join('; '));
      }
      const ck = Object.entries(it.chk || {}).flatMap(([sid, l]) => { const s2 = E.S[sid]; return s2 ? l.map(i => s2.record[i]).filter(Boolean) : []; });
      if (ck.length) b.li.push('Recorded on site: ' + ck.join('; '));
      if (it.note) b.li.push('Note: ' + it.note);
      // the upgrade goes to Homeworks as an optional line: say what changes if the client takes it
      const up = NEXT_UP[ch];
      if (up && E.itemTiers(it).includes(up)) { const r2 = E.priceItem(it, up, o, PIDX); if (r2.sell > r.sell + 0.5) { const m2 = r2.parts.flatMap(p => (p.mats || []).filter(m => m.ord > 0).map(m => `${m.name} ${num(m.ord, 2)} ${m.unit}`)); b.li.push(`If the client upgrades to ${TN[up]}: ${num(r2.ph, 1)} h${m2.length ? '; materials: ' + m2.join(', ') : ''}`); } }
      blocks.push(b);
    });
  });
  const ord = Object.values(order).filter(x => x.q > 0);
  if (ord.length) blocks.push({ h: 1, t: 'Job quantities before stock deductions · confirm packs and costs in ATLAS before buying', li: ord.map(x => `${x.name}: ${num(x.q, 2)} ${x.unit}`) });
  const lg = (tot.logi || []).filter(x => x.on && x.key !== 'travel' && !/fuel/i.test(x.label) && (x.sell > 0 || x.q > 0));
  if (lg.length) blocks.push({ h: 1, t: 'Deliveries and disposal', li: lg.map(x => `${x.label}: ${num(x.q, 2)} ${x.unit}`) });
  const head = { h: 1, t: 'Crew sheet', sub: [j.client.name, addrLine(j.prop, false)].filter(Boolean).join(' · '), li: [`${num(tot.ph, 1)} person-hours · about ${num(tot.crewDays, 1)} days for a crew of ${j.settings.crew}`].concat(j.prop.notes ? ['Property: ' + j.prop.notes] : []) };
  const all = [head].concat(blocks);
  return { html: notesHtml(all), text: notesText(all) };
}
let CBN = null; const CARD_BY_NAME = () => (CBN && CBN.src === E.S) ? CBN.map : (CBN = { src: E.S, map: Object.fromEntries(Object.entries(E.S).map(([sid, s]) => [String(s.name || '').toLowerCase(), +sid])) }).map;
// estimate title built from the work on it; used until the user types their own
// the biggest pieces of work first, by their short name ("Hedge Care", not "Hedge Care | Trimming & Shaping")
function autoTitle(j) {
  const xs = [];
  j.areas.forEach(a => { const o = optsJ(j, a); a.items.forEach(it => { let v = 0; try { v = E.priceItem(it, E.chosenTier(it), o, PIDX).sell || 0; } catch (e) { } xs.push([itemTitle(it).split(' | ')[0], v]); }); });
  xs.sort((x, y) => y[1] - x[1]);
  return [...new Set(xs.map(x => x[0]))].slice(0, 3).join(' | ') || (j.plan === 'charge' ? 'Design and detailed proposal' : '');
}
function upgradeOk(it, t, delta) {
  const had = Object.prototype.hasOwnProperty.call(it, 'pick'), keep = it.pick, base = TOT(job, null, true); let alt;
  it.pick = t; try { alt = TOT(job, null, true); } finally { if (had) it.pick = keep; else delete it.pick; }
  return isReady(alt) && Math.abs((alt.pre - base.pre) - delta) < 0.005;
}
function buildPayload() {
  const lines = [], blocks = [], tot = TOT(job, null, true); // the lines as priced now, with the amounts that go with them
  let sort = 0;
  job.areas.forEach(a => {
    const o = opts(a);
    const fx = Object.entries(a.f).filter(([k, v]) => M.factors[k][v] !== 1).map(([k, v]) => `${k} ${v} ×${M.factors[k][v]}`).join(', ');
    if (a.items.length || a.notes) blocks.push({ h: 1, t: a.name, sub: 'site: ' + (fx || 'standard') + (a.notes ? ' · ' + a.notes : ''), li: [] });
    a.items.forEach(it => {
      const ts = E.itemTiers(it), ch = E.chosenTier(it), title = itemTitle(it);
      const offs = []; let cur = null;
      const chSell = ch && ch !== 'X' ? E.priceItem(it, ch, o, PIDX).sell : 0;
      ts.forEach(t => {
        const r = E.priceItem(it, t, o, PIDX);
        const tierLabel = t === 'X' ? '' : TN[t];
        // to Homeworks: the chosen level plus the next level up as an optional line; internal notes still list every level
        // ...unless the estimate carries a job-level amount worked out on the chosen level (winter rate, job minimum): switching
        // a line in Homeworks would leave that amount wrong, so the upgrade is offered from the app and the estimate reissued (audit 05)
        // ...and only if switching it on in Homeworks (and the chosen line off) gives exactly what choosing it here gives: the
        // whole estimate is worked out again with that level, overlaps, credit, delivery and minimum included (repair register 10)
        const sendIt = t === ch || t === 'X' || (t === NEXT_UP[ch] && r.sell > chSell + 0.5 && !tot.winter && !tot.top && upgradeOk(it, t, r.sell - chSell));
        if (!sendIt) { /* internal notes only */ }
        else if (it.kind === 'planting') {
          const sid = 474944, S0 = E.S[sid];
          const est = estHtml(estRows(a, it, t, null, r));
          lines.push({ itemId: sid, name: `${title} | ${tierLabel}`, description: cardHtml(S0) + est, est, price: r.sell, quantity: 1, taxPercent1: 5, budgetedHours: +r.ph.toFixed(2), include: t === ch, area: a.name, tier: t, sortOrder: sort++ });
        } else if (r.parts.length > 1) {
          // a multi-part service goes as one line: its own card if Homeworks has one for this level, otherwise its first part's card
          const nm = `${title}${tierLabel ? ' | ' + tierLabel : ''}`, own = CARD_BY_NAME()[nm.toLowerCase()];
          const sid = own || r.parts[0].sid, est = estHtml(estRows(a, it, t, r.parts, r));
          lines.push({ itemId: sid, name: nm, card: !!own, description: cardHtml(E.S[sid]) + est, est, price: r.sell, quantity: r.visits || 1, taxPercent1: 5, budgetedHours: +r.parts.reduce((x, p) => x + p.ph, 0).toFixed(2), include: t === ch || t === 'X', area: a.name, tier: t, assess: r.parts.some(p => p.mode === 'assess'), sortOrder: sort++ });
        } else {
          // a service that has left the price data: the line is shown as such (the estimate is held), never a crash
          if (!r.parts.length) return;
          const p = r.parts[0], s = E.S[p.sid] || { name: it.label || 'Service no longer in the price data', local_card: true, missing: true }, est = estHtml(estRows(a, it, t, [p], r));
          // a service redefined in the app (Premier patio and wall) keeps its own name and text instead of the old Homeworks card's
          lines.push({ itemId: s.missing ? null : p.sid, name: it.label ? it.label : s.local_card ? s.name : it.kind === 'family' ? `${title} | ${tierLabel}` : s.name, card: !s.local_card, local: !!s.local_card, description: cardHtml(s) + est, est, price: r.sell, quantity: r.visits || 1, taxPercent1: 5, budgetedHours: +p.ph.toFixed(2), include: t === ch || t === 'X', area: a.name, tier: t, assess: p.mode === 'assess', sortOrder: sort++ });
        }
        if (t !== ch && t !== 'X') { offs.push(`${tierLabel} ${money(r.sell)} · ${num(r.ph, 1)} h`); return; }
        const b = { t: `${title}${tierLabel ? ' | ' + tierLabel : ''}`, sub: `selected · ${money(r.sell)} · ${num(r.ph, 2)} h${r.recurring ? ' · per visit' + (r.visits > 1 ? ', ' + r.visits + ' visits' : '') : ''}`, li: [] };
        if (r.flags.length) b.li.push('CHECK: ' + r.flags.join('; '));
        const mm = Object.entries(it.m || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k} ${v}`).join(', ');
        if (mm) b.li.push('Measurements: ' + mm);
        if (it.kind === 'planting') {
          const p = r.parts[0], br = plantBrief(it);
          if (br.hedge || br.theme || br.site.length || br.bed || br.irr) b.li.push('Planting brief: ' + [br.hedge && 'hedge ' + br.hedge + ' (' + (hedgeKind(it).sp) + ' ft apart, strip ' + it.q.bed + ' sq ft)', br.theme && 'style ' + br.theme, br.site.join(', '), br.bed && 'bed ' + br.bed + ' sq ft', br.irr].filter(Boolean).join(' · '));
          if (PL && PL.stock_date) b.li.push('Green Thumb stock list of ' + PL.stock_date + (p.cal ? ' · planting hours calibrated ×' + num(p.cal, 2) : ''));
          p.mats.filter(m => m.id !== 'GTN').forEach(m => b.li.push(`${m.kit ? 'Install kit' : m.fin ? 'Finish' : 'Staking'} ${m.name}: ${num(m.q, 2)} ${m.unit} · cost ${money(m.cost)} · sell ${money(m.sell)}`));
          p.mats.filter(m => m.id === 'GTN').forEach(m => b.li.push(`${m.q} × ${m.name} ${m.pot}${m.size && m.size !== '-' ? ' ' + m.size : ''} · cost ${money(m.cost)} · sell ${money(m.sell)} · ${num(m.h, 2)} h each${m.floor ? ' (hedge minimum by height)' : ''}${m.orderIn ? ' · ORDER IN' : m.q > m.stock ? ' · STOCK ' + m.stock : ''}`));
          p.parts.forEach(x => b.li.push(`Labour ${x.name}: ${x.extra ? (x.count ? x.count + ' trees · ' : '') : x.count + ' plants · '}${num(x.ph, 2)} h · ${money(x.lab)}`));
        } else {
          r.parts.forEach(p => { if (designMaterialSummary(it,p.sid)||OCC.groups(p.sid).length || OCC.FIXED[p.sid]) b.li.push('Selections: ' + designChoiceSummary(it,t,p.sid).join('; ')); b.li.push(partNote(p)); });
          const qs = OCQ.summary(it, E); if (qs.length) b.li.push('Site answers: ' + qs.join('; '));
        }
        const ck = Object.entries(it.chk || {}).flatMap(([sid, l]) => { const s2 = E.S[sid]; return s2 ? l.map(i => s2.record[i]).filter(Boolean) : []; });
        if (ck.length) b.li.push('Recorded on site: ' + ck.join('; '));
        if (it.note) b.li.push('Note: ' + it.note);
        blocks.push(b); cur = b;
      });
      if (offs.length && cur) cur.li.push('Options (off): ' + offs.join('; '));
    });
  });
  const lgOn = (tot.logi || []).filter(x => x.on && x.sell > 0);
  if (lgOn.length) {
    lines.push({ itemId: null, name: 'Delivery, disposal and travel', description: `<p>Material delivery, equipment rental, fuel surcharges, dump fees and travel for the selected options:</p><ul>${lgOn.map(x => li(esc(x.label))).join('')}</ul>`, price: tot.logiSum, quantity: 1, taxPercent1: 5, budgetedHours: +tot.logiHours.toFixed(2), include: true, area: '', tier: 'X', sortOrder: sort++ });
    blocks.push({ h: 1, t: 'Delivery and disposal', sub: 'for the selected options; recheck if the client switches options', li: lgOn.map(x => `${x.id} ${x.label}: ${num(x.q, 2)} ${x.unit} × ${money(x.unitPrice)} = ${money(x.sell)} · ${x.why}`) });
  }
  if (tot.plan > 0) lines.push({ itemId: null, name: 'Design and detailed proposal', description: '<p>A measured plan and a detailed written proposal for your project, prepared after your free site visit. Credited in full to the project when you go ahead.</p>', price: +tot.plan.toFixed(2), quantity: 1, taxPercent1: 5, budgetedHours: 0, include: true, area: '', tier: 'X', sortOrder: sort++ });
  if (tot.plan < 0) lines.push({ itemId: null, name: 'Plan fee credit', description: '<p>The design and proposal fee you paid, credited in full to this project.</p>', price: +tot.plan.toFixed(2), quantity: 1, taxPercent1: 5, budgetedHours: 0, include: true, area: '', tier: 'X', sortOrder: sort++ });
  if (tot.winter < 0) lines.push({ itemId: null, name: `Winter rate: ${Math.round(WINTER_PCT * 100)}% off`, description: '<p>For flexible winter scheduling: we book the work between November and March on dry days that suit our crew, and confirm each day with you ahead of time.</p>', price: +tot.winter.toFixed(2), quantity: 1, taxPercent1: 5, budgetedHours: 0, include: true, area: '', tier: 'X', sortOrder: sort++ });
  if (tot.top > 0) lines.push({ itemId: null, name: 'Job minimum', description: tot.floorSvc ? '<p>Minimum charge for a visit with ' + esc(((E.S[tot.floorSvc] || {}).name || 'this service').toLowerCase()) + ' (waived with regular mowing).</p>' : '<p>Minimum charge for one-time work. Regular visits are charged at their own price.</p>', price: +tot.top.toFixed(2), quantity: 1, taxPercent1: 5, budgetedHours: 0, include: true, area: '', tier: 'X', sortOrder: sort++ });
  const cf = confidence(job);
  const sum = [`Selected total ${money(tot.pre)} + GST ${money(tot.gst)} = ${money(tot.total)}`, `${num(tot.ph, 1)} person-hours · ${num(tot.crewDays, 1)} crew days (crew of ${job.settings.crew})`,
    `Pricing confidence ${Math.round(cf.score * 100)}%${cf.prov ? ' · ' + num(cf.prov, 1) + ' h on unchecked low-confidence rates' : ''}`];
  if (cf.mats.length) sum.push('Unconfirmed prices: ' + cf.mats.join('; '));
  const reviewedPrices = cf.materials.filter(x => x.reviewed);
  if (reviewedPrices.length) sum.push('Unusual supplier prices reviewed for this estimate only: ' + reviewedPrices.map(x => x.name + ' ' + money(x.price) + '/' + x.unit + ': ' + x.review.reason).join('; '));
  { const conf = cf.materials.filter(x => x.confirmed); if (conf.length) sum.push('Prices confirmed: ' + conf.map(x => `${x.name} ${money(x.price)}/${x.unit}${x.book != null ? ' (book ' + money(x.book) + ')' : ''}`).join('; '));
    const chk = cf.labour.filter(x => x.checked); if (chk.length) sum.push('Labour rates checked on site: ' + chk.map(x => `${x.name} ${num(x.hrs, 1)} h`).join('; ')); }
  const adjusted = cf.labour.filter(x => x.info?.adjustment);
  if (adjusted.length) sum.push('Estimate-only labour adjustments: ' + adjusted.map(x => `${x.name} (${x.area}): ${num(x.info.baselineH,2)} → ${num(x.hrs,2)} person-hours`).join('; '));
  const flagged = Object.values(job.rateReviews || {});
  if (flagged.length) sum.push('MASTER RATE REVIEW (not approved catalogue changes): ' + flagged.map(x => `${x.task} / ${x.service}: ${num(x.quantity,2)} ${x.unit}; Master ${num(x.baselineHours,2)} h; reviewed ${num(x.proposedHours,2)} h`).join('; '));
  if ((tot.logi || []).some(x => x.waived)) sum.push('Travel waived: switched off on the estimate');
  if (tot.logiHours) sum.push(`Includes ${num(tot.logiHours, 2)} person-hours of pickups and dump runs (on the Delivery, disposal and travel line)`);
  if (job.override && cf.score < CONF_GATE) sum.push(`SENT UNDER 95% (${Math.round(cf.score * 100)}%): ${job.override.reason}`);
  if (tot.flags.length) sum.push('CHECK: ' + tot.flags.join(' | '));
  if (job.prop.notes) sum.push('Property: ' + job.prop.notes);
  if (job.notes) sum.push('Job notes: ' + job.notes);
  const all = [{ h: 1, t: 'Estimator summary', li: sum }].concat(blocks, [{ t: 'Built with', sub: `Outside Concepts estimator ${APP_VERSION} · data ${M.version} · L${job.settings.level} · hourly pricing: ${job.settings.hourly}` }]);
  const anyTm = tot.tm > 0, anyAssess = lines.some(l => l.assess);
  const optional = lines.some(l => !l.include);
  const terms = [`Estimate valid ${M.valid_days} days.` + (optional ? ' Optional lines show the next level up for a service. To upgrade, switch the optional line on and the line above it off.' : (tot.winter || tot.top) && job.areas.some(a => a.items.some(it => E.itemTiers(it).length > 1)) ? ' To change a level, ask us and we will reissue the estimate with the new price.' : '')];
  if (anyAssess) terms.push(E.assessFee() ? `Lines marked for assessment carry a ${money0(E.assessFee())} assessment fee; the firm price follows the assessment.` : 'Lines marked for assessment are priced after a free on-site assessment; the firm price follows the assessment.');
  if (anyTm) terms.push('Time and materials lines are estimates, not fixed prices. We will confirm with you before going over the estimate. A 50% deposit is required before time and materials work starts.');
  if (tot.plan > 0) terms.push(`The ${money0(PLAN_FEE)} design and proposal fee is credited in full to the project when you go ahead.`);
  if (tot.plan < 0) terms.push(`The ${money0(-tot.plan)} design and proposal fee already paid is credited on this estimate.`);
  if (tot.winter) terms.push(`The ${Math.round(WINTER_PCT * 100)}% winter rate applies to work scheduled between November and March on days that suit our crew. We confirm each day with you ahead of time.`);
  if (tot.winter) sum.push(`Winter rate: ${money(tot.winter)} (${Math.round(WINTER_PCT * 100)}% off; book Nov to Mar on slow, dry days)`);
  if (tot.plan) sum.push(tot.plan > 0 ? `Plan fee charged: ${money(tot.plan)} (credit it on the project estimate)` : `Plan fee credited: ${money(-tot.plan)}`);
  const obs = observations(), crew = crewSheet(job);
  return {
    title: job.title || autoTitle(job) || (job.plan === 'charge' ? 'Design and detailed proposal' : 'Landscape estimate'),
    notes: (job.wants.text ? `<p><strong>Your request</strong></p><p>${esc(job.wants.text.trim()).replace(/\n+/g, '<br>')}</p>` : '') + (obs.length ? `<p><strong>What we noticed on site</strong></p><ul>${obs.map(o => li(esc(o))).join('')}</ul>` : '') + '<p>Prepared on site by Outside Concepts Landscaping.</p>',
    terms: terms.map(t => `<p>${esc(t)}</p>`).join(''),
    internalNotes: notesHtml(all) + '<hr>' + crew.html, internalText: notesText(all), crewText: crew.text,
    lines, totals: { list: +tot.list.toFixed(2), sub: +tot.sub.toFixed(2), top: +tot.top.toFixed(2), pre: +tot.pre.toFixed(2), gst: +tot.gst.toFixed(2), total: +tot.total.toFixed(2), hours: +tot.ph.toFixed(2), deposit: +tot.deposit.toFixed(2) },
  };
}

// Planning evidence lives only on this device. Never pass it to pricing, proposals or Homeworks.
let FIELD_PLAN=null;
function bookSerial(){return Number(/-R(\d+)$/.exec(M.built)?.[1]||0)}
function planningFor(){return FIELD_PLAN?.built===M.built && FIELD_PLAN?.edition===bookSerial()?FIELD_PLAN:null}
function validatePlan(p){
 const good=n=>Number.isFinite(n)&&n>0&&n<=1e6;
 if(p?.format!=='oc-private-plan'||p.version!==1||!/^\d{4}-\d{2}-\d{2}$/.test(p.asOf)||!Number.isFinite(Date.parse(p.checked))||!p.rates||!p.packs||!Array.isArray(p.care)||!good(p.specs?.swap)||!good(p.specs?.prep))throw Error('Invalid planning data.');
 for(const [id,x] of Object.entries(p.packs))if(!good(x.size)||typeof x.unit!=='string')throw Error('Invalid pack size.');
 for(const [id,x] of Object.entries(p.rates))if(!good(x.price)||typeof x.unit!=='string'||typeof x.source!=='string')throw Error('Invalid supplier reference.');
 for(const x of p.care)if(!Number.isSafeInteger(x.property)||!Number.isSafeInteger(x.series)||!Number.isSafeInteger(x.n)||x.n<3||x.n>8||x.cap!=null&&!good(x.cap)||!good(x.routine)||!['L','B'].includes(x.group)||!Array.isArray(x.monthly)||x.monthly.length!==12||x.monthly.some(f=>!Number.isFinite(f)||f<0||f>2))throw Error('Invalid service reference.');
 if(p.built!==M.built||p.edition!==bookSerial())throw Error('Planning file is for a different price release. Check for updates first.');
 return p;
}
async function importPlanning(file){
 if(file.size>400000)throw Error('Choose the encrypted planning file from Master Connections.');
 const env=JSON.parse(await file.text());
 if(env.format!=='oc-private-plan-envelope'||!env.packet||!Number.isSafeInteger(env.packet.it)||env.packet.it<100000||env.packet.it>2000000)throw Error('Choose the encrypted planning file.');
 const k=await DB.get('kv','pass');
 if(!k?.v)throw Error('Unlock the price book on this tablet first.');
 const plan=validatePlan(await openEnvelope(env.packet,k.v));
 if(planningFor()&&(plan.asOf<FIELD_PLAN.asOf||Date.parse(plan.checked)<Date.parse(FIELD_PLAN.checked)))throw Error('A newer planning file is already loaded.');
 await DB.put('kv',{id:'planEnvelope',v:env.packet});
 FIELD_PLAN=plan;
 toast('Private planning updated. Customer prices unchanged.');
}
async function restorePlanning(){
 FIELD_PLAN=null;
 try{
  const [env,k]=await Promise.all([DB.get('kv','planEnvelope'),DB.get('kv','pass')]);
  if(env?.v&&k?.v)FIELD_PLAN=validatePlan(await openEnvelope(env.v,k.v));
 }catch{FIELD_PLAN=null}
}
function planSettings(){
 const p=planningFor();
 return '<div class="card"><h2>Private planning</h2><p class="mut">'+(p?'Master snapshot '+esc(p.asOf)+(Date.now()-Date.parse(p.checked)>30*86400000?' · reload from the Master':'')+' · '+Object.keys(p.rates).length+' dated costs · '+Object.keys(p.packs).length+' pack sizes · '+p.care.length+' service histories.':'Using book estimates. Open Master Connections, unlock field calculations and save the encrypted planning file.')+'</p><div class="bar"><a class="btn s o" href="https://oc-estimating-master.rekkjackson.chatgpt.site/#connections" target="_blank" rel="noopener noreferrer">Master Connections</a><label class="btn s file">Load planning file<input type="file" id="planIn" accept=".json,application/json"></label></div><p class="mut sm">Internal costs and labour only. Reload after a supplier update or a new price release.</p></div>';
}
function planningSummary(j,t,rows){
 const p=planningFor(),notes=[],unknown=[],lines=t.areas.flatMap(a=>a.items.flatMap(x=>x.r.parts));
 let cost=t.cost,hours=t.ph,purchases=0;
 for(const r of rows){
   const hist=p?.rates?.[r.mid];
   const use=!!r.dated;
   const rate=r.rate;
   if(!(rate>0)&&!r.waived){unknown.push(r.label);continue}
   cost+=r.qty*(rate-(r.sourceRate||0));purchases+=r.buy*rate;
   if(use)notes.push(r.label+' · '+money(rate)+' / '+r.unit+' · '+hist.source+' · confirm supplier terms');
   if(r.entered)notes.push(r.label+' · '+(r.waived?'included':money(rate)+' / '+r.unit)+' · job cost only');
 }
 const one=lines.length===1?lines[0]:null;
 const standard=one&&!one.extraHours&&!one.rateReview?.adjustment&&!(one.tasks||[]).some(x=>x.adjustment)&&!j.areas.some(a=>a.items.some(i=>i.extra?.length));
 const swap=!!p&&standard&&one?.sid===474958&&one.unitQty===1&&!one.rateReview?.adjustment;
 const lawn=!!p&&[474918,474919,474920,474921].every(id=>lines.filter(x=>x.sid===id&&x.unitQty===2000).length===1)&&lines.length===4;
 const service=one&&([474904,474905,474906].includes(one.sid)?'B':one.sid===474902?'L':'');
 const matches=p&&standard&&service?p.care.filter(x=>x.group===service&&x.property===j.prop?.hwPropId):[];
 const ref=matches.length===1?matches[0]:null;
 let delta=0,choice='';
 if(swap){choice='Simple controller swap · '+num(p.specs.swap,2)+' h';delta=p.specs.swap-one.ph}
 if(lawn){choice='Include separate surface cleanup · '+num(p.specs.prep,2)+' h';delta=p.specs.prep}
 if(ref){
   const m=+(j.planMonth||orderDay().slice(5,7));
   const seasonal=ref.routine*ref.monthly[m-1],adjusted=Math.min(ref.cap||Infinity,ref.routine+seasonal);
   choice='Use '+ref.n+' comparable visits · '+num(adjusted,2)+' h';delta=adjusted-one.ph;
   notes.push('Series '+ref.series+' through '+ref.last+' · routine '+num(ref.routine,2)+' h + seasonal '+num(seasonal,2)+' h'+(ref.cap?' · cap '+ref.cap+' h':'')+'. Additional tasks stay separate.');
 }
 const key=choice?JSON.stringify([p.checked,j.prop?.hwPropId,choice,j.planMonth||orderDay().slice(5,7),j.areas.map(a=>[a.f,a.items]),one?.ph,t.ph]):'';
 const active=!!key&&key===j.privateChoice;
 if(active){cost+=delta*M.plan_cost;hours+=delta}
 return {cost,hours,purchases,notes,unknown,choice,key,active,ref};
}
function privateCard(j,t,sharedRows){
 if(CLIENT||!t||!t.areas)return '';
 if(t.frozen)return '<div class="card"><h2>Issued estimate</h2>Original total preserved. New planning inputs are available on revisions.</div>';
 try{
  const p=planningFor(),rows=sharedRows||orderRows(j),v=planningSummary(j,t,rows),partial=v.unknown.length||blockCount(t)||!Number.isFinite(v.cost)||!Number.isFinite(v.hours)||rows.some(r=>r.badInput)||t.areas.some(a=>a.items.some(x=>x.r.assess||x.r.parts.some(y=>y.assess)));
  const q=v.purchases;
  const stale=p&&(Date.now()-Date.parse(p.checked)>30*86400000);
  const metric=(k,v)=>'<div class="kv"><span>'+k+'</span><strong>'+v+'</strong></div>';
  const mix=t.once>0&&t.visit>0;
  const month= +(j.planMonth||orderDay().slice(5,7));
  return localInfo(j)+'<div class="card"><h2>Private job forecast</h2><div class="mut sm">'+(p?'Master planning · '+esc(p.asOf)+(stale?' · refresh history':''):'Book inputs · load the private planning file in Settings')+'</div>'+
    metric('Customer price before GST',money(t.pre))+metric('Planned labour',num(v.hours,2)+' person-hours')+
    metric(partial?'Known costs only':'Expected direct cost',Number.isFinite(v.cost)?money(v.cost):'Check inputs')+
    metric('Difference from book cost',partial?'Pending cost check':money(v.cost-t.cost))+
    metric('Gross profit before overhead',partial?'Pending cost check':money(t.pre-v.cost))+
    (rows.length?metric('Purchases before GST',v.unknown.length?'Quote needed':money(q)):'')+
    (v.unknown.length?'<div class="flag">Missing costs · '+esc(v.unknown.join(', '))+'</div>':'')+
    (mix?'<div class="mut sm">Includes one recurring visit and one-time work. Separate invoices can round GST differently.</div>':'')+
    (v.ref?'<label>Planned month<select id="fieldMonth">'+Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'" '+(month===i+1?'selected':'')+'>'+new Date(2026,i,1).toLocaleString('en-CA',{month:'long'})+'</option>').join('')+'</select></label>':'')+
    (v.choice?'<button class="s o" data-act="privateChoice">'+(v.active?'Undo · ':'')+esc(v.choice)+'</button>':'')+
    v.notes.map(n=>'<p class="mut sm">'+esc(n)+'</p>').join('')+'<p class="mut sm">Planning only. Costs use material consumption. Purchase quantities include packs and stock. Dated costs are planning allowances until a job cost is entered. Confirm allowances before buying.</p></div>';
 }catch{return '<div class="flag">Private forecast unavailable. Review costs before quoting.</div>'}
}

// Job-only supplier confirmations. Nothing in this section changes a selling line.
const orderDay=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Vancouver'});
function orderInputKey(j,r) {
  return JSON.stringify([r.id,r.spec,r.qty,j.client?.hwId,j.prop?.street,j.prop?.city,j.prop?.unit,j.prop?.hwPropId,M.built]);
}
// Link an unchanged job once. Move only exact, valid private inputs from its old
// scope. Never carry approvals, revive stale entries, or transfer stock between sites.
function linkVerifiedDraft(j,res) {
  const cid=res.customerId, pid=res.propertyId ?? null;
  if (!Number.isSafeInteger(cid) || cid<=0 || (pid!==null && (!Number.isSafeInteger(pid)||pid<=0))) return;
  const oldCid=j.client.hwId??null, oldPid=j.prop.hwPropId??null;
  if (oldCid===cid && oldPid===pid) return;
  const sameSite=(oldCid===null||oldCid===cid) && (oldPid===null||oldPid===pid);
  const next={...j,client:{...j.client,hwId:cid},prop:{...j.prop,hwPropId:pid}};
  const moved={...j.orderInputs};
  if (j.orderInputs) {
    try {
      for (const row of orderRows(j)) {
        const to=orderInputKey(next,row);
        delete moved[to];
        if (sameSite && row.entered && !row.badInput && j.orderInputs[row.inputKey]) {
          moved[to]=j.orderInputs[row.inputKey];
          delete moved[row.inputKey];
        }
      }
    } catch {
      toast('Draft verified. Check private stock and costs in ATLAS before buying.');
      return;
    }
  }
  j.client.hwId=cid;
  if (pid!==null) {
    j.prop.hwPropId=pid;
    j.prop.hwAddr={street1:j.prop.street||'',street2:j.prop.unit||'',city:j.prop.city||''};
  } else { delete j.prop.hwPropId; delete j.prop.hwAddr; }
  delete j.supplyApproval;
  if (j.orderInputs) j.orderInputs=moved;
}
// A 26c transfer linked the IDs after saving private stock. For a frozen,
// verified first link, reconstruct just that exact old key. Never edit a saved
// job during readback or look up by material alone.
function priorOrderScope(j) {
  const x=j.issued, h=j.hw, c=x?.customer, p=j.prop;
  if (!j.orderInputs || j.revising || j.hwPending || j.status!=='verified' ||
      !h?.complete || !h.verified || !x?.number || x.number!==h.number || x.at!==h.at ||
      !c || !x.estimate?.internalNotes?.includes('Outside Concepts estimator 2026.12.26c ') ||
      !Number.isSafeInteger(j.client?.hwId) || !Number.isSafeInteger(p?.hwPropId) ||
      !p.hwAddr || c.propertyId!=null || (c.homeworksId!=null && c.homeworksId!==j.client.hwId) ||
      c.fullName!==(j.client.name||'').trim() || !c.address ||
      c.address.street1!==(p.street||'').trim() || c.address.street2!==(p.unit||'').trim() ||
      c.address.city!==(p.city||'').trim() || c.address.zip!==(p.zip||'').trim() ||
      p.hwAddr.street1!==(p.street||'') || p.hwAddr.street2!==(p.unit||'') ||
      p.hwAddr.city!==(p.city||'') || x.key!==payKey(x)) return null;
  return {client:{hwId:c.homeworksId},prop:{...p,hwPropId:null}};
}
function orderRows(j){
  const all=new Map();
  for(const a of j.areas||[])for(const it of a.items||[]){
    const result=E.priceItem(it,E.chosenTier(it),optsJ(j,a),PIDX);
    for(const part of result.parts||[])for(const m of part.mats||[]){
      if(m.id==='LOG-002'||/INCLUDED/i.test(E.MAT[m.id]?.status||''))continue;
      const n=Number(m.ord??m.q);
      if(n===0&&!m.flag)continue;
      const label=[m.name||m.id||'Material',m.pot,m.size].filter(Boolean).join(' · ');
      const unit=m.unit||E.MAT[m.id]?.unit||'';
      const price=m.landed??(n>0&&Number.isFinite(m.cost)?m.cost/n:null);
      const rate=Number.isFinite(price)&&price>0?+price.toFixed(7):null;
      const id=JSON.stringify([m.id,label,unit,rate]);
      const row=all.get(id)||{id,mid:m.id,label,unit,rate,qty:0,spec:[],rental:m.slot==='rental'};
      row.qty+=n;
      row.spec.push([a.id,it.id,part.sid,n,m.flag||'',!!m.orderIn,E.chosenTier(it),m.q,it.m,it.cfg,it.sel,it.extra]);
      all.set(id,row);
    }
  }
  for(const x of TOT(j,null,true).logi||[]){
    if(!x.on||!(x.q>0)||x.hrs||x.key==='travel')continue;
    const id='logi:'+x.key;
    const cost=Number(x.cost);
    all.set(id,{id,mid:x.id,label:x.label,unit:x.unit,qty:x.q,rate:cost>0?cost/x.q:null,logistic:true,spec:[[id,x.id,x.why,x.q,'',x.sell]]});
  }
  const prior=priorOrderScope(j);
  return [...all.values()].map(r=>{
    const rate=r.rate;
    const key=orderInputKey(j,r);
    const current=j.orderInputs?.[key];
    const previous=prior && current===undefined && !r.logistic && !r.rental
      ? j.orderInputs[orderInputKey(prior,r)] : null;
    const value=previous?.stock>0 ? previous : current;
    const valid=n=>Number.isFinite(n)&&n>=0&&n<=1e6;
    const saved=value&&valid(value.price)&&valid(value.stock)&&valid(value.pack)&&(value.price>0||r.logistic&&value.waived&&typeof value.why==='string'&&value.why.trim())?value:null;
    r.inputKey=key;
    r.stock=saved?.stock||0;
    r.waived=!!(saved?.waived&&r.logistic&&saved?.why?.trim());
    r.why=saved?.why||'';
    if(r.waived)r.rate=0;
    else if(saved?.price>0)r.rate=saved.price;
    else {
      const hist=planningFor()?.rates?.[r.mid];
      if(rate>0&&hist?.unit===r.unit&&Number.isFinite(hist.price)&&hist.price>0&&!j.mp?.[r.mid]){
        r.rate=hist.price; r.dated=true;
      }
    }
    r.entered=!!saved;
    if (saved && saved===previous) r.recoveredStock=true;
    r.badInput=!!value&&!saved;
    r.sourceRate=rate;
    const pack=typeof planningFor==='function'?planningFor()?.packs?.[r.mid]:null;
    const size=pack?.unit===r.unit?pack.size:r.mid==='TUR-008'&&r.unit==='kg'?9:0;
    r.pack=saved?.loose?0:saved?.pack||size||0;
    const net=Math.max(0,r.qty-r.stock);
    r.units=r.pack?Math.max(0,Math.ceil(net/r.pack-1e-9)):null;
    r.buy=r.pack?r.units*r.pack:net;
    r.left=Math.max(0,r.buy+r.stock-r.qty);
    return r;
  });
}
function reviewOrder(j,rows,day){
  const key=JSON.stringify([j.id,j.client?.hwId,j.client?.name,j.prop?.street,j.prop?.unit,j.prop?.city,j.prop?.zip,j.prop?.hwPropId,M.built,rows]);
  const check=j.supplyApproval;
  const invalid=rows.some(r=>r.badInput||!r.unit||(!r.waived&&!(Number.isFinite(r.rate)&&r.rate>0))||!Number.isFinite(r.qty)||r.qty<=0||!Number.isFinite(r.buy)||r.stock<0||r.spec.some(x=>x[4]));
  const approved=!!(!invalid&&rows.length&&check?.key===key&&check.source?.trim()&&check.date<=day&&check.until>=day);
  return {key,approved,invalid};
}
function orderCard(j,compact=false,sharedRows){
  let rows;
  try{rows=sharedRows||orderRows(j);}catch{return '<div class="flag">Material costs unavailable. Review the estimate before a firm quote or purchase.</div>';}
  if(!rows.length)return '';
  const check=reviewOrder(j,rows,orderDay());
  const missing=rows.filter(r=>!r.rate&&!r.waived).map(r=>r.label);
  const warn=missing.length?'Quote required for '+esc(missing.join(', '))+'. ':'';
  if(compact)return check.approved?'':'<div class="flag">'+warn+'Material costs are estimated. Review supplier prices before issuing a firm quote. Purchase confirmation is still required.</div>';
  const note=check.approved?'<b>Supplier confirmation recorded</b><div class="mut">'+esc(j.supplyApproval.source)+' · valid through '+esc(j.supplyApproval.until)+'</div>':
    '<div class="flag"><b>Check material costs before a firm quote</b><br>'+warn+'Keep estimating. Confirm costs before purchasing.</div>';
  const detail=rows.map((r,i)=>{
    const units=esc(r.unit);
    const rate=r.rate?esc(new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD',maximumFractionDigits:r.rate<0.01?5:2}).format(r.rate))+' / '+units:r.waived?'Included · '+esc(r.why):'Quote required';
    const pack=r.pack?'Buy '+r.units+' × '+esc(num(r.pack,3))+' '+units+' · '+num(r.left,3)+' '+units+' left':'Buy '+num(r.buy,3)+' '+units;
    return '<div class="it"><div class="n"><b>'+esc(r.label)+'</b><div class="mut sm">'+num(r.qty,3)+' '+units+' · '+rate+'</div><div class="sm">'+(r.logistic||r.rental?'':pack+(r.stock?' · '+num(r.stock,3)+' on hand':'')+' · ')+(r.rate?money(r.buy*r.rate)+' purchase cost':'')+'</div>'+
     (r.recoveredStock && !check.approved?'<div class="mut sm">Stock restored from this estimate before linking. Verify availability before buying.</div>':'')+
     (check.approved?'':'<button class="s o" data-act="orderEdit" data-i="'+i+'">'+(r.rental||r.logistic?'Review cost':'Cost, pack and stock')+'</button>')+'</div></div>';
  }).join('');
  const hold=check.invalid||confidence(j).outliers.length||blockCount(TOT(j));
  const confirm=hold?'<div class="flag">Resolve missing costs, measurements and unusual prices before confirming.</div>':
   '<label>Supplier and quote reference for all lines<input id="orderSource" maxlength="240" autocomplete="off" placeholder="Supplier, quote number or contact"></label>'+
   '<label>Valid through<input id="orderUntil" type="date" min="'+orderDay()+'"></label>'+
   '<div class="bar"><button class="s" data-act="orderOK">Confirm costs for purchase</button></div>';
  return '<div class="card"><h2>Material check</h2>'+note+orderNotice(j)+'<details'+(missing.length?' open':'')+'><summary>Review '+rows.length+' material line'+(rows.length===1?'':'s')+'</summary>'+detail+
    '<p class="mut sm">Verify units, pack sizes, stock, rental terms and delivery. Purchase costs stay private. No order is sent and no customer price changes.</p>'+
    (check.approved?'<button class="s o" data-act="orderClear">Withdraw confirmation</button>':confirm)+'</details></div>';
}
let ORDER_NOTICE=null;
function orderNotice(j){
  return ORDER_NOTICE?.id===j.id?'<div class="flag" role="status">'+esc(ORDER_NOTICE.text)+' <button class="s o" data-act="orderNoticeClear">Dismiss</button></div>':'';
}
function orderEdit(i){
  const j=job,r=orderRows(j)[i]; if(!r)return;
  sheet={type:'order',j,r,i,values:{price:String(r.rate??''),pack:String(r.pack),stock:String(r.stock),why:r.why||'',checked:false},busy:false,error:''};
  renderSheet();
}
function orderEditSheet(s){
  const r=s.r,v=s.values,disabled=s.busy?' disabled':'',field=(key,label,kind='number')=>'<label>'+esc(label)+'<input id="orderEdit_'+key+'" type="'+kind+'" '+(kind==='number'?'inputmode="decimal" min="0" step="any" max="1000000"':'maxlength="180"')+' value="'+esc(v[key])+'"'+disabled+'></label>';
  return '<div class="in"><h2>Cost, pack and stock</h2><p><b>'+esc(r.label)+'</b> · '+num(r.qty,3)+' '+esc(r.unit)+' required</p>'+
    '<p class="mut sm">Private purchase planning only. Customer prices do not change.'+(r.dated?' Dated Master allowance; confirm current supplier terms.':'')+'</p>'+
    field('price','Supplier cost per '+r.unit+' before GST')+
    (r.logistic?field('why','Reference if cost is included or waived','text'):'')+
    (!r.logistic&&!r.rental?field('pack','Units per pack (0 for loose quantities)')+field('stock','Available on hand for this job ('+r.unit+')'):'')+
    (r.sourceRate>0?'<label><input id="orderEdit_checked" type="checkbox" '+(v.checked?'checked':'')+disabled+'> I verified the unit and price if substantially different from the book ('+money(r.sourceRate)+' / '+esc(r.unit)+').</label>':'')+
    (s.error?'<div class="flag" role="alert">'+esc(s.error)+'</div>':'')+
    '<div class="bar"><button data-act="orderEditSave"'+disabled+'>'+(s.busy?'Saving…':'Save purchase check')+'</button><button class="o" data-act="closeSheet"'+disabled+'>Cancel</button>'+(s.busy&&s.error?'<button class="o" data-act="recoveryBackup">Save recovery file</button>':'')+'</div></div>';
}
function orderEditValue(r,v){
  const valid=(x,min=0)=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(+x)&&+x>=min&&+x<=1e6;
  if(!valid(v.price)||(+v.price===0&&!r.logistic))throw Error('Enter a positive unit cost.');
  const result={price:+v.price,stock:0,pack:0};
  if(!result.price){
    const why=String(v.why||'').trim();
    if(why.length<3)throw Error('Enter a reference for the included cost.');
    result.waived=true;result.why=why.slice(0,180);
  }else if(r.sourceRate>0&&(result.price>2*r.sourceRate||result.price<r.sourceRate/2)&&!v.checked){
    throw Error('Check the supplier unit and confirm the unusual price.');
  }
  if(!r.logistic&&!r.rental){
    if(!valid(v.pack)||!valid(v.stock)||(+v.pack>0&&+v.pack<0.0001))throw Error('Check pack size and stock.');
    result.pack=+v.pack;result.stock=+v.stock;result.loose=!result.pack;
  }
  return result;
}
async function orderEditSave(){
  const s=sheet;
  if(!s||s.type!=='order'||s.busy)return;
  const j=s.j;
  // Read the current form even if programmatically filled; preserve its values on failed saves.
  for(const k of Object.keys(s.values)){const el=$('#orderEdit_'+k);if(el)s.values[k]=k==='checked'?el.checked:el.value;}
  let v;
  try {
    if(job!==j||CLIENT||!['send','conf'].includes(view))throw Error('Estimate changed. Reopen this material.');
    const r=orderRows(j)[s.i];
    if(!r||r.inputKey!==s.r.inputKey||r.rate!==s.r.rate||r.stock!==s.r.stock||r.pack!==s.r.pack)throw Error('Scope or cost changed. Cancel and reopen this material.');
    v=orderEditValue(r,s.values);
  } catch(e){s.error=e.message;renderSheet();return;}
  const prev=j.orderInputs,approval=j.supplyApproval;
  s.busy=true;s.error='';renderSheet();
  const slow=setTimeout(()=>{if(sheet===s&&s.busy){s.error='Saving is taking longer than expected. Do not close or reset the app. You can save a recovery file.';renderSheet();}},5000);
  j.orderInputs={...prev,[s.r.inputKey]:v};delete j.supplyApproval;touch();
  let ok=false;
  try{ok=await flushSave();}catch(_){}finally{clearTimeout(slow);}
  // CAS conflicts preserve the edited copy separately. Never report the old record as updated.
  if(job!==j){
    ORDER_NOTICE={id:j.id,text:DELETED.has(j.id)?'This estimate was deleted elsewhere. The purchase check was not saved.':'This estimate changed elsewhere. Check Estimates for the saved “edited elsewhere” copy before buying.'};
    if(sheet===s)sheet=null;
    render();
    return;
  }
  if(!ok){
    j.orderInputs=prev;j.supplyApproval=approval;touch();
    s.busy=false;s.error='Purchase check was not saved. Your entries are retained here. Retry or cancel; check device storage.';
    if(sheet===s)renderSheet();
    return;
  }
  ORDER_NOTICE={id:j.id,text:'Purchase check saved. Supplier approval is still required.'};
  if(sheet===s)sheet=null;
  rerenderKeepScroll();
  const details=$('details:has([data-act="orderEdit"])');if(details)details.open=true;
}

async function confirmOrder(clear){
  const j=job,day=orderDay(),rows=orderRows(j),check=reviewOrder(j,rows,day);
  if(!clear){
    const source=$('#orderSource')?.value.trim(),until=$('#orderUntil')?.value;
    if(!rows.length||check.invalid||confidence(j).outliers.length||blockCount(TOT(j)))return toast('Review material units and prices first.');
    if(!source||source.length<3||!until||until<day)return toast('Enter a supplier reference and a current expiry date.');
    if(!window.confirm('Have you confirmed every listed quantity, unit price, availability and delivery with the supplier for this job? No order will be placed.'))return;
    j.supplyApproval={key:check.key,source,date:day,until};
  }else delete j.supplyApproval;
  touch();
  const ok=await flushSave();
  if(!ok&&!clear){delete j.supplyApproval;if(job===j)touch();}
  if(job===j){rerenderKeepScroll();toast(ok?(clear?'Confirmation withdrawn':'Supplier check saved for this job'):'Could not save the check. Do not order.');}
}
// End of job-only supplier confirmations

function vSend() {
  const t = TOT(job), nBlock = blockCount(t);
  let pl; try { pl = exportEstimate(); } catch (err) { console.error(err); return `<h1>Review and send</h1>${issuesHtml(t)}<div class="flag big">This estimate cannot be prepared for sending: ${esc(err.message)}. Fix or replace the item above, then come back.</div><div class="bar"><button class="s o" data-act="go" data-v="site">Back to the site walk</button></div>`; }
  const checks = [
    [!!job.client.name, 'Client name'], [!!(job.client.email || job.client.phone), 'Email or phone'], [!!job.prop.street, 'Property address'],
    [job.areas.some(a => a.items.length) || job.plan === 'charge', 'At least one item'], [!nBlock, nBlock ? `${nBlock} missing ${nBlock > 1 ? 'entries' : 'entry'}` : 'All measurements entered'],
  ];
  const nPhotos = job.areas.reduce((a, x) => a + x.photos.length, 0);
  let sharedRows; try { sharedRows=orderRows(job); } catch (_) {}
  return `<h1>Review and send</h1><div data-book-status>${priceStatus()}</div>${nBlock ? `<div class="flag big">${nBlock} missing ${nBlock > 1 ? 'entries' : 'entry'}. Tap one below to go straight to it.</div>` : ''}
  <div class="grid"><div class="card"><h2>Checklist</h2>${checks.map(([ok, l]) => `<div class="it"><div class="n">${esc(l)}</div><span class="tag ${ok ? '' : 'w'}">${ok ? 'OK' : 'Check'}</span></div>`).join('')}
    ${issuesHtml(t)}${(t.issues || []).some(x => !BLOCK.test(x.msg)) ? `<details class="notes"><summary class="mut sm">Notes (${(t.issues || []).filter(x => !BLOCK.test(x.msg)).length})</summary>${issuesHtml({ issues: t.issues.filter(x => !BLOCK.test(x.msg)) }, true)}</details>` : ''}</div>
  ${totalsCard(t)}</div>
  ${maintOnly(job) ? `<div class="card"><h2>Plan fee</h2><div class="mut sm">Plan fees and credits apply to project work only. This estimate is maintenance${job.plan ? ', so the plan fee set earlier is not charged' : ''}.</div></div>` : ''}<div class="card" ${maintOnly(job) ? 'hidden' : ''}><h2>Plan fee</h2><div class="seg">${[['', 'None'], ['charge', `Charge ${money0(PLAN_FEE)}`], ['credit', `Credit ${money0(PLAN_FEE)} paid`]].map(([v, l]) => `<button class="${(job.plan || '') === v ? 'on' : ''}" data-act="plan" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="mut sm" style="margin-top:6px">For a new customer whose project is likely over $10,000 or needs a drawn plan or phases. The visit stays free: give a price range first. <b>Charge</b> it on its own estimate for the plan and proposal. <b>Credit</b> it on the project estimate once it is paid.</div></div>
  <div class="card"><h2>Winter rate</h2><div class="seg">${[['', 'Off'], ['on', `${Math.round(WINTER_PCT * 100)}% off`]].map(([v, l]) => `<button class="${(job.winter ? 'on' : '') === v ? 'on' : ''}" data-act="winter" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="mut sm" style="margin-top:6px">For slow-season work: ${Math.round(WINTER_PCT * 100)}% off the work, disposal and travel, in exchange for flexible scheduling between November and March, on dry days that suit the crew. Shows on the client's estimate as its own line, with the terms.</div></div>
  ${privateCard(job,t,sharedRows)}
  ${orderCard(job,false,sharedRows)}
  <div class="card"><h2>Send to Homeworks</h2>
    <label>Estimate title<input data-title value="${esc(job.title || autoTitle(job))}" placeholder="Landscape estimate"></label>
    <div class="mut sm" id="titleNote">${job.title ? `Your own title. <button class="lnk" data-act="titleAuto">Use the suggested title</button> (${esc(autoTitle(job) || 'none yet')})` : 'Filled in from the work on this estimate and kept up to date. Type to change it.'}</div>
    <div class="mut">${pl.lines.length} lines (${pl.lines.filter(l => l.include).length} switched on) and ${nPhotos} photos. ${self.OCHW && OCHW.status().connected ? '<b>Send to Homeworks</b> creates an unsent draft directly from this device after you confirm the customer and property.' : '<b>Send to Homeworks</b> saves the job file and opens the Send page in Claude: tap <b>Load job file</b>, pick the newest file, then <b>Upload</b>.'}</div>
    <div class="bar"><button data-act="sendHW">Send to Homeworks</button><button class="o" data-act="share">Share job file</button><button class="o" data-act="download">Save job file</button></div>
    <div class="bar"><button class="s o" data-act="copyCrew">Copy crew sheet</button><button class="s o" data-act="copyNotes">Copy internal notes</button></div>
    <div class="mut sm">The crew sheet (tasks and materials, no prices) also goes at the end of the internal notes in Homeworks, ready to paste into the job's visit notes.</div></div>
  <div class="card"><h2>Lines going to Homeworks</h2><table class="tbl"><thead><tr><th>Line</th><th>On</th><th class="num">Hours</th><th class="num">Price</th></tr></thead><tbody>
    ${pl.lines.map(l => `<tr><td>${esc(l.name)}<div class="mut sm">${esc(l.area)}${l.itemId ? ' · ' + l.itemId : ''}</div></td><td>${l.include ? 'on' : '<span class="mut">off</span>'}</td><td class="num">${num(l.budgetedHours, 2)}</td><td class="num">${money(l.price)}</td></tr>`).join('')}</tbody></table>
    <details style="margin-top:10px"><summary>Crew sheet preview</summary><pre style="white-space:pre-wrap;font-size:13px">${esc(pl.crewText)}</pre></details>
    <details style="margin-top:10px"><summary>Internal notes preview</summary><pre style="white-space:pre-wrap;font-size:13px">${esc(pl.internalText)}</pre></details></div>
  <div class="card"><label>Job notes (internal)<textarea data-bind="notes">${esc(job.notes)}</textarea></label>
    <div class="bar"><button class="s d" data-act="delJob">Delete this estimate</button></div></div>`;
}
// the job file is INTERNAL: it carries private notes, costs and every photo (crew photos too, marked hidden from the client)
// the estimate as it is exported and sent: for an estimate already in Homeworks and not being revised, exactly the copy
// that went (repair: a reissued or older estimate showed one price and exported another). An estimate recorded at its sent
// price before copies were kept: today's lines are used only if they give the same total, else it must be revised first.
function exportEstimate() {
  const t = TOT(job);
  if (t.frozen) {
    if (job.issued.estimate) return job.issued.estimate;
    const pl = buildPayload();
    if (Math.abs((pl.totals.total || 0) - (t.total || 0)) < 0.005) { job.issued.estimate = JSON.parse(JSON.stringify(pl)); persist(job); return pl; }
    throw new Error(`prices changed since estimate ${job.issued.number ? '#' + job.issued.number + ' ' : ''}was prepared (${money(t.total)} then, ${money(pl.totals.total)} now). Edit it to start a revision`);
  }
  return buildPayload();
}
async function jobFile() {
  if(job?.designImport&&OCDesignImport.unresolved(job))throw Error('Review imported design measurements before exporting a job file.');
  const pl = exportEstimate();
  const photos = [], missing = [];
  for (const a of job.areas) for (const id of a.photos) { const p = await DB.get('photos', id).catch(() => null); const name = `${a.name.replace(/\W+/g, '-')}-${id}.jpg`; if (p && p.dataUrl) photos.push(Object.assign({ name, area: a.name, dataUrl: p.dataUrl }, (a.hidePhotos || []).includes(id) ? { clientHidden: true } : {})); else missing.push(name); }
  const expected = job.areas.reduce((n, a) => n + a.photos.length, 0);
  if (missing.length) toast(`${missing.length} of ${expected} photo${expected === 1 ? '' : 's'} could not be read on this tablet and are not in the file`);
  const file = { format: 'oc-estimate', v: 1, internal: 'INTERNAL: private notes, costs and crew photos. Do not send to the client.', exported: new Date().toISOString(), app: APP_VERSION, data: M.version,
    photoCount: { expected, included: photos.length, clientHidden: photos.filter(x => x.clientHidden).length, missing },
    customer: { homeworksId: job.client.hwId || null, propertyId: job.prop.hwPropId || null, fullName: job.client.name.trim(), email: job.client.email.trim(), phone: job.client.phone.trim(), address: { street1: job.prop.street.trim(), street2: (job.prop.unit || '').trim(), city: job.prop.city.trim(), state: 'BC', zip: job.prop.zip.trim(), country: 'CA' } },
    jobId: job.id, estimate: pl, photos };
  const name = `internal-estimate-${(job.client.name || 'client').replace(/\W+/g, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
  return new File([JSON.stringify(file)], name, { type: 'application/json' });
}

const CO = () => Object.assign({}, M.company || {}, Object.fromEntries(Object.entries(ls.get('oce-company', {})).filter(([k, v]) => String(v).trim())));
let STD_OPEN = false;
document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('stdrates')) STD_OPEN = e.target.open; }, true);
function vConf() {
  const c = confidence(job), pc = Math.round(c.score * 100), pj = Math.round(c.proj * 100), mlist = c.materials;
  const atStake = mlist.filter(x => !x.confirmed).reduce((a, x) => a + x.cost, 0);
  return `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="site">← Site</button><button class="s o" data-act="go" data-v="send">Send →</button></div>
  <h1>Pricing confidence</h1>
  ${orderCard(job)}
  ${c.outliers.length ? `<div class="flag big">Review unusual unit prices before sending: ${esc(c.outliers.map(x => x.name).join(", "))}. Confirm the supplier unit and price, or clear the override.</div>` : ''}
  ${pc < 95 ? `<div class="card ${GATE ? 'gate' : ''}"><b>${pc}% is under the 95% needed to send.</b><div class="mut sm">Check the labour rates and confirm the prices below, or send anyway with a reason. The reason is saved to this job and to the Homeworks internal notes.</div>
    <label>Reason for sending under 95%<textarea data-ovr rows="2" placeholder="e.g. Client needs a ballpark today; prices to be confirmed with Sharecost before booking">${esc(OVR_TXT)}</textarea></label>
    <div class="bar"><button class="s o" data-act="sendOverride" ${c.outliers.length ? 'disabled' : ''}>Send anyway</button></div></div>` : ''}
  <div class="card"><div class="confhead"><div class="big ${pc >= 95 ? 'g' : pc >= 85 ? 'y' : 'r'}">${pc}%</div><div><div class="meter lg"><span style="width:${pc}%" class="${pc >= 95 ? 'g' : pc >= 85 ? 'y' : 'r'}"></span>${pj > pc ? `<i style="left:${pj}%"></i>` : ''}</div>
    <div class="mut sm" style="margin-top:6px">${c.open ? `${c.open} thing${c.open > 1 ? 's' : ''} to check.${pj > pc ? ` Checking these and confirming the prices takes this to about ${pj}%.` : ''}${atStake ? ` ${money0(atStake)} of materials are on prices you have not confirmed.` : ''}` : 'Rate review complete. Check purchase status separately above.'}</div></div></div>
    <div class="mut sm">Based on ${num(c.hours, 1)} person-hours. Labour rates under 95% are not yet validated against job history: check each one on site. Every rate checked and every price confirmed takes a job to 95% or more. Material prices marked below come from allowances, published lists or web estimates rather than a supplier quote.</div></div>

  ${(() => {
    const row = g => {
      const i = g.info || {}, editable = !!i.context && g.hrs > 0, key = esc(g.key), flagged = (job.rateReviews || {})[g.key];
      return `<div class="cfrow ${g.checked ? 'done' : ''}" style="display:block"><div class="n"><b>${esc(g.name)}</b> <span class="tag ${g.checked ? '' : g.c < 0.6 ? 'miss' : 'w'}">${g.checked ? Math.round(Math.max(g.c, CONF_CHECKED)*100) + '% checked' : Math.round(g.c*100)+'% unchecked'}</span>
      <div class="sm">${num(g.hrs, 2)} person-hours${g.q && g.unit ? ` for ${num(g.q, 2)} ${esc(g.unit)} · ${num(g.q/g.hrs, 2)} ${esc(g.unit)}/person-hour` : ''}</div>
      <button class="lnk" data-act="fixIssue" data-a="${g.aid}" data-i="${g.iid}" data-t="${g.t}" data-g="">Edit scope: ${esc(g.item)} (${esc(g.area)})</button>
      ${i.matrix ? '<div class="mut sm">Fixed Master matrix price: edits change budgeted hours and cost, not the client price.</div>' : ''}
      ${i.stale ? '<div class="flag">Scope changed. The old adjustment is not applied; review the new hours or reset to Master.</div>' : i.adjustment ? `<div class="mut sm">Estimate-only adjustment · Master baseline ${num(i.baselineH,2)} h</div>` : ''}
      ${editable ? `<details ${i.stale ? 'open' : ''}><summary>Adjust rate or hours</summary>
        <div class="bar" style="align-items:end;flex-wrap:wrap">
        ${g.q>0 && g.unit ? `<label style="flex:1;min-width:130px">Production rate (${esc(g.unit)}/person-hour)<input type="number" inputmode="decimal" min="0.0001" max="1000000" step="any" data-rate-value="${key}" value="${(g.q/g.hrs).toFixed(4)}"></label><button class="s o" data-act="rateApply" data-k="${key}" data-mode="rate">Apply rate</button>` : ''}
        <label style="flex:1;min-width:110px">Person-hours<input type="number" inputmode="decimal" min="0.0001" max="500" step="any" data-hours-value="${key}" value="${g.hrs.toFixed(4)}"></label><button class="s o" data-act="rateApply" data-k="${key}" data-mode="hours">Apply hours</button></div>
        <div class="mut sm">Applies only to this task and option, not the Master. Recheck the totals after editing.</div></details>` : '<div class="mut sm">Service-level estimate: use Edit scope to adjust the inputs or manual hours.</div>'}
      <div class="bar" style="flex-wrap:wrap"><button class="s ${g.checked ? 'o' : ''}" data-act="tok" data-k="${key}" ${i.stale?'disabled':''}>${g.checked ? 'Undo confirmation' : 'Confirm rate'}</button>
      ${i.adjustment || i.stale ? `<button class="s o" data-act="rateReset" data-k="${key}">Reset to Master</button>` : ''}
      <button class="s o" data-act="rateFlag" data-k="${key}">${flagged ? 'Remove Master review flag' : 'Flag for Master review'}</button></div>
      ${flagged ? '<div class="mut sm">Flagged locally for Master review; export the flags or include them in the Homeworks internal notes.</div>' : ''}</div></div>`;
    };
    const low = c.labour.filter(g => g.c < 0.6), std = c.labour.filter(g => g.c >= 0.6), stdOpen = std.filter(g => !g.checked).length;
    return `<div class="card"><h2>Labour rates to check</h2>
    ${low.length ? `<div class="mut sm" style="margin-bottom:4px">Low confidence: little or no job history for these rates. Check the pace against what your crew really does.</div>${low.map(row).join('')}` : '<div class="mut">No low-confidence rates on this estimate.</div>'}
    ${std.length ? `<details class="stdrates" ${STD_OPEN || (low.every(g => g.checked) && stdOpen) ? 'open' : ''}><summary><b>Standard rates</b> <span class="mut sm">${std.length} rates under review · ${stdOpen ? stdOpen + ' unchecked' : 'all checked'} · ${num(std.reduce((a2, g) => a2 + g.hrs, 0), 1)} h</span></summary>${std.map(row).join('')}</details>` : ''}
    <div class="mut sm" style="margin-top:6px">Confirm each rate after checking it against your crew. Adjustments are estimate-only. Changes to measurements, site answers, tier, rate data or labour settings invalidate confirmation.</div></div>`; })()}

  ${Object.keys(job.rateReviews || {}).length ? `<div class="card"><h2>Master review flags</h2><div class="mut sm">${Object.keys(job.rateReviews).length} flagged occurrence(s). These do not change Master data or confirm pricing.</div><button class="s o" data-act="rateExport">Export review flags (JSON)</button></div>` : ''}
  <div class="card"><h2>Material prices to confirm</h2>
  ${mlist.length ? mlist.map(x => `<div class="cfrow ${x.confirmed ? 'done' : ''}"><div class="n"><b>${esc(x.name)}</b>${x.confirmed ? ` <span class="tag">${x.mine === 'job' ? 'confirmed for this job' : 'from your price list'}</span>` : ` <span class="tag w">${esc(x.src)}</span>`}
      <div class="mut sm">${num(x.ord, 2)} ${esc(x.unit)} · ${x.book != null ? 'book ' + money(x.book) + '/' + esc(x.unit) : 'no book price'}${x.confirmed ? ' · using ' + money(x.price) + '/' + esc(x.unit) : ''} · ${money0(x.cost)} cost · ${esc(x.where.join(', '))}</div></div>
      ${x.outlier ? `<div class="flag">${x.reviewed ? 'Unusual unit price reviewed for this estimate only.' : 'Unit price needs review: ' + money(x.price) + '/' + esc(x.unit) + ' vs book ' + money(x.book) + '/' + esc(x.unit) + '. Check whether this is a pack, roll or total price.'}</div>` : ''}
      <div class="mpin"><input type="number" inputmode="decimal" step="0.01" min="0" placeholder="${x.book != null ? (+x.book).toFixed(2) : 'price'}" data-mpv="${esc(x.id)}" value="${x.mine ? (+x.price).toFixed(2) : ''}" aria-label="Supplier price per ${esc(x.unit)}"><span class="mut sm">/${esc(x.unit)}</span>
      <button class="s" data-act="mpSet" data-id="${esc(x.id)}">Confirm</button>${x.mine === 'job' ? `<button class="s o" data-act="mpSave" data-id="${esc(x.id)}" ${x.outlier ? 'disabled' : ''}>Save to price list</button><button class="s o" data-act="mpClear" data-id="${esc(x.id)}">Clear</button>` : x.mine === 'list' ? `<span class="mut sm">Retained from earlier tablet settings</span>` : ''}</div></div>`).join('') : '<div class="mut">No further book rates to review. Confirm purchase costs separately.</div>'}
  <div class="mut sm" style="margin-top:6px">Confirm puts the supplier's price on this estimate only, and the total updates. Save to price list keeps a reference on this tablet. New estimates use the released book. Enter the supplier price per displayed unit, not per pack, roll or total order. Leave empty and tap Confirm only if the book unit price is verified. Prices outside half to twice the book price need a reason and stay estimate-only.</div></div>
  ${(() => { const pb = PB(), ks = Object.keys(pb); return ks.length ? `<div class="card"><h2>Your price list</h2>${ks.map(k => { const mt = E.MAT[k] || { name: k, unit: '' }; return `<div class="kv"><span>${esc(mt.name)} <span class="mut sm">${esc(pb[k].d || '')}</span></span><span>${money(pb[k].p)}/${esc(mt.unit)} <button class="s o" data-act="mpForget" data-id="${esc(k)}">Remove</button></span></div>`; }).join('')}<div class="mut sm">For reference only. These entries cannot update a price release.</div></div>` : ''; })()}`;
}
// service area: a fixed list (travel fees come from it); "Other" types a community outside the usual area
const TOWNS = ['Nanoose Bay', 'Fairwinds', 'Parksville', 'Qualicum Beach', 'Lantzville', 'Nanaimo', 'Errington', 'Coombs'];
function cityField(p) {
  if (p.cityOther || (p.city && !TOWNS.includes(p.city))) return `<label>Community<input data-bind="prop.city" value="${esc(p.city)}" placeholder="Type the community"> <button class="lnk" data-act="cityList">Pick from the list</button></label>`;
  return `<label>Community<select data-bind="prop.city">${p.city ? '' : '<option value="" selected>Choose…</option>'}${TOWNS.map(x => `<option ${x === p.city ? 'selected' : ''}>${x}</option>`).join('')}<option value="__other">Other…</option></select></label>`;
}
function vSettings() {
  const s = Object.assign({ useCal: true }, job ? job.settings : ls.get('oce-defaults', { level: 1, crew: 2, minOn: true, hourly: 'flat' }));
  const seg = (k, vals) => `<div class="seg">${vals.map(([v, l]) => `<button class="${String(s[k]) === String(v) ? 'on' : ''}" data-act="set" data-k="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="${job ? 'site' : 'jobs'}">← Back</button></div><h1>Settings${job ? ' for this estimate' : ''}</h1>
  <div class="card"><label>Labour level</label>${seg('level', [[1, 'L1 standard'], [2, 'L2'], [3, 'L3']])}
    <label style="margin-top:12px">Crew size</label>${seg('crew', [[1, '1'], [2, '2'], [3, '3'], [4, '4']])}
    <label style="margin-top:12px">Hour-built services priced at</label>${seg('hourly', [['flat', 'Base $80/h'], ['task', 'Task rate class'], ['matrix', 'Service matrix']])}
    <div class="mut sm" style="margin-top:4px">Task rate class charges Specialty work (hardscape, drainage, machine) at ${money(M.rates.Specialty)}/h. Flat and matrix charge ${money(M.rates.Standard)}/h.</div>
    <label style="margin-top:12px">Job minimum (${money(M.job_min)} before GST${M.services.filter(x => +x.min_alone > M.job_min).map(x => '; a visit with ' + esc(x.name.toLowerCase()) + ' ' + money(+x.min_alone) + ' unless they have mowing').join('')})</label>${seg('minOn', [[true, 'Apply'], [false, 'Off']])}
    <div class="bar"><button class="s o" data-act="saveDefaults">Use these for new estimates</button></div></div>
  <div class="card"><h2>Client view</h2><div class="mut">Opening Present hides the tabs and settings so the client only sees the proposal. Tap Done in the corner and enter this PIN to get back.</div>
    <label>PIN (4 digits)<input data-exitpin inputmode="numeric" maxlength="4" pattern="[0-9]{4}" value="${esc(exitPin())}"></label></div>
  ${Object.keys(PP.credits || {}).length ? `<div class="card"><h2>Photo credits</h2><div class="mut sm">Photos from outside sources and their licences. Not shown to clients.</div>${photoCredits(Object.keys(PP.credits))}</div>` : ''}
  <div class="card"><h2>Calibration from real jobs</h2><div class="mut">${CAL ? `${Object.keys(CAL.factors).length} services calibrated from Homeworks hours, saved ${esc(new Date(CAL.saved).toLocaleString('en-CA'))}. For reference only. New estimates use the released book.` : 'No calibration yet. Run the calibration report on the Send page in Claude, save the file, and load it here.'}</div>
    ${CAL ? `<table class="tbl" style="margin-top:8px"><thead><tr><th>Service</th><th class="num">Jobs</th><th class="num">Factor</th></tr></thead><tbody>${Object.entries(CAL.factors).map(([k, v]) => `<tr><td>${esc((E.S[k] || {}).name || k)}</td><td class="num">${esc(v.n)}</td><td class="num">×${num(v.f, 2)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${job && Object.keys(basisOf(job).factors||{}).length ? "Earlier calibration retained for this estimate." : ""}
    <div class="bar"><span class="btn o file">Load calibration file<input type="file" accept="application/json,.json" id="calIn"></span></div></div>
  <div class="card"><h2>Homeworks customers</h2><div class="mut">${CUST ? `${CUST.list.length} customers, saved ${esc(new Date(CUST.saved).toLocaleString('en-CA'))}.` : 'No customer list on this tablet yet.'} With Homeworks connected, the list refreshes by itself on the Client screen (every 10 minutes). Offline, it uses the last copy.</div>
    <div class="bar"><button class="o" data-act="custRefresh">Refresh from Homeworks now</button><span class="btn o file">Load customer list file<input type="file" accept="application/json,.json" id="custIn"></span></div></div>
  ${(() => { const h = self.OCHW ? OCHW.status() : {}; return `<div class="card"><h2>Homeworks connection</h2>
    ${h.connected ? `<div><span class="tag">Connected</span> ${esc(h.company || '')}${h.user ? ' · ' + esc(h.user) : ''}</div><div class="mut sm">Send to Homeworks uploads straight from this tablet${self.OCHW && OCHW.RELAY() ? ' through your relay' : ''}. ${h.rexp ? 'Stays signed in until ' + esc(new Date(h.rexp).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })) + ', renewed each time you send.' : ''}</div>
      <div class="bar"><button class="s" data-act="drOpen">Clean up Homeworks drafts</button><button class="s o" data-act="hwTest">Check connection</button><button class="s o" data-act="hwOff">Disconnect</button></div>`
    : `<div class="mut">Sign in to Homeworks once and Send to Homeworks uploads estimates straight from this tablet, without the Claude page. Needs a connection.</div>
      <label>Relay address <span class="mut sm">(needed: Homeworks does not accept requests from web apps)</span><input data-hwrelay value="${esc(localStorage.getItem('oce-hw-relay') || '')}" placeholder="https://oc-relay.yourname.workers.dev" inputmode="url" autocapitalize="off" spellcheck="false"></label>
      <div class="bar"><button class="s" data-act="hwOn">Connect Homeworks</button></div>`}
    <div id="hwMsg" class="mut sm"></div>
    <details style="margin-top:8px"><summary class="mut sm">Advanced</summary><label>API address<input data-hwgql value="${esc(localStorage.getItem('oce-hw-gql') || '')}" placeholder="${esc(self.OCHW ? OCHW.GQL() : '')}"></label><div class="mut sm">Leave empty for the standard address. Change only if Homeworks support gives you a different one.</div>
      <div class="mut sm" style="margin-top:10px"><b>Screen fit</b>: ${(() => { const f = ls.get('oce-fit'); return f && f.items ? `last problem ${esc(new Date(f.at).toLocaleString('en-CA'))} on ${esc(f.view)} (screen ${f.w} px, zoom ${f.scale}, app ${esc(f.app)}): ${esc(f.items.join('; ') || 'page moved sideways')}` : 'no problems recorded on this tablet.'; })()}</div></details></div>`; })()}
  <div class="card"><h2>Proposal details</h2><div class="mut sm">Shown on every proposal. Leave a line blank to hide it. Use real details only.</div>
    <label>Company phone<input data-co="phone" value="${esc(CO().phone || '')}" placeholder="250-555-0123" inputmode="tel"></label>
    <label>Credentials<input data-co="cred" value="${esc(CO().cred || '')}" placeholder="e.g. Fully insured · WorkSafeBC registered · Locally owned since 20XX"></label>
    <label>Client reviews <span class="mut sm">(one per line: quote | first name | town)</span><textarea data-co="reviews" rows="4" placeholder="They left the yard cleaner than they found it. | Sandra | Qualicum Beach">${esc(CO().reviews || '')}</textarea></label></div>
  <div class="card"><h2>Satellite map</h2><div class="mut">${M.map_key ? 'Company Esri key is built into the price data.' : 'No company key in the price data.'}</div><label style="margin-top:8px">Override key (optional)<input id="mapKey" value="${esc(ls.get('oce-mapkey', ''))}" autocomplete="off" spellcheck="false" placeholder="Leave blank to use the company key"></label></div>
  <div class="card"><h2>App update</h2><div class="mut sm">App ${APP_VERSION}. If the app will not update, save your work, close other ATLAS tabs and use the recovery page. It only refreshes app files, not estimates.</div><div class="bar"><button class="s o" data-act="appCheckUpdate">Check for app update</button><a class="btn s o" href="update.html">Update recovery</a></div></div>
  ${planSettings()}<div class="card"><h2>Price data</h2><div data-book-status>${priceStatus()}</div><p><span id="photoReady">${esc(photoState())}</span> <button class="s o" data-act="warmPhotos">Retry photos</button></p><div class="mut">Master ${esc(M.version)} built ${esc(M.built)} · ${M.services.length} services · ${M.tasks.length} tasks · ${M.materials.length} materials · ${M.rentals.length} rentals. Green Thumb ${esc(PL.stock_date)}, ${PL.rows.length} rows${PL.flag ? ' · ' + esc(PL.flag) : ''}. App ${APP_VERSION}.</div>
    <div class="bar"><button class="o" data-act="refreshData">Check for updates</button><button class="o" data-act="designInventory">Export design material inventory</button></div><div class="mut sm">The design inventory includes Master material and service references only, with no prices, credentials or client records. Updates need a connection; saved pricing works offline.</div></div>`;
}



// ---------- photo markup ----------
let MK = null;
function markupSheet() {
  const A = area(), hidden = (A.hidePhotos || []).includes(MK.id);
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">Mark up photo</h2><div class="bar" style="margin:0"><button class="s o" data-act="closeSheet">Cancel</button><button class="s" data-act="mkSave">Save</button></div></div>
  <div class="seg" style="margin:10px 0">${[['pen', 'Draw'], ['arrow', 'Arrow'], ['line', 'Line'], ['text', 'Label']].map(([k, l]) => `<button class="${MK.tool === k ? 'on' : ''}" data-act="mkTool" data-v="${k}">${l}</button>`).join('')}</div>
  <div class="chips">${['#ff3b30', '#ffd60a', '#ffffff', '#1f4d34'].map(c => `<button class="chip ${MK.col === c ? 'on' : ''}" data-act="mkCol" data-v="${c}" style="min-width:44px;background:${c};border-color:${MK.col === c ? '#1b2420' : 'var(--line)'};${MK.col === c ? 'outline:3px solid #1b2420' : ''}" aria-label="Colour"></button>`).join('')}
    <button class="chip" data-act="mkUndo">Undo</button><button class="chip" data-act="mkRevert">Original</button></div>
  ${MK.tool === 'text' ? `<label>Label text<input id="mkText" value="${esc(MK.text || '')}" placeholder="e.g. Remove this shrub"></label><div class="mut sm">Type the label, then tap the photo where it goes.</div>` : ''}
  <canvas id="mkC" style="width:100%;touch-action:none;border-radius:10px;background:#000;display:block;margin-top:8px"></canvas>
  <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px;margin-top:10px"><input type="checkbox" id="mkHide" ${hidden ? 'checked' : ''}> Hide from the client view</label></div>`;
}
function drawShape(g, sh, k) {
  g.strokeStyle = g.fillStyle = sh.c; g.lineWidth = sh.w * k; g.lineCap = g.lineJoin = 'round';
  const P = sh.p.map(([x, y]) => [x * k, y * k]);
  if (sh.t === 'pen') { g.beginPath(); P.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); }
  else if (sh.t === 'line' || sh.t === 'arrow') {
    if (P.length < 2) return; const [a, b] = [P[0], P[P.length - 1]];
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    if (sh.t === 'arrow') { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), h = sh.w * k * 4; g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[0] - h * Math.cos(ang - 0.45), b[1] - h * Math.sin(ang - 0.45)); g.lineTo(b[0] - h * Math.cos(ang + 0.45), b[1] - h * Math.sin(ang + 0.45)); g.closePath(); g.fill(); }
  } else if (sh.t === 'text') {
    const fs = sh.w * k * 6; g.font = `700 ${fs}px system-ui,sans-serif`; const w = g.measureText(sh.s).width;
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(P[0][0] - fs * 0.3, P[0][1] - fs * 1.05, w + fs * 0.6, fs * 1.4); g.fillStyle = sh.c; g.fillText(sh.s, P[0][0], P[0][1]);
  }
}
async function openMarkup(id) {
  const rec = await DB.get('photos', id); if (!rec) return;
  const img = new Image(); img.src = rec.orig || rec.dataUrl; await img.decode().catch(() => { });
  MK = { id, rec, img, tool: 'arrow', col: '#ff3b30', shapes: (rec.marks || []).slice(), cur: null, text: '' };
  sheet = { type: 'markup' }; renderSheet(); mkBind();
}
function mkBind() {
  const c = $('#mkC'); if (!c) return;
  const W = c.clientWidth, k0 = W / MK.img.width; c.width = W * devicePixelRatio; c.height = MK.img.height * k0 * devicePixelRatio; c.style.height = (MK.img.height * k0) + 'px';
  const draw = () => { const g = c.getContext('2d'), k = c.width / MK.img.width; g.drawImage(MK.img, 0, 0, c.width, c.height); MK.shapes.concat(MK.cur ? [MK.cur] : []).forEach(sh => drawShape(g, sh, k)); };
  MK.draw = draw; draw();
  const pt = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * MK.img.width, (e.clientY - r.top) / r.height * MK.img.height]; };
  const w = Math.max(3, MK.img.width / 250);
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); const p = pt(e);
    if (MK.tool === 'text') { const s2 = ($('#mkText') && $('#mkText').value || '').trim(); if (!s2) { toast('Type the label first'); return; } MK.text = s2; MK.shapes.push({ t: 'text', c: MK.col, w, p: [p], s: s2 }); draw(); return; }
    MK.cur = { t: MK.tool, c: MK.col, w, p: [p] }; };
  c.onpointermove = e => { if (!MK.cur) return; const p = pt(e); if (MK.cur.t === 'pen') MK.cur.p.push(p); else MK.cur.p[1] = p; draw(); };
  c.onpointerup = () => { if (MK.cur && MK.cur.p.length > 1) MK.shapes.push(MK.cur); MK.cur = null; draw(); };
}
async function mkSave() {
  const c = document.createElement('canvas'); c.width = MK.img.width; c.height = MK.img.height; const g = c.getContext('2d');
  g.drawImage(MK.img, 0, 0); MK.shapes.forEach(sh => drawShape(g, sh, 1));
  const rec = MK.rec; rec.orig = rec.orig || rec.dataUrl; rec.marks = MK.shapes; rec.dataUrl = MK.shapes.length ? c.toDataURL('image/jpeg', 0.85) : rec.orig;
  await DB.put('photos', rec); photoCache[rec.id] = rec.dataUrl;
  const A = area(), hide = $('#mkHide') && $('#mkHide').checked; A.hidePhotos = (A.hidePhotos || []).filter(x => x !== rec.id); if (hide) A.hidePhotos.push(rec.id); save();
  MK = null; sheet = null; render(); toast('Photo saved');
}


// ---------- delivery and disposal (job level, from the chosen options) ----------
const ORGANIC = ['mulch', 'soil'], AGG = ['aggregate', 'stone', 'bedding', 'drainstone'], HARD = ['pavers', 'slabUnits', 'wall', 'edgingBlock', 'border', 'wallCaps'];
function mPrice(id) { const m = E.MAT[id]; return m && m.landed != null ? m.landed * (1 + (m.markup || 0)) : 0; }
function logistics(j, force) {
  const NURSERY_PICKUP_H = 1.5; // person-hours to collect a plant order too small for nursery delivery (set by Dave, 2026-12-09)
  const BULK_PICKUP_H = 1; // person-hours for the crew to collect soil, mulch or gravel when the load is too small for a yard truck (charged by default on Dave's word, 2026-12-10; the one hour is Claude's figure)
  const zone = zoneFor(j), vol = { org: 0, agg: 0 }; let hard = false, plants = 0, soilOut = 0, debris = 0, green = 0, machH = 0, ownRent = false;
  // green waste the crew saw in each area (piles, limbs, brush), entered on the area page
  const greenSeen = j.areas.reduce((n, a) => n + (+a.green > 0 ? +a.green : 0), 0); green += greenSeen;
  j.areas.forEach(a => {
    const o = optsJ(j, a);
    a.items.forEach(it => {
      const ts = E.itemTiers(it), t = force && ts.includes(force) ? force : E.chosenTier(it);
      if ((it.extra || []).some(x => x.t === 'rent' && /^REN-00[345]$/.test(x.id))) ownRent = true; // an excavator already added by hand
      E.priceItem(it, t, o, PIDX).parts.forEach(p => {
        (p.mats || []).forEach(m => { const b = (m.slot || '').split('.')[0]; if (m.unit === 'yd³') { if (ORGANIC.includes(b)) vol.org += m.ord || 0; else if (AGG.includes(b)) vol.agg += m.ord || 0; } if (HARD.includes(b) && (m.ord || 0) > 0) hard = true; if (m.id === 'GTN') plants += m.q || 0; });
        (p.tasks || []).forEach(x => { if (x.id.startsWith('EXC-')) soilOut += x.q; if (x.id === 'SOD-REMOVE') soilOut += x.q * 2.5 / 324; if (x.id === 'PATIO-EXC') soilOut += x.q * E.digDepth(E.S[p.sid], it.m || {}) / 324; if (x.id === 'PAVER-LIFT') debris += x.q * 3 / 324; });
        if (p.dig && p.dig.method === 'machine') machH += p.dig.h || 0;
        if (p.sid === 474947) green += (+it.m.count || 0) * 0.5;
        if (p.sid === 478121) { const qa = it.qa || {}, per = { small: 1.5, med: 3, large: 5 }[qa['treerm.size'] || 'med'] || 3; green += (+it.m.count || 0) * per * (qa['treerm.wood'] === 'rounds' ? 0.4 : 1); }
      });
    });
  });
  const out = [];
  const truck = (key, label, V) => {
    if (V < 1.5) return; const n = Math.ceil(V / 12), per = V / n, big = per > 6;
    const id = zone === 1 ? (big ? 'BDEL-049' : 'BDEL-048') : zone === 2 ? (big ? 'BDEL-052' : 'BDEL-051') : (big ? 'BDEL-055' : 'BDEL-054');
    const fuel = big ? 'FUEL-058' : 'FUEL-057', q = zone === 3 ? n * 1.5 : n;
    out.push({ key, id, label: `${label} delivery`, q, unit: zone === 3 ? 'h' : 'trip', why: `${num(V, 2)} yd³ ordered` });
    out.push({ key: key + 'f', id: fuel, label: `${label} fuel surcharge`, q, unit: zone === 3 ? 'h' : 'trip', why: 'per delivery' });
  };
  truck('org', 'Soil and mulch', vol.org); truck('agg', 'Gravel and sand', vol.agg);
  // a load under 1.5 yd³ is not worth a yard truck: the crew collects it, one trip for soil, mulch and gravel together
  const smallV = [vol.org, vol.agg].filter(v => v >= 0.25 && v < 1.5).reduce((x, y) => x + y, 0);
  if (smallV > 0) out.push({ key: 'bulkp', id: 'BULK-PICKUP', label: 'Material pickup', q: 1, unit: 'trip', why: `${num(smallV, 2)} yd³, under the 1.5 a truck delivers: the crew collects it, ${num(BULK_PICKUP_H, 1)} person-hours`, price: BULK_PICKUP_H * M.rates.Standard, hrs: BULK_PICKUP_H });
  if (hard) out.push({ key: 'pal', id: 'DEL-011', label: 'Pallet / hardscape delivery', q: 1, unit: 'delivery', why: 'pavers, slabs or block ordered' });
  if (plants >= 15) out.push({ key: 'nur', id: 'DEL-010', label: 'Nursery delivery', q: 1, unit: 'delivery', why: `${plants} plants` });
  // under 15 plants the nursery does not deliver: the crew collects them, 1.5 person-hours at the Standard rate
  else if (plants > 0) out.push({ key: 'nurp', id: 'NURSERY-PICKUP', label: 'Nursery pickup', q: 1, unit: 'trip', why: `${plants} plants, under the 15 the nursery delivers: ${num(NURSERY_PICKUP_H, 1)} person-hours`, price: NURSERY_PICKUP_H * M.rates.Standard, hrs: NURSERY_PICKUP_H });
  if (soilOut >= 0.5) out.push({ key: 'soil', id: 'DSP-002', label: 'Dump fee: soil, fill and sod', q: Math.ceil(soilOut * 1.25 * 2) / 2, unit: 'yd³', why: `${num(soilOut, 1)} yd³ dug out, +25% swell` });
  // a small pile (a quarter to half a yard) often leaves with another load: shown, charged only when ticked
  else if (soilOut >= 0.25) out.push({ key: 'soil', id: 'DSP-002', label: 'Dump fee: soil, fill and sod', q: 0.5, unit: 'yd³', why: `${num(soilOut, 2)} yd³ dug out, a small load: tick if it is hauled to the dump`, manual: true });
  if (debris >= 0.25) out.push({ key: 'conc', id: 'DSP-003', label: 'Dump fee: concrete and paver debris', q: Math.ceil(debris * 2) / 2, unit: 'yd³', why: 'lifted paving' });
  out.push({ key: 'green', id: 'DSP-001', label: 'Dump fee: green waste', q: Math.ceil(green * 2) / 2, unit: 'yd³', why: green ? (greenSeen ? `${num(greenSeen, 1)} yd³ entered on the areas` + (green > greenSeen ? ', plus shrub and tree removal' : '') : 'shrub and tree removal') : 'enter loads if hauling, or on each area', manual: !green });
  // digging by machine: one mini excavator for the job, a day per 6 hours of digging
  const exr = E.REN['REN-003'];
  if (machH > 0 && !ownRent && exr) {
    out.push({ key: 'exc', id: 'REN-003', label: 'Mini excavator rental', q: Math.max(1, Math.ceil(machH / 6 - 1e-9)), unit: 'day', why: `${num(machH, 1)} h of machine digging`, price: exr.sell, unitCost: exr.direct || 0 });
    out.push({ key: 'excdel', id: zone === 1 ? 'DEL-007' : zone === 2 ? 'DEL-008' : 'DEL-009', label: 'Excavator delivery and pickup', q: 2, unit: zone === 3 ? 'h' : 'trip', why: 'tick if the rental yard delivers it', manual: true });
  }
  // own dump runs: crew travel, unloading and return (DUMP-RUN task), one per trailer load
  const LOAD_YD = 5; // the 6×12 trailer, 2 ft sides, about 5 yd³ level full (Dec 2026; was 8)
  // a quantity typed over the worked-out one: never below zero (audit 05: travel at -2 took $90 off a job)
  const qIn = v => v != null && v !== '' ? Math.max(0, +v || 0) : null;
  const ov0 = j.logi || {}, qOf = k => { const o2 = ov0[k] || {}; const base = out.find(x => x.key === k); if (!base) return 0; if (o2.on === false || (o2.on == null && base.manual)) return 0; return qIn(o2.q) != null ? qIn(o2.q) : base.q; };
  const loads = ['soil', 'conc', 'green'].reduce((n, k) => n + Math.ceil(qOf(k) / LOAD_YD - 1e-9), 0);
  const dr = E.T['DUMP-RUN'];
  if (loads && dr) { const h = (dr.bh[(j.settings.level || 1) - 1] || dr.bh[0]); const rate = j.settings.hourly === 'task' ? dr.rate : M.rates.Standard; out.push({ key: 'dumprun', id: 'DUMP-RUN', label: 'Dump runs: crew travel and unloading', q: loads, unit: 'load', why: `${num(h, 2)} person-hours per load`, price: h * rate, hrs: h }); }
  // travel per appointment by community (FIELD DEFAULTS travel.*)
  const city = (j.prop.city || '').trim().toLowerCase(), fee = (M.travel || {})[city];
  // appointments: days of one-time work (pickups and dump runs included, they can add a day), one per recurring visit, and
  // every visit of a care plan (Derek, 2026-12-19: travel is per visit on annual care plans)
  let oneOffH = out.reduce((n, x) => n + (x.hrs ? qOf(x.key) * x.hrs : 0), 0), visits = 0, planV = 0;
  j.areas.forEach(a => { const o = optsJ(j, a); a.items.forEach(it => { const ts = E.itemTiers(it), t = force && ts.includes(force) ? force : E.chosenTier(it); const r = E.priceItem(it, t, o, PIDX); if (r.recurring) visits = 1; else if (r.planVisits) planV += r.planVisits; else oneOffH += r.ph; }); });
  const appts = Math.ceil(oneOffH / ((+j.settings.crew || 2) * M.day_bh) - 1e-9) + visits + planV;
  // a community not in the table: the fee is typed in (or travel switched off) before the estimate can go out
  const feeIn = qIn((ov0.travel || {}).fee);
  if (appts > 0) out.push({ key: 'travel', id: 'TRAVEL', label: `Travel: ${j.prop.city || 'community not set'}`, q: appts, unit: 'appointment', why: (planV ? `${planV} care-plan visit${planV === 1 ? '' : 's'} a year included · ` : '') + (fee != null ? `${money(fee)} per appointment` : feeIn != null ? `${money(feeIn)} per appointment, entered` : 'community not in the travel table: enter the fee'), price: fee != null ? fee : (feeIn != null ? feeIn : 0), feeAsk: fee == null, feeMissing: fee == null && feeIn == null, planV });
  const ov = j.logi || {};
  return out.map(x => { const o2 = ov[x.key] || {}; const q = qIn(o2.q) != null ? qIn(o2.q) : x.q; const on = o2.on != null ? o2.on : (!x.manual && q > 0); const unit = x.price != null ? x.price : mPrice(x.id); return Object.assign(x, { q, on, auto: o2.q == null || o2.q === '', sell: on ? E.r2(q * unit) : 0, unitPrice: unit, cost: on ? q * (x.unitCost != null ? x.unitCost : x.hrs ? x.hrs * (M.plan_cost || 0) : x.price != null ? 0 : ((E.MAT[x.id] || {}).landed || 0)) : 0, feeMissing: on && x.feeMissing && q > 0, waived: x.key === 'travel' && o2.on === false }); }); // crew time on pickups and dump runs costs labour (repair register 12)
}

// ---------- measuring: shape calculator and satellite map ----------
const SHAPES = { rect: ['Rectangle', ['Length (ft)', 'Width (ft)']], circle: ['Circle', ['Diameter (ft)']], tri: ['Triangle', ['Base (ft)', 'Height (ft)']], area: ['Known area', ['Area (sq ft)']] };
function shapeCalc(sh) {
  const [a, b] = (sh.v || []).map(x => +x || 0);
  let A = 0, P = 0;
  if (sh.t === 'rect') { A = a * b; P = 2 * (a + b); } else if (sh.t === 'circle') { A = Math.PI * a * a / 4; P = Math.PI * a; } else if (sh.t === 'tri') { A = a * b / 2; P = a + b + Math.hypot(a, b); } else { A = a; }
  const k = sh.sub ? -1 : 1; return { A: A * k, P: sh.sub ? 0 : P };
}
function measureSheet(it) {
  const list = it.shapes = it.shapes || [];
  const tot = list.reduce((o, x) => { const c = shapeCalc(x); o.A += c.A; o.P += c.P; return o; }, { A: 0, P: 0 });
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Measure shapes</h2><button class="s o" data-act="closeSheet">Done</button></div>
  <div class="chips" style="margin-top:10px">${Object.entries(SHAPES).map(([k, [l]]) => `<button class="chip" data-act="shAdd" data-t="${k}">+ ${l}</button>`).join('')}</div>
  ${list.map((x, i) => `<div class="card" style="margin:8px 0"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>${SHAPES[x.t][0]} ${i + 1}</b><div class="bar" style="margin:0"><button class="s ${x.sub ? '' : 'o'}" data-act="shSub" data-i="${i}">${x.sub ? 'Cut-out' : 'Adds'}</button><button class="s d" data-act="shDel" data-i="${i}" aria-label="Remove">×</button></div></div>
    <div class="row">${SHAPES[x.t][1].map((l, j) => `<label>${l}<input type="number" step="any" min="0" inputmode="decimal" data-sh="${i}|${j}" value="${esc((x.v || [])[j] ?? '')}"></label>`).join('')}</div><div class="mut sm">${num(shapeCalc(x).A, 1)} sq ft</div></div>`).join('') || '<div class="mut">Add rectangles, circles and triangles. Mark beds, trees or buildings inside as cut-outs.</div>'}
  <div class="pricebar" style="margin-top:12px"><div><div class="mut">Total</div><b id="shTot">${num(tot.A, 1)} sq ft</b></div><div class="mut" id="shPer">Sum of outlines ≈ ${num(tot.P, 1)} ft</div></div>
  ${list.filter(x => !x.sub).length > 1 || list.some(x => x.t === 'tri' && !x.sub) ? `<div class="mut sm">The edge adds every shape's full outline${list.filter(x => !x.sub).length > 1 ? ': sides shared by two shapes count twice' : ''}${list.some(x => x.t === 'tri' && !x.sub) ? '; a triangle is taken as right-angled' : ''}. Used as a length, it is held until you measure the exposed edge and type it in.</div>` : ''}
  <div class="bar"><button data-act="shUse" data-k="area">Use area</button><button class="o" data-act="shUse" data-k="len">Use edge length</button></div></div>`;
}
let MAP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return new Promise((res, rej) => {
    const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(c);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = res; s.onerror = () => rej(new Error('offline')); document.head.appendChild(s);
  });
}
function geoArea(pts) { // spherical polygon area, m²
  const R = 6378137, rad = Math.PI / 180; let s = 0;
  for (let i = 0; i < pts.length; i++) { const p1 = pts[i], p2 = pts[(i + 1) % pts.length]; s += (p2.lng - p1.lng) * rad * (2 + Math.sin(p1.lat * rad) + Math.sin(p2.lat * rad)); }
  return Math.abs(s * R * R / 2);
}
function geoLen(pts, closed) { let d = 0; for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) d += pts[i].distanceTo ? pts[i].distanceTo(pts[(i + 1) % pts.length]) : 0; return d; }
function mapSheet() {
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 style="margin:0">Measure on map</h2><button class="s o" data-act="mapClose">Done</button></div>
  <div class="row" style="margin-top:8px"><label>Find address<input id="mapQ" value="${esc([job.prop.street, job.prop.city, 'BC'].filter(Boolean).join(', '))}"></label><div style="align-self:end;margin-bottom:10px"><button class="o w" data-act="mapFind">Find</button></div></div>
  <div id="map" style="height:min(60vh,520px);border-radius:12px;background:#dfe5dc"></div>
  <div class="pricebar" style="margin-top:10px"><div><div class="mut">Tap the corners of the area</div><b id="mapA">0 sq ft</b></div><div class="mut" id="mapP">Edge 0 ft · 0 points</div></div>
  <div class="bar"><button class="s o" data-act="mapUndo">Undo point</button><button class="s o" data-act="mapClear">Clear</button><button class="s" data-act="mapUse" data-k="area">Use area</button><button class="s o" data-act="mapUse" data-k="len">Use edge</button><button class="s o" data-act="mapUse" data-k="line">Use as line length</button></div>
  <div class="mut sm">Needs a connection. Satellite imagery © Esri, Maxar, Earthstar Geographics. Check key dimensions on site.</div></div>`;
}
async function openMap() {
  sheet = { type: 'map' }; renderSheet();
  try { await loadLeaflet(); } catch (e) { $('#map').innerHTML = '<div class="flag" style="margin:12px">The map needs a connection. Use Measure shapes offline.</div>'; return; }
  const m = L.map('map', { zoomControl: true, maxZoom: 21 });
  const key = ls.get('oce-mapkey', '') || M.map_key || '';
  L.tileLayer(key ? 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=' + encodeURIComponent(key) : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' }).addTo(m);
  m.setView([49.27, -124.18], 17);
  const pts = [], layer = L.polygon([], { color: '#c9732c', weight: 3, fillOpacity: 0.25 }).addTo(m), line = L.polyline([], { color: '#ffe08a', weight: 3, dashArray: '6 6' }).addTo(m), marks = L.layerGroup().addTo(m);
  const upd = () => {
    layer.setLatLngs(pts.length > 2 ? pts : []); line.setLatLngs(pts.length <= 2 ? pts : []);
    marks.clearLayers(); pts.forEach(p => L.circleMarker(p, { radius: 6, color: '#fff', fillColor: '#1f4d34', fillOpacity: 1, weight: 2 }).addTo(marks));
    const A = pts.length > 2 ? geoArea(pts) * 10.7639 : 0, P = geoLen(pts, pts.length > 2) * 3.28084, Lo = geoLen(pts, false) * 3.28084;
    MAP.A = A; MAP.P = P; MAP.Lo = Lo;
    $('#mapA').textContent = num(A, 0) + ' sq ft'; $('#mapP').textContent = `Edge ${num(P, 0)} ft · ${pts.length} points`;
  };
  m.on('click', e => { pts.push(e.latlng); upd(); });
  MAP = { m, pts, upd, A: 0, P: 0, Lo: 0 };
  find();
  async function find() {
    const q = ($('#mapQ').value || '').trim(); if (!q) return;
    try { const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ca&q=' + encodeURIComponent(q)).then(r => r.json()); if (r[0]) m.setView([+r[0].lat, +r[0].lon], 19); else toast('Address not found. Pan to it.'); } catch (e) { }
  }
  MAP.find = find;
}

let LAST_EDIT = 0;
function safeToReload() { const a = document.activeElement; return !(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) && Date.now() - LAST_EDIT > 8000 && !sheet && !saveTimer && !PENDING.size && !INFLIGHT && !DIRTY; }
// switch to the new version straight away; price data reloads with it. Fallback reload if the switch is slow.
let UPDATING = false;
async function applyUpdate(reg) {
  if (UPDATING) return; UPDATING = true;
  if (!(await flushSave()) || DIRTY || PENDING.size || INFLIGHT) { UPDATING = false; toast('Update paused: save your changes or a recovery file first.'); return; }
  window.__oceUpdating = true;
  if (reg && reg.waiting) reg.waiting.postMessage('skip');
  setTimeout(() => location.reload(), reg && reg.waiting ? 4000 : 0);
}
function showUpdate() {
  if ($('#upd')) return;
  const d = document.createElement('div'); d.id = 'upd'; d.className = 'updbar';
  d.innerHTML = '<span>A new version of the estimator is ready.</span><button class="s" id="updGo">Update now</button>';
  document.body.appendChild(d);
  $('#updGo').onclick = async () => applyUpdate(await navigator.serviceWorker.getRegistration());
}
// ================= RENDER =================
// screen-fit check: records anything wider than the screen on this device, so a sideways shift can be traced
let FIT_T = null;
function fitCheckSoon() { clearTimeout(FIT_T); FIT_T = setTimeout(fitCheck, 1500); }
function fitCheck() {
  try {
    const W = document.documentElement.clientWidth, vv = window.visualViewport, out = [];
    const clipped = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true; return false; };
    for (const el of document.querySelectorAll('#main *, #sheet *, #toast, .updbar, header#top *')) {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      if ((r.right > W + 1 || r.left < -1) && !clipped(el)) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} (${Math.round(r.left)} to ${Math.round(r.right)} px)`);
      if (out.length >= 6) break;
    }
    const shifted = window.scrollX || (vv && Math.round(vv.offsetLeft) > 0 && vv.scale <= 1.01);
    if (out.length || shifted) ls.set('oce-fit', { at: new Date().toISOString(), view, w: W, sw: document.documentElement.scrollWidth, scale: vv ? +vv.scale.toFixed(2) : 1, items: out, app: APP_VERSION });
  } catch (e) { }
}
function render() {
  if (!M) return;
  if (!job && view !== 'jobs' && view !== 'settings') view = 'jobs';
  const V = { jobs: vJobs, client: vClient, site: vSite, area: vArea, item: vItem, present: vPresent, send: vSend, settings: vSettings, conf: vConf }[view] || vJobs;
  try { $('#main').innerHTML = V() + (view === 'present' && CLIENT ? '<button class="clientDone" data-act="pinOpen">Done</button>' : ''); }
  catch (err) { console.error(err); $('#main').innerHTML = `<div class="card"><h2>Something went wrong on this screen</h2><div class="flag">${esc(err && err.message || err)}</div><div class="mut">Your estimate is saved. Go back and try again; if it repeats, send me a screenshot.</div><div class="bar"><button data-act="go" data-v="site">Back to site</button><button class="o" data-act="go" data-v="jobs">Estimates</button></div></div>`; }
  if (view !== 'present' && CLIENT) { CLIENT = false; ls.set('oce-client', null); }
  document.body.classList.toggle('client', CLIENT);
  nav(); updateHeader(); hydratePhotos(); fitCheckSoon(); dataIssueBar();
  if (sheet) renderSheet(); else $('#sheet').hidden = true;
}
const LOCK_ON = () => location.hash !== '#selftest' || ls.get('oce-locktest', false);
const exitPin = () => String(ls.get('oce-exit-pin', '1337'));
function pinSheet() {
  const dots = [0, 1, 2, 3].map(i => `<span class="pdot ${i < sheet.v.length ? 'on' : ''}"></span>`).join('');
  return `<div class="in pinpad"><h2>Estimator PIN</h2><div class="mut sm">Enter the PIN to leave the client view.</div><div class="pdots">${dots}</div>
    <div class="pkeys">${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k => `<button data-act="pinKey" data-k="${k}">${k}</button>`).join('')}<button class="o" data-act="pinCancel">Cancel</button><button data-act="pinKey" data-k="0">0</button><button class="o" data-act="pinDel" aria-label="Delete">⌫</button></div></div>`;
}
function renderSheet() {
  const el = $('#sheet');
  const it = itemOf();
  el.innerHTML = sheet.type === 'pin' ? pinSheet() : sheet.type === 'drafts' ? `<div class="in">${draftSheet()}</div>` : sheet.type === 'jclean' ? `<div class="in">${jcSheet()}</div>` : sheet.type === 'hw' ? `<div class="in">${hwSheet()}</div>` : sheet.type === 'add' ? addSheet() : sheet.type === 'extra' ? extraSheet() : sheet.type === 'custom' ? customSheet() : sheet.type === 'move' ? moveSheet() : sheet.type === 'measure' ? measureSheet(it) : sheet.type === 'map' ? mapSheet() : sheet.type === 'markup' ? markupSheet() : sheet.type === 'picker' ? pickerSheet(it) : sheet.type === 'order' ? orderEditSheet(sheet) : '';
  el.hidden = false;
}
// redraw without losing the box the user is in, what they typed or where the cursor is
function rerenderKeepScroll() {
  const y = window.scrollY, a = document.activeElement;
  let key = null, val = null, sel = null;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'file') {
    const attrs = a.getAttributeNames().filter(n => n.startsWith('data-') || n === 'id' || n === 'name');
    if (attrs.length) key = a.tagName.toLowerCase() + attrs.map(n => `[${n}="${CSS.escape(a.getAttribute(n))}"]`).join('');
    val = a.value; try { sel = [a.selectionStart, a.selectionEnd]; } catch (e) { }
  }
  render(); window.scrollTo(0, y);
  if (key) { const n = document.querySelector(key); if (n && n !== a) { if (n.type !== 'checkbox' && n.type !== 'radio' && n.value !== val) n.value = val; n.focus({ preventScroll: true });
    // number boxes have no cursor API: re-setting the value puts the cursor back at the end
    if (sel && sel[0] != null) { try { n.setSelectionRange(sel[0], sel[1]); } catch (e) { } } else if (n.type === 'number') { const v = n.value; n.value = ''; n.value = v; } } }
}
async function hydratePhotos() {
  for (const img of document.querySelectorAll('img[data-photo]')) {
    const id = img.dataset.photo;
    if (!photoCache[id]) { const p = await DB.get('photos', id).catch(() => null); if (p) photoCache[id] = p.dataUrl; }
    if (photoCache[id]) img.src = photoCache[id];
  }
}
function resizeImage(file, max = 1600) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.8)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('not an image')); };
    img.src = url;
  });
}
function setPath(obj, path, v) { const k = path.split('.'); let o = obj; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; }

// ================= EVENTS =================
async function doSendHW() {
      if(!acknowledgeBasis(job))return;
      if (!(await flushSave())) { toast('Save failed. Resolve local storage or save a recovery file before transferring to Homeworks.'); return; }
      // the Claude page holds the Homeworks login: save the file, then open the page with it
      if (blockCount(TOT(job))) { view = 'send'; render(); toast('Fix the missing entries first'); return; }
      // 95% gate: below it, show what to fix; sending anyway needs a written reason (kept in internal notes)
      { const cf = confidence(job); if (cf.outliers.length) { GATE_PASS = false; GATE = true; view = 'conf'; render(); window.scrollTo(0,0); toast('Review unusual supplier unit prices before sending'); return; } if (cf.score < CONF_GATE && !GATE_PASS && !(job.override && job.override.sig === ovrSig(job))) { GATE = true; view = 'conf'; render(); window.scrollTo(0, 0); toast(`Confidence ${Math.round(cf.score * 100)}%: fix the items below or send with a reason`); return; } }
      GATE_PASS = false;
      if (self.OCHW && OCHW.status().connected) { await hwOpen(); return; }
      const w = window.open(SEND_URL, '_blank', 'noopener');
      try { const f = await jobFile(); const u = URL.createObjectURL(f); const el = document.createElement('a'); el.href = u; el.download = f.name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); job.status = 'exported'; touch(); toast('Job file saved. Load it on the Send page.'); }
      catch (err) { toast('Could not make the file: ' + err.message); }
      if (!w) location.href = SEND_URL;
      return;
}
document.addEventListener('click', async e => {
  if(sheet?.type==='order'&&sheet.busy&&e.target.closest('[data-act]')?.dataset.act!=='recoveryBackup')return;
  if (e.target.id === 'sheet' && sheet && sheet.type === 'pin') { sheet = null; render(); return; }
  if (e.target.id === 'sheet') { if (MAP) { try { MAP.m.remove(); } catch (er) { } MAP = null; } sheet = null; render(); return; }
  const b = e.target.closest('[data-act]'); if (!b || (b.tagName === 'INPUT' && b.dataset.act !== 'markup')) return;
  const a = b.dataset.act, d = b.dataset;
  if (CLIENT && view === 'present' && !['cvAll', 'cvPick', 'cvSel', 'cvAdd', 'print', 'pinOpen', 'pinKey', 'pinDel', 'pinCancel'].includes(a)) return; // the client can pick options and finishes, nothing else
  const A = area(), it = itemOf();
  switch (a) {
    case 'go': if(d.v==='present'&&!acknowledgeBasis(job))break; if(d.v==='present'&&job?.designImport&&OCDesignImport.unresolved(job)){view='site';render();toast('Review all imported design items first');break} if(d.v==='present'&&job&&orderCard(job,true)&&!window.confirm('Material costs are still estimates. Confirm supplier terms before making a firm offer. Continue to presentation?'))break; view = d.v; RET = null; sheet = null; if (d.v === 'present' && LOCK_ON()) { CLIENT = true; ls.set('oce-client', job && job.id); } window.scrollTo(0, 0); render(); break;
    case 'cityList': job.prop.cityOther = false; job.prop.city = ''; save(); render(); break;
    case 'pinOpen': sheet = { type: 'pin', v: '' }; render(); break;
    case 'pinKey': if (sheet && sheet.type === 'pin' && sheet.v.length < 4) { sheet.v += d.k; if (sheet.v.length === 4) { if (sheet.v === exitPin()) { CLIENT = false; ls.set('oce-client', null); sheet = null; view = 'site'; window.scrollTo(0, 0); render(); toast('Back in estimator view'); } else { sheet.v = ''; renderSheet(); toast('Wrong PIN'); } } else renderSheet(); } break;
    case 'pinDel': if (sheet && sheet.type === 'pin') { sheet.v = sheet.v.slice(0, -1); renderSheet(); } break;
    case 'pinCancel': sheet = null; render(); break;
    case 'designMap': {
      try{const row=job?.designImport?.rows[+d.i];if(!row||row.resolution?.kind==='manual')throw Error('Reopen this review first.');if(job.areas.some(a=>a.items.some(it=>it.designSource===row.id)))throw Error('A linked item already exists.');const service=E.S[Number($('#designSvc'+d.i)?.value)],m=OCDesignImport.measurements(row,service||{},E);const ni=newItem(String(service.id)),finish=OCDesignImport.finish(row,service,E,OCC);if(finish&&Object.keys(finish.choices).length){ni.sel={X:{[service.id]:finish.choices}};if(finish.choices.pattern)ni.qa={'patio.pattern':finish.choices.pattern==='herring'?'complex':'simple'}}if(finish?.raised)ni.qa={...ni.qa,'raised.rows':String(finish.raised.rows),'raised.mesh':finish.raised.mesh?'yes':'no'};OCQ.apply(ni,E);Object.assign(ni.m,m);if(finish?.slotOverride){let x=finish.slotOverride;ni.cfg[service.id]=ni.cfg[service.id]||{tasks:{},slots:{}};ni.cfg[service.id].slots=ni.cfg[service.id].slots||{};ni.cfg[service.id].slots[x.slot]={...ni.cfg[service.id].slots[x.slot],mid:x.mid};ni.designMaterial={sid:service.id,slot:x.slot,sourceMid:x.mid}}ni.designSource=row.id;
      const ar=ensureArea('Design plan');ar.items.push(ni);row.resolution={kind:'mapped',itemId:ni.id,serviceId:+service.id};save();areaId=ar.id;itemId=ni.id;RET='site';tierTab=null;view='item';render();toast(finish?'Design finish carried over. Review scope and material price.':'Measured draft item added. Review scope and choices.');}catch(err){toast(err.message)}break;
    }
    case 'designManual': {
      const row=job?.designImport?.rows[+d.i],note=($('#designNote'+d.i)?.value||'').trim();if(!row||note.length<8){toast('Enter a specific reason or explain where the work was added.');break}if(job.areas.some(a=>a.items.some(it=>it.designSource===row.id))){toast('Remove linked items first.');break}row.resolution={kind:'manual',note:note.slice(0,350)};save();render();break;
    }
    case 'designArtApprove': {
      if(!job?.designImport?.artwork||OCDesignImport.unresolved(job)){toast('Complete measurement review first.');break}
      if(!confirm('Confirm the artwork matches the current estimate and material choices, and you have permission to include it in the proposal?'))break;
      try{const target=job,stamp=job.updated,art=OCDesignImport.artwork(job.designImport.artwork);await validateDesignImages(art);if(job!==target||job.updated!==stamp||view!=='site'||CLIENT)throw Error('Estimate changed. Review artwork again.');job.designImport.artReviewed=OCDesignImport.artBasis(job);save();render();toast('Artwork approved for this estimate.')}catch(e){toast(e.message)}break;
    }
    case 'designArtOff': {if(job?.designImport){delete job.designImport.artReviewed;save();render()}break}
    case 'designRetain': {
      const row=job?.designImport?.rows[+d.i];if(!row||job.areas.some(a=>a.items.some(it=>it.designSource===row.id)))break;
      if(!window.confirm('Exclude "'+row.name+'" from proposed pricing in this estimate? The original Design Studio scope is unchanged.'))break;
      row.resolution={kind:'manual',note:row.type==='additional'?'Additional work explicitly excluded from this estimate.':'Retained / not proposed; explicitly excluded from this estimate.'};save();render();break;
    }
    case 'designReopen': {const row=job?.designImport?.rows[+d.i];if(row?.resolution?.kind==='manual'){row.resolution=null;save();render()}break}
    case 'newJob': { const j = blankJob(); if (!(await createSavedJob(j))) break; job = j; ls.set('oce-current', job.id); view = 'client'; render(); break; }
    case 'demoJob': {
      const j = blankJob(); j.client = { name: 'Demo Client', email: '', phone: '', cell: '' }; j.prop = { street: '123 Demo Road', city: 'Parksville', zip: '', notes: 'Demo estimate for testing.' };
      j.wants = { text: 'Patchy lawn, want a patio out back, tidy up the beds and some colour by the front door. Deer come through.', tiles: ['Outdoor living', 'Better lawn', 'Colour'] };
      const ar = (n) => ({ id: uid(), name: n, f: { condition: 'normal', ground: 'normal', slope: 'flat', wetness: 'dry', access: 'direct' }, photos: [], items: [], notes: '' });
      const back = ar('Back yard'), front = ar('Front yard');
      back.items.push({ id: uid(), kind: 'family', fam: 'patio', pick: 'S', mode: 'custom', m: { area: 200, len: 60 }, cfg: {}, extra: [{ t: 'custom', tier: 'P', name: 'Natural flagstone (demo price)', q: 210, unit: 'sq ft', cost: 12, markup: 0.25 }] });
      back.items.push({ id: uid(), kind: 'family', fam: 'lawnreno', pick: 'S', m: { area: 2500 }, cfg: {} });
      back.items.push({ id: uid(), kind: 'family', fam: 'edging', pick: 'S', m: { len: 80 }, cfg: {} });
      front.items.push({ id: uid(), kind: 'family', fam: 'beds', pick: 'S', m: { area: 400, len: 90, hours: 6, depth: 3 }, cfg: {} });
      const pl = { id: uid(), kind: 'planting', name: 'Front door planting', plants: [], q: { sun: 'P', deer: 'heavy', water: 'any', height: 'any', seasons: [], native: false, evergreen: false, theme: 'deer', bed: 120 }, pick: 'S', m: {} };
      const r = buildPlan(pl, 4242); pl.plants = r.plants || []; pl.planSeed = 4242; front.items.push(pl);
      j.areas = [back, front]; if (!(await createSavedJob(j))) break; job = j; ls.set('oce-current', j.id); view = 'present'; window.scrollTo(0, 0); render(); toast('Demo estimate loaded: this is the client view'); break;
    }
    case 'openJob': job = jobs.find(j => j.id === d.id); ls.set('oce-current', job.id); view = 'site'; render(); break;
    case 'dupJob': { const src = jobs.find(j => j.id === d.id); const c = JSON.parse(JSON.stringify(src)); c.id = uid(); c.created = c.updated = new Date().toISOString(); c.status = 'draft'; c.client.name = (c.client.name || 'Client') + ' (copy)'; c.areas.forEach(x => { x.photos = []; x.hidePhotos = []; });
      // a copy is a new estimate: nothing sent, no override, no Homeworks customer or property until it is matched again (audit 07)
      ['hw', 'hwPending', 'issued', 'revising', 'override', 'title'].forEach(k => delete c[k]); delete c.client.hwId; delete c.prop.hwPropId;
      delete c.tok; delete c.rateReviews; delete c.supplyApproval; delete c.orderInputs; delete c.privateChoice; delete c.mp; c.priceBasis=freshBasis(); if (!(await createSavedJob(c))) break; toast('Copied without photos. Match the customer again before sending.'); render(); break; }
    case 'delJob': { if (!window.confirm('Delete this estimate from the tablet?')) return; const id = job.id; job = null; view = 'jobs'; await removeJobs([id]); render(); break; }
    case 'appCheckUpdate': { if (!navigator.onLine || !navigator.serviceWorker) { toast('App update needs an internet connection'); break; } try { const reg = await navigator.serviceWorker.getRegistration(); if (!reg) { toast('Open Update recovery'); break; } await reg.update(); if (reg.waiting) showUpdate(); else toast(reg.installing ? 'Downloading update: wait for the update banner' : 'No newer app update found. Use Update recovery if needed.'); } catch (err) { toast('Update check failed: ' + err.message + '. Use Update recovery.'); } break; }
    case 'retrySave': { const ok = await flushSave(); toast(ok ? 'Saved' : 'Still not saved: free some space on the tablet or keep the app open'); break; }
    case 'hwUse': hwUse(+d.id); rerenderKeepScroll(); toast('Linked to the Homeworks customer'); break;
    case 'hwUnlink': hwUnlink(); rerenderKeepScroll(); break;
    case 'tile': { const t = d.t, l = job.wants.tiles; const i = l.indexOf(t); i < 0 ? l.push(t) : l.splice(i, 1); save(); rerenderKeepScroll(); break; }
    case 'addSug': {
      const sel = $('#sgArea'); let tgt;
      if (!sel || sel.value === '__new') tgt = ensureArea(job.areas.length ? 'Area ' + (job.areas.length + 1) : 'Front yard');
      else tgt = job.areas.find(x => x.id === sel.value);
      const ni = addItem(tgt, d.k); toast(`Added ${itemTitle(ni)} to ${tgt.name}`); rerenderKeepScroll(); break;
    }
    case 'addArea': { const x = ensureArea(d.n); save(); areaId = x.id; view = 'area'; render(); break; }
    case 'addAreaNamed': { const n = ($('#newArea').value || '').trim(); if (!n) { toast('Type an area name'); return; } const x = ensureArea(n); save(); areaId = x.id; view = 'area'; render(); break; }
    case 'openArea': areaId = d.id; view = 'area'; window.scrollTo(0, 0); render(); break;
    case 'renameArea': sheet = null; $('#sheet').innerHTML = `<div class="in"><h2>Rename area</h2><label>Name<input id="renIn" value="${esc(A.name)}"></label><div class="bar"><button data-act="renSave">Save</button><button class="o" data-act="closeSheet">Cancel</button></div></div>`; $('#sheet').hidden = false; break;
    case 'renSave': { const n = ($('#renIn').value || '').trim(); if (n) { A.name = n; save(); } $('#sheet').hidden = true; render(); break; }
    case 'delArea': if (A.items.length && !window.confirm(`Delete ${A.name} and its ${A.items.length} items?`)) return; const gone = A.photos.slice(); job.areas = job.areas.filter(x => x !== A); for (const id of gone) await dropPhoto(id); save(); view = 'site'; render(); break;
    case 'factor': A.f[d.k] = d.v; save(); rerenderKeepScroll(); break;
    case 'noteChip': { const tg = d.s === 'job' ? job : A; if (!tg) break; const lines = String(tg.notes || '').split('\n'), i = lines.findIndex(x => x.trim() === d.t);
      if (i >= 0) lines.splice(i, 1); else { while (lines.length && lines[lines.length - 1].trim() === '') lines.pop(); lines.push(d.t); }
      tg.notes = lines.join('\n'); save(); rerenderKeepScroll(); break; }
    case 'delPhoto': A.photos = A.photos.filter(x => x !== d.id); A.hidePhotos = (A.hidePhotos || []).filter(x => x !== d.id); await dropPhoto(d.id); save(); rerenderKeepScroll(); break;
    case 'addWork': sheet = { type: 'add', q: '' }; renderSheet(); setTimeout(() => $('#addSearch') && $('#addSearch').focus(), 50); break;
    case 'addPlanting': { const ni = addItem(A, 'planting'); itemId = ni.id; view = 'item'; tierTab = 'S'; render(); break; }
    case 'addKey': { const ni = addItem(A, d.k); sheet = null; itemId = ni.id; tierTab = null; view = 'item'; window.scrollTo(0, 0); render(); break; }
    case 'closeSheet': sheet = null; $('#sheet').hidden = true; render(); break;
    case 'markup': openMarkup(d.id); break;
    case 'mkTool': MK.tool = d.v; renderSheet(); mkBind(); break;
    case 'mkCol': MK.col = d.v; renderSheet(); mkBind(); break;
    case 'mkUndo': MK.shapes.pop(); MK.draw(); break;
    case 'mkRevert': MK.shapes = []; MK.draw(); break;
    case 'mkSave': await mkSave(); break;
    case 'sel': case 'cvSel': { const ar = job.areas.find(x => x.id === d.a), x = ar && ar.items.find(i => i.id === d.i); if (!x) break; x.sel = x.sel || {}; x.sel[d.t] = x.sel[d.t] || {}; x.sel[d.t][d.sid] = Object.assign(x.sel[d.t][d.sid] || {}, { [d.g]: d.v }); if (d.g === 'pattern') { const lv = { herring: 'complex' }[d.v] || 'simple'; (x.qa = x.qa || {})['patio.pattern'] = lv; OCQ.apply(x, E); } save(); rerenderKeepScroll(); break; }
    case 'qa': (it.qa = it.qa || {})[d.k] = d.v; OCQ.apply(it, E); save(); rerenderKeepScroll(); break;
    case 'chk': { const c = (it.chk = it.chk || {}); const l = c[d.sid] = c[d.sid] || []; const i = +d.i; const k = l.indexOf(i); k < 0 ? l.push(i) : l.splice(k, 1); save(); rerenderKeepScroll(); break; }
    case 'measure': sheet = { type: 'measure' }; renderSheet(); break;
    case 'shAdd': (it.shapes = it.shapes || []).push({ t: d.t, v: [] }); save(); renderSheet(); break;
    case 'shDel': it.shapes.splice(+d.i, 1); save(); renderSheet(); break;
    case 'shSub': it.shapes[+d.i].sub = !it.shapes[+d.i].sub; save(); renderSheet(); break;
    case 'shUse': { const tot = (it.shapes || []).reduce((o, x) => { const c = shapeCalc(x); o.A += c.A; o.P += c.P; return o; }, { A: 0, P: 0 }); it.m[d.k] = +(d.k === 'area' ? tot.A : tot.P).toFixed(1);
      // an edge worked out from several shapes or a triangle is an estimate of the outline, not the exposed edge (repair register P2)
      if (d.k === 'len') { if ((it.shapes || []).filter(x => !x.sub).length > 1 || (it.shapes || []).some(x => x.t === 'tri' && !x.sub)) it.lenFrom = 'shapes'; else delete it.lenFrom; } save(); sheet = null; render(); toast((d.k === 'area' ? 'Area ' : 'Edge ') + it.m[d.k] + (d.k === 'area' ? ' sq ft' : ' ft')); break; }
    case 'mapMeasure': openMap(); break;
    case 'mapFind': if (MAP) MAP.find(); break;
    case 'mapUndo': if (MAP) { MAP.pts.pop(); MAP.upd(); } break;
    case 'mapClear': if (MAP) { MAP.pts.length = 0; MAP.upd(); } break;
    case 'mapUse': if (MAP) { const v = d.k === 'area' ? MAP.A : d.k === 'len' ? MAP.P : MAP.Lo; const key = d.k === 'area' ? 'area' : 'len'; if (!(v > 0)) { toast('Tap at least ' + (d.k === 'area' ? 3 : 2) + ' points'); return; } it.m[key] = Math.round(v); it.mapPts = MAP.pts.map(p => [+p.lat.toFixed(7), +p.lng.toFixed(7)]); save(); toast((key === 'area' ? 'Area ' : 'Length ') + it.m[key] + (key === 'area' ? ' sq ft' : ' ft')); } break;
    case 'mapClose': if (MAP) { try { MAP.m.remove(); } catch (e) { } MAP = null; } sheet = null; $('#sheet').hidden = true; render(); break;
    case 'rateResetOption': {
      const target = E.priceItem(it, tierTab, optsJ(job,A), PIDX).parts.find(x=>String(x.sid)===d.sid);
      const adj = it.rateAdjust?.[tierTab]?.[d.sid];
      if (adj && target) { if (target.rateReview?.stale) delete adj.service; (target.tasks || []).filter(x=>x.stale).forEach(x=>delete adj[x.row]); CONF_MEMO.k=null; save(); rerenderKeepScroll(); }
      break;
    }
    case 'tok':
    case 'rateApply':
    case 'rateReset':
    case 'rateFlag': {
      const g = confidence(job).labour.find(x => x.key === d.k); if (!g) { toast('Rate changed; reopen confidence'); break; }
      const info = g.info || {}, item = job.areas.find(a => a.id === g.aid)?.items.find(x => x.id === g.iid);
      if (!item) break;
      job.tok = job.tok || {};
      if (d.act === 'tok') {
        if (info.stale) { toast('Review or reset the stale adjustment first'); break; }
        if (g.checked) delete job.tok[g.key]; else job.tok[g.key] = { sig: g.signature, at: new Date().toISOString() };
      } else if (d.act === 'rateFlag') {
        job.rateReviews = job.rateReviews || {};
        if (job.rateReviews[g.key]) delete job.rateReviews[g.key];
        else job.rateReviews[g.key] = { task: g.task, service: g.sid, name: g.name, master: M.version, tier: g.t, level: job.settings.level, unit: g.unit, quantity: g.q, baselineHours: info.baselineH ?? g.hrs, proposedHours: g.hrs, productionRate: g.q > 0 ? g.q/g.hrs : null, at: new Date().toISOString() };
      } else if (d.act === 'rateReset') {
        const adj = item.rateAdjust?.[g.t]?.[g.sid]; if (adj) delete adj[g.row]; delete job.tok[g.key];
      } else {
        if (!info.context) { toast('Edit the service inputs instead'); break; }
        const mode = d.mode, field = mode === 'rate' ? 'data-rate-value' : 'data-hours-value';
        const input = document.querySelector(`[${field}="${CSS.escape(g.key)}"]`), v = input && input.value !== '' ? Number(input.value) : NaN;
        const h = mode === 'rate' ? g.q/v : v;
        if (!['rate','hours'].includes(mode) || !Number.isFinite(v) || v <= 0 || v > 1e6 || !Number.isFinite(h) || h <= 0 || h > 500) { toast('Enter a positive rate or hours (maximum 500 person-hours)'); break; }
        item.rateAdjust = item.rateAdjust || {}; item.rateAdjust[g.t] = item.rateAdjust[g.t] || {}; const bySvc = item.rateAdjust[g.t];
        bySvc[g.sid] = bySvc[g.sid] || {}; bySvc[g.sid][g.row] = { mode, value: v, context: info.context };
        delete job.tok[g.key]; toast('Hours updated. Confirm the rate when checked.');
      }
      CONF_MEMO.k = null; save(); rerenderKeepScroll(); break;
    }
    case 'rateExport': {
      const data = { format: 'oc-master-rate-review', version: 1, master: M.version, flags: Object.values(job.rateReviews || {}) };
      const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      const a = document.createElement('a'); a.href=url; a.download='oc-master-rate-review.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000); break;
    }
    case 'warmPhotos':warmPhotos();break;
    case 'orderEdit':orderEdit(+d.i);break;
    case 'orderEditSave':await orderEditSave();break;
    case 'orderNoticeClear':ORDER_NOTICE=null;rerenderKeepScroll();break;
    case 'privateChoice':{const v=planningSummary(job,TOT(job),orderRows(job));job.privateChoice=v.active?'':v.key;touch();rerenderKeepScroll();break}
    case 'orderOK': await confirmOrder(false); break;
    case 'orderClear': await confirmOrder(true); break;
    case 'mpSet': { const inp = document.querySelector(`[data-mpv="${CSS.escape(d.id)}"]`), mt = E.MAT[d.id] || {}; const raw = inp && inp.value !== '' ? Number(inp.value) : mt.landed;
      if (raw == null || !Number.isFinite(+raw) || +raw < 0 || +raw > 1e6) { toast('Enter a valid non-negative supplier unit price'); break; }
      const v = +raw, entry = { p: v, d: new Date().toISOString().slice(0, 10) };
      if (materialOutlier(mt, v)) {
        const row = confidence(job).materials.find(x => x.id === d.id);
        const qty = row?.ord || 0;
        const reason = window.prompt(`Check the supplier unit: ${mt.name}
Entered ${money(v)} per ${mt.unit} vs book ${money(mt.landed)} per ${mt.unit}.
${num(qty, 2)} ${mt.unit} costs ${money(qty*v)} before markup (book ${money(qty*mt.landed)}).
Convert any pack/roll price to the displayed unit first. If the unit price is correct, enter the supplier/source and reason; otherwise Cancel.`);
        if (!reason || reason.trim().length < 8) { toast('Price not confirmed. Check the unit or enter a meaningful reason.'); break; }
        entry.review = { price: v, book: +mt.landed, unit: mt.unit, reason: reason.trim() };
      }
      if(!allowJobPrice(d.id,entry))break; job.mp = job.mp || {}; job.mp[d.id] = entry; save(); toast(`${mt.name}: ${money(v)}/${mt.unit} confirmed for this job`); rerenderKeepScroll(); break; }
    case 'mpSave': { const pb = PB(), x = (job.mp || {})[d.id]; if (x && materialOutlier(E.MAT[d.id] || {}, x.p)) { toast('Unusual prices stay estimate-only; review the Master separately.'); break; } if (x) { pb[d.id] = { p: x.p, d: x.d }; ls.set('oce-pricebook', pb); toast('Saved for reference only'); } rerenderKeepScroll(); break; }
    case 'mpClear': { if(!allowJobPrice(d.id,null))break; if (job.mp) delete job.mp[d.id]; save(); rerenderKeepScroll(); break; }
    case 'mpForget': { const pb = PB(); delete pb[d.id]; ls.set('oce-pricebook', pb); rerenderKeepScroll(); break; }
    case 'openItem': RET = null; itemId = d.id; tierTab = null; view = 'item'; window.scrollTo(0, 0); render(); break;
    case 'fixIssue': {
      const a = job.areas.find(y => y.id === d.a); if (a) areaId = a.id;
      RET = ['send', 'present', 'area', 'site', 'conf'].includes(view) ? view : null; itemId = d.i; tierTab = d.t; view = 'item'; render();
      setTimeout(() => {
        const ins = [...document.querySelectorAll('input.need')], tgt = ins[0] || document.querySelector('.ed-flag, .flag');
        if (tgt) { tgt.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (tgt.tagName === 'INPUT') setTimeout(() => tgt.focus({ preventScroll: true }), 350); } else window.scrollTo(0, 0);
      }, 60);
      break;
    }
    case 'tier': tierTab = d.t; rerenderKeepScroll(); break;
    case 'pickTier': it.pick = d.t; save(); rerenderKeepScroll(); break;
    case 'mode': it.mode = d.v === 'custom' ? 'custom' : undefined; save(); rerenderKeepScroll(); break;
    case 'delItem': if (!window.confirm('Remove this item?')) return; A.items = A.items.filter(x => x !== it); save(); view = 'area'; render(); break;
    case 'moveItem': sheet = { type: 'move' }; renderSheet(); break;
    case 'moveTo': { const to = job.areas.find(x => x.id === d.id); A.items = A.items.filter(x => x !== it); to.items.push(it); areaId = to.id; sheet = null; save(); render(); toast('Moved to ' + to.name); break; }
    case 'addExtra': sheet = { type: 'extra', q: '' }; renderSheet(); break;
    case 'exAdd': (it.extra = it.extra || []).push({ t: d.t, id: d.id, q: 1, tier: 'all' }); sheet = null; save(); render(); toast('Added. Set the quantity.'); break;
    case 'addCustom': sheet = { type: 'custom' }; renderSheet(); break;
    case 'cuSave': { const nm = ($('#cuName').value || '').trim(); const c = parseFloat($('#cuC').value); if (!nm || !(c >= 0)) { toast('Name and cost are needed'); return; } (it.extra = it.extra || []).push({ t: 'custom', tier: E.itemTiers(it).length > 1 ? tierTab : 'all', name: nm, q: parseFloat($('#cuQ').value) || 1, unit: $('#cuU').value || 'each', cost: c, markup: (parseFloat($('#cuM').value) || 0) / 100 }); sheet = null; save(); render(); break; }
    case 'delExtra': it.extra.splice(+d.i, 1); save(); rerenderKeepScroll(); break;
    case 'sepOn': it.sep = true; save(); rerenderKeepScroll(); toast('Kept as a different bed'); break;
    case 'sepOff': delete it.sep; save(); rerenderKeepScroll(); break;
    case 'finOff': { const pl = (A || { items: [] }).items.find(x => x.id === d.i); if (pl) { pl.finish = false; save(); rerenderKeepScroll(); toast('Soil and mulch finish taken off the planting'); } break; }
    // planting
    case 'plLock': { const pl = it.plants[+d.i]; if (pl) { pl.lock = !pl.lock; save(); rerenderKeepScroll(); } break; }
    case 'plSwap': {
      // one plant out, another palette plant of the same layer in, same count; nothing else moves
      const i = +d.i, pl = it.plants[i]; if (!pl || !pl.pe) break;
      it.planSeed = (it.planSeed || 1) + 104729;
      const r = buildPlan(it, it.planSeed, { keep: it.plants.filter((p, n) => n !== i && p.pe && !p.tt), avoid: [pl.pe], only: { layer: pl.layer, n: pl.role === 'feature' ? plQty(pl, 'P') : plQty(pl, 'S') } });
      if (r.err || !r.plants.length) { toast(r.err || `No other ${LAYER_NAME[pl.layer]} in the palette suits this bed and is in stock.`); break; }
      it.plants.splice(i, 1, ...r.plants); fixPlants(job); save(); rerenderKeepScroll(); toast(`${pl.cn} swapped for ${r.plants[0].cn}`); break;
    }
    case 'hgKind': it.hedge.kind = it.hedge.kind === d.k ? '' : d.k; it.hedge.variety = ''; hedgeApply(it); save(); rerenderKeepScroll(); break;
    case 'hgH': it.hedge.h = +d.v; hedgeApply(it); save(); rerenderKeepScroll(); break;
    case 'useBed': it.q.bed = d.v; save(); rerenderKeepScroll(); break;
    case 'pq': it.q[d.k] = d.v; (it.qset = it.qset || {})[d.k] = true; save(); rerenderKeepScroll(); break;
    case 'pseason': { const l = it.q.seasons; const i = l.indexOf(d.v); i < 0 ? l.push(d.v) : l.splice(i, 1); save(); rerenderKeepScroll(); break; }
    case 'ptog': it.q[d.k] = !it.q[d.k]; save(); rerenderKeepScroll(); break;
    case 'ptheme': it.q.theme = it.q.theme === d.v ? '' : d.v; save(); rerenderKeepScroll(); break;
    case 'ttPick': {
      const g = PP.pairs.find(x => x.id === d.g), o = g && g.options.find(x => x.id === d.o); if (!o) break;
      it.tt = it.tt || {}; const off = it.tt[g.id] === o.id;
      it.plants = (it.plants || []).filter(p => p.tt !== g.id);
      if (off) delete it.tt[g.id];
      else {
        it.tt[g.id] = o.id; const r0 = (PIDX.byVar[o.variety] || [])[0];
        // the client's pick always lands on the schedule. Not on Green Thumb's list: it goes in as an order-in line
        // that cannot be sent until a supplier price is typed in
        const line = { variety: o.variety, type: r0 ? r0.type : '', qty: ttQty(it, g, o), role: g.role || 'shrub', tt: g.id };
        if (r0) line.pick = picksFor(o.variety); else { line.pick = {}; line.manual = { pot: g.role === 'small' ? '#1' : g.role === 'feature' ? '#10' : '#5', cost: '' }; }
        it.plants = it.plants.filter(p => p.variety !== o.variety); // the client's pick replaces the same plant from the automatic plan
        it.plants.push(line);
        if (!r0) { fixPlants(job); save(); rerenderKeepScroll(); toast(`${o.name} is not on the stock list. Enter Green Thumb's price on the plant schedule.`); break; }
      }
      fixPlants(job); save(); rerenderKeepScroll(); toast(off ? `${o.name} removed` : `${g.label}: ${o.name}`); break;
    }
    case 'picker': sheet = { type: 'picker', f: {} }; renderSheet(); break;
    case 'pkTog': sheet.f[d.k] = !(Object.assign({ inStock: true }, it.q, sheet.f)[d.k]); renderSheet(); break;
    case 'pkOther': {
      const v = (($('#pkOther') || {}).value || '').trim(); if (!v) break;
      if (PIDX.byVar[v]) { toast('That plant is on the list: add it below'); break; }
      if ((it.plants || []).some(p => p.variety === v)) { toast('Already on the schedule'); break; }
      // not on the stock list: an order-in line that cannot be sent until the supplier price is typed on the schedule
      it.plants.push({ variety: v, type: '', qty: 1, pick: {}, manual: { pot: '#2', cost: '' } });
      save(); renderSheet(); toast(`${v} added as order in. Enter the supplier price on the plant schedule.`); break;
    }
    case 'pkAdd': {
      const v = d.v, inp = document.querySelector(`[data-pkq="${CSS.escape(v)}"]`), qty = Math.max(1, parseInt(inp && inp.value) || 1);
      const r0 = (PIDX.byVar[v] || [])[0];
      it.plants.push(Object.assign({ variety: v, type: r0 ? r0.type : '', qty, pick: it.lv === 2 && r0 ? levelPicks(v, PIDX.palOf && PIDX.palOf[v] ? layerRole(PIDX.palOf[v].layer) : roleOf(r0)) : picksFor(v) }, PIDX.palOf && PIDX.palOf[v] ? { cn: PIDX.palOf[v].cn || PIDX.palOf[v].name, layer: PIDX.palOf[v].layer } : {}, r0 && !r0.sun ? { unv: true } : {}));
      fixPlants(job); save(); const y = $('#sheet .in').scrollTop; renderSheet(); $('#sheet .in').scrollTop = y; toast(`Added ${qty} × ${v}`); break;
    }
    case 'planBuild': case 'planShuffle': {
      if (a === 'planBuild' && (it.plants || []).length && !window.confirm('Replace the current plant schedule with a new plan?')) return;
      it.planSeed = a === 'planShuffle' ? (it.planSeed || 1) + 7919 : (it.planSeed || Date.now() % 100000);
      // the client's this-or-that picks and every plant marked Keep stay; the rest of the bed is planned around them
      const kept = (it.plants || []).filter(p => p.tt || p.lock);
      const r = buildPlan(it, it.planSeed, { keep: kept.filter(p => p.lock && !p.tt) });
      if (r.err) { toast(r.err); return; }
      it.lv = 2; // a built plan carries a quantity per level
      it.plants = kept.concat(r.plants); fixPlants(job); save(); rerenderKeepScroll();
      toast(`${it.plants.reduce((x, p) => x + plQty(p, 'S'), 0)} plants at Signature spacing, ${Math.round((r.evergreen || 0) * 100)}% evergreen, colour in ${(r.seasons || []).map(x => SEASON_NAME[x]).join(', ') || 'no season'}${r.miss.length ? '. Nothing in the palette suits this bed for: ' + r.miss.join(', ') : ''}${r.short.length ? '. Stock ran short by ' + r.short.join(', ') : ''}`); break;
    }
    case 'delPlant': it.plants.splice(+d.i, 1); save(); rerenderKeepScroll(); break;
    // present
    case 'cvPick': { const ar = job.areas.find(x => x.id === d.a), x = ar.items.find(i => i.id === d.i); x.pick = d.t; save(); rerenderKeepScroll(); break; }
    case 'cvAdd': { const ar = job.areas.find(x => x.id === d.a); const ni = addItem(ar, d.k); if (d.k !== 'planting' && d.k !== 'hedge') ni.m = Object.assign(ni.m || {}, carryMeas(ar.items.find(i => (M.addons[itemKey(i)] || []).map(String).includes(d.k)), ni)); save(); toast('Added ' + itemTitle(ni) + (d.k === 'planting' ? '. Pick plants on the Site tab.' : '')); rerenderKeepScroll(); break; }
    case 'print': {if(orderCard(job,true)&&!window.confirm('This estimate still requires a material review before it becomes a firm quote. Print an estimate?'))break;if(!isReady(TOT(job))){toast('Some parts are still to be priced');break}const target=job,stamp=job.updated;b.disabled=true;try{const images=[...document.querySelectorAll('#main .cv img')];for(let img of images)img.loading='eager';await Promise.race([Promise.allSettled([document.fonts?.ready,...images.map(img=>img.decode().catch(()=>{}))]),new Promise(res=>setTimeout(res,3500))]);if(job!==target||job.updated!==stamp||view!=='present'||!isReady(TOT(job)))throw Error('Proposal changed. Print again.');window.print()}catch(e){toast(e.message)}finally{b.disabled=false}break;}
    case 'cvAll': job.areas.forEach(ar => ar.items.forEach(x => { if (E.itemTiers(x).includes(d.t)) x.pick = d.t; else if (E.itemTiers(x).length > 1) x.pick = E.itemTiers(x).slice(-1)[0]; })); save(); rerenderKeepScroll(); break;
    // send
    case 'titleAuto': { job.title = ''; save(); rerenderKeepScroll(); break; }
    case 'drOpen': { if (!navigator.onLine) { toast('Needs signal'); break; } DR = null; sheet = { type: 'drafts' }; await drLoad(); break; }
    case 'drScope': { DR.scope = d.v; renderSheet(); break; }
    case 'drSel': { const shown = DR.list.filter(e => DR.scope === 'all' || e.app); DR.sel = new Set(d.v === 'none' ? [] : shown.filter(e => d.v === 'all' || e.age >= DR.days).map(e => e.id)); renderSheet(); break; }
    case 'drDel': { const ids = DR.list.filter(e => DR.sel.has(e.id) && (DR.scope === 'all' || e.app)).map(e => e.id); if (!ids.length) break;
      if (!window.confirm(`Delete ${ids.length} draft estimate${ids.length === 1 ? '' : 's'} in Homeworks? You can undo this straight after, or restore them in Homeworks later.`)) break;
      DR.busy = true; renderSheet();
      try { const done = await OCHW.deleteDrafts(ids); DR.undo = done; DR.msg = `Deleted ${done.length} draft${done.length === 1 ? '' : 's'}.${done.length < ids.length ? ` ${ids.length - done.length} skipped because they changed or were sent.` : ''}`; DR.busy = false; await drLoad(); }
      catch (err) { DR.busy = false; DR.err = err.message; renderSheet(); }
      break; }
    case 'drUndo': { if (!DR.undo || !DR.undo.length) break; DR.busy = true; renderSheet();
      try { const n = await OCHW.restoreDrafts(DR.undo); DR.msg = `Restored ${n} draft${n === 1 ? '' : 's'}.`; DR.undo = null; DR.busy = false; await drLoad(); } catch (err) { DR.busy = false; DR.err = err.message; renderSheet(); }
      break; }
    case 'jcOpen': jcOpen(); break;
    case 'jcDel': { const ids = [...JC.sel]; if (!ids.length) break;
      if (!window.confirm(`Delete ${ids.length} estimate${ids.length === 1 ? '' : 's'} and their photos from this tablet? This cannot be undone unless you saved a backup.`)) break;
      if (job && JC.sel.has(job.id)) job = null; await removeJobs(ids); JC.sel = new Set(); toast(`Deleted ${ids.length} estimate${ids.length === 1 ? '' : 's'} from this tablet`); sheet = null; view = 'jobs'; render(); break; }
    case 'hwOn': { if (!navigator.onLine) { toast('Connect needs signal'); break; } flushSave(); try { await OCHW.connect(); } catch (err) { const el = $('#hwMsg'); if (el) el.textContent = err.message + (err.code === 'blocked' ? ' Send through the Claude page for now.' : ''); toast(err.message); } break; }
    case 'hwOff': { OCHW.disconnect(); toast('Disconnected from Homeworks'); render(); break; }
    case 'hwTest': { const el = $('#hwMsg'); if (el) el.textContent = 'Checking…'; try { const d = await OCHW.gql('query Me { company { name } }'); if (el) el.textContent = 'Working. Connected to ' + d.company.name + '.'; } catch (err) { if (el) el.textContent = err.message; } break; }
    case 'hwPick': { HWS.choice = d.v === 'new' ? 'new' : +d.v; HWS.prop = null; HWS.propSet = false; renderSheet(); break; }
    case 'hwProp': { HWS.prop = ['new', 'none'].includes(d.v) ? d.v : +d.v; HWS.propSet = true; renderSheet(); break; }
    case 'custRefresh': await custRefresh(false); break;
    case 'hwFind': { const q = ($('#hwQ') || {}).value || ''; await hwFind(q.trim()); break; }
    case 'hwGo': { await hwGo(); break; }
    // the estimator has looked in Homeworks and the record from the interrupted try is not there: the next try may create it
    case 'hwAbsent': { const J = HWS && jobs.find(x => x.id === HWS.jobId); const pd = J && J.hwPending && J.hwPending.progress && J.hwPending.progress.pending; if (!pd) break; if (!window.confirm(`Create the ${pd.step} again? Only do this if you checked Homeworks and it is not there.`)) break; pd.absentOk = true; await persist(J); await hwGo(); break; }
    case 'hwNewRev': { const J = HWS && jobs.find(x => x.id === HWS.jobId); if (!J) break; delete J.hwPending; J.revising = new Date().toISOString(); await persist(J); sheet = null; render(); toast('New revision started. Send it again when ready.'); break; }
    case 'sendOverride': {
      const why = (OVR_TXT || '').trim();
      if (why.length < 8) { toast('Write a short reason first'); break; }
      job.override = { reason: why, score: Math.round(confidence(job).score * 100), at: new Date().toISOString() }; job.override.sig = ovrSig(job); touch();
      GATE = false; GATE_PASS = true; OVR_TXT = ''; await doSendHW(); break;
    }
    case 'sendHW': await doSendHW(); break;
    case 'share': case 'download': { if(!acknowledgeBasis(job))break;
      if (a === 'share' && !isReady(TOT(job))) { view = 'send'; render(); toast('Fix the missing entries first'); break; }
      try {
        const f = await jobFile();
        if (a === 'share' && navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Estimate job file' }); }
        else { const u = URL.createObjectURL(f); const el = document.createElement('a'); el.href = u; el.download = f.name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
        job.status = 'exported'; touch(); toast(a === 'share' ? 'Job file ready' : 'Saved to Downloads');
      } catch (err) { if (err && err.name !== 'AbortError') toast('Could not make the file: ' + err.message); }
      break;
    }
    case 'recoveryBackup': await recoveryBackup(); break;
    case 'backup': {
      try {
        if (!(await flushSave())) { await recoveryBackup(); break; }
        const photos = await DB.all('photos'), all = await DB.all('jobs');
        const data = JSON.stringify({ format: 'oc-backup', v: 1, saved: new Date().toISOString(), app: APP_VERSION, jobs: backupInputs(all), photos, customers: CUST, calibration: CAL, pricebook: PB() });
        const f = new File([data], `oc-estimator-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: 'Estimator backup' });
        else { const u = URL.createObjectURL(f); const el = document.createElement('a'); el.href = u; el.download = f.name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
        ls.set('oce-lastbackup', new Date().toISOString()); toast(`Backup of ${all.length} estimates ready`); rerenderKeepScroll();
      } catch (err) { if (err && err.name !== 'AbortError') toast('Backup failed: ' + err.message); }
      break;
    }
    case 'copyCrew': try { await navigator.clipboard.writeText(buildPayload().crewText); toast('Crew sheet copied'); } catch (err) { toast('Copy blocked'); } break;
    case 'copyNotes': try { await navigator.clipboard.writeText(buildPayload().internalText); toast('Internal notes copied'); } catch (err) { toast('Copy blocked'); } break;
    // settings
    case 'set': { const s = job ? job.settings : ls.get('oce-defaults', { level: 1, crew: 2, minOn: true, hourly: 'flat' }); let v = d.v; if (d.k === 'level' || d.k === 'crew' || d.k === 'zone') v = +v; if (d.k === 'minOn' || d.k === 'useCal') v = v === 'true'; s[d.k] = v; if (job) save(); else ls.set('oce-defaults', s); rerenderKeepScroll(); break; }
    case 'plan': job.plan = d.v || ''; save(); rerenderKeepScroll(); break;
    case 'winter': job.winter = d.v === 'on'; save(); rerenderKeepScroll(); break;
    case 'saveDefaults': ls.set('oce-defaults', Object.assign({}, job ? job.settings : {})); toast('Saved as defaults'); break;
    case 'designInventory': {try{const data=OCDesignImport.masterInventory(M),f=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(f),a=document.createElement('a');a.href=url;a.download='oc-master-design-inventory.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);toast('Material and service inventory exported (no pricing).')}catch(e){toast(e.message)}break}
    case 'refreshData': {
      if(DATA_ISSUE==='pass'||DATA_ISSUE==='nopass'){if(await flushSave())lockScreen('Enter the company passcode to update price data.'); return}
      if(await backgroundRefresh())toast('Price data checked · '+M.built);
      else toast('Price check incomplete. Using the saved copy.');
      break;}
  }
});
document.addEventListener('change', async e => {
  const t = e.target, it = itemOf(), A = area();
  if(t.id==='orderEdit_checked'&&sheet?.type==='order'&&!sheet.busy){sheet.values.checked=t.checked;return;}
  if (t.id === 'designArtIn' && t.files && t.files[0]) {
    if(CLIENT||view!=='site'||!job?.designImport)return;let target=job,file=t.files[0];
    try{let p=OCDesignImport.parse(await readDesignFile(file));if(job!==target||view!=='site'||CLIENT)throw Error('Estimate changed; reopen it.');if(!OCDesignImport.sameRows(target.designImport,p))throw Error('The design revision or source measurements differ. Import as a new estimate instead.');if(!p.artwork)throw Error('The file has no proposal artwork. Export with rendered plan enabled.');if(target.issued)throw Error('Use a new design draft for already issued estimates.');await validateDesignImages(p.artwork);if(job!==target||view!=='site'||CLIENT)throw Error('Estimate changed; reopen it.');target.designImport.artwork=p.artwork;delete target.designImport.artReviewed;save();render();toast('Artwork attached. Existing priced items unchanged.');}catch(e){toast(e.message||e.name||'Artwork import failed.')}finally{t.value='';}return;
  }
  if (t.id === 'designIn' && t.files && t.files[0]) {
    if(CLIENT||view!=='jobs'||DESIGN_IMPORTING)return;
    const file=t.files[0];DESIGN_IMPORTING=true;let stage='reading file';designImportMessage('Reading design file…');
    try{const raw=await readDesignFile(file);t.value='';stage='validating measurements';const p=OCDesignImport.parse(raw);stage='validating proposal artwork';await validateDesignImages(p.artwork);if(CLIENT||view!=='jobs')throw Error('Return to Estimates to import.');stage='saving pending estimates';if(!(await flushSave()))throw Error('Unsaved estimates: retry saving before importing.');stage='creating local draft';const j=blankJob();j.rev=0;j.title='Design concept — review';j.prop.city='';j.designImport=p;j.notes='Design Studio revision '+p.source.revision+'. Proposed measurement review only. Confirm site, scope, materials and removal work separately.';const result=await DB.importDesignJob(j);
      if(!result.created){designImportMessage(result.different?'This revision was imported with different measurements or scope. Nothing was replaced. Review the existing estimate or export a new Studio revision.':'This design revision is already imported. Open its existing estimate.');toast(DESIGN_IMPORT_MESSAGE);return}
      known(j);jobs.push(j);designImportMessage('');if(view==='jobs'&&!CLIENT){job=j;ls.set('oce-current',j.id);view='site';render()}else toast('Design draft created in Estimates.');toast('Design measurements staged. No priced items added.');}
    catch(err){const detail=err?.name==='QuotaExceededError'?localDraftFailure(err):err?.message||err?.name||'Unknown error';designImportMessage('Import stopped while '+stage+': '+detail);toast(DESIGN_IMPORT_MESSAGE);}
    finally{t.value='';DESIGN_IMPORTING=false;const input=$('#designIn');if(input)input.disabled=false;}return;
  }
  if (t.id === 'restoreIn' && t.files && t.files[0]) {
    try { const r = await restoreBackup(JSON.parse(await t.files[0].text()));
      toast(`Restored ${r.nj} estimates and ${r.np} photos${r.nc ? `; ${r.nc} that differ from the tablet's copy added as "(from backup)"` : ''}${r.same ? `; ${r.same} already here` : ''}${r.missing ? `; ${r.missing} photos missing from the file were left out` : ''}`); }
    catch (err) { toast(err.message && err.code === 'backup' ? err.message : 'That file is not an estimator backup'); }
    rerenderKeepScroll(); return;
  }
  if(t.id==='planIn' && t.files?.[0]){
    try{await importPlanning(t.files[0])}catch(err){toast(err instanceof SyntaxError?'Invalid planning file.':err.message||'Could not load planning file.')}
    t.value='';rerenderKeepScroll();return;
  }
  if(t.id==='fieldMonth'&&job){job.planMonth=+t.value;delete job.privateChoice;touch();rerenderKeepScroll();return}
  if (t.id === 'calIn' && t.files && t.files[0]) {
    try { const j = JSON.parse(await t.files[0].text()); if (j.format !== 'oc-calibration' || !j.factors||!Object.values(j.factors).every(x=>Number.isFinite(x?.f)&&x.f>0&&Number.isFinite(x.n))) throw 0; CAL = { saved: j.saved, factors: j.factors }; await DB.put('kv', { id: 'calib', v: CAL }); toast(`Calibration loaded for ${Object.keys(j.factors).length} services`); }
    catch (err) { toast('That file is not a calibration file from the Send page'); }
    rerenderKeepScroll(); return;
  }
  if (t.id === 'custIn' && t.files && t.files[0]) {
    try {
      const j = JSON.parse(await t.files[0].text());
      if (j.format !== 'oc-customers' || !Array.isArray(j.list)) throw new Error('not a customer list');
      CUST = { saved: j.saved, list: j.list }; await DB.put('kv', { id: 'customers', v: CUST });
      toast(`Loaded ${j.list.length} customers`);
    } catch (err) { toast('That file is not the customer list from the Send page'); }
    rerenderKeepScroll(); return;
  }
  if (t.id === 'photoInSite' && t.files && t.files.length) {
    const W = ensureArea('Whole property'); let n = 0;
    for (const f of t.files) { try { const dataUrl = await resizeImage(f); const id = uid(); await DB.put('photos', { id, dataUrl, job: job.id, area: W.id }); W.photos.push(id); photoCache[id] = dataUrl; n++; } catch (err) { } }
    save(); toast(`${n} photo${n === 1 ? '' : 's'} added to Whole property`); rerenderKeepScroll(); return;
  }
  if (t.id === 'photoIn' && t.files && t.files.length) {
    let n = 0;
    for (const f of t.files) { try { const dataUrl = await resizeImage(f); const id = uid(); await DB.put('photos', { id, dataUrl, job: job.id, area: A.id }); A.photos.push(id); photoCache[id] = dataUrl; n++; } catch (err) { } }
    save(); toast(`${n} photo${n === 1 ? '' : 's'} added`); rerenderKeepScroll(); return;
  }
  if (t.dataset.lgon) { job.logi = job.logi || {}; job.logi[t.dataset.lgon] = Object.assign(job.logi[t.dataset.lgon] || {}, { on: t.checked }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.lgq) { job.logi = job.logi || {}; const v = t.value === '' ? null : String(Math.max(0, +t.value || 0)); if (t.value !== '' && !(+t.value >= 0)) toast('Quantities cannot be below zero'); job.logi[t.dataset.lgq] = Object.assign(job.logi[t.dataset.lgq] || {}, { q: v }); if (v != null && +v > 0) job.logi[t.dataset.lgq].on = true; save(); rerenderKeepScroll(); return; }
  if (t.dataset.lgfee) { job.logi = job.logi || {}; const v = t.value === '' ? null : String(Math.max(0, +t.value || 0)); job.logi[t.dataset.lgfee] = Object.assign(job.logi[t.dataset.lgfee] || {}, { fee: v }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.task) { const [sid, tid] = t.dataset.task.split('|'); const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.tasks = c.tasks || {}; c.tasks[tid] = Object.assign(c.tasks[tid] || {}, { on: t.checked }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.slot) { const [sid, sl] = t.dataset.slot.split('|'); const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.slots = c.slots || {}; c.slots[sl] = Object.assign(c.slots[sl] || {}, { on: t.checked }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.smid) { const [sid, sl] = t.dataset.smid.split('|'); const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.slots = c.slots || {}; c.slots[sl] = Object.assign(c.slots[sl] || {}, { mid: t.value }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.plpot != null) { const pl = it.plants[+t.dataset.plpot]; pl.pick = pl.pick || {}; pl.pick[tierTab] = t.value; delete pl.chk; fixPlants(job); save(); rerenderKeepScroll(); return; }
  if (t.dataset.plmpot != null) { const pl = it.plants[+t.dataset.plmpot]; if (pl.manual) pl.manual.pot = t.value; save(); rerenderKeepScroll(); return; }
  if (t.dataset.plh != null) { const pl = it.plants[+t.dataset.plh]; pl.hrs = t.value; save(); rerenderKeepScroll(); return; }
  if (t.dataset.act === 'plKit') { it.kit = t.checked; save(); rerenderKeepScroll(); return; }
  if (t.dataset.act === 'plFinish') { it.finish = t.checked; save(); rerenderKeepScroll(); return; }
  if (t.dataset.act === 'plStakes') { it.stakes = t.checked; save(); rerenderKeepScroll(); return; }
  if (t.dataset.plmc != null) { const pl = it.plants[+t.dataset.plmc]; if (pl.manual) pl.manual.cost = t.value; save(); rerenderKeepScroll(); return; }
  if (t.dataset.xt != null) { it.extra[+t.dataset.xt].tier = t.value; save(); rerenderKeepScroll(); return; }
  if (t.dataset.pqs) { it.q[t.dataset.pqs] = t.value; save(); rerenderKeepScroll(); return; }
  if (t.dataset.hg) { it.hedge[t.dataset.hg] = t.value; hedgeApply(it); save(); rerenderKeepScroll(); return; }
  if (t.dataset.hgvar) { it.hedge.variety = t.value; hedgeApply(it); save(); rerenderKeepScroll(); return; }
  if (t.dataset.ttl) { it.ttl = it.ttl || {}; it.ttl[t.dataset.ttl] = t.value; const g = PP.pairs.find(x => x.id === t.dataset.ttl), o = g && g.options.find(x => x.id === (it.tt || {})[g.id]), pl = g && (it.plants || []).find(p => p.tt === g.id); if (o && pl) pl.qty = ttQty(it, g, o); save(); rerenderKeepScroll(); return; }
  if (t.id === 'pkType') { sheet.f.type = t.value; renderSheet(); return; }
  if (t.dataset.act === 'tm') { it.tm = t.checked; save(); rerenderKeepScroll(); return; }
  if (t.id === 'sgArea' && t.value === '__new') { const x = ensureArea('Area ' + job.areas.length); save(); toast('New area added; rename it on the Site tab'); rerenderKeepScroll(); return; }
  // number fields commit on change (blur) for a full re-render
  if (t.dataset.qa) { rerenderKeepScroll(); return; }
  if (t.dataset.m || t.dataset.tq || t.dataset.sq || t.dataset.sdepth || t.dataset.xq || t.dataset.plq != null) softRerender();
});
document.addEventListener('input', e => {
  const t = e.target, it = itemOf(), A = area();
  if (t.dataset.exitpin != null) { const v = t.value.replace(/\D/g, ''); if (v.length === 4) { ls.set('oce-exit-pin', v); toast('Client view PIN saved'); } return; }
  if (t.dataset.bind === 'prop.city' && t.tagName === 'SELECT') { if (t.value === '__other') { job.prop.cityOther = true; job.prop.city = ''; } else { job.prop.cityOther = false; job.prop.city = t.value; } keepTyped('prop.city', job.prop.city); save(); rerenderKeepScroll(); return; }
  const numv = v => v === '' ? null : parseFloat(v);
  if (t.dataset.title != null) { const v = t.value.trim(); job.title = !v || v === autoTitle(job) ? '' : t.value; save(); return; }
  if (t.dataset.bind) { setPath(job, t.dataset.bind, t.value); keepTyped(t.dataset.bind, t.value); save(); if (t.dataset.live === 'cm' && !job.client.hwId) { const el = $('#cm'); if (el) el.innerHTML = custMatchHtml(); }
    if (t.dataset.live === 'sugg') { const el = $('#sugg'); if (el) { const v = $('#sgArea') && $('#sgArea').value; el.innerHTML = suggHtml(suggestions(), job.areas.map(a => `<option value="${esc(a.id)}" ${a.id === v ? 'selected' : ''}>${esc(a.name)}</option>`).join('') + '<option value="__new">New area…</option>'); } } return; }
  if (t.id === 'jobFind') { JOBQ = t.value; rerenderKeepScroll(); return; }
  if (t.dataset.dr) { const id = +t.dataset.dr; if (t.checked) DR.sel.add(id); else DR.sel.delete(id); renderSheet(); return; }
  if (t.dataset.jc) { if (t.checked) JC.sel.add(t.dataset.jc); else JC.sel.delete(t.dataset.jc); renderSheet(); return; }
  if (t.dataset.ovr != null) { OVR_TXT = t.value; return; }
  if (t.dataset.hwrelay != null) { const v = t.value.trim(); if (v) localStorage.setItem('oce-hw-relay', v); else localStorage.removeItem('oce-hw-relay'); return; }
  if (t.dataset.hwgql != null) { const v = t.value.trim(); if (v) localStorage.setItem('oce-hw-gql', v); else localStorage.removeItem('oce-hw-gql'); return; }
  if (t.dataset.co) { const c = CO(); c[t.dataset.co] = t.value; ls.set('oce-company', c); return; }
  if (t.dataset.bindArea) { A[t.dataset.bindArea] = t.value; save(); return; }
  if (t.dataset.bindItem) { it[t.dataset.bindItem] = t.value; save(); return; }
  if (t.dataset.qa) { (it.qa = it.qa || {})[t.dataset.qa] = t.value; OCQ.apply(it, E); save(); livePrice(); return; }
  if (t.dataset.m) { it.m[t.dataset.m] = t.value === '' ? '' : t.value; if (t.dataset.m === 'len') delete it.lenFrom; save(); livePrice(); return; }
  const cfgOf = sid => { const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.tasks = c.tasks || {}; c.slots = c.slots || {}; return c; };
  if (t.dataset.tq) { const [sid, tid] = t.dataset.tq.split('|'); const c = cfgOf(sid); c.tasks[tid] = Object.assign(c.tasks[tid] || {}, { q: numv(t.value) }); save(); livePrice(); return; }
  if (t.dataset.sq) { const [sid, sl] = t.dataset.sq.split('|'); const c = cfgOf(sid); c.slots[sl] = Object.assign(c.slots[sl] || {}, { q: numv(t.value) }); save(); livePrice(); return; }
  if (t.dataset.sdepth) { const [sid, sl] = t.dataset.sdepth.split('|'); const c = cfgOf(sid); c.slots[sl] = Object.assign(c.slots[sl] || {}, { depth: numv(t.value) }); save(); livePrice(); return; }
  if (t.dataset.xq) { it.extra[+t.dataset.xq].q = t.value; save(); livePrice(); return; }
  if (t.dataset.plq != null) { const pl = it.plants[+t.dataset.plq], v = parseInt(t.value) || 0; if (pl.qt) { pl.qt[tierTab] = v; if (tierTab === 'S' || pl.role === 'feature') pl.qty = v; } else pl.qty = v; save(); livePrice(); return; }
  if (t.id === 'mapKey') { ls.set('oce-mapkey', t.value.trim()); return; }
  if (t.id === 'mkText' && MK) { MK.text = t.value; return; }
  if (t.dataset.sh) { const [i, j] = t.dataset.sh.split('|').map(Number); const x = it.shapes[i]; x.v = x.v || []; x.v[j] = t.value; save(); const tot = it.shapes.reduce((o, y) => { const c = shapeCalc(y); o.A += c.A; o.P += c.P; return o; }, { A: 0, P: 0 }); $('#shTot').textContent = num(tot.A, 1) + ' sq ft'; $('#shPer').textContent = 'Outside edge ≈ ' + num(tot.P, 1) + ' ft'; return; }
  if (t.id === 'addSearch') { sheet.q = t.value; const el = document.createElement('div'); el.innerHTML = addSheet(); $('#addList').innerHTML = el.querySelector('#addList').innerHTML; return; }
  if (t.id === 'exSearch') { sheet.q = t.value; const el = document.createElement('div'); el.innerHTML = extraSheet(); $('#exList').innerHTML = el.querySelector('#exList').innerHTML; return; }
  if (t.id === 'pkSearch' && sheet?.type==='picker') { const active=sheet, item=itemOf(); sheet.f.search=t.value;clearTimeout(t._h);t._h=setTimeout(()=>{const list=$('#pkList');if(sheet!==active||itemOf()!==item||!list||!t.isConnected)return;const el=document.createElement('div');el.innerHTML=pickerSheet(item);list.innerHTML=el.querySelector('#pkList').innerHTML;},200);return; }
  if (t.id?.startsWith('orderEdit_')&&sheet?.type==='order'&&!sheet.busy){const key=t.id.slice(10);if(Object.hasOwn(sheet.values,key))sheet.values[key]=key==='checked'?t.checked:t.value;return;}
});
// leaving a box re-draws the page; wait until a tap in progress has landed, or the tap is lost
let PTR = false, PEND = false;
document.addEventListener('pointerdown', () => { PTR = true; }, true);
document.addEventListener('pointerup', () => setTimeout(() => { PTR = false; if (PEND) { PEND = false; if (view === 'item') rerenderKeepScroll(); } }, 60), true);
document.addEventListener('pointercancel', () => { PTR = false; }, true);
function softRerender() { if (PTR) PEND = true; else rerenderKeepScroll(); }
function livePrice() {
  const it = itemOf(), A = area(); if (!it || view !== 'item') return;
  const r = E.priceItem(it, tierTab || E.chosenTier(it), opts(A), PIDX);
  const pb = document.querySelector('.pricebar b'); if (pb) pb.textContent = money(r.sell);
  document.querySelectorAll('input.need').forEach(x => { const lim = (E.LIMITS[x.dataset.m] || [Infinity])[0]; if (+x.value > 0 && +x.value <= lim) { x.classList.remove('need'); const l = x.closest('label'); if (l) { l.classList.remove('needl'); const q = l.querySelector('.req'); if (q) q.remove(); } } });
  if (!document.querySelector('input.need')) { const f = document.querySelector('.ed-flag'); if (f) { f.className = 'ok-banner'; f.innerHTML = RET ? `Done. <button class="s" data-act="go" data-v="${RET}">Back to ${RET === 'send' ? 'Review and send' : RET === 'conf' ? 'confidence' : 'the summary'}</button>` : 'Done.'; } }
  updateHeader();
}

// ================= BOOT =================
// price data is encrypted on the public site; the passcode is entered once per tablet
const b64 = x => Uint8Array.from(atob(x), c => c.charCodeAt(0));
async function decryptFile(url, pass, fresh) {
  // Only a server-approved encrypted release may supersede the bundled baseline.
  // On network failure backgroundRefresh keeps the last working IndexedDB pair.
  let remote;
  if (url==='data/master.enc' && ['rekkjackson.github.io','oc-quote.pages.dev'].includes(location.hostname)) {
    const response=await fetch('https://oc-quote.pages.dev/api/master-release?view=atlas',{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw Error('Master unavailable');
    const payload=await response.json();
    if(payload.ct)remote=payload;
    else if(payload.serial!==0||payload.foundation!=='39a5b8881f4e8741e45a2fbbd7bcd1bc772125db73e0c4692585bf55ddcb5132')throw Error('Unknown edition');
  }
  const env = remote || await fetch(url, fresh ? { cache: 'reload' } : {}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); if (fresh && r.headers.get('x-oce-fallback')) { const er = new Error('offline: saved copy'); er.code = 'offline'; throw er; } return r.json(); });
  return openEnvelope(env,pass);
}
async function openEnvelope(env,pass){
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(env.salt), iterations: env.it, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let gz;
  try { gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(env.iv) }, key, b64(env.ct)); } catch (e) { const er = new Error('wrong passcode'); er.code = 'pass'; throw er; }
  const txt = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(txt);
}
let RAW_BOOK='',refreshPending=null,DATA_ISSUE=null;
function checkPair(m,p){
 if(!m||!Array.isArray(m.services)||!m.services.length||!m.rates||!m.built||!Array.isArray(p?.cols)||!Array.isArray(p.rows)||!p.rows.length)throw Object.assign(Error('Incomplete price data'),{code:'data'});
 if(M?.built&&bookSerial()>Number(/-R(\d+)$/.exec(m.built)?.[1]||0))throw Object.assign(Error('Older edition'),{code:'data'});
 const b=withCustom(structuredClone(m)),engine=OCE.Engine(b);
 if(!p.rows.every(r=>Array.isArray(r)&&typeof r[p.cols.indexOf('variety')]==='string'))throw Object.assign(Error('Invalid plant list'),{code:'data'});
 return {b,engine};
}
function activatePair(m,p,test){
 RAW_BOOK=JSON.stringify(m);M=test.b;PL=p;E=test.engine;buildPlants();CONF_MEMO.k=null;
}
async function fetchPair(pass,fresh){
 const [m,p]=await Promise.all([decryptFile('data/master.enc',pass,fresh),decryptFile('data/plants.enc',pass,fresh)]);
 const test=checkPair(m,p);
 const changed=JSON.stringify(m)!==RAW_BOOK||JSON.stringify(p)!==JSON.stringify(PL);
 const at=Date.now();
 if(changed){
  await DB.putMany('kv',[{id:'pass',v:pass},{id:'master',v:m},{id:'plants',v:p},{id:'verifiedAt',v:at}]);
  activatePair(m,p,test);cacheTemplateImages();
 }else{
  const saved=await DB.get('kv','pass');
  if(saved?.v!==pass)await DB.put('kv',{id:'pass',v:pass});
 }
 ls.set('oce-datasync',at);ls.set('oce-check-issue','');DATA_ISSUE=null;
 return changed;
}
async function loadData(fresh,passIn){
 let pass=passIn||null;
 if(!pass){const k=await DB.get('kv','pass').catch(()=>null);pass=k?.v}
 if(!fresh&&!passIn){
  const [m,p]=await Promise.all(['master','plants'].map(id=>DB.get('kv',id).catch(()=>null)));
  if(m&&p){
    try{activatePair(m.v,p.v,checkPair(m.v,p.v));return true}catch{}
  }
 }
 if(!pass)return false;
 if(refreshPending)await refreshPending;
 await fetchPair(pass,fresh);return true;
}

async function cacheTemplateImages() {
  try { const c = await caches.open('oce-img'); const imgs = [...new Set(M.services.map(s => s.img).filter(Boolean).concat(OCC.IMG_URLS || []))]; for (const k of await c.keys()) if (!k.url.includes('/icons/examples/') && !imgs.includes(k.url)) c.delete(k); const stale = Date.now() - (+ls.get('oce-imgsync', 0) || 0) > 12 * 3600 * 1000; if (navigator.onLine && stale) ls.set('oce-imgsync', Date.now()); for (const u of imgs) { if (!stale && await c.match(u)) continue; if (!navigator.onLine) continue; fetch(u, { mode: 'no-cors', cache: 'no-cache' }).then(r => c.put(u, r)).catch(() => { }); } } catch (e) { }
}
function lockScreen(msg) {
  $('#nav').innerHTML = '';
  $('#main').innerHTML = `<div class="card" style="max-width:520px;margin:40px auto"><h1>Unlock price data</h1><div class="mut">Enter the company passcode once on this tablet. After that the estimator works offline.</div>
    ${msg ? `<div class="flag">${esc(msg)}</div>` : ''}<label style="margin-top:12px">Passcode<input id="passIn" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button class="w" id="unlock">Unlock</button></div>`;
  const go = async () => {
    const v = ($('#passIn').value || '').trim(); if (!v) return;
    $('#unlock').disabled = true; $('#unlock').textContent = 'Unlocking…';
    try { await loadData(true, v); ls.set('oce-datasync', Date.now()); DATA_ISSUE = null; dataIssueBar(); await afterData(); }
    catch (e) { lockScreen(e.code === 'pass' ? 'That passcode did not work.' : 'Could not download the price data. Check the connection and try again.'); }
  };
  $('#unlock').onclick = go; $('#passIn').onkeydown = e => { if (e.key === 'Enter') go(); };
}
// price data refresh. A failed decrypt is never taken as proof the passcode changed (the site can briefly serve an
// old file after a release), so the saved passcode is kept and the problem is shown until it is fixed.
function priceStatus(){
 const at=+ls.get('oce-datasync',0);
 const issue=!navigator.onLine?'Offline · using saved rates':DATA_ISSUE==='pass'?'Check the saved passcode':DATA_ISSUE==='nopass'?'Unlock to check prices':DATA_ISSUE==='data'?'Incomplete or older update rejected':DATA_ISSUE==='store'?'Could not save update':DATA_ISSUE?'Price check failed · using saved rates':!at||Date.now()-at>86400000?'Price check overdue':'Price book checked';
 const stamp=at?new Date(at).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'never';
 return '<div class="'+(issue==='Price book checked'?'mut sm':'flag')+'" role="status"><b>'+esc(issue)+'</b> · '+esc(M.built)+' · release '+bookSerial()+' · last success '+esc(stamp)+' <button class="s o" data-act="refreshData">Check now</button></div>';
}
function dataIssueBar(){
 const old=$('#dataBar');if(old)old.remove();
 if(!M||CLIENT||view==='present'||view==='settings'||view==='jobs'||view==='send'||!DATA_ISSUE&&navigator.onLine&&Date.now()-ls.get('oce-datasync',0)<=86400000)return;
 const d=document.createElement('div');d.id='dataBar';d.innerHTML=priceStatus();$('#main')?.prepend(d);
}
function updateRatesStatus(){
 document.querySelectorAll('[data-book-status]').forEach(el=>el.innerHTML=priceStatus());dataIssueBar();
}
function markPriceIssue(e){
 DATA_ISSUE=e?.code==='pass'?'pass':e?.code==='nopass'?'nopass':e?.code==='data'?'data':/Quota|Storage|Transaction|AbortError/.test(e?.name||'')?'store':'network';
 ls.set('oce-check-issue',DATA_ISSUE);updateRatesStatus();
}
async function backgroundRefresh(){
 if(refreshPending)return refreshPending;
 if(!navigator.onLine){updateRatesStatus();return false}
 refreshPending=(async()=>{
  try{
   const k=await DB.get('kv','pass');
   if(!k?.v)throw Object.assign(Error('No passcode'),{code:'nopass'});
   const changed=await fetchPair(k.v,true);
   if(changed){
    await restorePlanning();await relinkPlants();
    if(!sheet&&!CLIENT&&view!=='present')rerenderKeepScroll();
    if(!CLIENT)toast('Price book checked · '+M.built);
   }
   updateRatesStatus();return true;
  }catch(e){markPriceIssue(e);return false}
 })();
 try{return await refreshPending}finally{refreshPending=null}
}
window.addEventListener('offline',()=>{if(M)updateRatesStatus()});
window.addEventListener('online',()=>{if(M){backgroundRefresh();warmPhotos()}});
function warmPhotos(){
 if(navigator.onLine&&navigator.serviceWorker?.controller)navigator.serviceWorker.controller.postMessage('photos');
}
if(typeof navigator!=="undefined"&&navigator.serviceWorker)navigator.serviceWorker.addEventListener('message',e=>{
 if(e.data?.type!=='atlas-photos'||CLIENT)return;
 ls.set('oce-photo-ready',e.data);const el=$('#photoReady');if(el)el.textContent=photoState();
});
function photoState(){const r=ls.get('oce-photo-ready',null);return r?.release===APP_VERSION?r.done+' of '+r.total+' example photos saved offline':'Example photos download separately on Wi-Fi or mobile data.'}

async function afterData() {
  const dataFile=(name,fallback)=>fetch('data/'+name+'.json').then(r=>r.json()).catch(()=>fallback);
  [LB,PP,PAL]=await Promise.all([dataFile('lookbook',{examples:{},reviews:{}}),dataFile('plantpics',{}),dataFile('palette',null)]);
  PP=Object.assign({pics:{},themes:{},pairs:[]},PP);
  try{linkPalette()}catch{PAL=null}
  warmPhotos();
  try { const c = await DB.get('kv', 'customers'); CUST = c ? c.v : null; } catch (e) { CUST = null; }
  try { const c = await DB.get('kv', 'calib'); CAL = c ? c.v : null; } catch (e) { CAL = null; }
  try { jobs = await DB.all('jobs'); jobs.forEach(known); } catch (e) { jobs = []; toast('Storage unavailable: estimates will not be saved'); }
  await preserveDraftInputs();
  await restorePlanning();
  DATA_ISSUE=ls.get('oce-check-issue','');
  // Dec 2026: a cleanup's "Leaves and debris" answer now replaces the area's Condition instead of adding ×1.5 on top; re-apply saved answers once
  jobs.forEach(j => (j.areas || []).forEach(a => (a.items || []).forEach(it => { if (it.qa && it.qa['cleanup.debris'] != null && !it.fo) { try { OCQ.apply(it, E); } catch (e) { } } })));
  const cur = ls.get('oce-current', null); job = jobs.find(j => j.id === cur) || null;
  await relinkPlants();
  view = job ? 'site' : 'jobs';
  // the client was looking at the proposal when the app reloaded or updated: open it again in client view, PIN to leave
  if (job && ls.get('oce-client', null) === job.id && LOCK_ON()) { view = 'present'; CLIENT = true; }
  render();
}
window.addEventListener('error', e => { try { toast('Error: ' + (e.message || 'unknown')); } catch (x) { } });
window.addEventListener('unhandledrejection', e => { try { toast('Error: ' + ((e.reason && e.reason.message) || 'unknown')); } catch (x) { } });
(async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then(warmPhotos).catch(()=>{});
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      // a new version: apply straight away unless someone is typing, otherwise offer it
      const offer = () => { if (!reg.waiting || !navigator.serviceWorker.controller) return; if (safeToReload()) applyUpdate(reg); else showUpdate(); };
      const ready = w => { if (!w) return; w.addEventListener('statechange', () => { if (w.state === 'installed') offer(); }); };
      offer(); ready(reg.installing); reg.addEventListener('updatefound', () => ready(reg.installing)); reg.update().then(offer).catch(() => {});
      setInterval(() => reg.update().catch(() => { }), 10 * 60 * 1000);
      // Android resumes the app from the background without reloading: check every time it comes back
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { reg.update().then(offer).catch(() => { }); if (M) backgroundRefresh(); } });
    }).catch(() => { });
    let reloaded = false; navigator.serviceWorker.addEventListener('controllerchange', () => { warmPhotos(); if (window.__oceUpdating && !reloaded) { reloaded = true; location.reload(); } });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  // back from the Homeworks sign-in page: finish it before anything else, show the result once the app is open
  if (/[?&](code|error)=/.test(location.search) && self.OCHW) { try { const r = await OCHW.handleCallback(); if (r) ls.set('oce-hwmsg', r.message); } catch (e) { ls.set('oce-hwmsg', e.message || 'Homeworks sign-in failed'); } }
  let ok = false;
  try { ok = await loadData(false); } catch (e) { ok = false; }
  if (!ok) { lockScreen(); return; }
  await afterData();
  backgroundRefresh();
  { const m = ls.get('oce-hwmsg', ''); if (m) { ls.set('oce-hwmsg', ''); setTimeout(() => toast(m), 400); } }
})();
// test hook for the automated stress tests only (never on in normal use)
if (location.hash === '#selftest') window.__oc = { get job() { return job; }, set job(j) { job = j; }, get jobs() { return jobs; }, E: () => E, M: () => M, PIDX: () => PIDX, TOT, buildPayload, render, save: () => save(), needFields, blockCount, uid, flush: () => flushSave(), blankJob, newItem, addItem, buildPlan, jobFile, crewSheet, plantRow, fixPlants, PAL: () => PAL, OCQ: () => OCQ, setView: v => { view = v; render(); }, open: (aid, iid) => { areaId = aid; itemId = iid; tierTab = null; view = iid ? "item" : "area"; render(); } };
})();
