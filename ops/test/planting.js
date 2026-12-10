#!/usr/bin/env node
/* Planting logic checks on a small made-up stock list and price table, so they run anywhere without the passcode.
   The functions under test are lifted unchanged out of app.js; the engine is the real engine.js.
   node ops/test/planting.js      exit 1 on any failure */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = path.join(__dirname, '../..');
global.self = global;
const OCE = require(path.join(R, 'engine.js'));
const app = fs.readFileSync(path.join(R, 'app.js'), 'utf8');
const grab = (a, b) => { const i = app.indexOf(a), j = app.indexOf(b, i); if (i < 0 || j < 0) throw new Error('marker not found in app.js: ' + (i < 0 ? a : b)); return app.slice(i, j); };
const src = 'var PIDX = null, PL = null, M = null, jobs = [], job = null, PP = { pics: {} }, DB = { put: async () => { } }; function toast() { }\n'
  + grab('// ---------- plants index ----------', '// ---------- titles, tiers ----------')
  + grab('// Which stock rows suit a bed.', 'function vPlanting(a, it) {')
  + grab('// ---------- one-tap planting plan ----------', '// ---------- add-work sheet ----------')
  + '\nthis.api = { setPal: p => { PAL = p; linkPalette(); }, palOf: () => PIDX.palOf, pal: () => PAL, buildPlants, plantRow, picksFor, levelPicks, plQty, fixPlants, autoPot, plantFilter, plantFit, seasonHit, plantBrief, buildPlan, roleOf, sizeFt, hedgeKinds, hedgeCount, hedgeRows, hedgeVarieties, hedgePicks, hedgeYears, hedgeApply, hedgeInfo, hedgeLine, hedgeWhen, plainName, botName, plantPic, bloomMonths, plantCal, monthRanges, bloomSpan, plantCare, plantBullets, setPP: x => { PP = x; }, set: (m, pl) => { M = m; PL = pl; buildPlants(); return PIDX; }, PIDX: () => PIDX };';
const ctx = { console, Math, JSON, Object, Set, Map, String, Array, parseFloat, isNaN, E: null }; vm.createContext(ctx); vm.runInContext(src, ctx);
const A = ctx.api;

// ---- a made-up price table: the two planting services and the per-pot tasks ----
const M = {
  services: [
    { id: 474944, name: 'Shrub & Perennial Planting', unit: 'each', min: 150, base: 150, base_ph: 1.5, above: 5, inc: 1, inc_price: 18, inc_ph: 0.2, tasks: ['PLANT-1G'] },
    { id: 474945, name: 'Tree & Large Plant Installation', unit: 'each', min: 220, base: 220, base_ph: 2, above: 1, inc: 1, inc_price: 95, inc_ph: 1, tasks: ['PLANT-10G'] },
  ],
  tasks: ['1', '2', '3', '5', '7', '10', '15'].map((g, i) => ({ id: `PLANT-${g}G`, bh: [0.1 + i * 0.12] })),
  materials: [], rentals: [], families: [], factor_tasks: {}, factors: {}, plant_markup: 0.4, plan_cost: 45, gst: 0.05, job_min: 0, day_bh: 8, tm_deposit: 0.5,
  themes: [{ id: 'formal', name: 'Formal and clipped', types: null, f: {} }],
};
const E = OCE.Engine(M); ctx.E = E; // the plan builder asks the engine which pots are large stock
const cols = ['variety', 'type', 'pot', 'size', 'qty', 'price', 'sun', 'deer', 'water', 'height', 'evergreen', 'season'];
// variety, type, pot, size, stock, cost, [sun, deer, water, height, evergreen, season]
const row = (v, type, pot, size, qty, cost, tags) => [v, type, pot, size, qty, [cost, cost * 0.95, cost * 0.9, cost * 0.85], ...(tags || [undefined, undefined, undefined, undefined, undefined, undefined])];
const STOCK = () => [
  row('Rhododendron Test', 'Rhodo', '#2', '-', 40, 20, ['P', 'R', 'M', 'M', 'Y', 'Sp']),
  row('Rhododendron Test', 'Rhodo', '#3', '-', 6, 30, ['P', 'R', 'M', 'M', 'Y', 'Sp']),
  row('Rhododendron Test', 'Rhodo', '#7', '-', 12, 70, ['P', 'R', 'M', 'M', 'Y', 'Sp']),
  row('Boxwood Test', 'General', '#2', '-', 60, 16, ['P', 'R', 'M', 'S', 'Y', '']),
  row('Boxwood Test', 'General', '#5', '-', 30, 38, ['P', 'R', 'M', 'S', 'Y', '']),
  row('Lavender Test', 'Perennial', '#1', '-', 200, 8, ['F', 'R', 'L', 'S', 'Y', 'Su']),
  row('Fern Test', 'Fern', '#1', '-', 150, 9, ['S', 'R', 'M', 'S', 'Y', '']),
  row('Heuchera Test', 'Perennial', '#1', '-', 90, 9, ['P', 'R', 'M', 'S', 'Y', 'Su']),
  row('Aster Test', 'Perennial', '#1', '-', 80, 7, ['P', 'R', 'M', 'S', 'N', 'Au']),
  row('Maple Test', 'Tree', '#10', '6-7ft', 9, 140, ['P', 'R', 'M', 'T', 'N', 'Au']),
  row('Skimmia Test', 'General', '#3', '-', 3, 28, ['P', 'R', 'M', 'M', 'Y', 'Wi']),
  row('Hosta Untagged', 'Perennial', '#1', '-', 500, 8),
  row('Mystery Tree Untagged', 'Tree', '#10', '-', 300, 120),
  row('Hydrangea Candy', 'General', '#3', '-', 100, 26, ['P', 'S', 'H', 'M', 'N', 'Su']),
  row('Vinca Plug', 'Ground Cover', '10 cm', '-', 400, 4.5, ['P', 'R', 'M', 'S', 'Y', 'Sp']),
  row('Vinca Plug', 'Ground Cover', '#1', '-', 120, 10, ['P', 'R', 'M', 'S', 'Y', 'Sp']),
  row('Sedum Half', 'Perennial', '#1/2', '-', 60, 6, ['F', 'R', 'L', 'S', 'Y', 'Su']),
  row('Cherry Grafted', 'Tree', '#10 Graft', '6 ft', 14, 150, ['F', 'S', 'M', 'T', 'N', 'Sp']),
  row('Spruce Big', 'Conifer', 'B&B', '2-2.5m', 42, 275, ['F', 'S', 'M', 'T', 'Y', '']),
  row('Maple Twenty', 'Tree', '#20 - 4-6 ft', '-', 4, 175, ['P', 'S', 'M', 'T', 'N', 'Au']),
];
const PLset = rows => A.set(M, { cols, rows, stock_date: '2026-11-24' });

let fails = 0, n = 0;
const check = (name, ok, detail) => { n++; if (!ok) { fails++; console.error('FAILED: ' + name + (detail !== undefined ? '  → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); } };
const price = (plants, t) => E.pricePlanting({ kind: 'planting', plants }, t || 'S', { level: 1, f: {} }, A.PIDX());
const BLOCK = /Measurement missing|Enter hours|No labour|no price|No plants picked|no [A-Za-z]+ size|Check measurement/;
const jobWith = plants => ({ id: 'j', areas: [{ id: 'a', items: [{ id: 'i', kind: 'planting', plants, q: {} }] }] });

// ---- 1. a saved plant keeps its pot and price when the stock list is replaced ----
PLset(STOCK());
const saved = [{ variety: 'Rhododendron Test', qty: 4, pick: A.picksFor('Rhododendron Test') }, { variety: 'Lavender Test', qty: 12, pick: A.picksFor('Lavender Test') }];
check('sizes are saved by pot, not row number', Object.values(saved[0].pick).every(k => typeof k === 'string'), saved[0].pick);
check('Foundation, Signature and Premier pick #2, #3 and #7', ['F', 'S', 'P'].map(t => A.plantRow(saved[0], t).pot).join() === '#2,#3,#7');
A.fixPlants(jobWith(saved));
const before = ['F', 'S', 'P'].map(t => price(saved, t).sell);
const shuffled = STOCK().reverse(); shuffled.splice(3, 0, row('Azalea New', 'General', '#2', '-', 25, 19, ['P', 'R', 'M', 'S', 'Y', 'Sp']), row('Azalea New', 'General', '#5', '-', 5, 40, ['P', 'R', 'M', 'S', 'Y', 'Sp']));
PLset(shuffled);
const r1 = A.fixPlants(jobWith(saved));
check('same price on every level after the list is reordered and added to', JSON.stringify(['F', 'S', 'P'].map(t => price(saved, t).sell)) === JSON.stringify(before), { before, after: ['F', 'S', 'P'].map(t => price(saved, t).sell) });
check('nothing reported as moved or gone', r1.moved === 0 && r1.gone === 0, r1);

// ---- 2. an estimate saved the old way (row numbers) is converted once ----
PLset(STOCK());
const good = { variety: 'Boxwood Test', qty: 5, pick: { F: 3, S: 3, P: 4 } }, stale = { variety: 'Lavender Test', qty: 10, pick: { F: 0, S: 1, P: 2 } }; // stale points at the rhododendron rows
const r2 = A.fixPlants(jobWith([good, stale]));
check('row numbers that still match are kept as the same pot', A.plantRow(good, 'F').pot === '#2' && A.plantRow(good, 'P').pot === '#5' && !good.chk, good);
check('row numbers that now hold another plant are re-picked and marked to check', stale.chk === true && A.plantRow(stale, 'S').variety === 'Lavender Test' && r2.moved === 3, { stale, r2 });
check('no row numbers are left', [good, stale].every(p => Object.values(p.pick).every(k => typeof k === 'string')));

// ---- 3. a pot that leaves the list is priced at its last known price and flagged ----
PLset(STOCK());
const leaver = { variety: 'Rhododendron Test', qty: 2, pick: A.picksFor('Rhododendron Test') };
A.fixPlants(jobWith([leaver])); const was = price([leaver], 'S');
PLset(STOCK().filter(r => !(r[0] === 'Rhododendron Test' && r[2] === '#3')));
const r3 = A.fixPlants(jobWith([leaver])), now = price([leaver], 'S');
check('gone pot is reported', r3.gone === 1, r3);
check('gone pot keeps its last known price', Math.abs(now.mat - was.mat) < 0.001 && now.mat > 0, { was: was.mat, now: now.mat });
check('gone pot is flagged', now.flags.some(f => /no longer on the stock list/.test(f)), now.flags);
check('other levels still use the live list', A.plantRow(leaver, 'F').gone !== true && A.plantRow(leaver, 'S').gone === true);

// ---- 4. stock flags ----
PLset(STOCK());
const few = { variety: 'Skimmia Test', qty: 8, pick: A.picksFor('Skimmia Test') };
check('more than stock is flagged with the count', price([few]).flags.some(f => /only 3 in stock/.test(f)), price([few]).flags);
PLset(STOCK().map(r => r[0] === 'Skimmia Test' ? Object.assign(r.slice(), { 4: 0 }) : r));
check('nothing in stock reads as order in', price([few]).flags.some(f => /out of stock\. Order in/.test(f)), price([few]).flags);

// ---- 5. a client pick that is not on the list: order-in line, blocked until priced ----
PLset(STOCK());
const offList = { variety: 'Leyland Not Listed', qty: 11, pick: {}, manual: { pot: '#5', cost: '' }, tt: 'hedge-tall' };
const u = price([offList]);
check('unpriced order-in line blocks sending', u.flags.some(f => BLOCK.test(f) && /no price yet/.test(f)), u.flags);
offList.manual.cost = '42.50';
const pz = price([offList]);
check('priced order-in line: supplier price plus the plant markup', Math.abs(pz.mat - pz.kit - 11 * 42.5 * 1.4) < 0.001, pz.mat - pz.kit);
check('priced order-in line carries planting labour', pz.lab > 0 && pz.parts[0].count === 11, pz.parts);
check('priced order-in line is flagged, not blocked', pz.flags.some(f => /Order in and confirm/.test(f)) && !pz.flags.some(f => BLOCK.test(f)), pz.flags);
check('order-in line is left alone by the re-link', (A.fixPlants(jobWith([offList])), offList.manual.cost === '42.50' && !offList.chk));

// ---- 6. automatic plan, built from the plant palette ----
// a second made-up stock list with botanical names, so plants fall under the real palette (data/palette.json)
const PALETTE = JSON.parse(fs.readFileSync(path.join(R, 'data/palette.json'), 'utf8'));
const T2 = ['P', 'R', 'M', 'M', 'Y', ''];
const STOCK2 = () => [
  row("Rhododendron 'Alpha'", 'Rhodo', '#2', '-', 40, 20, T2), row("Rhododendron 'Alpha'", 'Rhodo', '#3', '-', 30, 30, T2), row("Rhododendron 'Alpha'", 'Rhodo', '#7', '-', 12, 70, T2),
  row("Pieris japonica 'Beta'", 'General', '#2', '-', 40, 20, T2), row("Pieris japonica 'Beta'", 'General', '#5', '-', 20, 38, T2),
  row("Buxus 'Gamma'", 'General', '#2', '-', 60, 16, T2), row('Choisya ternata', 'General', '#2', '-', 50, 17, T2), row('Mahonia aquifolium', 'Native Plant', '#2', '-', 30, 15, T2),
  row("Skimmia japonica 'Delta'", 'General', '#2', '-', 3, 20, T2),
  row("Abelia x grandiflora 'Eps'", 'General', '#2', '-', 30, 18, T2), row("Hydrangea macrophylla 'Zeta'", 'General', '#3', '-', 40, 26, T2), row("Azalea japonica 'Eta'", 'General', '#2', '-', 40, 18, T2),
  row("Lavandula angustifolia 'Theta'", 'Perennial', '#1', '-', 200, 8, T2), row("Salvia nemorosa 'Iota'", 'Perennial', '#1', '-', 90, 9, T2), row("Echinacea 'Kappa'", 'Perennial', '#1', '-', 90, 9, T2),
  row("Helleborus 'Lambda'", 'Perennial', '#1', '-', 90, 12, T2), row("Heuchera 'Mu'", 'Perennial', '#1', '-', 90, 9, T2), row("Rudbeckia 'Nu'", 'Perennial', '#1', '-', 90, 9, T2), row("Aster 'Xi'", 'Perennial', '#1', '-', 90, 9, T2),
  row("Erica carnea 'Omicron'", 'Heather', '#1', '-', 120, 8, T2), row("Geranium 'Pi'", 'Perennial', '#1', '-', 80, 9, T2), row('Polystichum munitum', 'Fern', '#1', '-', 150, 9, T2), row('Dryopteris erythrosora', 'Fern', '#1', '-', 60, 10, T2),
  row('Carex testacea', 'Grass', '#1', '-', 100, 9, T2), row("Calamagrostis x acutiflora 'Karl Foerster'", 'Grass', '#1', '-', 100, 9, T2),
  row("Acer palmatum dissectum 'Rho'", 'Tree', '#3', '-', 20, 49, T2), row("Acer palmatum dissectum 'Rho'", 'Tree', '#10', '-', 9, 140, T2), row("Acer palmatum dissectum 'Rho'", 'Tree', '#20', '-', 4, 260, T2),
  row("Acer rubrum 'Sigma'", 'Tree', '#15', '-', 20, 150, T2), row("Picea abies 'Pendula'", 'Conifer', 'B&B', '2m', 40, 275, T2),
  row("Hosta 'Tau'", 'Perennial', '#1', '-', 500, 8, T2),
];
PLset(STOCK2()); A.setPal(PALETTE);
const PE = id => PALETTE.entries.find(e => e.id === id), palOf = v => A.palOf()[v];
check('stock plants fall under the right palette plant', palOf("Acer palmatum dissectum 'Rho'").id === 'japanese-maple-laceleaf-and-dwarf' && palOf("Acer rubrum 'Sigma'").id === 'shade-maple' && palOf("Azalea japonica 'Eta'").id === 'azalea' && palOf("Calamagrostis x acutiflora 'Karl Foerster'").layer === 'grass' && palOf("Picea abies 'Pendula'").id === 'spruce-tree', [palOf("Acer rubrum 'Sigma'"), palOf("Picea abies 'Pendula'")].map(e => e && e.id));
check('a plant outside the palette belongs to no palette plant', !palOf("Hosta 'Tau'"));
const item = (q, extra) => Object.assign({ kind: 'planting', lv: 2, pick: 'S', plants: [], q: Object.assign({ sun: 'P', deer: 'some', water: 'any', height: 'any', seasons: [], native: false, evergreen: false, theme: '', bed: 240 }, q) }, extra);
const names = r => r.plants.map(p => p.variety), ent = p => PE(p.pe), sQty = r => r.plants.reduce((a, p) => a + (p.role === 'feature' ? 0 : p.qt.S), 0);
const base = A.buildPlan(item({}), 7);
check('a plan builds from the palette', base.plants.length >= 6 && !base.err, base.err || names(base));
check('every planned plant is a palette plant with its layer and common name', base.plants.every(p => p.pe && ent(p) && p.layer === ent(p).layer && p.cn === ent(p).cn));
let bad6 = '';
for (let seed = 1; seed <= 40 && !bad6; seed++) {
  const r = A.buildPlan(item({}), seed), heavy = A.buildPlan(item({ deer: 'heavy', height: 'medium' }), seed), tot = sQty(r);
  if (names(r).concat(names(heavy)).some(v => /Hosta/.test(v))) bad6 = 'a plant outside the palette was planned';
  else if (r.plants.some(p => ent(p).deer === 'F')) bad6 = 'an often-browsed plant was planned under some deer pressure: ' + names(r);
  else if (heavy.plants.some(p => ent(p).deer !== 'R')) bad6 = 'a plant that is not rarely browsed was planned under heavy deer pressure';
  else if (heavy.plants.some(p => ent(p).h[1] > PALETTE.rules.h_medium || p.role === 'feature')) bad6 = 'a plant taller than the limit, or a feature tree, was planned under 6 ft';
  else if (r.plants.some(p => ['F', 'S', 'P'].some(t => p.qt[t] > A.plantRow(p, t).qty))) bad6 = 'a level was planned past the stock of its pot';
  else if (r.plants.some(p => /Pendula/.test(p.variety))) bad6 = 'large stock was planned';
  else if (r.plants.some(p => p.role !== 'feature' && p.qt.S / tot > PALETTE.rules.max_share + 0.05)) bad6 = 'one plant took more than its share: ' + JSON.stringify(r.plants.map(p => [p.cn, p.qt.S]));
  else if (r.evergreen < PALETTE.rules.evergreen_min) bad6 = 'evergreen share ' + r.evergreen;
  else if (r.seasons.length < PALETTE.rules.seasons_min) bad6 = 'colour in only ' + r.seasons;
  else if (r.plants.some(p => ['colour', 'cover', 'grass', 'fern'].includes(p.layer) && p.qt.S < PALETTE.rules.group_min && A.plantRow(p, 'S').qty >= PALETTE.rules.group_min)) bad6 = 'a perennial was planted in a group under ' + PALETTE.rules.group_min + ': ' + JSON.stringify(r.plants.map(p => [p.cn, p.qt.S]));
}
check('across 40 plans: palette only, deer and height rules, stock, share, evergreen, seasons and group size', !bad6, bad6);
check('the mix follows the recipe: backbone, perennial colour, groundcover, grass and fern are all present', ['backbone', 'colour', 'cover', 'grass', 'fern'].every(l => base.plants.some(p => p.layer === l)), base.plants.map(p => p.layer));
check('a bigger bed gets more plants', sQty(A.buildPlan(item({ bed: 480 }), 7)) > sQty(base) * 1.6, [sQty(base), sQty(A.buildPlan(item({ bed: 480 }), 7))]);
check('a theme plans only its own plants', A.buildPlan(item({ theme: 'formal' }), 7).plants.every(p => ent(p).themes.includes('formal')));
check('shade plans only plants that take shade', A.buildPlan(item({ sun: 'S' }), 7).plants.every(p => ent(p).sun.includes('S')));
check('colour seasons asked for are covered', (() => { const r = A.buildPlan(item({ seasons: ['Au', 'Wi'] }), 7); return r.seasons.includes('Au') && r.seasons.includes('Wi'); })());
const feat = base.plants.filter(p => p.role === 'feature');
check('Premier gets a feature tree that fits the bed: the laceleaf maple, never the shade maple', feat.length === 1 && /dissectum/.test(feat[0].variety) && feat[0].qt.F === 0 && feat[0].qt.S === 0 && feat[0].qt.P === 1, feat.map(p => [p.variety, p.qt]));
check('the feature tree goes in at the largest pot with a planting rate, not as large stock', A.plantRow(feat[0], 'P').pot === '#10', A.plantRow(feat[0], 'P').pot);
check('a bed too small for a tree gets none', !A.buildPlan(item({ bed: 80 }), 7).plants.some(p => p.role === 'feature'));
check('same seed, same plan', JSON.stringify(A.buildPlan(item({}), 9).plants) === JSON.stringify(A.buildPlan(item({}), 9).plants));
check('another seed can give other plants', (() => { const a = JSON.stringify(names(A.buildPlan(item({}), 1))); for (let s2 = 2; s2 < 30; s2++) if (JSON.stringify(names(A.buildPlan(item({}), s2))) !== a) return true; return false; })());
// keep and swap
const keepLine = base.plants.find(p => p.layer === 'backbone'), other = A.buildPlan(item({}), 12345, { keep: [keepLine] });
check('a kept plant is not planned a second time and its layer is not doubled', !other.plants.some(p => p.pe === keepLine.pe) && other.plants.filter(p => p.layer === 'backbone').reduce((a, p) => a + p.qt.S, 0) + keepLine.qt.S <= base.plants.filter(p => p.layer === 'backbone').reduce((a, p) => a + p.qt.S, 0) + 1, other.plants.filter(p => p.layer === 'backbone').map(p => [p.cn, p.qt.S]));
const sunny = A.buildPlan(item({ sun: 'F' }), 7), swapOut = sunny.plants.find(p => p.layer === 'colour'), sw = A.buildPlan(item({ sun: 'F' }), 99, { keep: sunny.plants.filter(p => p !== swapOut), avoid: [swapOut.pe], only: { layer: 'colour', n: swapOut.qt.S } });
check('a swap brings in one other plant of the same layer, same count', sw.plants.length === 1 && sw.plants[0].layer === 'colour' && sw.plants[0].pe !== swapOut.pe && !sunny.plants.some(p => p.pe === sw.plants[0].pe) && sw.plants[0].qt.S === swapOut.qt.S, sw.plants.map(p => [p.cn, p.qt]));
check('a swap with nothing else to offer says so instead of changing the plan', (() => { const only = base.plants.find(p => p.layer === 'fern'); const r = A.buildPlan(item({}), 5, { keep: base.plants.filter(p => p !== only), avoid: PALETTE.entries.filter(e => e.layer === 'fern').map(e => e.id), only: { layer: 'fern', n: 3 } }); return r.plants.length === 0 && r.miss.length === 1; })());
const withHedge = A.buildPlan(item({}, { plants: [{ variety: "Buxus 'Gamma'", qty: 11, tt: 'hedge-formal', pick: A.picksFor("Buxus 'Gamma'") }] }), 4);
check('a plant the client already picked is not planned a second time', !names(withHedge).includes("Buxus 'Gamma'"), names(withHedge));
check('answers nothing in the palette can meet give a clear message, not an empty plan', /No palette plants/.test(A.buildPlan(item({ water: 'low', sun: 'S', deer: 'heavy', native: true, height: 'small' }), 3).err || ''));


// ---- 7. the picker still lists unverified plants for a pick by hand ----
PLset(STOCK()); const item7 = q => ({ q: Object.assign({ sun: 'P', deer: 'some', water: 'any', height: 'any', seasons: [], native: false, evergreen: false, theme: '', bed: 200 }, q) });
const f = A.plantFilter(Object.assign({ inStock: true }, item7({ deer: 'heavy' }).q)), idx = A.PIDX();
check('picker shows untagged plants', idx.rows.filter(f).some(r => r.variety === 'Hosta Untagged'));
check('"Matches tags only" hides them', !idx.rows.filter(A.plantFilter(Object.assign({ inStock: true, taggedOnly: true }, item7({ deer: 'heavy' }).q))).some(r => /Untagged/.test(r.variety)));
check('picker season choice no longer hides plants', idx.rows.filter(A.plantFilter(Object.assign({ inStock: true }, item7({ seasons: ['Sp'] }).q))).some(r => r.variety === 'Boxwood Test'));
check('picker ranks a season match above a plain match', A.plantFit(item7({ seasons: ['Sp'] }).q, idx.byVar['Rhododendron Test'][0]) > A.plantFit(item7({ seasons: ['Sp'] }).q, idx.byVar['Boxwood Test'][0]));

// ---- 8. the planting brief (proposal, Homeworks, crew) ----
const b0 = A.plantBrief(item({ bed: '' }));
check('untouched defaults are not written as site facts', b0.theme === '' && b0.site.length === 0 && b0.bed === 0, b0);
const b1 = A.plantBrief(item({ sun: 'F', deer: 'heavy', water: 'low', height: 'medium', seasons: ['Su', 'Sp'], evergreen: true, theme: 'formal', bed: '180' }));
check('theme name is carried', b1.theme === 'Formal and clipped', b1);
check('site answers read in plain words', b1.site.join(' | ') === 'full sun | heavy deer pressure | drought tolerant | kept under about 6 ft | spring and summer colour | evergreen', b1.site.join(' | '));
check('bed area is carried', b1.bed === 180);
check('a default that was tapped on purpose is written', A.plantBrief(Object.assign(item({}), { qset: { sun: true, deer: true } })).site.join(' | ') === 'part sun | some deer pressure');

// ---- 9. price behaviour ----
const lot = (v, q) => [{ variety: v, qty: q, pick: A.picksFor(v) }];
check('more plants never cost less', [1, 3, 6, 12, 30, 80].map(q => price(lot('Boxwood Test', q)).sell).every((x, i, a) => i === 0 || x >= a[i - 1]));
check('a higher level never costs less', (() => { const p = lot('Rhododendron Test', 5); return price(p, 'F').sell <= price(p, 'S').sell && price(p, 'S').sell <= price(p, 'P').sell; })());
check('quantity breaks lower the unit price', (() => { const a = price(lot('Lavender Test', 9)).mat / 9, b2 = price(lot('Lavender Test', 10)).mat / 10; return b2 < a; })());

// ---- 10. pot sizes as Green Thumb writes them ----
PLset(STOCK());
const one = (v, t) => A.plantRow({ variety: v, pick: A.picksFor(v) }, t || 'S');
check('a 10 cm pot is the smallest size, not a 10 gallon one', A.PIDX().byVar['Vinca Plug'].map(r => r.pot).join() === '10 cm,#1', A.PIDX().byVar['Vinca Plug'].map(r => [r.pot, r.n]));
check('Premier never picks a 10 cm plug over the #1', one('Vinca Plug', 'P').pot === '#1' && one('Vinca Plug', 'F').pot === '#1', [one('Vinca Plug', 'F').pot, one('Vinca Plug', 'P').pot]);
const plug = price([{ variety: 'Vinca Plug', qty: 12, pick: { F: '10 cm|', S: '10 cm|', P: '10 cm|' } }]), gal = price(lot('Heuchera Test', 12));
check('10 cm plugs are planted as small plants, not as trees', plug.parts.length === 1 && plug.parts[0].sid === 474944 && plug.lab <= gal.lab + 0.001, plug.parts);
const half = price(lot('Sedum Half', 12));
check('a #1/2 pot is planted as a small plant', half.parts.length === 1 && half.parts[0].sid === 474944, half.parts);
const graft = price(lot('Cherry Grafted', 2));
check('"#10 Graft" is a 10 gallon plant: tree planting, no large-stock flag', graft.parts[0].sid === 474945 && !graft.flags.some(f => /large stock/.test(f)), graft.flags);
const PH = gal => E.PLANTING.hours.find(([g]) => g >= gal)[1]; // hours to plant one pot of that size, from the engine's table
check('planting times average the job-calibrated 0.315 h on the usual mix of pots (57% #1, 23% #2, 16% #3, 4% #7)', Math.abs(0.57 * PH(1) + 0.23 * PH(2) + 0.16 * PH(3) + 0.04 * PH(7) - 0.315) < 0.01, 0.57 * PH(1) + 0.23 * PH(2) + 0.16 * PH(3) + 0.04 * PH(7));
check('"#10 Graft" gets the 10 gallon planting hours', Math.abs(graft.ph - 2 * PH(10)) < 1e-9 && Math.abs(graft.lab - 2 * PH(10) * 80) < 1e-9, [graft.ph, graft.lab]);
check('ball-and-burlap stock is flagged as large stock', price(lot('Spruce Big', 1)).flags.some(f => /large stock/.test(f)));
check('"#20 - 4-6 ft" reads as a 20 gallon pot and is flagged as large stock', A.PIDX().byVar['Maple Twenty'][0].n === 20 && price(lot('Maple Twenty', 1)).flags.some(f => /large stock/.test(f)), A.PIDX().byVar['Maple Twenty'][0].n);
check('sizes never step down from Foundation to Premier', A.PIDX().rows.every(r => { const p = { variety: r.variety, pick: A.picksFor(r.variety) }; const a = ['F', 'S', 'P'].map(t => A.plantRow(p, t).n); return a[0] <= a[1] && a[1] <= a[2]; }));
// two rows of one plant with the same pot and size (one per nursery location)
PLset(STOCK().concat([row('Boxwood Test', 'General', '#2', '-', 15, 17, ['P', 'R', 'M', 'S', 'Y', ''])]));
const twin = { variety: 'Boxwood Test', qty: 3, pick: { F: '#2||2', S: '#2||2', P: '#2||2' } };
check('twin rows get their own key', A.plantRow(twin, 'S').qty === 15, A.plantRow(twin, 'S'));
PLset(STOCK());
check('when the twin row goes, the plant falls back to the first row of that pot instead of reading as gone', A.plantRow(twin, 'S').qty === 60 && !A.plantRow(twin, 'S').gone, A.plantRow(twin, 'S'));

// ---- 11. labour by pot size, one minimum, large stock, install kit ----
PLset(STOCK());
const near = (a, b) => Math.abs(a - b) < 1e-6;
const l30 = price(lot('Lavender Test', 30));
check('30 #1 plants: the #1 time each at $80', near(l30.lab, 30 * PH(1) * 80) && near(l30.ph, 30 * PH(1)), [l30.lab, l30.ph]);
check('a #7 is priced at the #7 time', near(price(lot('Rhododendron Test', 10), 'P').lab, 10 * PH(7) * 80), price(lot('Rhododendron Test', 10), 'P').lab);
check('a bigger pot costs more to plant', (() => { const a = ['F', 'S', 'P'].map(t => price(lot('Rhododendron Test', 10), t).lab); return a[0] < a[1] && a[1] < a[2]; })());
const mixed = price([{ variety: 'Lavender Test', qty: 2, pick: A.picksFor('Lavender Test') }, { variety: 'Maple Test', qty: 1, pick: A.picksFor('Maple Test') }]);
check('small and large plants are two parts of one planting item', mixed.parts.length === 2 && near(mixed.lab, mixed.parts.reduce((a, p) => a + p.lab, 0)), [mixed.lab, mixed.parts]);
const tiny = price([{ variety: 'Lavender Test', qty: 2, pick: A.picksFor('Lavender Test') }]);
check('one minimum for the whole planting item', near(tiny.lab, 80), tiny.lab);
check('the minimum charge budgets an hour', near(tiny.ph, 1), tiny.ph);
check('above the minimum the labour is the sum of the plants', near(price([{ variety: 'Lavender Test', qty: 20, pick: A.picksFor('Lavender Test') }, { variety: 'Maple Test', qty: 2, pick: A.picksFor('Maple Test') }]).lab, 20 * PH(1) * 80 + 2 * PH(10) * 80));
const bigNo = price(lot('Spruce Big', 2));
check('large stock with no hours blocks sending', bigNo.flags.some(f => BLOCK.test(f) && /large stock/.test(f)) && near(bigNo.lab, 80), bigNo.flags);
const bigYes = price([{ variety: 'Spruce Big', qty: 2, hrs: '2.5', pick: A.picksFor('Spruce Big') }]);
check('large stock with hours typed in is priced from them and unblocked', near(bigYes.lab, 2 * 2.5 * 80) && !bigYes.flags.some(f => BLOCK.test(f)), [bigYes.lab, bigYes.flags]);
check('hours typed on a normal pot are ignored', near(price([{ variety: 'Lavender Test', qty: 30, hrs: '9', pick: A.picksFor('Lavender Test') }]).lab, 30 * PH(1) * 80));
const k10 = price(lot('Lavender Test', 10));
check('install kit: bone meal and fertilizer by pot size, sold as product', k10.mats.filter(m => m.kit).length === 2 && near(k10.kit, 0.3 * 6.83 * 1.25 + 0.3 * 7.35 * 1.25), k10.kit);
check('the kit is part of the price', near(k10.mat, 10 * 8 * 0.95 * 1.4 + k10.kit), [k10.mat, k10.kit]);
const noKit = E.pricePlanting({ kind: 'planting', kit: false, plants: lot('Lavender Test', 10) }, 'S', { level: 1, f: {} }, A.PIDX());
check('the kit can be switched off on the item', noKit.kit === 0 && !noKit.mats.some(m => m.kit) && near(noKit.mat, 10 * 8 * 0.95 * 1.4), noKit.mat);
check('a bigger pot gets more of the kit', price(lot('Rhododendron Test', 1), 'P').kit > price(lot('Rhododendron Test', 1), 'F').kit);
check('an item with only the kit and no plants still reads as empty', E.pricePlanting({ kind: 'planting', plants: [] }, 'S', { level: 1, f: {} }, A.PIDX()).flags.includes('No plants picked'));
// the master's own figures win over the built-in ones
const E2 = OCE.Engine(Object.assign({}, M, { materials: [{ id: 'PAX-005', name: 'Master fertilizer', unit: 'kg', landed: 10, markup: 0.5 }], factor_tasks: { ground: ['PLANT-'] }, factors: { ground: { normal: 1, rock: 1.75 } } }));
const k2 = E2.pricePlanting({ kind: 'planting', plants: lot('Lavender Test', 10) }, 'S', { level: 1, f: {} }, A.PIDX());
check('the kit fertilizer takes its price and markup from the master when it has the product', near(k2.kit, 0.3 * 6.83 * 1.25 + 0.3 * 10 * 1.5), k2.kit);
check('rocky ground scales planting labour', near(E2.pricePlanting({ kind: 'planting', plants: lot('Lavender Test', 30) }, 'S', { level: 1, f: { ground: 'rock' } }, A.PIDX()).lab, 30 * PH(1) * 80 * 1.75));
const E3 = OCE.Engine(Object.assign({}, M, { planting: { hours: [[15, 0.5]], min: 50 } }));
check('a planting table in the master replaces the built-in rates', near(E3.pricePlanting({ kind: 'planting', plants: lot('Lavender Test', 30) }, 'S', { level: 1, f: {} }, A.PIDX()).lab, 30 * 0.5 * 80));

// ---- 12. levels: how finished the bed is on day one ----
PLset(STOCK());
PLset(STOCK2());
const lvPlan = A.buildPlan(item({ bed: 240 }), 8).plants;
const nonF = lvPlan.filter(p => p.role !== 'feature'), featL = lvPlan.filter(p => p.role === 'feature');
check('every planned plant carries a quantity for each level', lvPlan.every(p => p.qt && ['F', 'S', 'P'].every(t => Number.isInteger(p.qt[t]))), lvPlan.map(p => p.qt));
check('spacing tightens by level: Foundation fewest, Premier most', nonF.length > 0 && nonF.every(p => p.qt.F <= p.qt.S && p.qt.S <= p.qt.P) && nonF.reduce((a, p) => a + p.qt.F, 0) < nonF.reduce((a, p) => a + p.qt.P, 0), nonF.map(p => p.qt));
check('feature plants are Premier only', featL.length > 0 && featL.every(p => p.qt.F === 0 && p.qt.S === 0 && p.qt.P > 0), featL.map(p => p.qt));
check('perennials and groundcovers are one size on every level', lvPlan.filter(p => p.role === 'small').every(p => p.pick.F === p.pick.S && p.pick.S === p.pick.P));
PLset(STOCK());
check('shrubs step up in size by level', (() => { const p = { variety: 'Rhododendron Test', pick: ctx.api.levelPicks('Rhododendron Test', 'shrub') }; return ['F', 'S', 'P'].map(t => A.plantRow(p, t).pot).join() === '#2,#3,#7'; })());
// the finish and staking are priced from the master's own products and services
const M4 = Object.assign({}, M, {
  materials: [{ id: 'OC-SOI', name: 'Garden blend', unit: 'yd³', landed: 82.39, markup: 0.3 }, { id: 'MUL-002', name: 'Fine Dark Bark', unit: 'yd³', landed: 63, markup: 0.35 }, { id: 'PAX-001', name: 'Tree stake', unit: 'each', landed: 4.21, markup: 0.25 }, { id: 'PAX-002', name: 'Tree tie', unit: 'each', landed: 1.61, markup: 0.25 }],
  services: M.services.concat([{ id: 474941, name: 'Garden Soil Top-Up', unit: 'yd³', min: 80, base: 80, base_ph: 1, above: 1, inc: 0.25, inc_price: 20, inc_ph: 0.25 }, { id: 474938, name: 'Garden Bed Refresh', unit: 'yd³', min: 80, base: 120, base_ph: 1.5, above: 1, inc: 0.25, inc_price: 30, inc_ph: 0.375 }]),
  tasks: M.tasks.concat([{ id: 'TREE-STAKES', bh: [0.5, 0.625, 0.833] }]),
});
const E4 = OCE.Engine(M4), P4 = (it2, t) => E4.pricePlanting(it2, t, { level: 1, f: {} }, A.PIDX());
const lvItem = extra => Object.assign({ kind: 'planting', lv: 2, q: { bed: 200 }, plants: [{ variety: 'Rhododendron Test', qty: 4, qt: { F: 3, S: 4, P: 5 }, role: 'shrub', pick: ctx.api.levelPicks('Rhododendron Test', 'shrub') }, { variety: 'Heuchera Test', qty: 10, qt: { F: 8, S: 10, P: 12 }, role: 'small', pick: ctx.api.levelPicks('Heuchera Test', 'small') }, { variety: 'Maple Test', qty: 1, qt: { F: 0, S: 0, P: 1 }, role: 'feature', pick: A.picksFor('Maple Test') }] }, extra);
const lF = P4(lvItem(), 'F'), lS = P4(lvItem(), 'S'), lP = P4(lvItem(), 'P');
check('each level uses its own quantities', lF.mats.filter(m => m.id === 'GTN').map(m => m.q).join() === '3,8' && lS.mats.filter(m => m.id === 'GTN').map(m => m.q).join() === '4,10' && lP.mats.filter(m => m.id === 'GTN').map(m => m.q).join() === '5,12,1', [lF, lS, lP].map(x => x.mats.filter(m => m.id === 'GTN').map(m => m.q)));
check('the levels price as a ladder', lF.sell < lS.sell && lS.sell < lP.sell, [lF.sell, lS.sell, lP.sell]);
const soilYd = 200 * 1 / 12 / 27, mulchYd = 200 * 3 / 12 / 27;
check('Foundation has no soil or mulch finish', !lF.mats.some(m => m.fin) && lF.finish === 0);
check('Signature lays 1 in of soil and 3 in of mulch over the bed at the master prices', near(lS.mats.find(m => m.fin === 'soil').q, soilYd) && near(lS.mats.find(m => m.fin === 'mulch').q, mulchYd) && near(lS.finish, soilYd * (82.39 * 1.3 + 80) + mulchYd * (63 * 1.35 + 120)), lS.finish);
check('the finish adds its own labour hours', near(lS.ph - P4(lvItem({ finish: false }), 'S').ph, soilYd * 1 + mulchYd * 1.5));
check('the finish can be switched off', !P4(lvItem({ finish: false }), 'P').mats.some(m => m.fin));
const noBed = P4(lvItem({ q: {} }), 'S');
check('no bed area: the finish is left out and said so, without blocking', !noBed.mats.some(m => m.fin) && noBed.flags.some(f => /soil and mulch finish is not priced/.test(f)) && !noBed.flags.some(f => BLOCK.test(f)), noBed.flags);
check('planting items made before the level rework are not given the finish', !P4(Object.assign(lvItem(), { lv: undefined }), 'S').mats.some(m => m.fin));
const stk = P4(lvItem({ stakes: true }), 'P'), nostk = P4(lvItem(), 'P');
check('staking: two stakes, two ties and half an hour per tree', stk.mats.filter(m => m.stake).map(m => m.q).join() === '2,2' && near(stk.lab - nostk.lab, 0.5 * 80) && near(stk.mat - nostk.mat, 2 * 4.21 * 1.25 + 2 * 1.61 * 1.25), [stk.lab - nostk.lab, stk.mat - nostk.mat]);
check('staking only where there is a tree', !P4(lvItem({ stakes: true }), 'S').mats.some(m => m.stake));
check('quantities typed as text are cleaned per level', (() => { const it2 = lvItem(); it2.plants[0].qt = { F: '3', S: ' 4 ', P: '5.9' }; const r = E4.priceItem(it2, 'P', { level: 1, hourly: 'flat', f: {} }, A.PIDX()); return r.parts[0].mats.find(m => m.name === 'Rhododendron Test').q === 5; })());
check('a hand-picked plant has one quantity on every level', ['F', 'S', 'P'].every(t => P4({ kind: 'planting', lv: 2, q: {}, finish: false, plants: lot('Lavender Test', 7) }, t).mats[0].q === 7));

// ---- 13. hedge builder ----
check('heights are read from the stock list size', [['5-6 ft', 5.5], ['6 ft+', 6], ['3ft', 3], ['4 ft. +', 4], ['8 - 9 ft', 8.5], ['3m+', 9.8], ['2.5 m', 8.2], ['3 cm / 10 ft', 10], ["4-5'", 4.5], ['', null], ['-', null], ['5 cm', null], ['Small', null]].every(([x, h]) => A.sizeFt(x) === h), ['5-6 ft', '3m+', '2.5 m', '3 cm / 10 ft', '5 cm'].map(A.sizeFt));
const HSTOCK = () => [
  row("Thuja plicata 'Excelsa'", 'Conifer', '#2', '2-3 ft', 500, 18), row("Thuja plicata 'Excelsa'", 'Conifer', '#3', '4 ft', 200, 25), row("Thuja plicata 'Excelsa'", 'Conifer', '#7', '6 ft+', 300, 41),
  row("Thuja plicata 'Excelsa'", 'Conifer', '#15', '7 ft', 4, 55), row("Thuja plicata 'Excelsa'", 'Conifer', '#20', '8-9 ft', 100, 92), row("Thuja plicata 'Excelsa'", 'Conifer', '#45', 'Standard Top Worked', 50, 195),
  row('Prunus lusitanica Test', 'General', '#2', '2 ft+', 300, 20), row('Prunus lusitanica Test', 'General', '#7', 'Standard 6 ft / 2.5-3 ft STD', 80, 85),
  row("Buxus 'Green Test'", 'General', '#2', '', 100, 18), row("Buxus 'Green Test'", 'General', '#5', '', 70, 35), row("Buxus sempervirens 'Variegata'", 'General', '#1', '', 100, 12),
  row("Cupressocyparis x leylandii 'One'", 'Conifer', '#7', '6 ft', 100, 47), row("Cupressocyparis x leylandii 'Two'", 'Conifer', '#2', '4 ft', 100, 21), row("Cupressocyparis x leylandii 'Two'", 'Conifer', '#7', '6-8 ft', 100, 47),
  row('Taxus x media Test', 'Conifer', '#20', '5 ft', 40, 120),
];
PLset(HSTOCK()); A.setPal(PALETTE);
const HK = id => A.hedgeKinds().find(k => k.id === id);
const mkHedge = (hd, q) => { const it2 = { kind: 'planting', lv: 2, pick: 'S', plants: [], hedge: Object.assign({ len: 40, h: 6, kind: 'excelsa', variety: '' }, hd), q: Object.assign({ sun: 'P', deer: 'some' }, q) }; it2.res = A.hedgeApply(it2); return it2; };
check('the palette lists hedge plants, each tied to a palette plant', A.hedgeKinds().length >= 6 && A.hedgeKinds().every(k => PALETTE.entries.some(e => e.id === k.pe) && k.sp > 0 && k.grow > 0 && k.h[0] < k.h[1] && k.facts.length >= 2));
check('the count comes from the length and the spacing, with an end plant', A.hedgeCount(40, HK('excelsa')) === 15 && A.hedgeCount(40, HK('boxwood')) === 33 && A.hedgeCount(2, HK('excelsa')) === 2 && A.hedgeCount(0, HK('excelsa')) === 0);
const hx = mkHedge({});
const hl = hx.plants[0], hrow = t => A.plantRow(hl, t);
check('a hedge is one plant line with the same count on every level', hx.plants.length === 1 && hl.hg === 'excelsa' && hl.layer === 'hedge' && ['F', 'S', 'P'].every(t => hl.qt[t] === 15), hx.plants);
check('levels are plant sizes: Foundation small, Premier at the height asked for', hrow('F').pot === '#2' && hrow('S').pot === '#3' && hrow('P').pot === '#7', ['F', 'S', 'P'].map(t => hrow(t).pot));
check('large stock, standards and sizes without enough stock are not picked', !['F', 'S', 'P'].some(t => ['#15', '#20', '#45'].includes(hrow(t).pot)));
check('years to the height asked for come from the growth rate', ['F', 'S', 'P'].map(t => A.hedgeInfo(hx, t).yrs).join() === '2,1,0', ['F', 'S', 'P'].map(t => A.hedgeInfo(hx, t)));
check('the hedge strip sets the area for the soil and mulch', +hx.q.bed === 120);
const hp = t => P4(hx, t);
check('a hedge prices through the planting engine with no flags', ['F', 'S', 'P'].every(t => hp(t).sell > 0 && !hp(t).flags.length), hp('S').flags);
check('hedge levels climb in price', hp('F').sell < hp('S').sell && hp('S').sell < hp('P').sell, ['F', 'S', 'P'].map(t => hp(t).sell));
check('Foundation has no soil or mulch; Signature and Premier do', !hp('F').mats.some(m => m.fin) && hp('S').mats.filter(m => m.fin).length === 2 && hp('P').mats.filter(m => m.fin).length === 2);
check('a longer hedge never costs less', [10, 20, 40, 80, 160].map(len => P4(mkHedge({ len }), 'S').sell).every((v, i, l) => !i || v >= l[i - 1]));
const hTall = mkHedge({ h: 10 });
check('a height no rated size reaches takes the tallest and says how long', A.plantRow(hTall.plants[0], 'P').pot === '#7' && A.hedgeInfo(hTall, 'P').yrs === 2, A.hedgeInfo(hTall, 'P'));
const hLow = mkHedge({ kind: 'boxwood', h: 2, len: 20 });
check('a plant with no listed height gets a usual height for its pot, marked as an estimate', hLow.plants[0].variety === "Buxus 'Green Test'" && A.hedgeInfo(hLow, 'F').est === true && A.hedgeInfo(hLow, 'F').h0 === 0.75 && A.hedgeInfo(hLow, 'F').yrs === 4, A.hedgeInfo(hLow, 'F'));
check('a variety the hedge kind rules out is never used', !A.hedgeVarieties(HK('boxwood')).some(x => /Variegata/.test(x.v)));
const hOne = mkHedge({ kind: 'laurel' });
check('one size in stock: every level plants it, and the standard form is left out', ['F', 'S', 'P'].every(t => A.plantRow(hOne.plants[0], t).pot === '#2') && hOne.plants[0].qt.S === 17);
check('with one size the levels still differ by the soil and mulch', P4(hOne, 'F').sell < P4(hOne, 'S').sell && near(P4(hOne, 'S').sell, P4(hOne, 'P').sell));
const hLey = mkHedge({ kind: 'leyland' });
check('among varieties the one with the most sizes is planted; another can be asked for', hLey.plants[0].variety === "Cupressocyparis x leylandii 'Two'" && mkHedge({ kind: 'leyland', variety: "Cupressocyparis x leylandii 'One'" }).plants[0].variety === "Cupressocyparis x leylandii 'One'");
check('a hedge plant with only large stock is not offered', A.hedgeVarieties(HK('yew')).length === 0 && mkHedge({ kind: 'yew' }).res.err && mkHedge({ kind: 'yew' }).plants.length === 0);
check('no length or no plant: nothing is added and the reason is given', mkHedge({ len: '' }).res.err === 'Enter the hedge length' && mkHedge({ kind: '' }).res.err === 'Choose a hedge plant');
const hMix = mkHedge({}); hMix.plants.push({ variety: "Buxus 'Green Test'", qty: 3, pick: A.picksFor("Buxus 'Green Test'") }); hMix.hedge.len = 80; A.hedgeApply(hMix);
check('changing the length rebuilds the hedge line and keeps plants added by hand', hMix.plants.length === 2 && hMix.plants.find(p => p.hg).qt.S === 28 && hMix.plants.some(p => !p.hg && p.qty === 3) && +hMix.q.bed === 240);
check('the brief names the hedge', A.plantBrief(hx).hedge === '40 ft of Excelsa cedar, to be kept at about 6 ft' && A.plantBrief(item({})).hedge === '');
check('the outputs say what goes in and when the hedge is at height', A.hedgeLine(hx, 'F') === '15 Excelsa cedar along 40 ft, planted 3 ft apart' && A.hedgeWhen(hx, 'F') === 'Plants go in about 2.5 ft tall and typically reach 6 ft in about 2 years with regular watering' && A.hedgeWhen(hx, 'P') === 'Plants go in about 6 ft tall: at the 6 ft height from day one', [A.hedgeLine(hx, 'F'), A.hedgeWhen(hx, 'F'), A.hedgeWhen(hx, 'P')]);
check('a height the plant does not grow to gets no time to height', (() => { const o = mkHedge({ kind: 'boxwood', h: 8, len: 20 }); return A.hedgeInfo(o, 'S').yrs === null && A.hedgeInfo(o, 'S').over === true && A.hedgeWhen(o, 'S') === 'Plants go in about 1 ft tall'; })());

// hedge plants have a least planting time by height: a tall cedar in a small pot takes longer than its pot says
const hH = (it2, t) => P4(it2, t).mats.find(m => m.id === 'GTN');
check('the least planting time by height: 4 ft 0.5 h, 5 ft 0.625, 6 ft 0.83, 7 ft 1.25; none below 4 ft or without a height', [[3.9, 0], [4, 0.5], [5.5, 0.625], [6, 0.83], [9, 1.25], [null, 0]].every(([ft, h]) => E4.hedgeFloor(ft) === h));
const HF = E4.PLANTING.hedge_factor;
check('hedge plants carry the hedge factor on their planting time', HF > 1 && HF <= 1.3, HF);
check('a short hedge plant takes its pot rate times the hedge factor', near(hH(hx, 'F').h, PH(2) * HF) && !hH(hx, 'F').floor, hH(hx, 'F').h);
check('a 4 ft hedge plant in a #3 pot takes the height minimum, not the pot rate', near(hH(hx, 'S').h, 0.5 * HF) && hH(hx, 'S').floor === true, hH(hx, 'S').h);
check('a 6 ft hedge plant in a #7 pot takes the height minimum', near(hH(hx, 'P').h, 0.83 * HF) && near(P4(hx, 'P').parts.find(x => x.sid === 474944).ph, 15 * 0.83 * HF), [hH(hx, 'P').h, P4(hx, 'P').parts.map(x => [x.sid, x.ph])]);
check('the same plant picked by hand on a planting item keeps its pot rate', (() => { const k = A.plantRow(hx.plants[0], 'P').k, it2 = { kind: 'planting', lv: 2, q: {}, finish: false, plants: [{ variety: "Thuja plicata 'Excelsa'", qty: 15, pick: { F: k, S: k, P: k } }] }; return near(hH(it2, 'P').h, PH(7)) && P4(it2, 'P').lab < P4(Object.assign({}, hx, { finish: false }), 'P').lab; })());

// ---- 14. names, photos, bloom calendar, care notes, calibration ----
PLset(STOCK2()); A.setPal(PALETTE);
A.setPP({ pics: { 'Choisya ternata': 'plants/choisya.jpg' }, names: { 'Choisya ternata': 'Mexican orange blossom' }, epics: { lavender: 'plants/p-lavender.jpg', 'no-such': 'x.jpg' } });
check('every palette plant has an everyday name in natural order', PALETTE.entries.every(e => e.cn && !/, /.test(e.cn)) && PALETTE.entries.find(e => e.id === 'cedar-western-red').cn === 'Western red cedar' && PALETTE.entries.find(e => e.id === 'fern-western-sword').cn === 'Western sword fern');
check('everyday name: our label, then the name in brackets, then the palette name; codes in brackets are ignored', A.plainName('Choisya ternata') === 'Mexican orange blossom' && A.plainName("Taxus x media 'Hicksii' (Hicks Yew)") === 'Hicks Yew' && A.plainName("Lavandula angustifolia 'Theta'") === 'Lavender' && A.plainName("Heuchera 'Purple' (TNHEUNE)") !== 'TNHEUNE' && A.plainName('Unknownus plantus') === '', ['Choisya ternata', "Lavandula angustifolia 'Theta'", "Heuchera 'Purple' (TNHEUNE)"].map(A.plainName));
check('a plant with no photo of its own shows the photo of its palette plant', A.plantPic('Choisya ternata') === 'plants/choisya.jpg' && A.plantPic("Lavandula angustifolia 'Theta'") === 'plants/p-lavender.jpg' && A.plantPic('Unknownus plantus') === '', [A.plantPic("Lavandula angustifolia 'Theta'")]);
const bm = x => { const m = A.bloomMonths(x); return [[...m.b].sort((a, b) => a - b).join(), [...m.o].sort((a, b) => a - b).join()]; };
check('bloom notes become months, wrapping over the new year', bm('Apr-Jun')[0] === '3,4,5' && bm('May')[0] === '4' && bm('Dec-Apr')[0] === '0,1,2,3,11' && bm('Sep-Mar')[0] === '0,1,2,8,9,10,11' && bm('Mar-May or Aug-Oct')[0] === '2,3,4,7,8,9' && bm('-')[0] === '' && bm('foliage')[0] === '', ['Apr-Jun', 'Dec-Apr', 'Sep-Mar', 'Mar-May or Aug-Oct'].map(bm));
check('berries, stems, bark and fall colour count as other colour, not flower', bm('Apr-May, winter berries').join('|') === '3,4|0,1,11' && bm('bark, fall colour').join('|') === '|0,1,8,9,10,11' && bm('fall colour')[1] === '8,9,10');
check('months read as ranges', A.monthRanges(new Set([2, 3, 4])) === 'March to May' && A.monthRanges(new Set([11, 0, 1, 5])) === 'June and December to February' && A.monthRanges(new Set([6])) === 'July' && A.monthRanges(new Set()) === '' && A.monthRanges(new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])) === 'all year', [A.monthRanges(new Set([11, 0, 1, 5]))]);
const calPlan = item({ sun: 'F' }, { plants: A.buildPlan(item({ sun: 'F' }), 7).plants });
const calRows = A.plantCal(calPlan, 'S');
check('the bloom calendar has a row for every plant on the level, named for the client', calRows.length === calPlan.plants.filter(p => A.plQty(p, 'S') > 0).length && calRows.every(r => r.name && r.b instanceof Set) && calRows.some(r => r.b.size > 0) && calRows.some(r => r.ev), calRows.map(r => [r.name, [...r.b]]));
check('Premier-only plants are not on the Signature calendar', A.plantCal(calPlan, 'P').length >= calRows.length);
check('the months in flower are summed for the estimate text', typeof A.bloomSpan(calPlan, 'S') === 'string' && A.bloomSpan(calPlan, 'S').length > 0 && A.bloomSpan(item({}), 'S') === '', A.bloomSpan(calPlan, 'S'));
check('a plant outside the palette takes its months from the stock list season', (() => { PLset(STOCK()); const it2 = { kind: 'planting', lv: 2, q: {}, plants: lot('Lavender Test', 3) }; const r = A.plantCal(it2, 'S')[0]; PLset(STOCK2()); return [...r.b].sort((a, b) => a - b).join() === '5,6,7' && r.ev === true && r.name === 'Lavender Test'; })());
check('plant lines for the client lead with the everyday name', (() => { const it2 = { kind: 'planting', lv: 2, q: {}, plants: [{ variety: 'Choisya ternata', qty: 3, pick: A.picksFor('Choisya ternata') }, { variety: "Buxus 'Gamma'", qty: 2, pick: A.picksFor("Buxus 'Gamma'") }] }; const b = A.plantBullets(it2, 'S'); return /^Mexican orange blossom \(Choisya ternata\), #\d/.test(b[0]) && /^Boxwood \(Buxus 'Gamma'\), #\d/.test(b[1]); })());
check('hand watering gets the watering schedule; irrigation does not; both get the substitution note', A.plantCare({ q: { irr: 'no' } }).water.length === 5 && A.plantCare({ q: { irr: 'yes' } }).water.length === 0 && A.plantCare({ q: {} }).notes.length === 1 && /closest match in the same size/.test(A.plantCare({ q: {} }).notes[0]));
// planting hours follow the calibration from real jobs, under the planting service
PLset(STOCK());
const calIt = { kind: 'planting', lv: 2, q: {}, finish: false, kit: false, plants: lot('Lavender Test', 40) };
const noCal = E4.pricePlanting(calIt, 'S', { level: 1, f: {} }, A.PIDX()), withCal = E4.pricePlanting(calIt, 'S', { level: 1, f: {}, cal: { 474944: 1.25 } }, A.PIDX());
check('calibration from real planting jobs scales planting hours and labour, not the plants', near(withCal.ph, noCal.ph * 1.25) && near(withCal.lab, noCal.lab * 1.25) && withCal.cal === 1.25 && !noCal.cal && near(withCal.mats[0].sell, noCal.mats[0].sell), [noCal.ph, withCal.ph]);
check('a calibration for another service leaves planting alone', near(E4.pricePlanting(calIt, 'S', { level: 1, f: {}, cal: { 474938: 2 } }, A.PIDX()).lab, noCal.lab));

// ---- 15. photos: every picture named in the data is in the repo and in the offline list ----
const PICS = JSON.parse(fs.readFileSync(path.join(R, 'data/plantpics.json'), 'utf8')), SW = fs.readFileSync(path.join(R, 'sw.js'), 'utf8');
const picFiles = [...new Set([...Object.values(PICS.pics), ...Object.values(PICS.epics || {}), ...Object.values(PICS.themes).flat(), ...PICS.pairs.flatMap(g => g.options.map(o => o.img)), ...PALETTE.hedges.map(h => h.img)].filter(Boolean))];
check('every plant and theme picture exists in the repo', picFiles.every(f => fs.existsSync(path.join(R, f))), picFiles.filter(f => !fs.existsSync(path.join(R, f))));
check('every plant and theme picture is saved for offline use', picFiles.every(f => SW.includes("'" + f + "'")), picFiles.filter(f => !SW.includes("'" + f + "'")));
check('every file in the offline list exists (a missing one stops the app installing)', (SW.match(/const CORE = \[([^\]]*)\]/)[1].match(/'[^']+'/g) || []).map(x => x.slice(1, -1)).filter(x => x !== './').every(f => fs.existsSync(path.join(R, f))));
check('photos by palette plant point at palette plants', Object.keys(PICS.epics || {}).length >= 40 && Object.keys(PICS.epics).every(id => PALETTE.entries.some(e => e.id === id)), Object.keys(PICS.epics || {}).filter(id => !PALETTE.entries.some(e => e.id === id)));
check('every credited photo is a photo the app uses', Object.keys(PICS.credits || {}).length >= 13 && Object.keys(PICS.credits).every(f => picFiles.includes(f)), Object.keys(PICS.credits || {}).filter(f => !picFiles.includes(f)));
check('every credit names the work, the author, the source and the licence', Object.values(PICS.credits || {}).every(c => c.n && c.t && c.by && c.via && c.lic && /^https:\/\//.test(c.src) && c.ch));
check('stock garden photos are marked as design inspiration', Object.keys(PICS.tags || {}).length === 3 && Object.keys(PICS.tags).every(f => Object.values(PICS.themes).flat().includes(f) && (PICS.credits[f] || {}).tag === PICS.tags[f]));
check('every theme card leads with a garden photo', Object.values(PICS.themes).every(l => /^icons\/examples\//.test(l[0])), Object.entries(PICS.themes).filter(([k, l]) => !/^icons\/examples\//.test(l[0])).map(x => x[0]));
check('every hedge card has a photo', PALETTE.hedges.every(h => h.img || (h.epic && (PICS.epics || {})[h.pe])), PALETTE.hedges.filter(h => !(h.img || (h.epic && (PICS.epics || {})[h.pe]))).map(h => h.id));
check('photo credits stay off the client screens and are listed in Settings', !/thnote/.test(app) && (app.match(/photoCredits\(/g) || []).length === 2 && /<h2>Photo credits<\/h2>/.test(app));
check('no photo is over 150 KB', picFiles.every(f => fs.statSync(path.join(R, f)).size < 150 * 1024), picFiles.filter(f => fs.statSync(path.join(R, f)).size >= 150 * 1024));

console.log(JSON.stringify({ checked: n, failed: fails }));
process.exit(fails ? 1 : 0);
