/* Outside Concepts — strata, commercial and property-manager request (commercial.html).
   No prices: the visitor describes the property and what they need, and the office books a site walk and sends a written
   proposal. Sends kind "commercial" to /api/quote (filed in leads/commercial/ in the private leads repo; the hourly lead
   intake takes it from there). Same bot check (Turnstile, site key read from prices.json). A failed request stays on the form for retry.
   OPTS must match COMMERCIAL in functions/api/quote.js (ops/quote/test_filer.mjs checks it). */
const pageNonce = document.currentScript?.nonce;   // the quote host's security policy only runs scripts carrying it
'use strict';
(() => {
const OPTS = {
  "role": ["Strata council member", "Property manager", "Business owner or manager", "Facilities or operations", "Other"],
  "type": ["Strata or HOA", "Apartment or rental building", "Commercial or retail", "Office or industrial", "Institution or non-profit", "Other"],
  "grounds": ["Small (under a quarter acre)", "Medium (a quarter acre to 1 acre)", "Large (1 to 3 acres)", "Very large (over 3 acres)", "Not sure"],
  "count": ["1 property", "2 to 5 properties", "6 or more properties"],
  "wants": ["Regular grounds maintenance", "Spring and fall cleanups", "Hedge, shrub and tree pruning", "Irrigation", "Landscape improvements or a project", "Something else", "Not sure yet"],
  "timing": ["Contract starting this spring", "As soon as possible", "Budgeting for next year", "Just gathering prices"],
  "approval": ["Council or board vote", "Property manager decides", "Owner decides", "Not sure"]
};
const API = /\.github\.io$/.test(location.hostname) ? '' : '/api/quote';
const OFFICE = 'office@outsideconcepts.ca', PHONE = '(778) 909-1136', TEL = '+17789091136';
// a usable phone number: 10 digits (Canada and the US), optionally +1 first and an extension after
const phoneOK = v => /^1?[2-9]\d{2}[2-9]\d{6}$/.test(String(v || '').replace(/\s*(?:ext\.?|x|#)\s*\d{1,6}\s*$/i, '').replace(/\D/g, ''));
const EM_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/, PC_RE = /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]) ?(\d[ABCEGHJ-NPRSTV-Z]\d)$/;
const T0 = Date.now(), $ = q => document.querySelector(q);
const params = new URLSearchParams(location.search);
const track = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'src', 'gclid'].forEach(k => { if (params.get(k)) track[k] = params.get(k).slice(0, 80); });
// Carry only campaign attribution, never quote answers, postal codes or return state.
const campaign = new URLSearchParams(track).toString();
if (campaign) document.querySelectorAll('.aud a, .back a').forEach(a => { a.search = campaign; });
const ref = 'OCQ-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sel = { role: '', type: '', grounds: '', count: '', timing: '', approval: '', wants: [] };

// option buttons: data-one = pick one (tap again to clear), data-many = pick several
document.querySelectorAll('[data-one],[data-many]').forEach(g => {
  const k = g.dataset.one || g.dataset.many, many = !!g.dataset.many;
  // the buttons are in the page (so nothing moves as it loads); built here only if a copy of the page lacks them
  if (!g.querySelector('button')) g.innerHTML = OPTS[k].map(v => `<button type="button" aria-pressed="false" data-v="${esc(v)}">${esc(v)}</button>`).join('');
  g.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const v = b.dataset.v;
    if (many) { const i = sel[k].indexOf(v); if (i < 0) sel[k].push(v); else sel[k].splice(i, 1); }
    else sel[k] = sel[k] === v ? '' : v;
    g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(many ? sel[k].includes(x.dataset.v) : sel[k] === x.dataset.v)));
  });
});

// ---- bot check (Cloudflare Turnstile), started in the background so a token is usually ready before Send
let tsKey = '', tsWidget = null, tsTok = '', tsWait = null, tsErr = '', tsNeedsTap = false;
function tsShow(on) { const el = $('#ts'); if (!el) return; el.classList.toggle('on', !!on); if (on) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', 'true'); }
function tsInit(key) {
  if (!key || !API || tsWidget != null) return; tsKey = key;
  window.ocTsReady = () => { try { tsWidget = turnstile.render('#tsbox', { sitekey: key, action: 'commercial', execution: 'render', appearance: 'interaction-only', 'refresh-expired': 'auto',
    callback: t => { tsTok = t; tsErr = ''; tsShow(false); if (tsWait) { const w = tsWait; tsWait = null; w(t); } },
    'expired-callback': () => { tsTok = ''; },
    'before-interactive-callback': () => { tsNeedsTap = true; if (tsWait) tsShow(true); }, 'after-interactive-callback': () => { tsNeedsTap = false; tsShow(false); },
    'error-callback': () => { tsErr = 'bot check error'; tsShow(false); if (tsWait) { const w = tsWait; tsWait = null; w(''); } return true; } }); }
    catch (x) { tsWidget = null; tsErr = 'bot check did not start'; } };
  const sc = document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ocTsReady'; sc.async = true; if (pageNonce) sc.nonce = pageNonce;
  sc.onerror = () => { tsErr = 'bot check did not load'; }; document.head.appendChild(sc);
}
function tsToken() {
  if (!tsKey) return Promise.resolve('');
  if (tsTok) { const t = tsTok; tsTok = ''; setTimeout(() => { try { turnstile.reset(tsWidget); } catch (x) { /* next token on its way */ } }, 50); return Promise.resolve(t); }
  if (tsWidget == null || tsErr) return Promise.resolve('');
  return new Promise(res => { tsWait = t => { tsTok = ''; setTimeout(() => { try { turnstile.reset(tsWidget); } catch (x) { /* ignore */ } }, 50); res(t); };
    if (tsNeedsTap) tsShow(true);
    const t0 = Date.now(), give = () => { if (tsWait) { if (tsNeedsTap && Date.now() - t0 < 90000) return setTimeout(give, 1000); tsWait = null; tsErr = 'bot check timed out'; tsShow(false); res(''); } };
    setTimeout(give, 3000); });
}
if (API) fetch('prices.json').then(r => r.json()).then(P => tsInit(((P && P.online) || {}).turnstileSiteKey)).catch(() => {});

// ---- send
// inArea: what the server worked out from the postal code. Outside the area, or with no postal code, we don't promise a
// site walk: we check whether we can help first (OC-17)
function showDone(c, texted, inArea) {
  const first = (c.nm.split(/\s+/)[0] || '').slice(0, 30);
  $('#cf').hidden = true;
  const d = $('#done'); d.hidden = false;
  d.innerHTML = `<div class="ok"><h2>Thanks${first ? ', ' + esc(first) : ''}.</h2>` +
    ((inArea === false ? `<p>We have your request (reference <b>${esc(ref)}</b>). We’ll check whether we can help with this property and get back to you within one business day.</p>`
        : `<p>We have your request (reference <b>${esc(ref)}</b>). We’ll contact you within one business day to set up a site walk, then send you a written proposal.</p>`) + (texted ? `<p>We’ve also sent you a text. Reply to it with photos or questions anytime.</p>` : '')) +
    `<p>Need us sooner? Call <a href="tel:${TEL}">${PHONE}</a>.</p></div>`;
  scrollTo(0, 0);
}
let sending = false;
$('#cf').addEventListener('submit', async e => {
  e.preventDefault(); if (sending) return;
  const err = $('#err'); err.textContent = '';
  const v = id => $(id).value.trim();
  const c = { nm: v('#nm'), role: sel.role, org: v('#org'), mgmt: v('#mgmt'), ph: v('#ph'), em: v('#em') };
  const pcm = v('#pc').toUpperCase().replace(/\s+/g, '').match(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/);
  const p = { name: c.org, ad: v('#ad'), pc: pcm ? pcm[1] + ' ' + pcm[2] : '', units: v('#units'), type: sel.type, grounds: sel.grounds, count: sel.count, deadline: v('#due') };
  document.querySelectorAll('.bad').forEach(x => x.classList.remove('bad'));
  const bad = (id,msg) => {
    const input=$(id);
    err.textContent=msg;
    input.classList.add('bad');input.setAttribute('aria-invalid','true');
    let hint=document.getElementById(input.id+'-issue');
    if(!hint){
      hint=document.createElement('div');hint.id=input.id+'-issue';hint.className='field-issue';
      input.after(hint);input.setAttribute('aria-describedby',((input.getAttribute('aria-describedby')||'')+' '+hint.id).trim());
      input.addEventListener('input',()=>{hint.textContent='';input.classList.remove('bad');input.removeAttribute('aria-invalid');});
    }
    hint.textContent=msg;input.focus({preventScroll:true});input.scrollIntoView({block:'center'});
  };
  if (!c.nm) return bad('#nm', 'Please enter your name.');
  if (!c.ph && !c.em) return bad('#ph', 'Enter a phone number or email so we can reach you.');
  if (c.ph && !phoneOK(c.ph)) return bad('#ph', 'That phone number looks incomplete. Include the area code, or leave it blank and use your email.');
  if (c.em && !EM_RE.test(c.em)) return bad('#em', 'That email doesn’t look right.');
  if (!p.ad) return bad('#ad', 'Please enter the property address.');
  if (v('#pc') && !PC_RE.test(v('#pc').toUpperCase())) return bad('#pc', 'That postal code doesn’t look right (for example V9P 1A1).');
  if (!sel.wants.length && !v('#nt')) { const w = document.querySelector('[data-many=wants] button'); if (w) w.focus(); err.textContent = 'Choose at least one service (Not sure yet is fine), or describe what you need in the notes.'; return; }
  let limited = false;
  sending = true; const btn = $('#go'); btn.disabled = true;
  if (API) {
    err.textContent = 'Sending…';
    const ts = await tsToken();
    // same reference on every attempt, so a request that did arrive is never filed twice
    const payload = { kind: 'commercial', ref, contact: c, property: p, wants: sel.wants, timing: sel.timing, approval: sel.approval, insurance: $('#ins').checked,
      notes: v('#nt').slice(0, 2000), track, page: location.pathname + location.search, elapsedMs: Date.now() - T0, ts, botcheck: v('#hp') };
    for (let attempt = 1; attempt <= 2; attempt++) {
      // verification tokens are single-use, including after a failed storage attempt
      if (attempt > 1) payload.ts = await tsToken();
      const body = JSON.stringify(payload);
      const ctl = new AbortController(), tmo = setTimeout(() => ctl.abort(), 12000); let again = false;
      try {
        const r = await fetch(API, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body });
        clearTimeout(tmo); const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok === true && j.ref === ref) { sending = false; return showDone(c, j.text === 'sent', j.inArea); }
        if (r.status === 400 && j.error === 'missing scope') { sending = false; btn.disabled = false; return bad('#nt', 'Choose at least one service above (Not sure yet is fine), or describe what you need here.'); }
        if (r.status === 400 && j.error === 'missing contact') { sending = false; btn.disabled = false; return bad('#ph', 'Enter a phone number or email so we can reach you.'); }
        limited = r.status === 429;
        again = r.status >= 500;
      } catch (x) { clearTimeout(tmo); again = true; }
      if (!again || attempt === 2) break;
      err.textContent = 'Weak connection. Trying once more…'; await new Promise(res => setTimeout(res, 1500));
    }
  }
  sending = false; btn.disabled = false;
  const message = limited ? 'Too many attempts. Please wait a few minutes and try again.'
    : 'We couldn’t confirm your request. Your details are still here. Try again below.';
  err.innerHTML = `${message} Or call <a href="tel:${TEL}">${PHONE}</a> with reference ${esc(ref)}.`;
  err.focus();
});
})();
