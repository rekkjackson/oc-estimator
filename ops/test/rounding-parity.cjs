#!/usr/bin/env node
'use strict';
// Decimal-cent oracle plus exact old/new reference-job impact. No data is accepted
// or rewritten. The optional Master is CI's existing temporary, unlocked input.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const engineFile = path.join(root, 'engine.js');
const source = fs.readFileSync(engineFile, 'utf8');
const oldRound = '  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;';
const currentRound = '  const r2 = n => { const cents = n * 100, drift = Number.isInteger(cents) ? 0 : Math.min(Math.abs(cents) * Number.EPSILON * 4, 1e-4); return Math.round(cents + drift) / 100; };';
assert.equal(source.split(currentRound).length - 1, 1, 'Expected the reviewed correction exactly once');
const priorSource = source.replace(currentRound, oldRound);
const requireFromRepo = createRequire(path.join(root, 'index.js'));
const choices = requireFromRepo('./choices.js');
function engine(text) {
  const scope = { module: { exports: {} }, OCC: choices };
  scope.self = scope;
  vm.runInNewContext(text, scope, { filename: engineFile });
  return scope.module.exports;
}
const next = engine(source), previous = engine(priorSource);
function book(base = 50.05, factor = 1.5) {
  return { version: 'synthetic-rounding-test', built: '2026-12-30', plan_cost: 50,
    rates: { Standard: 80 }, gst: .05, tm_deposit: .5, valid_days: 30, day_bh: 8,
    services: [{ id: 1, name: 'Synthetic unit service', kind: 'unit', unit: 'sq ft',
      base, base_ph: 1, above: 0, tasks: ['QA'] }],
    tasks: [{ id: 'QA', unit: 'sq ft', bh: [.1, .1, .1], rate: 80 }],
    materials: [], rentals: [], families: [], recurring: [], job_min: 0,
    factors: { access: { standard: 1, adjusted: factor } }, factor_tasks: { access: ['QA'] } };
}
const item = () => ({ id: 'i', kind: 'svc', svc: 1, m: { area: 1 }, cfg: {} });
const price = (api, input) => api.Engine(input).priceItem(item(), 'X', { f: { access: 'adjusted' }, level: 1 }, {});
const base = book(), before = JSON.stringify(base);
assert.equal(price(previous, base).sell, 75.07);
assert.equal(price(next, base).sell, 75.08);
assert.equal(JSON.stringify(base), before, 'Calculation must not alter Master inputs');
for (const [value, expected] of [[75.0749999999,75.07],[75.075,75.08],[75.0750000001,75.08],
  [10.075,10.08],[1.005,1.01],[0.0049999999,0],[0.005,0.01]]) {
  assert.equal(price(next, book(value, 1)).sell, expected, String(value));
}
let checked = 0, corrected = 0;
for (let cents = 5000; cents <= 31000; cents += 13) {
  for (const bp of [10000,10500,11000,11500,12000,12500,13500,15000]) {
    const input = book(cents / 100, bp / 10000);
    const expected = Number((BigInt(cents) * BigInt(bp) + 5000n) / 10000n) / 100;
    const a = price(previous, input), b = price(next, input);
    assert.equal(b.sell, expected, 'base cents ' + cents + ', factor basis points ' + bp);
    assert.equal(JSON.stringify(a.parts), JSON.stringify(b.parts), 'Unrounded source parts changed');
    assert.equal(a.cost, b.cost); assert.equal(a.ph, b.ph);
    if (a.sell !== b.sell) { corrected++; assert.equal(Math.round((b.sell - a.sell) * 100), 1); }
    checked++;
  }
}
assert.equal(checked, 16008); assert.equal(corrected, 244);
// The parser admits one million units/cost and markup five. A large already
// integral-cent amount must remain fixed rather than gain an epsilon cent.
const largeBook = book(0, 1), largeItem = item();
largeItem.extra = [{ t: 'custom', q: 1e6, cost: 1e6, markup: 5 }];
const large = next.Engine(largeBook).priceItem(largeItem, 'X', { first: true, level: 1 }, {});
assert.equal(large.parts[0].sell, 6e12); assert.equal(large.sell, 6e12);
assert.deepEqual(Array.from(large.flags), []);
for (const amount of [1e9, 1e10, 1e11, 1e12, 6e12, 12e12]) {
  for (const [part, add] of [[0,0],[.0025,0],[.005,.01],[.0075,.01],[.01,.01]]) {
    assert.equal(price(next, book(amount + part, 1)).sell, amount + add);
  }
}
const depositBook = book(); depositBook.gst = 0;
const settlement = { once: 4.27, tm: 4.27, items: 4.27, floor: 0, minOn: false };
assert.equal(previous.Engine(depositBook).settle(settlement).deposit, 2.13);
assert.equal(next.Engine(depositBook).settle(settlement).deposit, 2.14);

// Website/Homeworks component prices must use the same corrected cent boundary
// as the headline. Checking only priceItem misses quote.js's raw-part rounding.
const quoteFile = path.join(root, 'quote/quote.js');
const quoteSource = fs.readFileSync(quoteFile, 'utf8');
assert.equal(quoteSource.split(currentRound).length - 1, 1, 'Shared quote correction is missing');
const quote = engine(quoteSource), oldQuote = engine(quoteSource.replace(currentRound, oldRound));
const offering = { id: 'synthetic', name: 'Synthetic unit service', svc: 1, m: 'area', factors: ['access'] };
const quoteInput = book(), quoteEngine = next.Engine(quoteInput);
const oldHeader = oldQuote.line(quoteEngine, offering, 'X', 1, { access: 'adjusted' });
const newHeader = quote.line(quoteEngine, offering, 'X', 1, { access: 'adjusted' });
assert.equal(oldHeader.sell, 75.08); assert.equal(oldHeader.parts[0].price, 75.07);
assert.equal(newHeader.sell, 75.08); assert.equal(newHeader.parts[0].price, 75.08);
assert.equal(quote.totals(quoteInput, [newHeader]).once.total, 78.83);

const publicBook = JSON.parse(fs.readFileSync(path.join(root, 'quote/prices.json'), 'utf8'));
const centsOf = value => Math.round(value * 100);
let publicCases = 0, changedPublicCases = 0, changedSelectedTotals = 0;
const publicDelta = {};
for (const offering of publicBook.offerings) {
  if (offering.book) continue;
  const sizes = new Set([1, ...publicBook.sizes[offering.size].presets.map(p => p[1])]);
  const max = offering.m === 'area' ? 100000 : offering.m === 'zones' ? 100 : 999;
  sizes.add(max);
  const family = offering.fam && publicBook.families.find(f => f.id === offering.fam);
  const ids = family ? Object.values(family.tiers).flat() : [offering.svc];
  for (const id of ids) {
    const service = publicBook.services.find(s => s.id === id);
    for (const threshold of [service.above, service.above2]) {
      if (!threshold) continue;
      for (const step of [threshold, threshold + service.inc])
        for (const q of [Math.ceil(step) - 1, Math.floor(step), Math.floor(step) + 1])
          if (q > 0 && q <= max) sizes.add(q);
    }
  }
  let factors = [{}];
  for (const group of offering.factors || [])
    factors = factors.flatMap(f => Object.keys(publicBook.factors[group]).map(v => ({ ...f, [group]: v })));
  const options = offering.biweekly ? [{ freq: '1w', first: false }, { freq: '1w', first: true }, { freq: '2w', first: true }] : [{}];
  for (const tier of quote.tiersOf(offering)) for (const f of factors) for (const opt of options) for (const q of sizes) {
    const a = oldQuote.line(previous.Engine(publicBook), offering, tier, q, f, opt);
    const b = quote.line(next.Engine(publicBook), offering, tier, q, f, opt);
    const oldTotals = oldQuote.totals(publicBook, [a]), newTotals = quote.totals(publicBook, [b]);
    assert.equal(b.parts.reduce((n, p) => n + centsOf(p.price), 0), centsOf(b.sell), 'Quote parts/header mismatch: ' + offering.id);
    for (const [pre, total] of [[newTotals.once.pre,newTotals.once.total], [newTotals.visit.sub,newTotals.visit.total], [newTotals.visit.firstSub,newTotals.visit.firstTotal]]) {
      const c = centsOf(pre), tax = Math.floor((c * Math.round(publicBook.gst * 10000) + 5000) / 10000);
      assert.equal(centsOf(total), c + tax, 'GST mismatch: ' + offering.id);
    }
    const visit = b.per === 'visit';
    const selected = t => visit ? [t.visit.firstSub, t.visit.firstTotal] : [t.once.pre, t.once.total];
    const [oldPre, oldTotal] = selected(oldTotals), [newPre, newTotal] = selected(newTotals);
    const delta = [centsOf(newPre) - centsOf(oldPre), centsOf(newTotal - newPre) - centsOf(oldTotal - oldPre), centsOf(newTotal) - centsOf(oldTotal)];
    if (delta.some(Boolean)) {
      changedSelectedTotals++; const key = delta.join('/'); publicDelta[key] = (publicDelta[key] || 0) + 1;
      assert.equal(delta[0], 1, 'Unexpected subtotal delta'); assert([0,1].includes(delta[1])); assert([1,2].includes(delta[2]));
    }
    if (JSON.stringify([a,oldTotals]) !== JSON.stringify([b,newTotals])) changedPublicCases++;
    publicCases++;
  }
}
console.log(JSON.stringify({ currentPublicBook: { checked: publicCases, partsAndHeaderExact: true,
  changedCompleteOutputs: changedPublicCases, changedSelectedTotals, deltaCentsPreGstTotal: publicDelta } }));

// Run the actual application preservation/export functions, with only unrelated
// UI and logistics dependencies stubbed. Existing issued figures stay frozen.
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const totalsSource = app.slice(app.indexOf('const ISSUED_KEYS = '), app.indexOf('// pricing confidence:'));
const exportSource = app.slice(app.indexOf('function exportEstimate()'), app.indexOf('async function jobFile()'));
assert(totalsSource && exportSource);
function job() {
  return { id: 'j', areas: [{ id: 'a', f: { access: 'adjusted' }, items: [item()] }],
    settings: { level: 1, crew: 2, minOn: true, hourly: 'flat' }, prop: { city: 'parksville' }, logi: {} };
}
function appHarness(api, input) {
  const scope = { E: api.Engine(input), M: input, PIDX: {}, calFor: () => null,
    mpFor: () => ({}), logistics: () => [], planAmt: () => 0, WINTER_PCT: .1,
    persist: () => { throw Error('Existing issued record was unexpectedly written'); },
    money: n => '$' + Number(n).toFixed(2), buildPayload: () => { throw Error('Stored export was recomputed'); } };
  vm.createContext(scope);
  vm.runInContext(totalsSource + '\n' + exportSource + '\nthis.testAPI={TOT,ISSUED_KEYS,exportEstimate};', scope);
  return { scope, ...scope.testAPI };
}
const oldApp = appHarness(previous, base), newApp = appHarness(next, base);
const draft = job(), draftBefore = JSON.stringify(draft);
const oldTotals = oldApp.TOT(draft), correctedTotals = newApp.TOT(draft);
assert.equal(oldTotals.pre, 75.07); assert.equal(correctedTotals.pre, 75.08);
assert.equal(JSON.stringify(draft), draftBefore, 'Reading a draft must not write it');
const issued = job(); issued.status = 'sent';
issued.issued = { at: '2026-12-30T12:00:00.000Z', number: 'SYNTHETIC',
  tot: Object.fromEntries(oldApp.ISSUED_KEYS.map(k => [k, oldTotals[k]])),
  estimate: { totals: { total: oldTotals.total }, lines: [{ price: oldTotals.pre }] } };
const issuedBefore = JSON.stringify(issued), frozen = newApp.TOT(issued);
for (const key of oldApp.ISSUED_KEYS) assert.equal(frozen[key], issued.issued.tot[key], key);
assert.equal(frozen.live.pre, correctedTotals.pre);
newApp.scope.job = issued;
assert.equal(newApp.exportEstimate(), issued.issued.estimate);
assert.equal(JSON.stringify(issued), issuedBefore, 'Issued data or exported figures changed');
console.log(JSON.stringify({ oracle: { checked, corrected, failed: 0 }, boundaryCases: 7,
  largeCentCases: 31,
  depositBoundary: true, sourceInputsPreserved: true, issuedTotalsAndPayloadPreserved: true,
  unsentDraftMayRecomputeByOneCent: true }));

// Reuse the original reference-job generator unchanged. This comparison has no
// 1.1-cent tolerance, emits deltas only, and never reads or rewrites golden.enc.
function referenceScenarios(api, masterPath) {
  const file = path.join(root, 'ops/test/prices.js'), localRequire = createRequire(file);
  let output = ''; const stopped = {};
  const scope = { __dirname: path.dirname(file), __filename: file, console,
    require(name) { return path.resolve(path.dirname(file), name) === engineFile ? api : localRequire(name); },
    process: { argv: [process.execPath, file, masterPath, '--scenarios'], env: {},
      stdout: { write(value) { output += String(value); } },
      exit(code) { if (code) throw Error('Reference generator failed: ' + code); throw stopped; } } };
  scope.global = scope;
  try { vm.runInNewContext(fs.readFileSync(file, 'utf8'), scope, { filename: file }); }
  catch (error) { if (error !== stopped) throw error; }
  return JSON.parse(output);
}
if (process.argv[2]) {
  const masterPath = path.resolve(process.argv[2]);
  const a = referenceScenarios(previous, masterPath), b = referenceScenarios(next, masterPath);
  assert.deepEqual(Object.keys(a), Object.keys(b));
  assert(Object.keys(a).length > 0);
  const changed = [];
  for (const name of Object.keys(a)) {
    assert(a[name].length === 3 && b[name].length === 3);
    assert([...a[name], ...b[name]].every(Number.isFinite), 'Non-finite reference: ' + name);
    const delta = b[name].map((n, i) => Math.round((n - a[name][i]) * 100) / 100);
    assert.equal(delta[2], 0, 'Reference person-hours changed: ' + name);
    assert.equal(delta[1], 0, 'Reference logistics changed: ' + name);
    assert(delta[0] === 0 || delta[0] === .01, 'Unexpected reference price delta: ' + name);
    if (delta.some(Boolean)) changed.push({ name, workDeltaCAD: delta[0], logisticsDeltaCAD: delta[1], hoursDelta: delta[2] });
  }
  console.log(JSON.stringify({ exactReferenceImpact: { checked: Object.keys(a).length,
    changed: changed.length, impacts: changed, goldenRead: false, goldenWritten: false } }));
}
