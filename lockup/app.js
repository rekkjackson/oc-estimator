/* OC Lockup — offline equipment, repairs and stock for Outside Concepts Landscaping.
   Everything is saved on this device first (IndexedDB). When online and set up, it syncs to a private GitHub repo. */
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString('en-CA');
const dayOf = iso => new Date(iso).toLocaleDateString('en-CA'); // the laptop's own calendar day for a saved time
const dayDiff = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const fmtDate = iso => iso ? new Date(iso.length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) : '—';
const fmtWhen = iso => { if (!iso) return '—'; const d = (Date.now() - new Date(iso)) / 6e4; if (d < 2) return 'just now'; if (d < 60) return Math.round(d) + ' min ago'; if (d < 1440) return Math.round(d / 60) + ' h ago'; const days = Math.round(d / 1440); return days === 1 ? 'yesterday' : days + ' days ago'; };
const num = v => {
  const raw = String(v ?? '').trim();
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(raw)) return null;
  const n = Number(raw.replaceAll(',', ''));
  return Number.isFinite(n) && n <= Number.MAX_SAFE_INTEGER ? n : null;
};
const fmtN = n => n == null ? '—' : n.toLocaleString('en-CA',{maximumFractionDigits:3});
const invalid = v => !!String(v ?? '').trim() && num(v) === null;
function meterOK(a, v) {
  if (num(v) == null) { toast('Enter a non-negative meter reading'); return false; }
  if (a.meter != null && num(v) < a.meter) { toast('Below the last reading. Check the meter or correct it in Edit / audit.'); return false; }
  return true;
}

/* ---------- storage ---------- */
const DB = {
  db: null,
  open() { return new Promise((res, rej) => { const r = indexedDB.open('oc-lockup', 1); r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('photos'); }; r.onsuccess = () => { this.db = r.result; res(); }; r.onerror = () => rej(r.error); }); },
  get(store, k) { return new Promise((res, rej) => { const t = this.db.transaction(store).objectStore(store).get(k); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }); },
  put(store, k, v) { return new Promise((res, rej) => { const t = this.db.transaction(store, 'readwrite'); t.oncomplete = () => res(); t.onabort = () => rej(t.error); t.objectStore(store).put(v,k); }); },
  keys(store) { return new Promise((res, rej) => { const t = this.db.transaction(store).objectStore(store).getAllKeys(); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }); }
};
let S = null;      // synced state
let L = null;      // local-only settings (token etc.)
const PHOTO = {};  // id -> thumb dataURL cache
let revision = 0, saving = false, saveFailed = false;
function save(why) {
  S.starter=false; S.updatedAt = now();
  const rev = ++revision;
  saving = true;
  DB.put('kv','state',S).then(() => {
    if (rev !== revision) return;
    saving = saveFailed = false;
    scheduleSync(); renderSync();
    if (why) toast(why);
    channel?.postMessage('saved');
  }).catch(() => {
    saving = false; saveFailed = true; renderSync();
    toast('Save failed. Keep this tab open and download a backup.');
  });
  render();
}
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('oc-lockup-v1') : null;
let changedElsewhere = false;
if (channel) channel.onmessage = async () => {
  if (!S || saving || saveFailed) return;
  if (!$('#sheet').hidden || $('#pinAsk') || document.activeElement?.matches('input,textarea,select')) {
    changedElsewhere = true; renderSync(); return;
  }
  const rev = revision, data = await DB.get('kv','state');
  if (data && revision === rev && $('#sheet').hidden && !saving && !saveFailed) { S = data; L = await DB.get('kv','local') || L; render(true); }
  else { changedElsewhere = true; renderSync(); }
};
window.addEventListener('beforeunload', e => { if(saveFailed || saving) {e.preventDefault(); e.returnValue=true;} });

function touch(rec) { rec.updatedAt = now(); rec.dirty = true; return rec; }

/* ---------- categories & defaults ---------- */
const CATS = [['vehicle', 'Vehicles'], ['trailer', 'Trailers'], ['power', 'Power equipment'], ['small', 'Small engines'], ['battery', 'Battery tools'], ['hand', 'Hand tools & kits'], ['attachment','Attachments'], ['electric','Power tools']];
const CATNAME = Object.fromEntries(CATS);
const METER = { vehicle: 'km', trailer: 'none', power: 'hours', small: 'hours', battery: 'none', hand: 'none', attachment:'none', electric:'none' };
const TEMPLATES = {
  vehicle: [['Oil & filter', { km: 8000, days: 180 }], ['Tire rotation & brake check', { km: 10000 }], ['Annual safety inspection', { days: 365 }]],
  trailer: [['Lights, tires & hitch check', { days: 90 }], ['Wheel bearings & brakes', { days: 365 }]],
  power: [['Engine oil', { hours: 50, days: 365 }], ['Blade sharpen / balance', { hours: 25 }], ['Air filter', { hours: 25 }], ['Spark plug', { hours: 100, days: 365 }]],
  small: [['Air filter clean', { hours: 25 }], ['Spark plug', { hours: 100, days: 365 }], ['Fuel filter & lines', { days: 365 }], ['Sharpen / replace cutting parts', { hours: 25 }]],
  battery: [['Inspect tool, battery & charger', { days: 180 }]],
  attachment: [['Inspect attachment, coupling and working end',{days:90}]], electric: [['Inspect tool, chuck or blade and power supply',{days:90}]], hand: [['Count & inspect', { days: 90 }]]
};
const DUMP_EXTRA = [['Hydraulic fluid & cylinder check', { days: 365 }]];
function tasksFor(cat, iconName) {
  const t = (TEMPLATES[cat] || []).concat(iconName === 'dump' ? DUMP_EXTRA : []);
  return t.map(([name, every]) => ({ id: uid(), name, every: Object.assign({}, every), lastDate: null, lastMeter: null }));
}
const QUICK = [
  ['String trimmer', 'small', 'trimmer', 1], ['Backpack blower', 'small', 'blower', 1], ['Handheld blower', 'small', 'blower', 1], ['Hedge trimmer', 'small', 'hedger', 1],
  ['Chainsaw', 'small', 'saw', 1], ['Pole saw', 'small', 'saw', 1], ['Edger', 'small', 'trimmer', 1], ['Walk-behind mower', 'power', 'mower', 1],
  ['Plate compactor', 'power', 'compactor', 1], ['Pressure washer', 'power', 'pump', 1], ['Batteries & chargers', 'battery', 'battery', 4], ['Drill / impact kit', 'battery', 'drill', 1],
  ['Wheelbarrow', 'hand', 'barrow', 1], ['Shovels', 'hand', 'shovel', 6], ['Rakes', 'hand', 'rake', 6], ['Pruners & hand tools', 'hand', 'tools', 1], ['Ladder', 'hand', 'ladder', 1]
];
const STAGES = [
  ['service', 'Service due', 's-due', 'From the schedule'],
  ['reported', 'Reported', 's-unverified', 'New problems'],
  ['tagged', 'Tagged out', 's-down', 'Do not use'],
  ['repair', 'In repair', 's-down', 'Parts & work'],
  ['testing', 'Testing', 's-due', 'Functional & safety checks'],
  ['approval', 'Awaiting Derek', 's-release', 'Release needs approval'],
  ['done', 'Released', 's-ready', 'Last 14 days']
];
const STAGENAME = Object.fromEntries(STAGES.map(s => [s[0], s[1]]));
const PROBLEMS = ['Won’t start', 'Runs rough', 'Leaking', 'Damaged / broken', 'Flat / tire', 'Lights', 'Brakes', 'Noise / vibration', 'Missing parts', 'Other'];
const VEH_CHECK = ['Tires & lug nuts', 'Lights & signals', 'Brakes', 'Fluids — no leaks', 'Mirrors, glass & wipers', 'Load secured / tie-downs', 'First aid & fire extinguisher'];
const TRL_CHECK = ['Hitch, pin & safety chains', 'Plug & lights', 'Tires & lug nuts', 'Deck, gate & ramps', 'Load secured / tie-downs'];
const MAT_CATS = [['Wall block', 'block', 'each'], ['Pavers & slabs', 'paver', 'ft²'], ['Edging', 'edging', 'ft'], ['Stakes & lumber', 'stake', 'each'], ['Aggregate & soil', 'pile', 'yd³'], ['Bagged product', 'bag', 'bag'], ['Fabric & membrane', 'roll', 'roll'], ['Pipe & drainage', 'pipe', 'ft'], ['Plants', 'plant', 'each'], ['Other', 'generic', 'each']];
const MAT_UNITS = ['each', 'pallet', 'bag', 'yd³', 'tonne', 'ft²', 'm²', 'ft', 'm', 'roll', 'bundle', 'box'];
const MAT_COND = ['New', 'Good', 'Used', 'Damaged'];
const matIcon = m => (MAT_CATS.find(c => c[0] === m.cat) || MAT_CATS[MAT_CATS.length - 1])[1];
const STOCK_CATS = ['Trimmer line', 'Lubricants & fluids', 'Fuel & mix', 'Filters', 'Spark plugs', 'Blades & chains', 'Spare parts', 'Irrigation fittings', 'Fasteners', 'PPE', 'Other'];

/* Owner inventory, December 2026. Stable keys identify units independently of their service history. */
const ROSTER_VERSION = 20261226;
const CATALOG = [
  // key, name, type, fallback icon, make, model, group, field use, photo, old name pattern
  ['ranger','Ford Ranger','vehicle','pickup','Ford','Ranger','Trucks','Small jobs','ranger',/\branger\b/],
  ['chevy','Chevy 1500','vehicle','pickup','Chevrolet','1500','Trucks','Maintenance','chevy',/chev|silverado/],
  ['ram','Dodge Ram 2500','vehicle','truck','Dodge','Ram 2500 HD','Trucks','Projects & winter','ram',/\bdodge\b|\bram\b/],
  ['dump','6×12 hydraulic dump trailer','trailer','dump','','Aluminum, dual axle','Trailers','Hydraulic · tandem axle','dump',/dump|6x12/],
  ['utility','6×10 utility trailer','trailer','trailer','','','Trailers','Utility','',/utility|6x10/],
  ['honda','Honda push mower','power','mower','Honda','','Mowers','Walk-behind','honda',/\bhonda\b|^push mower$|^walk behind mower$/],
  ['toro','Toro residential mower','power','mower','Toro','','Mowers','Residential','',/\btoro\b/],
  ['head1','STIHL Kombi head #1','small','trimmer','STIHL','','KombiSystem','Powerhead 01','kombi',/kombi.*(?:head|motor|engine)|\bkm ?\d+|^stihl kombi\b(?!.*(?:trim|hedg|cultiv|edge))/],
  ['head2','STIHL Kombi head #2','small','trimmer','STIHL','','KombiSystem','Powerhead 02','kombi',/kombi.*(?:head|motor|engine)|\bkm ?\d+|^stihl kombi\b(?!.*(?:trim|hedg|cultiv|edge))/],
  ['hedge','Articulating hedge trimmer','hand','hedger','STIHL','','KombiSystem','Kombi attachment','',/articulat|kombi.*hedg|hedg.*kombi/],
  ['line','String trimmer attachment','hand','trimmer','STIHL','','KombiSystem','Kombi attachment','',/kombi.*(?:string|line|trimm)|(?:string|line|trimm).*(?:kombi|attachment)/],
  ['cult','Cultivator','hand','tools','STIHL','','KombiSystem','Kombi attachment','',/cultivat/],
  ['edge','Edger','hand','trimmer','STIHL','','KombiSystem','Kombi attachment','',/edger/],
  ['echoTrim','ECHO string trimmer','small','trimmer','ECHO','','Trimmers & blowers','Standalone trimmer','trimmer',/^(?!.*(?:hedge|kombi|attachment)).*(?:echo.*trimm|trimm.*echo|^string trimmer$)/],
  ['echoBlow','ECHO handheld blower','small','blower','ECHO','','Trimmers & blowers','Handheld','echo',/hand ?(?:held )?blower|echo.*blower|blower.*echo/],
  ['br1','STIHL BR 600 #1','small','blower','STIHL','BR 600','Trimmers & blowers','Backpack blower 01','backpack',/br ?600|back ?pack blower/],
  ['br2','STIHL BR 600 #2','small','blower','STIHL','BR 600','Trimmers & blowers','Backpack blower 02','backpack',/br ?600|back ?pack blower/],
  ['maint1','Maintenance box #1','hand','tools','','','Tool boxes','Hand tools 01','',/maint.*box|box.*maint/],
  ['maint2','Maintenance box #2','hand','tools','','','Tool boxes','Hand tools 02','',/maint.*box|box.*maint/],
  ['hard','Hardscape box','hand','tools','','','Tool boxes','Hardscape tools','',/hardscap.*box|box.*hardscap/],
  ...[8,12,14].map(n=>['ladder'+n,n+' ft ladder','hand','ladder','','','Ladders',n+' feet','',new RegExp('\\b'+n+'\\b.*ladder|ladder.*\\b'+n+'\\b')]),
  ['saw','STIHL chainsaw','small','saw','STIHL','','Cutting tools','Chainsaw','saw',/chain ?saw/],
  ['hedger','Handheld hedge trimmer','small','hedger','','','Cutting tools','Standalone hedger','hedger',/^(?!.*(?:articul|kombi|attach)).*(?:hedger|hedge trimm)/],
  ...[1,2,3,4].map(n=>['barrow'+n,'Wheelbarrow #'+n,'hand','barrow','','','Wheelbarrows','Unit 0'+n,'barrow',/wheel ?barrow/]),
  ['circular','Circular saw','hand','tools','','','Shop & site tools','Skil saw','',/circular|skill? saw/],
  ['recip','Reciprocating saw','hand','tools','','','Shop & site tools','Sawzall','',/sawz|reciproc/],
  ['drill','Drill','hand','drill','','','Shop & site tools','Drill / driver','',/^(?!.*impact).*drill/],
  ['impact','Impact driver','hand','drill','','','Shop & site tools','Impact drill','',/impact/],
  ['grinder','Milwaukee M18 grinder','battery','grinder','Milwaukee','2880-20','Shop & site tools','M18 · 2880-20','',/grinder|2880 20/]
].map(([key,name,cat,icon,make,model,group,use,pic,match])=>({key,name,cat,icon,make,model,group,use,pic,match}));
const byKey=new Map(CATALOG.map(item=>[item.key,item]));
const unitFamily = key => key.replace(/^(head|br|maint|barrow)[1-4]$/,'$1');
const norm = s => String(s||'').toLowerCase().replace(/×/g,'x').replace(/[^a-z0-9]+/g,' ').trim();
function rosterItem(c){
  const {name,cat,icon,make,model,key}=c;
  const notes=({ranger:'Legacy repair flag. Check the truck and its service history.',chevy:'Verify the previous repair note and service history.',dump:'Confirm manufacturer, VIN and load rating.',utility:'Confirm VIN and load rating.',grinder:'Check the serial number against the M18 tool.'})[key]||'';
  const type=c.group==='KombiSystem'&&cat==='hand'?'attachment':c.group==='Shop & site tools'&&cat==='hand'?'electric':cat;
  const a=newAsset({id:'oc26-'+key,equipmentKey:key,name,cat:type,icon,make,model,notes,meter:null});
  if(cat==='small' && (icon==='blower'||key.startsWith('head')))a.tasks=a.tasks.filter(t=>!t.name.startsWith('Sharpen'));
  if(icon==='compactor')a.tasks=a.tasks.filter(t=>!t.name.startsWith('Blade'));
  a.tasks.forEach((t,i)=>t.id=a.id+'-task'+i);
  // A fresh catalog entry must always yield to a saved unit during a merge.
  a.updatedAt="";
  return a;
}
// Reuse older IDs, including sold/deleted records. Never recreate them on reload.
// Do not replace service schedules, photos, custom readings, locations or safety decisions.
function applyRoster(s) {
  if(s.rosterVersion>=ROSTER_VERSION)return false;
  const used=new Set(),allocations=new Map();
  const original=s.assets.slice();
  const aliases={'Dodge truck':'ram','Push mower':'honda'};
  for(const c of CATALOG){
    const family=unitFamily(c.key);
    if((allocations.get(family)||0)>0){allocations.set(family,allocations.get(family)-1);continue;}
    const free=original.filter(a=>!used.has(a.id));
    const exact=free.find(a=>a.id==='oc26-'+c.key||a.equipmentKey===c.key);
    const candidates=free.filter(a=>!a.equipmentKey && (norm(a.name)===norm(c.name)||
      (c.match.test(norm(a.name+' '+a.make+' '+a.model)) && (a.cat===c.cat || a.icon===c.icon || c.group==='KombiSystem' || c.group==='Shop & site tools'))));
    const a=exact||candidates.find(a=>norm(a.name)===norm(c.name))||candidates.find(a=>!a.del&&!a.retired)||candidates[0];
    if(!a){s.assets.push(rosterItem(c));continue;}
    used.add(a.id);
    allocations.set(family,(a.qty||1)-1);
    if(a.del||a.retired)continue;
    a.equipmentKey=c.key;
    if(!a.audited && aliases[a.name]===c.key && (!a.make||a.make===c.make) && (!a.model||a.model==='2500 or 3500?')){
      a.name=c.name; a.make=c.make; a.model=c.model;
      if(['Project / winter truck. Confirm model and VIN.','Make/model and count to verify.'].includes(a.notes))a.notes='';
    }
  }
  s.rosterVersion=ROSTER_VERSION;
  return true;
}
function blankState() {
  const s = {v:1,starter:true,updatedAt:now(),crew:['Shawn','Derek'],assets:[],orders:[],stock:[],materials:[],checks:[],logs:[]};
  applyRoster(s);
  s.orders.push(touch({id:'oc26-ranger-note',assetId:s.assets[0].id,title:'Legacy “needs repair” flag',detail:'Carried over from Notion. Inspect the Ranger and record what is actually wrong, or close this card.',safety:false,stage:'reported',by:'Notion import',at:now(),log:[]}));
  s.orders[0].updatedAt='';
  return s;
}

function newAsset(o) {
  const cat = o.cat || 'small';
  return touch(Object.assign({ id: uid(), name: '', cat, icon: 'generic', qty: 1, make: '', model: '', serial: '', location: 'Lockup', meter: null, audited: false, retired: false, notes: '', photo: null, tasks: tasksFor(cat, o.icon), at: now() }, o, { tasks: o.tasks || tasksFor(cat, o.icon) }));
}
const live = arr => arr.filter(x => !x.del);
const assetById = id => S.assets.find(a => a.id === id);
const meterUnit = a => METER[a.cat] === 'km' ? 'km' : METER[a.cat] === 'hours' ? 'h' : '';

/* ---------- service & status ---------- */
function taskState(a, t) {
  if (!t.lastDate && t.lastMeter == null) return { frac: 0, level: 'unknown', label: 'No service record', dueText: 'Set a baseline' };
  let best = null;
  const u = meterUnit(a);
  if (t.every.days && t.lastDate) { const left = t.every.days - dayDiff(t.lastDate, today()); const f = left / t.every.days; if (!best || f < best.frac) best = { frac: f, text: left < 0 ? Math.abs(left) + ' days overdue' : 'in ' + left + ' days' }; }
  const m = u === 'km' ? t.every.km : u === 'h' ? t.every.hours : null;
  if (m && t.lastMeter != null && a.meter != null) { const left = m - (a.meter - t.lastMeter); const f = left / m; if (!best || f < best.frac) best = { frac: f, text: left < 0 ? fmtN(-left) + ' ' + u + ' overdue' : 'in ' + fmtN(left) + ' ' + u }; }
  const incomplete = (t.every.days && !t.lastDate) || (m && (a.meter == null || t.lastMeter == null || t.lastMeter > a.meter));
  if (!best || (incomplete && best.frac > 0.1)) return { frac: 0, level: 'unknown', label: 'Check schedule', dueText: !best && !m && !t.every.days ? 'Set an interval' : 'Check service baseline' };
  const level = best.frac <= 0 ? 'over' : best.frac <= 0.1 ? 'soon' : 'ok';
  return { frac: Math.max(0, Math.min(1, best.frac)), level, label: level === 'over' ? 'Overdue' : level === 'soon' ? 'Due soon' : 'OK', dueText: best.text };
}
function openOrders(a) { return live(S.orders).filter(o => o.assetId === a.id && o.stage !== 'done'); }
function status(a) {
  if (a.retired) return 'retired';
  const oo = openOrders(a);
  if (oo.some(o => ['tagged', 'repair', 'testing'].includes(o.stage) || (o.stage === 'reported' && o.safety))) return 'down';
  if (oo.some(o => o.stage === 'approval')) return 'release';
  if (!a.audited) return 'unverified';
  if (oo.length || a.tasks.some(t => ['over', 'soon', 'unknown'].includes(taskState(a, t).level))) return 'due';
  return 'ready';
}
const STATUSNAME = { ready: 'Ready', due: 'Service due', down: 'Down', release: 'Awaiting release', unverified: 'Needs audit', retired: 'Retired' };
function nextTask(a) {
  let n = null;
  a.tasks.forEach(t => { const s = taskState(a, t); const rank = {over:0,soon:1,unknown:2,ok:3}; if (!n || rank[s.level]<rank[n.s.level] || (s.level===n.s.level && s.frac<n.s.frac)) n = { t, s }; });
  return n;
}

/* ---------- UI shell ---------- */
let VIEW = 'fleet', FILTER = null, WHO = null, WHO_AT = 0;
const NAV = [['fleet', 'Fleet'], ['board', 'Board'], ['checkin', 'Check-in'], ['stock', 'Stock'], ['materials', 'Materials'], ['setup', 'Audit & setup']];
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600); }
function go(v) { VIEW = v; FILTER = null; location.hash = v === 'fleet' ? '' : v; render(); window.scrollTo(0, 0); }
function render(auto) {
  if (!S) return;
  const ae = document.activeElement;
  if (auto === true && (!$('#sheet').hidden || (VIEW==='setup' && ['#newCrew','#pin1','#sTok','#sRepo'].some(id=>$(id) && $(id).value!==$(id).defaultValue)))) return renderSync();
  if (auto === true && ae && $('#main').contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return renderSync(); // someone is typing: leave the page alone
  const tv = location.hash === '#tv';
  document.body.classList.toggle('tv', tv);
  const openCount = live(S.orders).filter(o => o.stage !== 'done').length;
  $('#nav').innerHTML = NAV.map(([k, n]) => '<button data-go="' + k + '"' + (VIEW === k ? ' aria-current="page"' : '') + '>' + n + (k === 'board' && openCount ? '<span class="n">' + openCount + '</span>' : '') + '</button>').join('');
  renderSync();
  if (tv) return renderTV();
  const m = $('#main');
  m.innerHTML = VIEW === 'board' ? viewBoard() : VIEW === 'checkin' ? viewCheckin() : VIEW === 'stock' ? viewStock() : VIEW === 'materials' ? viewMaterials() : VIEW === 'setup' ? viewSetup() : viewFleet();
}

/* ---------- Fleet ---------- */
function summaryHTML() {
  const a = live(S.assets).filter(x => !x.retired), c = { ready: 0, due: 0, down: 0, release: 0, unverified: 0 };
  a.forEach(x => c[status(x)]++);
  return '<div class="summary">' + ['ready', 'due', 'down', 'release', 'unverified'].map(k => '<button class="s-' + k + '" data-filter="' + k + '" aria-pressed="' + (FILTER === k) + '"><b>' + c[k] + '</b><span>' + STATUSNAME[k] + '</span></button>').join('') + '</div>';
}
const REFERENCE_URLS={
  "utility": "https://www.lowes.com/pd/Carry-On-Trailer-6-ft-x-10-ft-Treated-Lumber-Utility-Trailer-with-Ramp-Gate/3034543",
  "line": "https://www.stihlusa.com/products/multi-task-tools/kombisystem-attachments/fslinetrm/?bvstate=pg%3A5%2Fct%3Ar",
  "hedge": "https://www.stihlshop.co.nz/stihl-hl-km-145-hedge-trimmer-attachment.html",
  "cult": "https://shop.stihl.ca/cdn/shop/files/bf-km_2048x1638_043d24b6-90fe-4fd3-a2fe-543642cee7c0.jpg?v=1742243060",
  "edge": "https://www.radmoretucker.co.uk/shop/garden-machinery/kombi-tool-systems/kombi-attachments/stihl-fcb-km-curved-lawn-edger-kombi-attachment-4180-740-5002/",
  "toro": "https://hillyridge.com/products/toro-21-high-wheel-push-mower-21311",
  "grinder": "https://www.toolsmix.cl/cdn/shop/files/1_86ce5fa9-073e-492a-8735-f648436f8617.jpg?v=1763135280&width=3840",
  "drill": "https://fastenersinc.net/product/milwaukee-2606-20-m18-compact-1-2-in-drill-driver",
  "impact": "https://toolforce.ie/milwaukee-m18-gen-4-fuel-impact-driver-body-only-m18fid3-0/",
  "circular": "https://www.toolnut.com/products/milwaukee-2833-20-m18-fuel-6-1-2-circular-saw",
  "recip": "https://www.northerntool.com/products/milwaukee-m18-18v-sawzall-reciprocating-saw-tool-only-model-2621-20-48444?srsltid=AfmBOoqd5IoEXl_tq4OZlgzbPmXng3aTnLxnl2yS-3DOw_ht8Vm6P4Tm",
  "maint": "https://www.homedepot.com/p/335978182",
  "hard": "https://adendorff.co.za/safeload-heavy-duty-plastic-toolbox-ttoolb700",
  "ladder": "https://www.totalsitesupplies.co.nz/products/industrial-tripod-ladders"
};
const equipment = a=>byKey.get(a.equipmentKey);
const groupOf = a=>equipment(a)?.group || CATNAME[a.cat] || 'Other';
const groups = [...new Set([...CATALOG.map(c=>c.group),...Object.values(CATNAME),'Other'])];
const PHOTO_FILES = new Set(['chevy','ranger','ram','dump','kombi','trimmer','echo','honda','saw','backpack','barrow','hedger']);
const referenceKey = a=>unitFamily(a.equipmentKey||'').replace(/^ladder[0-9]+$/,'ladder');
const reference = a=>!a.hideReference && !a.photo && equipment(a) && Object.hasOwn(REFERENCE_URLS,referenceKey(a));
const credit=a=>{
  if(!reference(a))return '';
  const url=REFERENCE_URLS[referenceKey(a)];
  return '<p class="note attribution">Reference image from <a rel="noreferrer noopener" target="_blank" href="'+esc(url)+'">'+esc(new URL(url).hostname.replace(/^www\./,''))+'</a>. Exact appearance may differ.</p>';
};
const stockPic = a=>{const p=equipment(a)?.pic; return p && PHOTO_FILES.has(p) && !a.hideReference ? 'fleet/'+p+'.webp' : reference(a)?'fleet/ref-'+referenceKey(a)+'.webp':'';};
const photoSrc = a=>a.photo && PHOTO[a.photo] || stockPic(a);
const shared = a=>!reference(a) && !!stockPic(a) && !a.photo && unitFamily(a.equipmentKey)!==a.equipmentKey;
const needsPic=a=>!photoSrc(a) || shared(a) || reference(a);
const picture=a=>photoSrc(a)?`<img loading="lazy" decoding="async" src="${photoSrc(a)}" class="${reference(a)?'refPic':equipment(a)?.pic||''}" alt="${reference(a)?'Reference image':''}">`:icon(a.icon||'generic');
const camera='<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></svg>';
function tileHTML(a) {
  const st=status(a), nt=nextTask(a), oo=openOrders(a), u=meterUnit(a);
  const meter=u && a.meter!=null && (a.audited||a.meter>0)?fmtN(a.meter)+' '+u:'';
  const sub=[a.model&&a.model!==equipment(a)?.model?[a.make,a.model].filter(Boolean).join(' '):equipment(a)?.use||[a.make,a.model].filter(Boolean).join(' ')||CATNAME[a.cat],meter||((a.location!=='Lockup')?a.location:'')].filter(Boolean).join(' · ');
  const focus=oo.find(o=>o.safety)||oo[0];
  const action=focus?focus.title:a.audited&&nt?nt.t.name+' · '+nt.s.dueText:'';
  return `<div class="unit"><button class="tile s-${st}${a.retired?' dim':''}" data-asset="${a.id}">
   <div class="pic${photoSrc(a)?' shot':''}">${picture(a)}${a.qty>1?'<span class="qty">×'+a.qty+'</span>':''}
   ${oo.length?'<span class="wo">'+oo.length+' open</span>':''}${reference(a)?'<span class="reference">Reference</span>':shared(a)?'<span class="example">Shared photo</span>':''}</div>
   <div class="body"><div class="nm">${esc(a.name)}</div><div class="meta">${esc(sub)}</div>
   <span class="chip s-${st}"><i></i>${STATUSNAME[st]}</span>
   ${action?'<div class="nx"><span>'+esc(action)+'</span></div>':''}</div></button>
   <button class="lens" aria-label="Photos for ${esc(a.name)}" data-camera="${a.id}">${camera}${photoSrc(a)?'':'<span>Add photo</span>'}</button></div>`;
}
let search='',category='',compact=false;
function viewFleet() {
  const active=live(S.assets).filter(a=>!a.retired);
  const flagged=active.filter(a=>['down','release'].includes(status(a))).length;
  const opened=live(S.orders).filter(o=>o.stage!=='done').length;
  const low=live(S.stock).filter(i=>i.min!=null&&i.onHand<=i.min).length;
  const road=active.filter(a=>['vehicle','trailer'].includes(a.cat));
  const units=active.reduce((n,a)=>n+(a.qty||1),0);
  const options=[['','All equipment'],['missing','Needs a photo'],...groups.filter(n=>active.some(a=>groupOf(a)===n)).map(n=>['group:'+n,n]),...CATS.filter(([k,n])=>!active.every(a=>a.cat!==k||groupOf(a)===n))];
  return `<div class="fleetHero">
    <img src="fleet/fleet.webp" alt="Outside Concepts trucks and dump trailer" fetchpriority="high">
    <div class="fleetHead"><div><p class="kicker">OUTSIDE CONCEPTS &nbsp; / &nbsp; ${units} UNITS</p><h1>Fleet & equipment</h1></div>
    <div class="fleetActions"><button class="btn pri" data-act="addAsset">+ Add equipment</button><button class="btn ghost" data-act="walk">${camera} Photos</button><button class="btn ghost tvb" data-act="tv">TV view</button></div></div></div>
    <div class="brief"><button data-go="checkin">${uicon('check')}<span><b>${checkedToday().length} / ${road.length}</b> checked today</span></button>
    <button data-go="board">${uicon('alert')}<span><b>${opened}</b> open order${opened===1?'':'s'}${flagged?' · '+flagged+' held':''}</span></button>
    <button data-go="stock">${uicon('box')}<span><b>${low}</b> to restock</span></button></div>
    ${summaryHTML()}
    <div class="tools"><input type="search" id="findAsset" aria-label="Search equipment" placeholder="Find a tool, truck or serial number" value="${esc(search)}">
    <select aria-label="Equipment type" id="category">${options.map(([v,n])=>`<option value="${v}" ${v===category?'selected':''}>${esc(n)}</option>`).join('')}</select>
    <button class="btn viewSwitch" data-act="layout" aria-label="${compact?'Show gallery':'Show list'}" title="${compact?'Show gallery':'Show list'}"><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" width="22" height="22" fill="none"><path d="${compact?'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z':'M3 5h3m3 0h12M3 12h3m3 0h12M3 19h3m3 0h12'}"/></svg></button>
    <button class="btn" data-act="report">Report issue</button></div><div id="results">${fleetResults()}</div>`;
}
function fleetResults(){
  const rank=['down','release','due','unverified','ready','retired'];
  const all=live(S.assets).filter(a=>(!a.retired||FILTER==='retired')&&(!FILTER||status(a)===FILTER)&&
   (!category||category===a.cat||category==='group:'+groupOf(a)||category==='missing'&&needsPic(a))&&
   norm([a.name,a.serial,a.location,a.make,a.model,groupOf(a),equipment(a)?.use].join(' ')).includes(norm(search)))
   .sort((x,y)=>rank.indexOf(status(x))-rank.indexOf(status(y))||CATALOG.indexOf(equipment(x))-CATALOG.indexOf(equipment(y))||x.name.localeCompare(y.name,'en',{numeric:true}));
  let h=FILTER||category||search?`<div class="row filtered" role="status">${FILTER?STATUSNAME[FILTER]+' · ':''}${all.length} matching <button class="btn sm ghost" data-act="clear">Clear filters</button></div>`:'';
  for(const n of groups){
    const list=all.filter(a=>groupOf(a)===n);if(!list.length)continue;
    const units=list.reduce((s,a)=>s+(a.qty||1),0);
    h+=`<h2>${esc(n)} <small>${units}</small></h2><div class="tiles ${compact?'lineup':'gallery'}">${list.map(tileHTML).join('')}</div>`;
  }
  if(!all.length)h+='<div class="empty">No equipment matches this view.</div>';
  if(live(S.assets).some(a=>a.retired)&&FILTER!=='retired')h+='<button class="btn ghost" data-filter="retired">View retired equipment</button>';
  return h;
}
function relatedTools(a){
  if(groupOf(a)!=='KombiSystem')return '';
  const other=live(S.assets).filter(b=>!b.retired&&groupOf(b)==='KombiSystem'&&b.id!==a.id);
  return `<div class="box"><h4>Other Kombi equipment</h4>${other.map(b=>`<button class="related" data-asset="${b.id}">${picture(b)}<b>${esc(b.name)}</b><span class="chip s-${status(b)}">${STATUSNAME[status(b)]}</span></button>`).join('')}</div>`;
}
function detailPhoto(a){
  return `<button class="detailPhoto" data-camera="${a.id}">${picture(a)}<span>${camera} ${reference(a)?'Reference · Add own':shared(a)?'Shared photo · Add own':photoSrc(a)?'View or change':'Add photo'}</span></button>`;
}
function walkPhotos(){
  const all=live(S.assets).filter(a=>!a.retired);
  const todo=all.filter(needsPic);
  sheet(`<h1>Equipment photos</h1><p class="lede">${all.length-todo.length} of ${all.length} records have individual photos. Take a picture or use one from your device.</p>
    ${todo.length?`<button class="btn pri" data-walk="${todo[0].id}">${camera} Start with ${esc(todo[0].name)}</button>`:''}
    ${[todo,all.filter(a=>!needsPic(a))].map((list,i)=>list.length?`<h2>${i?'Individual photos':'Needs an individual photo'} <small>${list.length}</small></h2>${list.map(a=>`<button class="related" data-walk="${a.id}">${picture(a)}<b>${esc(a.name)}</b><span>${reference(a)?'Reference':shared(a)?'Shared':photoSrc(a)?'View':'Add'}</span></button>`).join('')}`:'').join('')}`);
}
function nextPhoto(a){
  const list=live(S.assets).filter(x=>!x.retired),pos=list.indexOf(a);
  const next=[...list.slice(pos+1),...list.slice(0,pos)].find(needsPic);
  if(next)photoSheet(next.id,true);else walkPhotos();
}
function photoSheet(id,walk=false){
  const a=assetById(id);if(!a||a.del)return;
  sheet(`<h1>${esc(a.name)}</h1><p class="lede">${esc(groupOf(a))} · ${esc(a.location||'Location unknown')}</p>
  <div class="photoStage">${picture(a)}</div>${credit(a)}
  <p class="note">${reference(a)?'Example only. Add your own photo for this unit.':shared(a)?'This group photo is shared. Add an individual shot with the unit number visible.':a.photo?'Your saved photo':photoSrc(a)?'Outside Concepts fleet photo':'Include the tool and its identifying label.'}</p>
  <div class="row photoBtns"><button class="btn pri" data-choose="shotCam">${camera} Take photo</button><button class="btn" data-choose="shotFile">Choose photo</button></div>
  <input hidden type="file" accept="image/*" capture="environment" id="shotCam"><input hidden type="file" accept="image/*" id="shotFile">
  <div id="saveShot" hidden><button class="btn pri" id="recordShot">Save photo${walk?' & continue':''}</button></div>
  <div class="row photoBtns">${walk?'<button class="btn" data-act="walk">All photos</button><button class="btn" data-skip="'+id+'">Skip</button>':'<button class="btn" data-asset="'+id+'">Equipment details</button>'}
  ${a.photo||stockPic(a)||a.hideReference?'<button class="btn ghost" data-resetphoto="'+id+'">'+(a.photo?'Remove my photo':a.hideReference?'Show original':'Hide image')+'</button>':''}</div>`);
  let chosen;
  const stage=$('.photoStage'),saveBtn=$('#recordShot');
  for(const el of [$('#shotCam'),$('#shotFile')])el.onchange=async()=>{
    const file=el.files[0];if(!file)return;
    chosen=file;saveBtn.disabled=true;const url=URL.createObjectURL(file);
    try{
      const img=new Image();img.src=url;await img.decode();
      if(chosen!==file || !stage.isConnected)return;
      stage.replaceChildren(img);$('#saveShot').hidden=false;saveBtn.disabled=false;
    }catch{if(chosen===file){chosen=null;saveBtn.disabled=true;toast('Use a readable image file.');}}
    finally{URL.revokeObjectURL(url);}
  };
  saveBtn.onclick=async()=>{
    if(!chosen||changedElsewhere||saveBtn.disabled)return;
    saveBtn.disabled=true;
    try{
      const photo=await savePhoto(chosen);
      if(!saveBtn.isConnected||changedElsewhere||a!==assetById(id))return;
      a.photo=photo;touch(a);log(id,'Photo updated');save('Photo saved');
      if(walk)nextPhoto(a);else assetSheet(id);
    }catch{toast('Could not save this photo. Try a smaller image.');saveBtn.disabled=false;}
  };
}

document.addEventListener('input',e=>{
  if(e.target.id!=='findAsset' && e.target.id!=='category') return;
  search = $('#findAsset').value; category = $('#category').value;
  $('#results').innerHTML=fleetResults();
});
function checkedToday(){
  const map=new Map();
  live(S.checks).forEach(c=>{
    const a=assetById(c.assetId);
    if (a && !a.del && !a.retired && ['vehicle','trailer'].includes(a.cat) && dayOf(c.at)===today() && (!map.has(c.assetId)||map.get(c.assetId).at<=c.at)) map.set(c.assetId,c);
  });
  return [...map.values()];
}

/* ---------- Board ---------- */
function serviceCards() {
  const out = [];
  live(S.assets).forEach(a => { if (a.retired || !a.audited) return; a.tasks.forEach(t => { const s = taskState(a, t); if (['over', 'soon', 'unknown'].includes(s.level)) out.push({ a, t, s }); }); });
  return out.sort((x, y) => (x.s.level === 'over' ? 0 : x.s.level === 'soon' ? 1 : 2) - (y.s.level === 'over' ? 0 : y.s.level === 'soon' ? 1 : 2));
}
function orderCard(o) {
  const a = assetById(o.assetId) || { name: '(removed)', icon: 'generic' };
  const age = Math.floor((Date.now() - new Date(o.at)) / 864e5);
  const cls = o.stage === 'done' ? 's-ready' : o.safety || ['tagged', 'repair'].includes(o.stage) ? 's-down' : o.stage === 'approval' ? 's-release' : o.stage === 'testing' ? 's-due' : 's-unverified';
  return '<button class="card ' + cls + (age >= 7 && o.stage !== 'done' ? ' old' : '') + '" draggable="true" data-order="' + o.id + '"><span class="ic">' + picture(a) + '</span><span><b>' + esc(a.name) + '</b><span class="t">' + (o.safety ? '<span class="sf">UNSAFE</span>' : '') + esc(o.title) + '</span><span class="m">' + (o.stage === 'done' ? 'Released ' + fmtDate(o.doneAt) : esc(o.by || '') + ' · ' + (age ? age + ' day' + (age === 1 ? '' : 's') + ' open' : 'today')) + '</span></span></button>';
}
function viewBoard() {
  let h = '<div class="row"><div><h1>Operations board</h1><p class="lede">What’s happening with every asset. Drag a card to move it, or tap it to update. Release requires Derek’s PIN on this device.</p></div><div class="sp"></div><button class="btn warn" data-act="report">Report a problem</button><button class="btn ghost" data-act="tv">TV view</button></div>';
  h += boardHTML();
  return h;
}
function boardHTML() {
  const orders = live(S.orders);
  const cutoff = Date.now() - 14 * 864e5;
  return '<div class="board">' + STAGES.map(([k, n, cls, hint]) => {
    let cards;
    if (k === 'service') cards = serviceCards().map(({ a, t, s }) => '<button class="card ' + (s.level === 'over' ? 's-down' : 's-due') + '" draggable="true" data-svc="' + a.id + '|' + t.id + '"><span class="ic">' + picture(a) + '</span><span><b>' + esc(a.name) + '</b><span class="t">' + esc(t.name) + '</span><span class="m">' + esc(s.label + ' · ' + s.dueText) + '</span></span></button>');
    else cards = orders.filter(o => o.stage === k && (k !== 'done' || new Date(o.doneAt || o.updatedAt) > cutoff)).sort((x, y) => (y.safety - x.safety) || x.at.localeCompare(y.at)).map(orderCard);
    return '<section class="col ' + cls + '" data-col="' + k + '"><h3>' + n + '<span class="ct">' + cards.length + '</span></h3><div class="hint">' + hint + '</div>' + cards.join('') + '</section>';
  }).join('') + '</div>';
}

/* ---------- Check-in ---------- */
function whoHTML() {
  return '<div class="who" role="group" aria-label="Who are you">' + S.crew.map(n => '<button data-who="' + esc(n) + '" aria-pressed="' + (WHO === n) + '">' + esc(n) + '</button>').join('') + '</div>';
}
function viewCheckin() {
  if (WHO && Date.now() - WHO_AT > 15 * 6e4) WHO = null;
  let h = '<h1>Crew check-in</h1><p class="lede">Tap your name, then what you’re doing. Takes 20 seconds.</p>' + whoHTML();
  h += '<div class="big"><button class="red" data-act="report">' + uicon('alert') + 'Report a problem<span>Broken, leaking, unsafe or missing</span></button><button data-act="truckcheck">' + uicon('check') + 'Truck & trailer check<span>Before you roll out</span></button><button data-act="meter">' + uicon('gauge') + 'Log hours / km<span>Keep service schedules right</span></button><button data-act="took">' + uicon('box') + 'Took from stock<span>Line, oil, filters, parts</span></button></div>';
  const todays = checkedToday();
  const vehicles = live(S.assets).filter(a => ['vehicle', 'trailer'].includes(a.cat) && !a.retired);
  if (vehicles.length) {
    h += '<h2>Today’s truck checks <small>' + todays.length + ' of ' + vehicles.length + '</small></h2><div class="tiles">' + vehicles.map(a => { const c = todays.find(x => x.assetId === a.id); const held = ['down','release'].includes(status(a)); return '<button class="tile ' + (held ? 's-down' : c ? (c.ok ? 's-ready' : 's-down') : 's-unverified') + '" data-act="truckcheck" data-id="' + a.id + '" style="min-height:0"><div class="pic">' + picture(a) + '</div><div class="body"><div class="nm">' + esc(a.name) + '</div><span class="chip ' + (held ? 's-down' : c ? (c.ok ? 's-ready' : 's-down') : 's-unverified') + '"><i></i>' + (held ? 'Hold · do not use' : c ? (c.ok ? 'Checked by ' + esc(c.by) : 'Issue found · ' + esc(c.by)) : 'Not checked yet') + '</span></div></button>'; }).join('') + '</div>';
  }
  return h;
}
function needWho() { if (!WHO || Date.now()-WHO_AT>900000 || !S.crew.includes(WHO)) { toast('Tap your name first'); if (VIEW !== 'checkin') { sheetClose(); go('checkin'); } return false; } WHO_AT = Date.now(); return true; }

/* ---------- Stock ---------- */
function viewStock() {
  const items = live(S.stock).sort((a, b) => (a.cat || '').localeCompare(b.cat || '') || a.name.localeCompare(b.name));
  const low = items.filter(i => i.min != null && i.onHand <= i.min);
  let h = '<div class="row"><div><h1>Lockup stock</h1><p class="lede">Tap − when you take something, + when it comes in. Orange is at or below the minimum.</p></div><div class="sp"></div><button class="btn" data-act="addStock">+ Add item</button>' + (low.length ? '<button class="btn pri" data-act="shopping">Shopping list (' + low.length + ')</button>' : '') + '</div>';
  if (!items.length) return h + '<div class="empty">No stock items yet. Add what you keep in the lockup: trimmer line, bar oil, 2-stroke mix, filters, plugs, blades, fittings.</div>';
  h += '<table><thead><tr><th>Item</th><th>Category</th><th>Bin</th><th class="n">Min</th><th>Level</th><th class="n">On hand</th></tr></thead><tbody>';
  items.forEach(i => {
    const out = i.onHand <= 0, lo = i.min != null && i.onHand <= i.min, pct = i.min ? Math.min(100, i.onHand / (i.min * 2) * 100) : 100;
    h += '<tr class="' + (out ? 'out' : lo ? 'low' : '') + '"><td><button class="btn sm ghost" data-stock="' + i.id + '" style="font-weight:700">' + esc(i.name) + '</button></td><td>' + esc(i.cat || '') + '</td><td>' + esc(i.bin || '') + '</td><td class="n">' + (i.min ?? '—') + ' ' + esc(i.unit || '') + '</td><td><div class="bar lvl ' + (out ? 's-down' : lo ? 's-due' : 's-ready') + '"><i style="width:' + pct + '%"></i></div></td><td class="n"><span class="step"><button data-take="' + i.id + '" aria-label="Took one">−</button><b>' + fmtN(i.onHand) + '</b><button data-add="' + i.id + '" aria-label="Added one">+</button></span></td></tr>';
  });
  return h + '</tbody></table>';
}

/* ---------- Materials on hand ---------- */
let MATLOC = null, MATUSED = false;
function viewMaterials() {
  const all = live(S.materials);
  const onHand = all.filter(m => m.qty > 0);
  const locs = [...new Set(onHand.map(m => m.location || 'Unassigned'))].sort();
  const list = (MATUSED ? all.filter(m => !(m.qty > 0)) : onHand).filter(m => !MATLOC || (m.location || 'Unassigned') === MATLOC).sort((a, b) => (a.cat || '').localeCompare(b.cat || '') || a.name.localeCompare(b.name));
  const value = onHand.reduce((s, m) => s + (m.cost ? m.cost * m.qty : 0), 0);
  const reserved = onHand.filter(m => m.reservedFor).length;
  let h = '<div class="row"><div><h1>Materials on hand</h1><p class="lede">Leftover and stored project materials — block, pavers, stakes, edging, aggregate, fabric. Check here before you buy.</p></div><div class="sp"></div><button class="btn pri" data-act="addMat">+ Add material</button></div>';
  h += '<div class="summary" style="grid-template-columns:repeat(3,minmax(0,1fr))"><button class="s-ready" data-matloc=""><b>' + onHand.length + '</b><span>Items stored</span></button><button class="s-due" disabled><b>' + (value ? '$' + Math.round(value).toLocaleString('en-CA') : '—') + '</b><span>Stored value (where cost known)</span></button><button class="s-release" disabled><b>' + reserved + '</b><span>Reserved for a job</span></button></div>';
  h += '<div class="opts" style="margin:12px 0">' + ['All locations'].concat(locs).map(l => { const v = l === 'All locations' ? '' : l; return '<button data-matloc="' + esc(v) + '" aria-pressed="' + ((MATLOC || '') === v && !MATUSED) + '">' + esc(l) + '</button>'; }).join('') + '<button data-act="matUsed" aria-pressed="' + MATUSED + '">Used up</button></div>';
  if (!list.length) return h + '<div class="empty">' + (MATUSED ? 'Nothing used up yet.' : 'No materials stored yet. Add leftovers when a job wraps: Allan Block, caps, pavers, stakes, edging, gravel, fabric.') + '</div>';
  const groups = Object.create(null);
  list.forEach(m => (groups[m.cat || 'Other'] = groups[m.cat || 'Other'] || []).push(m));
  Object.keys(groups).forEach(g => {
    h += '<h2>' + esc(g) + ' <small>' + groups[g].length + '</small></h2><div class="tiles">' + groups[g].map(m => {
      const pic = m.photo && PHOTO[m.photo] ? '<img src="' + PHOTO[m.photo] + '" alt="">' : icon(matIcon(m));
      const st = !(m.qty > 0) ? 's-retired' : m.reservedFor ? 's-release' : m.condition === 'Damaged' ? 's-due' : 's-ready';
      return '<button class="tile ' + st + '" data-mat="' + m.id + '" style="min-height:0"><div class="band"></div><div class="pic" style="height:100px">' + pic + '<span class="qty">' + fmtQ(m.qty) + ' ' + esc(m.unit || '') + '</span></div><div class="body"><div class="nm">' + esc(m.name) + '</div><div class="meta">' + esc([m.colour, m.condition].filter(Boolean).join(' · ')) + '</div><div class="row" style="gap:6px"><span class="chip">' + esc(m.location || 'Unassigned') + '</span>' + (m.reservedFor ? '<span class="chip s-release">For ' + esc(m.reservedFor) + '</span>' : '') + '</div>' + (m.fromJob ? '<div class="nx"><span>Left from ' + esc(m.fromJob) + '</span></div>' : '') + '</div></button>';
    }).join('') + '</div>';
  });
  return h;
}
const fmtQ = n => n == null ? '0' : (Math.round(n * 1000) / 1000).toLocaleString('en-CA');
function matSheet(id) {
  const m = id ? S.materials.find(x => x.id === id) : { name: '', cat: 'Wall block', unit: 'each', qty: 1, location: 'Yard', fromJob: '', reservedFor: '', condition: 'Good', colour: '', cost: null, notes: '' };
  const locs = [...new Set(['Lockup', 'Yard', 'Trailer', 'Client site'].concat(live(S.materials).map(x => x.location).filter(Boolean)))];
  let h = '<h1>' + (id ? esc(m.name) : 'Add material') + '</h1>';
  if (id) {
    h += '<div class="row"><span class="chip">' + fmtQ(m.qty) + ' ' + esc(m.unit) + ' on hand</span><span class="chip">' + esc(m.location || 'Unassigned') + '</span>' + (m.reservedFor ? '<span class="chip s-release">Reserved: ' + esc(m.reservedFor) + '</span>' : '') + '</div>';
    if (m.photo && PHOTO[m.photo]) h += '<img src="' + PHOTO[m.photo] + '" alt="" style="width:100%;max-height:240px;object-fit:cover;border-radius:12px;margin-top:10px">';
    h += '<div class="box"><h4>Use on a job</h4><div class="grid2"><div><label for="uQty">How many (' + esc(m.unit) + ')</label><input id="uQty" inputmode="decimal" value="' + fmtQ(m.qty) + '"></div><div><label for="uJob">Which job / client</label><input id="uJob" placeholder="e.g. Smith patio"></div></div><button class="btn pri" data-usemat="' + m.id + '" style="margin-top:10px">Take it</button></div>';
    const hist = S.logs.filter(l => l.matId === m.id).slice(-12).reverse();
    if (hist.length) h += '<div class="box"><h4>History</h4>' + hist.map(l => '<div class="log">' + fmtDate(l.at) + ' · <b>' + esc(l.by || '') + '</b> ' + esc(l.text) + '</div>').join('') + '</div>';
    h += '<h2>Details</h2>';
  }
  h += '<form id="matForm" data-id="' + (id || '') + '"><label for="mName">Material</label><input id="mName" name="name" required value="' + esc(m.name) + '" placeholder="e.g. Allan Block Classic, Pewter"><div class="grid2"><div><label for="mCat">Type</label><select id="mCat" name="cat">' + MAT_CATS.map(c => '<option' + (c[0] === m.cat ? ' selected' : '') + '>' + c[0] + '</option>').join('') + '</select></div><div><label for="mColour">Colour / size</label><input id="mColour" name="colour" value="' + esc(m.colour) + '"></div><div><label for="mQty">Quantity</label><input id="mQty" name="qty" inputmode="decimal" value="' + fmtQ(m.qty) + '"></div><div><label for="mUnit">Unit</label><select id="mUnit" name="unit">' + MAT_UNITS.map(u => '<option' + (u === m.unit ? ' selected' : '') + '>' + u + '</option>').join('') + '</select></div><div><label for="mLoc">Where it is</label><input id="mLoc" name="location" list="locList" value="' + esc(m.location) + '"><datalist id="locList">' + locs.map(l => '<option value="' + esc(l) + '">').join('') + '</datalist></div><div><label for="mCond">Condition</label><select id="mCond" name="condition">' + MAT_COND.map(c => '<option' + (c === m.condition ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></div><div><label for="mFrom">Left over from (job)</label><input id="mFrom" name="fromJob" value="' + esc(m.fromJob) + '"></div><div><label for="mRes">Reserved for (optional)</label><input id="mRes" name="reservedFor" value="' + esc(m.reservedFor) + '"></div><div><label for="mCost">Cost per unit $ (optional)</label><input id="mCost" name="cost" inputmode="decimal" value="' + (m.cost ?? '') + '"></div></div><label for="mPhoto">Photo</label><input id="mPhoto" type="file" accept="image/*" capture="environment"><label for="mNotes">Notes</label><textarea id="mNotes" name="notes">' + esc(m.notes) + '</textarea><div class="row" style="margin-top:16px"><button class="btn pri" type="submit">Save</button><button class="btn ghost" type="button" data-act="close">Cancel</button>' + (id ? '<span class="sp"></span><button class="btn ghost" type="button" data-delmat="' + id + '">Delete</button>' : '') + '</div></form>';
  sheet(h);
}
async function submitMat(form) {
  const id = form.dataset.id, fd = new FormData(form);
  const m = id ? structuredClone(S.materials.find(x => x.id === id)) : { id: uid(), at: now(), by: WHO || '' };
  if(num(fd.get('qty'))==null||invalid(fd.get('cost'))||!fd.get('name').trim())return toast('Check material name, quantity and cost');
  const before = m.qty;
  m.name = fd.get('name').trim() || 'Material'; m.cat = fd.get('cat'); m.colour = fd.get('colour').trim(); m.qty = Math.max(0, num(fd.get('qty')) ?? 0); m.unit = fd.get('unit');
  m.location = fd.get('location').trim(); m.condition = fd.get('condition'); m.fromJob = fd.get('fromJob').trim(); m.reservedFor = fd.get('reservedFor').trim(); m.cost = num(fd.get('cost')); m.notes = fd.get('notes').trim();
  const file = form.querySelector('#mPhoto').files[0]; if (file) m.photo = await savePhoto(file);
  touch(m); if (!id) S.materials.push(m); else S.materials[S.materials.findIndex(x=>x.id===id)]=m;
  S.logs.push({ id: uid(), matId: m.id, text: id ? (before !== m.qty ? 'count changed ' + fmtQ(before) + ' → ' + fmtQ(m.qty) + ' ' + m.unit : 'details updated') : 'stored ' + fmtQ(m.qty) + ' ' + m.unit + (m.fromJob ? ' left from ' + m.fromJob : ''), by: WHO || '', at: now(), updatedAt: now() });
  sheetClose(); save(id ? 'Saved' : 'Added ' + m.name);
}
function useMat(id) {
  const m = S.materials.find(x => x.id === id), q = num($('#uQty').value), job = $('#uJob').value.trim();
  if (!q || q <= 0) return toast('Enter how many');
  if (q > m.qty + 1e-9) return toast('Only ' + fmtQ(m.qty) + ' ' + m.unit + ' on hand');
  if(m.reservedFor && job.toLowerCase()!==m.reservedFor.toLowerCase() && !confirm('Reserved for '+m.reservedFor+'. Use it elsewhere?'))return;
  if(q<.001)return toast('Minimum quantity is 0.001');
  m.qty = Math.round((m.qty - q) * 1000) / 1000; if (m.qty <= 0) { m.qty = 0; m.usedUpAt = now(); }
  if (m.reservedFor && job && job.toLowerCase() === m.reservedFor.toLowerCase() && m.qty === 0) m.reservedFor = '';
  touch(m); S.logs.push({ id: uid(), matId: m.id, text: 'took ' + fmtQ(q) + ' ' + m.unit + (job ? ' for ' + job : ''), by: WHO || '', at: now(), updatedAt: now() });
  sheetClose(); save('Took ' + fmtQ(q) + ' ' + m.unit + ' ' + m.name + (m.qty === 0 ? ' — used up' : ''));
}

/* ---------- Setup ---------- */
function viewSetup() {
  const need = live(S.assets).filter(a => !a.audited && !a.retired);
  let h = '<h1>Audit & setup</h1><p class="lede">Walk the lockup once and confirm every item. An item is “audited” once its details and last service are recorded.</p>';
  h += '<h2>Needs audit <small>' + need.length + '</small></h2>' + (need.length ? '<div class="tiles">' + need.map(tileHTML).join('') + '</div>' : '<p class="note">Everything has been audited.</p>');
  h += '<h2>Quick add <small>tap to add, then fill in make, model and hours</small></h2><div class="pick">' + QUICK.map((q, i) => '<button data-quick="' + i + '">' + icon(q[2]) + esc(q[0]) + (q[3] > 1 ? ' (group)' : '') + '</button>').join('') + '<button data-act="addAsset">' + icon('generic') + 'Something else</button></div>';
  h += '<h2>Crew</h2><div class="box"><p class="note">Names shown on the check-in screen.</p><div class="row" style="margin-top:8px">' + S.crew.map((n, i) => '<span class="chip">' + esc(n) + ' <button class="btn sm ghost" data-delcrew="' + i + '" aria-label="Remove ' + esc(n) + '">✕</button></span>').join('') + '<input id="newCrew" placeholder="Add a name" style="max-width:200px"><button class="btn sm" data-act="addCrew">Add</button></div></div>';
  h += '<h2>Derek’s release PIN</h2><div class="box"><p class="note">Device PIN for return to service. Set it privately before handing the device to crew.' + (L.pinHash ? ' A PIN is set.' : ' <b>Release locked.</b> Derek must set the PIN here before the first release.') + '</p><div class="row" style="margin-top:8px"><input id="pin1" type="password" inputmode="numeric" maxlength="8" placeholder="New PIN (4–8 digits)" style="max-width:220px"><button class="btn sm" data-act="setPin">Save PIN</button></div></div>';
  h += '<h2>Sync & backup</h2><div class="box">' + syncSetupHTML() + '</div>';
  h += '<div class="box"><h4>Backup file</h4><p class="note">Includes records and photos. Keep the file private. PIN and connection settings stay on this device.</p><div class="row" style="margin-top:8px"><button class="btn sm" data-act="export">Download backup</button><label class="btn sm" style="margin:0;color:inherit">Restore from file<input type="file" accept="application/json" id="importFile" class="sr"></label></div></div>';
  h += '<p class="note" style="margin-top:20px">OC Lockup · works offline · saved on this device ' + (navigator.storage && navigator.storage.persist ? '' : '') + '· version ' + APPV + '</p>';
  return h;
}

/* ---------- sheets ---------- */
let returnFocus;
function sheet(html) { if($('#sheet').hidden) returnFocus=document.activeElement; $('#main').inert=$('#top').inert=true; const s = $('#sheet'); s.innerHTML = '<div class="pane" tabindex="-1" role="dialog" aria-modal="true"><button class="x" data-act="close" aria-label="Close">×</button>' + html + '</div>'; s.hidden = false; s.querySelector('.pane').setAttribute('aria-label',s.querySelector('h1')?.textContent||'Details'); s.querySelector('.pane').focus();s.querySelector('.pane').scrollTop=0; }
function sheetClose() { $('#main').inert=$('#top').inert=false;returnFocus?.focus({preventScroll:true}); $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }

function assetSheet(id) {
  const a = assetById(id); if (!a) return;
  const st = status(a), u = meterUnit(a);
  const pic = detailPhoto(a)+credit(a);
  let h = '<h1>' + esc(a.name) + (a.qty > 1 ? ' ×' + a.qty : '') + '</h1><div class="row"><span class="chip s-' + st + '"><i></i>' + STATUSNAME[st] + '</span><span class="note">' + esc(CATNAME[a.cat]) + (a.location ? ' · ' + esc(a.location) : '') + '</span></div>' + pic;
  h += '<div class="row" style="margin-top:12px"><button class="btn warn" data-act="report" data-id="' + a.id + '">Report a problem</button>' + (u ? '<button class="btn" data-act="meter" data-id="' + a.id + '">Log ' + (u === 'km' ? 'km' : 'hours') + '</button>' : '') + (['vehicle', 'trailer'].includes(a.cat) ? '<button class="btn" data-act="truckcheck" data-id="' + a.id + '">Truck check</button>' : '') + '<button class="btn ghost" data-act="editAsset" data-id="' + a.id + '">Edit / audit</button></div>';
  h += '<div class="box"><h4>Details</h4><div class="grid2"><div><label>Make / model</label>' + esc([a.make, a.model].filter(Boolean).join(' ') || '—') + '</div><div><label>Serial / VIN</label>' + esc(a.serial || '—') + '</div>' + (u ? '<div><label>Current ' + (u === 'km' ? 'odometer' : 'hours') + '</label>' + fmtN(a.meter) + ' ' + u + '</div>' : '') + '<div><label>Audited</label>' + (a.audited ? 'Yes · ' + fmtDate(a.auditedAt) : 'Not yet') + '</div></div>' + (a.notes ? '<label>Notes</label><p>' + esc(a.notes) + '</p>' : '') + '</div>';
  h += '<div class="box"><h4>Service schedule</h4>' + (a.tasks.length ? a.tasks.map(t => { const s = taskState(a, t); const lvl = s.level === 'over' ? 's-down' : s.level === 'soon' || s.level === 'unknown' ? 's-due' : 's-ready'; const ev = [t.every.hours && t.every.hours + ' h', t.every.km && fmtN(t.every.km) + ' km', t.every.days && t.every.days + ' days'].filter(Boolean).join(' or '); return '<div class="task ' + lvl + '"><div><b>' + esc(t.name) + '</b><br><small>Every ' + esc(ev || '—') + ' · last ' + (t.lastDate ? fmtDate(t.lastDate) + (t.lastMeter != null && u ? ' at ' + fmtN(t.lastMeter) + ' ' + u : '') : 'never recorded') + ' · ' + esc(s.dueText) + '</small></div><button class="btn sm" data-done="' + a.id + '|' + t.id + '">Mark done</button><div class="bar"><i style="width:' + Math.round((s.level === 'unknown' ? 0 : s.frac) * 100) + '%"></i></div></div>'; }).join('') : '<p class="note">No scheduled service.</p>') + '</div>';
  h += relatedTools(a);
  const hist = live(S.orders).filter(o => o.assetId === a.id).sort((x, y) => y.at.localeCompare(x.at));
  const logs = S.logs.filter(l => l.assetId === a.id).slice(-15).reverse();
  h += '<div class="box"><h4>Repairs & work orders</h4>' + (hist.length ? hist.map(o => '<div class="log"><b>' + esc(o.title) + '</b> · ' + STAGENAME[o.stage] + ' · ' + fmtDate(o.at) + ' <button class="btn sm ghost" data-order="' + o.id + '">Open</button></div>').join('') : '<p class="note">None.</p>') + '</div>';
  h += '<div class="box"><h4>History</h4>' + (logs.length ? logs.map(l => '<div class="log">' + fmtDate(l.at) + ' · <b>' + esc(l.by || '') + '</b> ' + esc(l.text) + '</div>').join('') : '<p class="note">Nothing logged yet.</p>') + '</div>';
  sheet(h);
}
function log(assetId, text, by) { S.logs.push({ id: uid(), assetId, text, by: by || WHO || '', at: now(), updatedAt: now() }); if (S.logs.length > 3000) S.logs.splice(0, S.logs.length - 3000); }

function editAssetSheet(id, preset) {
  const a = id ? structuredClone(assetById(id)) : newAsset(preset || {});
  const isNew = !id;
  
  const u = meterUnit(a);
  let h = '<h1>' + (isNew ? 'Add equipment' : 'Edit / audit') + '</h1><form id="assetForm" data-id="' + (isNew ? '' : a.id) + '">';
  h += '<label for="fName">Name</label><input id="fName" name="name" required value="' + esc(a.name) + '" placeholder="e.g. Stihl FS 91 trimmer #2">';
  h += '<label>Type</label><div class="opts" id="fCat">' + CATS.map(([k, n]) => '<button type="button" data-cat="' + k + '" aria-pressed="' + (a.cat === k) + '">' + n + '</button>').join('') + '</div>';
  h += '<details><summary>Fallback icon</summary><div class="pick" id="fIcon">' + ICON_LIST.map(([k, n]) => '<button type="button" data-icon="' + k + '" aria-pressed="' + (a.icon === k) + '">' + icon(k) + esc(n) + '</button>').join('') + '</div></details>';
  h += '<div class="grid3"><div><label for="fQty">Quantity</label><input id="fQty" name="qty" type="number" min="1" value="' + (a.qty || 1) + '"></div><div><label for="fMake">Make</label><input id="fMake" name="make" value="' + esc(a.make) + '"></div><div><label for="fModel">Model</label><input id="fModel" name="model" value="' + esc(a.model) + '"></div></div>';
  h += '<div class="grid3"><div><label for="fSerial">Serial / VIN</label><input id="fSerial" name="serial" value="' + esc(a.serial) + '"></div><div><label for="fLoc">Normal location</label><input id="fLoc" name="location" value="' + esc(a.location) + '"></div><div id="meterWrap"' + (u ? '' : ' hidden') + '><label for="fMeter">Current ' + (u === 'km' ? 'km' : 'hours') + '</label><input id="fMeter" name="meter" inputmode="decimal" value="' + (a.meter ?? '') + '"></div></div>';
  h += '<label for="fPhoto">Photo</label><input id="fPhoto" type="file" accept="image/*">' + (a.photo && PHOTO[a.photo] ? '<img src="' + PHOTO[a.photo] + '" alt="" style="height:90px;margin-top:8px;border-radius:8px">' : '');
  h += '<label for="fNotes">Notes</label><textarea id="fNotes" name="notes">' + esc(a.notes) + '</textarea>';
  h += '<div class="box"><h4>Service schedule</h4><p class="note">Intervals use whichever comes first. Last service sets the starting point — leave unknown dates and readings blank.</p><div id="taskRows">' + a.tasks.map(t => taskRow(t, u)).join('') + '</div><button type="button" class="btn sm" data-act="addTaskRow" style="margin-top:8px">+ Add service task</button></div>';
  h += '<div class="box"><label style="display:flex;gap:10px;align-items:center;margin:0;color:var(--ink);font-size:16px"><input type="checkbox" name="audited" style="width:24px;min-height:24px"' + (a.audited ? ' checked' : '') + '> Details checked in person (audited)</label>' + (isNew ? '' : '<label style="display:flex;gap:10px;align-items:center;margin-top:10px;color:var(--ink);font-size:16px"><input type="checkbox" name="retired" style="width:24px;min-height:24px"' + (a.retired ? ' checked' : '') + '> Retired / sold</label>') + '</div>';
  h += '<div class="row" style="margin-top:16px"><button class="btn pri" type="submit">Save</button><button class="btn ghost" type="button" data-act="close">Cancel</button>' + (isNew ? '' : '<span class="sp"></span><button class="btn ghost" type="button" data-delasset="' + a.id + '">Delete</button>') + '</div></form>';
  sheet(h);
  editAssetSheet.draft = a;
}
function taskRow(t, u) {
  return '<div class="grid3 trow" data-tid="' + (t.id || uid()) + '" style="border-top:1px solid var(--line);padding-top:6px;margin-top:6px"><div style="grid-column:1/-1"><label>Task</label><input name="tname" value="' + esc(t.name) + '"></div><div><label>Every ' + (u === 'km' ? 'km' : 'hours') + '</label><input name="tmeter" inputmode="numeric" value="' + ((u === 'km' ? t.every.km : t.every.hours) ?? '') + '"' + (u ? '' : ' disabled placeholder="—"') + '></div><div><label>Every days</label><input name="tdays" inputmode="numeric" value="' + (t.every.days ?? '') + '"></div><div><label>Last done</label><input name="tlast" type="date" max="' + today() + '" value="' + (t.lastDate || '') + '"></div><div '+(u?'':'hidden')+'><label>Reading at service ('+u+')</label><input name="treading" inputmode="decimal" value="'+(t.lastMeter??'')+'"></div></div>';
}
async function submitAsset(form) {
  const a = editAssetSheet.draft, isNew = !form.dataset.id, f = new FormData(form);
  a.name = (f.get('name') || '').trim() || 'Unnamed';
  a.qty = Math.max(1, parseInt(f.get('qty')) || 1);
  ['make', 'model', 'serial', 'location', 'notes'].forEach(k => a[k] = (f.get(k) || '').trim());
  const cat = form.querySelector('#fCat [aria-pressed=true]')?.dataset.cat || a.cat;
  if (cat !== a.cat) { a.cat = cat; if (METER[cat] === 'none') a.meter = null; else if (a.meter == null) a.meter = 0; }
  a.icon = form.querySelector('#fIcon [aria-pressed=true]')?.dataset.icon || a.icon;
  const u = meterUnit(a), mv = num(f.get('meter') || '');
  if(u && invalid(f.get('meter'))) return toast('Check the meter reading');
  if (u) a.meter = mv;
  if(!a.name.trim() || !String(f.get('name')).trim())return toast('Enter an equipment name');
  if (f.get('retired') && openOrders(a).length) return toast('Resolve open work orders before retiring');
  if(!isNew && u && assetById(a.id).meter>mv && !confirm('Correct a previous meter reading?'))return;
  let taskError='';
  a.tasks = [...form.querySelectorAll('.trow')].map(r => {
    
    const name = r.querySelector('[name=tname]').value.trim(); if (!name) return null;
    const every = {}; const m = num(r.querySelector('[name=tmeter]').value), d = num(r.querySelector('[name=tdays]').value);
    if (m && u) every[u === 'km' ? 'km' : 'hours'] = m; if (d) every.days = d;
    const last = r.querySelector('[name=tlast]').value || null;
    const reading=r.querySelector('[name=treading]').value;
    const lastMeter = u ? num(reading) : null;
    if(last>today() || invalid(r.querySelector('[name=tdays]').value) || (u && (invalid(reading)||invalid(r.querySelector('[name=tmeter]').value))) || (lastMeter!=null && (!last || a.meter==null || lastMeter>a.meter))) taskError='Check the dates, intervals and service readings.';
    return { id: r.dataset.tid, name, every, lastDate: last, lastMeter: last ? lastMeter : null };
  }).filter(Boolean);
  if(taskError) return toast(taskError);
  const wasAudited = a.audited;
  a.audited = !!f.get('audited'); if (a.audited && !wasAudited) a.auditedAt = now();
  a.retired = !!f.get('retired');
  const file = form.querySelector('#fPhoto').files[0];
  if (file) { a.photo = await savePhoto(file); }
  touch(a);
  if(!isNew) S.assets[S.assets.findIndex(x=>x.id===a.id)]=a;
  if (isNew) { S.assets.push(a); log(a.id, 'added to the register', WHO || ''); } else log(a.id, a.audited && !wasAudited ? 'audited' : 'details updated', WHO || '');
  sheetClose(); save(isNew ? 'Added ' + a.name : 'Saved');
}
async function savePhoto(file) {
  const img=new Image(), url=URL.createObjectURL(file); try{img.src=url; await img.decode();}finally{URL.revokeObjectURL(url);}
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const data = c.toDataURL('image/jpeg', 0.82), id = 'p' + uid();
  await DB.put('photos', id, { data, pushed: false });
  PHOTO[id] = data; return id;
}

function pickAssetHTML(filterFn, act) {
  const list = live(S.assets).filter(a => !a.retired && filterFn(a)).sort((x, y) => x.name.localeCompare(y.name));
  return '<div class="pick">' + list.map(a => '<button data-' + act + '="' + a.id + '">' + picture(a) + esc(a.name) + '</button>').join('') + '</div>';
}
function selectReporter(action,id){
  sheet('<h1>Who’s checking in?</h1><div class="who">'+S.crew.map(n=>'<button data-person="'+esc(n)+'" data-next="'+action+'" data-id="'+(id||'')+'">'+esc(n)+'</button>').join('')+'</div>'+(S.crew.length?'':'<button class="btn" data-go="setup">Add crew in setup</button>'));
}
function reportSheet(id) {
  if (!WHO || !S.crew.includes(WHO) || Date.now()-WHO_AT>900000) return selectReporter('report',id);
  if (!id) return sheet('<h1>Report a problem</h1><p class="lede">Which one? (' + esc(WHO) + ')</p>' + pickAssetHTML(() => true, 'repfor'));
  const a = assetById(id);
  sheet('<h1>Problem: ' + esc(a.name) + '</h1><p class="lede">Reported by ' + esc(WHO) + '</p><form id="repForm" data-id="' + a.id + '"><label>What’s wrong?</label><div class="opts" id="probs">' + PROBLEMS.map(p => '<button type="button" data-prob="' + esc(p) + '" aria-pressed="false">' + esc(p) + '</button>').join('') + '</div><label for="rDetail">Details</label><textarea id="rDetail" name="detail" placeholder="What happened? Where on the machine?"></textarea><label for="rPhoto">Photo (optional)</label><input id="rPhoto" type="file" accept="image/*" capture="environment"><div class="redbox"><label style="display:flex;gap:12px;align-items:center;margin:0;color:var(--ink);font-size:17px;font-weight:700"><input type="checkbox" name="safety" style="width:26px;min-height:26px"> Unsafe — tag it out, nobody uses it</label><p class="note" style="margin-top:6px">Physically tag small engines and tools. Remove unsafe trucks and trailers from dispatch.</p></div><div class="row" style="margin-top:16px"><button class="btn warn" type="submit">Send report</button><button class="btn ghost" type="button" data-act="close">Cancel</button></div></form>');
}
async function submitReport(form) {
  const a = assetById(form.dataset.id), f = new FormData(form);
  const probs = [...form.querySelectorAll('#probs [aria-pressed=true]')].map(b => b.dataset.prob);
  const detail = (f.get('detail') || '').trim();
  if (!probs.length && !detail) { toast('Pick what’s wrong or add details'); return; }
  const safety = !!f.get('safety'); const file = form.querySelector('#rPhoto').files[0];
  const o = touch({ id: uid(), assetId: a.id, title: probs.join(', ') || detail.slice(0, 60), detail, safety, stage: safety ? 'tagged' : 'reported', by: WHO, at: now(), photo: file ? await savePhoto(file) : null, log: [{ at: now(), by: WHO, text: 'Reported' + (safety ? ' as unsafe — tagged out' : '') }] });
  S.orders.push(o); log(a.id, 'reported: ' + o.title + (safety ? ' (UNSAFE)' : ''), WHO);
  sheetClose(); save(safety ? a.name + ' tagged out' : 'Problem reported');
}

function orderSheet(id) {
  const o = S.orders.find(x => x.id === id); if (!o) return; const a = assetById(o.assetId) || { name: '(removed)' };
  const pic = o.photo && PHOTO[o.photo] ? '<img src="' + PHOTO[o.photo] + '" alt="" style="width:100%;max-height:240px;object-fit:cover;border-radius:12px;margin-top:10px">' : '';
  let h = '<h1>' + esc(a.name) + '</h1><div class="row"><span class="chip">' + STAGENAME[o.stage] + '</span>' + (o.safety ? '<span class="chip s-down"><i></i>Unsafe</span>' : '') + '<span class="note">Reported by ' + esc(o.by) + ' · ' + fmtDate(o.at) + '</span></div><h2 style="margin-top:12px">' + esc(o.title) + '</h2>' + (o.detail ? '<p>' + esc(o.detail) + '</p>' : '') + pic;
  h += '<div class="box"><h4>Move to</h4><div class="opts">' + STAGES.filter(s => s[0] !== 'service' && s[0] !== o.stage && (s[0]!=='reported'||o.stage==='done') && (s[0]!=='done'||o.stage==='approval')).map(s => '<button data-move="' + o.id + '|' + s[0] + '">' + s[1] + (s[0] === 'done' ? ' 🔒' : '') + '</button>').join('') + '</div></div>';
  h += '<div class="box"><h4>Work log</h4>' + (o.log || []).map(l => '<div class="log">' + fmtDate(l.at) + ' · <b>' + esc(l.by) + '</b> ' + esc(l.text) + '</div>').join('') + '<label for="oNote">Add a note (diagnosis, parts, cost)</label><textarea id="oNote"></textarea><button class="btn sm" data-addnote="' + o.id + '" style="margin-top:8px">Add note</button></div>';
  h += '<div class="row" style="margin-top:14px"><button class="btn ghost" data-asset="' + o.assetId + '">Open ' + esc(a.name) + '</button><span class="sp"></span><button class="btn ghost" data-delorder="' + o.id + '">Delete card</button></div>';
  sheet(h);
}
async function moveOrder(id, stage) {
  const o = S.orders.find(x => x.id === id); if (!o || o.stage === stage) return;
  if (!STAGENAME[stage] || stage==='service' || o.del) return;
  if (stage === 'done') {
    if ($('#pinAsk')) return;
    if (!L.pinHash) return toast('Release locked. Derek must set a PIN in Audit & setup on this device.');
    if (o.stage!=='approval') return toast('Move to Awaiting Derek before release.');
    const rev = revision;
    const p = await askPin();
    if (p == null) return;
    if (rev!==revision || changedElsewhere || S.orders.find(x=>x.id===id)!==o) return toast('Record changed. Reopen before release.');
    if (await hash(p) !== L.pinHash) { toast('Wrong PIN — not released'); return; }
  }
  if (['tagged','repair','testing','approval'].includes(o.stage) && stage==='reported') {
    return toast('This item is on hold. Move it to repair, testing or approval.');
  }
  const by = stage === 'done' && L.pinHash ? 'Derek' : (WHO || '');
  o.stage = stage; if (stage === 'done') o.doneAt = now();
  (o.log = o.log || []).push({ at: now(), by, text: 'Moved to ' + STAGENAME[stage] });
  touch(o); log(o.assetId, (stage === 'done' ? 'released to service: ' : STAGENAME[stage].toLowerCase() + ': ') + o.title, by);
  save(stage === 'done' ? 'Released to service' : 'Moved to ' + STAGENAME[stage]);
  if (!$('#sheet').hidden) orderSheet(id);
}
async function pinOK(){
  const p=await askPin();
  if (!p || await hash(p)!==L.pinHash) {toast('PIN check cancelled or incorrect'); return false;}
  return true;
}
function askPin() {
  return new Promise(res => {
    const w = document.createElement('div'); w.id = 'pinAsk';w.setAttribute('role','dialog');w.setAttribute('aria-label','Release PIN');
    w.style.cssText = 'position:fixed;inset:0;z-index:70;background:rgba(10,25,12,.55);display:grid;place-items:center;padding:16px';
    w.innerHTML = '<form style="background:var(--paper);border-radius:16px;padding:22px;width:min(360px,100%)"><h2 style="margin:0 0 6px">Derek’s release PIN</h2><p class="note">Enter the current device PIN to confirm.</p><input id="pinIn" type="password" inputmode="numeric" autocomplete="off" maxlength="8" aria-label="Release PIN" style="font-size:28px;min-height:60px;margin-top:10px"><div class="row" style="margin-top:14px"><button class="btn pri" type="submit">Confirm</button><button class="btn ghost" type="button" id="pinNo">Cancel</button></div></form>';
    document.body.append(w);
    $('#sheet').inert=true;$('#top').inert=$('#main').inert=true;
    const done = v => { $('#sheet').inert=false;$('#top').inert=$('#main').inert=!$('#sheet').hidden;w.remove(); res(v); };
    w.querySelector('form').addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); done(w.querySelector('#pinIn').value); });
    w.querySelector('#pinNo').addEventListener('click', e => { e.stopPropagation(); done(null); });
    w.querySelector('#pinIn').focus();
  });
}
function serviceSheet(aid, tid) {
  const a = assetById(aid), t = a.tasks.find(x => x.id === tid), s = taskState(a, t);
  sheet('<h1>' + esc(a.name) + '</h1><h2>' + esc(t.name) + '</h2><p class="lede">' + esc(s.label + ' · ' + s.dueText) + '</p><div class="row"><button class="btn pri" data-done="' + aid + '|' + tid + '">Mark done today</button><button class="btn" data-svcwo="' + aid + '|' + tid + '">Make it a work order</button><button class="btn ghost" data-asset="' + aid + '">Open ' + esc(a.name) + '</button></div>');
}
function markDone(aid, tid) {
  const a = assetById(aid), t = a.tasks.find(x => x.id === tid);
  const u = meterUnit(a);
  if (u) { const v = prompt('Current ' + (u === 'km' ? 'odometer (km)' : 'hours') + ' for ' + a.name, a.meter ?? ''); if (v === null) return; const n = num(v); if (!meterOK(a,v)) return; a.meter = n; }
  t.lastDate = today(); t.lastMeter = u ? a.meter : null; touch(a);
  log(a.id, 'service done: ' + t.name, WHO || '');
  sheetClose(); save(t.name + ' recorded');
}
function svcToOrder(aid, tid, stage) {
  const a = assetById(aid), t = a.tasks.find(x => x.id === tid);
  if (openOrders(a).some(x=>x.svcTask===tid)) return toast('A work order already exists for this service.');
  const o = touch({ id: uid(), assetId: aid, title: 'Service: ' + t.name, detail: '', safety: false, stage: stage || 'repair', by: WHO || '', at: now(), svcTask: tid, log: [{ at: now(), by: WHO || '', text: 'Created from service schedule' }] });
  S.orders.push(o); sheetClose(); save('Work order created');
}

function truckSheet(id) {
  if (!WHO || !S.crew.includes(WHO) || Date.now()-WHO_AT>900000) return selectReporter('truckcheck',id);
  if (!id) return sheet('<h1>Truck & trailer check</h1><p class="lede">Which one? (' + esc(WHO) + ')</p>' + pickAssetHTML(a => ['vehicle', 'trailer'].includes(a.cat), 'checkfor'));
  const a = assetById(id), items = a.cat === 'trailer' ? TRL_CHECK : VEH_CHECK;
  sheet('<h1>Check: ' + esc(a.name) + '</h1><p class="lede">' + esc(WHO) + ' · ' + new Date().toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric' }) + '</p><form id="ckForm" data-id="' + a.id + '">' + items.map((it, i) => '<div class="ck"><span>' + esc(it) + '</span><div class="opts" data-ck="' + i + '"><button type="button" data-v="ok" aria-pressed="false">OK</button><button type="button" data-v="bad" aria-pressed="false">Issue</button></div></div>').join('') + (a.cat === 'vehicle' ? '<label for="ckKm">Odometer (km)</label><input id="ckKm" name="km" inputmode="numeric" placeholder="' + (a.meter ? fmtN(a.meter) : '') + '">' : '') + '<label for="ckNote">Notes</label><textarea id="ckNote" name="note"></textarea><div class="row" style="margin-top:14px"><button class="btn pri" type="submit">Save check</button><button class="btn ghost" type="button" data-act="allok">Pass remaining</button></div></form>');
}
function submitCheck(form) {
  const a = assetById(form.dataset.id), items = a.cat === 'trailer' ? TRL_CHECK : VEH_CHECK;
  const res = {}; let missing = 0;
  form.querySelectorAll('[data-ck]').forEach(g => { const v = g.querySelector('[aria-pressed=true]')?.dataset.v; if (!v) missing++; res[items[g.dataset.ck]] = v || null; });
  if (missing) { toast('Answer every line (' + missing + ' left)'); return; }
  const bad = Object.keys(res).filter(k => res[k] === 'bad'), note = form.note.value.trim();
  const km = form.km ? num(form.km.value) : null; if (form.km?.value.trim() && !meterOK(a,form.km.value)) return; if (km != null) { a.meter = km; touch(a); }
  S.checks.push(touch({ id: uid(), assetId: a.id, by: WHO, at: now(), items: res, ok: !bad.length, note, km }));
  if (bad.length) { S.orders.push(touch({ id: uid(), assetId: a.id, title: 'Check issue: ' + bad.join(', '), detail: note, safety: true, stage: 'tagged', by: WHO, at: now(), log: [{ at: now(), by: WHO, text: 'From truck check' }] })); }
  log(a.id, 'truck check ' + (bad.length ? 'with issues: ' + bad.join(', ') : 'OK'), WHO);
  sheetClose(); save(bad.length ? 'Issue sent to the board' : 'Check saved');
}
function meterSheet(id) {
  if (!WHO || !S.crew.includes(WHO) || Date.now()-WHO_AT>900000) return selectReporter('meter',id);
  if (!id) return sheet('<h1>Log hours / km</h1><p class="lede">Which one? (' + esc(WHO) + ')</p>' + pickAssetHTML(a => !!meterUnit(a), 'meterfor'));
  const a = assetById(id), u = meterUnit(a);
  sheet('<h1>' + esc(a.name) + '</h1><form id="meterForm" data-id="' + a.id + '"><label for="mVal">' + (u === 'km' ? 'Odometer (km)' : 'Hour meter') + ' · last ' + fmtN(a.meter) + '</label><input id="mVal" name="v" inputmode="decimal" autofocus style="font-size:28px;min-height:60px"><div class="row" style="margin-top:14px"><button class="btn pri" type="submit">Save</button></div></form>');
}
function stockSheet(id) {
  const i = id ? S.stock.find(x => x.id === id) : { name: '', cat: 'Trimmer line', unit: 'each', onHand: 0, min: 1, bin: '', supplier: '', cost: null };
  sheet('<h1>' + (id ? 'Edit stock item' : 'Add stock item') + '</h1><form id="stockForm" data-id="' + (id || '') + '"><label for="sName">Item</label><input id="sName" name="name" required value="' + esc(i.name) + '" placeholder="e.g. .095 trimmer line"><div class="grid2"><div><label for="sCat">Category</label><select id="sCat" name="cat">' + STOCK_CATS.map(c => '<option' + (c === i.cat ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></div><div><label for="sUnit">Unit</label><select id="sUnit" name="unit">' + ['each', 'box', 'pack', 'roll', 'litre', 'jug', 'metre'].map(c => '<option' + (c === i.unit ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></div><div><label for="sOn">On hand</label><input id="sOn" name="onHand" inputmode="decimal" value="' + (i.onHand ?? 0) + '"></div><div><label for="sMin">Reorder at</label><input id="sMin" name="min" inputmode="decimal" value="' + (i.min ?? '') + '"></div><div><label for="sBin">Bin / shelf</label><input id="sBin" name="bin" value="' + esc(i.bin) + '"></div><div><label for="sSup">Supplier</label><input id="sSup" name="supplier" value="' + esc(i.supplier) + '"></div></div><div class="row" style="margin-top:16px"><button class="btn pri" type="submit">Save</button>' + (id ? '<span class="sp"></span><button class="btn ghost" type="button" data-delstock="' + id + '">Delete</button>' : '') + '</div></form>');
}
function tookSheet() {
  if (!needWho()) return;
  const items = live(S.stock);
  if (!items.length) { toast('No stock items yet'); go('stock'); return; }
  sheet('<h1>Took from stock</h1><p class="lede">' + esc(WHO) + ' · tap each thing you took</p><div class="pick">' + items.sort((a, b) => a.name.localeCompare(b.name)).map(i => '<button data-take="' + i.id + '">' + uicon('box') + esc(i.name) + '<span class="note">' + fmtN(i.onHand) + ' left</span></button>').join('') + '</div>');
}
function adjustStock(id, d) {
  const i = S.stock.find(x => x.id === id); if (!i) return;
  if(i.onHand+d<0) return toast('Not enough on hand. Edit the count for a partial unit.');
  i.onHand = Math.round(((i.onHand||0)+d)*1000)/1000; touch(i);
  S.logs.push({ id: uid(), stockId: id, text: (d < 0 ? 'took ' : 'added ') + Math.abs(d) + ' ' + i.name, by: WHO || '', at: now(), updatedAt: now() });
  const low = i.min != null && i.onHand <= i.min;
  save((d < 0 ? 'Took 1 ' : 'Added 1 ') + i.name + (low ? ' — now low' : ''));
  if (!$('#sheet').hidden && $('#sheet').innerHTML.includes('Took from stock')) tookSheet();
}
function shoppingSheet() {
  const low = live(S.stock).filter(i => i.min != null && i.onHand <= i.min);
  const txt = 'Lockup shopping list — ' + today() + '\n' + low.map(i => '• ' + i.name + ' — have ' + fmtN(i.onHand) + ', reorder at ' + i.min + ' ' + (i.unit || '') + (i.supplier ? ' (' + i.supplier + ')' : '')).join('\n');
  sheet('<h1>Shopping list</h1><p class="lede">' + low.length + ' items at or below minimum</p><textarea id="shopTxt" style="min-height:260px">' + esc(txt) + '</textarea><div class="row" style="margin-top:12px"><button class="btn pri" data-act="copyShop">Copy</button><a class="btn" href="mailto:office@outsideconcepts.ca?subject=' + encodeURIComponent('Lockup shopping list ' + today()) + '&body=' + encodeURIComponent(txt) + '">Email to office</a></div>');
}

/* ---------- TV ---------- */
let tvPage=0, tvPaused=false, tvTimer;
function tvSchedule(){
  clearTimeout(tvTimer);
  if(!tvPaused && location.hash==='#tv')tvTimer=setTimeout(()=>{
    if(location.hash==='#tv'&&S){tvPage++;renderTV()}
  },20000);
}
function renderTV(){
 const m=$('#main'),rank=['down','release','due','unverified','ready'];
 const list=live(S.assets).filter(a=>!a.retired).sort((x,y)=>rank.indexOf(status(x))-rank.indexOf(status(y))||x.name.localeCompare(y.name));
 const orders=live(S.orders).filter(o=>o.stage!=='done').sort((x,y)=>Number(y.safety)-Number(x.safety)||x.at.localeCompare(y.at));
 const service=serviceCards().filter(x=>!openOrders(x.a).some(o=>o.svcTask===x.t.id));
 const deck=[];
 const rows=Math.max(1,Math.min(5,Math.floor((innerHeight-(innerWidth<720?192:170))/133)));
 const cols=Math.max(1,Math.min(5,Math.floor(innerWidth/295)));
 const step=rows*cols;
 function pages(title,items){
   for(let i=0;i<Math.max(items.length,1);i+=step)deck.push({title,items:items.slice(i,i+step)});
 }
 pages('Fleet',list.map(a=>{
    const st=status(a),oo=openOrders(a),nt=nextTask(a);
    const detail=oo.length?(oo.find(o=>o.safety)||oo[0]).title:!a.audited?'Confirm details & service':nt?nt.t.name+' · '+nt.s.dueText:a.location;
    return [a,st,STATUSNAME[st],detail];
 }));
 const work=orders.map(o=>[assetById(o.assetId)||{},o.stage==='approval'?'release':o.safety||['repair','tagged','testing'].includes(o.stage)?'down':'unverified',(o.safety?'Unsafe · ':'')+STAGENAME[o.stage],o.title]);
 pages('Work orders',work.concat(service.map(({a,t,s})=>[a,s.level==='over'?'down':'due',s.label,t.name+' · '+s.dueText])));
 tvPage=(tvPage+deck.length)%deck.length;
 const p=deck[tvPage];
 const counts=rank.map(k=>list.filter(a=>status(a)===k).length);
 const label=counts[0]+counts[1]+' on hold · '+counts[2]+' due · '+counts[3]+' to audit · '+counts[4]+' ready';
 m.innerHTML='<div class="screenHead"><h1>'+p.title+'</h1><div class="tvActions"><button data-tv="pause">'+(tvPaused?'Resume':'Pause')+'</button><button data-tv="next">Next</button><button data-act="tvExit">Exit TV</button></div></div>'+
 '<div class="screenCounts">'+label+'</div><div class="screenGrid" style="--cols:'+cols+';--rows:'+Math.min(rows,Math.ceil(p.items.length/cols)||1)+'">'+
 (p.items.length?p.items.map(([a,k,title,detail])=>'<article class="s-'+k+'"><div>'+picture(a)+'<strong>'+esc(a.name||'Unassigned')+'</strong></div><b>'+esc(title)+'</b><p>'+esc(detail)+'</p></article>').join(''):'<p>No items to display.</p>')+
 '</div><div class="tvfoot"><span>Lockup · '+(tvPage+1)+' / '+deck.length+'</span><span>'+esc($('#sync').textContent)+'</span><span>'+new Date().toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'})+'</span></div>';
 tvSchedule();
}
window.addEventListener('resize',()=>{ if(S&&location.hash==='#tv') renderTV(); });
document.addEventListener('visibilitychange',()=>{if(S&&!document.hidden&&location.hash==='#tv')renderTV()});

setInterval(() => { if (S && location.hash!=='#tv' && document.visibilityState === 'visible' && $('#sheet').hidden) render(true); }, 60000);

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('button,[data-asset]'); if (!b) return;
  const d = b.dataset;
  if(changedElsewhere && d.act!=='export' && d.act!=='close' && !d.go) return toast('Another tab saved. Reload before editing.');
  if (d.go) { sheetClose(); if(d.go==='fleet')category=search='';return go(d.go); }
  if (d.person) { WHO=d.person; WHO_AT=Date.now(); return ({report:reportSheet,truckcheck:truckSheet,meter:meterSheet})[d.next](d.id); }
  if (d.act==='clear') {FILTER=null; category=search=''; return render();}
  if (d.tv) {if(d.tv==='pause')tvPaused=!tvPaused;else tvPage++; return renderTV();}
  if (d.act==='tvExit') { if(document.fullscreenElement) document.exitFullscreen().catch(()=>{}); return go(VIEW); }
  if (d.filter) { FILTER = FILTER === d.filter ? null : d.filter; return render(); }
  if (d.who) { WHO = d.who; WHO_AT = Date.now(); return render(); }
  if (d.act==='layout'){compact=!compact;return render();}
  if (d.act==='walk')return walkPhotos();
  if (d.camera)return photoSheet(d.camera);
  if (d.walk)return photoSheet(d.walk,true);
  if (d.skip)return nextPhoto(assetById(d.skip));
  if (d.choose)return document.getElementById(d.choose)?.click();
  if (d.resetphoto) {
    const a=assetById(d.resetphoto);
    if(a.photo){
      if(!confirm('Remove the saved photo from this record?'))return;
      a.photo=null;
    }else a.hideReference=!a.hideReference;
    touch(a);log(a.id,'Photo selection updated');save('Photo updated');return assetSheet(a.id);
  }
  if (d.asset) return assetSheet(d.asset);
  if (d.order) return orderSheet(d.order);
  if (d.svc) { const [a, t] = d.svc.split('|'); return serviceSheet(a, t); }
  if (d.done) { const [a, t] = d.done.split('|'); return markDone(a, t); }
  if (d.svcwo) { const [a, t] = d.svcwo.split('|'); return svcToOrder(a, t); }
  if (d.move) { const [o, s] = d.move.split('|'); return moveOrder(o, s); }
  if (d.repfor) return reportSheet(d.repfor);
  if (d.checkfor) return truckSheet(d.checkfor);
  if (d.meterfor) return meterSheet(d.meterfor);
  if (d.take) return adjustStock(d.take, -1);
  if (d.add) return adjustStock(d.add, 1);
  if (d.stock) return stockSheet(d.stock);
  if (d.mat) return matSheet(d.mat);
  if (d.usemat) return useMat(d.usemat);
  if (d.matloc != null) { MATLOC = d.matloc || null; MATUSED = false; return render(); }
  if (d.delmat) { if (!confirm('Delete this material record?')) return; const m = S.materials.find(x => x.id === d.delmat); m.del = true; touch(m); sheetClose(); return save('Deleted'); }
  if (d.prob) { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); return; }
  if (d.v && b.parentElement.dataset.ck != null) { b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
  if (d.cat) {
    const a=editAssetSheet.draft;
    if (a.cat===d.cat) return;
    if ($('#taskRows').children.length && !confirm('Replace the service schedule with defaults for this type? The meter will be cleared.')) return;
    b.parentElement.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b));
    a.cat=d.cat; a.meter=null;
    const ic=$('#fIcon [aria-pressed=true]')?.dataset.icon;
    a.tasks=tasksFor(a.cat,ic);
    const u=meterUnit(a); $('#meterWrap').hidden=!u; $('#meterWrap label').textContent='Current '+(u==='km'?'km':'hours');
    $('#fMeter').value=''; $('#taskRows').innerHTML=a.tasks.map(t=>taskRow(t,u)).join('');return;
  }
  if (d.icon) { b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
  if (d.quick != null) { const q = QUICK[d.quick]; return editAssetSheet(null, { name: q[0], cat: q[1], icon: q[2], qty: q[3] }); }
  if (d.addnote) { const o = S.orders.find(x => x.id === d.addnote), t = $('#oNote').value.trim(); if (!t) return; (o.log = o.log || []).push({ at: now(), by: WHO || '', text: t }); touch(o); save('Note added'); return orderSheet(o.id); }
  if (d.delorder) { if(S.orders.find(o=>o.id===d.delorder)?.stage!=='done') return toast('Open orders must be resolved before removal'); if(!L.pinHash || !(await pinOK())) return; if (!confirm('Delete this card?')) return; const o = S.orders.find(x => x.id === d.delorder); o.del = true; touch(o); sheetClose(); return save('Card deleted'); }
  if (d.delasset) { if(openOrders(assetById(d.delasset)).length) return toast('Resolve open orders first'); if (!confirm('Delete this item from the register? (Use Retired if it was sold.)')) return; const a = assetById(d.delasset); a.del = true; touch(a); sheetClose(); return save('Deleted'); }
  if (d.delstock) { if (!confirm('Delete this stock item?')) return; const i = S.stock.find(x => x.id === d.delstock); i.del = true; touch(i); sheetClose(); return save('Deleted'); }
  if (d.delcrew != null) { if(S.crew.length<=1)return toast('Keep at least one crew member'); if(WHO===S.crew[+d.delcrew])WHO=null; S.crew.splice(+d.delcrew, 1); return save(); }
  switch (d.act) {
    case 'close': return sheetClose();
    case 'tv': tvPage=0; tvPaused=false; FILTER=null; location.hash = 'tv'; try { await document.documentElement.requestFullscreen(); } catch (err) { } return render();
    case 'addAsset': return editAssetSheet(d.id || null);
    case 'editAsset': return editAssetSheet(d.id);
    case 'report': return reportSheet(d.id);
    case 'truckcheck': return truckSheet(d.id);
    case 'meter': return meterSheet(d.id);
    case 'took': return tookSheet();
    case 'addStock': return stockSheet();
    case 'addMat': return matSheet();
    case 'matUsed': MATUSED = !MATUSED; MATLOC = null; return render();
    case 'shopping': return shoppingSheet();
    case 'copyShop': try { await navigator.clipboard.writeText($('#shopTxt').value); toast('Copied'); } catch (err) { $('#shopTxt').select(); } return;
    case 'addTaskRow': { const u = meterUnit(editAssetSheet.draft); $('#taskRows').insertAdjacentHTML('beforeend', taskRow({ id: uid(), name: '', every: {} }, u)); return; }
    case 'allok': document.querySelectorAll('[data-ck]').forEach(g => !g.querySelector('[aria-pressed=true]') && g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === 'ok'))); return;
    case 'addCrew': { const v = $('#newCrew').value.trim(); if (v && !S.crew.includes(v)) { S.crew.push(v); save('Added ' + v); } return; }
    case 'setPin': { const v = $('#pin1').value.trim(); if (!/^\d{4,8}$/.test(v)) return toast('PIN must be 4–8 digits'); if (L.pinHash && !(await pinOK())) return; L.pinHash = await hash(v); await saveLocal(); render(); return toast('PIN saved'); }
    case 'export': return downloadBackup();
    case 'saveSync': return saveSyncSettings();
    case 'syncNow': return syncNow(true);
  }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target;
  if(changedElsewhere)return toast('Another tab saved. Reload before editing.');
  if(f.dataset.pending)return;
  const submitOnce=async fn=>{
    f.dataset.pending='1';
    try {await fn(f);}catch(e){toast('Could not save. Check available space and photo.');}finally{delete f.dataset.pending;}
  };
  if (f.id === 'assetForm') return submitOnce(submitAsset);
  if (f.id === 'repForm') return submitOnce(submitReport);
  if (f.id === 'ckForm') return submitCheck(f);
  if (f.id === 'meterForm') { const a = assetById(f.dataset.id), v = num(f.v.value); if (!meterOK(a,f.v.value)) return; a.meter = v; touch(a); log(a.id, (meterUnit(a) === 'km' ? 'odometer ' : 'hours ') + fmtN(v), WHO); sheetClose(); return save('Saved ' + fmtN(v) + ' ' + meterUnit(a)); }
  if (f.id === 'matForm') return submitOnce(submitMat);
  if (f.id === 'stockForm') { const fd = new FormData(f); const id = f.dataset.id; const i = id ? S.stock.find(x => x.id === id) : { id: uid(), at: now() }; if(!fd.get('name').trim()||num(fd.get('onHand'))==null||invalid(fd.get('min')))return toast('Enter an item name and valid stock counts'); i.name = fd.get('name').trim(); i.cat = fd.get('cat'); i.unit = fd.get('unit'); i.onHand = num(fd.get('onHand')) ?? 0; i.min = num(fd.get('min')); i.bin = fd.get('bin').trim(); i.supplier = fd.get('supplier').trim(); touch(i); if (!id) S.stock.push(i); sheetClose(); return save('Saved ' + i.name); }
});
function validateState(data){
  if(!data || data.v!==1 || !Array.isArray(data.crew) || data.crew.some(x=>typeof x!=='string'))throw Error('Unknown format');
  data.materials??=[];
  const safe=v=>typeof v==='string' && /^[a-zA-Z0-9_-]+$/.test(v);
  for(const k of ['assets','orders','stock','checks','materials','logs']){
    const rows=data[k];
    if(!Array.isArray(rows)||new Set(rows.map(x=>x.id)).size!==rows.length) throw Error('Invalid records');
    for(const row of rows){
      if(!safe(row.id) || (row.assetId!=null&&!safe(row.assetId)) || (row.photo && !safe(row.photo)))throw Error('Bad ID');
      if(['assets','stock','materials'].includes(k)&&typeof row.name!=='string')throw Error('Missing name');
      for(const f of ['meter','qty','onHand','min','cost']) if(row[f]!=null&&(!Number.isFinite(row[f])||row[f]<0))throw Error('Bad quantity');
      if(k==='assets' && (!Object.hasOwn(METER,row.cat)||!Array.isArray(row.tasks)||row.tasks.some(t=>!safe(t.id)||typeof t.name!=='string'||!t.every||[t.every.days,t.every.hours,t.every.km,t.lastMeter].some(v=>v!=null&&!Number.isFinite(v))||(t.lastDate!=null&&!/^\d{4}-\d{2}-\d{2}$/.test(t.lastDate)))))throw Error('Check service tasks');
      if(k==='orders' && (!Object.hasOwn(STAGENAME,row.stage)||!safe(row.assetId)||typeof row.at!=='string'||!Array.isArray(row.log||[])))throw Error('Bad order');
    }
  }
}
async function downloadBackup(){
  try{
    const data=structuredClone(S);data.photos={};
    for(const row of [...data.assets,...data.orders,...data.materials]) if(row.photo && PHOTO[row.photo])data.photos[row.photo]=PHOTO[row.photo];
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
    a.download='oc-lockup-backup-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }catch{toast('Backup failed. Keep this tab open.');}
}
document.addEventListener('change',async e=>{
  if(e.target.id==='mCat' && !$('#matForm').dataset.id) $('#mUnit').value=MAT_CATS.find(c=>c[0]===e.target.value)[2];
  if(e.target.id!=='importFile'||!e.target.files[0])return;
  try{
    const data=JSON.parse(await e.target.files[0].text());
    validateState(data);
    const photos=Object.entries(data.photos||{});delete data.photos;
    if(photos.some(([id,url])=>!/^[\w-]+$/.test(id)||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(url)))throw Error('Invalid photos');
    if(SYNCING||saving||changedElsewhere)return toast('Wait for sync or reload first');
    if (L.pinHash && !(await pinOK()))return;
    if(!L.pinHash && live(S.orders).some(o=>o.stage!=='done'))return toast('Set the release PIN before replacing open orders.');
    if(!confirm('Replace local records with '+data.assets.length+' equipment records and '+photos.length+' photos? Sync will disconnect. A recovery copy stays on this device.'))return;
    const settings={...L,repo:null,token:null,lastSync:null,syncErr:null};
    data.starter=false;
    applyRoster(data);
    await new Promise((resolve,reject)=>{
      const tx=DB.db.transaction(['kv','photos'],'readwrite'),kv=tx.objectStore('kv');
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      kv.put(S,'beforeRestore');kv.put(data,'state');kv.put(settings,'local');
      for(const [id,url] of photos) tx.objectStore('photos').put({data:url,pushed:false},id);
    });
    S=data; L=settings; for(const [id,url] of photos)PHOTO[id]=url;
    channel?.postMessage('saved');render();toast('Restored on this device. Sync disconnected.');
  }catch{toast('Restore failed. Check the backup format and available space.');}
  finally{e.target.value='';}
});

document.addEventListener('keydown', e => { if (e.key === 'Escape') { if($('#pinNo'))return $('#pinNo').click(); if (!$('#sheet').hidden) sheetClose(); else if (location.hash === '#tv') { location.hash = ''; render(); } } });
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') sheetClose(); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== 'tv' && NAV.some(n => n[0] === h)) VIEW = h; else if (!h) VIEW = 'fleet'; render(); });

/* drag & drop on the board (mouse; touch uses tap → Move to) */
let dragId = null;
document.addEventListener('dragstart', e => { const c = e.target.closest('[draggable]'); if (!c) return; dragId = c.dataset.order ? 'o:' + c.dataset.order : 's:' + c.dataset.svc; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
document.addEventListener('dragover', e => { const col = e.target.closest('[data-col]'); if (!col || !dragId || col.dataset.col === 'service') return; e.preventDefault(); document.querySelectorAll('.col.drop').forEach(x => x !== col && x.classList.remove('drop')); col.classList.add('drop'); });
document.addEventListener('dragleave', e => { const col = e.target.closest('[data-col]'); if (col && !col.contains(e.relatedTarget)) col.classList.remove('drop'); });
document.addEventListener('drop', e => {
  const col = e.target.closest('[data-col]'); if (!col || !dragId) return; e.preventDefault(); col.classList.remove('drop');
  const stage = col.dataset.col, id = dragId; dragId = null;
  if (id.startsWith('o:')) moveOrder(id.slice(2), stage);
  else if (stage !== 'service') { const [a, t] = id.slice(2).split('|'); if (stage==='done') toast('Open the service task to record completion.'); else svcToOrder(a,t,stage); }
});
document.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.col.drop').forEach(x => x.classList.remove('drop')); });

/* ---------- local settings ---------- */
async function saveLocal() { await DB.put('kv', 'local', L); }
async function hash(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('oc-lockup:' + s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }

/* ---------- GitHub sync ---------- */
const enc64 = str => { const bytes = new TextEncoder().encode(str); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); };
const dec64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));
function syncReady() { return L && L.repo && L.token; }
function renderSync() {
  if (!L) return;
  const el = $('#sync'); if (!el) return;
  let cls = '', txt;
  if(changedElsewhere) {cls='err';txt='Other tab changed · reload';}
  else if(saveFailed) {cls='err';txt='Save failed · export now';}
  else if(saving) txt='Saving…';
  else if (!syncReady()) txt = navigator.onLine ? 'On this device' : 'Offline · on device';
  else if (!navigator.onLine) { cls = 'off'; txt = 'Offline · saved here'; }
  else if (L.syncErr) { cls = 'err'; txt = 'Sync problem'; }
  else if (SYNCING) txt = 'Syncing…';
  else { cls = 'ok'; txt = L.lastSync ? 'Synced ' + fmtWhen(L.lastSync) : 'Ready to sync'; }
  el.className = cls; el.innerHTML = '<i></i>' + esc(txt);
}
function syncSetupHTML() {
  return '<h4>Cloud backup (GitHub)</h4><p class="note">Optional. When the laptop is online it backs up to a private GitHub repo, so nothing is lost if the laptop dies, and the office can get the weekly summary. The access token stays on this device only.</p><div class="grid2"><div><label for="sRepo">Repo (owner/name)</label><input id="sRepo" value="' + esc(L.repo || '') + '" placeholder="rekkjackson/oc-lockup-data"></div><div><label for="sTok">Access token</label><input id="sTok" type="password" value="' + esc(L.token ? '••••••••' : '') + '" placeholder="github_pat_…"></div></div><div class="row" style="margin-top:10px"><button class="btn sm pri" data-act="saveSync">Save & sync</button>' + (syncReady() ? '<button class="btn sm" data-act="syncNow">Sync now</button>' : '') + '<span class="note">' + (L.syncErr ? '⚠ ' + esc(L.syncErr) : L.lastSync ? 'Last sync ' + fmtWhen(L.lastSync) : '') + '</span></div>';
}
async function saveSyncSettings() {
  const repo = $('#sRepo').value.trim().replace(/^https:\/\/github.com\//, '').replace(/\.git$/, ''); const tok = $('#sTok').value.trim();
  if(SYNCING)return toast('Wait for sync to finish');
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) return toast('Repo should look like owner/name');
  if (L.repo!==repo) {L.lastSync=null;L.token=null;for(const k of await DB.keys('photos')){const p=await DB.get('photos',k);p.pushed=false;await DB.put('photos',k,p);}}
  L.repo = repo || null; if (tok && !tok.startsWith('••')) L.token = tok; if (!repo) L.token = null;
  L.syncErr = null; await saveLocal(); render(); if (syncReady()) syncNow(true);
}
let SYNCING = false, syncTimer = null;
function scheduleSync() { if (!L || !syncReady()) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(false), 15000); }
async function gh(path, opts) {
  const r = await fetch('https://api.github.com/repos/' + L.repo + path, Object.assign({ cache: 'no-store' }, opts, { headers: Object.assign({ Authorization: 'Bearer ' + L.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, (opts && opts.headers) || {}) }));
  return r;
}
function mergeArr(local, remote) {
  const m = new Map(); (remote || []).forEach(x => m.set(x.id, x));
  (local || []).forEach(x => { const r = m.get(x.id); if (!r || (x.updatedAt || '') >= (r.updatedAt || '')) m.set(x.id, x); });
  return [...m.values()].map(x => { const y = Object.assign({}, x); delete y.dirty; return y; });
}
async function syncNow(manual) {
  if (!S || !L || !syncReady() || SYNCING || changedElsewhere || saveFailed || saving) return;
  if (!$('#sheet').hidden || $('#pinAsk') || (VIEW==='setup' && !manual && ['#sRepo','#sTok'].some(id=>$(id)&&$(id).value!==$(id).defaultValue))) { scheduleSync(); return; }
  if (!navigator.onLine) { renderSync(); if (manual) toast('Offline — will sync when connected'); return; }
  SYNCING = true; renderSync();
  try {
    const info=await gh('');
    if(!info.ok || (await info.json()).private!==true) throw new Error('Choose a private repository with read and write access.');
    for (let attempt = 0; attempt < 2; attempt++) {
      let sha = null, remote = null; let sentAt = S.updatedAt || '';
      const meta = await gh('/contents/lockup.json');
      if (meta.status === 401 || meta.status === 403) throw new Error('Token not accepted for ' + L.repo);
      if(meta.status===404) { if(L.lastSync) throw new Error('Backup missing. Check repository before reconnecting.'); }
      else if (meta.ok) { const j = await meta.json(); sha = j.sha; if (j.content) remote = JSON.parse(dec64(j.content)); else { const raw = await gh('/contents/lockup.json', { headers: { Accept: 'application/vnd.github.raw' } }); remote = await raw.json(); } }
      else throw new Error('GitHub error ' + meta.status);
      if(remote) validateState(remote);
      if(!$('#sheet').hidden || changedElsewhere || saveFailed || saving || S.updatedAt!==sentAt){scheduleSync();return;}
      if(remote && !(remote.rosterVersion>=ROSTER_VERSION) && !S.starter){
        // A remote copy can still use the random IDs from the previous version.
        applyRoster(remote);
        for(const old of remote.assets){
          if(!old.equipmentKey || old.id==='oc26-'+old.equipmentKey) continue;
          const local=S.assets.find(a=>a.id==='oc26-'+old.equipmentKey);
          if(local&&!S.assets.some(a=>a.id===old.id))throw Error('Review this older backup before merging duplicate equipment.');
        }
      }
      if(S.starter && remote) {
        S=structuredClone(remote); S.materials ||= []; S.starter=false; sentAt=S.updatedAt; await DB.put('kv','state',S);
      }
      const merged = Object.assign({}, S, { assets: mergeArr(S.assets, remote && remote.assets), orders: mergeArr(S.orders, remote && remote.orders), stock: mergeArr(S.stock, remote && remote.stock), materials: mergeArr(S.materials, remote && remote.materials), checks: mergeArr(S.checks, remote && remote.checks), logs: mergeArr(S.logs, remote && remote.logs).sort((a, b) => a.at.localeCompare(b.at)).slice(-3000) });
      if(remote && (remote.updatedAt||'')>(S.updatedAt||'')) {merged.crew=remote.crew;merged.updatedAt=remote.updatedAt;}
      applyRoster(merged);
      merged.syncedAt = now();
      const body = JSON.stringify(merged);
      const same = remote && JSON.stringify({...merged,syncedAt:null})===JSON.stringify({...remote,syncedAt:null});
      const put = same ? {ok:true} : await gh('/contents/lockup.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Lockup sync ' + new Date().toISOString().slice(0, 16), content: enc64(body), sha: sha || undefined }) });
      if (put.status===409 || put.status===422) { if(attempt===0)continue; throw new Error('Backup conflict. Local changes retained. Sync again.'); }
      if (!put.ok) throw new Error('Could not save to GitHub (' + put.status + ')');
      if(!$('#sheet').hidden || changedElsewhere || saving || saveFailed || S.updatedAt!==sentAt) {scheduleSync();return;}
      const wasChanged = JSON.stringify({...S,syncedAt:null})!==JSON.stringify({...merged,syncedAt:null});
      S=merged;
      await DB.put('kv','state',S);
      if(wasChanged)channel?.postMessage('saved');
      await syncPhotos();
      L.lastSync = now(); L.syncErr = null; await saveLocal();
      if (manual) toast('Synced');
      break;
    }
  } catch (err) { L.syncErr = err.message || String(err); await saveLocal(); if (manual) toast(L.syncErr); }
  finally {SYNCING=false;render(true);}
}
async function syncPhotos() {
  const keys = await DB.keys('photos');
  for (const k of keys) { const p = await DB.get('photos', k); if (p && !p.pushed && p.data) { const r = await gh('/contents/photos/' + k + '.jpg', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Photo ' + k, content: p.data.split(',')[1] }) }); if(!r.ok) {const saved=await gh('/contents/photos/'+k+'.jpg'); if(!saved.ok || ((await saved.json()).content||'').replace(/\s/g,'')!==p.data.split(',')[1]) throw new Error('Photo backup incomplete. Retry sync.');}
    { p.pushed = true; await DB.put('photos', k, p); } } }
  const need = new Set(); live(S.assets).forEach(a => a.photo && need.add(a.photo)); live(S.orders).forEach(o => o.photo && need.add(o.photo)); live(S.materials || []).forEach(m => m.photo && need.add(m.photo));
  for (const id of need) { if (keys.includes(id)) continue; const r = await gh('/contents/photos/' + id + '.jpg'); if(!r.ok)throw new Error('A photo is missing from backup'); if (r.ok) { const j = await r.json(); if (j.content) { const data = 'data:image/jpeg;base64,' + j.content.replace(/\s/g, ''); await DB.put('photos', id, { data, pushed: true }); PHOTO[id] = data; } } }
}
window.addEventListener('online', () => { renderSync(); syncNow(false); });
window.addEventListener('offline', renderSync);
setInterval(() => { if (navigator.onLine) syncNow(false); }, 10 * 6e4);

/* ---------- boot ---------- */
const APPV = '2026.12.26-1';
(async function boot() {
  try {
    await DB.open();
    S = await DB.get('kv', 'state');
    L = (await DB.get('kv', 'local')) || {};
    if (!S) { S = blankState(); await DB.put('kv', 'state', S); }
    else if (applyRoster(S)) await DB.put('kv','state',S);
    if (!S.materials) S.materials = [];
    for (const k of await DB.keys('photos')) { const p = await DB.get('photos', k); if (p) PHOTO[k] = p.data; }
    if (navigator.storage?.persist) navigator.storage.persist().catch(()=>{});
    const h = location.hash.slice(1); if (NAV.some(n => n[0] === h)) VIEW = h;
    render();
    if (syncReady()) syncNow(false);
  } catch (err) { $('#main').innerHTML = '<div class="redbox">Could not open storage on this device: ' + esc(err.message || err) + '</div>'; }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
