#!/usr/bin/env node
/* Parity: every service priced online must cost exactly what the field estimator charges for it, and must not
   trigger any job-level estimator charge (delivery, fuel, dump fees, dump runs) that the website leaves out.
   Run on the full decrypted master.  node parity.js <decrypted master.json> <quote/prices.json>  (exit 1 on any problem)
   One-time totals (job minimum included) must equal the estimator's total for a job in any V9P town (Parksville, Nanoose Bay, Fairwinds), where travel is $0.
   Website rules on purpose: instant prices only in the local area (V9P); recurring visits carry no job minimum. */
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
  if (o.biweekly) { const l2 = Q.line(EP, o, t, q, f, { freq: '2w' }), e2 = EF.priceItem(Q.item(o, q, t, o.biweekly), t, { f: l.f, level: 1, hourly: 'flat' }, {}).sell; if (Math.abs(e2 - l2.sell) > 0.01) fail('BIWEEKLY', o.id, q, e2, l2.sell); }
  if (o.twice) { const l2 = Q.line(EP, o, t, q, f, { times: 2 }); if (Math.abs(l2.sell - 2 * est) > 0.02) fail('TWICE', o.id, q, l2.sell, 2 * est); }
  if (o.firstCut) { const e1 = EF.priceItem(Q.item(o, q, t, o.firstCut), t, { f: l.f, level: 1, hourly: 'flat' }, {}).sell; if (Math.abs(e1 - l.firstSell) > 0.01) fail('FIRST CUT', o.id, q, e1, l.firstSell); }
}
// one-time totals = the estimator's job total in every V9P town (instant prices promise no travel there), job minimum included
const V9P = ['parksville', 'nanoose bay', 'nanoose', 'fairwinds'];
for (const town of V9P) if ((M.travel || {})[town] !== 0) fail('SETUP', 'estimator travel for ' + town + ' is not 0; online prices promise no travel in V9P');
const estTotal = (ls, town) => { const t = EF.jobTotals(job(ls, town), {}, null, null, null); const lg = ctx.logistics(job(ls, town), null).reduce((a, x) => a + x.sell, 0);
  const fl = t.floor || M.job_min, sub = t.sub + lg, top = sub > 0 && sub < fl ? fl - sub : 0; return (sub + top) * (1 + M.gst); };
// photo-quoted services carry a list price for the office but never count in a customer's online total
const one = priced.filter(o => o.per !== 'visit' && !o.photo);
const combos = [];
for (const o of one) for (const t of Q.tiersOf(o)) for (const [, q] of PUB.sizes[o.size].presets) combos.push([[o, t, q]]);
for (let i = 0; i < one.length; i++) for (let k = i + 1; k < one.length; k++) combos.push([[one[i], Q.tiersOf(one[i])[0], PUB.sizes[one[i].size].presets[0][1]], [one[k], Q.tiersOf(one[k]).slice(-1)[0], PUB.sizes[one[k].size].presets[0][1]]]);
for (const f of F) for (const c of combos) for (const town of V9P) {
  const ls = c.map(([o, t, q]) => Q.line(EP, o, t, q, f)); n++;
  const T = Q.totals(PUB, ls), want = estTotal(ls, town);
  if (Math.abs(T.once.total - want) > 0.02) fail('TOTAL', town, ls.map(l => l.id + ':' + l.tier + '@' + l.q).join('+'), JSON.stringify(f), 'estimator', want.toFixed(2), 'quote', T.once.total);
}
console.log(JSON.stringify({ checked: n, problems: bad }));
process.exit(bad ? 1 : 0);
