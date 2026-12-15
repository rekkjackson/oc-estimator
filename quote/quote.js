/* Outside Concepts instant quote: shared pricing logic (browser: window.OCQ, Node: module.exports).
   Only maintenance services are priced online (labour, plus the product on fertilizing), each at its list price from the field estimator's
   engine (engine.js, unchanged). No travel, delivery, fuel or dump add-ons: the online price is the
   service price plus GST, and the job minimum on one-time work (P.online.jobMin). Visits outside the local area
   (P.online.localFSA) are marked check: priced after a quick look, not online. Projects and installs ("book": true) are shown without a price and booked as an
   on-site assessment. Photo-quoted services ("photo": true) are never priced online: the office prices them from the
   customer's photos (check, like visits outside the local area). ops/quote/parity.js checks every priced service adds no estimator logistics. */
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
  function tiersOf(o) { return o.tiers ? Object.keys(o.tiers) : ['X']; }
  function pickFactors(o, fAll) { const f = {}; (o.factors || []).forEach(k => { if (fAll && fAll[k]) f[k] = fAll[k]; }); return f; }
  const sellOf = (E, it, t, f) => r2(E.priceItem(it, t, { f, level: 1, hourly: 'flat' }, {}).sell);

  // one offering at one size. Booked offerings carry no price.
  function line(E, o, tier, q, fAll, opt) {
    const t = o.tiers ? (o.tiers[tier] ? tier : tiersOf(o)[0]) : 'X';
    // photo: priced by the office from the customer's photos (never an online price); book: site visit
    const base = { id: o.id, o, name: o.name, tier: t, tierName: TIER_NAME[t], q, per: o.per || null, book: !!o.book && !o.photo };
    if (o.photo) base.check = true;
    if (o.book) return base;
    const f = pickFactors(o, fAll);
    // every two weeks: the estimator's long-grass factor on every visit (no extra first-cut charge on top)
    const biw = !!(o.biweekly && opt && opt.freq === '2w'), it = item(o, q, t, biw ? o.biweekly : 0);
    const r = E.priceItem(it, t, { f, level: 1, hourly: 'flat' }, {});
    const out = Object.assign(base, { sell: r2(r.sell), it, f, flags: r.flags.filter(x => !/Measurement missing/.test(x)),
      // per Homeworks item (service id = Homeworks item id): price and budgeted hours for one visit
      parts: r.parts.map(p => ({ itemId: p.sid, price: r2(p.sell), hours: Math.round((p.ph || 0) * 100) / 100 })) });
    if (biw) out.freq = '2w';
    // weekly: first cut of the season = the estimator's "Long (first cut)" answer, a 1.5x factor on that visit only
    if (!biw && o.firstCut) { out.freq = o.biweekly ? '1w' : null; out.firstSell = sellOf(E, item(o, q, t, o.firstCut), t, f); out.first = !opt || opt.first !== false; }
    // services booked more than once (spring and fall cleanup): price per visit x visits
    if (o.twice && opt && opt.times === 2) { out.unit = out.sell; out.times = 2; out.sell = r2(out.sell * 2); }
    return out;
  }

  function totals(P, lines) {
    const gst = P.gst, priced = lines.filter(l => !l.book && !l.check);
    const sum = ls => r2(ls.reduce((a, l) => a + l.sell, 0));
    const once = priced.filter(l => l.per !== 'visit');           // one-time and yearly
    const visit = priced.filter(l => l.per === 'visit');
    const oSub = sum(once), vSub = sum(visit);
    const extraFirst = r2(visit.reduce((a, l) => a + (l.first && l.firstSell ? l.firstSell - l.sell : 0), 0));
    const fSub = r2(vSub + extraFirst);
    return {
      once: (() => { const minTop = P.online && P.online.jobMin && P.job_min && oSub > 0 && oSub < P.job_min ? r2(P.job_min - oSub) : 0, pre = r2(oSub + minTop);
        return { lines: once, sub: oSub, minTop, pre, gst: r2(pre * gst), total: r2(pre * (1 + gst)) }; })(),
      visit: { lines: visit, sub: vSub, gst: r2(vSub * gst), total: r2(vSub * (1 + gst)),
        firstExtra: extraFirst, firstSub: fSub, firstTotal: r2(fSub * (1 + gst)) },
      check: lines.filter(l => !l.book && l.check),
      book: lines.filter(l => l.book),
    };
  }

  // Site-visit windows the customer can ask for (online.visits): the owner's estimating days, split into windows, a few
  // weeks ahead. Dates are Pacific calendar days. A window for tomorrow closes at cutoffHour today.
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function pacificNow(now, tz) {
    const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now || new Date()).forEach(x => { o[x.type] = +x.value; });
    return { y: o.year, m: o.month, d: o.day, hour: o.hour };
  }
  function visitWindows(P, now) {
    const V = (P.online || {}).visits; if (!V || !V.days || !V.windows) return [];
    const pn = pacificNow(now, V.tz), base = Date.UTC(pn.y, pn.m - 1, pn.d), out = [];
    for (let i = 1; i <= (V.daysAhead || 21); i++) {
      const t = new Date(base + i * 864e5), date = t.toISOString().slice(0, 10);
      if (!V.days.includes(t.getUTCDay()) || (V.closed || []).includes(date)) continue;
      if (i === 1 && pn.hour >= (V.cutoffHour == null ? 24 : V.cutoffHour)) continue;
      V.windows.forEach(w => { if (!Array.isArray(w.months) || w.months.includes(t.getUTCMonth() + 1)) out.push({ date, part: w.id }); });   // months: a window offered only part of the year
    }
    return out;
  }
  function visitLabel(P, date, part) {
    const V = (P.online || {}).visits || {}, w = (V.windows || []).find(x => x.id === part), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
    if (!w || !m) return '';
    const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return WD[t.getUTCDay()] + ', ' + MO[t.getUTCMonth()] + ' ' + t.getUTCDate() + ', ' + w.name + ' (' + w.hours + ')';
  }

  // Typical price range for a service priced at a site visit or from photos (P.ranges, built by ops/quote/ranges.js):
  // [low, high] for the size picture nearest q (q null = size not known: the typical size), doubled for spring and fall.
  // null when the price list has no range for it.
  function rangeFor(P, o, q, times) {
    const R = P.ranges && P.ranges[o.id], pre = ((P.sizes || {})[o.size] || {}).presets || [];
    if (!R || !pre.length) return null;
    let i = q == null ? Math.min(o.firstPreset ? 0 : 1, pre.length - 1) : pre.findIndex(p => p[1] === q);
    if (i < 0) i = pre.reduce((b, p, j) => Math.abs(Math.log(p[1] / q)) < Math.abs(Math.log(pre[b][1] / q)) ? j : b, 0);
    const r = R[i]; if (!Array.isArray(r)) return null;
    const k = times === 2 ? 2 : 1; return [r[0] * k, r[1] * k];
  }

  const api = { item, line, totals, tiersOf, TIER_NAME, visitWindows, visitLabel, rangeFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCQ = api;
})(typeof self !== 'undefined' ? self : this);
