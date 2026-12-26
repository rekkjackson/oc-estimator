/* Site questions per service group. Each answer changes the estimate:
   f  = labour factor on the whole service, tf = factor on matching tasks (prefixes), item = a setting on the item itself (dig method),
   on/off = tasks switched, m = measurement, depth = material slot depth, slotOn = material slot switched. */
(function (root) {
  // how far the crew carries debris to the truck or trailer (Dec 2026: farm and acreage cleanups; beds already ask the wheelbarrow distance)
  const CARRY = { id: 'carry', label: 'Carry to the truck or trailer', opts: [['short', 'Under 50 ft', {}], ['long', '50–150 ft', { f: 1.15 }], ['vlong', 'Over 150 ft, or over rough ground', { f: 1.3 }]], def: 'short' };
  const G = {
    beds: { svcs: [474938, 474939, 474940, 474943, 474941], qs: [
      { id: 'target', label: 'Finished mulch depth (in)', type: 'num', def: 3 },
      { id: 'existing', label: 'Mulch already there (in)', type: 'num', def: 1, defBy: { 474943: 0 }, help: 'Only the top-up is bought and placed. Enter 0 for bare soil.' },
      { id: 'weeds', label: 'Weeds in the beds', opts: [['light', 'Light', { f: 0.85 }], ['normal', 'Normal', {}], ['heavy', 'Heavy', { f: 1.4 }]], def: 'normal' },
      { id: 'edges', label: 'Recut bed edges', opts: [['yes', 'Yes', { on: ['EDGE-CUT'] }], ['no', 'No', { off: ['EDGE-CUT'] }]], def: 'yes', only: 'EDGE-CUT' },
      { id: 'carry', label: 'Wheelbarrow distance', opts: [['short', 'Under 50 ft', {}], ['long', '50–150 ft', { tf: [['MULCH-', 'SOIL-'], 1.25] }], ['vlong', 'Over 150 ft', { tf: [['MULCH-', 'SOIL-'], 1.5] }]], def: 'short' },
    ] },
    hedge: { svcs: [474912, 474913], qs: [
      { id: 'sides', label: 'Sides to trim', opts: [['1', 'One side', { f: 0.6 }], ['2', 'Both sides', {}]], def: '2' },
      { id: 'top', label: 'Trim the top', opts: [['yes', 'Yes', {}], ['no', 'No', { f: 0.85 }]], def: 'yes' },
      { id: 'height', label: 'Hedge height', opts: [['low', 'Up to 6 ft', {}], ['mid', '6–10 ft (ladder)', { f: 1.35 }], ['high', 'Over 10 ft', { f: 1.8 }]], def: 'low' },
      { id: 'growth', label: 'Growth since last trim', opts: [['reg', 'Regular', {}], ['over', 'Overgrown', { f: 1.5 }]], def: 'reg' },
      { id: 'what', label: 'What is being cut back', opts: [['hedge', 'A hedge or shrub run (by length)', { on: ['HEDGE-REDUCE'], off: ['SHRUB-REJUV'] }], ['shrubs', 'Single shrubs (by count)', { on: ['SHRUB-REJUV'], off: ['HEDGE-REDUCE'] }], ['both', 'Both', { on: ['HEDGE-REDUCE', 'SHRUB-REJUV'] }]], def: 'hedge', only: 'SHRUB-REJUV' },
    ] },
    shrubs: { svcs: [474911], qs: [
      { id: 'size', label: 'Shrub sizes', opts: [['small', 'Mostly small', { f: 0.75 }], ['mixed', 'Mixed', {}], ['large', 'Mostly large', { f: 1.4 }]], def: 'mixed' },
      { id: 'growth', label: 'Growth since last trim', opts: [['reg', 'Regular', {}], ['over', 'Overgrown', { f: 1.4 }]], def: 'reg' },
    ] },
    mow: { svcs: [474902], qs: [
      { id: 'grass', label: 'Cut type', opts: [['reg', 'Regular weekly cut', {}], ['biweekly','Every two weeks',{f:1.3}], ['long', 'Long (first weekly cut)', { f: 1.5 }]], def: 'reg' },
      { id: 'obst', label: 'Obstacles to trim around', opts: [['few', 'Few', {}], ['many', 'Many', { f: 1.2 }]], def: 'few' },
      { id: 'clip', label: 'Clippings', opts: [['mulch', 'Mulched', {}], ['bag', 'Bagged and removed', { f: 1.15 }]], def: 'mulch' },
    ] },
    overgrowth: { svcs: [474981], qs: [
      { id: 'density', label: 'How overgrown', opts: [['light', 'Light: tall weeds and grass', { f: 0.5 }], ['normal', 'Moderate: brush and overgrown shrubs', {}], ['heavy', 'Heavy: dense brush and brambles', { f: 2 }]], def: 'normal' },
      CARRY,
    ] },
    cleanup: { svcs: [474907, 474908, 474909, 474910, 474983], qs: [
      // sets the Condition factor for this cleanup in place of the area's, so a heavy yard is not counted twice (was ×1.5 on top of Condition ×1.5)
      { id: 'debris', label: 'Leaves and debris', opts: [['light', 'Light', {}], ['normal', 'Normal', {}], ['heavy', 'Heavy', {}]], def: 'normal', sets: 'condition', help: 'Replaces the area’s Condition for this cleanup. Not answered, the cleanup follows the area’s Condition.' },
      { id: 'cutback', label: 'Cut back perennials', opts: [['no', 'No', {}], ['yes', 'Yes', { f: 1.15 }]], def: 'no' },
      CARRY,
    ] },
    lawn: { svcs: [474918, 474919, 474920, 474921, 474916, 474917, 474922, 474923], qs: [
      { id: 'cond', label: 'Lawn condition', opts: [['fair', 'Fair', {}], ['thin', 'Thin or patchy', { f: 1.1 }], ['poor', 'Very poor', { f: 1.25 }]], def: 'fair' },
      { id: 'obst', label: 'Beds, trees and obstacles in the lawn', opts: [['few', 'Few', {}], ['many', 'Many', { f: 1.15 }]], def: 'few' },
      { id: 'td', label: 'Topdressing depth (in)', type: 'num', def: 0.25, depth: 'soil', only: 'TOPDRESS' },
    ] },
    newlawn: { svcs: [474936, 474937, 474942], qs: [
      { id: 'soil', label: 'New soil to add (in)', type: 'num', def: 3, depth: 'soil' },
      { id: 'old', label: 'Remove the old lawn', opts: [['yes', 'Yes', { on: ['SOD-REMOVE'] }], ['no', 'No', { off: ['SOD-REMOVE'] }]], def: 'yes', only: 'SOD-REMOVE' },
      { id: 'grade', label: 'Grading needed', opts: [['light', 'Light levelling', {}], ['major', 'Major regrade', { tf: [['SOD-PREP', 'GRADE-'], 1.4] }]], def: 'light' },
    ] },
    patio: { svcs: [474965, 474966, 474967, 474968, 474804, 474972, 474973, 474974], qs: [
      { id: 'exc', label: 'Dig depth (in)', type: 'num', def: 8, m: 'exc', help: 'Used for excavation and soil disposal.', only: ['PATIO-EXC', 'EXC-'] },
      { id: 'dig', label: 'Digging', opts: [['auto', 'Auto', {}], ['machine', 'Mini excavator', {}], ['hand', 'By hand', {}]], def: 'auto', item: 'dig', only: ['PATIO-EXC', 'EXC-MINI'], help: 'Auto: mini excavator when access is direct and the dig is 3 yd³ or more, otherwise by hand. Excavator digs add the rental to the job.' },
      { id: 'base', label: 'Gravel base depth (in)', type: 'num', def: 6, depth: 'aggregate' },
      { id: 'pattern', label: 'Pattern', opts: [['simple', 'Simple running bond', {}], ['mixed', 'Mixed sizes', { tf: [['PATIO-PAVER', 'SLAB-', 'PATIO-STONE'], 1.15] }], ['complex', 'Herringbone or circles', { tf: [['PATIO-PAVER', 'SLAB-', 'PATIO-STONE'], 1.35] }]], def: 'simple' },
      { id: 'cuts', label: 'Cuts and curves', opts: [['few', 'Few', {}], ['many', 'Many', { tf: [['PATIO-PAVER', 'SLAB-', 'PATIO-STONE', 'PAVER-RESTRAINT'], 1.25] }]], def: 'few' },
      { id: 'frame', label: 'Timber frame around the pad (ft of timber)', type: 'num', def: '', tq: 'TIMBER-FRAME', sq: [['frameTimber', 1], ['frameFasteners', 0.5]], only: 'TIMBER-FRAME', help: 'An 8 x 12 ft pad takes 40 ft. 8 x 8 pressure-treated timber, pinned every 2 ft.' },
    ] },
    earth: { svcs: [474963, 474964, 474942], qs: [
      { id: 'exc', label: 'Dig depth (in)', type: 'num', def: 4, m: 'exc', help: 'Used for excavation and soil disposal.' },
      { id: 'base', label: 'Gravel base depth (in)', type: 'num', def: 6, depth: 'aggregate', only: 'GRAVEL-PLACE' },
      { id: 'top', label: 'Gravel top layer (in)', type: 'num', def: 2, depth: 'stone', only: 'GRAVEL-PLACE' },
      { id: 'dig', label: 'Digging', opts: [['auto', 'Auto', {}], ['machine', 'Mini excavator', {}], ['hand', 'By hand', {}]], def: 'auto', item: 'dig', only: ['PATIO-EXC', 'EXC-MINI'], help: 'Auto: mini excavator when access is direct and the dig is 3 yd³ or more, otherwise by hand. Excavator digs add the rental to the job.' },
    ] },
    wall: { svcs: [474976, 474977, 474824], qs: [
      { id: 'height', label: 'Wall height (ft)', type: 'num', def: 2, m: 'height' },
      { id: 'dig', label: 'Digging', opts: [['auto', 'Auto', {}], ['machine', 'Mini excavator', {}], ['hand', 'By hand', {}]], def: 'auto', item: 'dig', only: ['PATIO-EXC', 'EXC-MINI'], help: 'Auto: mini excavator when access is direct and the dig is 3 yd³ or more, otherwise by hand. Excavator digs add the rental to the job.' },
      { id: 'drain', label: 'Drain pipe behind the wall', opts: [['yes', 'Yes', { on: ['DRAIN-PIPE'], slotOn: [['collectorPipe', true], ['outletPipe', true]] }], ['no', 'No', { off: ['DRAIN-PIPE'], slotOn: [['collectorPipe', false], ['outletPipe', false]] }]], def: 'yes' },
      { id: 'caps', label: 'Cap units on top', opts: [['yes', 'Yes', { slotOn: [['wallCaps', true]] }], ['no', 'No', { slotOn: [['wallCaps', false]] }]], def: 'yes' },
      { id: 'corners', label: 'Corners and curves', opts: [['none', 'Straight', {}], ['some', 'Some', { tf: [['WALL-'], 1.15] }], ['many', 'Many', { tf: [['WALL-'], 1.3] }]], def: 'none' },
      { id: 'site', label: 'Site difficulty', opts: [['normal', 'Normal', {}], ['hard', 'Tight access, roots or a slope', { tf: [['WALL-', 'EXC-', 'GRAVEL-PLACE', 'BACKFILL', 'DRAIN-'], 1.5] }], ['vhard', 'Very difficult: carried in by hand on level ground, or dug among roots', { tf: [['WALL-', 'EXC-', 'GRAVEL-PLACE', 'BACKFILL', 'DRAIN-'], 2.5] }], ['carry', 'Everything carried by hand down a slope, steps or a long narrow path', { tf: [['WALL-', 'EXC-', 'GRAVEL-PLACE', 'BACKFILL', 'DRAIN-'], 4] }]], def: 'normal', help: 'A small wall on a hard site takes far longer per foot. Your 2024 wall under the cedar (20 ft down a slope, round a corner, all by hand) was budgeted at 57 hours and took about a week with 2 to 3 helpers: that is the last option.' },
      { id: 'steps', label: 'Steps built into the wall (risers, about 4 ft wide)', type: 'num', def: '', tq: 'WALL-STEP', sq: [['stepBlocks', 4], ['stepCaps', 3]], only: 'WALL-STEP', help: 'Each riser adds 2 hours, 4 wall units and 3 caps. A 4 ft wall needs about 7.' },
    ] },
    irrig: { svcs: [474953, 474954, 474955, 474959, 474960, 474961, 474956, 474957], qs: [
      { id: 'zones', label: 'Number of zones', type: 'num', def: '', m: 'zones' },
      { id: 'access', label: 'Valve boxes and controller', opts: [['easy', 'Easy to reach', {}], ['hard', 'Buried or hard to find', { f: 1.2 }]], def: 'easy' },
      { id: 'age', label: 'System age', opts: [['new', 'Under 10 years', {}], ['old', 'Older system', { f: 1.2 }]], def: 'new' },
    ] },
    gutter: { svcs: [474985], qs: [
      { id: 'storeys', label: 'Storeys', opts: [['1', 'One', {}], ['2', 'Two', { f: 1.4 }], ['3', 'Three', { f: 1.8 }]], def: '1' },
      { id: 'guards', label: 'Gutter guards to lift', opts: [['no', 'No', {}], ['yes', 'Yes', { f: 1.3 }]], def: 'no' },
    ] },
    wash: { svcs: [474986, 474975], qs: [
      { id: 'cond', label: 'Moss and staining', opts: [['light', 'Light', { f: 0.85 }], ['normal', 'Normal', {}], ['heavy', 'Heavy moss', { f: 1.3 }]], def: 'normal' },
    ] },
    lights: { svcs: [474987], qs: [
      { id: 'diff', label: 'Difficulty', opts: [['easy', 'Easy: one storey, simple roofline ($7/ft)', {}], ['mod', 'Moderate: two storeys or some wrapping ($9/ft)', { f: 9 / 7 }], ['hard', 'Hard: steep, high or lots of wrapping ($11/ft)', { f: 11 / 7 }]], def: 'mod' },
    ] },
    trees: { svcs: [474914], qs: [
      { id: 'size', label: 'Tree size', opts: [['young', 'Young or dwarf (under about 8 ft)', { f: 0.4 }], ['small', 'Small (from the ground)', { f: 0.8 }], ['med', 'Medium (ladder)', {}], ['large', 'Large', { f: 1.6 }]], def: 'med' },
      { id: 'last', label: 'Last pruned', opts: [['recent', 'Within 2 years', {}], ['long', 'Longer ago', { f: 1.4 }]], def: 'recent' },
    ] },
    raised: { svcs: [478122], qs: [
      { id: 'rows', label: 'Bed height', opts: [['2', '11 in (2 boards)', {}], ['3', '17 in (3 boards)', { f: 1.3 }], ['4', '22 in (4 boards)', { f: 1.6 }]], def: '2', m: 'rows' },
      { id: 'mesh', label: 'Critter mesh under the bed', opts: [['no', 'No', { slotOn: [['bedMesh', false]] }], ['yes', 'Yes (voles or moles)', { slotOn: [['bedMesh', true]] }]], def: 'no' },
      { id: 'ground', label: 'Ground', opts: [['level', 'Level, bare or mulched', {}], ['lawn', 'Lawn to lift first', { f: 1.15 }], ['slope', 'Sloped: dig in to level', { f: 1.3 }]], def: 'level' },
      { id: 'carry', label: 'Soil carry distance', opts: [['short', 'Under 50 ft', {}], ['long', '50–150 ft', { f: 1.15 }]], def: 'short' },
    ] },
    treerm: { svcs: [478121], qs: [
      { id: 'size', label: 'Tree size', opts: [['small', 'Small (under 15 ft)', { f: 0.75 }], ['med', 'Medium (15–25 ft)', {}], ['large', 'Larger (25–35 ft)', { f: 1.75 }]], def: 'med', help: 'Over 35 ft, near power lines or leaning over the house: refer to an arborist.' },
      { id: 'drop', label: 'Room to drop it', opts: [['open', 'Open: fell in one piece', {}], ['tight', 'Tight: near house or fence, take down in sections', { f: 1.4 }]], def: 'open' },
      { id: 'stump', label: 'Stump', opts: [['flush', 'Cut flush to the ground', { off: ['STUMP-DIG'] }], ['dig', 'Dig out (small stumps only)', { f: 1.4, on: ['STUMP-DIG'] }]], def: 'flush' },
      { id: 'wood', label: 'Wood and brush', opts: [['haul', 'Haul everything away', {}], ['rounds', 'Leave wood rounds, haul the brush', { f: 0.9 }]], def: 'haul' },
    ] },
    removal: { svcs: [474947], qs: [
      { id: 'size', label: 'Shrub size', opts: [['small', 'Mostly small', { f: 0.8 }], ['med', 'Medium', {}], ['large', 'Large', { f: 1.5 }]], def: 'med' },
      { id: 'roots', label: 'Roots', opts: [['cut', 'Cut at ground level', {}], ['dig', 'Dig out root balls', { f: 1.4 }]], def: 'dig' },
      CARRY,
    ] },
    invasive: { svcs: [474982], qs: [
      { id: 'density', label: 'Density', opts: [['light', 'Scattered', { f: 0.8 }], ['normal', 'Patches', {}], ['heavy', 'Solid cover', { f: 1.5 }]], def: 'normal' },
      CARRY,
    ] },
    drainage: { svcs: [474812, 474813, 474793, 474786, 474768, 474825], qs: [
      { id: 'note', label: 'What did you see on site?', type: 'text', def: '' },
    ] },
  };
  const hasOnly = (q, s) => !q.only || (s.tasks || []).some(t => [].concat(q.only).some(p => t.startsWith(p)));
  const BY = {};
  Object.entries(G).forEach(([g, v]) => v.svcs.forEach(s => (BY[s] = BY[s] || []).push(g)));
  // apply the item's answers to its services: returns nothing, mutates item.qf / item.tf / cfg / m
  function apply(item, E) {
    const qa = item.qa || {}; item.qf = {}; item.tf = {}; delete item.fo;
    const sids = [...new Set(E.itemTiers(item).flatMap(t => item.kind === 'family' ? (((E.FAM[item.fam] || { tiers: {} }).tiers)[t] || []) : [item.svc]))];
    sids.forEach(sid => (BY[sid] || []).forEach(g => G[g].qs.forEach(q => {
      const s = E.S[sid]; if (!s) return;
      if (!hasOnly(q, s)) return;
      const key = g + '.' + q.id; const v = qa[key] != null ? qa[key] : q.def;
      item.cfg = item.cfg || {}; const cfg = item.cfg[sid] = item.cfg[sid] || { tasks: {}, slots: {} }; cfg.tasks = cfg.tasks || {}; cfg.slots = cfg.slots || {};
      if (q.type === 'num') {
        // Bed refresh: the mulch to buy and place is the finished depth less what is already there (3 in and 1 in unless answered).
        // It sets the mulch material and, on the level priced by the yard, the yards of labour too.
        if (g === 'beds' && (q.id === 'target' || q.id === 'existing')) {
          if (q.id === 'existing') {
            const ans = k => qa[k] != null && qa[k] !== '', tgt = ans('beds.target') ? +qa['beds.target'] : 3, ex = ans('beds.existing') ? +qa['beds.existing'] : (q.defBy && q.defBy[sid] != null ? q.defBy[sid] : q.def), d = Math.max(0.5, tgt - ex);
            const ms = (s.slots || []).filter(sl => sl.slot.split('.')[0] === 'mulch');
            ms.forEach(sl => { cfg.slots[sl.slot] = Object.assign(cfg.slots[sl.slot] || {}, { depth: d }); });
            if (s.unit === 'yd³' && ms.some(sl => sl.on)) item.m.depth = d;
          }
          return;
        }
        if (qa[key] == null || qa[key] === '') {
          // an answer that was cleared takes its task and materials off again
          if (q.sq) { if (q.tq && cfg.tasks[q.tq]) delete cfg.tasks[q.tq]; q.sq.forEach(([b]) => { if (cfg.slots[b]) delete cfg.slots[b]; }); }
          return; }
        const n = +v;
        if (q.m) item.m[q.m] = n;
        if (q.tq) { cfg.tasks[q.tq] = Object.assign(cfg.tasks[q.tq] || {}, { q: n, on: n > 0 }); }
        // sq: material slots bought per unit of the answer (steps in a wall, timber round a pad)
        if (q.sq) q.sq.forEach(([b, per]) => (s.slots || []).forEach(sl => { if (sl.slot === b) cfg.slots[b] = Object.assign(cfg.slots[b] || {}, { q: Math.ceil(n * per), on: n > 0 }); }));
        if (q.depth) (s.slots || []).forEach(sl => { if (sl.slot.split('.')[0] === q.depth) cfg.slots[sl.slot] = Object.assign(cfg.slots[sl.slot] || {}, { depth: n }); });
        return;
      }
      if (q.type === 'text') return;
      const opt = (q.opts || []).find(o => o[0] === String(v)); if (!opt) return;
      // sets: the answer replaces one of the area's site factors for this service (only once answered)
      if (q.sets) { if (qa[key] != null) { item.fo = item.fo || {}; item.fo[sid] = Object.assign(item.fo[sid] || {}, { [q.sets]: opt[0] }); } return; }
      if (q.item) { if (qa[key] != null && opt[0] !== 'auto') item[q.item] = opt[0]; else delete item[q.item]; }
      if (q.m) item.m[q.m] = +opt[0];
      const fx = {...(opt[2] || {})};
      const factor = E.M?.fieldFactors?.[key+'.'+opt[0]];
      if(Number.isFinite(factor)&&factor>0){
        if(fx.f)fx.f=factor;
        if(fx.tf)fx.tf=[fx.tf[0],factor];
      }
      if (fx.f) item.qf[sid] = (item.qf[sid] || 1) * fx.f;
      if (fx.tf) { const [pre, f] = fx.tf; (s.tasks || []).forEach(t => { if (pre.some(p => t.startsWith(p))) { item.tf[sid] = item.tf[sid] || {}; item.tf[sid][t] = (item.tf[sid][t] || 1) * f; } }); }
      if (qa[key] == null) return; // defaults never override manual task/material choices
      (fx.on || []).forEach(t => { if ((s.tasks || []).includes(t)) cfg.tasks[t] = Object.assign(cfg.tasks[t] || {}, { on: true }); });
      (fx.off || []).forEach(t => { if ((s.tasks || []).includes(t)) cfg.tasks[t] = Object.assign(cfg.tasks[t] || {}, { on: false }); });
      (fx.slotOn || []).forEach(([b, on]) => (s.slots || []).forEach(sl => { if (sl.slot.split('.')[0] === b) cfg.slots[sl.slot] = Object.assign(cfg.slots[sl.slot] || {}, { on }); }));
    })));
  }
  function groupsFor(item, E) {
    const sids = [...new Set(E.itemTiers(item).flatMap(t => item.kind === 'family' ? (((E.FAM[item.fam] || { tiers: {} }).tiers)[t] || []) : [item.svc]))];
    const gs = [...new Set(sids.flatMap(s => BY[s] || []))];
    return gs.map(g => ({ g, qs: G[g].qs.filter(q => sids.some(sid => E.S[sid] && hasOnly(q, E.S[sid]))) })).filter(x => x.qs.length);
  }
  function summary(item, E) {
    const qa = item.qa || {}, out = [];
    groupsFor(item, E).forEach(({ g, qs }) => qs.forEach(q => { const k = g + '.' + q.id; if (qa[k] == null || qa[k] === '') return; const o = (q.opts || []).find(x => x[0] === String(qa[k])); if (q.item && o && o[0] === 'auto') return; out.push(q.label + ': ' + (o ? o[1] : qa[k])); }));
    return out;
  }
  const api = { G, BY, apply, groupsFor, summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCQ = api;
})(typeof self !== 'undefined' ? self : this);
