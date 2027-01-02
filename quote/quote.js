/* Outside Concepts instant quote: shared pricing logic (browser: window.OCQ, Node: module.exports).
   Only maintenance services are priced online (labour, plus the product on fertilizing), each at its list price from the field estimator's
   engine (engine.js, unchanged). No travel, delivery, fuel or dump add-ons: the online price is the
   service price plus GST, and the job minimum on one-time work (P.online.jobMin). Visits outside the local area
   (P.online.localFSA) are marked check: priced after a quick look, not online. Projects and installs ("book": true) are shown without a price and booked as an
   on-site assessment. Photo-quoted services ("photo": true) are never priced online: the office prices them from the
   customer's photos (check, like visits outside the local area). ops/quote/parity.js checks every priced service adds no estimator logistics. */
(function (root) {
  'use strict';
  // Correct small binary drift at a cent boundary; keep exact cents fixed.
  // The correction is capped at one ten-thousandth of a cent, even at very
  // large amounts. Catalogue rates, factors and the rounding policy are unchanged.
  const r2 = n => { const cents = n * 100, drift = Number.isInteger(cents) ? 0 : Math.min(Math.abs(cents) * Number.EPSILON * 4, 1e-4); return Math.round(cents + drift) / 100; };
  // GST in whole cents, half up: the same rule as the field estimator (engine.js gstOf), so both show the same total
  const gstOf = (pre, rate) => Math.round(Math.round((+pre || 0) * 100) * Math.round((rate || 0) * 10000) / 10000) / 100;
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

  // the job minimum for this request: P.job_min, or a service's own standalone minimum (min_alone in the price list, e.g.
  // core aeration on its own) when it is the only service PRICED here. Only paid work priced in the request (mowing,
  // fertilizing, another instant service) counts as other work: a free site visit or a photo estimate is not yet booked
  // work, so it doesn't lower the minimum (second audit, Dec 17, 2026). Same rule as the estimator's jobFloor (engine.js),
  // where every item on an estimate is priced work; ops/quote/parity.js checks the two agree.
  // the minimum for one-time work: the highest standalone minimum (min_alone) among the priced services, so adding work never
  // makes the price drop; recurring work (per visit or per year: mowing, garden care, a yearly plan) waives it. Free site
  // visits and photo estimates are not priced work and change nothing. Same rule as the estimator's jobFloor (engine.js).
  function floorOf(P, lines) {
    const priced = (lines || []).filter(l => !l.book && !l.check);
    if (priced.some(l => l.per === 'visit' || l.per === 'year' || (l.o && (l.o.per === 'visit' || l.o.per === 'year')))) return { min: P.job_min, sid: null };
    let best = null, at = null;
    priced.forEach(l => { const s = l.o && l.o.svc && (P.services || []).find(x => x.id === l.o.svc);
      if (s && +s.min_alone > P.job_min && (!best || +s.min_alone > +best.min_alone)) { best = s; at = l; } });
    return best ? { min: +best.min_alone, sid: best.id, name: (at.o && at.o.name) || best.name } : { min: P.job_min, sid: null };
  }
  function totals(P, all) {
    // a visit a yearly plan includes (l.included) stays on the order but is never charged (OC-08)
    const lines = all.filter(l => !l.included), gst = P.gst, priced = lines.filter(l => !l.book && !l.check);
    const sum = ls => r2(ls.reduce((a, l) => a + l.sell, 0));
    const once = priced.filter(l => l.per !== 'visit');           // one-time and yearly
    const visit = priced.filter(l => l.per === 'visit');
    const oSub = sum(once), vSub = sum(visit);
    const extraFirst = r2(visit.reduce((a, l) => a + (l.first && l.firstSell ? l.firstSell - l.sell : 0), 0));
    const fSub = r2(vSub + extraFirst);
    return {
      once: (() => { const fl = floorOf(P, lines), minTop = P.online && P.online.jobMin && P.job_min && oSub > 0 && oSub < fl.min ? r2(fl.min - oSub) : 0, pre = r2(oSub + minTop);
        const g = gstOf(pre, gst); return { lines: once, sub: oSub, minTop, floor: fl.min, floorSvc: fl.sid, pre, gst: g, total: r2(pre + g) }; })(),
      visit: { lines: visit, sub: vSub, gst: gstOf(vSub, gst), total: r2(vSub + gstOf(vSub, gst)),
        firstExtra: extraFirst, firstSub: fSub, firstTotal: r2(fSub + gstOf(fSub, gst)) },
      check: lines.filter(l => !l.book && l.check),
      book: lines.filter(l => l.book),
      included: all.filter(l => l.included),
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

  // Launch safety hold: all legacy ranges were generated from item-only prices,
  // not the full ATLAS job, and historical project starts were not revalidated.
  // Keep the approved price book and instant arithmetic intact. Never serve an
  // unverified review budget until the owner approves a complete-job release.
  function rangeFor(P, o, q, times, pref) { return null; }

  // ---- service overlaps: a yearly irrigation plan already includes its visits (online.covers = { plan id: { tier: [ids] } }).
  // Returns { covered id: plan id } for the services chosen alongside a plan that includes them.
  function covered(P, sel) {
    const C = (P.online || {}).covers || {}, out = {};
    (sel || []).forEach(s => { const c = C[s.id]; if (!c) return; ((Array.isArray(c) ? c : c[s.tier || 'X'] || c[Object.keys(c)[0]]) || []).forEach(id => { if (id !== s.id && (sel || []).some(x => x.id === id)) out[id] = s.id; }); });
    return out;
  }

  // ---- the extra questions on a service (offering "ask": ids of online.asks). Answers are fixed choices only.
  // answers(P, o, raw) keeps the answers to this service's questions that are real choices: { id: value } or { id: [values] } (multi).
  function asksOf(P, o) { const A = (P.online || {}).asks || {}; return (o.ask || []).filter(id => A[id]).map(id => Object.assign({ id }, A[id])); }
  // a follow-up question ("if": [question id, value]) is asked, and its answer kept, only while that answer is picked
  function askOn(a, ans) { if (!a.if) return true; const v = (ans || {})[a.if[0]]; return Array.isArray(v) ? v.includes(a.if[1]) : v === a.if[1]; }
  function answers(P, o, raw) {
    const out = {}; if (!raw || typeof raw !== 'object') return out;
    const qs = asksOf(P, o);
    qs.forEach(a => { const ok = v => typeof v === 'string' && a.opts.some(x => x[0] === v), v = raw[a.id];
      if (a.multi) { const vs = (Array.isArray(v) ? v : []).filter(ok); if (vs.length) out[a.id] = [...new Set(vs)].slice(0, a.opts.length); }
      else if (ok(v)) out[a.id] = v; });
    qs.forEach(a => { if (!askOn(a, out)) delete out[a.id]; });
    return out;
  }
  // what the answers do: visit = priced at a site visit (taller hedges, reductions, grade changes), check = priced from
  // photos (tight access for the aerator, a lawn full of obstacles), mult = size multiplier for the typical range (both sides
  // of a hedge), heavy = an overgrown garden (prices above the typical range), depth = inches of new material.
  function effect(P, o, ans) {
    const e = { visit: false, check: false, mult: 1, heavy: false, depth: null, notes: [] };
    asksOf(P, o).forEach(a => { const v = (ans || {})[a.id]; (Array.isArray(v) ? v : v ? [v] : []).forEach(val => { const opt = a.opts.find(x => x[0] === val), fx = (opt && opt[2]) || {};
      if (fx.visit) e.visit = true; if (fx.check) e.check = true; if (fx.heavy) e.heavy = true; if (fx.mult) e.mult *= fx.mult; if (fx.depth) e.depth = fx.depth;
      if (fx.note && !e.notes.includes(fx.note)) e.notes.push(fx.note); }); });
    return e;
  }
  // the yes/no of each required question
  const unanswered = (P, o, ans) => asksOf(P, o).filter(a => a.req && askOn(a, ans) && !(ans || {})[a.id]).map(a => a.id);

  // Rural postal codes we serve on top of the price list's own list (online.projectCodes). V0R as a whole covers much of
  // the Island, so codes are added one by one: Lantzville is in the price list; Errington and Coombs (owner, Jan 2, 2027)
  // are here because quote/prices.json is the signed pricing baseline. Used by the page and by the server.
  const SERVED_CODES = ['V0R 1V0', 'V0R 1M0'];
  function inProjectArea(P, pc) {
    const on = P.online || {}, code = String(pc || '');
    return !!code && ((on.projectFSA || []).includes(code.slice(0, 3)) || (on.projectCodes || []).includes(code) || SERVED_CODES.includes(code));
  }
  // Lawns over this many sq ft are priced from photos, never instantly (mowing, aeration and fertilizing).
  // Page and server.
  const REVIEW_OVER = { mow: 20000, aerate: 20000, fert: 20000 };
  const largeLawn = (id, q) => Object.prototype.hasOwnProperty.call(REVIEW_OVER, id) && Number(q) > REVIEW_OVER[id];

  // Customer wording and menus that changed after the price file was signed (quote/prices.json is the pricing baseline and
  // stays byte for byte as signed). Words and menu entries only: never a rate, size, minimum or factor. The page applies it
  // on load; ops/test/run.sh applies it to both sides before comparing the price file with the master, so any other
  // difference still fails the check.
  function wording(P) {
    const on = P.online || {};
    if (on.package) ['text', 'textFar'].forEach(k => { if (typeof on.package[k] === 'string') on.package[k] = on.package[k].replace('One season agreement.', 'Billed per visit.'); });
    (P.offerings || []).forEach(o => ['scope', 'note'].forEach(k => { if (typeof o[k] === 'string') o[k] = o[k].replace(/ on a season agreement/g, ''); }));
    (on.needs || []).forEach(n => { const id = { gardens: 'soil', project: 'pavercare' }[n.id]; if (id && (P.offerings || []).some(o => o.id === id) && !n.ids.includes(id)) n.ids.push(id); });
    return P;
  }

  const api = { wording, inProjectArea, largeLawn, item, line, totals, gstOf, floorOf, tiersOf, TIER_NAME, visitWindows, visitLabel, rangeFor, covered, asksOf, askOn, answers, effect, unanswered };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCQ = api;
})(typeof self !== 'undefined' ? self : this);

