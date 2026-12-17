#!/usr/bin/env node
/* Build the PUBLIC price file for the website instant quote.
   node build_prices.js <decrypted master.json> [offerings.json] > ../../quote/prices.json

   The output carries only what a customer could learn by asking for quotes: selling rates and budget hours for the
   maintenance services PRICED online, and each material's SELLING price per unit. Booked services (projects and
   installs, "book": true) are listed for display only: none of their rates, tasks or materials are published.
   No costs, markups, internal hourly cost, goals, calibration, logistics, travel or other services. engine.js runs on it unchanged, so the instant quote and the field
   estimator give the same price for the same measurements (checked by verify.js).
   Services with "range": true get a rounded typical price range per size picture (ranges.js), worked out here from the
   full master: the range is published, the rates behind it are not. OC_PARTIAL=1 skips ranges the given master cannot
   price (only for a rebuild without the real master; refresh.sh never sets it). */
'use strict';
const fs = require('fs');
const path = require('path');

const M = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const OFF = JSON.parse(fs.readFileSync(process.argv[3] || path.join(__dirname, 'offerings.json'), 'utf8'));
const OCE = require(path.join(__dirname, '../../engine.js'));
const { allRanges } = require(path.join(__dirname, 'ranges.js'));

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

const R = allRanges(OCE.Engine(M), M, OFF, process.env.OC_PARTIAL === '1');
if (R.missing.length) process.stderr.write('WARNING: no range (not in this master): ' + R.missing.join(', ') + '\n');

const out = {
  version: M.version, built: M.built, published: new Date().toISOString().slice(0, 10),
  gst: M.gst, job_min: M.job_min, valid_days: M.valid_days,
  rates: { Standard: M.rates.Standard }, tm_rate: M.tm_rate, custom_rate: M.custom_rate, tm_deposit: M.tm_deposit,
  plan_cost: 0, recurring: (M.recurring || []).filter(i => svcIds.has(i)),
  factors: M.factors, factor_tasks: M.factor_tasks,
  services: pubServices, tasks, materials, rentals: [], families,
  ranges: R.ranges, offerings: OFF.offerings, sizes: OFF.sizes, factorLabels: OFF.factors, assessFee: OFF.assessFee, groupsBook: OFF.groupsBook, online: OFF.online,
};
process.stdout.write(JSON.stringify(out));
