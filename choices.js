/* Client "this or that" choices per option level. Styling only: the price stays the same within a level.
   Each group: id, label, kind ('pattern' | 'colour' | 'text'), options [value, label, swatch]. */
(function (root) {
  const PAVER_PATTERNS = [['running', 'Running bond', 'running'], ['herring', 'Herringbone', 'herring'], ['basket', 'Basketweave', 'basket']];
  const SLAB_PATTERNS = [['grid', 'Grid', 'grid'], ['offset', 'Offset', 'offset'], ['diagonal', 'Diagonal', 'diagonal']];
  const TONES_PAVER = [['charcoal', 'Charcoal', '#3d3f41'], ['natural', 'Natural blend', '#b49e82']];
  const TONES_SLAB = [['grey', 'Natural grey', '#a3a39d'], ['charcoal', 'Charcoal', '#4a4c4e']];
  const SETS = {
    slabs: [
      { id: 'finish', label: 'Finish', kind: 'text', options: [['smooth', 'Smooth'], ['aggregate', 'Exposed aggregate']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: TONES_SLAB },
      { id: 'pattern', label: 'Pattern', kind: 'pattern', options: SLAB_PATTERNS },
    ],
    pavers: [
      { id: 'style', label: 'Paver style', kind: 'text', options: [['standard', 'Standard paver'], ['rough', 'Rough brick (tumbled)']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: TONES_PAVER },
      { id: 'pattern', label: 'Pattern', kind: 'pattern', options: PAVER_PATTERNS },
    ],
    stone: [
      { id: 'stone', label: 'Stone', kind: 'text', options: [['flagstone', 'Natural flagstone'], ['cut', 'Cut stone']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: [['grey', 'Grey', '#8f9294'], ['warm', 'Warm', '#a8896a']] },
      { id: 'pattern', label: 'Layout', kind: 'pattern', options: [['random', 'Random', 'random'], ['ashlar', 'Ashlar', 'ashlar']] },
    ],
    block: [
      { id: 'face', label: 'Block face', kind: 'text', options: [['smooth', 'Smooth face'], ['tumbled', 'Tumbled (rough) face']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: TONES_PAVER },
      { id: 'pattern', label: 'Coursing', kind: 'pattern', options: [['straight', 'Straight courses', 'running'], ['ashlar', 'Ashlar (random sizes)', 'ashlar']] },
    ],
    wallstone: [
      { id: 'stone', label: 'Wall material', kind: 'text', options: [['stone', 'Natural stone'], ['boulder', 'Basalt boulders']] },
    ],
    border: [
      { id: 'style', label: 'Border style', kind: 'text', options: [['paver', 'Border paver'], ['tumbled', 'Tumbled block']] },
      { id: 'tone', label: 'Colour', kind: 'colour', options: TONES_PAVER },
      { id: 'layout', label: 'Layout', kind: 'pattern', options: [['sailor', 'Laid flat (single row)', 'sailor'], ['soldier', 'On end (soldier course)', 'soldier']] },
    ],
    mulch: [
      { id: 'mulch', label: 'Mulch', kind: 'colour', options: [['finedark', 'Fine dark bark', '#3b2a1f'], ['medium', 'Medium bark', '#6a4a33'], ['chip', 'Natural wood chips', '#a07c55']] },
    ],
    rock: [
      { id: 'rock', label: 'Rock', kind: 'colour', options: [['river', 'River rock', '#9c968c'], ['darkfrac', 'Dark fractured', '#4e5052'], ['pea', 'Pea gravel', '#b7a88e'], ['bluewhite', 'Blue or white decorative', '#c9d3dc']] },
      { id: 'size', label: 'Size', kind: 'text', options: [['small', '1/2" to 3/4"'], ['large', '1-1/2" to 3"']] },
    ],
  };
  // service id -> choice set
  const BY = {
    474967: 'slabs', 474965: 'rock', 474972: 'slabs',
    474968: 'pavers', 474966: 'pavers', 474973: 'pavers', 474974: 'pavers',
    474804: 'stone',
    474977: 'block', 474824: 'wallstone',
    474950: 'border',
    474938: 'mulch', 474939: 'mulch', 474940: 'mulch', 474941: 'mulch', 474943: 'mulch',
    474952: 'rock', 474962: 'rock', 474963: 'rock', 474964: 'rock',
  };
  function groups(sid) { return SETS[BY[sid]] || []; }
  // small drawings so patterns read without photos
  function swatch(kind, key) {
    if (kind === 'colour') return `<span class="sw" style="background:${key}"></span>`;
    const st = 'fill="#e9ece8" stroke="#55605a" stroke-width="1.2"';
    const R = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${st}/>`;
    let g = '';
    if (key === 'running' || key === 'offset') { for (let r = 0; r < 4; r++) for (let c = -1; c < 4; c++) g += R(c * 12 + (r % 2 ? 6 : 0), r * 9, 12, 9); }
    else if (key === 'grid') { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g += R(c * 12, r * 12, 12, 12); }
    else if (key === 'diagonal') { g = `<g transform="rotate(45 18 18)">`; for (let r = -2; r < 5; r++) for (let c = -2; c < 5; c++) g += R(c * 10, r * 10, 10, 10); g += '</g>'; }
    else if (key === 'herring') { for (let r = -1; r < 5; r++) for (let c = 0; c < 4; c++) { const x = c * 9, y = r * 9 + c * 4.5; g += (c % 2) ? R(x, y, 9, 4.5) + R(x, y + 4.5, 4.5, 9) : R(x, y, 4.5, 9) + R(x + 4.5, y, 9, 4.5); } }
    else if (key === 'basket') { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const x = c * 12, y = r * 12; g += ((r + c) % 2) ? R(x, y, 12, 6) + R(x, y + 6, 12, 6) : R(x, y, 6, 12) + R(x + 6, y, 6, 12); } }
    else if (key === 'random' || key === 'ashlar') { const pts = key === 'random' ? [[0, 0, 16, 11], [16, 0, 20, 14], [0, 11, 11, 15], [11, 14, 14, 10], [25, 14, 11, 12], [0, 26, 18, 10], [18, 24, 18, 12]] : [[0, 0, 18, 12], [18, 0, 18, 6], [18, 6, 9, 6], [27, 6, 9, 6], [0, 12, 12, 12], [12, 12, 24, 12], [0, 24, 24, 12], [24, 24, 12, 12]]; pts.forEach(p => g += R(...p)); }
    else if (key === 'sailor') { for (let c = 0; c < 4; c++) g += R(c * 9, 13, 9, 10); g = `<rect x="0" y="0" width="36" height="13" fill="#cfe6c9"/>` + g + `<rect x="0" y="23" width="36" height="13" fill="#d9c8b4"/>`; }
    else if (key === 'soldier') { for (let c = 0; c < 8; c++) g += R(c * 4.5, 8, 4.5, 20); g = `<rect x="0" y="0" width="36" height="8" fill="#cfe6c9"/>` + g + `<rect x="0" y="28" width="36" height="8" fill="#d9c8b4"/>`; }
    return `<svg class="pat" viewBox="0 0 36 36" aria-hidden="true"><clipPath id="c${key}"><rect width="36" height="36" rx="4"/></clipPath><g clip-path="url(#c${key})"><rect width="36" height="36" fill="#e9ece8"/>${g}</g></svg>`;
  }
  // chosen value for a tier, falling back to the first option
  function value(item, t, sid, gid) { const g = groups(sid).find(x => x.id === gid); const v = (((item.sel || {})[t] || {})[sid] || {})[gid]; return v || (g && g.options[0][0]); }
  function summary(item, t, sid) { return groups(sid).map(g => { const v = value(item, t, sid, g.id); const o = g.options.find(x => x[0] === v) || g.options[0]; return `${g.label}: ${o[1]}`; }); }
  const api = { SETS, BY, groups, swatch, value, summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OCC = api;
})(typeof self !== 'undefined' ? self : this);
