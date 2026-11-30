/* Outside Concepts field estimator v2 */
(function () {
'use strict';
const APP_VERSION = '2026.11.30';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n || 0);
const money0 = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(n || 0);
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
const FIELD_LABEL = { area: 'Area (sq ft)', len: 'Length or edge (ft)', height: 'Height (ft)', count: 'Count', zones: 'Zones', exc: 'Dig depth (in)', depth: 'Depth (in)', hours: 'Person-hours', vol: 'Haul volume (yd³)', extraHours: 'Extra hours (setup, travel)' };

// ---------- storage (IndexedDB with localStorage fallback) ----------
const DB = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('oce', 2);
        r.onupgradeneeded = () => { const d = r.result; ['jobs', 'photos', 'kv'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' }); }); };
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  const tx = async (st, mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(st, mode); const s = t.objectStore(st); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
  return {
    put: (st, v) => tx(st, 'readwrite', s => s.put(v)),
    get: (st, k) => tx(st, 'readonly', s => s.get(k)),
    del: (st, k) => tx(st, 'readwrite', s => s.delete(k)),
    all: (st) => tx(st, 'readonly', s => s.getAll()),
  };
})();
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };

// ---------- state ----------
let M, PL, E, PIDX;
let jobs = [], job = null, view = 'jobs', areaId = null, itemId = null, tierTab = null, sheet = null, photoCache = {};
let saveTimer = null, CUST = null; // cached Homeworks customer list

function blankJob() {
  return { id: uid(), created: new Date().toISOString(), updated: new Date().toISOString(), title: '', status: 'draft',
    client: { name: '', email: '', phone: '', cell: '' }, prop: { street: '', city: 'Parksville', zip: '', notes: '' },
    wants: { text: '', tiles: [] }, notes: '',
    settings: Object.assign({ level: 1, crew: 2, minOn: true, hourly: 'flat' }, ls.get('oce-defaults', {})),
    areas: [] };
}
function save() { if (!job) return; job.updated = new Date().toISOString(); clearTimeout(saveTimer); saveTimer = setTimeout(() => DB.put('jobs', job).catch(() => toast('Could not save on this device')), 250); updateHeader(); }
const area = () => job && job.areas.find(a => a.id === areaId);
const itemOf = () => { const a = area(); return a && a.items.find(i => i.id === itemId); };

// ---------- plants index ----------
function buildPlants() {
  const cols = PL.cols;
  PIDX = { rows: PL.rows.map((r, i) => { const o = { i }; cols.forEach((c, j) => o[c] = r[j]); o.n = potNum(o.pot); o.genus = o.variety.split(/[\s']/)[0]; return o; }), byVar: {} };
  PIDX.rows.forEach(r => (PIDX.byVar[r.variety] = PIDX.byVar[r.variety] || []).push(r));
  Object.values(PIDX.byVar).forEach(l => l.sort((a, b) => a.n - b.n));
  PIDX.byIdx = i => PIDX.rows[i];
}
function potNum(p) { const x = parseFloat(String(p).replace(/[^0-9.]/g, '')); return isNaN(x) ? 99 : x; }
function autoPot(variety, tier) {
  let l = (PIDX.byVar[variety] || []); const st = l.filter(r => r.qty > 0); if (st.length) l = st;
  if (!l.length) return null;
  let pick;
  if (tier === 'F') { const c = l.filter(r => r.n <= 2); pick = c.length ? c[c.length - 1] : l[0]; }
  else if (tier === 'S') { pick = l.slice().sort((a, b) => Math.abs(a.n - 3) - Math.abs(b.n - 3) || b.n - a.n)[0]; }
  else { const c = l.filter(r => r.n >= 5); pick = c.length ? c.sort((a, b) => Math.abs(a.n - 7) - Math.abs(b.n - 7))[0] : l[l.length - 1]; }
  return pick.i;
}

// ---------- titles, tiers ----------
function itemTitle(it) {
  if (it.kind === 'family') return E.FAM[it.fam].name;
  if (it.kind === 'planting') return it.name || 'Planting';
  return (E.S[it.svc] || {}).name || 'Service';
}
function tierSvcs(it, t) { return it.kind === 'family' ? (E.FAM[it.fam].tiers[t] || []) : it.kind === 'svc' ? [it.svc] : [474944]; }
function tierWhat(it, t) {
  if (it.kind === 'planting') return { F: 'Starter sizes (#1 to #2 pots)', S: 'Established sizes (#2 to #3 pots)', P: 'Feature sizes (#5 to #7 pots)' }[t];
  const sids = tierSvcs(it, t), fam = it.kind === 'family' ? E.FAM[it.fam].name : '';
  if (it.kind === 'family' && it.fam === 'lawnreno') return sids.map(s => E.S[s].name.replace('Lawn ', '').replace(' & Thickening', '')).join(', ');
  const s = E.S[sids[0]]; if (!s) return '';
  if (s.kind === 'assess') return it.mode === 'custom' ? 'Custom design and materials' : 'Custom build, priced after assessment';
  let n = s.name; if (n.includes('|')) n = n.split('|')[1].trim(); else if (fam && n.startsWith(fam)) n = n.slice(fam.length).trim();
  return n;
}
const opts = a => ({ level: job.settings.level, hourly: job.settings.hourly, f: a.f });

// ---------- header / nav ----------
function updateHeader() {
  if (!job || !E) { $('#hTitle').textContent = 'Outside Concepts'; $('#hSub').textContent = 'Estimator'; $('#hTotal').textContent = ''; return; }
  $('#hTitle').textContent = job.client.name || 'New estimate';
  $('#hSub').textContent = job.prop.street || 'No address yet';
  const t = E.jobTotals(job, PIDX); $('#hTotal').textContent = t.total ? money0(t.total) : '';
}
function nav() {
  const tabs = [['jobs', 'Jobs'], ['client', 'Client'], ['site', 'Site'], ['present', 'Present'], ['send', 'Send']];
  $('#nav').innerHTML = tabs.map(([k, l]) => `<button data-act="go" data-v="${k}" class="${view === k || (k === 'site' && (view === 'area' || view === 'item')) ? 'on' : ''}" ${!job && k !== 'jobs' ? 'disabled' : ''}>${svg(k)}${l}</button>`).join('');
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 2600); }


// ---------- Homeworks customer matching (offline list saved on the tablet) ----------
function custMatches() {
  if (!CUST || !job) return [];
  const n = (job.client.name || '').trim().toLowerCase(), em = (job.client.email || '').trim().toLowerCase(), st = (job.prop.street || '').trim().toLowerCase();
  if (n.length < 2 && !em && st.length < 4) return [];
  const sc = c => { let x = 0; const fn = (c.n || '').toLowerCase();
    if (em && (c.e || '').toLowerCase() === em) x += 5;
    if (n.length >= 2) { if (fn === n) x += 4; else if (fn.includes(n)) x += 2; else if (n.split(/\s+/).every(w => w.length > 1 && fn.includes(w))) x += 2; }
    if (st.length >= 4 && [c.a, ...(c.p || []).map(p => p.a)].some(a => (a || '').toLowerCase().startsWith(st.slice(0, 10)))) x += 2;
    return x; };
  return CUST.list.map(c => [sc(c), c]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, 5).map(x => x[1]);
}
function custMatchHtml() {
  if (!job) return '';
  const c = job.client;
  if (c.hwId) { const h = CUST && CUST.list.find(x => x.id === c.hwId); return `<div class="ok">Linked to Homeworks customer${h ? ': ' + esc(h.n) : ''} (#${esc(c.hwId)}). <button class="s o" data-act="hwUnlink">Unlink</button></div>`; }
  if (!CUST) return `<div class="mut sm">Load the Homeworks customer list in Settings to match existing customers here.</div>`;
  const m = custMatches();
  if (!m.length) return (c.name || '').trim().length >= 2 ? `<div class="mut sm">No Homeworks match. A new customer is created when you send.</div>` : '';
  return `<div class="mut sm">Already in Homeworks?</div>${m.map(x => `<div class="it"><div class="n"><b>${esc(x.n)}</b><div class="mut sm">${esc([x.e, x.ph].filter(Boolean).join(' · '))}${x.a ? ' · ' + esc(x.a) : ''}${x.p && x.p.length ? ' · ' + x.p.length + ' propert' + (x.p.length > 1 ? 'ies' : 'y') : ''}</div></div><button class="s" data-act="hwUse" data-id="${x.id}">Use</button></div>`).join('')}`;
}
function hwUse(id) {
  const x = CUST.list.find(c => c.id === id); if (!x) return;
  const c = job.client, p = job.prop;
  c.hwId = x.id; c.name = x.n || c.name; c.email = x.e || c.email; c.phone = x.ph || c.phone;
  const st = (p.street || '').toLowerCase().slice(0, 10);
  const prop = (x.p || []).find(q => st && (q.a || '').toLowerCase().startsWith(st)) || ((x.p || []).length === 1 ? x.p[0] : null);
  if (prop) { p.hwPropId = prop.id; p.street = prop.a || p.street; p.city = prop.c || p.city; p.zip = prop.z || p.zip; }
  else if (!p.street && x.a) { p.street = x.a; p.city = x.c || p.city; p.zip = x.z || p.zip; }
  save();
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
      const key = String(x); const prev = out.get(key);
      const s = score - i * 0.3;
      if (!prev || prev.s < s) out.set(key, { key, s, why: g.g });
    });
  });
  return [...out.values()].sort((a, b) => b.s - a.s).slice(0, 14);
}
function targetName(key) {
  if (key === 'planting') return 'Planting (plant picker)';
  if (key.startsWith('f:')) return E.FAM[key.slice(2)].name + ' (3 options)';
  return (E.S[+key] || {}).name || key;
}
function inJob(key) { return job.areas.some(a => a.items.some(it => (key === 'planting' && it.kind === 'planting') || (key.startsWith('f:') && it.fam === key.slice(2)) || String(it.svc) === key)); }
function newItem(key) {
  if (key === 'planting') return { id: uid(), kind: 'planting', plants: [], q: { sun: 'P', deer: 'some', water: 'any', height: 'any', seasons: [], native: false, evergreen: false, theme: '' }, pick: 'S', m: {} };
  if (key.startsWith('f:')) return { id: uid(), kind: 'family', fam: key.slice(2), pick: 'S', m: {}, cfg: {} };
  return { id: uid(), kind: 'svc', svc: +key, m: {}, cfg: {} };
}
function addItem(a, key) { const it = newItem(key); a.items.push(it); save(); return it; }
function ensureArea(name) { let a = job.areas.find(x => x.name === name); if (!a) { a = { id: uid(), name, f: { condition: 'normal', ground: 'normal', slope: 'flat', wetness: 'dry', access: 'direct' }, photos: [], items: [], notes: '' }; job.areas.push(a); } return a; }

// ---------- measurement fields an item needs ----------
function fieldsFor(it) {
  const f = new Set();
  if (it.kind === 'planting') return [];
  E.itemTiers(it).forEach(t => tierSvcs(it, t).forEach(sid => {
    const s = E.S[sid]; if (!s) return;
    const wall = [474976, 474977, 474824].includes(sid);
    if (s.kind === 'unit') {
      ({ 'sq ft': ['area'], 'linear ft': ['len'], 'count': ['count'], 'zones': ['zones'], 'controllers': ['count'], 'yd³': ['area', 'depth'] }[s.unit] || ['hours']).forEach(x => f.add(x));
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
    (s.slots || []).forEach(sl => { const st = Object.assign({ on: sl.on }, (cfg.slots || {})[sl.slot] || {}); if (!st.on) return; const mt = E.MAT[st.mid || sl.def]; if (!mt) return; if (wall) { f.add('len'); f.add('height'); } else if (['yd³', 'sq ft', 'bag'].includes(mt.unit) || sl.slot.startsWith('slab')) f.add('area'); else if (mt.unit === 'lin ft' || ['border', 'edgingBlock', 'edgeAssembly'].includes(sl.slot.split('.')[0])) f.add('len'); });
  }));
  f.add('extraHours');
  const order = ['area', 'len', 'height', 'depth', 'exc', 'count', 'zones', 'vol', 'hours', 'extraHours'];
  return order.filter(x => f.has(x));
}

// ================= VIEWS =================
function vJobs() {
  const list = jobs.slice().sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  return `<h1>Estimates</h1>
  <div class="bar" style="margin-bottom:12px"><button data-act="newJob">New estimate</button></div>
  <div class="card">${list.length ? list.map(j => {
    const t = E.jobTotals(j, PIDX);
    return `<div class="it"><div class="n"><b>${esc(j.client.name || 'Unnamed client')}</b><div class="mut">${esc(j.prop.street || 'No address')} · ${esc(new Date(j.updated).toLocaleDateString('en-CA'))} · ${j.areas.reduce((a, x) => a + x.items.length, 0)} items${j.status === 'exported' ? ' · <span class="tag">exported</span>' : ''}</div></div>
      <div class="p money">${money0(t.total)}</div><button class="s o" data-act="openJob" data-id="${j.id}">Open</button><button class="s o" data-act="dupJob" data-id="${j.id}" aria-label="Duplicate">Copy</button></div>`;
  }).join('') : '<div class="mut">No estimates yet. Start one with New estimate.</div>'}</div>
  <div class="mut sm">Saved on this tablet. Works offline. Price data ${esc(M.version)}, built ${esc(M.built)}. Green Thumb stock ${esc(PL.stock_date)}.</div>`;
}

function vClient() {
  const c = job.client, p = job.prop, sg = suggestions();
  const areaOpts = job.areas.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('') + `<option value="__new">New area…</option>`;
  return `<h1>Client and wants</h1>
  <div class="grid"><div class="card"><h2>Client</h2>
    <label>Name<input data-bind="client.name" data-live="cm" value="${esc(c.name)}" autocomplete="off"></label>
    <div id="cm">${custMatchHtml()}</div>
    <div class="row"><label>Email<input type="email" data-bind="client.email" data-live="cm" value="${esc(c.email)}"></label><label>Phone<input type="tel" data-bind="client.phone" value="${esc(c.phone)}"></label></div>
    <label>Street address<input data-bind="prop.street" data-live="cm" value="${esc(p.street)}"></label>
    <div class="row"><label>Community<input data-bind="prop.city" value="${esc(p.city)}" list="cities"></label><label>Postal code<input data-bind="prop.zip" value="${esc(p.zip)}"></label></div>
    <datalist id="cities">${['Nanoose Bay', 'Parksville', 'Qualicum Beach', 'Lantzville', 'Fairwinds', 'Nanaimo', 'Errington', 'Coombs'].map(x => `<option>${x}</option>`).join('')}</datalist>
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

function vSite() {
  const t = E.jobTotals(job, PIDX);
  return `<h1>Site walk</h1>
  <div class="card"><h2>Areas</h2>
  ${job.areas.length ? t.areas.map(({ a, total }) => `<div class="it"><div class="n"><b>${esc(a.name)}</b><div class="mut">${a.items.length} items · ${a.photos.length} photos${factorTags(a.f)}</div></div><div class="p money">${money(total)}</div><button class="s" data-act="openArea" data-id="${a.id}">Open</button></div>`).join('') : '<div class="mut">No areas yet. Add the first area you walk.</div>'}
  <h3>Add area</h3><div class="chips">${AREA_PRESETS.map(n => `<button class="chip" data-act="addArea" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>
  <div class="row"><label>Or name it<input id="newArea" placeholder="e.g. Pool side"></label><div style="align-self:end;margin-bottom:10px"><button class="o w" data-act="addAreaNamed">Add area</button></div></div></div>
  ${totalsCard(t)}`;
}
function factorTags(f) { const out = []; for (const k in f) if (M.factors[k][f[k]] !== 1) out.push(`<span class="tag w">${esc(f[k])}</span>`); return out.length ? ' · ' + out.join('') : ''; }
function totalsCard(t) {
  return `<div class="card"><h2>Estimate total (current picks)</h2>
  ${t.flags.length ? `<div class="flag">${t.flags.length} item${t.flags.length > 1 ? 's' : ''} to check: ${esc(t.flags.slice(0, 4).join(' · '))}${t.flags.length > 4 ? ' …' : ''}</div>` : ''}
  <div class="kv"><span>Subtotal</span><span class="money">${money(t.sub)}</span></div>
  ${t.top ? `<div class="kv"><span>Job minimum top-up</span><span class="money">${money(t.top)}</span></div>` : ''}
  <div class="kv"><span>GST</span><span class="money">${money(t.gst)}</span></div>
  <div class="kv b"><span>Total</span><span class="money">${money(t.total)}</span></div>
  ${t.tm ? `<div class="kv"><span>T&amp;M deposit (50%)</span><span class="money">${money(t.deposit)}</span></div>` : ''}
  <div class="mut sm" style="margin-top:8px">Internal: cost ${money(t.cost)} · margin ${money(t.margin)} (${Math.round(t.mpct * 100)}%) · ${num(t.ph, 1)} person-hours · ${num(t.crewDays, 1)} crew days at ${job.settings.crew} people · L${job.settings.level}</div></div>`;
}

function vArea() {
  const a = area(); if (!a) { view = 'site'; return vSite(); }
  const o = opts(a);
  const seg = (k, vals) => `<div class="seg">${Object.keys(M.factors[k]).map(v => `<button class="${a.f[k] === v ? 'on' : ''}" data-act="factor" data-k="${k}" data-v="${v}">${esc(v)}${M.factors[k][v] !== 1 ? ` ×${M.factors[k][v]}` : ''}</button>`).join('')}</div>`;
  return `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="site">← All areas</button></div>
  <h1>${esc(a.name)}</h1>
  <div class="card"><h2>Work in this area</h2>
    ${a.items.length ? a.items.map(it => {
      const ts = E.itemTiers(it), ch = E.chosenTier(it);
      const r = E.priceItem(it, ch, o, PIDX);
      return `<div class="it"><div class="n"><b>${esc(itemTitle(it))}</b><div class="mut">${ts.length > 1 ? ts.map(t => `<span class="tag ${t}">${t === ch ? '● ' : ''}${TN[t]}</span>`).join('') : ''}${r.tm ? '<span class="tag w">T&amp;M</span>' : ''}${r.assess ? '<span class="tag w">assessment</span>' : ''}${r.flags.length ? `<span class="tag w">${r.flags.length} to check</span>` : ''}</div></div><div class="p money">${money(r.sell)}</div><button class="s" data-act="openItem" data-id="${it.id}">Edit</button></div>`;
    }).join('') : '<div class="mut">Nothing yet. Add work below or from the client suggestions.</div>'}
    <div class="bar"><button data-act="addWork">Add work</button><button class="o" data-act="addPlanting">Add planting</button></div></div>
  <div class="card"><h2>Site conditions</h2><div class="mut sm" style="margin-bottom:8px">These scale labour on the tasks they affect.</div>
    <label>Condition</label>${seg('condition')}<label style="margin-top:10px">Ground</label>${seg('ground')}<label style="margin-top:10px">Slope</label>${seg('slope')}<label style="margin-top:10px">Wetness</label>${seg('wetness')}<label style="margin-top:10px">Machine access</label>${seg('access')}</div>
  <div class="card"><h2>Photos</h2>
    <div class="photos" id="ph">${a.photos.map(id => `<div><img data-photo="${esc(id)}" alt="Site photo"><button class="d" data-act="delPhoto" data-id="${esc(id)}" aria-label="Remove photo">×</button></div>`).join('')}</div>
    <div class="bar"><span class="btn file">Take or add photos<input type="file" accept="image/*" capture="environment" multiple id="photoIn"></span></div>
    <div class="mut sm">Uploaded to the client's property in Homeworks when you send.</div></div>
  <div class="card"><label>Area notes (internal)<textarea data-bind-area="notes">${esc(a.notes || '')}</textarea></label>
    <div class="bar"><button class="s o" data-act="renameArea">Rename</button><button class="s d" data-act="delArea">Delete area</button></div></div>`;
}

function vItem() {
  const a = area(), it = itemOf(); if (!it) { view = 'area'; return vArea(); }
  if (it.kind === 'planting') return vPlanting(a, it);
  const ts = E.itemTiers(it);
  if (!ts.includes(tierTab)) tierTab = E.chosenTier(it);
  const o = opts(a), r = E.priceItem(it, tierTab, o, PIDX);
  const fields = fieldsFor(it);
  const sAssess = tierSvcs(it, tierTab).map(s => E.S[s]).find(s => s && s.kind === 'assess');
  return `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="area">← ${esc(a.name)}</button></div>
  <h1>${esc(itemTitle(it))}</h1>
  <div class="pricebar sticky"><div><div class="mut">${ts.length > 1 ? TN[tierTab] + ' · ' : ''}${esc(tierWhat(it, tierTab) || '')}</div><b class="money">${money(r.sell)}</b> <span class="mut">before GST</span></div><div class="mut">${num(r.ph, 2)} person-hours · labour ${money(r.lab)} · materials ${money(r.mat)}</div></div>
  ${ts.length > 1 ? `<div class="tabs">${ts.map(t => `<button class="${t} ${t === tierTab ? 'on' : ''}" data-act="tier" data-t="${t}">${TN[t]}${it.pick === t ? ' ✓' : ''}</button>`).join('')}</div>
   <div class="bar" style="margin:-4px 0 12px">${it.pick === tierTab ? `<span class="ok" style="margin:0">Client's pick</span>` : `<button class="s o" data-act="pickTier" data-t="${tierTab}">Set ${TN[tierTab]} as the pick</button>`}</div>` : ''}
  ${r.flags.length ? `<div class="flag">${r.flags.map(esc).join('<br>')}</div>` : ''}
  ${fields.length ? `<div class="card"><h2>Measurements</h2><div class="row">${fields.map(k => `<label>${FIELD_LABEL[k]}<input type="number" inputmode="decimal" step="any" min="0" data-m="${k}" value="${esc(it.m[k] ?? '')}" placeholder="${k === 'exc' ? '4' : k === 'depth' ? '3' : ''}"></label>`).join('')}</div><div class="mut sm">Shared by every option on this item.</div></div>` : ''}
  ${sAssess ? `<div class="card"><h2>${TN[tierTab] || ''} custom work</h2><div class="seg"><button class="${it.mode !== 'custom' ? 'on' : ''}" data-act="mode" data-v="assess">Assessment (${money(sAssess.fee || 45)})</button>${sAssess.custom_on ? `<button class="${it.mode === 'custom' ? 'on' : ''}" data-act="mode" data-v="custom">Custom fixed price</button>` : ''}</div>
    <div class="mut sm" style="margin-top:6px">${it.mode === 'custom' ? 'Priced from the tasks below at the Specialty rate, plus custom materials.' : 'Shows the client a $45 assessment. Firm price follows the assessment.'}</div></div>` : ''}
  ${r.parts.map(p => partHtml(it, p)).join('')}
  <div class="card"><h2>Extras on this item</h2>
    ${(it.extra || []).map((x, i) => `<div class="it"><div class="n">${esc(extraName(x))}<div class="mut">${esc(x.t === 'custom' ? 'Custom · cost ' + money(x.cost) + ' · markup ' + Math.round((x.markup ?? 0.25) * 100) + '%' : x.t === 'rent' ? 'Rental' : 'Material')}</div></div>${E.itemTiers(it).length > 1 ? `<select data-xt="${i}" style="width:auto;margin:0">${['all', ...E.itemTiers(it)].map(t => `<option value="${t}" ${(x.tier || 'all') === t ? 'selected' : ''}>${t === 'all' ? 'All options' : TN[t] + ' only'}</option>`).join('')}</select>` : ''}<input class="qty" type="number" step="any" min="0" inputmode="decimal" data-xq="${i}" value="${esc(x.q)}"><button class="s d" data-act="delExtra" data-i="${i}" aria-label="Remove">×</button></div>`).join('') || '<div class="mut">Disposal, rentals, extra materials or anything custom.</div>'}
    <div class="bar"><button class="s o" data-act="addExtra">Add material or rental</button><button class="s o" data-act="addCustom">Add custom material</button></div></div>
  <div class="card"><h2>Pricing method</h2>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px"><input type="checkbox" data-act="tm" ${it.tm ? 'checked' : ''}> Time and materials (labour at ${money(M.tm_rate)}/h, 50% deposit)</label>
    <label style="margin-top:10px">Item notes (internal)<textarea data-bind-item="note">${esc(it.note || '')}</textarea></label>
    <div class="bar"><button class="s o" data-act="moveItem">Move to another area</button><button class="s d" data-act="delItem">Remove item</button></div></div>`;
}
function extraName(x) { if (x.t === 'mat') return (E.MAT[x.id] || {}).name || x.id; if (x.t === 'rent') return (E.REN[x.id] || {}).name || x.id; return x.name || 'Custom material'; }
function partHtml(it, p) {
  const s = E.S[p.sid]; if (!s) return '';
  if (p.mode === 'assess') return `<div class="card"><h2>${esc(s.name)}</h2><div class="mut">${esc(s.lead || '')}</div></div>`;
  const cfg = (it.cfg[p.sid] = it.cfg[p.sid] || { tasks: {}, slots: {} });
  let tasksHtml = '';
  if (s.kind !== 'unit') {
    const onList = (p.mode === 'custom' ? s.custom_on : s.on) || [];
    tasksHtml = s.tasks.length ? `<h3>Tasks</h3><table class="tbl"><thead><tr><th></th><th>Task</th><th class="num">Qty</th><th class="num">Hours</th></tr></thead><tbody>${s.tasks.map(tid => {
      const tk = E.T[tid]; if (!tk) return '';
      const st = cfg.tasks[tid] || {}; const on = st.on != null ? st.on : onList.includes(tid);
      const row = p.tasks.find(x => x.id === tid);
      return `<tr><td><input type="checkbox" data-task="${p.sid}|${tid}" ${on ? 'checked' : ''}></td><td>${esc(tk.name)}<div class="mut sm">${esc(tk.unit)}${row && row.factor !== 1 ? ' · ×' + num(row.factor, 2) : ''}</div></td><td class="num"><input class="qty" type="number" step="any" min="0" inputmode="decimal" data-tq="${p.sid}|${tid}" value="${esc(st.q ?? '')}" placeholder="${row ? esc(num(row.q, 2)) : ''}" ${on ? '' : 'disabled'}></td><td class="num">${row ? num(row.h, 2) : ''}</td></tr>`;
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
  return `<div class="card"><h2>${esc(s.name)} <span class="mut money">${money(p.sell)}</span></h2>${tasksHtml}${slotsHtml}</div>`;
}

// ---------- planting ----------
function plantFilter(q) {
  const th = M.themes.find(t => t.id === q.theme);
  return r => {
    if (q.search && !(r.variety.toLowerCase().includes(q.search.toLowerCase()) || r.type.toLowerCase().includes(q.search.toLowerCase()))) return false;
    if (q.type && r.type !== q.type) return false;
    if (q.inStock !== false && !(r.qty > 0)) return false;
    const tagged = !!r.sun;
    if (q.taggedOnly && !tagged) return false;
    if (tagged) {
      if (q.sun === 'F' && !['F', 'P'].includes(r.sun)) return false;
      if (q.sun === 'P' && !['F', 'P', 'S'].includes(r.sun)) return false;
      if (q.sun === 'S' && !['S', 'P'].includes(r.sun)) return false;
      if (q.deer === 'heavy' && r.deer !== 'R') return false;
      if (q.deer === 'some' && r.deer === 'S') return false;
      if (q.water === 'low' && r.water !== 'L') return false;
      if (q.height === 'small' && r.height !== 'S') return false;
      if (q.height === 'medium' && !['S', 'M'].includes(r.height)) return false;
      if (q.evergreen && r.evergreen !== 'Y') return false;
      if (q.seasons && q.seasons.length && !q.seasons.includes(r.season)) return false;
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
function vPlanting(a, it) {
  const q = it.q; const o = opts(a);
  if (!['F', 'S', 'P'].includes(tierTab)) tierTab = E.chosenTier(it);
  const r = E.priceItem(it, tierTab, o, PIDX);
  const seg = (k, vals) => `<div class="seg">${vals.map(([v, l]) => `<button class="${q[k] === v ? 'on' : ''}" data-act="pq" data-k="${k}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  return `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="area">← ${esc(a.name)}</button></div>
  <h1>${esc(itemTitle(it))}</h1>
  <div class="pricebar sticky"><div><div class="mut">${TN[tierTab]} · ${esc(tierWhat(it, tierTab))}</div><b class="money">${money(r.sell)}</b> <span class="mut">before GST</span></div><div class="mut">${(it.plants || []).reduce((s, p) => s + (+p.qty || 0), 0)} plants · plants ${money(r.mat)} · planting ${money(r.lab)}</div></div>
  <div class="tabs">${['F', 'S', 'P'].map(t => `<button class="${t} ${t === tierTab ? 'on' : ''}" data-act="tier" data-t="${t}">${TN[t]}${it.pick === t ? ' ✓' : ''}</button>`).join('')}</div>
  <div class="bar" style="margin:-4px 0 12px">${it.pick === tierTab ? `<span class="ok" style="margin:0">Client's pick</span>` : `<button class="s o" data-act="pickTier" data-t="${tierTab}">Set ${TN[tierTab]} as the pick</button>`}</div>
  ${r.flags.length ? `<div class="flag">${r.flags.map(esc).join('<br>')}</div>` : ''}
  <div class="card"><h2>Planting questions</h2>
    <label>Sun</label>${seg('sun', [['F', 'Full sun'], ['P', 'Part sun'], ['S', 'Shade']])}
    <label style="margin-top:10px">Deer pressure</label>${seg('deer', [['none', 'None'], ['some', 'Some'], ['heavy', 'Heavy']])}
    <label style="margin-top:10px">Water</label>${seg('water', [['any', 'Irrigated or normal'], ['low', 'Drought tolerant']])}
    <label style="margin-top:10px">Height limit</label>${seg('height', [['any', 'Any'], ['medium', 'Under ~6 ft'], ['small', 'Low only']])}
    <label style="margin-top:10px">Colour season</label><div class="chips">${[['Sp', 'Spring'], ['Su', 'Summer'], ['Au', 'Autumn'], ['Wi', 'Winter']].map(([v, l]) => `<button class="chip ${q.seasons.includes(v) ? 'on' : ''}" data-act="pseason" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="chips"><button class="chip ${q.evergreen ? 'on' : ''}" data-act="ptog" data-k="evergreen">Evergreen</button><button class="chip ${q.native ? 'on' : ''}" data-act="ptog" data-k="native">Native</button></div>
    <label>Theme<select data-pqs="theme"><option value="">No theme</option>${M.themes.map(t => `<option value="${t.id}" ${q.theme === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
    <label>Bed area (sq ft, optional)<input type="number" inputmode="decimal" data-pqs="bed" value="${esc(q.bed || '')}"></label>
    <button data-act="picker" class="w">Open plant picker</button></div>
  <div class="card"><h2>Plant schedule</h2>
    ${(it.plants || []).length ? `<table class="tbl"><thead><tr><th>Plant</th><th class="num">Qty</th><th>${TN[tierTab]} size</th><th></th></tr></thead><tbody>${it.plants.map((pl, i) => {
      const opts2 = PIDX.byVar[pl.variety] || [];
      const sel = (pl.pick || {})[tierTab];
      return `<tr><td>${esc(pl.variety)}<div class="mut sm">${esc(pl.type || '')}</div></td><td class="num"><input class="qty" type="number" min="0" step="1" inputmode="numeric" data-plq="${i}" value="${esc(pl.qty)}"></td>
      <td><select data-plpot="${i}">${opts2.map(r => `<option value="${r.i}" ${r.i === sel ? 'selected' : ''}>${esc(r.pot)}${r.size && r.size !== '-' ? ' ' + esc(r.size) : ''} · ${money(r.price[0] * (1 + M.plant_markup))} · ${r.qty} in stock</option>`).join('')}</select></td>
      <td><button class="s d" data-act="delPlant" data-i="${i}" aria-label="Remove">×</button></td></tr>`;
    }).join('')}</tbody></table>` : '<div class="mut">No plants yet. Answer the questions, then open the plant picker.</div>'}
    <div class="mut sm" style="margin-top:8px">Green Thumb price by quantity break, plus ${Math.round(M.plant_markup * 100)}%. Each option picks the nearest pot size in stock; change any size here.</div></div>
  <div class="card"><label>Name on estimate<input data-bind-item="name" value="${esc(it.name || '')}" placeholder="Planting"></label>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px"><input type="checkbox" data-act="tm" ${it.tm ? 'checked' : ''}> Time and materials</label>
    <label style="margin-top:10px">Item notes (internal)<textarea data-bind-item="note">${esc(it.note || '')}</textarea></label>
    <div class="bar"><button class="s o" data-act="moveItem">Move to another area</button><button class="s d" data-act="delItem">Remove item</button></div></div>`;
}
function pickerSheet(it) {
  const q = Object.assign({ inStock: true }, it.q, sheet.f || {});
  const rows = PIDX.rows.filter(plantFilter(q));
  const byV = new Map(); rows.forEach(r => { if (!byV.has(r.variety)) byV.set(r.variety, []); byV.get(r.variety).push(r); });
  const list = [...byV.entries()].slice(0, 80);
  const types = [...new Set(PIDX.rows.map(r => r.type))].sort();
  const has = new Set((it.plants || []).map(p => p.variety));
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 style="margin:0">Plant picker</h2><button class="s o" data-act="closeSheet">Done</button></div>
    <div class="row" style="margin-top:10px"><label>Search<input id="pkSearch" value="${esc(q.search || '')}" placeholder="e.g. lavender, Pieris"></label>
    <label>Type<select id="pkType"><option value="">All types</option>${types.map(t => `<option ${q.type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div>
    <div class="chips"><button class="chip ${q.inStock !== false ? 'on' : ''}" data-act="pkTog" data-k="inStock">In stock</button><button class="chip ${q.taggedOnly ? 'on' : ''}" data-act="pkTog" data-k="taggedOnly">Matches tags only</button></div>
    <div class="mut sm">${byV.size} varieties match${byV.size > 80 ? ', showing 80' : ''}. Untagged genera are shown unless "Matches tags only" is on. Stock ${esc(PL.stock_date)}.</div>
    <div id="pkList">${list.map(([v, l]) => {
      const r0 = l[0];
      return `<div class="it"><div class="n"><b>${esc(v)}</b><div class="mut sm">${esc(r0.type)}${r0.sun ? ` · ${{ F: 'full sun', P: 'part sun', S: 'shade' }[r0.sun] || ''}${r0.deer === 'R' ? ' · deer resistant' : ''}${r0.water === 'L' ? ' · drought tolerant' : ''}${r0.evergreen === 'Y' ? ' · evergreen' : ''}` : ' · untagged'}</div><div class="sm">${l.map(r => `<span class="tag">${esc(r.pot)} ${money0(r.price[0] * (1 + M.plant_markup))} · ${r.qty}</span>`).join(' ')}</div></div>
      ${has.has(v) ? '<span class="tag">added</span>' : `<input class="qty" type="number" min="1" step="1" inputmode="numeric" value="3" data-pkq="${esc(v)}"><button class="s" data-act="pkAdd" data-v="${esc(v)}">Add</button>`}</div>`;
    }).join('') || '<div class="mut">No plants match. Loosen the questions or turn off In stock.</div>'}</div></div>`;
}

// ---------- add-work sheet ----------
function addSheet() {
  const q = (sheet.q || '').toLowerCase();
  const fam = M.families.filter(f => !q || f.name.toLowerCase().includes(q));
  const famSvc = new Set(M.families.flatMap(f => Object.values(f.tiers).flat()));
  const svcs = M.services.filter(s => (!q || s.name.toLowerCase().includes(q) || String(s.id).includes(q)) && (q || !famSvc.has(s.id)));
  return `<div class="in"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Add work to ${esc(area().name)}</h2><button class="s o" data-act="closeSheet">Close</button></div>
  <label style="margin-top:10px">Search<input id="addSearch" value="${esc(sheet.q || '')}" placeholder="patio, mulch, hedge, irrigation…"></label>
  <div id="addList">${fam.length ? `<h3>With Foundation / Signature / Premier options</h3>${fam.map(f => `<div class="it"><div class="n"><b>${esc(f.name)}</b><div class="mut sm">${Object.keys(f.tiers).map(t => TN[t]).join(' · ')}</div></div><button class="s" data-act="addKey" data-k="f:${f.id}">Add</button></div>`).join('')}` : ''}
  ${!q || 'planting plants shrubs perennials'.includes(q) ? `<div class="it"><div class="n"><b>Planting</b><div class="mut sm">Questionnaire and Green Thumb plant picker, three size options</div></div><button class="s" data-act="addKey" data-k="planting">Add</button></div>` : ''}
  <h3>Single services</h3>${svcs.map(s => `<div class="it"><div class="n"><b>${esc(s.name)}</b><div class="mut sm">${s.kind === 'assess' ? 'Assessment $45' : s.kind === 'unit' ? 'Priced by ' + esc(s.unit) : 'Built from tasks'} · ${s.id}</div></div><button class="s" data-act="addKey" data-k="${s.id}">Add</button></div>`).join('')}</div></div>`;
}
function extraSheet() {
  const q = (sheet.q || '').toLowerCase();
  const mats = M.materials.filter(m => !q || (m.name + ' ' + m.cat + ' ' + m.id).toLowerCase().includes(q)).slice(0, 50);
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

// ---------- client presentation ----------
function vPresent() {
  const tF = E.jobTotals(job, PIDX, 'F'), tS = E.jobTotals(job, PIDX, 'S'), tP = E.jobTotals(job, PIDX, 'P'), tC = E.jobTotals(job, PIDX);
  const anyTier = job.areas.some(a => a.items.some(it => E.itemTiers(it).length > 1));
  const picks = new Set(); job.areas.forEach(a => a.items.forEach(it => { if (E.itemTiers(it).length > 1) picks.add(E.chosenTier(it)); }));
  const allOn = picks.size === 1 ? [...picks][0] : null;
  const fixed = [];
  const blocks = job.areas.filter(a => a.items.length).map(a => {
    const cards = a.items.map(it => {
      const ts = E.itemTiers(it), ch = E.chosenTier(it), sid = tierSvcs(it, ch)[0], s = E.S[sid] || {};
      const r = E.priceItem(it, ch, opts(a), PIDX);
      if (ts.length === 1) { fixed.push({ it, s, r }); return ''; }
      const bullets = it.kind === 'planting' ? plantBullets(it, ch) : (s.scope || []);
      return `<div class="cv-item">${s.img ? `<img src="${esc(s.img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<div class="body">
        <h2>${esc(itemTitle(it))}</h2><div class="lead">${esc(s.lead || '')}</div>
        <div class="tiers">${ts.map(t => `<button class="tier ${t} ${t === ch ? 'on' : ''}" data-act="cvPick" data-a="${a.id}" data-i="${it.id}" data-t="${t}"><div class="nm">${TN[t]}${t === ch ? ' · selected' : ''}</div><div class="what">${esc(tierWhat(it, t))}</div></button>`).join('')}</div>
        ${bullets.length ? `<ul>${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}${r.assess ? '<div class="mut">Firm price follows a short on-site assessment.</div>' : ''}${r.tm ? '<div class="mut">Time and materials. The total shown is an estimate.</div>' : ''}</div></div>`;
    }).join('');
    return cards ? `<h2 style="margin:18px 0 10px">${esc(a.name)}</h2>${cards}` : '';
  }).join('');
  return `<div class="cv"><h1>${esc(job.client.name ? 'Options for ' + job.client.name : 'Your landscape options')}</h1>
  <div class="lead">${esc([job.prop.street, job.prop.city].filter(Boolean).join(', '))}</div>
  ${anyTier ? `<div class="tiers" style="margin:14px 0">${[['F', tF], ['S', tS], ['P', tP]].map(([t, x]) => `<button class="tier ${t} ${allOn === t ? 'on' : ''}" data-act="cvAll" data-t="${t}"><div class="nm">${TN[t]}</div><div class="pr">${money0(x.total)}</div><div class="what">${{ F: 'Practical, durable choices', S: 'Our most popular finish', P: 'Custom and feature level' }[t]}</div></button>`).join('')}</div>
   <div class="mut">Totals include GST. Tap an option to choose it for everything, or mix and match below.</div>` : ''}
  ${blocks}
  ${fixed.length ? `<h2 style="margin:18px 0 10px">Included in every option</h2><div class="cv-item"><div class="body"><ul>${fixed.map(({ it, s, r }) => `<li><b>${esc(itemTitle(it))}</b>${s.lead ? ' — ' + esc(s.lead) : ''}${r.assess ? ' (priced after assessment)' : ''}${r.tm ? ' (time and materials)' : ''}</li>`).join('')}</ul></div></div>` : ''}
  ${!job.areas.some(a => a.items.length) ? '<div class="card mut">Add work on the Site tab first.</div>' : ''}
  <div class="cv-total"><div><div>Your selection</div><b class="money">${money(tC.total)}</b> <span>incl. GST</span></div><div class="sm">Estimate valid ${M.valid_days} days. Final scope confirmed in writing.${tC.tm ? ` T&amp;M deposit ${money(tC.deposit)}.` : ''}</div></div></div>`;
}
function plantBullets(it, t) {
  return (it.plants || []).filter(p => +p.qty > 0).map(p => { const r = PIDX.byIdx((p.pick || {})[t]); return p.variety + (r ? ' (' + r.pot + (r.size && r.size !== '-' ? ', ' + r.size : '') + ')' : ''); });
}

// ---------- Homeworks payload ----------
function scopeText(s, p, extraBullets) {
  const lines = [];
  if (s.lead) lines.push(s.lead);
  (extraBullets || s.scope || []).forEach(b => lines.push('• ' + b));
  if (p && p.tasks && p.tasks.length) lines.push('Includes: ' + [...new Set(p.tasks.map(t => t.name))].join('; ') + '.');
  if (p && p.mats && p.mats.length) lines.push('Materials: ' + [...new Set(p.mats.map(m => m.name))].join('; ') + '.');
  if (p && p.mode === 'assess') lines.push('Price confirmed after an on-site assessment.');
  if (p && p.mode === 'tm') lines.push('Time and materials. This line is an estimate.');
  return lines.join('\n');
}
function buildPayload() {
  const lines = [], notes = [], tot = E.jobTotals(job, PIDX);
  let sort = 0;
  job.areas.forEach(a => {
    const o = opts(a);
    a.items.forEach(it => {
      const ts = E.itemTiers(it), ch = E.chosenTier(it), title = itemTitle(it);
      ts.forEach(t => {
        const r = E.priceItem(it, t, o, PIDX);
        const tierLabel = t === 'X' ? '' : TN[t];
        const head = `[${a.name}] ${title}${tierLabel ? ' | ' + tierLabel : ''}${t === ch || t === 'X' ? '' : ' (option, off)'}`;
        const nl = [head];
        if (it.kind === 'planting') {
          const p = r.parts[0];
          const sid = 474944;
          lines.push({ itemId: sid, name: `${title} | ${tierLabel}`, description: scopeText(E.S[sid], null, plantBullets(it, t)), price: +r.sell.toFixed(2), quantity: 1, taxPercent1: 5, budgetedHours: +r.ph.toFixed(2), include: t === ch, area: a.name, tier: t, sortOrder: sort++ });
          p.mats.forEach(m => nl.push(`  ${m.q} × ${m.name} ${m.pot}${m.size && m.size !== '-' ? ' ' + m.size : ''} · cost ${money(m.cost)} · sell ${money(m.sell)}${m.q > m.stock ? ' · STOCK ' + m.stock : ''}`));
          p.parts.forEach(x => nl.push(`  Labour ${x.name}: ${x.count} plants · ${num(x.ph, 2)} h · ${money(x.lab)}`));
        } else {
          r.parts.forEach(p => {
            const s = E.S[p.sid];
            const multi = r.parts.length > 1;
            lines.push({ itemId: p.sid, name: multi ? `${title}${tierLabel ? ' | ' + tierLabel : ''}: ${s.name}` : (it.kind === 'family' ? `${title} | ${tierLabel}` : s.name), description: scopeText(s, p), price: +p.sell.toFixed(2), quantity: 1, taxPercent1: 5, budgetedHours: +p.ph.toFixed(2), include: t === ch || t === 'X', area: a.name, tier: t, assess: p.mode === 'assess', sortOrder: sort++ });
            nl.push(`  ${s.name} (${p.sid}) · ${p.mode}${p.unitQty ? ' · ' + num(p.unitQty, 2) + ' ' + s.unit : ''}${p.factor && p.factor !== 1 ? ' · factor ×' + num(p.factor, 2) : ''} · ${num(p.ph, 2)} h · labour ${money(p.lab)} · materials ${money(p.mat)}`);
            p.tasks.forEach(x => nl.push(`    task ${x.id} ${num(x.q, 2)} ${x.unit} → ${num(x.h, 2)} h @ ${money(x.rate)}${x.factor !== 1 ? ' ×' + num(x.factor, 2) : ''}`));
            p.mats.forEach(m => nl.push(`    mat ${m.id} ${m.name}: need ${num(m.q, 2)}, order ${num(m.ord, 2)} ${m.unit}${m.cost != null ? ' · cost ' + money(m.cost) + ' · sell ' + money(m.sell) : ' · NO PRICE'}`));
          });
        }
        const mm = Object.entries(it.m || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k} ${v}`).join(', ');
        if (mm) nl.push('  measurements: ' + mm);
        nl.push(`  total ${money(r.sell)} · cost ${money(r.cost)} · ${num(r.ph, 2)} h${r.flags.length ? ' · CHECK: ' + r.flags.join('; ') : ''}`);
        if (it.note) nl.push('  note: ' + it.note);
        notes.push(nl.join('\n'));
      });
    });
    const fx = Object.entries(a.f).filter(([k, v]) => M.factors[k][v] !== 1).map(([k, v]) => `${k} ${v} ×${M.factors[k][v]}`).join(', ');
    if (fx || a.notes) notes.push(`[${a.name}] site: ${fx || 'standard'}${a.notes ? ' · ' + a.notes : ''}`);
  });
  if (tot.top > 0) lines.push({ itemId: null, name: 'Job minimum', description: 'Minimum charge for a visit.', price: +tot.top.toFixed(2), quantity: 1, taxPercent1: 5, budgetedHours: 0, include: true, area: '', tier: 'X', sortOrder: sort++ });
  const head = [`Outside Concepts estimator ${APP_VERSION} · data ${M.version} · L${job.settings.level} · crew ${job.settings.crew} · hourly pricing: ${job.settings.hourly}`,
    `Selected total ${money(tot.pre)} + GST ${money(tot.gst)} = ${money(tot.total)} · cost ${money(tot.cost)} · margin ${money(tot.margin)} (${Math.round(tot.mpct * 100)}%) · ${num(tot.ph, 1)} person-hours · ${num(tot.crewDays, 1)} crew days`];
  if (tot.flags.length) head.push('CHECK: ' + tot.flags.join(' | '));
  if (job.prop.notes) head.push('Property: ' + job.prop.notes);
  if (job.notes) head.push('Job notes: ' + job.notes);
  const anyTm = tot.tm > 0, anyAssess = lines.some(l => l.assess);
  const terms = [`Estimate valid ${M.valid_days} days. Optional lines are the other Foundation, Signature and Premier options; switch one on to change your choice.`];
  if (anyAssess) terms.push('Lines marked for assessment carry a $45 assessment fee; the firm price follows the assessment.');
  if (anyTm) terms.push('Time and materials lines are estimates, not fixed prices. We will confirm with you before going over the estimate. A 50% deposit is required before time and materials work starts.');
  const titleAuto = [...new Set(job.areas.flatMap(a => a.items.map(itemTitle)))].slice(0, 3).join(' | ');
  return {
    title: job.title || titleAuto || 'Landscape estimate',
    notes: (job.wants.text ? 'Your request: ' + job.wants.text.trim() + '\n\n' : '') + 'Prepared on site by Outside Concepts Landscaping.',
    terms: terms.join('\n'),
    internalNotes: head.join('\n') + '\n\n' + notes.join('\n\n'),
    lines, totals: { sub: +tot.sub.toFixed(2), top: +tot.top.toFixed(2), pre: +tot.pre.toFixed(2), gst: +tot.gst.toFixed(2), total: +tot.total.toFixed(2), hours: +tot.ph.toFixed(2), deposit: +tot.deposit.toFixed(2) },
  };
}

function vSend() {
  const t = E.jobTotals(job, PIDX), pl = buildPayload();
  const checks = [
    [!!job.client.name, 'Client name'], [!!(job.client.email || job.client.phone), 'Email or phone'], [!!job.prop.street, 'Property address'],
    [job.areas.some(a => a.items.length), 'At least one item'], [t.flags.length === 0, t.flags.length ? `${t.flags.length} items to check` : 'No pricing flags'],
  ];
  const nPhotos = job.areas.reduce((a, x) => a + x.photos.length, 0);
  return `<h1>Review and send</h1>
  <div class="grid"><div class="card"><h2>Checklist</h2>${checks.map(([ok, l]) => `<div class="it"><div class="n">${esc(l)}</div><span class="tag ${ok ? '' : 'w'}">${ok ? 'OK' : 'Check'}</span></div>`).join('')}
    ${t.flags.length ? `<div class="flag">${t.flags.map(esc).join('<br>')}</div>` : ''}</div>
  ${totalsCard(t)}</div>
  <div class="card"><h2>Send to Homeworks</h2>
    <label>Estimate title<input data-bind="title" value="${esc(job.title)}" placeholder="${esc(pl.title)}"></label>
    <div class="mut">Makes a job file with ${pl.lines.length} lines (${pl.lines.filter(l => l.include).length} switched on) and ${nPhotos} photos. Open the Outside Concepts Send page in Claude, load the file and tap Upload. You can also drop the file into a Claude chat.</div>
    <div class="bar"><button data-act="share">Share job file</button><button class="o" data-act="download">Save job file</button></div>
    <div class="bar"><button class="s o" data-act="copyNotes">Copy internal notes</button></div></div>
  <div class="card"><h2>Lines going to Homeworks</h2><table class="tbl"><thead><tr><th>Line</th><th>On</th><th class="num">Hours</th><th class="num">Price</th></tr></thead><tbody>
    ${pl.lines.map(l => `<tr><td>${esc(l.name)}<div class="mut sm">${esc(l.area)}${l.itemId ? ' · ' + l.itemId : ''}</div></td><td>${l.include ? 'on' : '<span class="mut">off</span>'}</td><td class="num">${num(l.budgetedHours, 2)}</td><td class="num">${money(l.price)}</td></tr>`).join('')}</tbody></table>
    <details style="margin-top:10px"><summary>Internal notes preview</summary><pre style="white-space:pre-wrap;font-size:13px">${esc(pl.internalNotes)}</pre></details></div>
  <div class="card"><label>Job notes (internal)<textarea data-bind="notes">${esc(job.notes)}</textarea></label>
    <div class="bar"><button class="s d" data-act="delJob">Delete this estimate</button></div></div>`;
}
async function jobFile() {
  const pl = buildPayload();
  const photos = [];
  for (const a of job.areas) for (const id of a.photos) { const p = await DB.get('photos', id).catch(() => null); if (p) photos.push({ name: `${a.name.replace(/\W+/g, '-')}-${id}.jpg`, area: a.name, dataUrl: p.dataUrl }); }
  const file = { format: 'oc-estimate', v: 1, exported: new Date().toISOString(), app: APP_VERSION, data: M.version,
    customer: { homeworksId: job.client.hwId || null, propertyId: job.prop.hwPropId || null, fullName: job.client.name.trim(), email: job.client.email.trim(), phone: job.client.phone.trim(), address: { street1: job.prop.street.trim(), city: job.prop.city.trim(), state: 'BC', zip: job.prop.zip.trim(), country: 'CA' } },
    jobId: job.id, estimate: pl, photos };
  const name = `estimate-${(job.client.name || 'client').replace(/\W+/g, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
  return new File([JSON.stringify(file)], name, { type: 'application/json' });
}

function vSettings() {
  const s = job ? job.settings : ls.get('oce-defaults', { level: 1, crew: 2, minOn: true, hourly: 'flat' });
  const seg = (k, vals) => `<div class="seg">${vals.map(([v, l]) => `<button class="${String(s[k]) === String(v) ? 'on' : ''}" data-act="set" data-k="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<div class="bar" style="margin:0 0 8px"><button class="s o" data-act="go" data-v="${job ? 'site' : 'jobs'}">← Back</button></div><h1>Settings${job ? ' for this estimate' : ''}</h1>
  <div class="card"><label>Labour level</label>${seg('level', [[1, 'L1 standard'], [2, 'L2'], [3, 'L3']])}
    <label style="margin-top:12px">Crew size</label>${seg('crew', [[1, '1'], [2, '2'], [3, '3'], [4, '4']])}
    <label style="margin-top:12px">Hour-built services priced at</label>${seg('hourly', [['flat', 'Base $80/h'], ['task', 'Task rate class'], ['matrix', 'Service matrix']])}
    <div class="mut sm" style="margin-top:4px">Task rate class charges Specialty work (hardscape, drainage, machine) at ${money(M.rates.Specialty)}/h. Flat and matrix charge ${money(M.rates.Standard)}/h.</div>
    <label style="margin-top:12px">Job minimum (${money(M.job_min)} before GST)</label>${seg('minOn', [[true, 'Apply'], [false, 'Off']])}
    <div class="bar"><button class="s o" data-act="saveDefaults">Use these for new estimates</button></div></div>
  <div class="card"><h2>Homeworks customers</h2><div class="mut">${CUST ? `${CUST.list.length} customers, saved ${esc(new Date(CUST.saved).toLocaleString('en-CA'))}.` : 'No customer list on this tablet yet.'} Save the list from the Send page in Claude (button at the top), then load it here. Refresh it now and then for new customers.</div>
    <div class="bar"><span class="btn o file">Load customer list<input type="file" accept="application/json,.json" id="custIn"></span></div></div>
  <div class="card"><h2>Price data</h2><div class="mut">Master ${esc(M.version)} built ${esc(M.built)} · ${M.services.length} services · ${M.tasks.length} tasks · ${M.materials.length} materials · ${M.rentals.length} rentals. Green Thumb ${esc(PL.stock_date)}, ${PL.rows.length} rows${PL.flag ? ' · ' + esc(PL.flag) : ''}. App ${APP_VERSION}.</div>
    <div class="bar"><button class="o" data-act="refreshData">Check for updates</button></div><div class="mut sm">Needs a connection. Without one, the saved copy keeps working.</div></div>`;
}

// ================= RENDER =================
function render() {
  if (!M) return;
  if (!job && view !== 'jobs' && view !== 'settings') view = 'jobs';
  const V = { jobs: vJobs, client: vClient, site: vSite, area: vArea, item: vItem, present: vPresent, send: vSend, settings: vSettings }[view] || vJobs;
  $('#main').innerHTML = V();
  nav(); updateHeader(); hydratePhotos();
  if (sheet) renderSheet(); else $('#sheet').hidden = true;
}
function renderSheet() {
  const el = $('#sheet');
  const it = itemOf();
  el.innerHTML = sheet.type === 'add' ? addSheet() : sheet.type === 'extra' ? extraSheet() : sheet.type === 'custom' ? customSheet() : sheet.type === 'move' ? moveSheet() : sheet.type === 'picker' ? pickerSheet(it) : '';
  el.hidden = false;
}
function rerenderKeepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }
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
document.addEventListener('click', async e => {
  if (e.target.id === 'sheet') { sheet = null; render(); return; }
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT') return;
  const a = b.dataset.act, d = b.dataset;
  const A = area(), it = itemOf();
  switch (a) {
    case 'go': view = d.v; sheet = null; window.scrollTo(0, 0); render(); break;
    case 'newJob': job = blankJob(); jobs.push(job); await DB.put('jobs', job); ls.set('oce-current', job.id); view = 'client'; render(); break;
    case 'openJob': job = jobs.find(j => j.id === d.id); ls.set('oce-current', job.id); view = 'site'; render(); break;
    case 'dupJob': { const src = jobs.find(j => j.id === d.id); const c = JSON.parse(JSON.stringify(src)); c.id = uid(); c.created = c.updated = new Date().toISOString(); c.status = 'draft'; c.client.name = (c.client.name || 'Client') + ' (copy)'; c.areas.forEach(x => x.photos = []); jobs.push(c); await DB.put('jobs', c); toast('Copied without photos'); render(); break; }
    case 'delJob': if (!window.confirm('Delete this estimate from the tablet?')) return; for (const x of job.areas) for (const id of x.photos) await DB.del('photos', id).catch(() => { }); await DB.del('jobs', job.id); jobs = jobs.filter(j => j.id !== job.id); job = null; view = 'jobs'; render(); break;
    case 'hwUse': hwUse(+d.id); rerenderKeepScroll(); toast('Linked to the Homeworks customer'); break;
    case 'hwUnlink': delete job.client.hwId; delete job.prop.hwPropId; save(); rerenderKeepScroll(); break;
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
    case 'delArea': if (A.items.length && !window.confirm(`Delete ${A.name} and its ${A.items.length} items?`)) return; for (const id of A.photos) await DB.del('photos', id).catch(() => { }); job.areas = job.areas.filter(x => x !== A); save(); view = 'site'; render(); break;
    case 'factor': A.f[d.k] = d.v; save(); rerenderKeepScroll(); break;
    case 'delPhoto': A.photos = A.photos.filter(x => x !== d.id); await DB.del('photos', d.id).catch(() => { }); save(); rerenderKeepScroll(); break;
    case 'addWork': sheet = { type: 'add', q: '' }; renderSheet(); setTimeout(() => $('#addSearch') && $('#addSearch').focus(), 50); break;
    case 'addPlanting': { const ni = addItem(A, 'planting'); itemId = ni.id; view = 'item'; tierTab = 'S'; render(); break; }
    case 'addKey': { const ni = addItem(A, d.k); sheet = null; itemId = ni.id; tierTab = null; view = 'item'; window.scrollTo(0, 0); render(); break; }
    case 'closeSheet': sheet = null; $('#sheet').hidden = true; render(); break;
    case 'openItem': itemId = d.id; tierTab = null; view = 'item'; window.scrollTo(0, 0); render(); break;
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
    // planting
    case 'pq': it.q[d.k] = d.v; save(); rerenderKeepScroll(); break;
    case 'pseason': { const l = it.q.seasons; const i = l.indexOf(d.v); i < 0 ? l.push(d.v) : l.splice(i, 1); save(); rerenderKeepScroll(); break; }
    case 'ptog': it.q[d.k] = !it.q[d.k]; save(); rerenderKeepScroll(); break;
    case 'picker': sheet = { type: 'picker', f: {} }; renderSheet(); break;
    case 'pkTog': sheet.f[d.k] = !(Object.assign({ inStock: true }, it.q, sheet.f)[d.k]); renderSheet(); break;
    case 'pkAdd': {
      const v = d.v, inp = document.querySelector(`[data-pkq="${CSS.escape(v)}"]`), qty = Math.max(1, parseInt(inp && inp.value) || 1);
      const r0 = (PIDX.byVar[v] || [])[0];
      it.plants.push({ variety: v, type: r0 ? r0.type : '', qty, pick: { F: autoPot(v, 'F'), S: autoPot(v, 'S'), P: autoPot(v, 'P') } });
      save(); const y = $('#sheet .in').scrollTop; renderSheet(); $('#sheet .in').scrollTop = y; toast(`Added ${qty} × ${v}`); break;
    }
    case 'delPlant': it.plants.splice(+d.i, 1); save(); rerenderKeepScroll(); break;
    // present
    case 'cvPick': { const ar = job.areas.find(x => x.id === d.a), x = ar.items.find(i => i.id === d.i); x.pick = d.t; save(); rerenderKeepScroll(); break; }
    case 'cvAll': job.areas.forEach(ar => ar.items.forEach(x => { if (E.itemTiers(x).includes(d.t)) x.pick = d.t; else if (E.itemTiers(x).length > 1) x.pick = E.itemTiers(x).slice(-1)[0]; })); save(); rerenderKeepScroll(); break;
    // send
    case 'share': case 'download': {
      try {
        const f = await jobFile();
        if (a === 'share' && navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Estimate job file' }); }
        else { const u = URL.createObjectURL(f); const el = document.createElement('a'); el.href = u; el.download = f.name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
        job.status = 'exported'; save(); toast(a === 'share' ? 'Job file ready' : 'Saved to Downloads');
      } catch (err) { if (err && err.name !== 'AbortError') toast('Could not make the file: ' + err.message); }
      break;
    }
    case 'copyNotes': try { await navigator.clipboard.writeText(buildPayload().internalNotes); toast('Internal notes copied'); } catch (err) { toast('Copy blocked'); } break;
    // settings
    case 'set': { const s = job ? job.settings : ls.get('oce-defaults', { level: 1, crew: 2, minOn: true, hourly: 'flat' }); let v = d.v; if (d.k === 'level' || d.k === 'crew') v = +v; if (d.k === 'minOn') v = v === 'true'; s[d.k] = v; if (job) save(); else ls.set('oce-defaults', s); rerenderKeepScroll(); break; }
    case 'saveDefaults': ls.set('oce-defaults', Object.assign({}, job ? job.settings : {})); toast('Saved as defaults'); break;
    case 'refreshData': try { await loadData(true); toast('Price data updated: ' + M.version + ', built ' + M.built); } catch (err) { toast(err.code === 'pass' ? 'Passcode changed: unlock again' : 'No connection. Using the saved copy.'); if (err.code === 'pass') { await DB.del('kv', 'pass'); lockScreen('The passcode has changed. Enter the new one.'); return; } } render(); break;
  }
});
document.addEventListener('change', async e => {
  const t = e.target, it = itemOf(), A = area();
  if (t.id === 'custIn' && t.files && t.files[0]) {
    try {
      const j = JSON.parse(await t.files[0].text());
      if (j.format !== 'oc-customers' || !Array.isArray(j.list)) throw new Error('not a customer list');
      CUST = { saved: j.saved, list: j.list }; await DB.put('kv', { id: 'customers', v: CUST });
      toast(`Loaded ${j.list.length} customers`);
    } catch (err) { toast('That file is not the customer list from the Send page'); }
    rerenderKeepScroll(); return;
  }
  if (t.id === 'photoIn' && t.files && t.files.length) {
    let n = 0;
    for (const f of t.files) { try { const dataUrl = await resizeImage(f); const id = uid(); await DB.put('photos', { id, dataUrl, job: job.id, area: A.id }); A.photos.push(id); photoCache[id] = dataUrl; n++; } catch (err) { } }
    save(); toast(`${n} photo${n === 1 ? '' : 's'} added`); rerenderKeepScroll(); return;
  }
  if (t.dataset.task) { const [sid, tid] = t.dataset.task.split('|'); const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.tasks = c.tasks || {}; c.tasks[tid] = Object.assign(c.tasks[tid] || {}, { on: t.checked }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.slot) { const [sid, sl] = t.dataset.slot.split('|'); const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.slots = c.slots || {}; c.slots[sl] = Object.assign(c.slots[sl] || {}, { on: t.checked }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.smid) { const [sid, sl] = t.dataset.smid.split('|'); const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.slots = c.slots || {}; c.slots[sl] = Object.assign(c.slots[sl] || {}, { mid: t.value }); save(); rerenderKeepScroll(); return; }
  if (t.dataset.plpot != null) { const pl = it.plants[+t.dataset.plpot]; pl.pick = pl.pick || {}; pl.pick[tierTab] = +t.value; save(); rerenderKeepScroll(); return; }
  if (t.dataset.xt != null) { it.extra[+t.dataset.xt].tier = t.value; save(); rerenderKeepScroll(); return; }
  if (t.dataset.pqs) { it.q[t.dataset.pqs] = t.value; save(); rerenderKeepScroll(); return; }
  if (t.id === 'pkType') { sheet.f.type = t.value; renderSheet(); return; }
  if (t.dataset.act === 'tm') { it.tm = t.checked; save(); rerenderKeepScroll(); return; }
  if (t.id === 'sgArea' && t.value === '__new') { const x = ensureArea('Area ' + job.areas.length); save(); toast('New area added; rename it on the Site tab'); rerenderKeepScroll(); return; }
  // number fields commit on change (blur) for a full re-render
  if (t.dataset.m || t.dataset.tq || t.dataset.sq || t.dataset.sdepth || t.dataset.xq || t.dataset.plq != null) rerenderKeepScroll();
});
document.addEventListener('input', e => {
  const t = e.target, it = itemOf(), A = area();
  const numv = v => v === '' ? null : parseFloat(v);
  if (t.dataset.bind) { setPath(job, t.dataset.bind, t.value); save(); if (t.dataset.live === 'cm' && !job.client.hwId) { const el = $('#cm'); if (el) el.innerHTML = custMatchHtml(); }
    if (t.dataset.live === 'sugg') { const el = $('#sugg'); if (el) { const v = $('#sgArea') && $('#sgArea').value; el.innerHTML = suggHtml(suggestions(), job.areas.map(a => `<option value="${esc(a.id)}" ${a.id === v ? 'selected' : ''}>${esc(a.name)}</option>`).join('') + '<option value="__new">New area…</option>'); } } return; }
  if (t.dataset.bindArea) { A[t.dataset.bindArea] = t.value; save(); return; }
  if (t.dataset.bindItem) { it[t.dataset.bindItem] = t.value; save(); return; }
  if (t.dataset.m) { it.m[t.dataset.m] = t.value === '' ? '' : t.value; save(); livePrice(); return; }
  const cfgOf = sid => { const c = it.cfg[sid] = it.cfg[sid] || { tasks: {}, slots: {} }; c.tasks = c.tasks || {}; c.slots = c.slots || {}; return c; };
  if (t.dataset.tq) { const [sid, tid] = t.dataset.tq.split('|'); const c = cfgOf(sid); c.tasks[tid] = Object.assign(c.tasks[tid] || {}, { q: numv(t.value) }); save(); livePrice(); return; }
  if (t.dataset.sq) { const [sid, sl] = t.dataset.sq.split('|'); const c = cfgOf(sid); c.slots[sl] = Object.assign(c.slots[sl] || {}, { q: numv(t.value) }); save(); livePrice(); return; }
  if (t.dataset.sdepth) { const [sid, sl] = t.dataset.sdepth.split('|'); const c = cfgOf(sid); c.slots[sl] = Object.assign(c.slots[sl] || {}, { depth: numv(t.value) }); save(); livePrice(); return; }
  if (t.dataset.xq) { it.extra[+t.dataset.xq].q = t.value; save(); livePrice(); return; }
  if (t.dataset.plq != null) { it.plants[+t.dataset.plq].qty = parseInt(t.value) || 0; save(); livePrice(); return; }
  if (t.id === 'addSearch') { sheet.q = t.value; const el = document.createElement('div'); el.innerHTML = addSheet(); $('#addList').innerHTML = el.querySelector('#addList').innerHTML; return; }
  if (t.id === 'exSearch') { sheet.q = t.value; const el = document.createElement('div'); el.innerHTML = extraSheet(); $('#exList').innerHTML = el.querySelector('#exList').innerHTML; return; }
  if (t.id === 'pkSearch') { sheet.f.search = t.value; clearTimeout(t._h); t._h = setTimeout(() => { const el = document.createElement('div'); el.innerHTML = pickerSheet(itemOf()); $('#pkList').innerHTML = el.querySelector('#pkList').innerHTML; }, 200); return; }
});
function livePrice() {
  const it = itemOf(), A = area(); if (!it || view !== 'item') return;
  const r = E.priceItem(it, tierTab || E.chosenTier(it), opts(A), PIDX);
  const pb = document.querySelector('.pricebar b'); if (pb) pb.textContent = money(r.sell);
  updateHeader();
}

// ================= BOOT =================
// price data is encrypted on the public site; the passcode is entered once per tablet
const b64 = x => Uint8Array.from(atob(x), c => c.charCodeAt(0));
async function decryptFile(url, pass, fresh) {
  const env = await fetch(url, fresh ? { cache: 'reload' } : {}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(env.salt), iterations: env.it, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let gz;
  try { gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(env.iv) }, key, b64(env.ct)); } catch (e) { const er = new Error('wrong passcode'); er.code = 'pass'; throw er; }
  const txt = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(txt);
}
async function loadData(fresh, passIn) {
  let pass = passIn || null;
  if (!pass) { const k = await DB.get('kv', 'pass').catch(() => null); pass = k && k.v; }
  if (!fresh && !passIn) {
    const m = await DB.get('kv', 'master').catch(() => null), p = await DB.get('kv', 'plants').catch(() => null);
    if (m && p) { M = m.v; PL = p.v; E = OCE.Engine(M); buildPlants(); return true; }
  }
  if (!pass) return false;
  const [m, p] = await Promise.all([decryptFile('data/master.enc', pass, fresh), decryptFile('data/plants.enc', pass, fresh)]);
  M = m; PL = p; E = OCE.Engine(M); buildPlants();
  await DB.put('kv', { id: 'pass', v: pass }); await DB.put('kv', { id: 'master', v: m }); await DB.put('kv', { id: 'plants', v: p });
  cacheTemplateImages();
  return true;
}
async function cacheTemplateImages() {
  try { const c = await caches.open('oce-img'); const imgs = [...new Set(M.services.map(s => s.img).filter(Boolean))]; for (const u of imgs) { if (await c.match(u)) continue; fetch(u, { mode: 'no-cors' }).then(r => c.put(u, r)).catch(() => { }); } } catch (e) { }
}
function lockScreen(msg) {
  $('#nav').innerHTML = '';
  $('#main').innerHTML = `<div class="card" style="max-width:520px;margin:40px auto"><h1>Unlock price data</h1><div class="mut">Enter the company passcode once on this tablet. After that the estimator works offline.</div>
    ${msg ? `<div class="flag">${esc(msg)}</div>` : ''}<label style="margin-top:12px">Passcode<input id="passIn" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button class="w" id="unlock">Unlock</button></div>`;
  const go = async () => {
    const v = ($('#passIn').value || '').trim(); if (!v) return;
    $('#unlock').disabled = true; $('#unlock').textContent = 'Unlocking…';
    try { await loadData(true, v); await afterData(); }
    catch (e) { lockScreen(e.code === 'pass' ? 'That passcode did not work.' : 'Could not download the price data. Check the connection and try again.'); }
  };
  $('#unlock').onclick = go; $('#passIn').onkeydown = e => { if (e.key === 'Enter') go(); };
}
async function afterData() {
  try { const c = await DB.get('kv', 'customers'); CUST = c ? c.v : null; } catch (e) { CUST = null; }
  try { jobs = await DB.all('jobs'); } catch (e) { jobs = []; toast('Storage unavailable: estimates will not be saved'); }
  const cur = ls.get('oce-current', null); job = jobs.find(j => j.id === cur) || null;
  view = job ? 'site' : 'jobs';
  render();
}
(async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  let ok = false;
  try { ok = await loadData(false); } catch (e) { ok = false; }
  if (!ok) { lockScreen(); return; }
  await afterData();
})();
})();
