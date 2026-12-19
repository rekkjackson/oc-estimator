#!/usr/bin/env node
/* Settlement in whole cents (repair register 13, Dec 2026). Every one-time amount from $0.01 to $300.00 with the 10%
   winter rate: the reduction is rounded half up once, the $149.99 minimum is tested on what is left, GST is 5% half up.
   Then credits: a $300 plan credit after the minimum, never below zero, and the parts always add up.
   node ops/test/settle.js   (exit 1 on any failure) */
'use strict';
const path = require('path');
const { Engine } = require(path.join(__dirname, '../../engine.js'));
const P = require(path.join(__dirname, '../../quote/prices.json'));
const E = Engine(Object.assign({}, P, { tm_deposit: 0.5 }));
let fails = 0, n = 0; const bad = []; const check = (name, ok, d) => { n++; if (!ok) { fails++; if (bad.length < 10) bad.push([name, d]); } };
const half = (c, bp) => Math.floor((c * bp + 5000) / 10000), FLOOR = Math.round(P.job_min * 100);
for (let c = 1; c <= 30000; c++) {
  const w = half(c, 1000), after = c - w, top = after > 0 && after < FLOOR ? FLOOR - after : 0, pre = after + top, gst = half(pre, 500);
  const s = E.settle({ once: c / 100, visit: 0, logi: 0, winterPct: 0.1, plan: 0, floor: P.job_min, minOn: true, tm: 0, items: c / 100 });
  check('winter then minimum', Math.round(s.winter * 100) === -w && Math.round(s.top * 100) === top && Math.round(s.pre * 100) === pre && Math.round(s.gst * 100) === gst && Math.round(s.total * 100) === pre + gst, { c, s });
}
// a recurring visit keeps its own price, winter rate or not
for (const v of [55, 79, 102.7, 189]) { const s = E.settle({ once: 0, visit: v, logi: 0, winterPct: 0, plan: 0, floor: P.job_min, minOn: true }); check('recurring visit: no minimum', s.top === 0 && s.pre === v, s); }
// credits: 972 combinations of one-time work, delivery, winter, minimum on or off, charge or credit
for (const once of [0, 0.01, 99.99, 100.05, 149.98, 149.99, 150, 249.99, 250, 299.99, 300, 300.01, 450.55, 1000, 2499.99, 12000, 0.5, 33.33])
  for (const logi of [0, 45, 90]) for (const wp of [0, 0.1]) for (const minOn of [true, false]) for (const plan of [-300, 0, 300]) {
    const s = E.settle({ once, visit: 0, logi, winterPct: wp, plan, floor: P.job_min, minOn, tm: once, items: once });
    const C = v => Math.round(v * 100);
    check('parts add up', C(s.sub) === C(once) + C(logi) + C(s.winter) + C(s.plan) && C(s.pre) === C(s.sub) + C(s.top) && C(s.total) === C(s.pre) + C(s.gst), { once, logi, wp, minOn, plan, s });
    check('never below zero', s.pre >= 0, { once, plan, s });
    if (plan < 0 && once + logi > 0) check('credit comes off after the minimum', C(s.plan) === -Math.min(30000, C(s.sub - s.plan) + C(s.top)), { once, logi, s });
  }
check('example: $100.05 with the winter rate', (() => { const s = E.settle({ once: 100.05, winterPct: 0.1, floor: 149.99, minOn: true }); return s.winter === -10.01 && s.top === 59.95 && s.pre === 149.99; })());
console.log(JSON.stringify({ checked: n, failed: fails })); bad.forEach(b => console.log('FAIL', JSON.stringify(b).slice(0, 400)));
process.exit(fails ? 1 : 0);
