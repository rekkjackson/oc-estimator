#!/usr/bin/env node
/* Build the PUBLIC price file for the website instant quote.
   node build_prices.js <decrypted master.json> [offerings.json] > ../../quote/prices.json

   The output carries only what a customer could learn by asking for quotes: selling rates and budget hours for the
   services offered online, and each material's SELLING price per unit. No costs, markups, internal hourly cost,
   goals, calibration or other services. engine.js runs on it unchanged, so the instant quote and the field
   estimator give the same price for the same measurements (checked by verify.js). */
'use strict';
const fs = require('fs');
const path = require('path');

const M = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const OFF = JSON.parse(fs.readFileSync(process.argv[3] || path.join(__dirname, 'offerings.json'), 'utf8'));

const famById = Object.fromEntries(M.families.map(f => [f.id, f]));
const svcIds = new Set();
for (const o of OFF.offerings) {
  if (o.svc) svcIds.add(o.svc);
  if (o.fam) for (const t of Object.keys(o.tiers)) (famById[o.fam].tiers[t] || []).forEach(s => svcIds.add(s));
}
const services = M.services.filter(s => svcIds.has(s.id));
if (services.length !== svcIds.size) throw new Error('missing services: ' + [...svcIds].filter(i => !services.some(s => s.id === i)));

// job-level logistics the estimator adds (delivery, fuel, dump fees, dump runs) — see quote/quote.js logistics()
const LOGI_MATS = ['BDEL-048', 'BDEL-049', 'BDEL-051', 'BDEL-052', 'BDEL-054', 'BDEL-055', 'FUEL-057', 'FUEL-058', 'DEL-010', 'DEL-011', 'DSP-001', 'DSP-002', 'DSP-003'];
const ZONES = { nanaimo: 1, lantzville: 1, 'nanoose bay': 1, nanoose: 1, fairwinds: 1, parksville: 2, 'qualicum beach': 2, qualicum: 2, errington: 2, coombs: 2, 'french creek': 2, bowser: 3, 'deep bay': 3 }; // = app.js ZONE_BY_TOWN
const taskIds = new Set(['DUMP-RUN']), matIds = new Set(LOGI_MATS);
const pubServices = services.map(s => {
  (s.tasks || []).forEach(t => taskIds.add(t));
  const slots = (s.slots || []).map(sl => { if (sl.def) matIds.add(sl.def); return { slot: sl.slot, label: sl.label, def: sl.def, on: sl.on, tasks: sl.tasks, depth: sl.depth }; });
  const keep = ['id', 'name', 'unit', 'kind', 'min', 'base', 'above', 'inc', 'inc_price', 'above2', 'inc2_price', 'tasks', 'on', 'custom_on', 'tm', 'tm_rate', 'fee'];
  const o = {}; for (const k of keep) if (s[k] !== undefined) o[k] = s[k];
  for (const k of ['base_ph', 'inc_ph', 'inc2_ph', 'fee_hrs']) if (s[k] !== undefined) o[k] = s[k];  // budget hours: needed for crew-days (travel per appointment); never shown
  o.slots = slots;
  return o;
});
const tasks = M.tasks.filter(t => taskIds.has(t.id)).map(t => ({ id: t.id, name: t.name, unit: t.unit, bh: t.bh, rate: t.rate }));
const materials = M.materials.filter(m => matIds.has(m.id)).map(m => {
  if (m.landed == null) throw new Error('material without price: ' + m.id);
  const o = { id: m.id, name: m.name, unit: m.unit, landed: m.landed * (1 + (m.markup || 0)), markup: 0 }; if (m.face != null) o.face = m.face; return o;
});
const families = M.families.filter(f => OFF.offerings.some(o => o.fam === f.id)).map(f => {
  const o = OFF.offerings.find(x => x.fam === f.id);
  return { id: f.id, name: f.name, tiers: Object.fromEntries(Object.keys(o.tiers).map(t => [t, f.tiers[t]])) };
});

const out = {
  version: M.version, built: M.built, published: new Date().toISOString().slice(0, 10),
  gst: M.gst, job_min: M.job_min, travel: M.travel, valid_days: M.valid_days,
  rates: { Standard: M.rates.Standard }, tm_rate: M.tm_rate, custom_rate: M.custom_rate, tm_deposit: M.tm_deposit,
  plan_cost: 0, day_bh: M.day_bh, crew: 2, zones: ZONES, recurring: (M.recurring || []).filter(i => svcIds.has(i)),
  factors: M.factors, factor_tasks: M.factor_tasks,
  services: pubServices, tasks, materials, rentals: [], families,
  offerings: OFF.offerings, sizes: OFF.sizes, factorLabels: OFF.factors, rangePct: OFF.rangePct,
};
process.stdout.write(JSON.stringify(out));
