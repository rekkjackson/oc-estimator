#!/usr/bin/env node
/* Parity: website quote totals vs the field estimator's own totals code (app.js logistics + TOT), run on the full
   decrypted master. node parity.js <decrypted master.json> <quote/prices.json>   (exit 1 on any difference) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const OCE = require(path.join(__dirname, '../../engine.js'));
const Q = require(path.join(__dirname, '../../quote/quote.js'));
const M = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), PUB = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const EF = OCE.Engine(M), EP = OCE.Engine(PUB);
// pull the estimator's logistics() and its constants out of app.js and run them unchanged
const app = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');
const grab = (startRe, endRe) => { const a = app.search(startRe); const b = app.slice(a).search(endRe); return app.slice(a, a + b); };
const src = grab(/const ORGANIC = /, /\n\/\/ ---------- measuring/) + '\n' + grab(/const ZONE_BY_TOWN = /, /\n/) + '\nfunction zoneFor(j) { if (!j) return 1; if (j.settings.zone) return +j.settings.zone; const c = (j.prop.city || "").trim().toLowerCase(); return ZONE_BY_TOWN[c] || 1; }';
const ctx = { E: EF, M, PIDX: {}, job: null, calMap: () => null, num: (n) => String(n), money: n => String(n), Math, console };
vm.createContext(ctx); vm.runInContext(src + '\nthis.logistics = logistics;', ctx);
function estimator(lines, town) {
  const j = { areas: [], prop: { city: town }, settings: { level: 1, crew: 2, minOn: true, hourly: 'flat' }, logi: {} };
  lines.forEach((l, i) => j.areas.push({ id: 'a' + i, f: l.f, items: [Object.assign({ id: 'i' + i, title: l.name }, l.it, { pick: l.tier })] }));
  const t = EF.jobTotals(j, {}, null, null, null);
  const lg = ctx.logistics(j, null), logiSum = lg.reduce((a, x) => a + x.sell, 0);
  t.sub += logiSum; t.top = t.sub > 0 && t.sub < M.job_min ? M.job_min - t.sub : 0; t.pre = t.sub + t.top; t.total = t.pre * (1 + M.gst);
  return t;
}
const offs = PUB.offerings, towns = ['parksville', 'nanoose bay', 'nanaimo', 'qualicum beach', 'coombs'];
const F = [{}, { condition: 'heavy', slope: 'steep', access: 'restricted', ground: 'rock' }, { condition: 'light', slope: 'moderate', ground: 'roots' }];
let n = 0, bad = 0;
const check = (ls, town, want) => {
  const T = Q.totals(EP, PUB, ls, town), g = want === 'range' ? T.range : T.once;
  const e = estimator(ls, town); n++;
  if (Math.abs(e.total - g.total) > 0.02) { bad++; if (bad <= 12) console.error('DIFF', want, town, ls.map(l => l.id + ':' + l.tier + '@' + l.q).join(' + '), 'estimator', e.total.toFixed(2), 'quote', g.total.toFixed(2)); }
};
const L = (o, t, q, f) => Q.line(EP, o, t, q, f);
for (const town of towns) for (const f of F) {
  for (const o of offs) {
    if (o.per === 'visit') continue;
    for (const t of Q.tiersOf(o)) for (const [, q] of PUB.sizes[o.size].presets) check([L(o, t, q, f)], town, o.range ? 'range' : 'once');
  }
  // combinations: two and three one-time services together (shared deliveries, one minimum)
  const one = offs.filter(o => !o.range && o.per !== 'visit'), proj = offs.filter(o => o.range);
  for (let i = 0; i < one.length; i++) for (let k = i + 1; k < one.length; k += 3) check([L(one[i], Q.tiersOf(one[i])[0], PUB.sizes[one[i].size].presets[1][1], f), L(one[k], Q.tiersOf(one[k]).slice(-1)[0], PUB.sizes[one[k].size].presets[0][1], f)], town, 'once');
  for (let i = 0; i + 2 < one.length; i += 2) check([0, 1, 2].map(d => L(one[i + d], 'S', PUB.sizes[one[i + d].size].presets[2][1], f)), town, 'once');
  for (let i = 0; i + 1 < proj.length; i++) check([L(proj[i], 'S', PUB.sizes[proj[i].size].presets[1][1], f), L(proj[i + 1], 'F', PUB.sizes[proj[i + 1].size].presets[2][1], f)], town, 'range');
}
console.log(JSON.stringify({ jobsCompared: n, differences: bad }));
process.exit(bad ? 1 : 0);
