#!/usr/bin/env node
/* Price checks on the full master (decrypted to a temp file by run.sh; never commit it).
   node prices.js <master.json>             sanity sweep: exit 1 on any anomaly
   node prices.js <master.json> --scenarios  print the job totals of the reference jobs as JSON (for golden.py) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = path.join(__dirname, '../..');
global.self = global;
const OCE = require(path.join(R, 'engine.js')); global.OCC = require(path.join(R, 'choices.js')); const OCQ = require(path.join(R, 'questions.js'));
const M = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), E = OCE.Engine(M);
// the estimator's own job-level charges (delivery, dump fees, excavator rental), pulled out of app.js and run unchanged
const app = fs.readFileSync(path.join(R, 'app.js'), 'utf8');
const grab = (a, b) => { const i = app.search(a), j = app.slice(i).search(b); return app.slice(i, i + j); };
const src = grab(/const ORGANIC = /, /\n\/\/ ---------- measuring/) + '\n' + grab(/const ZONE_BY_TOWN = /, /\n/) + '\nfunction zoneFor(j) { if (!j) return 1; if (j.settings.zone) return +j.settings.zone; const c = (j.prop.city || "").trim().toLowerCase(); return ZONE_BY_TOWN[c] || 1; }';
const ctx = { E, M, PIDX: {}, job: null, calMap: () => null, optsJ: (j, a) => ({ level: j.settings.level, hourly: j.settings.hourly, f: a.f }), num: (n, d) => (+n).toFixed(d == null ? 0 : d), money: n => '$' + (+n).toFixed(2), Math, console };
vm.createContext(ctx); vm.runInContext(src + '\nthis.logistics = logistics;', ctx);

function jobOf(base, m, f, tier, qa) {
  const it = Object.assign({ id: 'i', m: Object.assign({}, m), qa: qa || {}, cfg: {} }, base); if (tier) it.pick = tier;
  OCQ.apply(it, E);
  return { areas: [{ id: 'a', f: f || {}, items: [it] }], prop: { city: 'parksville' }, settings: { level: 1, crew: 2, minOn: true, hourly: 'flat' }, logi: {} };
}
function total(base, m, f, tier, qa) {
  const j = jobOf(base, m, f, tier, qa), t = E.jobTotals(j, {}, null, null, null), lg = ctx.logistics(j, null).reduce((a, x) => a + x.sell, 0);
  return { work: +t.sub.toFixed(2), extras: +lg.toFixed(2), hours: +t.ph.toFixed(2), flags: t.flags };
}
const sv = id => ({ kind: 'svc', svc: id }), fam = id => ({ kind: 'family', fam: id });
// Planting is priced here on a fixed made-up plant list, so these jobs move only when the planting rates or the
// plant markup move, never with Green Thumb's stock or prices. Each test plant carries its own stock row.
const PLANTS = { pick: pl => pl.row };
const COST = { '#1': 9, '#2': 16, '#3': 24, '#5': 38, '#7': 60, '#10': 110, '#15': 190 };
const plant = (pot, qty) => ({ variety: 'Reference plant ' + pot, qty, row: { variety: 'Reference plant ' + pot, pot, size: '-', price: [COST[pot], COST[pot], COST[pot], COST[pot]], qty: 99999 } });
function plantTotal(plants, f, extra) {
  const j = { areas: [{ id: 'a', f: f || {}, items: [Object.assign({ id: 'i', kind: 'planting', pick: 'S', plants, m: {} }, extra)] }], prop: { city: 'parksville' }, settings: { level: 1, crew: 2, minOn: true, hourly: 'flat' }, logi: {} };
  ctx.PIDX = PLANTS;
  const t = E.jobTotals(j, PLANTS, null, null, null), lg = ctx.logistics(j, null).reduce((a, x) => a + x.sell, 0);
  return { work: +t.sub.toFixed(2), extras: +lg.toFixed(2), hours: +t.ph.toFixed(2), flags: t.flags };
}

if (process.argv.includes('--scenarios')) {
  // reference jobs: every family on every level at two sizes, every single service at one size, plus the site answers that move prices
  const out = {}, big = { area: 400, len: 80, height: 3, count: 6, zones: 6, hours: 4 }, small = { area: 120, len: 30, height: 2, count: 2, zones: 3, hours: 2 };
  for (const f of M.families) for (const t of Object.keys(f.tiers)) for (const [n, m] of [['small', small], ['large', big]]) out[`${f.id} ${t} ${n}`] = total(fam(f.id), m, {}, t);
  for (const s of M.services) out[`${s.id} ${s.name}`] = total(sv(s.id), s.unit === 'sq ft' ? Object.assign({}, big, { area: 3000 }) : big, {});
  out['patio S restricted access'] = total(fam('patio'), big, { access: 'restricted' }, 'S');
  out['patio S dug by hand'] = total(fam('patio'), big, {}, 'S', { 'patio.dig': 'hand' });
  out['patio S herringbone'] = total(fam('patio'), big, {}, 'S', { 'patio.pattern': 'complex' });
  out['wall S rock, steep'] = total(fam('wall'), big, { ground: 'rock', slope: 'steep' }, 'S');
  out['lights easy 100 ft'] = total(sv(474987), { len: 100 }, {}, null, { 'lights.diff': 'easy' });
  out['lights hard 100 ft'] = total(sv(474987), { len: 100 }, {}, null, { 'lights.diff': 'hard' });
  out['overgrowth heavy 3000'] = total(sv(474981), { area: 3000 }, {}, null, { 'overgrowth.density': 'heavy' });
  out['planting 12 mixed small pots'] = plantTotal([plant('#1', 6), plant('#2', 4), plant('#3', 2)]);
  out['planting 30 perennials #1'] = plantTotal([plant('#1', 30)]);
  out['planting 10 shrubs #5'] = plantTotal([plant('#5', 10)]);
  out['planting 20 shrubs #7'] = plantTotal([plant('#7', 20)]);
  out['planting 3 trees #15'] = plantTotal([plant('#15', 3)]);
  out['planting 12 small pots and one #10 tree'] = plantTotal([plant('#1', 8), plant('#3', 4), plant('#10', 1)]);
  out['planting 20 mixed, restricted access'] = plantTotal([plant('#1', 12), plant('#5', 8)], { access: 'restricted' });
  // a planned 200 sq ft bed on the level model: quantities per level, soil and mulch on Signature and Premier, a staked feature tree on Premier
  const bedPlants = () => [Object.assign(plant('#1', 28), { qt: { F: 22, S: 28, P: 35 } }), Object.assign(plant('#3', 8), { qt: { F: 6, S: 8, P: 10 } }), Object.assign(plant('#10', 2), { qt: { F: 0, S: 0, P: 2 } })];
  for (const [t, name] of [['F', 'Foundation'], ['S', 'Signature'], ['P', 'Premier']]) out['planting planned bed 200 sq ft ' + name] = plantTotal(bedPlants(), {}, { pick: t, lv: 2, q: { bed: 200 }, stakes: t === 'P' });
  for (const k in out) { out[k] = [out[k].work, out[k].extras, out[k].hours]; }
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

// ---- sanity sweep: a bigger job never costs less, a higher level never costs less, labour never sells under $60 an hour
const bad = [], sizes = [[25, 10, 1, 1], [100, 20, 1.5, 2], [400, 60, 2, 6], [1500, 150, 3, 15], [6000, 400, 4, 40]];
const mk = ([a, l, h, c]) => ({ area: a, len: l, height: h, count: c, zones: Math.min(c, 12), hours: 0, vol: c });
const P = (it, t) => E.priceItem(it, t, { level: 1, hourly: 'flat', f: {} }, {});
let n = 0;
for (const s of M.services) {
  let prev = -1; const seq = [];
  for (const z of sizes) {
    const it = { kind: 'svc', svc: s.id, m: mk(z), cfg: {} }; OCQ.apply(it, E);
    const r = P(it, 'X'); if (r.assess) break; n++; seq.push(Math.round(r.sell));
    if (!isFinite(r.sell) || r.sell < 0) bad.push(`BAD NUMBER ${s.id} ${s.name}`);
    if (r.sell < prev - 0.01 && !(r.parts[0].dig && r.parts[0].dig.method === 'machine')) bad.push(`SHRINKS ${s.id} ${s.name}: ${seq.join(' → ')}`); // switching to the excavator may lower the labour: the rental is a job-level line
    prev = r.sell;
    if (r.ph > 0 && r.lab / r.ph < 60) bad.push(`UNDER $60/h ${s.id} ${s.name} at size ${z[0]}: $${(r.lab / r.ph).toFixed(0)}/h`);
    for (const p of r.parts) for (const t of p.tasks || []) if (p.on && p.on.includes(t.row || t.id) && !(t.q > 0)) bad.push(`TASK ON WITH NO QUANTITY ${s.id} ${s.name}: ${t.id}`);
  }
}
for (const f of M.families) for (const z of sizes) {
  const it = { kind: 'family', fam: f.id, m: mk(z), cfg: {} }; OCQ.apply(it, E);
  const v = E.itemTiers(it).map(t => P(it, t)).filter(r => !r.assess).map(r => Math.round(r.sell)); n++;
  for (let i = 1; i < v.length; i++) if (v[i] <= v[i - 1]) bad.push(`LEVEL ORDER ${f.id} at size ${z[0]}: ${v.join(' / ')}`);
}
// planting: more plants never cost less, a bigger pot never sells for less labour than a smaller one, and labour
// never sells under $60 an hour.
const warn = [], PP = (plants) => E.priceItem({ kind: 'planting', pick: 'S', plants, m: {} }, 'S', { level: 1, hourly: 'flat', f: {} }, PLANTS);
for (const pot of Object.keys(COST)) {
  let prev = -1; const seq = [];
  for (const q of [1, 3, 6, 12, 30, 80]) {
    const r = PP([plant(pot, q)]); n++; seq.push(Math.round(r.sell));
    if (!isFinite(r.sell) || r.sell <= 0) bad.push(`BAD NUMBER planting ${pot} × ${q}`);
    if (r.sell < prev - 0.01) bad.push(`SHRINKS planting ${pot}: ${seq.join(' → ')}`);
    prev = r.sell;
    if (r.ph > 0 && r.lab / r.ph < 60) bad.push(`UNDER $60/h planting ${q} × ${pot}: $${(r.lab / r.ph).toFixed(0)}/h`);
  }
}
for (const q of [30, 80]) { // enough plants that the minimum charge is out of the way
  const labs = Object.keys(COST).map(pot => [pot, PP([plant(pot, q)]).lab]);
  for (let i = 1; i < labs.length; i++) if (labs[i][1] <= labs[i - 1][1] + 0.01) bad.push(`PLANTING LABOUR NOT RISING WITH POT SIZE: ${q} × ${labs[i][0]} sells for no more labour than ${q} × ${labs[i - 1][0]}`);
}
// a planned bed: Foundation never costs more than Signature, nor Signature more than Premier
{ const bedOf = () => ({ kind: 'planting', lv: 2, q: { bed: 200 }, m: {}, plants: [Object.assign(plant('#1', 28), { qt: { F: 22, S: 28, P: 35 } }), Object.assign(plant('#3', 8), { qt: { F: 6, S: 8, P: 10 } }), Object.assign(plant('#10', 2), { qt: { F: 0, S: 0, P: 2 } })] });
  const lv = ['F', 'S', 'P'].map(t => E.priceItem(bedOf(), t, { level: 1, hourly: 'flat', f: {} }, PLANTS).sell); n++;
  if (!(lv[0] < lv[1] && lv[1] < lv[2])) bad.push('PLANTING LEVELS OUT OF ORDER: ' + lv.map(x => Math.round(x)).join(' → ')); }
// plants reach the job one way or the other: a pickup trip under 15 plants, nursery delivery from 15
{ const few = plantTotal([plant('#1', 14)]).extras, many = plantTotal([plant('#1', 15)]).extras, none = plantTotal([]).extras; n++;
  if (Math.abs(few - 1.5 * M.rates.Standard) > 0.01) bad.push('NURSERY PICKUP for 14 plants is not 1.5 hours at the Standard rate');
  if (!(many > 0) || Math.abs(many - few) < 0.01) bad.push('NURSERY DELIVERY missing at 15 plants');
  if (none !== 0) bad.push('NURSERY CHARGE on a planting item with no plants'); }
// small loads: under 1.5 yd³ no truck is booked, so the crew's pickup trip is charged; a small sod pile is charged only when ticked
{ const mk = (area, logi) => { const j = jobOf(fam('beds'), { area }, null, 'F', { 'beds.existing': 0 }); j.logi = logi || {}; return ctx.logistics(j, null); };
  const sum = l => l.reduce((a, x) => a + x.sell, 0), has = (l, k) => l.find(x => x.key === k); n++;
  const small = mk(100), off = mk(100, { bulkp: { on: false } }), big = mk(324);
  if (!has(small, 'bulkp') || !has(small, 'bulkp').on) bad.push('MATERIAL PICKUP should be charged on a load under 1.5 yd³');
  if (Math.abs(sum(small) - sum(off) - M.rates.Standard) > 0.01) bad.push('MATERIAL PICKUP is not 1 hour at the Standard rate, or does not come off when unticked');
  if (has(big, 'bulkp') || !has(big, 'org')) bad.push('MATERIAL PICKUP offered where a truck delivers');
  const sod = logi => { const j = jobOf(sv(474943), { area: 50, len: 10 }, null, null, {}); j.logi = logi || {}; return ctx.logistics(j, null); };
  const s0 = sod(), s1 = sod({ soil: { on: true } }), sl = has(s0, 'soil');
  if (!sl || sl.on || has(s0, 'dumprun')) bad.push('SMALL SOD PILE should be offered, unticked, with no dump run');
  if (!(has(s1, 'soil').sell > 0) || !has(s1, 'dumprun') || !(has(s1, 'dumprun').sell > 0)) bad.push('SMALL SOD PILE when ticked should carry the dump fee and one dump run'); }
// tree pruning: the third tree on costs less than the first two, and a young or dwarf tree less than a small one
{ const tp = (c, size) => total(sv(474914), { count: c }, null, null, size ? { 'trees.size': size } : {}); n++;
  const t2 = tp(2), t3 = tp(3), t5 = tp(5);
  if (!(t3.work - t2.work < t2.work / 2 - 1) || !(t5.work > t3.work)) bad.push('TREE PRUNING: no step-down from the third tree');
  if (!(t5.hours < 5 * tp(1).hours - 0.1)) bad.push('TREE PRUNING: five trees take as long as five single visits');
  if (!(tp(5, 'young').work < tp(5, 'small').work && tp(5, 'small').work < t5.work)) bad.push('TREE PRUNING: sizes out of order');
  if (!(tp(1, 'young').work < tp(1, 'small').work && tp(1, 'small').work < tp(1).work)) bad.push('TREE PRUNING: one young or small tree is held at the medium price'); }
// small jobs start low and meet the old prices at the old first step (Dave, 2026-12-10)
{ const w = (id, m) => total(sv(id), m, null, null, {}).work; n++;
  const near = (a, b) => Math.abs(a - b) < 0.5;
  for (const [id, key, small, oldQ, oldP, bigQ, bigP] of [[474902, 'area', 2000, 7000, 95, 10000, 119], [474911, 'count', 2, 6, 240, 10, 400], [474912, 'len', 20, 40, 200, 60, 280], [474920, 'area', 1000, 4000, null, null, null], [474975, 'area', 80, 200, null, null, null]]) {
    const s = w(id, { [key]: small }), o = w(id, { [key]: oldQ });
    if (!(s < o)) bad.push('SMALL JOB ' + id + ': ' + small + ' costs as much as ' + oldQ);
    if (oldP != null && (!near(o, oldP) || !near(w(id, { [key]: bigQ }), bigP))) bad.push('SMALL JOB ' + id + ': prices at ' + oldQ + ' and ' + bigQ + ' moved (' + o + ', ' + w(id, { [key]: bigQ }) + ')');
    let prev = 0; for (let q = small / 2; q <= oldQ * 3; q += oldQ / 8) { const p = w(id, { [key]: q }); if (p < prev - 0.01) bad.push('SMALL JOB ' + id + ': price falls as size rises near ' + q); prev = p; } } }
// wall steps and the pad's timber frame: hours and materials come with the answer and go when it is cleared
{ const wall = qa => total(fam('wall'), { len: 40, height: 3, area: 120 }, null, 'S', qa); n++;
  const w0 = wall({}), w7 = wall({ 'wall.steps': 7 }), wc = wall({ 'wall.steps': '' });
  if (Math.abs((w7.hours - w0.hours) - 14) > 0.05) bad.push('WALL STEPS: 7 risers should add 14 hours, added ' + (w7.hours - w0.hours));
  if (!(w7.work - w0.work > 14 * M.rates.Standard + 500)) bad.push('WALL STEPS: no blocks or caps came with the steps');
  if (Math.abs(wc.work - w0.work) > 0.01) bad.push('WALL STEPS: a cleared answer still charges');
  if (Math.abs(wall({ 'wall.caps': 'yes' }).work - w0.work) > 0.01 || !(wall({ 'wall.caps': 'no' }).work < w0.work)) bad.push('WALL CAPS: the shown default (yes) is not what is priced');
  const small = total(fam('wall'), { len: 8, height: 2, area: 16 }, null, 'S', {});
  if (small.hours < 16 - 0.01) bad.push('SMALL WALL: under a crew-day (16 h): ' + small.hours);
  const g0 = total(fam('wall'), { len: 20, height: 4, area: 80 }, null, 'S', { 'wall.dig': 'hand' }), gs = k => total(fam('wall'), { len: 20, height: 4, area: 80 }, null, 'S', { 'wall.dig': 'hand', 'wall.site': k }), g1 = gs('hard'), g2 = gs('vhard'), g4 = gs('carry');
  if (!(g1.hours > g0.hours * 1.35 && g1.hours < g0.hours * 1.55)) bad.push('WALL SITE DIFFICULTY: hard should be about 1.5 times the hours (' + g0.hours + ' -> ' + g1.hours + ')');
  if (!(g2.hours > g0.hours * 2.25 && g2.hours < g0.hours * 2.55)) bad.push('WALL SITE DIFFICULTY: very difficult should be about 2.5 times the hours (' + g0.hours + ' -> ' + g2.hours + ')');
  if (!(g4.hours > g0.hours * 3.6 && g4.hours < g0.hours * 4.05)) bad.push('WALL SITE DIFFICULTY: carried by hand should be about 4 times the hours (' + g0.hours + ' -> ' + g4.hours + ')');
  if (!(g0.work < g1.work && g1.work < g2.work && g2.work < g4.work)) bad.push('WALL SITE DIFFICULTY: prices should rise with difficulty');
  const pad = qa => total(sv(474965), { area: 96 }, null, null, qa), p0 = pad({}), p40 = pad({ 'patio.frame': 40 });
  if (Math.abs((p40.hours - p0.hours) - 6) > 0.05) bad.push('PAD FRAME: 40 ft should add 6 hours, added ' + (p40.hours - p0.hours));
  if (!(p40.work - p0.work > 6 * M.rates.Standard + 500)) bad.push('PAD FRAME: no timber came with the frame'); }
// "Priced after assessment" services: the on-site assessment is free (Derek, 2026-12-11) and still budgets its hour;
// a master with assess_free: false charges each service's fee again
{ n++; const paid = OCE.Engine(Object.assign({}, M, { assess_free: false }));
  for (const s of M.services.filter(s => s.kind === 'assess')) {
    const it = { id: 'i', kind: 'svc', svc: s.id, m: {}, qa: {}, cfg: {} }, free = E.priceItem(it, 'X', {}, {}), was = paid.priceItem(it, 'X', {}, {});
    if (!(free.assess && free.sell === 0 && free.ph >= 1)) bad.push('ASSESSMENT ' + s.id + ': should be free with its hour budgeted (' + free.sell + ', ' + free.ph + ' h)');
    if (!(was.assess && was.sell === (s.fee || 45))) bad.push('ASSESSMENT ' + s.id + ': the fee does not come back with assess_free off (' + was.sell + ')'); }
  const j = jobOf(sv(474793), {}, null, null, {}), t = E.jobTotals(j, {}, null, null, null);
  if (t.total !== 0 || t.top !== 0) bad.push('ASSESSMENT: an assessment-only estimate should total $0 with no job minimum (' + t.total + ')'); }
// a 10 cm plug is the smallest pot on the list: it must never cost more to plant than a #1
{ const plug = { variety: 'Reference plug', qty: 12, row: { variety: 'Reference plug', pot: '10 cm', size: '-', price: [4.5, 4.5, 4.5, 4.5], qty: 99999 } }; n++;
  if (PP([plug]).lab > PP([plant('#1', 12)]).lab + 0.01) bad.push('10 CM PLUGS COST MORE TO PLANT THAN #1 POTS'); }
// Anonymous Design Studio -> currently unlocked Master integration case.
 // No customer information, internal prices or amounts printed to public CI.
 { n++; try {
   const assert = require('node:assert/strict'), DI = require(path.join(R, 'design-import.js'));
   const scope = [['bed', 200, 474939], ['lawn', 300, 474936], ['patio', 120, 474968], ['path', 50, 474963]];
   const packet = {format:'oc-design-estimate-handoff',schema:1,status:'DRAFT_REVIEW_ONLY',source:{conceptId:'anon-price-qa',revision:1,name:'Anonymous geometry regression'},lines:scope.map(([type,quantity,id])=>({objectId:type,name:type,type,unit:'sq ft',quantity,serviceCandidate:{ids:[id]},reviewRequired:true})).concat([{objectId:'drip',name:'Irrigation review',type:'irrigation',unit:'count',quantity:1,serviceCandidate:{ids:[474957],note:'Review supply and fitting scope independently.'},reviewRequired:true}])};
   const d = DI.parse(packet), j = {designImport:d,areas:[],prop:{city:'parksville'},settings:{level:1,crew:2,minOn:true,hourly:'flat'},logi:{}};
   assert.equal(DI.unresolved(j),5);
   for(const [index,[type,quantity,id]] of scope.entries()){
     const row=d.rows[index], service=DI.candidates(row,E).find(x=>x.id===id);
     assert.ok(service);const m=DI.measurements(row,service,E);assert.deepEqual(m,{area:quantity});
     const draft=jobOf(sv(id),m,{}),it=draft.areas[0].items[0];it.id='qa-'+type;it.designSource=type;
     const price=E.priceItem(it,'X',{level:1,hourly:'flat',f:{}},{});assert.ok(Number.isFinite(price.sell)&&price.sell>0&&!price.assess);
     assert.equal(price.parts[0].sid,id);assert.equal(DI.comparison(row,it).adjusted,false);
     row.resolution={kind:'mapped',itemId:it.id};j.areas.push({id:'area-'+type,f:{},items:[it]});
   }
   assert.equal(DI.candidates(d.rows[4],E).length,0);assert.equal(DI.unresolved(j),1);
   d.rows[4].resolution={kind:'manual',note:'Excluded from QA pricing pending supply validation.'};assert.equal(DI.unresolved(j),0);
   const t=E.jobTotals(j,{},null,null,null);
   assert.ok(Number.isFinite(t.ph)&&t.ph>0);assert.equal(t.areas.length,4);
   assert.equal(Math.round(t.items*100),t.areas.reduce((sum,a)=>sum+Math.round(a.total*100),0));
   assert.equal(Math.round(t.total*100),Math.round(t.pre*100)+Math.round(t.gst*100));
   assert.ok(t.total>0);
   console.log('Anonymous design handoff: active Master mapping, scope review, pricing and totals passed');
 } catch(e) {bad.push('ANONYMOUS DESIGN PRICE INTEGRATION FAILED: '+e.name);} }
[...new Set(warn)].forEach(x => console.error('note: ' + x));
[...new Set(bad)].forEach(x => console.error(x));
console.log(JSON.stringify({ checked: n, problems: new Set(bad).size, planting_notes: new Set(warn).size }));
process.exit(bad.length ? 1 : 0);
