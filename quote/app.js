/* Outside Concepts — website instant quote. Prices come from prices.json (built from estimating master v7) and are
   calculated by the field estimator's own engine, so a quote here matches the estimator for the same measurements. */
'use strict';
// Paste a Web3Forms access key (free, made for office@outsideconcepts.ca at web3forms.com) to send requests straight
// to the office inbox. Left empty, "Send" opens the customer's own email app with the quote filled in.
const WEB3FORMS_KEY = '';
// On Cloudflare Pages (quote.outsideconcepts.ca / *.pages.dev) requests go to /api/quote, which files them for the office.
const API = /\.github\.io$/.test(location.hostname) ? '' : '/api/quote';
const T0 = Date.now();
const OFFICE = 'office@outsideconcepts.ca', PHONE = '(778) 909-1136', TEL = '+17789091136';
const ASSESS_FEE = 45;
const TOWNS = [['parksville', 'Parksville'], ['qualicum beach', 'Qualicum Beach'], ['nanoose bay', 'Nanoose Bay'], ['fairwinds', 'Fairwinds'], ['lantzville', 'Lantzville'], ['nanaimo', 'Nanaimo'], ['errington', 'Errington'], ['coombs', 'Coombs'], ['other', 'Somewhere else']];

let P = null, E = null;
const S = { c: {}, sel: [], town: '', f: { condition: 'normal', slope: 'flat', access: 'direct', ground: 'normal' }, sent: null, ref: '' };
const $ = q => document.querySelector(q);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + (+n || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => '$' + Math.round(+n || 0).toLocaleString('en-CA');
const num = n => (+n || 0).toLocaleString('en-CA');
const params = new URLSearchParams(location.search);
const track = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'src', 'gclid'].forEach(k => { if (params.get(k)) track[k] = params.get(k).slice(0, 80); });
const off = id => P.offerings.find(o => o.id === id);
const LIMIT = { area: 100000, len: 5000, count: 200, zones: 60 };

// a photo that fails to load is removed (no inline handlers: the page runs under a strict content policy)
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG') t.remove(); }, true);
fetch('prices.json?v=' + Date.now().toString().slice(0, 7)).then(r => r.json()).then(d => {
  P = d; E = OCE.Engine(P);
  (params.get('s') || '').split(',').map(s => s.trim()).filter(off).forEach(id => add(id, false));
  const t = (params.get('town') || '').toLowerCase(); if (TOWNS.some(x => x[0] === t)) S.town = t;
  render();
}).catch(() => { $('#app').innerHTML = `<div class="note">Prices didn't load. Please call <a href="tel:${TEL}">${PHONE}</a> or email <a href="mailto:${OFFICE}">${OFFICE}</a>.</div>`; });

function add(id, scroll) {
  if (S.sel.some(s => s.id === id)) return;
  const o = off(id), pre = P.sizes[o.size].presets;
  S.sel.push({ id, tier: o.fam ? (o.tiers.S ? 'S' : Object.keys(o.tiers)[0]) : 'X', q: pre[Math.min(1, pre.length - 1)][1], preset: Math.min(1, pre.length - 1) });
  if (scroll) setTimeout(() => { const el = document.getElementById('c-' + id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 30);
}
// Homeworks' newer image host resizes on request: smaller files on phones
const sized = (u, w) => /^https:\/\/files\.copilotcrm\.com\//.test(u || '') ? u.split('?')[0] + '?width=' + w + '&format=auto' : u;
const FROM = {};
function fromPrice(o) {
  if (FROM[o.id] == null) {
    const q = P.sizes[o.size].presets[0][1], t = o.fam ? (o.tiers.F ? 'F' : Object.keys(o.tiers)[0]) : 'X';
    const l = OCQ.line(E, o, t, q, {});
    FROM[o.id] = 'from ' + money0(l.range ? l.lo : l.sell) + (o.per === 'visit' ? '/visit' : o.per === 'year' ? '/year' : '');
  }
  return FROM[o.id];
}
function lines() {
  return S.sel.map(s => { const o = off(s.id); const l = OCQ.line(E, o, s.tier, s.q, S.f); l.o = o; l.s = s; return l; });
}
function factorsNeeded() { const k = new Set(); S.sel.forEach(s => (off(s.id).factors || []).forEach(x => k.add(x))); return ['condition', 'slope', 'ground', 'access'].filter(x => k.has(x)); }

const FOCUS_KEYS = ['tog', 'rm', 'f', 'v', 'pre', 'i', 'tier', 't', 'q'];
function focusSel() {
  const a = document.activeElement; if (!a || !a.dataset || !$('#app').contains(a)) return a && a.id ? '#' + a.id : null;
  const k = FOCUS_KEYS.filter(x => a.dataset[x] != null).map(x => `[data-${x}="${CSS.escape(a.dataset[x])}"]`).join('');
  return k || (a.id ? '#' + a.id : null);
}
function render() {
  const fsel = focusSel(); renderInner();
  if (fsel) { const el = document.querySelector(fsel); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
}
function renderInner() {
  const L = lines(), T = OCQ.totals(E, P, L, S.town === 'other' ? '' : S.town);
  if (S.sent) { renderSent(L, T); return; }
  let h = '';
  // 1 — services
  h += `<h2><span class="n">1</span> What do you need?</h2>`;
  const groups = [...new Set(P.offerings.map(o => o.group))];
  groups.forEach(g => {
    h += `<h3>${esc(g)}</h3><div class="tiles">` + P.offerings.filter(o => o.group === g).map(o => `<button class="tile" data-tog="${o.id}" aria-pressed="${S.sel.some(s => s.id === o.id)}">
      <span class="ph">${o.img ? `<img src="${esc(sized(o.img, 480))}" alt="" loading="lazy" decoding="async" style="object-position:${esc(o.imgPos || 'center')}">` : ''}<span class="ck" aria-hidden="true">✓</span></span>
      <span class="nm">${esc(o.name)}</span><span class="fr">${fromPrice(o)}</span></button>`).join('') + `</div>`;
  });
  if (!S.sel.length) { $('#app').innerHTML = h + `<p class="muted" style="margin-top:18px">Tap one or more services to see prices.</p>`; $('#bar').hidden = true; bind(); return; }
  // 2 — property
  h += `<h2><span class="n">2</span> About your property</h2><div class="card">
    <label class="l" for="town">Where is the property?</label>
    <select class="f" id="town"><option value="">Choose your area…</option>${TOWNS.map(([k, n]) => `<option value="${k}" ${S.town === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    ${S.town === 'other' ? `<p class="help">We mainly serve Parksville to Nanaimo. We'll confirm whether we can get to you and any travel charge.</p>` : ''}
    ${factorsNeeded().map(k => { const F = P.factorLabels[k]; return `<div class="q"><label class="l">${esc(F.label)}</label><div class="opts">${F.opts.map(([v, t]) => `<button data-f="${k}" data-v="${v}" aria-pressed="${S.f[k] === v}">${esc(t)}</button>`).join('')}</div></div>`; }).join('')}
  </div>`;
  // per service
  L.forEach(l => {
    const o = l.o, s = l.s, Z = P.sizes[o.size];
    const priceTxt = l.range ? `${money0(l.lo)}–${money0(l.hi)}<small>planning range</small>` : `${money(l.sell)}<small>${o.per === 'visit' ? 'per visit' : o.per === 'year' ? 'per year' : 'plus GST'}</small>`;
    const ban = o.fam && o.tierImg ? o.tierImg[s.tier] : o.img;
    h += `<div class="card svc" id="c-${o.id}">${ban ? `<img class="ban" src="${esc(sized(ban, 1000))}" alt="${esc(o.name)}${l.tierName ? ' — ' + l.tierName : ''}" loading="lazy" decoding="async">` : ''}<div class="hd"><b>${esc(o.name)}</b><div class="price">${priceTxt}</div><button class="x" data-rm="${o.id}" aria-label="Remove ${esc(o.name)}">×</button></div>
      <div class="lead">${esc(o.lead)}${o.note ? ' ' + esc(o.note) : ''}</div>
      <label class="l">${esc(Z.label)}</label>
      <div class="presets">${Z.presets.map(([n, v], i) => `<button data-pre="${o.id}" data-i="${i}" aria-pressed="${s.preset === i}">${esc(n)}<br><small>${num(v)} ${esc(Z.unit)}</small></button>`).join('')}
        <span class="num"><input inputmode="numeric" data-q="${o.id}" value="${s.q}" aria-label="${esc(Z.label)} in ${esc(Z.unit)}"> ${esc(Z.unit)}</span></div>
      ${Z.help ? `<div class="help">${esc(Z.help)}</div>` : ''}
      ${o.fam ? `<label class="l">Choose a level</label><div class="tiers">${Object.keys(o.tiers).map(t => { const p = OCQ.line(E, o, t, s.q, S.f); return `<button class="tier" data-tier="${o.id}" data-t="${t}" aria-pressed="${s.tier === t}"><b>${OCQ.TIER_NAME[t]}</b><span>${esc(o.tiers[t])}</span><em>${p.range ? money0(p.lo) + '–' + money0(p.hi) : money(p.sell)}</em></button>`; }).join('')}</div>` : ''}
      ${(o.fam ? (o.tierScope || {})[s.tier] : o.scope) ? `<details><summary>What's included</summary><p>${esc(o.fam ? o.tierScope[s.tier] : o.scope)}</p></details>` : ''}
      ${l.flags.length ? `<div class="note">${l.flags.map(esc).join('<br>')}</div>` : ''}
    </div>`;
  });
  // 3 — quote
  h += `<h2><span class="n">3</span> Your quote</h2><div class="card">${summary(T)}</div>`;
  // 4 — request
  h += `<h2 id="book"><span class="n">4</span> Book it or ask a question</h2><form class="card" id="req" novalidate>
    <div class="grid2"><div><label class="l" for="nm">Name</label><input class="f" id="nm" autocomplete="name" required></div>
    <div><label class="l" for="ph">Phone</label><input class="f" id="ph" type="tel" autocomplete="tel" required></div></div>
    <label class="l" for="em">Email</label><input class="f" id="em" type="email" autocomplete="email" required>
    <label class="l" for="ad">Property address</label><input class="f" id="ad" autocomplete="street-address" required>
    <label class="l" for="wh">When would you like it done?</label>
    <select class="f" id="wh"><option>As soon as possible</option><option>Within the next month</option><option>Next season</option><option>Just getting prices for now</option></select>
    <label class="l" for="nt">Anything we should know? <span class="muted small">(gate codes, dogs, photos to follow, questions)</span></label><textarea class="f" id="nt"></textarea>
    <input id="hp" name="company_website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-5000px;width:1px;height:1px">
    <label class="chk"><input type="checkbox" id="ok"> <span>Outside Concepts may contact me by phone, text or email about this quote.</span></label>
    <div class="err" id="err" role="alert"></div>
    <button class="btn" style="width:100%;margin-top:6px">Send my quote request</button>
    <p class="help">We use these details only to reply to this quote request and book the work. We don't share or sell them.</p>
    <p class="help" style="text-align:center;margin-top:10px">Prefer to talk? Call <a href="tel:${TEL}">${PHONE}</a></p>
  </form>`;
  $('#app').innerHTML = h;
  // sticky total
  const bar = $('#bar'); bar.hidden = false;
  const main = T.once.total ? money0(T.once.total) : T.visit.total ? money0(T.visit.total) : T.range.lines.length ? money0(T.range.loGst) + '+' : '$0';
  const sub = T.once.total ? 'one-time, incl. GST' + (T.visit.total ? ' · + ' + money0(T.visit.total) + '/visit' : '') : T.visit.total ? 'per visit, incl. GST' : 'planning range, incl. GST';
  bar.innerHTML = `<div class="in"><div class="t"><b>${main}</b><small>${sub}</small></div><a class="btn" href="#book">Book it</a></div>`;
  bind();
}

function summary(T) {
  let h = '<table class="sum">';
  const row = (a, b, cls) => `<tr${cls ? ` class="${cls}"` : ''}><td>${a}</td><td>${b}</td></tr>`;
  const desc = l => `${esc(l.name)}${l.tierName ? ' — ' + l.tierName : ''}<br><span class="muted small">${num(l.q)} ${esc(P.sizes[l.o.size].unit)}${l.per === 'year' ? ' · yearly plan' : ''}</span>`;
  if (T.once.lines.length) {
    h += row('<b>One-time work</b>', '');
    T.once.lines.forEach(l => { h += row(desc(l), money(l.sell)); });
    if (T.once.logiSum) h += row('Material delivery and disposal', money(T.once.logiSum), 's');
    if (T.once.travel) h += row('Travel to your area' + (T.once.appts > 1 ? ` <span class="muted small">(${T.once.appts} crew days)</span>` : ''), money(T.once.travel), 's');
    if (T.once.minTop) h += row(`Minimum job charge <span class="muted small">(jobs under ${money(P.job_min)})</span>`, money(T.once.minTop), 's');
    h += row('GST (5%)', money(T.once.gst), 's') + row('Total', money(T.once.total), 't');
  }
  if (T.visit.lines.length) {
    h += row('<b>Regular visits</b>', '');
    T.visit.lines.forEach(l => { h += row(desc(l), money(l.sell) + '<br><span class="muted small">per visit</span>'); });
    if (T.visit.travel) h += row('Travel to your area', money(T.visit.travel) + '<br><span class="muted small">per visit</span>', 's');
    h += row('GST (5%)', money(T.visit.gst), 's') + row('Per visit', money(T.visit.total), 't');
  }
  if (T.range.lines.length) {
    h += row('<b>Projects</b> <span class="muted small">(planning range)</span>', '');
    T.range.lines.forEach(l => { h += row(desc(l), money0(l.lo) + '–' + money0(l.hi)); });
    if (T.range.logiSum || T.range.travel) h += row('Delivery, disposal and travel <span class="muted small">(about)</span>', money0(T.range.logiSum + T.range.travel), 's');
    h += row('Range incl. GST', money0(T.range.loGst) + '–' + money0(T.range.hiGst), 't');
  }
  h += '</table>';
  if (!S.town) h += `<div class="note">Choose your area above to add any travel charge.</div>`;
  else if (!T.travelKnown) h += `<div class="note">We'll confirm any travel charge for your location.</div>`;
  if (T.range.lines.length) h += `<div class="note"><b>Projects need a site visit.</b> Ranges come from the same pricing we use on site. Your exact price follows a ${money0(ASSESS_FEE)} on-site assessment, credited to your project when you book.</div>`;
  h += `<p class="help">Prices are based on what you've told us. We confirm the scope at your property before work starts; if anything's different, you'll get the new price before we begin. Quote valid ${P.valid_days} days. Prices from ${esc(P.built)}.</p>`;
  return h;
}

function quoteText(L, T, c) {
  const out = [];
  out.push('INSTANT QUOTE ' + S.ref, 'Name: ' + c.nm, 'Phone: ' + c.ph, 'Email: ' + c.em, 'Address: ' + c.ad + (S.town ? ' (' + (TOWNS.find(t => t[0] === S.town) || [, S.town])[1] + ')' : ''), 'Timing: ' + c.wh);
  if (c.nt) out.push('Notes: ' + c.nt);
  const fk = factorsNeeded(); if (fk.length) out.push('Site: ' + fk.map(k => k + ' ' + S.f[k]).join(', '));
  out.push('');
  L.forEach(l => out.push('- ' + l.name + (l.tierName ? ' (' + l.tierName + ')' : '') + ': ' + num(l.q) + ' ' + P.sizes[l.o.size].unit + ' = ' + (l.range ? money0(l.lo) + '–' + money0(l.hi) + ' range' : money(l.sell) + (l.per === 'visit' ? '/visit' : l.per === 'year' ? '/year' : ''))));
  if (T.once.total) out.push('One-time total incl. GST: ' + money(T.once.total) + (T.once.logiSum ? ' (includes delivery/disposal ' + money(T.once.logiSum) + ')' : '') + (T.once.travel ? ' (includes travel ' + money(T.once.travel) + (T.once.appts > 1 ? ', ' + T.once.appts + ' crew days' : '') + ')' : '') + (T.once.minTop ? ' (includes minimum charge)' : ''));
  if (T.visit.total) out.push('Per visit incl. GST: ' + money(T.visit.total));
  if (T.range.lines.length) out.push('Project range incl. GST: ' + money0(T.range.loGst) + '–' + money0(T.range.hiGst) + ' — needs $45 site assessment (credited)');
  out.push('', 'Price list ' + P.built + ' · page ' + location.pathname);
  if (Object.keys(track).length) out.push('Source: ' + Object.entries(track).map(([k, v]) => k + '=' + v).join(' '));
  return out.join('\n');
}

let sending = false;
async function submit(e) {
  e.preventDefault();
  if (sending) return;
  const c = { nm: $('#nm').value.trim(), ph: $('#ph').value.trim(), em: $('#em').value.trim(), ad: $('#ad').value.trim(), wh: $('#wh').value, nt: $('#nt').value.trim() };
  const err = $('#err');
  if (!c.nm) return err.textContent = 'Please add your name.';
  if (!/\d{3}.*\d{3}.*\d{4}/.test(c.ph) && !/@/.test(c.em)) return err.textContent = 'Please add a phone number or email so we can reach you.';
  if (c.em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.em)) return err.textContent = 'That email address doesn’t look right.';
  if (!c.ad) return err.textContent = 'Please add the property address.';
  if (!$('#ok').checked) return err.textContent = 'Please tick the box so we can contact you about this quote.';
  S.ref = 'OCQ-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const L = lines(), T = OCQ.totals(E, P, L, S.town === 'other' ? '' : S.town);
  const total = T.once.total ? money0(T.once.total) : T.visit.total ? money0(T.visit.total) + '/visit' : money0(T.range.loGst) + '–' + money0(T.range.hiGst);
  const subject = `Instant quote — ${c.nm} — ${(TOWNS.find(t => t[0] === S.town) || [, 'area not given'])[1]} — ${total}`;
  const text = quoteText(L, T, c);
  sending = true; const btn = $('#req button'); if (btn) btn.disabled = true;
  setTimeout(() => { sending = false; const b2 = $('#req button'); if (b2) b2.disabled = false; }, 8000);
  if (API) {
    err.textContent = 'Sending…';
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: S.ref, subject, text, contact: c, town: S.town, track, page: location.pathname + location.search, priceList: P.built, elapsedMs: Date.now() - T0, botcheck: ($('#hp') || {}).value || '' }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { S.sent = { how: 'form', c }; render(); scrollTo(0, 0); return; }
    } catch (x) { /* fall through to email */ }
  }
  if (WEB3FORMS_KEY) {
    err.textContent = 'Sending…';
    try {
      const r = await fetch('https://api.web3forms.com/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ access_key: WEB3FORMS_KEY, subject, from_name: 'Outside Concepts instant quote', replyto: c.em || undefined, name: c.nm, email: c.em, phone: c.ph, message: text, botcheck: '' }) });
      const j = await r.json();
      if (!j.success) throw new Error(j.message || 'not sent');
      S.sent = { how: 'form', c }; render(); scrollTo(0, 0); return;
    } catch (x) { err.innerHTML = `That didn't send. Please call <a href="tel:${TEL}">${PHONE}</a> or <a href="${mailto(subject, text)}">email it instead</a>.`; return; }
  }
  location.href = mailto(subject, text);
  S.sent = { how: 'mail', c, subject, text }; render(); scrollTo(0, 0);
}
const mailto = (subject, text) => 'mailto:' + OFFICE + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text.length > 1800 ? text.slice(0, 1800) + '\n…' : text);

function renderSent(L, T) {
  $('#bar').hidden = true;
  const c = S.sent.c;
  $('#app').innerHTML = S.sent.how === 'form'
    ? `<div class="ok"><b>Thanks, ${esc(c.nm.split(' ')[0])} — your quote request is in.</b><br>Reference ${S.ref}. We'll be in touch within one business day to confirm and book.</div>`
    : `<div class="ok"><b>Almost done: your email app should have opened with your quote.</b><br>Press <b>Send</b> to get it to us. Reference ${S.ref}.</div>
       <p>Didn't open? <a class="btn ghost" href="${mailto(S.sent.subject, S.sent.text)}">Open email again</a> or call <a href="tel:${TEL}">${PHONE}</a>.</p>`;
  $('#app').innerHTML += `<div class="card" style="margin-top:14px">${summary(T)}</div><p><button class="btn ghost" id="again">Start a new quote</button> <button class="btn ghost" id="prt">Print</button></p>`;
  $('#again').onclick = () => { S.sent = null; S.sel = []; render(); scrollTo(0, 0); };
  $('#prt').onclick = () => print();
}

function bind() {
  document.querySelectorAll('[data-tog]').forEach(b => b.onclick = () => { const id = b.dataset.tog; if (S.sel.some(s => s.id === id)) S.sel = S.sel.filter(s => s.id !== id); else add(id, true); render(); });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { S.sel = S.sel.filter(s => s.id !== b.dataset.rm); render(); });
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { S.f[b.dataset.f] = b.dataset.v; render(); });
  document.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { const s = S.sel.find(x => x.id === b.dataset.pre), o = off(s.id); s.preset = +b.dataset.i; s.q = P.sizes[o.size].presets[s.preset][1]; render(); });
  document.querySelectorAll('[data-tier]').forEach(b => b.onclick = () => { S.sel.find(x => x.id === b.dataset.tier).tier = b.dataset.t; render(); });
  document.querySelectorAll('[data-q]').forEach(inp => inp.onchange = () => {
    const s = S.sel.find(x => x.id === inp.dataset.q), o = off(s.id);
    let v = Math.round(+String(inp.value).replace(/[^\d.]/g, '')) || 0;
    v = Math.max(1, Math.min(LIMIT[o.m] || 100000, v)); s.q = v; s.preset = P.sizes[o.size].presets.findIndex(p => p[1] === v); render();
    const again = document.querySelector(`[data-q="${s.id}"]`); if (again) again.focus();
  });
  const town = $('#town'); if (town) town.onchange = () => { S.town = town.value; render(); };
  const f = $('#req');
  if (f) {
    f.onsubmit = submit;
    ['nm', 'ph', 'em', 'ad', 'wh', 'nt'].forEach(k => { const el = $('#' + k); if (S.c[k] != null) el.value = S.c[k]; el.oninput = el.onchange = () => { S.c[k] = el.value; }; });
    const ok = $('#ok'); ok.checked = !!S.c.ok; ok.onchange = () => { S.c.ok = ok.checked; };
  }
}
