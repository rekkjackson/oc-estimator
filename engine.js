/* Outside Concepts estimator: pricing engine. Mirrors master v7.
   Works in the browser (window.OCE) and in Node (module.exports) for tests. */
(function (root) {
  'use strict';
  const TIERS = ['F', 'S', 'P'];
  const TIER_NAME = { F: 'Foundation', S: 'Signature', P: 'Premier' };
  const WALLS = [474976, 474977, 474824];
  const RAISED = 478122;
  // Correct small binary drift at a cent boundary; keep exact cents fixed.
  // The correction is capped at one ten-thousandth of a cent, even at very
  // large amounts. Catalogue rates, factors and the rounding policy are unchanged.
  const r2 = n => { const cents = n * 100, drift = Number.isInteger(cents) ? 0 : Math.min(Math.abs(cents) * Number.EPSILON * 4, 1e-4); return Math.round(cents + drift) / 100; };
  // GST on a pre-tax amount, in whole cents and rounded half up (5% of $4.30 is $0.22, never $0.21 from float error).
  // The website quote (quote/quote.js) uses the same rule, so both show the same cents.
  const gstOf = (pre, rate) => Math.round(Math.round((+pre || 0) * 100) * Math.round((rate || 0) * 10000) / 10000) / 100;
  // what stops an estimate being shown as final, printed or sent (the app uses the same list)
  const BLOCK = /Measurement missing|Enter hours|No labour|no price|No plants picked|no [A-Za-z]+ size|Check measurement|finish is not priced|not in the price data|Missing from the price data|Overlap:|Travel fee missing|Whole number/;
  const ceilTo = (n, step) => n <= 0 ? 0 : Math.ceil(n / step - 1e-9) * step;

  function Engine(M) {
    const S = {}, T = {}, MAT = {}, REN = {}, FAM = {};
    // "Priced after assessment" services: the on-site assessment is free (Derek, 2026-12-11: site visits are free in a growth year).
    // A master with assess_free: false charges each service's own fee (s.fee, $45) again; nothing else needs to change.
    const assessFree = M.assess_free != null ? !!M.assess_free : true;
    const assessFee = s => assessFree ? 0 : ((s && s.fee) || 45);
    M.services.forEach(s => S[s.id] = s);
    M.tasks.forEach(t => T[t.id] = t);
    M.materials.forEach(m => MAT[m.id] = m);
    (M.rentals || []).forEach(r => REN[r.id] = r);
    M.families.forEach(f => FAM[f.id] = f);

    // ---- matrix pricing: sell = MAX(min, base + ceil((q-above)/inc) * inc_price) ----
    function matrix(s, q) {
      if (!(q > 0)) return { sell: 0, ph: 0 };
      const steps = (from, to) => (s.inc > 0 && to > from + 1e-9) ? Math.ceil((to - from) / s.inc - 1e-9) : 0;
      if (!(s.above > 0)) return { sell: Math.max(s.min || 0, s.base), ph: s.base_ph };
      // optional second band: one rate from `above` to `above2`, a second rate beyond it
      if (s.above2 > s.above) {
        const n1 = steps(s.above, Math.min(q, s.above2)), n2 = steps(s.above2, q);
        return { sell: Math.max(s.min || 0, s.base + n1 * s.inc_price + n2 * s.inc2_price), ph: s.base_ph + n1 * s.inc_ph + n2 * s.inc2_ph };
      }
      const n = steps(s.above, q);
      return { sell: Math.max(s.min || 0, s.base + n * s.inc_price), ph: s.base_ph + n * s.inc_ph };
    }

    // ---- site factors ----
    function taskFactor(tid, f) {
      let x = 1;
      for (const k in M.factor_tasks) {
        if (M.factor_tasks[k].some(p => tid.startsWith(p))) x *= (M.factors[k][(f || {})[k]] || 1);
      }
      return x;
    }
    function serviceFactor(s, f) {
      // unit-priced services: product of every factor that touches any of the service's tasks
      let x = 1;
      for (const k in M.factor_tasks) {
        if ((s.tasks || []).some(t => M.factor_tasks[k].some(p => t.startsWith(p)))) x *= (M.factors[k][(f || {})[k]] || 1);
      }
      return x;
    }
    function bh(t, level) { const b = t.bh[(level || 1) - 1]; return b == null ? t.bh[0] : b; }

    // ---- measurements ----
    function unitQty(s, m) {
      const u = s.unit;
      if (u === 'sq ft') return +m.area || 0;
      if (u === 'linear ft') return +m.len || 0;
      if (u === 'count') return +m.count || 0;
      if (u === 'zones') return +m.zones || 0;
      if (u === 'controllers') return +m.count || 0;
      if (u === 'yd³') return volOf(m, +m.depth || 3);
      return +m.hours || 0;
    }
    function volOf(m, depthIn) { return (+m.area || 0) * (depthIn || 0) / 324; }

    // ---- material slot quantity ----
    function slotQty(s, sl, st, m) {
      // the material picked for this slot; the default only when nothing was picked. A picked or default material that is
      // no longer in the price data is reported, never swapped for another (repair register 09)
      const mat = st.mid != null && st.mid !== '' ? MAT[st.mid] : MAT[sl.def];
      const b = sl.slot.split('.')[0];
      const area = +m.area || 0, len = +m.len || 0, ht = +m.height || 0;
      const depth = st.depth != null ? +st.depth : (sl.depth || 3);
      const wall = WALLS.includes(s.id);
      let q = 0;
      if (st.q != null && st.q !== '') return { q: +st.q, auto: false, mat };
      if (!mat) return { q: 0, auto: true, mat };
      const u = mat.unit;
      if (s.id === RAISED) { // 4 x 8 ft cedar beds: count beds, rows of 2 x 6 (5.5 in each)
        const n = +m.count || 0, rows = +m.rows || 2;
        if (b === 'bedBoards') q = n * rows * 3; else if (b === 'bedPosts' || b === 'bedHardware') q = n; else if (b === 'bedMesh') q = n * 32;
        else if (u === 'yd³') q = n * 32 * Math.max(0, rows * 5.5 - 1) / 12 / 27;
        return { q, auto: true, mat };
      }
      const per = sl.per1000 != null ? sl.per1000 : mat.per1000; // lawn products: kg per 1,000 sq ft
      if (per > 0 && (u === 'kg' || u === 'lb')) q = area * per / 1000;
      else if (u === 'yd³') {
        if (wall && b === 'aggregate') q = len * 2 * depth / 324;
        else if (wall && b === 'drainstone') q = len * 1 * ht / 27;
        else if (s.unit === 'linear ft') q = len * 1 * depth / 324;
        else q = area * depth / 324;
      } else if (u === 'sq ft' && b === 'edgingBlock') q = len * 0.75; // paver border: a 9 in wide band along the run
      else if (u === 'sq ft') q = area;
      else if (u === 'lin ft') q = (b === 'timber') ? len * Math.ceil(ht / 0.5) : len;
      else if (b === 'slabUnits') q = area / 4;
      else if (b === 'wall') q = len * ht / (mat.face || 0.75);
      else if (b === 'wallCaps') q = len / 1.5;
      else if (b === 'wallAdhesive') q = len / 15; // one 295 mL tube glues about 15 ft of caps (two beads)
      else if (b === 'border') q = len / 0.75;
      else if (b === 'edgingBlock' || b === 'edgeAssembly') q = len;
      else if (b === 'jointBags') q = area / 60;
      else if (b === 'controller') q = +m.count || 0;
      else if (b === 'dripHeadworks') q = +m.zones || 0;
      return { q, auto: true, mat };
    }
    function orderQty(q, unit) {
      if (unit === 'yd³') return ceilTo(q, 0.25);
      if (unit === 'sq ft' || unit === 'lin ft' || unit === 'kg' || unit === 'lb' || unit === 'L') return Math.ceil(q - 1e-9);
      return Math.ceil(q - 1e-9);
    }

    // ---- digging: depth, volume and method (mini excavator or by hand) ----
    const DIG_MACHINE_MIN = 3; // yd³: smaller digs are done by hand, the machine is not worth renting
    const isOn = (s, cfg, tid, onDefault) => { const st = (cfg.tasks || {})[tid]; return st && st.on != null ? !!st.on : (onDefault || s.on || []).includes(tid); };
    function digDepth(s, m) { return +m.exc || +s.exc_def || ((s.tasks || []).includes('PATIO-EXC') ? 8 : WALLS.includes(s.id) ? 12 : 4); }
    function digVol(s, m) { return (WALLS.includes(s.id) ? (+m.len || 0) * 2 : (+m.area || 0)) * digDepth(s, m) / 324; }
    // returns null when the service has no dig, or the estimator set the dig tasks by hand
    function digPlan(s, item, cfg, f, onDefault) {
      if (s.dig_auto === false) return null; // dug by hand whatever the access (plant relocation)
      const tl = s.tasks || [], ex = (cfg.tasks || {});
      const patio = tl.includes('PATIO-EXC') && isOn(s, cfg, 'PATIO-EXC', onDefault);
      const pair = tl.includes('EXC-HAND') && tl.includes('EXC-MINI');
      const manual = ['EXC-HAND', 'EXC-MINI'].some(t => ex[t] && ex[t].on != null);
      const pairOn = pair && !manual && ((onDefault || s.on || []).includes('EXC-HAND') || (onDefault || s.on || []).includes('EXC-MINI'));
      if (!patio && !pairOn) return null;
      const vol = digVol(s, item.m || {});
      const auto = ((f || {}).access === 'restricted' || vol < DIG_MACHINE_MIN) ? 'hand' : 'machine';
      const method = item.dig === 'machine' || item.dig === 'hand' ? item.dig : auto;
      return { method, auto, set: item.dig === 'machine' || item.dig === 'hand', vol, patio, pair: pairOn };
    }

    // ---- task quantity drivers ----
    function taskQty(tid, s, cfg, m, slotsOut) {
      const t = T[tid]; if (!t) return 0;
      const st = (cfg.tasks || {})[tid];
      if (st && st.q != null && st.q !== '') return +st.q;
      const area = +m.area || 0, len = +m.len || 0, ht = +m.height || 0;
      switch (t.unit) {
        case 'sq ft': return (tid === 'COMPACT-LIFT' && WALLS.includes(s.id)) ? len * 2 : area;
        case 'lin ft': return len;
        case 'sq face ft': return len * ht;
        case 'zone': return tid === 'BLANK-CANVAS' || tid === 'INVASIVE-RESET' ? (+m.zones || 1) : (+m.zones || 0);
        case 'system': case 'visit': case 'pond': return 1;
        case 'trip': return Math.max(1, Math.ceil(((+m.vol) || 0) / 10));
        case 'tech hr': return +m.hours || 1;
        case 'each': return +m.count || 0;
        case 'yd³': {
          if (tid.startsWith('EXC-')) return digVol(s, m);
          if (tid.startsWith('BACKFILL')) return digVol(s, m) * (WALLS.includes(s.id) ? 0.5 : 1); // walls: about half the trench goes back; holes and trenches: all of it
          // linked to a material slot: placed volume
          let v = 0;
          slotsOut.forEach(x => { if (x.unit === 'yd³' && x.tasks.includes(tid)) v += x.q; });
          if (v > 0) return v;
          if (tid.startsWith('LOAD-')) return +m.vol || 0;
          return 0;
        }
      }
      return 0;
    }

    // ---- one service inside an item ----
    // opts: {level, f (factors), mode: 'fixed'|'assess'|'custom'|'tm', hourly: 'task'|'flat'}
    // a supplier price confirmed in the field replaces the book price for that material
    function mp(opts, mat) { const v = opts && opts.mp && opts.mp[mat.id]; return v != null && isFinite(+v) && +v >= 0 ? +v : mat.landed; }
    // Per-estimate, per-tier overrides are scoped to the exact measurements and site context.
    // They never change Master rates. A stale override is ignored until the estimator reviews it.
    function labourContext(item, opts, sid, row, q, base, fx) {
      return JSON.stringify([M.version, M.built_at || M.built, sid, row, opts.tier, opts.level || 1, opts.hourly, q, base, fx,
        item.m || {}, opts.f || {}, item.qa || {}, item.fo || {}, item.tf || {}, item.qf || {}, item.sel?.[opts.tier]?.[sid] || {}, item.mode || '', item.tm ?? null]);
    }
    function labourAdjustment(item, tier, sid, row, context, q, base) {
      const x = (((item.rateAdjust || {})[tier] || {})[sid] || {})[row];
      if (!x) return { hours: base, adjustment: null, stale: false };
      const v = +x.value, h = x.mode === 'rate' && q > 0 ? q / v : x.mode === 'hours' ? v : NaN;
      if (x.context !== context || !Number.isFinite(h) || h <= 0 || h > 500 || !Number.isFinite(v) || v <= 0 || v > 1e6) return { hours: base, adjustment: null, stale: true };
      return { hours: h, adjustment: { mode: x.mode, value: v }, stale: false };
    }
    function priceService(sid, item, opts) {
      const s = S[sid];
      const o = { sid, name: s ? s.name : '(missing ' + sid + ')', sell: 0, lab: 0, mat: 0, ph: 0, cost: 0, tasks: [], mats: [], flags: [], need: [], mode: 'fixed' };
      if (!s) { o.flags.push(`Missing from the price data: service ${sid}. Replace this item`); return o; }
      const cfg = (item.cfg && item.cfg[sid]) || {};
      const m = item.m || {};
      const f = Object.assign({}, opts.f || {}, (item.fo || {})[sid] || {});   // a site question can stand in for an area factor (cleanup: Leaves and debris sets Condition)
      const level = opts.level || 1;
      let mode = item.mode && s.kind === 'assess' ? item.mode : (s.kind === 'assess' ? 'assess' : 'fixed');
      if (item.tm != null ? item.tm : s.tm) mode = 'tm'; // some services default to hourly billing (s.tm)
      const TMR = s.tm_rate || M.tm_rate;
      o.mode = mode;

      if (mode === 'assess') {
        o.sell = o.lab = assessFee(s); o.ph = s.fee_hrs || 1; o.cost = o.ph * M.plan_cost;
        o.flags.push('Priced after on-site assessment');
        return o;
      }

      // a client choice can carry its own material (exposed aggregate slabs cost more than smooth ones)
      const choiceMid = {}, OC = root.OCC, selT = (((item.sel || {})[opts.tier] || {})[sid]) || {};
      if (OC && OC.MATS) { const set = (OC.BY || {})[sid], val = g => selT[g] != null ? selT[g] : (OC.value ? OC.value(item, opts.tier, sid, g) : null), best = {};
        for (const k in OC.MATS) { if (!k.startsWith(set + '.')) continue; const conds = k.slice(set.length + 1).split('&').map(c => c.split('.'));
          if (conds.every(([g, v]) => val(g) === v)) { const x = OC.MATS[k]; if (!best[x.slot] || conds.length > best[x.slot].n) best[x.slot] = { n: conds.length, mid: x.mid }; } }
        for (const k in best) choiceMid[k] = best[k].mid; }
      // materials (computed first; yd³ tasks read placed volume)
      (s.slots || []).forEach(sl => {
        const st = Object.assign({ on: sl.on, mid: choiceMid[sl.slot] || sl.def }, (cfg.slots || {})[sl.slot] || {});
        if (!st.on) return;
        const { q, auto, mat } = slotQty(s, sl, st, m);
        if (!mat) { o.flags.push(`Missing from the price data: ${sl.label || sl.slot} material ${st.mid || sl.def || ''}. Pick a material for it, or switch it off`); return; }
        const waste = st.waste != null ? +st.waste : (mat.unit === 'sq ft' && sl.slot.split('.')[0] === 'pavers' ? 5 : mat.unit === 'sq ft' && sl.slot.split('.')[0] === 'stone' ? 10 : 0);
        const ord = orderQty(q * (1 + waste / 100), mat.unit);
        const cp = mp(opts, mat), line = { slot: sl.slot, label: sl.label, id: mat.id, name: mat.name, unit: mat.unit, q: r2(q), ord, auto, tasks: sl.tasks, landed: cp, markup: mat.markup || 0, confirmed: !!(opts && opts.mp && opts.mp[mat.id] != null) };
        if (cp == null) { line.flag = 'No price'; o.flags.push(mat.name + ': no price, quote required'); }
        else { line.cost = ord * cp; line.sell = line.cost * (1 + line.markup); }
        o.mats.push(line);
      });
      (opts.first ? (item.extra || []) : []).filter(x => x.tier == null || x.tier === 'all' || x.tier === opts.tier).forEach(x => {
        if (x.t === 'mat') {
          const mat = MAT[x.id]; if (!mat) { o.flags.push('Added material ' + (x.id || '(blank)') + ': not in the price data. Remove it or pick another'); return; }
          const ord = orderQty((+x.q || 0) * (1 + (+x.waste || 0) / 100), mat.unit);
          const cp = mp(opts, mat), line = { slot: 'extra', label: 'Added', id: mat.id, name: mat.name, unit: mat.unit, q: +x.q || 0, ord, tasks: [], landed: cp, markup: mat.markup || 0, confirmed: !!(opts.mp && opts.mp[mat.id] != null) };
          if (cp == null) { line.flag = 'No price'; o.flags.push(mat.name + ': no price'); } else { line.cost = ord * cp; line.sell = line.cost * (1 + line.markup); }
          o.mats.push(line);
        } else if (x.t === 'rent') {
          const r = REN[x.id]; if (!r) { o.flags.push('Added rental ' + (x.id || '(blank)') + ': not in the price data. Remove it or pick another'); return; }
          const q = +x.q || 0;
          o.mats.push({ slot: 'rental', label: 'Rental', id: r.id, name: r.name, unit: r.period, q, ord: q, tasks: [], cost: q * (r.direct || 0), sell: q * r.sell });
        } else if (x.t === 'custom') {
          const q = +x.q || 0, c = +x.cost || 0, mk = x.markup != null ? +x.markup : 0.25;
          o.mats.push({ slot: 'custom', label: 'Custom', id: '', name: x.name || 'Custom material', unit: x.unit || 'each', q, ord: q, tasks: [], cost: q * c, sell: q * c * (1 + mk) });
        }
      });
      o.mat = o.mats.reduce((a, x) => a + (x.sell || 0), 0);
      const matCost = o.mats.reduce((a, x) => a + (x.cost || 0), 0);

      if (s.kind === 'unit') {
        const q = unitQty(s, m);
        if (!(q > 0)) o.flags.push('Measurement missing');
        const mx = matrix(s, q), fx = serviceFactor(s, f) * ((item.qf || {})[sid] || 1);
        o.unitQty = q; o.factor = fx;
        const cf = (opts.cal && opts.cal[sid]) || 1;
        o.ph = mx.ph * fx * cf; if (cf !== 1) o.cal = cf;
        o.lab = q > 0 ? Math.max(s.min || 0, mx.sell * fx) : 0;
        if (cf > 1.1) o.flags.push(`Real jobs run ${Math.round((cf - 1) * 100)}% over budgeted hours; consider raising this price`);
        if (mode === 'tm') o.lab = q > 0 ? Math.max(s.min || 0, o.ph * TMR) : 0;
        if (q > 0 && s.min > 0 && s.base > 0 && s.base_ph > 0 && mx.sell * fx < s.min) o.ph = Math.max(o.ph, s.min * s.base_ph / s.base); // the minimum charge budgets the minimum time
        // extra hours on an area-priced service (stumps to cut up, brush in the way): on top of the area price, at the labour rate
        // (Dec 2026: the field was shown on these services but only counted on hour-built ones)
        if (+m.extraHours > 0) { const x = +m.extraHours; o.ph += x; o.lab += x * (mode === 'tm' ? TMR : M.rates.Standard); o.extraHours = x; }
        // Matrix services retain their fixed catalogue price; editing budget hours affects cost/margin.
        // T&M is billed on the edited hours instead.
        if (q > 0 && o.ph > 0) {
          const base = o.ph, context = labourContext(item, opts, sid, 'service', q, base, fx);
          const adj = labourAdjustment(item, opts.tier, sid, 'service', context, q, base);
          o.rateReview = { row: 'service', context, baselineH: base, q, unit: s.unit, adjustment: adj.adjustment, stale: adj.stale, matrix: mode !== 'tm' };
          o.ph = adj.hours;
          if (mode === 'tm' && adj.adjustment) o.lab = Math.max(s.min || 0, o.ph * TMR);
        }
      } else {
        // hour-built: hours, custom builds and T&M
        const list = s.tasks || [];
        const onDefault = (mode === 'custom' && s.custom_on) ? s.custom_on : s.on;
        let hrs = 0, val = 0, anyOn = false;
        const cf = (opts.cal && opts.cal[sid]) || 1;
        const dig = digPlan(s, item, cfg, f, onDefault); o.on = [];
        if (dig) o.dig = Object.assign({ h: 0 }, dig);
        list.forEach(tid0 => {
          let tid = tid0, t = T[tid]; if (!t) return;
          const st = (cfg.tasks || {})[tid] || {};
          let on = st.on != null ? st.on : onDefault.includes(tid);
          if (dig && dig.pair && (tid === 'EXC-HAND' || tid === 'EXC-MINI')) on = tid === (dig.method === 'machine' ? 'EXC-MINI' : 'EXC-HAND');
          if (!on) return;
          anyOn = true; o.on.push(tid0);
          // a patio dug by hand is priced by the volume moved, at the hand-digging rate
          const handPatio = dig && dig.patio && tid === 'PATIO-EXC' && dig.method === 'hand' && T['EXC-HAND'];
          if (handPatio) { tid = 'EXC-HAND'; t = T[tid]; }
          const q = handPatio ? (st.q != null && st.q !== '' ? +st.q : dig.vol) : taskQty(tid, s, cfg, m, o.mats);
          if (!(q > 0) && !(st.q != null && st.q !== '')) {
            const nk = t.unit === 'sq ft' ? ((tid === 'COMPACT-LIFT' && WALLS.includes(s.id)) ? ['len'] : ['area']) : t.unit === 'lin ft' ? ['len'] : t.unit === 'sq face ft' ? ['len', 'height'] : (t.unit === 'yd³' && tid.startsWith('EXC-')) ? [WALLS.includes(s.id) ? 'len' : 'area'] : [];
            nk.filter(k => !(+m[k] > 0)).forEach(k => { if (!o.need.includes(k)) o.need.push(k); });
          }
          const fx = taskFactor(tid, f) * (((item.tf || {})[sid] || {})[tid0] || 1) * ((item.qf || {})[sid] || 1);
          const raw = bh(t, level) * q * fx, base = raw * cf;
          const context = labourContext(item, opts, sid, tid0 + ':' + tid, q, base, fx);
          const adj = q > 0 && base > 0 ? labourAdjustment(item, opts.tier, sid, tid0, context, q, base) : { hours: base, adjustment: null, stale: false };
          // Calibration is applied at the service level below; manual hours are already final person-hours.
          const h = adj.adjustment ? adj.hours / cf : raw;
          if (dig && (tid0 === 'PATIO-EXC' || tid.startsWith('EXC-'))) o.dig.h += h;
          const rate = mode === 'custom' ? M.custom_rate : (opts.hourly === 'flat' ? (M.rates.Standard) : t.rate);
          hrs += h; val += h * rate;
          o.tasks.push({ id: tid, row: tid0, name: t.name, unit: t.unit, q: r2(q), actualQ: q, h, effectiveH: adj.hours, baselineH: base, context, adjustment: adj.adjustment, stale: adj.stale, rate, factor: fx });
        });
        if (!list.length || !anyOn || cfg.manualHours) {
          const h = +m.hours || (!list.length && s.min > 0 ? s.min / M.rates.Standard : 0); hrs = h; val = h * M.rates.Standard; if (!+m.hours && h) o.defHours = h;
          if (!(h > 0)) o.flags.push('Enter hours');
        }
        if (m.extraHours) { hrs += +m.extraHours; val += (+m.extraHours) * M.rates.Standard; }
        if (cf !== 1) { hrs *= cf; val *= cf; o.cal = cf; }
        o.ph = hrs;
        if (mode === 'tm') o.lab = hrs > 0 ? Math.max(s.min || 0, hrs * TMR) : 0;
        else if (opts.hourly === 'matrix' && mode !== 'custom') o.lab = hrs > 0 ? matrix(s, hrs).sell : 0;
        else o.lab = hrs > 0 ? Math.max(mode === 'custom' ? 0 : (s.min || 0), val) : 0;
        if (mode !== 'custom' && hrs > 0 && s.min > 0 && s.base > 0 && s.base_ph > 0 && o.lab <= s.min + 0.005) o.ph = Math.max(o.ph, s.min * s.base_ph / s.base); // the minimum charge budgets the minimum time
        if (hrs <= 0 && anyOn) o.flags.push('No labour: check measurements');
        else if (o.need.length && !cfg.manualHours) o.flags.push('Measurement missing');
      }
      if ((o.rateReview && o.rateReview.stale) || o.tasks.some(t => t.stale)) o.flags.push('Check measurement: a labour adjustment needs review after scope changed');
      o.sell = o.lab + o.mat;
      o.cost = o.ph * M.plan_cost + matCost;
      return o;
    }

    // ---- planting ----
    // pot size in gallons from Green Thumb's pot column: "#10 Graft" is 10, "#1/2" and "10 cm" are 0.5 (a 10 cm pot
    // is a plug, not a 10 gallon tree), "B&B", "WB", "Root Bag" and boxes are 99 (large stock). Same rule as app.js.
    function potNum(p) {
      const s = String(p == null ? '' : p).trim();
      if (/\bcm\b/i.test(s)) return 0.5;
      const fr = s.match(/^#\s*(\d+)\s*\/\s*(\d+)/); if (fr && +fr[2] > 0) return +fr[1] / +fr[2];
      const g = s.match(/^#\s*(\d+(?:\.\d+)?)/); if (g) return +g[1];
      return 99;
    }
    function plantUnit(row, qty) { const p = row.price; const i = qty >= 100 ? 3 : qty >= 50 ? 2 : qty >= 10 ? 1 : 0; return p[i] != null ? p[i] : p[0]; }
    // Planting rates. Times raised on 2026-12-10 (approved by Dave) so the usual mix of pots averages the master's
    // job-calibrated 0.315 h a plant. The master may carry its own table as M.planting; until it does these apply.
    //   hours   person-hours to plant one plant, by pot size up to that many gallons, all in (set out, dig, plant,
    //           backfill, water in). Sold at the Standard rate. Anchors: four #1 or two #5 pots an hour.
    //   big     stock over the last size (#20 and up, B&B, wire basket, boxed): no rate. Hours are entered per job.
    //   min     one minimum for the whole planting item
    //   kit     what goes in with every plant unless switched off: grams of each product by pot size
    const PLANTING = Object.assign({
      hours: [[1, 0.25], [2, 0.325], [3, 0.425], [5, 0.50], [7, 0.79], [10, 1.25], [15, 2.5]],
      min: 80,
      kit_g: [[1, 30], [3, 60], [7, 120], [15, 240], [999, 480]],
      kit: [{ id: 'KIT-BONE', name: 'Bone Magic 3-14-0 bone meal', landed: 6.83, markup: 0.25 }, { id: 'PAX-005', name: 'General garden fertilizer', landed: 7.35, markup: 0.25 }],
      //   finish  Signature and Premier: garden soil and a bark mulch finish over the bed. Depth in inches. Material and
      //           labour come from the master: the product's price, and the service's rate for each extra quarter yard
      //           (no base charge: the crew is already on the bed).
      finish: [{ id: 'soil', name: 'Garden blend soil', depth: 1, mat: 'OC-SOI', svc: 474941 }, { id: 'mulch', name: 'Bark mulch', depth: 3, mat: 'MUL-002', svc: 474938 }],
      //   stakes  per staked tree (#10 and larger): two stakes, two ties, one TREE-STAKES task
      stakes: { from: 10, mats: [['PAX-001', 2], ['PAX-002', 2]], task: 'TREE-STAKES' },
      //   hedge_floor  hedge plants only: the least time to plant one, by its height at planting in feet. A tall cedar
      //                in a small pot takes longer than its pot says. [height from, person-hours each]
      hedge_floor: [[4, 0.5], [5, 0.625], [6, 0.83], [7, 1.25]],
      //   hedge_factor  hedge plants only: time on top of the single-plant rate for setting out the line and even spacing
      hedge_factor: 1.15,
    }, M.planting || {});
    // height in feet from a stock list size ("5-6 ft", "6 ft+", "3m+", "3 cm / 10 ft"); null when it gives none
    function sizeFt(size) {
      const s = String(size || '').toLowerCase(), avg = m => m ? (m[2] ? (+m[1] + +m[2]) / 2 : +m[1]) : null;
      const ft = avg(s.match(/(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?\s*(?:ft|feet|')/));
      if (ft != null) return ft;
      const m = avg(s.match(/(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?\s*m\b/));
      return m != null ? Math.round(m * 3.281 * 10) / 10 : null;
    }
    const hedgeFloor = ft => ft == null ? 0 : (PLANTING.hedge_floor || []).reduce((v, [from, h]) => ft >= from ? h : v, 0);
    // a plant's quantity on one level: a planned bed carries one per level (spacing tightens by level), a
    // hand-picked plant has one quantity for all
    const plantQty = (pl, tier) => pl.qt && pl.qt[tier] != null ? pl.qt[tier] : pl.qty;
    const stepUp = (table, n) => { for (const [g, v] of table) if (n <= g) return v; return null; };
    function plantHours(n) { return stepUp(PLANTING.hours, n); }
    function pricePlanting(item, tier, opts, P) {
      const o = { sid: 474944, name: 'Planting', sell: 0, lab: 0, mat: 0, ph: 0, cost: 0, tasks: [], mats: [], flags: [], plants: [], parts: [] };
      const small = [], large = [], kitG = {};
      (item.plants || []).forEach(pl => {
        // plants are saved by name and pot; P.pick finds the live stock row, the last known one if the pot has left
        // the list, or the hand-entered price of a plant Green Thumb does not list
        const rowIdx = (pl.pick || {})[tier];
        const row = P.pick ? P.pick(pl, tier) : (rowIdx != null ? P.byIdx(rowIdx) : null);
        if (!row) { o.flags.push(pl.variety + ': no ' + TIER_NAME[tier] + ' size'); return; }
        const qty = +plantQty(pl, tier) || 0; if (!qty) return;
        if (row.unpriced) { o.flags.push(pl.variety + ': no price yet. Enter the supplier price on the plant schedule'); return; }
        const unit = plantUnit(row, qty);
        const cost = unit * qty, sell = cost * (1 + M.plant_markup);
        const n = potNum(row.pot);
        const line = { id: 'GTN', name: row.variety, unit: 'each', q: qty, ord: qty, pot: row.pot, size: row.size, cost, sell, stock: row.qty, orderIn: !!(row.manual || row.gone || !(row.qty > 0)) };
        if (row.manual) o.flags.push(row.variety + ' ' + row.pot + ': not on the stock list. Order in and confirm the price');
        else if (row.gone) o.flags.push(row.variety + ' ' + row.pot + ': no longer on the stock list. Priced at the last known price');
        else if (!(row.qty > 0)) o.flags.push(row.variety + ' ' + row.pot + ': out of stock. Order in');
        else if (qty > row.qty) o.flags.push(row.variety + ' ' + row.pot + ': only ' + row.qty + ' in stock');
        // labour by pot size. Large stock has no rate: the hours for one plant are entered on the schedule, and the
        // estimate cannot be sent until they are.
        let h = plantHours(n); line.big = h == null;
        if (h == null) { h = cnum(pl.hrs) || 0; if (!(h > 0)) o.flags.push(row.variety + ' ' + row.pot + ': large stock. Enter hours to plant each one on the plant schedule'); }
        // a hedge plant has a least planting time by its height
        if (pl.hg && line.big === false) { const fl = hedgeFloor(sizeFt(row.size)); if (fl > h) { h = fl; line.floor = true; } h *= PLANTING.hedge_factor || 1; }
        line.h = h;
        o.mats.push(line);
        (n <= 7 ? small : large).push({ n: qty, h });
        const g = stepUp(PLANTING.kit_g, n) || 0; kitG.g = (kitG.g || 0) + g * qty;
        if (n >= PLANTING.stakes.from) kitG.trees = (kitG.trees || 0) + qty;
      });
      const f = opts.f || {}, rate = (M.rates && M.rates.Standard) || 80;
      const fx = taskFactor('PLANT-1G', f); // ground conditions: roots, rock
      // hours measured on finished planting jobs (the calibration file, under the planting service) scale the benchmark
      const cf = (opts.cal && opts.cal[474944]) || 1; if (cf !== 1) o.cal = cf;
      [[474944, small], [474945, large]].forEach(([sid, list]) => {
        const count = list.reduce((a, x) => a + x.n, 0); if (!count) return;
        const ph = list.reduce((a, x) => a + x.h * x.n, 0) * fx * cf;
        o.parts.push({ sid, name: (S[sid] || {}).name || 'Planting', count, lab: ph * rate, ph });
      });
      // one minimum for the whole planting item, and the minimum charge budgets the minimum time
      const lab = o.parts.reduce((a, x) => a + x.lab, 0), min = PLANTING.min || 0;
      if (o.parts.length && lab < min) { o.parts[0].ph += (min - lab) / rate; o.parts[0].lab += min - lab; }
      o.lab = o.parts.reduce((a, x) => a + x.lab, 0); o.ph = o.parts.reduce((a, x) => a + x.ph, 0);
      // install kit with every plant unless switched off on the item: bone meal and general fertilizer, sold as product
      if (item.kit !== false && kitG.g > 0) PLANTING.kit.forEach(k => {
        const m = MAT[k.id] || {}, landed = m.landed != null ? m.landed : k.landed, markup = m.markup != null ? m.markup : k.markup, kg = kitG.g / 1000;
        o.mats.push({ id: k.id, name: k.name || m.name, unit: 'kg', q: kg, ord: kg, cost: kg * landed, sell: kg * landed * (1 + markup), kit: true });
      });
      o.kit = o.mats.filter(x => x.kit).reduce((a, x) => a + x.sell, 0);
      const any = o.mats.some(x => x.id === 'GTN');
      // tree staking, switched on per item
      if (item.stakes === true && kitG.trees > 0) {
        const t = T[PLANTING.stakes.task], ph = (t ? bh(t, 1) : 0.5) * kitG.trees * (t ? taskFactor(t.id, f) : 1);
        PLANTING.stakes.mats.forEach(([id, per]) => { const m = MAT[id]; if (!m) return; const q = per * kitG.trees; o.mats.push({ id, name: m.name, unit: m.unit || 'each', q, ord: q, cost: q * m.landed, sell: q * m.landed * (1 + (m.markup || 0)), stake: true }); });
        o.parts.push({ sid: 474945, name: 'Tree staking', count: kitG.trees, lab: ph * rate, ph, extra: true });
      }
      // Signature and Premier of a level-model item: garden soil and bark mulch over the bed
      o.finish = 0;
      const bed = cnum((item.q || {}).bed) || 0;
      if (any && item.lv === 2 && item.finish !== false && tier !== 'F') {
        if (!(bed > 0)) o.flags.push('No bed area entered: the soil and mulch finish is not priced. Enter the bed area, or switch the finish off');
        else PLANTING.finish.forEach(fn => {
          const m = MAT[fn.mat], s = S[fn.svc];
          if (!m || !s || !s.inc) { o.flags.push(`Missing from the price data: ${fn.name} (${!m ? fn.mat : 'service ' + fn.svc}). The finish cannot be priced`); return; }
          const cp = mp(opts, m); // a supplier price confirmed for this job counts here too (repair register 08)
          if (cp == null) { o.flags.push(`${m.name}: no price, quote required`); return; }
          const yd = bed * fn.depth / 12 / 27, lab = yd * s.inc_price / s.inc, ph = s.inc_ph ? yd * s.inc_ph / s.inc : lab / rate;
          const sell = yd * cp * (1 + (m.markup || 0));
          o.mats.push({ id: fn.mat, name: m.name, unit: 'yd³', q: yd, ord: orderQty(yd, 'yd³'), landed: cp, markup: m.markup || 0, confirmed: !!(opts && opts.mp && opts.mp[m.id] != null), cost: yd * cp, sell, fin: fn.id, slot: fn.id, depth: fn.depth });
          o.parts.push({ sid: fn.svc, name: fn.name + ', ' + fn.depth + ' in over ' + bed + ' sq ft', count: 0, lab, ph, extra: true });
          o.finish += sell + lab;
        });
      }
      o.lab = o.parts.reduce((a, x) => a + x.lab, 0); o.ph = o.parts.reduce((a, x) => a + x.ph, 0);
      o.mat = o.mats.reduce((a, x) => a + x.sell, 0);
      o.sell = o.lab + o.mat;
      o.cost = o.ph * M.plan_cost + o.mats.reduce((a, x) => a + x.cost, 0);
      if (!any) o.flags.push('No plants picked');
      return o;
    }

    // ---- item: one tier variant ----
    function itemTiers(item) {
      if (item.kind === 'family') return FAM[item.fam] ? Object.keys(FAM[item.fam].tiers) : ['X'];
      if (item.kind === 'planting') return TIERS;
      return ['X'];
    }
    // field input can be anything: "1,200", "-5", "1e400". Every number the engine reads is cleaned here.
    const MAXQ = 1e6;
    function cnum(v) {
      if (v == null || v === '') return v;
      const n = typeof v === 'string' ? +v.replace(/[,\s$]/g, '') : +v;
      return isFinite(n) && n > 0 ? Math.min(n, MAXQ) : 0;
    }
    function cleanItem(item) {
      const c = Object.assign({}, item);
      c.m = {}; for (const k in (item.m || {})) c.m[k] = cnum(item.m[k]);
      if (item.cfg) { c.cfg = {}; for (const sid in item.cfg) { const g = item.cfg[sid] || {}, t = {}, sl = {};
        for (const k in (g.tasks || {})) { const x = g.tasks[k] || {}; t[k] = Object.assign({}, x, x.q != null ? { q: cnum(x.q) } : {}); }
        for (const k in (g.slots || {})) { const x = g.slots[k] || {}; sl[k] = Object.assign({}, x, x.depth != null ? { depth: cnum(x.depth) } : {}, x.q != null ? { q: cnum(x.q) } : {}); }
        c.cfg[sid] = Object.assign({}, g, { tasks: t, slots: sl }); } }
      if (item.extra) c.extra = item.extra.map(x => Object.assign({}, x, { q: cnum(x.q) || 0, cost: cnum(x.cost) || 0, waste: Math.min(100, cnum(x.waste) || 0) }, x.markup != null ? { markup: Math.min(5, cnum(x.markup) || 0) } : {}));
      if (item.plants) c.plants = item.plants.map(x => { const y = Object.assign({}, x, { qty: Math.floor(cnum(x.qty) || 0) }); if (x.qt) { y.qt = {}; ['F', 'S', 'P'].forEach(t => { if (x.qt[t] != null) y.qt[t] = Math.floor(cnum(x.qt[t]) || 0); }); } return y; });
      return c;
    }
    // typo guard: values past these are almost certainly a slip of the finger
    const LIMITS = { area: [100000, 'Area', 'sq ft'], len: [5000, 'Length', 'ft'], height: [12, 'Height', 'ft'], count: [2000, 'Count', ''], zones: [60, 'Zones', ''], hours: [500, 'Person-hours', 'h'], extraHours: [200, 'Extra hours', 'h'], depth: [24, 'Depth', 'in'], exc: [36, 'Dig depth', 'in'], vol: [500, 'Haul volume', 'yd³'], visits: [52, 'Visits', ''] };
    function tooBig(m) { const out = []; for (const k in LIMITS) if (+m[k] > LIMITS[k][0]) out.push(k); return out; }
    function priceItem(item, tier, opts, P) {
      item = cleanItem(item);
      const res = { tier, sell: 0, lab: 0, mat: 0, ph: 0, cost: 0, parts: [], flags: [] };
      const big = item.kind === 'planting' ? [] : tooBig(item.m);
      big.forEach(k => res.flags.push(`Check measurement: ${LIMITS[k][1]} ${(+item.m[k]).toLocaleString('en-CA')}${LIMITS[k][2] ? ' ' + LIMITS[k][2] : ''} looks too big`));
      res.big = big;
      // counts are whole: half an irrigation zone or 1.5 shrubs is a typing slip (repair register P2)
      if (item.kind !== 'planting') ['zones', 'count', 'visits'].forEach(k => { const v = +item.m[k]; if (v > 0 && Math.abs(v - Math.round(v)) > 1e-9) res.flags.push(`Whole number needed: ${LIMITS[k][1]} ${v}`); });
      if (item.lenFrom === 'shapes' && +item.m.len > 0) res.flags.push('Check measurement: the length is the sum of shape outlines (shared sides count twice, a triangle is taken as right-angled). Measure the exposed edge and type it in');
      let parts = [];
      if (item.kind === 'planting') {
        const p = pricePlanting(item, tier, opts, P); parts = [p];
      } else {
        if (item.kind === 'family' && !FAM[item.fam]) res.flags.push(`Missing from the price data: service package ${item.fam}. Replace this item`);
        const sids = item.kind === 'family' ? ((FAM[item.fam] || { tiers: {} }).tiers[tier] || []) : [item.svc];
        parts = sids.map((sid, i) => priceService(sid, item, Object.assign({}, opts, { tier, first: i === 0 })));
      }
      const rec = item.kind !== 'planting' && parts.some(p => (M.recurring || []).includes(p.sid));
      const v = 1; // charged per visit
      parts.forEach(p => { res.sell += p.sell * v; res.lab += p.lab * v; res.mat += p.mat * v; res.ph += p.ph * v; res.cost += p.cost * v; res.flags.push(...p.flags); });
      res.sell = r2(res.sell); // every line goes to Homeworks in whole cents: the totals add up the same rounded amounts
      res.visits = v; res.recurring = rec;
      res.planVisits = item.kind === 'planting' ? 0 : parts.reduce((n, p) => n + (PLAN_VISITS[p.sid] || 0), 0); // appointments a year in a care plan
      res.parts = parts;
      res.tm = parts.some(p => p.mode === 'tm');
      res.assess = parts.length > 0 && parts.every(p => p.mode === 'assess');
      return res;
    }
    function chosenTier(item) {
      const ts = itemTiers(item);
      if (ts.length === 1) return ts[0];
      return ts.includes(item.pick) ? item.pick : (ts.includes('S') ? 'S' : ts[0]);
    }

    // ---- job totals for a tier selection ('chosen' or a forced tier F/S/P) ----
    // the job minimum: M.job_min, or a service's own standalone minimum (min_alone, e.g. core aeration on its own, Dec 2026)
    // when it is the only priced service in the job. With any other work the usual job minimum applies.
    // the minimum for a visit: the highest standalone minimum (min_alone) among the services priced in it, so adding work
    // never makes a job cheaper; recurring work (mowing) waives it, since the crew is already there (Dec 17, 2026)
    function jobFloor(sidList, recurring) {
      if (recurring) return { min: M.job_min, sid: null };
      let best = null;
      [...new Set(sidList || [])].forEach(id => { const s = S[id]; if (s && +s.min_alone > M.job_min && (!best || +s.min_alone > +best.min_alone)) best = s; });
      return best ? { min: +best.min_alone, sid: best.id } : { min: M.job_min, sid: null };
    }
    // ---- settling a job: minimum, adjustments, GST, deposit (the app adds delivery, winter rate and plan fee through the same rule) ----
    // x: once (one-time work), visit (recurring work, per visit), logi (delivery, disposal, travel), winterPct, plan (+ fee charged,
    // - fee credited), floor (the job minimum for the one-time work), minOn, tm (T&M work), items (all work)
    // The minimum applies to one-time work only (Derek, 2026-12-18): a recurring visit is charged at its own per-visit price, as on the
    // website. A plan fee credit comes off after the minimum, so a $300 credit on a $400 job leaves $100.
    // Everything in whole cents (repair register 13): the winter reduction is worked out once, rounded half up, and the
    // minimum is tested on the one-time balance after it; a credit comes off last.
    function settle(x) {
      const C = v => Math.round((+v || 0) * 100), half = (c, bp) => Math.sign(c) * Math.floor((Math.abs(c) * bp + 5000) / 10000);
      const bp = Math.round((+x.winterPct || 0) * 10000);
      const once = C(x.once), visit = C(x.visit), logi = C(x.logi), work = once + visit + logi, charge = x.plan > 0 ? C(x.plan) : 0, floor = C(x.floor);
      const base = once > 0 ? once + logi : 0;                       // one-time work with its delivery and travel
      const winter = bp ? -(half(base, bp) + half(Math.max(0, work - base), bp)) : 0;
      const after = base - (bp ? half(base, bp) : 0) + charge;        // what the minimum is tested on
      const top = x.minOn !== false && after > 0 && after < floor ? floor - after : 0;
      let sub = work + winter + charge;
      const credit = x.plan < 0 ? -Math.min(C(-x.plan), Math.max(0, sub + top)) : 0; // a credit never takes an estimate below zero
      sub += credit;
      const pre = sub + top, gst = Math.round(pre * Math.round((M.gst || 0) * 10000) / 10000), total = pre + gst;
      // T&M deposit: half of the T&M share of the final total, after winter rate and credits
      const share = x.items > 0 ? Math.min(1, (x.tm || 0) / x.items) : 0;
      const $ = c => c / 100;
      return { once: $(once), visit: $(visit), logiSum: $(logi), winter: $(winter), plan: $(charge || credit), sub: $(sub), top: $(top), pre: $(pre), gst: $(gst), total: $(total), deposit: r2($(total) * share * (M.tm_deposit || 0)) };
    }
    // the same layer placed twice on one bed (a planting's mulch finish and a bed refresh): each later item is held until the
    // estimator marks it a different bed (it.sep) or removes one
    function layersOf(r) {
      const out = new Set();
      r.parts.forEach(p => (p.mats || []).forEach(m => { const b = m.fin || String(m.slot || '').split('.')[0]; if ((b === 'mulch' || b === 'soil') && ((m.ord || m.q || 0) > 0)) out.add(b); }));
      return out;
    }
    // what each irrigation care plan already covers (repair register 11): Foundation = spring startup + winterization,
    // Signature adds the summer tune-up, Premier adds a second optimization visit. Visits per year drive travel.
    const PLAN_COVERS = { 474959: [474953, 474954], 474960: [474953, 474954, 474955], 474961: [474953, 474954, 474955] };
    const PLAN_VISITS = { 474959: 2, 474960: 3, 474961: 4 };
    function jobTotals(job, P, force, cal, mpx) {
      const opts0 = { level: job.settings.level, hourly: job.settings.hourly, cal: job.settings.useCal === false ? null : cal, mp: mpx || null };
      let sub = 0, once = 0, visit = 0, cost = 0, ph = 0, tm = 0, flags = [], issues = [];
      const sids = new Set();   // one-time services with a price in this job: a service can carry its own visit minimum (min_alone)
      let rec = false;          // recurring work in the job (mowing) waives it
      const areas = job.areas.map(a => {
        const opts = Object.assign({ f: a.f }, opts0);
        let at = 0; const placed = {};
        const items = a.items.map(it => {
          const ts = itemTiers(it);
          const t = force ? (ts.includes(force) ? force : (ts.length === 1 ? ts[0] : chosenTier(it))) : chosenTier(it);
          const r = priceItem(it, t, opts, P);
          at += r.sell; cost += r.cost; ph += r.ph; if (r.tm) tm += r.sell;
          if (r.recurring) visit += r.sell; else once += r.sell;
          if (r.sell > 0) { if (r.recurring) rec = true; else sids.add(it.kind === 'svc' ? it.svc : 'other:' + (it.fam || it.kind)); }
          layersOf(r).forEach(l => { if (placed[l] && !it.sep) r.flags.push(`Overlap: ${l} is also placed by ${placed[l]} in this area. Mark this one as a different bed, or remove one`); if (!placed[l]) placed[l] = it.title || (it.kind === 'planting' ? 'the planting' : 'another item'); });
          r.flags.forEach(x => flags.push(it.title ? it.title + ': ' + x : x));
          r.flags.forEach(x => issues.push({ aid: a.id, iid: it.id, t, msg: x }));
          // blocking problems on the other options show in the proposal too
          ts.filter(x => x !== t).forEach(x => { const q = priceItem(it, x, opts, P); q.flags.filter(f => BLOCK.test(f)).forEach(f => { if (!issues.some(i => i.iid === it.id && i.msg === f)) issues.push({ aid: a.id, iid: it.id, t: x, msg: f }); }); });
          return { it, r };
        });
        sub += at;
        return { a, total: r2(at), items };
      });
      // a startup, winterization or tune-up priced on its own while a care plan on the same estimate already includes it:
      // held in either order, unless marked as an extra visit or another system (it.sep)
      const covered = new Map();
      areas.forEach(ar => ar.items.forEach(({ r }) => r.parts.forEach(p => (PLAN_COVERS[p.sid] || []).forEach(v => covered.set(v, p.name)))));
      if (covered.size) areas.forEach(ar => ar.items.forEach(({ it, r }) => {
        if (it.sep || !r.parts.length || r.parts.some(p => PLAN_COVERS[p.sid]) || !r.parts.every(p => covered.has(p.sid))) return;
        const msg = `Overlap: ${r.parts.map(p => p.name).join(', ')} is already in ${covered.get(r.parts[0].sid)} on this estimate. Remove it, or mark it as an extra visit or another system`;
        r.flags.push(msg); flags.push(msg); issues.push({ aid: ar.a.id, iid: it.id, t: r.tier, msg });
      }));
      const fl = jobFloor([...sids], rec);
      const st = settle({ once, visit, floor: fl.min, minOn: job.settings.minOn, tm, items: sub });
      return { areas, items: r2(sub), sub: st.sub, once: st.once, visit: st.visit, top: st.top, floor: fl.min, floorSvc: fl.sid, pre: st.pre, gst: st.gst, total: st.total, cost, margin: st.pre - cost, mpct: st.pre ? (st.pre - cost) / st.pre : 0, ph,
        crewDays: (job.settings.crew > 0) ? ph / (job.settings.crew * M.day_bh) : 0, tm, deposit: st.deposit, flags, issues };
    }

    return { M, S, T, MAT, REN, FAM, assessFee, TIERS, TIER_NAME, LIMITS, BLOCK, settle, gstOf: p => gstOf(p, M.gst), DIG_MACHINE_MIN, digDepth, digVol, cnum, matrix, priceService, priceItem, pricePlanting, sizeFt, hedgeFloor, PLANTING, plantHours, plantQty, potNum, itemTiers, chosenTier, jobTotals, jobFloor, taskFactor, serviceFactor, unitQty, slotQty, r2 };
  }

  const api = { Engine, TIERS, TIER_NAME, BLOCK, gstOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCE = api;
})(typeof self !== 'undefined' ? self : this);
