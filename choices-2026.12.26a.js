/* Client "this or that" choices per option level. Only products our suppliers stock (checked 2026-12-07; owner: dark fractured is not available). Styling choices keep the price; a choice listed in MATS swaps the material and its cost.
   Each group: id, label, kind ('pattern' | 'colour' | 'text'), options [value, label, swatch]. */
(function (root) {
  /* Supplier: Sharecost Rental & Sales (sharecost.ca). Products named in the Service Reference (Classic Standard paver,
     Allan Block AB Collection) and on Sharecost's lists. Colours are the ones made for BC; confirm stock at the yard. */
  const PAVER_PATTERNS = [['running', 'Running bond', 'running'], ['herring', 'Herringbone', 'herring']];
  const SLAB_PATTERNS = [['grid', 'Grid', 'grid'], ['offset', 'Offset', 'offset']];
  // Belgard 2026 Canada West colours for Classic Standard and Old Country Stone (also Harvest, Cheswick on order)
  const TONES_PAVER = [['charcoal', 'Charcoal', '#3d3f41'], ['natural', 'Natural', '#b49e82'], ['shadedgrey', 'Shaded Grey', '#8d8b85']];
  const TONES_SLAB = [['grey', 'Natural grey', '#a3a39d'], ['charcoal', 'Charcoal', '#4a4c4e']];
  const SETS = {
    slabs: [
      { id: 'finish', label: 'Slab', kind: 'text', options: [['utility', 'Grey utility slab', null, 'Grey utility slab 24" x 24"'], ['smooth', 'Traditional smooth slab (costs more)', null, 'Traditional Smooth Slab 24" x 24"'], ['aggregate', 'Exposed aggregate slab (costs more)', null, 'Exposed Aggregate Slab']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: TONES_SLAB, only: ['finish', 'smooth'] },
      { id: 'pattern', label: 'Pattern', kind: 'pattern', options: SLAB_PATTERNS },
    ],
    pavers: [
      { id: 'style', label: 'Paver', kind: 'text', options: [['standard', 'Classic Standard (smooth)', null, 'Belgard Classic Standard paver'], ['rough', 'Old Country Stone (tumbled, costs more)', null, 'Belgard Old Country Stone paver']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: TONES_PAVER },
      { id: 'pattern', label: 'Pattern', kind: 'pattern', options: PAVER_PATTERNS },
    ],
    stone: [
      { id: 'stone', label: 'Flagstone', kind: 'text', options: [['sanjuan', 'San Juan Grey slate', '#6e7273', 'San Juan Grey slate flagstone'], ['cowboy', 'Cowboy Coffee mica (costs more)', '#7b5d41', 'Cowboy Coffee mica flagstone']] },
    ],
    smoothwall: [
      { id: 'tone', label: 'Colour', kind: 'colour', options: [['natural', 'Natural', '#b9b2a6'], ['charcoal', 'Charcoal', '#4a4c4e'], ['graphite', 'Graphite', '#6b6d70']] },
    ],
    block: [
      { id: 'tone', label: 'Colour', kind: 'colour', options: [['grey', 'Grey', '#9a9a96'], ['sandstone', 'Sandstone', '#c4ad88']] },
      { id: 'pattern', label: 'Coursing', kind: 'pattern', options: [['straight', 'Straight courses (AB Classic)', 'running', 'Allan Block AB Classic'], ['ashlar', 'Patterned wall (mixed AB sizes)', 'ashlar', 'Allan Block AB Collection, mixed sizes']] },
    ],
    wallstone: [
      { id: 'stone', label: 'Wall material', kind: 'text', options: [['stone', 'Natural basalt wallstone', null, 'Natural Basalt Wallstone'], ['boulder', 'Basalt boulders']] },
    ],
    border: [
      { id: 'style', label: 'Border', kind: 'text', options: [['paver', 'Classic Standard (smooth)', null, 'Belgard Classic Standard paver'], ['tumbled', 'Old Country Stone (tumbled, costs more)', null, 'Belgard Old Country Stone paver']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: TONES_PAVER },
      { id: 'layout', label: 'Layout', kind: 'pattern', options: [['sailor', 'Laid flat (single row)', 'sailor'], ['soldier', 'On end (soldier course)', 'soldier']] },
    ],
    mulch: [
      { id: 'mulch', label: 'Mulch', kind: 'colour', options: [['finedark', 'Fine dark bark', '#3b2a1f'], ['medium', 'Dark medium bark', '#5a3f2c']] },
    ],
    rock: [
      { id: 'rock', label: 'Rock', kind: 'colour', options: [['river', 'River rock', '#9c968c'], ['pea', 'Pea gravel', '#b7a88e']] },
    ],
    chips: [
      { id: 'stone', label: 'Gravel', kind: 'colour', options: [['drive', 'Driveway chip, 1/2 in', '#8d8780'], ['cart', 'Cart path chip, 1/4 to 3/8 in (costs more)', '#a39a8c']] },
    ],
  };
  // service id -> choice set
  const BY = {
    474967: 'slabs', 474972: 'slabs',
    474968: 'pavers', 474966: 'pavers', 474973: 'pavers', 474974: 'pavers',
    474804: 'stone',
    474824: 'smoothwall',
    474950: 'border',
    474938: 'mulch', 474939: 'mulch', 474940: 'mulch', 474941: 'mulch', 474943: 'mulch',
    474952: 'rock', 474962: 'chips', 474963: 'chips', 474964: 'chips',
  };
  function groups(sid, item, t) { const gs = SETS[BY[sid]] || []; return item ? gs.filter(g => !g.only || value(item, t, sid, g.only[0]) === g.only[1]) : gs; }
  // choices that change the material bought (and so the price): set.group.value -> slot + material id
  // a key may join conditions with '&' (finish and colour); the most specific match wins
  const MATS = { 'stone.stone.cowboy': { slot: 'stone', mid: 'SC-CC-2' }, 'pavers.style.standard': { slot: 'pavers', mid: 'OC-PAVER-CLASSIC' }, 'pavers.style.rough': { slot: 'pavers', mid: 'OC-PAVER-TUMBLED' }, 'border.style.paver': { slot: 'edgingBlock', mid: 'OC-PAVER-CLASSIC' }, 'border.style.tumbled': { slot: 'edgingBlock', mid: 'OC-PAVER-TUMBLED' }, 'rock.rock.river': { slot: 'stone', mid: 'AGG-009' }, 'rock.rock.pea': { slot: 'stone', mid: 'AGG-006' }, 'chips.stone.drive': { slot: 'stone', mid: 'AGG-003' }, 'chips.stone.cart': { slot: 'stone', mid: 'AGG-005' }, 'mulch.mulch.finedark': { slot: 'mulch', mid: 'MUL-002' }, 'mulch.mulch.medium': { slot: 'mulch', mid: 'MUL-001' }, 'slabs.finish.aggregate': { slot: 'slabUnits', mid: 'ALB-001' }, 'slabs.finish.smooth': { slot: 'slabUnits', mid: 'SC-SLAB-TRAD' }, 'slabs.finish.smooth&tone.charcoal': { slot: 'slabUnits', mid: 'SC-SLAB-TRAD-C' } };
  // product photos, only where the maker labels exactly what the photo shows. key: set.group.value
  const BEL = 'https://www.belgard.com/wp-content/uploads/sites/2/';
  const IMG = {
    'pavers.style.standard': [BEL + 'c891c4f7c2b414585a39e4bbcf9db9a471fe12ab.jpg', 'Belgard Classic Standard', 'Belgard'],
    'pavers.style.rough': [BEL + '1584045d4690e3073fd70d2d44fd1754b736d8f7.jpg', 'Belgard Old Country Stone', 'Belgard'],
    'border.style.paver': [BEL + 'c891c4f7c2b414585a39e4bbcf9db9a471fe12ab.jpg', 'Belgard Classic Standard', 'Belgard'],
    'border.style.tumbled': [BEL + '1584045d4690e3073fd70d2d44fd1754b736d8f7.jpg', 'Belgard Old Country Stone', 'Belgard'],
  };
  const FIXED_IMG = { 474977: ['https://old.allanblock.com/images/ProducersColors/expocrete_grey_walls.jpg', 'Allan Block AB Collection in Grey', 'Allan Block'] };
  const LS = 'https://www.landscapesupply.com/catalog/attachments/';
  const TONE_IMG = {
    standard: { charcoal: LS + 'classic-standard_charcoal.jpg', natural: LS + 'classic-standard_natural.jpg', shadedgrey: LS + 'classic-standard_shaded-grey.jpg' },
    rough: { charcoal: LS + 'old-country_charcoal.jpg', natural: LS + 'old-country_natural.jpg', shadedgrey: LS + 'old-country_shadow.jpg' },
  };
  // picture for one option tile: maker photo where one exists, else null (the tile draws the colour or pattern)
  function tileImg(item, t, sid, gid, v) {
    const set = BY[sid];
    if (gid === 'tone' && (set === 'pavers' || set === 'border')) { const st = value(item, t, sid, 'style'); const k = set === 'border' ? (st === 'tumbled' ? 'rough' : 'standard') : st; return (TONE_IMG[k] || {})[v] || null; }
    const x = IMG[`${set}.${gid}.${v}`]; return x ? x[0] : null;
  }
  function img(sid, gid, v) { return IMG[`${BY[sid]}.${gid}.${v}`] || null; }
  const IMG_URLS = [...new Set(Object.values(IMG).concat(Object.values(FIXED_IMG)).map(x => x[0]).concat(Object.values(TONE_IMG).flatMap(o => Object.values(o))))];
  // small drawings so patterns read without photos
  function swatch(kind, key, big) {
    if (kind === 'colour') return big ? `<span class="tfill" style="background:${key}"></span>` : `<span class="sw" style="background:${key}"></span>`;
    const st = 'fill="#e9ece8" stroke="#55605a" stroke-width="1.2"';
    const R = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${st}/>`;
    let g = '';
    if (key === 'running' || key === 'offset') { for (let r = 0; r < 4; r++) for (let c = -1; c < 4; c++) g += R(c * 12 + (r % 2 ? 6 : 0), r * 9, 12, 9); }
    else if (key === 'grid') { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g += R(c * 12, r * 12, 12, 12); }
    else if (key === 'diagonal') { g = `<g transform="rotate(45 18 18)">`; for (let r = -2; r < 5; r++) for (let c = -2; c < 5; c++) g += R(c * 10, r * 10, 10, 10); g += '</g>'; }
    else if (key === 'herring') { const u = 4.5; for (let sh = -8; sh < 10; sh++) for (let k = -10; k < 12; k++) { const x = k * u + sh * 2 * u, y = k * u - sh * 2 * u; g += R(x, y, 2 * u, u) + R(x, y + u, u, 2 * u); } }
    else if (key === 'basket') { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const x = c * 12, y = r * 12; g += ((r + c) % 2) ? R(x, y, 12, 6) + R(x, y + 6, 12, 6) : R(x, y, 6, 12) + R(x + 6, y, 6, 12); } }
    else if (key === 'random' || key === 'ashlar') { const pts = key === 'random' ? [[0, 0, 16, 11], [16, 0, 20, 14], [0, 11, 11, 15], [11, 14, 14, 10], [25, 14, 11, 12], [0, 26, 18, 10], [18, 24, 18, 12]] : [[0, 0, 18, 12], [18, 0, 18, 6], [18, 6, 9, 6], [27, 6, 9, 6], [0, 12, 12, 12], [12, 12, 24, 12], [0, 24, 24, 12], [24, 24, 12, 12]]; pts.forEach(p => g += R(...p)); }
    else if (key === 'sailor') { for (let c = 0; c < 4; c++) g += R(c * 9, 13, 9, 10); g = `<rect x="0" y="0" width="36" height="13" fill="#cfe6c9"/>` + g + `<rect x="0" y="23" width="36" height="13" fill="#d9c8b4"/>`; }
    else if (key === 'soldier') { for (let c = 0; c < 8; c++) g += R(c * 4.5, 8, 4.5, 20); g = `<rect x="0" y="0" width="36" height="8" fill="#cfe6c9"/>` + g + `<rect x="0" y="28" width="36" height="8" fill="#d9c8b4"/>`; }
    return `<svg class="${big ? 'tpat' : 'pat'}" viewBox="0 0 36 36" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><clipPath id="c${key}"><rect width="36" height="36" rx="4"/></clipPath><g clip-path="url(#c${key})"><rect width="36" height="36" fill="#e9ece8"/>${g}</g></svg>`;
  }
  // chosen value for a tier, falling back to the first option
  function value(item, t, sid, gid) { const g = groups(sid).find(x => x.id === gid); const v = (((item.sel || {})[t] || {})[sid] || {})[gid]; return v || (g && g.options[0][0]); }
  // services built from one standard product: no options to pick, the product is still named
  const FIXED = { 474977: 'Wall block: Allan Block AB Collection, Grey', 474824: 'Wall block: Keystone Compac SmoothStone' };
  function summary(item, t, sid) { if (FIXED[sid]) return [FIXED[sid]]; return groups(sid, item, t).map(g => { const v = value(item, t, sid, g.id); const o = g.options.find(x => x[0] === v) || g.options[0]; return `${g.label}: ${g.kind === 'text' && o[3] ? o[3] : o[1]}`; }); }
  const api = { SETS, BY, FIXED, FIXED_IMG, IMG_URLS, MATS, groups, swatch, value, summary, img, tileImg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCC = api;
})(typeof self !== 'undefined' ? self : this);
