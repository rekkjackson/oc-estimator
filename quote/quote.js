/* Outside Concepts instant quote: shared pricing logic (browser: window.OCQ, Node: module.exports).
   Only labour-only maintenance services are priced online, each at its list price from the field estimator's
   engine (engine.js, unchanged). No travel, delivery, fuel, dump or job-minimum add-ons: the online price is the
   service price plus GST. Projects and installs ("book": true) are shown without a price and booked as an
   on-site assessment. ops/quote/parity.js checks every priced service adds no estimator logistics. */
(function (root) {
  'use strict';
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const TIER_NAME = { F: 'Foundation', S: 'Signature', P: 'Premier', X: '' };

  // the engine item for one offering at one size; qf = labour factor (the estimator's site-question factor)
  function item(o, q, tier, qf) {
    const m = {}; m[o.m] = q;
    if (o.m === 'area' && o.lenRatio) m.len = Math.max(1, Math.round(o.lenRatio * q));
    else if (o.m === 'area' && o.lenFromArea) m.len = Math.round(o.lenFromArea * Math.sqrt(q));
    if (o.height) m.height = o.height;
    const it = o.fam ? { kind: 'family', fam: o.fam, m, pick: tier } : { kind: 'svc', svc: o.svc, m };
    if (o.cfg && o.svc) it.cfg = { [o.svc]: o.cfg };
    if (qf && o.svc) it.qf = { [o.svc]: qf };
    return it;
  }
  function tiersOf(o) { return o.fam ? Object.keys(o.tiers) : ['X']; }
  function pickFactors(o, fAll) { const f = {}; (o.factors || []).forEach(k => { if (fAll && fAll[k]) f[k] = fAll[k]; }); return f; }
  const sellOf = (E, it, t, f) => r2(E.priceItem(it, t, { f, level: 1, hourly: 'flat' }, {}).sell);

  // one offering at one size. Booked offerings carry no price.
  function line(E, o, tier, q, fAll, opt) {
    const t = o.fam ? (o.tiers[tier] ? tier : tiersOf(o)[0]) : 'X';
    const base = { id: o.id, o, name: o.name, tier: t, tierName: TIER_NAME[t], q, per: o.per || null, book: !!o.book };
    if (o.book) return base;
    const f = pickFactors(o, fAll), it = item(o, q, t);
    const r = E.priceItem(it, t, { f, level: 1, hourly: 'flat' }, {});
    const out = Object.assign(base, { sell: r2(r.sell), it, f, flags: r.flags.filter(x => !/Measurement missing/.test(x)) });
    // first cut of the season: the estimator's "Long (first cut)" answer, a 1.5x labour factor on that visit
    if (o.firstCut) { out.firstSell = sellOf(E, item(o, q, t, o.firstCut), t, f); out.first = !opt || opt.first !== false; }
    return out;
  }

  function totals(P, lines) {
    const gst = P.gst, priced = lines.filter(l => !l.book);
    const sum = ls => r2(ls.reduce((a, l) => a + l.sell, 0));
    const once = priced.filter(l => l.per !== 'visit');           // one-time and yearly
    const visit = priced.filter(l => l.per === 'visit');
    const oSub = sum(once), vSub = sum(visit);
    const extraFirst = r2(visit.reduce((a, l) => a + (l.first && l.firstSell ? l.firstSell - l.sell : 0), 0));
    const fSub = r2(vSub + extraFirst);
    return {
      once: { lines: once, sub: oSub, gst: r2(oSub * gst), total: r2(oSub * (1 + gst)) },
      visit: { lines: visit, sub: vSub, gst: r2(vSub * gst), total: r2(vSub * (1 + gst)),
        firstExtra: extraFirst, firstSub: fSub, firstTotal: r2(fSub * (1 + gst)) },
      book: lines.filter(l => l.book),
    };
  }

  const api = { item, line, totals, tiersOf, TIER_NAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCQ = api;
})(typeof self !== 'undefined' ? self : this);
