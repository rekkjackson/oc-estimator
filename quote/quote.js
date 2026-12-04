/* Outside Concepts instant quote: shared pricing logic (browser: window.OCQ, Node: module.exports).
   Uses the field estimator's engine.js unchanged on the public price file. */
(function (root) {
  'use strict';
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const round10 = n => Math.round(n / 10) * 10;

  // the engine item for one offering at one size
  function item(o, q) {
    const m = {}; m[o.m] = q;
    if (o.lenFromArea && o.m === 'area') m.len = Math.round(o.lenFromArea * Math.sqrt(q));
    if (o.height) m.height = o.height;
    if (o.m === 'zones') m.zones = q;
    const it = o.fam ? { kind: 'family', fam: o.fam, m } : { kind: 'svc', svc: o.svc, m };
    if (o.cfg && o.svc) it.cfg = { [o.svc]: o.cfg };
    return it;
  }
  function tiersOf(o) { return o.fam ? Object.keys(o.tiers) : ['X']; }
  const TIER_NAME = { F: 'Foundation', S: 'Signature', P: 'Premier', X: '' };

  // price one offering; factors f = { condition, slope, access, ground } (only the offering's own factors are used)
  function line(E, o, tier, q, fAll) {
    const f = {}; (o.factors || []).forEach(k => { if (fAll && fAll[k]) f[k] = fAll[k]; });
    const t = o.fam ? (o.tiers[tier] ? tier : tiersOf(o)[0]) : 'X';
    const r = E.priceItem(item(o, q), t, { f, level: 1 }, {});
    const sell = r2(r.sell);
    const out = { id: o.id, name: o.name, tier: t, tierName: TIER_NAME[t], q, unit: (o.size && E.M.sizes ? E.M.sizes[o.size].unit : ''), per: o.per || null,
      sell, range: !!o.range, flags: r.flags.filter(x => !/Measurement missing/.test(x)) };
    if (o.range) { const p = E.M.rangePct || 0.15; out.lo = Math.max(0, round10(sell * (1 - p))); out.hi = round10(sell * (1 + p)); }
    return out;
  }

  function travelFor(P, town) {
    const k = String(town || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(P.travel, k) ? P.travel[k] : null;
  }

  // lines: output of line(); town: key of P.travel
  function totals(P, lines, town) {
    const travel = travelFor(P, town);
    const once = lines.filter(l => !l.range && l.per !== 'visit');
    const visits = lines.filter(l => !l.range && l.per === 'visit');
    const ranges = lines.filter(l => l.range);
    const onceSub = r2(once.reduce((a, l) => a + l.sell, 0));
    const minTop = onceSub > 0 && onceSub < P.job_min ? r2(P.job_min - onceSub) : 0;
    const onceTravel = onceSub > 0 && travel ? travel : 0;
    const oncePre = r2(onceSub + minTop + onceTravel);
    const onceGst = r2(oncePre * P.gst);
    const visitSub = r2(visits.reduce((a, l) => a + l.sell, 0));
    const visitTravel = visitSub > 0 && travel ? travel : 0;
    const visitPre = r2(visitSub + visitTravel);
    const lo = ranges.reduce((a, l) => a + l.lo, 0), hi = ranges.reduce((a, l) => a + l.hi, 0);
    return {
      travel, travelKnown: travel != null,
      once: { lines: once, sub: onceSub, minTop, travel: onceTravel, pre: oncePre, gst: onceGst, total: r2(oncePre + onceGst) },
      visit: { lines: visits, sub: visitSub, travel: visitTravel, pre: visitPre, gst: r2(visitPre * P.gst), total: r2(visitPre * (1 + P.gst)) },
      range: { lines: ranges, lo, hi, loGst: round10(lo * (1 + P.gst)), hiGst: round10(hi * (1 + P.gst)) },
    };
  }

  const api = { item, line, totals, tiersOf, travelFor, TIER_NAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCQ = api;
})(typeof self !== 'undefined' ? self : this);
