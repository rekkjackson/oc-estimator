/* Typical price ranges for services priced at a site visit or from photos (offerings with "range": true).
   Worked out at build time from the estimator's master with its own engine, then rounded, so the public price file
   carries only these rounded figures and never the rates behind them (build_prices.js; checked again by verify.js).

   For each size picture (sizes.<size>.presets) the range is:
     low  = the lowest level (Foundation) for a normal yard
     high = the next level (Signature) for a normal yard; a service with one level uses an overgrown yard instead
   Premier and unusual yards are talked through at the visit. One-time work is never below the job minimum.
   Projects ("startsAt" in offerings.json) are not worked out here: those figures come from past estimates. */
'use strict';
const path = require('path');
const Q = require(path.join(__dirname, '../../quote/quote.js'));

// round down (low) or up (high) to a step that suits the amount
const step = v => v < 100 ? 5 : v < 500 ? 10 : v < 2000 ? 25 : 50;
const down = v => Math.floor(v / step(v)) * step(v);
const up = v => Math.ceil(v / step(v)) * step(v);

// E: an engine on the FULL master; P: anything with job_min (master or public file); o: one offering; sizes: sizes table
function rangeOf(E, P, o, sizes) {
  const tiers = Q.tiersOf(o), lo = tiers[0], hi = tiers.length > 1 ? tiers[1] : tiers[0];
  const heavy = tiers.length === 1 && (o.factors || []).includes('condition') ? { condition: 'heavy' } : {};
  const sell = (t, q, f) => E.priceItem(Q.item(o, q, t, 0), t, { f, level: 1, hourly: 'flat' }, {}).sell;
  const floor = v => o.per === 'visit' || o.per === 'year' ? v : Math.max(v, P.job_min || 0);
  return sizes[o.size].presets.map(([, q]) => {
    const ra = sell(lo, q, {}), rb = sell(hi, q, heavy);
    if (!(ra > 0 && rb > 0)) throw new Error('no price at ' + q);   // not in this master
    const a = floor(ra), b = floor(rb);
    return [down(Math.min(a, b)), up(Math.max(a, b))];
  });
}

// every offering marked "range": { id: [[low, high] per size picture] }. Missing master entries throw unless partial is set
// (partial: only for a rebuild without the real master; refresh.sh never sets it).
function allRanges(E, M, OFF, partial) {
  const out = {}, missing = [];
  for (const o of OFF.offerings.filter(x => x.range)) {
    try { const r = rangeOf(E, M, o, OFF.sizes); if (r.some(([a, b]) => !(a > 0 && b >= a))) throw new Error('no price'); out[o.id] = r; }
    catch (x) { if (!partial) throw new Error('range for ' + o.id + ': ' + x.message); missing.push(o.id); }
  }
  return { ranges: out, missing };
}

module.exports = { rangeOf, allRanges, down, up };
