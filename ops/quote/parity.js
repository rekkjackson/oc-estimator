#!/usr/bin/env node
/* Parity: every service priced online must cost exactly what the field estimator charges for it, and must not
   trigger any job-level estimator charge (delivery, fuel, dump fees, dump runs) that the website leaves out.
   Run on the full decrypted master.  node parity.js <decrypted master.json> <quote/prices.json>  (exit 1 on any problem)
   Website rules on purpose: no travel and no job minimum online (clean list prices); see ops/quote/README.md. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const OCE = require(path.join(__dirname, '../../engine.js'));
const Q = require(path.join(__dirname, '../../quote/quote.js'));
const M = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), PUB = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const EF = OCE.Engine(M), EP = OCE.Engine(PUB);
// the estimator's own logistics(), pulled out of app.js and run unchanged
const app = fs.readFileSync(path.join(__dirname, '../../app.js'), 'utf8');
const grab = (startRe, endRe) => { const a = app.search(startRe); const b = app.slice(a).search(endRe); return app.slice(a, a + b); };
const src = grab(/const ORGANIC = /, /\n\/\/ ---------- measuring/) + '\n' + grab(/const ZONE_BY_TOWN = /, /\n/) + '\nfunction zoneFor(j) { if (!j) return 1; if (j.settings.zone) return +j.settings.zone; const c = (j.prop.city || "").trim().toLowerCase(); return ZONE_BY_TOWN[c] || 1; }';
const ctx = { E: EF, M, PIDX: {}, job: null, calMap: () => null, num: n => String(n), money: n => String(n), Math, console };
vm.createContext(ctx); vm.runInContext(src + '\nthis.logistics = logistics;', ctx);
const job = (ls, town) => ({ areas: ls.map((l, i) => ({ id: 'a' + i, f: l.f, items: [Object.assign({ id: 'i' + i, title: l.name }, l.it, { pick: l.tier })] })), prop: { city: town }, settings: { level: 1, crew: 2, minOn: true, hourly: 'flat' }, logi: {} });
const F = [{}, { condition: 'heavy', slope: 'steep', access: 'restricted', ground: 'rock' }, { condition: 'light', slope: 'moderate', ground: 'roots' }];
let n = 0, bad = 0;
const fail = (...a) => { bad++; if (bad <= 15) console.error(...a); };
const priced = PUB.offerings.filter(o => !o.book);
for (const f of F) for (const o of priced) for (const t of Q.tiersOf(o)) for (const [, q] of PUB.sizes[o.size].presets) {
  const l = Q.line(EP, o, t, q, f); n++;
  const est = EF.priceItem(l.it, l.tier, { f: l.f, level: 1, hourly: 'flat' }, {}).sell;
  if (Math.abs(est - l.sell) > 0.01) fail('PRICE', o.id, t, q, JSON.stringify(f), 'estimator', est, 'quote', l.sell);
  for (const town of ['parksville', 'nanaimo', 'coombs']) { const lg = ctx.logistics(job([l], town), null).filter(x => x.key !== 'travel' && x.sell > 0); if (lg.length) fail('LOGISTICS', o.id, t, q, town, lg.map(x => x.label + ' ' + x.sell).join('; ')); }
  if (o.firstCut) { const e1 = EF.priceItem(Q.item(o, q, t, o.firstCut), t, { f: l.f, level: 1, hourly: 'flat' }, {}).sell; if (Math.abs(e1 - l.firstSell) > 0.01) fail('FIRST CUT', o.id, q, e1, l.firstSell); }
}
// totals are the plain sum of the lines plus GST
for (let i = 0; i + 2 < priced.length; i++) {
  const ls = [0, 1, 2].map(d => Q.line(EP, priced[i + d], Q.tiersOf(priced[i + d])[0], PUB.sizes[priced[i + d].size].presets[1][1], {})); n++;
  const T = Q.totals(PUB, ls), want = ls.reduce((a, l) => a + l.sell, 0) * (1 + PUB.gst);
  if (Math.abs(T.once.total + T.visit.total - want) > 0.02) fail('TOTAL', ls.map(l => l.id).join('+'), T.once.total + T.visit.total, want);
}
console.log(JSON.stringify({ checked: n, problems: bad }));
process.exit(bad ? 1 : 0);
