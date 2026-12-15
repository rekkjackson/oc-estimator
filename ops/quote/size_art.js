#!/usr/bin/env node
/* Draws the picture cards for the website quote's size picker: top-down sketches of a property, drawn to scale in feet,
   with the part being measured highlighted (lawn, garden beds, cleanup area, hedge, edge, wall, hard surface, patio).
     node ops/quote/size_art.js            writes quote/img/sizes/<size>-<n>.svg (n = preset number, from 1)
   offerings.json "sizes.<size>.look" points each preset at its picture and gives the plain-language line under it.
   A real photo (for example a drone shot of one of our jobs, about 480 x 360, JPEG) can replace any of these: put it in
   quote/img/ and change that preset's "img". Keep the same view and scale across one size row, so the cards compare. */
'use strict';
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '../../quote/img/sizes');
const VW = 200, VH = 150;
const C = {
  bg: '#e4e9e1', street: '#c3c8c0', curb: '#aeb4ab', lawn: '#d3e4cb', lawnHi: '#5db24f', lawnHi2: '#52a645',
  roof: '#5e6863', ridge: '#808a85', drive: '#cfd2cb', bed: '#c9b49a', bedHi: '#8b5a2b', plant: '#3f8a37',
  tree: '#2f6b2a', tree2: '#3f8a37', fence: '#9aa297', hedge: '#1f6b19', hedge2: '#2f8a26', edge: '#f2a33a',
  clean: '#f0b03c', wall: '#7b6d5f', wall2: '#a39383', paver: '#d9cbb8', paverHi: '#c7a982', joint: '#b39a78', wood: '#8a6a4a', seat: '#f3efe6',
  meadow: '#c9d9b4',
};
const r1 = n => Math.round(n * 100) / 100;

// one scene in feet: { W, D } lot, drawn with the street along the bottom, scaled to fit the card
function scene(W, D, draw, opt = {}) {
  const m = opt.margin == null ? 8 : opt.margin, st = opt.street == null ? 14 : opt.street;
  // lots are deeper than wide: drawn turned a quarter turn, street on the right, so they fill a landscape card
  const ww = W + 2 * m, wd = D + m + st;
  const s = Math.min(VW / wd, VH / ww), ox = (VW - wd * s) / 2, oy = (VH - ww * s) / 2;
  const body = draw({ W, D });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="${VW * 2}" height="${VH * 2}">
<defs><pattern id="mow" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="${C.lawnHi}"/><rect width="5" height="10" fill="${C.lawnHi2}"/></pattern>
<pattern id="leaf" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="${C.clean}" fill-opacity=".55"/><circle cx="2" cy="3" r="1.1" fill="#b4651c"/><circle cx="6.5" cy="7" r="1" fill="#c9862b"/><circle cx="7" cy="2" r=".8" fill="#9c4f16"/></pattern>
<pattern id="pav" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="${C.paverHi}"/><path d="M0 0H4M0 0V4" stroke="${C.joint}" stroke-width=".35"/></pattern>
<pattern id="pav0" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="${C.paver}"/><path d="M0 0H4M0 0V4" stroke="${C.joint}" stroke-width=".3"/></pattern></defs>
<rect width="${VW}" height="${VH}" fill="${C.bg}"/>
<g transform="translate(${r1(ox)} ${r1(oy)}) scale(${r1(s * 1000) / 1000}) translate(0 ${r1(ww)}) rotate(-90)">
<rect x="0" y="${m + D}" width="${ww}" height="${st}" fill="${C.street}"/><rect x="0" y="${m + D}" width="${ww}" height="1.2" fill="${C.curb}"/>
<g transform="translate(${m} ${m})">${body}</g></g></svg>`;
}
// shapes (feet)
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" fill="${fill}"${extra}/>`;
const line = (pts, color, w, extra = '') => `<polyline points="${pts.map(p => p.map(r1).join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"${extra}/>`;
const tree = (x, y, r) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${C.tree}"/><circle cx="${r1(x - r * .25)}" cy="${r1(y - r * .25)}" r="${r1(r * .55)}" fill="${C.tree2}"/>`;
function house(x, y, w, h) { return rect(x, y, w, h, C.roof) + `<path d="M${r1(x)} ${r1(y + h / 2)}H${r1(x + w)}" stroke="${C.ridge}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>` + rect(x + w * .62, y + h * .05, w * .08, h * .18, C.ridge); }
function plants(x, y, w, h, n) { let o = ''; const k = Math.max(1, Math.round(n)); for (let i = 0; i < k; i++) { const px = x + (w / k) * (i + .5), py = y + h / 2 + (i % 2 ? h * .18 : -h * .18); o += `<circle cx="${r1(px)}" cy="${r1(py)}" r="${r1(Math.min(w / k, h) * .32)}" fill="${C.plant}"/>`; } return o; }
function bed(x, y, w, h, hi) { return rect(x, y, w, h, hi ? C.bedHi : C.bed, ' rx="1.5"') + plants(x, y, w, h, Math.max(w, h) / 7); }
const fenceAround = (W, D) => line([[0, 0], [W, 0], [W, D], [0, D], [0, 0]], C.fence, 1.2, ' stroke-dasharray="3 2"');
function hedgeLine(pts) { // a hedge: thick dark band with a lighter top edge
  return line(pts, C.hedge, 6) + line(pts, C.hedge2, 2.5); }

// a typical lot as the base for most rows; hi = which parts are highlighted
function lotBase(W, D, o = {}) {
  const hx = o.hx != null ? o.hx : W * .18, hw = o.hw || 44, hd = o.hd || 32, hy = o.hy != null ? o.hy : D - 22 - hd;  // house: 22 ft front setback
  const dx = hx + hw + 2, dw = 12;
  let g = rect(0, 0, W, D, o.lawnHi ? 'url(#mow)' : C.lawn);
  if (o.under) g += o.under({ W, D, hx, hy, hw, hd, dx, dw });
  g += rect(dx, hy + 6, dw, D - hy - 6, C.drive);                 // driveway to the street
  g += rect(hx + hw * .35, hy + hd, 4, D - hy - hd, C.drive);       // front walk
  g += rect(hx + 6, hy - 12, 18, 12, o.patioHi ? 'url(#pav)' : 'url(#pav0)');  // back patio
  if (o.beds !== false) {
    g += bed(hx, hy + hd, hw * .33, 5, o.bedsHi === 'front' || o.bedsHi === 'house' || o.bedsHi === 'all');       // front foundation bed
    g += bed(hx + hw * .35 + 5, hy + hd, hw * .6 - 5, 5, o.bedsHi === 'front' || o.bedsHi === 'house' || o.bedsHi === 'all');
    g += bed(hx + 26, hy - 6, hw - 26, 6, o.bedsHi === 'house' || o.bedsHi === 'all');  // back foundation bed
    if (o.borders) { g += bed(1, 1, W - 2, 6, o.bedsHi === 'all'); g += bed(1, 8, 6, hy - 10, o.bedsHi === 'all'); }
  }
  if (o.mid) g += o.mid({ W, D, hx, hy, hw, hd, dx, dw });         // drawn over the yard, under the house
  g += house(hx, hy, hw, hd);
  if (o.trees) o.trees.forEach(t => { g += tree(t[0], t[1], t[2] || 7); });
  if (o.over) g += o.over({ W, D, hx, hy, hw, hd, dx, dw });
  g += fenceAround(W, D);
  return g;
}

const ART = {
  // mowed grass: the lot grows, the house stays the same size
  lawn: [
    scene(56, 92, () => lotBase(56, 92, { lawnHi: true, hx: 4, trees: [[48, 10, 5]] })),
    scene(72, 116, () => lotBase(72, 116, { lawnHi: true, hx: 10, trees: [[62, 12, 6], [8, 100, 5]] })),
    scene(96, 140, () => lotBase(96, 140, { lawnHi: true, hx: 16, trees: [[84, 14, 7], [12, 14, 6], [86, 124, 6]] })),
    scene(150, 190, () => lotBase(150, 190, { lawnHi: true, hx: 46, under: ({ W }) => rect(0, 0, W, 50, C.meadow) + rect(0, 50, 26, 140, C.meadow),
      trees: [[12, 10, 8], [32, 18, 8], [56, 8, 7], [84, 16, 9], [112, 10, 8], [138, 20, 8], [10, 70, 7], [14, 110, 8], [10, 150, 7], [138, 120, 7], [128, 170, 6]] })),
  ],
  // garden beds on the same lot: more beds each step
  garden: [
    scene(72, 116, () => lotBase(72, 116, { hx: 10, bedsHi: 'front', trees: [[62, 12, 6]] })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, bedsHi: 'house', trees: [[62, 12, 6]] })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, bedsHi: 'all', borders: true, trees: [[62, 14, 6]] })),
    scene(110, 150, () => lotBase(110, 150, { hx: 30, bedsHi: 'all', borders: true, trees: [[96, 18, 7]],
      over: ({ W, D }) => bed(W - 26, 40, 18, 30, true) + bed(8, D - 40, 16, 26, true) + bed(W - 30, D - 34, 22, 14, true) + bed(40, 22, 26, 12, true) })),
  ],
  // cleanup: the area to clean, front yard first
  yard: [
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], mid: ({ W, D, hy, hd }) => rect(0, hy + hd, W, D - hy - hd, 'url(#leaf)') })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], mid: ({ W, D, hy, hd }) => rect(0, hy + hd, W, D - hy - hd, 'url(#leaf)') + rect(0, hy - 34, W, 34, 'url(#leaf)') })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], mid: ({ W, D }) => rect(0, 0, W, D, 'url(#leaf)') })),
    scene(110, 150, () => lotBase(110, 150, { hx: 30, borders: true, trees: [[96, 18, 7], [14, 120, 7], [96, 120, 6]], mid: ({ W, D }) => rect(0, 0, W, D, 'url(#leaf)') })),
  ],
  // new lawn (sod): the patch to turf
  sod: [
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], under: ({ hy, hd }) => rect(0, hy + hd + 5, 24, 15, 'url(#mow)') })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], under: ({ W, D, hy, hd }) => rect(0, hy + hd, W, D - hy - hd, 'url(#mow)') })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], under: ({ W, hy }) => rect(0, 0, W, hy, 'url(#mow)') })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, lawnHi: true, trees: [[62, 12, 6]] })),
  ],
  // hard surfaces: decorative rock, gravel, walkways, paver cleaning
  surface: [
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: ({ hx, hy, hw, hd, D }) => rect(hx + hw * .35 - 1, hy + hd, 6, D - hy - hd, 'url(#pav)') })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: ({ hx, hy }) => rect(hx + 2, hy - 22, 26, 22, 'url(#pav)') })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: ({ hx, hy, hw, hd, D, dx }) => rect(dx - 4, hy + hd - 2, 20, D - hy - hd + 2, 'url(#pav)') + rect(hx + 2, hy - 14, 26, 14, 'url(#pav)') })),
  ],
  // hedges: the run to trim along the lot line
  hedge: [
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[8, 12, 5]], over: ({ W, D }) => hedgeLine([[W - 2, D - 26], [W - 2, D - 2]]) })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[8, 12, 5]], over: ({ W }) => hedgeLine([[W - 2, 2], [W - 2, 62]]) })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[8, 12, 5]], over: ({ W }) => hedgeLine([[2, 46], [2, 2], [W - 2, 2], [W - 2, 62]]) })),
  ],
  // lawn edging: the bed edges to cut
  edge: [
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: ({ hx, hy, hw, hd }) => line([[hx + hw * .35 + 5, hy + hd + 5], [hx + hw * .95, hy + hd + 5]], C.edge, 3) })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: ({ hx, hy, hw, hd }) => line([[hx, hy + hd + 5], [hx + hw * .33, hy + hd + 5]], C.edge, 3) + line([[hx + hw * .35 + 5, hy + hd + 5], [hx + hw * .95, hy + hd + 5]], C.edge, 3) + line([[hx + 26, hy - 6], [hx + hw, hy - 6]], C.edge, 3) })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, borders: true, trees: [[62, 14, 6]], over: ({ W, hx, hy, hw, hd }) => line([[hx, hy + hd + 5], [hx + hw * .33, hy + hd + 5]], C.edge, 3) + line([[hx + hw * .35 + 5, hy + hd + 5], [hx + hw * .95, hy + hd + 5]], C.edge, 3) + line([[hx + 26, hy - 6], [hx + hw, hy - 6]], C.edge, 3) + line([[7, hy - 2], [7, 7], [W - 1, 7]], C.edge, 3) })),
  ],
  // retaining walls: the run of wall in the back yard
  wall: [
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: () => line([[40, 20], [55, 20]], C.wall, 6) + line([[40, 20], [55, 20]], C.wall2, 2) })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: () => line([[24, 20], [54, 20]], C.wall, 6) + line([[24, 20], [54, 20]], C.wall2, 2) })),
    scene(72, 116, () => lotBase(72, 116, { hx: 10, trees: [[62, 12, 6]], over: ({ W }) => line([[3, 22], [W - 19, 22]], C.wall, 6) + line([[3, 22], [W - 19, 22]], C.wall2, 2) })),
  ],
};

// patios: the same 30 x 22 ft view each time, house wall at the top, furniture for scale
function patio(w, h, furniture) {
  const X = 30, Y = 22, s = Math.min(VW / X, VH / Y), ox = (VW - X * s) / 2, oy = (VH - Y * s) / 2, px = (X - w) / 2, py = 3;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="${VW * 2}" height="${VH * 2}">
<defs><pattern id="pav" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="${C.paverHi}"/><path d="M0 0H2M0 0V2" stroke="${C.joint}" stroke-width=".08"/></pattern></defs>
<rect width="${VW}" height="${VH}" fill="${C.lawn}"/>
<g transform="translate(${r1(ox)} ${r1(oy)}) scale(${r1(s * 1000) / 1000})">
${rect(0, 0, X, 3, C.roof)}${rect(X * .4, 2.2, 3.2, .8, C.ridge)}
${rect(px, py, w, h, 'url(#pav)')}
<g transform="translate(${px} ${py})">${furniture}</g></g></svg>`;
}
const chair = (x, y) => rect(x - .8, y - .8, 1.6, 1.6, C.seat, ' rx=".3" stroke="#9c8f7c" stroke-width=".12"');
function table(cx, cy, w, h, n) { let o = rect(cx - w / 2, cy - h / 2, w, h, C.wood, ' rx=".4"'); const per = Math.ceil(n / 2);
  for (let i = 0; i < per; i++) { const x = cx - w / 2 + (w / per) * (i + .5); o += chair(x, cy - h / 2 - 1.2); if (i * 2 + 1 < n) o += chair(x, cy + h / 2 + 1.2); } return o; }
const bbq = (x, y) => rect(x, y, 2.4, 1.6, '#3b3f3c', ' rx=".3"');
const sofa = (x, y, w) => rect(x, y, w, 2.6, C.seat, ' rx=".6" stroke="#9c8f7c" stroke-width=".12"');
const fire = (x, y) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#6d6259"/><circle cx="${x}" cy="${y}" r=".9" fill="#e07b2a"/>`;
const PATIO = [
  patio(12, 10, `<circle cx="6" cy="5" r="1.3" fill="${C.wood}"/>${chair(3.8, 5)}${chair(8.2, 5)}`),
  patio(16, 15, table(7, 7.5, 6, 3, 6) + bbq(12.5, 1.2)),
  patio(22, 18.5, table(6.5, 6, 6, 3, 6) + bbq(1, 13.5) + sofa(12.5, 11, 8) + sofa(12.5, 16, 8) + fire(16.5, 14.6)),
];

fs.mkdirSync(OUT, { recursive: true });
let n = 0;
for (const [k, list] of Object.entries(ART)) list.forEach((svg, i) => { fs.writeFileSync(path.join(OUT, `${k}-${i + 1}.svg`), svg.replace(/\n/g, '')); n++; });
PATIO.forEach((svg, i) => { fs.writeFileSync(path.join(OUT, `patio-${i + 1}.svg`), svg.replace(/\n/g, '')); n++; });
console.log(`wrote ${n} pictures to ${path.relative(process.cwd(), OUT)}`);
