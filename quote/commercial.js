/* Outside Concepts — strata, commercial and property-manager request (commercial.html).
   No prices: the visitor describes the property and what they need, and the office books a site walk and sends a written
   proposal. Sends kind "commercial" to /api/quote (filed in leads/commercial/ in the private leads repo; the hourly lead
   intake takes it from there). Same bot check (Turnstile, site key read from prices.json) and the same fallback as the
   instant quote: if the filer cannot be reached, the request opens in the visitor's own email app.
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
// VALIDATION BRANCH ONLY: public previews never submit, save, track, or contact anyone.
// The repository browser harness intercepts all requests at oc.test; about:blank is
// used by the isolated content tests. The Pages middleware independently blocks APIs.
const VALIDATION_PREVIEW = !['', 'oc.test', 'localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if (VALIDATION_PREVIEW) {
  const notice = document.createElement('div');
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'background:#fff3cd;color:#392c13;padding:12px;text-align:center;font-weight:bold;';
  notice.textContent = 'READ-ONLY VALIDATION PREVIEW — use sample information only. No enquiries, messages, appointments or payments can be sent.';
  document.body.prepend(notice);
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a[href]');
    if (a && /^(mailto:|sms:|tel:)/i.test(a.getAttribute('href') || '')) e.preventDefault();
  }, true);
}

const OFFICE = 'office@outsideconcepts.ca', PHONE = '(778) 909-1136', TEL = '+17789091136';
// a usable phone number: 10 digits (Canada and the US), optionally +1 first and an extension after
const phoneOK = v => /^1?[2-9]\d{2}[2-9]\d{6}$/.test(String(v || '').replace(/\s*(?:ext\.?|x|#)\s*\d{1,6}\s*$/i, '').replace(/\D/g, ''));
const EM_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/, PC_RE = /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]) ?(\d[ABCEGHJ-NPRSTV-Z]\d)$/;
const T0 = Date.now(), $ = q => document.querySelector(q);
const params = new URLSearchParams(location.search);
const track = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'src', 'gclid'].forEach(k => { if (params.get(k)) track[k] = params.get(k).slice(0, 80); });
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
  if (VALIDATION_PREVIEW || !key || !API || tsWidget != null) return; tsKey = key;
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
function summary(c, p) {
  return [`STRATA / COMMERCIAL REQUEST ${ref}`, '',
    `Contact: ${c.nm}${c.role ? ' (' + c.role + ')' : ''}`, c.org && `Organization / strata: ${c.org}`, c.mgmt && `Management company: ${c.mgmt}`, c.ph && `Phone: ${c.ph}`, c.em && `Email: ${c.em}`, '',
    `Property: ${[p.ad, p.pc].filter(Boolean).join(', ')}`, p.type && `Type: ${p.type}`, p.units && `Units: ${p.units}`, p.grounds && `Grounds: ${p.grounds}`, p.count && `Properties: ${p.count}`, '',
    `Wants: ${sel.wants.join('; ') || 'not given'}`, sel.timing && `Timing: ${sel.timing}`, p.deadline && `Proposal due: ${p.deadline}`, sel.approval && `Who approves: ${sel.approval}`,
    $('#ins').checked && 'Needs a certificate of insurance and WorkSafeBC clearance', $('#nt').value.trim() && `Notes: ${$('#nt').value.trim()}`]
    .filter(x => x !== false && x !== undefined).join('\n');
}
const mailto = (subject, text) => 'mailto:' + OFFICE + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text.length > 1800 ? text.slice(0, 1800) + '\n…' : text);
// inArea: what the server worked out from the postal code. Outside the area, or with no postal code, we don't promise a
// site walk: we check whether we can help first (OC-17)
function showDone(c, how, texted, inArea) {
  const first = (c.nm.split(/\s+/)[0] || '').slice(0, 30);
  $('#cf').hidden = true;
  const d = $('#done'); d.hidden = false;
  d.innerHTML = `<div class="ok"><h2>Thanks${first ? ', ' + esc(first) : ''}.</h2>` +
    (how === 'mail' ? `<p>Your email app should have opened with your request. Please press Send there. If it didn’t open, call <a href="tel:${TEL}">${PHONE}</a> or email <a href="mailto:${OFFICE}">${OFFICE}</a>.</p>`
      : (inArea === false ? `<p>We have your request (reference <b>${esc(ref)}</b>). We’ll check whether we can help with this property and get back to you within one business day.</p>`
        : `<p>We have your request (reference <b>${esc(ref)}</b>). We’ll contact you within one business day to set up a site walk, then send you a written proposal.</p>`) + (texted ? `<p>We’ve also sent you a text. Reply to it with photos or questions anytime.</p>` : '')) +
    `<p>Need us sooner? Call <a href="tel:${TEL}">${PHONE}</a>.</p></div>`;
  scrollTo(0, 0);
}
let sending = false;
$('#cf').addEventListener('submit', async e => {
  e.preventDefault(); if (sending) return;
  if (VALIDATION_PREVIEW) { $('#err').textContent = 'This is a read-only preview. Nothing was submitted.'; return; }
  const err = $('#err'); err.textContent = '';
  const v = id => $(id).value.trim();
  const c = { nm: v('#nm'), role: sel.role, org: v('#org'), mgmt: v('#mgmt'), ph: v('#ph'), em: v('#em') };
  const pcm = v('#pc').toUpperCase().replace(/\s+/g, '').match(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/);
  const p = { name: c.org, ad: v('#ad'), pc: pcm ? pcm[1] + ' ' + pcm[2] : '', units: v('#units'), type: sel.type, grounds: sel.grounds, count: sel.count, deadline: v('#due') };
  document.querySelectorAll('.bad').forEach(x => x.classList.remove('bad'));
  const bad = (id, msg) => { $(id).classList.add('bad'); $(id).focus(); err.textContent = msg; };
  if (!c.nm) return bad('#nm', 'Please enter your name.');
  if (!c.ph && !c.em) return bad('#ph', 'Enter a phone number or email so we can reach you.');
  if (c.ph && !phoneOK(c.ph)) return bad('#ph', 'That phone number looks incomplete. Include the area code, or leave it blank and use your email.');
  if (c.em && !EM_RE.test(c.em)) return bad('#em', 'That email doesn’t look right.');
  if (!p.ad) return bad('#ad', 'Please enter the property address.');
  if (v('#pc') && !PC_RE.test(v('#pc').toUpperCase())) return bad('#pc', 'That postal code doesn’t look right (for example V9P 1A1).');
  if (!sel.wants.length && !v('#nt')) { const w = document.querySelector('[data-many=wants] button'); if (w) w.focus(); err.textContent = 'Choose at least one service (Not sure yet is fine), or describe what you need in the notes.'; return; }
  const subject = 'Strata / commercial request — ' + (c.org || c.nm), text = summary(c, p);
  sending = true; const btn = $('#go'); btn.disabled = true;
  if (API) {
    err.textContent = 'Sending…';
    const ts = await tsToken();
    // same reference on every attempt, so a request that did arrive is never filed twice
    const payload = { kind: 'commercial', ref, contact: c, property: p, wants: sel.wants, timing: sel.timing, approval: sel.approval, insurance: $('#ins').checked,
      notes: v('#nt').slice(0, 2000), track, page: location.pathname + location.search, elapsedMs: Date.now() - T0, ts, botcheck: v('#hp') };
    let apiErr = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      // verification tokens are single-use, including after a failed storage attempt
      if (attempt > 1) payload.ts = await tsToken();
      const body = JSON.stringify(payload);
      const ctl = new AbortController(), tmo = setTimeout(() => ctl.abort(), 12000); let again = false;
      try {
        const r = await fetch(API, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body });
        clearTimeout(tmo); const j = await r.json().catch(() => ({}));
        if (j.error === 'validation preview: submissions disabled') { sending = false; btn.disabled = false; err.textContent = 'This is a read-only preview. Nothing was submitted.'; return; }
        if (r.ok && j.ok) { sending = false; return showDone(c, 'form', j.text === 'sent', j.inArea); }
        if (r.status === 400 && j.error === 'missing scope') { sending = false; btn.disabled = false; return bad('#nt', 'Choose at least one service above (Not sure yet is fine), or describe what you need here.'); }
        if (r.status === 400 && j.error === 'missing contact') { sending = false; btn.disabled = false; return bad('#ph', 'Enter a phone number or email so we can reach you.'); }
        apiErr = r.status + ' ' + (j.error || ''); again = r.status >= 500;
      } catch (x) { clearTimeout(tmo); apiErr = x && x.name === 'AbortError' ? 'timed out' : 'network'; again = true; }
      if (!again || attempt === 2) break;
      err.textContent = 'Weak connection. Trying once more…'; await new Promise(res => setTimeout(res, 1500));
    }
    location.href = mailto(subject, text + '\n(Website filing failed: ' + apiErr.trim() + ')');
  } else location.href = mailto(subject, text);
  sending = false; showDone(c, 'mail');
});
})();
