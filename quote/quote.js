/* Outside Concepts instant quote: shared pricing logic (browser: window.OCQ, Node: module.exports).
   Uses the field estimator's engine.js unchanged on the public price file, plus the estimator's job-level
   logistics (bulk delivery + fuel by supplier zone, pallet delivery, dump fees, dump runs, travel per appointment)
   and the job minimum on the total — the same rules as the estimator's totals (app.js TOT/logistics). */
(function (root) {
  'use strict';
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const round10 = n => Math.round(n / 10) * 10;
  const TIER_NAME = { F: 'Foundation', S: 'Signature', P: 'Premier', X: '' };

  // the engine item for one offering at one size
  function item(o, q, tier) {
    const m = {}; m[o.m] = q;
    if (o.m === 'area' && o.lenRatio) m.len = Math.max(1, Math.round(o.lenRatio * q));
    else if (o.m === 'area' && o.lenFromArea) m.len = Math.round(o.lenFromArea * Math.sqrt(q));
    if (o.height) m.height = o.height;
    const it = o.fam ? { kind: 'family', fam: o.fam, m, pick: tier } : { kind: 'svc', svc: o.svc, m };
    if (o.cfg && o.svc) it.cfg = { [o.svc]: o.cfg };
    return it;
  }
  function tiersOf(o) { return o.fam ? Object.keys(o.tiers) : ['X']; }
  function pickFactors(o, fAll) { const f = {}; (o.factors || []).forEach(k => { if (fAll && fAll[k]) f[k] = fAll[k]; }); return f; }

  // price one offering at one size (service price only; logistics are added per group in totals)
  function line(E, o, tier, q, fAll) {
    const f = pickFactors(o, fAll);
    const t = o.fam ? (o.tiers[tier] ? tier : tiersOf(o)[0]) : 'X';
    const it = item(o, q, t);
    const r = E.priceItem(it, t, { f, level: 1, hourly: 'flat' }, {});
    const out = { id: o.id, o, name: o.name, tier: t, tierName: TIER_NAME[t], q, per: o.per || null, sell: r2(r.sell), ph: r.ph, range: !!o.range,
      recurring: !!r.recurring, it, f, flags: r.flags.filter(x => !/Measurement missing/.test(x)) };
    if (o.range) { const p = (E.M && E.M.rangePct) || 0.15; out.lo = round10(out.sell * (1 - p)); out.hi = round10(out.sell * (1 + p)); }
    return out;
  }

  const ORGANIC = ['mulch', 'soil'], AGG = ['aggregate', 'stone', 'bedding', 'drainstone'], HARD = ['pavers', 'slabUnits', 'wall', 'edgingBlock', 'border', 'wallCaps'];
  const key = town => String(town || '').trim().toLowerCase();
  function travelFor(P, town) { const k = key(town); return Object.prototype.hasOwnProperty.call(P.travel, k) ? P.travel[k] : null; }

  // job-level delivery, disposal and dump runs for a group of lines (port of the estimator's logistics(); travel separate)
  function logistics(E, P, lines, town) {
    const M = P, zone = (P.zones || {})[key(town)] || 1, vol = { org: 0, agg: 0 }; let hard = false, plants = 0, soilOut = 0, debris = 0, green = 0;
    const mPrice = id => { const m = E.MAT[id]; return m && m.landed != null ? m.landed * (1 + (m.markup || 0)) : 0; };
    lines.forEach(l => {
      E.priceItem(l.it, l.tier, { f: l.f, level: 1, hourly: 'flat' }, {}).parts.forEach(p => {
        (p.mats || []).forEach(m => { const b = (m.slot || '').split('.')[0]; if (m.unit === 'yd³') { if (ORGANIC.includes(b)) vol.org += m.ord || 0; else if (AGG.includes(b)) vol.agg += m.ord || 0; } if (HARD.includes(b) && (m.ord || 0) > 0) hard = true; if (m.id === 'GTN') plants += m.q || 0; });
        (p.tasks || []).forEach(x => { if (x.id.startsWith('EXC-')) soilOut += x.q; if (x.id === 'SOD-REMOVE') soilOut += x.q * 2.5 / 324; if (x.id === 'PATIO-EXC') soilOut += x.q * ((+l.it.m.exc) || 7) / 324; if (x.id === 'PAVER-LIFT') debris += x.q * 3 / 324; });
        if (p.sid === 474947) green += (+l.it.m.count || 0) * 0.5;
      });
    });
    const out = [];
    const truck = (k, label, V) => {
      if (V < 1.5) return; const n = Math.ceil(V / 12), per = V / n, big = per > 6;
      const id = zone === 1 ? (big ? 'BDEL-049' : 'BDEL-048') : zone === 2 ? (big ? 'BDEL-052' : 'BDEL-051') : (big ? 'BDEL-055' : 'BDEL-054');
      const q = zone === 3 ? n * 1.5 : n;
      out.push({ key: k, label: label + ' delivery', q, unit: mPrice(id) }); out.push({ key: k + 'f', label: label + ' fuel surcharge', q, unit: mPrice(big ? 'FUEL-058' : 'FUEL-057') });
    };
    truck('org', 'Soil and mulch', vol.org); truck('agg', 'Gravel and sand', vol.agg);
    if (hard) out.push({ key: 'pal', label: 'Pallet / hardscape delivery', q: 1, unit: mPrice('DEL-011') });
    if (plants >= 15) out.push({ key: 'nur', label: 'Nursery delivery', q: 1, unit: mPrice('DEL-010') });
    if (soilOut >= 0.5) out.push({ key: 'soil', label: 'Dump fee: soil, fill and sod', q: Math.ceil(soilOut * 1.25 * 2) / 2, unit: mPrice('DSP-002') });
    if (debris >= 0.25) out.push({ key: 'conc', label: 'Dump fee: concrete and paver debris', q: Math.ceil(debris * 2) / 2, unit: mPrice('DSP-003') });
    if (green > 0) out.push({ key: 'green', label: 'Dump fee: green waste', q: Math.ceil(green * 2) / 2, unit: mPrice('DSP-001') });
    const loads = ['soil', 'conc', 'green'].reduce((n, k) => { const x = out.find(y => y.key === k); return n + (x ? Math.ceil(x.q / 8 - 1e-9) : 0); }, 0);
    const dr = E.T['DUMP-RUN'];
    if (loads && dr) out.push({ key: 'dumprun', label: 'Dump runs', q: loads, unit: (dr.bh[0]) * M.rates.Standard });
    out.forEach(x => { x.sell = r2(x.q * x.unit); });
    return out;
  }

  // appointments for one-off work: crew-days at the estimator's default crew of 2
  const apptsFor = (P, ph) => ph > 0 ? Math.ceil(ph / ((P.crew || 2) * P.day_bh) - 1e-9) : 0;

  function group(E, P, lines, town, travel, withMin) {
    const sub = r2(lines.reduce((a, l) => a + l.sell, 0));
    if (!lines.length) return { lines, sub: 0, logi: [], logiSum: 0, travel: 0, appts: 0, minTop: 0, pre: 0, gst: 0, total: 0 };
    const logi = logistics(E, P, lines, town), logiSum = r2(logi.reduce((a, x) => a + x.sell, 0));
    const appts = apptsFor(P, lines.reduce((a, l) => a + l.ph, 0)), trav = travel ? r2(travel * Math.max(1, appts)) : 0;
    const base = r2(sub + logiSum + trav);
    const minTop = withMin && base > 0 && base < P.job_min ? r2(P.job_min - base) : 0;
    const pre = r2(base + minTop), gst = r2(pre * P.gst);
    return { lines, sub, logi, logiSum, travel: trav, appts, minTop, pre, gst, total: r2(pre + gst) };
  }

  // lines: output of line(); town: key of P.travel
  function totals(E, P, lines, town) {
    const travel = travelFor(P, town);
    const once = group(E, P, lines.filter(l => !l.range && l.per !== 'visit'), town, travel, true);
    // regular visits: priced per visit with travel per visit; the one-off job minimum does not apply to route visits
    const vl = lines.filter(l => !l.range && l.per === 'visit');
    const vsub = r2(vl.reduce((a, l) => a + l.sell, 0)), vtr = vsub > 0 && travel ? travel : 0, vpre = r2(vsub + vtr);
    const visit = { lines: vl, sub: vsub, travel: vtr, pre: vpre, gst: r2(vpre * P.gst), total: r2(vpre * (1 + P.gst)) };
    const rg = group(E, P, lines.filter(l => l.range), town, travel, false), p = P.rangePct || 0.15;
    const range = Object.assign(rg, { lo: round10(rg.pre * (1 - p)), hi: round10(rg.pre * (1 + p)), loGst: round10(rg.total * (1 - p)), hiGst: round10(rg.total * (1 + p)) });
    return { travel, travelKnown: travel != null, once, visit, range };
  }

  const api = { item, line, totals, tiersOf, travelFor, logistics, apptsFor, TIER_NAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCQ = api;
})(typeof self !== 'undefined' ? self : this);
