function project(M,OFF,OCE,Q) {
// round down (low) or up (high) to a step that suits the amount
const step = v => v < 100 ? 5 : v < 500 ? 10 : v < 2000 ? 25 : 50;
const down = v => Math.floor(v / step(v)) * step(v);
const up = v => Math.ceil(v / step(v)) * step(v);

// E: an engine on the FULL master; P: anything with job_min (master or public file); o: one offering; sizes: sizes table
function rangeOf(E, P, o, sizes) {
  const tiers = Q.tiersOf(o), lo = tiers[0], hi = tiers.length > 1 ? tiers[1] : tiers[0];
  const heavy = tiers.length === 1 && (o.factors || []).includes('condition') ? { condition: 'heavy' } : {};
  const sell = (t, q, f) => E.priceItem(Q.item(o, q, t, 0), t, { f, level: 1, hourly: 'flat' }, {}).sell;
  const floor = v => o.per === 'visit' || o.per === 'year' ? v : Math.max(v, P.job_min || 0);
  return sizes[o.size].presets.map(([, q]) => {
    const ra = sell(lo, q, {}), rb = sell(hi, q, heavy);
    if (!(ra > 0 && rb > 0)) throw new Error('no price at ' + q);   // not in this master
    const a = floor(ra), b = floor(rb);
    return [down(Math.min(a, b)), up(Math.max(a, b))];
  });
}

// every offering marked "range": { id: [[low, high] per size picture] }. Missing master entries throw unless partial is set
// (partial: only for a rebuild without the real master; refresh.sh never sets it).
function allRanges(E, M, OFF, partial) {
  const out = {}, missing = [];
  for (const o of OFF.offerings.filter(x => x.range)) {
    try { const r = rangeOf(E, M, o, OFF.sizes); if (r.some(([a, b]) => !(a > 0 && b >= a))) throw new Error('no price'); out[o.id] = r; }
    catch (x) { if (!partial) throw new Error('range for ' + o.id + ': ' + x.message); missing.push(o.id); }
  }
  return { ranges: out, missing };
}

const famById = Object.fromEntries(M.families.map(f => [f.id, f]));
const svcIds = new Set();
const PRICED = OFF.offerings.filter(o => !o.book);
for (const o of PRICED) {
  if (o.svc) svcIds.add(o.svc);
  if (o.fam) for (const t of Object.keys(o.tiers)) (famById[o.fam].tiers[t] || []).forEach(s => svcIds.add(s));
}
const services = M.services.filter(s => svcIds.has(s.id));
if (services.length !== svcIds.size) throw new Error('missing services: ' + [...svcIds].filter(i => !services.some(s => s.id === i)));

const taskIds = new Set(), matIds = new Set();
const pubServices = services.map(s => {
  (s.tasks || []).forEach(t => taskIds.add(t));
  const slots = (s.slots || []).map(sl => { if (sl.def) matIds.add(sl.def); const o = { slot: sl.slot, label: sl.label, def: sl.def, on: sl.on, tasks: sl.tasks, depth: sl.depth }; if (sl.per1000 != null) o.per1000 = sl.per1000; return o; });
  const keep = ['id', 'name', 'unit', 'kind', 'min', 'base', 'above', 'inc', 'inc_price', 'above2', 'inc2_price', 'tasks', 'on', 'custom_on', 'tm', 'tm_rate', 'fee', 'min_alone'];
  const o = {}; for (const k of keep) if (s[k] !== undefined) o[k] = s[k];
  for (const k of ['base_ph', 'inc_ph', 'inc2_ph', 'fee_hrs']) if (s[k] !== undefined) o[k] = s[k];  // budget hours: needed for crew-days (travel per appointment); never shown
  o.slots = slots;
  return o;
});
const tasks = M.tasks.filter(t => taskIds.has(t.id)).map(t => ({ id: t.id, name: t.name, unit: t.unit, bh: t.bh, rate: t.rate }));
const materials = M.materials.filter(m => matIds.has(m.id)).map(m => {
  if (m.landed == null) throw new Error('material without price: ' + m.id);
  const o = { id: m.id, name: m.name, unit: m.unit, landed: m.landed * (1 + (m.markup || 0)), markup: 0 }; if (m.face != null) o.face = m.face; if (m.per1000 != null) o.per1000 = m.per1000; return o;
});
const families = M.families.filter(f => PRICED.some(o => o.fam === f.id)).map(f => {
  const o = PRICED.find(x => x.fam === f.id);
  return { id: f.id, name: f.name, tiers: Object.fromEntries(Object.keys(o.tiers).map(t => [t, f.tiers[t]])) };
});

const R = allRanges(OCE.Engine(M), M, OFF, false);
if (R.missing.length) throw Error('WARNING: no range (not in this master): ' + R.missing.join(', ') + '\n');

const out = {
  version: M.version, built: M.built, published: new Date().toISOString().slice(0, 10),
  gst: M.gst, job_min: M.job_min, valid_days: M.valid_days,
  rates: { Standard: M.rates.Standard }, tm_rate: M.tm_rate, custom_rate: M.custom_rate, tm_deposit: M.tm_deposit,
  plan_cost: 0, recurring: (M.recurring || []).filter(i => svcIds.has(i)),
  factors: M.factors, factor_tasks: M.factor_tasks,
  services: pubServices, tasks, materials, rentals: [], families,
  ranges: R.ranges, offerings: OFF.offerings, sizes: OFF.sizes, factorLabels: OFF.factors, assessFee: OFF.assessFee, groupsBook: OFF.groupsBook, online: OFF.online,
};
return out;
}
