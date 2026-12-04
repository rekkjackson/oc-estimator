#!/usr/bin/env node
/* Check the public price file gives exactly the estimator's price for every offering, tier, size preset and factor.
   node verify.js <decrypted master.json> <quote/prices.json>    (exit 1 on any difference over 1 cent) */
'use strict';
const fs = require('fs');
const path = require('path');
const OCE = require(path.join(__dirname, '../../engine.js'));
const Q = require(path.join(__dirname, '../../quote/quote.js'));

const M = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const PUB = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const full = OCE.Engine(M), pub = OCE.Engine(PUB);
let n = 0, bad = 0, leaks = 0;
for (const o of PUB.offerings) {
  const tiers = Q.tiersOf(o);
  const sizes = PUB.sizes[o.size].presets.map(p => p[1]).concat([1, 37, 999]);
  const combos = [{}].concat(o.factors.flatMap(k => Object.keys(PUB.factors[k]).map(v => ({ [k]: v }))));
  for (const t of tiers) for (const q of sizes) for (const f of combos) {
    const it = Q.item(o, q);
    const a = full.priceItem(it, t, { f, level: 1, hourly: 'flat' }, {}).sell, b = pub.priceItem(it, t, { f, level: 1, hourly: 'flat' }, {}).sell;
    n++;
    if (Math.abs(a - b) > 0.01) { bad++; if (bad < 10) console.error('DIFF', o.id, t, q, JSON.stringify(f), a, b); }
  }
}
// nothing internal in the public file
const txt = JSON.stringify(PUB);
for (const k of ['"cost"', 'markup":0.', 'plan_cost":3', 'goals', 'calibrated', '"basis"', '"note":"Starting']) if (txt.includes(k)) { leaks++; console.error('LEAK', k); }
if (PUB.materials.some(m => m.markup !== 0)) { leaks++; console.error('LEAK material markup'); }
console.log(JSON.stringify({ checked: n, differences: bad, leaks }));
process.exit(bad || leaks ? 1 : 0);
