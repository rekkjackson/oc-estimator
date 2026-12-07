/* OC Payroll Manager — offline viewer for the P4P + payroll engine results.
   Data lives in the PRIVATE repo (default rekkjackson/oc-office-data), written by the scheduled payroll task.
   On this device everything (token included) is stored encrypted with a key derived from the PIN. Nothing here is sent anywhere but api.github.com. */
'use strict';
const APP_VERSION = '2026.12.04-4';
const DEFAULT_REPO = 'rekkjackson/oc-office-data';
const LOCK_AFTER_MS = 5 * 60 * 1000, SYNC_EVERY_MS = 15 * 60 * 1000, KDF_ITER = 250000;

let S = null, KEY = null, SALT = null, view = 'period', sel = null, hiddenAt = 0, syncing = false, fails = 0, lockUntil = 0;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(v || 0);
const money = v => (num(v) < 0 ? '−' : '') + '$' + Math.abs(num(v)).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = v => '$' + Math.round(num(v)).toLocaleString('en-CA');
const h = v => num(v).toLocaleString('en-CA', { maximumFractionDigits: 2 });
const dObj = s => new Date(s + 'T12:00:00Z');
const fd = (s, wd) => s ? dObj(s).toLocaleDateString('en-CA', { timeZone: 'UTC', weekday: wd ? 'short' : undefined, month: 'short', day: 'numeric' }) : '—';
const range = (a, b) => fd(a) + ' – ' + fd(b);
const ago = iso => { if (!iso) return 'never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
const toast = (t, ms = 3200) => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, ms); };

/* ------------------------------------------------------------ encrypted storage (IndexedDB) */
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('oc-payroll', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function kvGet(k) { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function kvSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); v === undefined ? t.objectStore('kv').delete(k) : t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
async function deriveKey(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: KDF_ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function save() {
  if (!S || !KEY) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, KEY, new TextEncoder().encode(JSON.stringify(S)));
  await kvSet('vault', { v: 1, salt: SALT, iv, ct: new Uint8Array(ct) });
}
async function unlock(pin) {
  const vault = await kvGet('vault');
  const key = await deriveKey(pin, vault.salt);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: vault.iv }, key, vault.ct); // throws on a wrong PIN
  S = JSON.parse(new TextDecoder().decode(pt)); KEY = key; SALT = vault.salt;
}
function lock() { S = null; KEY = null; sel = null; showLock(); }

/* ------------------------------------------------------------ GitHub (contents API) */
const enc64 = str => { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
async function gh(path, opts = {}, repo = S.repo, token = S.token) {
  const r = await fetch('https://api.github.com/repos/' + repo + path, Object.assign({ cache: 'no-store' }, opts, {
    headers: Object.assign({ Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, opts.headers || {})
  }));
  const te = r.headers.get('github-authentication-token-expiration');
  if (te && S && token === S.token) { const d = new Date(te.replace(' UTC', 'Z').replace(' ', 'T')); if (!isNaN(d)) S.tokenExpires = d.toISOString().slice(0, 10); }
  if (r.status === 401) throw new Error('Token rejected or expired — make a new one and use Settings → Replace token');
  if (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') throw new Error('GitHub rate limit — try again in a few minutes');
  return r;
}
async function raw(path) {
  const r = await gh('/contents/' + path, { headers: { Accept: 'application/vnd.github.raw+json' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('GitHub ' + r.status + ' on ' + path);
  return r.text();
}
const rawJson = async p => { const t = await raw(p); return t == null ? null : JSON.parse(t); };

async function sync(quiet) {
  if (!S || syncing) return;
  if (!navigator.onLine) { setSync('off', 'Offline · saved ' + ago(S.lastSync)); if (!quiet) toast('Offline — showing what is saved on this device'); return; }
  syncing = true; setSync('busy', 'Syncing…');
  try {
    await flushMarks();
    const [idx, status, marks, current] = await Promise.all([rawJson('payroll/index.json'), rawJson('status.json'), rawJson('payroll/marks.json'), rawJson('payroll/current.json')]);
    S.index = idx; S.status = status; S.marks = marks || {}; S.current = current;
    S.statements = S.statements || {}; S.csv = S.csv || {};
    let n = 0;
    for (const st of (idx && idx.statements) || []) {
      const have = S.statements[st.end];
      if (!have || have.publishedAt !== st.publishedAt) {
        S.statements[st.end] = await rawJson('payroll/statements/' + st.end + '.json');
        S.csv[st.end] = await raw('payroll/statements/' + st.end + '.csv');
        n++;
      }
    }
    S.lastSync = new Date().toISOString(); S.lastError = null;
    await save(); setSync('ok', 'Synced ' + ago(S.lastSync));
    if (!quiet) toast(n ? n + ' new statement' + (n > 1 ? 's' : '') : 'Up to date');
  } catch (e) {
    S.lastError = String(e.message || e); await save();
    setSync('err', 'Sync failed'); if (!quiet) toast(S.lastError, 5000);
  } finally { syncing = false; render(); }
}
function setSync(cls, txt) { const b = $('#sync'); if (!b) return; b.className = cls; b.querySelector('span').textContent = txt; }

/* marks (entered in QuickBooks / paid) are kept in payroll/marks.json so they follow you to other devices */
async function setMark(end, field, on) {
  S.marks = S.marks || {}; S.marks[end] = Object.assign({}, S.marks[end], { [field]: on ? new Date().toISOString() : null });
  S.pendingMarks = Object.assign({}, S.pendingMarks, { [end]: S.marks[end] });
  await save(); render();
  if (navigator.onLine) flushMarks().then(save).catch(e => toast('Saved here; GitHub update failed: ' + e.message, 5000));
}
async function flushMarks() {
  if (!S.pendingMarks || !Object.keys(S.pendingMarks).length) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await gh('/contents/payroll/marks.json');
    let sha, cur = {};
    if (r.ok) { const j = await r.json(); sha = j.sha; cur = JSON.parse(decodeURIComponent(escape(atob(j.content.replace(/\s/g, ''))))); }
    else if (r.status !== 404) throw new Error('GitHub ' + r.status);
    const merged = Object.assign(cur, S.pendingMarks);
    const put = await gh('/contents/payroll/marks.json', { method: 'PUT', body: JSON.stringify({ message: 'Payroll Manager: update marks', content: enc64(JSON.stringify(merged, null, 1)), sha }) });
    if (put.ok) { S.marks = merged; S.pendingMarks = {}; return; }
    if (put.status !== 409 && put.status !== 422) throw new Error('GitHub ' + put.status);
  }
  throw new Error('marks.json changed elsewhere — sync again');
}

/* ------------------------------------------------------------ screens: setup + lock */
function shell(on) { $('#top').hidden = !on; }
function showSetup(msg) {
  shell(false);
  $('#main').innerHTML = `<div class="lock">
    <img src="icons/icon-192.png" alt=""><h1>Payroll Manager</h1>
    <p class="lede">Connect your private office-data repo. Your token and the payroll data stay on this device, encrypted with your PIN.</p>
    <form id="setup" style="text-align:left">
      <label class="f" for="repo">Private repo</label><input class="f" id="repo" value="${esc(DEFAULT_REPO)}" autocomplete="off" spellcheck="false">
      <label class="f" for="tok">GitHub token (Contents read/write on that repo only)</label><input class="f" id="tok" type="password" autocomplete="off" spellcheck="false">
      <label class="f" for="exp">Token expires on (GitHub shows this when you make it)</label><input class="f" id="exp" type="date">
      <label class="f" for="p1">Choose a PIN (6–8 digits)</label><input class="f pin" id="p1" type="password" inputmode="numeric" pattern="[0-9]{6,8}" autocomplete="new-password">
      <label class="f" for="p2">PIN again</label><input class="f pin" id="p2" type="password" inputmode="numeric" pattern="[0-9]{6,8}" autocomplete="new-password">
      <div class="err" id="err">${esc(msg || '')}</div>
      <button class="btn pri" style="width:100%;margin-top:6px">Connect</button>
    </form>
    <p class="dim" style="margin-top:14px;font-size:13px">Use this on your own phone or office computer only — never the crew laptop.</p></div>`;
  $('#setup').onsubmit = async e => {
    e.preventDefault();
    const repo = $('#repo').value.trim().replace(/^https:\/\/github.com\//, '').replace(/\/$/, ''), token = $('#tok').value.trim(), p1 = $('#p1').value, p2 = $('#p2').value, err = $('#err');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return err.textContent = 'Repo should look like owner/name';
    if (!token) return err.textContent = 'Paste the token';
    if (!/^\d{6,8}$/.test(p1)) return err.textContent = 'PIN must be 6–8 digits';
    if (p1 !== p2) return err.textContent = 'PINs don’t match';
    err.textContent = 'Checking…';
    try {
      const r = await gh('', {}, repo, token);
      if (r.status === 404) return err.textContent = 'Repo not found — check the name and that the token can see it';
      if (!r.ok) return err.textContent = 'GitHub said ' + r.status;
      const info = await r.json();
      if (!info.private) return err.textContent = 'That repo is PUBLIC. Payroll data must go in a private repo — make it private first.';
      if (info.permissions && !info.permissions.push) err.textContent = 'Note: token is read-only — “Entered/Paid” ticks will stay on this device.';
    } catch (x) { return err.textContent = x.message || 'Could not reach GitHub — are you online?'; }
    SALT = crypto.getRandomValues(new Uint8Array(16)); KEY = await deriveKey(p1, SALT);
    S = { repo, token, tokenExpires: $('#exp').value || null, statements: {}, csv: {}, marks: {}, created: new Date().toISOString() };
    await save(); startApp();
  };
}
function showLock() {
  shell(false);
  $('#main').innerHTML = `<div class="lock"><img src="icons/icon-192.png" alt=""><h1>Payroll Manager</h1><p class="lede">Enter your PIN</p>
    <form id="lk"><input class="f pin" id="pin" type="password" inputmode="numeric" autocomplete="current-password" aria-label="PIN" autofocus>
    <div class="err" id="err"></div><button class="btn pri" style="width:100%">Unlock</button></form>
    <button class="btn" id="forgot" style="margin-top:24px">Forgot PIN</button></div>`;
  $('#pin').focus();
  $('#lk').onsubmit = async e => {
    e.preventDefault();
    const err = $('#err');
    if (Date.now() < lockUntil) return err.textContent = 'Too many tries — wait ' + Math.ceil((lockUntil - Date.now()) / 1000) + ' s';
    err.textContent = 'Unlocking…';
    const entered = $('#pin').value;
    try { await unlock(entered); fails = 0; if (entered.length < 6) return showPinUpgrade(); startApp(); }
    catch { fails++; $('#pin').value = ''; if (fails >= 5) { lockUntil = Date.now() + 30000 * (fails - 4); err.textContent = 'Wrong PIN — locked for ' + 30 * (fails - 4) + ' s'; } else err.textContent = 'Wrong PIN'; }
  };
  $('#forgot').onclick = async () => {
    if (!confirm('Erase everything saved on this device? Your payroll data stays safe in GitHub; you will reconnect with your token and a new PIN.')) return;
    await kvSet('vault', undefined); showSetup('Erased. Reconnect with your token.');
  };
}

function showPinUpgrade() {
  shell(false);
  $('#main').innerHTML = `<div class="lock"><img src="icons/icon-192.png" alt=""><h1>Choose a longer PIN</h1>
    <p class="lede">Payroll PINs are now 6–8 digits — a 4-digit PIN can be guessed if this device is lost.</p>
    <form id="up"><input class="f pin" id="n1" type="password" inputmode="numeric" autocomplete="new-password" aria-label="New PIN" placeholder="new PIN">
    <input class="f pin" id="n2" type="password" inputmode="numeric" autocomplete="new-password" aria-label="New PIN again" placeholder="again" style="margin-top:10px">
    <div class="err" id="err"></div><button class="btn pri" style="width:100%">Save PIN</button></form></div>`;
  $('#n1').focus();
  $('#up').onsubmit = async e => {
    e.preventDefault();
    const a = $('#n1').value, b = $('#n2').value, err = $('#err');
    if (!/^\d{6,8}$/.test(a)) return err.textContent = 'PIN must be 6–8 digits';
    if (a !== b) return err.textContent = 'PINs don’t match';
    SALT = crypto.getRandomValues(new Uint8Array(16)); KEY = await deriveKey(a, SALT); await save(); startApp(); toast('PIN updated');
  };
}
function tokenBanner() {
  if (!S.tokenExpires) return `<div class="call gry"><b>Token expiry date not set</b>Add it in Settings so the app can warn you before syncing stops.</div>`;
  const days = Math.round((dObj(S.tokenExpires) - dObj(new Date().toLocaleDateString('en-CA'))) / 86400000);
  if (days < 0) return `<div class="call red"><b>GitHub token expired ${fd(S.tokenExpires)}</b>The app can’t sync. Make a new token (Contents read/write on ${esc(S.repo)} only) and use Settings → Replace token.</div>`;
  if (days <= 14) return `<div class="call amb"><b>GitHub token expires in ${days} day${days === 1 ? '' : 's'} (${fd(S.tokenExpires, 1)})</b>Make a new one before then and use Settings → Replace token. Payroll updates keep running either way — only this app’s sync stops.</div>`;
  return '';
}

/* ------------------------------------------------------------ app */
const VIEWS = [['period', 'This period'], ['statements', 'Statements'], ['people', 'People'], ['settings', 'Settings']];
function startApp() {
  shell(true);
  $('#nav').innerHTML = VIEWS.map(([k, t]) => `<button data-v="${k}">${t}</button>`).join('');
  $('#nav').onclick = e => { const b = e.target.closest('button'); if (b) { view = b.dataset.v; sel = null; render(); scrollTo(0, 0); } };
  $('#sync').onclick = () => sync(false);
  setSync(S.lastError ? 'err' : S.lastSync ? 'ok' : '', S.lastSync ? 'Synced ' + ago(S.lastSync) : 'Not synced yet');
  render(); sync(true);
}
function render() {
  if (!S) return;
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.v === view ? 'page' : 'false'));
  const m = $('#main');
  m.innerHTML = view === 'period' ? viewPeriod() : view === 'statements' ? (sel ? viewStatement(sel) : viewStatements()) : view === 'people' ? viewPeople() : viewSettings();
  bind();
}
function modeBadge(r) { return r.mode === 'LIVE' ? '<span class="badge live">LIVE</span>' : '<span class="badge prev">PREVIEW — not for payroll</span>'; }
const employees = r => r.people.filter(p => p.payroll);
const sumP = (r, k) => employees(r).reduce((a, p) => a + num(p.payroll[k]), 0);

function statusLine() {
  const t = S.status && S.status.tasks && S.status.tasks.payroll;
  if (!t) return '<div class="call gry"><b>Waiting for the first automatic update</b>The daily payroll task writes here each morning.</div>';
  const age = (Date.now() - Date.parse(t.at)) / 3600000;
  if (t.result !== 'OK') return `<div class="call red"><b>Last automatic update failed (${ago(t.at)})</b>${esc(t.result)}</div>`;
  if (age > 30) return `<div class="call amb"><b>Automatic update is late</b>Last run ${ago(t.at)}. Check the “Payroll Manager” scheduled task.</div>`;
  return '';
}

function viewPeriod() {
  const r = S.current;
  if (!r) return `<h1>This period</h1>${tokenBanner()}${statusLine()}<div class="empty">No data yet. ${S.lastSync ? 'The first daily update hasn’t run.' : 'Tap sync at the top right.'}</div>`;
  const daysToPay = Math.round((dObj(r.period.payday) - dObj(new Date().toLocaleDateString('en-CA'))) / 86400000);
  return `<h1>This period ${r.period.final ? '<span class="badge live">COMPLETE</span>' : '<span class="badge part">IN PROGRESS</span>'} ${modeBadge(r)}</h1>
    <p class="lede">${range(r.period.start, r.period.end)} · counted through ${fd(r.period.through, 1)} · payday ${fd(r.period.payday, 1)}${daysToPay >= 0 ? ' (' + daysToPay + ' d)' : ''}</p>
    ${tokenBanner()}${statusLine()}${body(r, false)}`;
}
function viewStatements() {
  const list = ((S.index && S.index.statements) || []);
  if (!list.length) return `<h1>Statements</h1>${statusLine()}<div class="empty">No final statements yet. The first one is made the morning after the period ends (Thu Dec 17).</div>`;
  return `<h1>Statements</h1><p class="lede">Final pay-period statements. Tap one for payroll lines and the QuickBooks CSV.</p><div class="list">` + list.map(s => {
    const mk = (S.marks || {})[s.end] || {};
    const st = mk.paid ? '<span class="badge live">PAID</span>' : mk.entered ? '<span class="badge part">IN QUICKBOOKS</span>' : '';
    return `<button class="card" data-open="${s.end}"><div class="m"><b>${range(s.start, s.end)}</b> ${s.mode === 'LIVE' ? '' : '<span class="badge prev">PREVIEW</span>'} ${st}
      <div class="dim">Payday ${fd(s.payday, 1)} · team ${num(s.points) >= 0 ? '+' : ''}${s.points} h${s.flags ? ' · ⚠ ' + s.flags + ' to check' : ''}</div></div>
      <div class="amt"><b>${money0(s.totalGross)}</b><div class="dim">top-ups ${money(s.totalTopUps)}</div></div></button>`;
  }).join('') + '</div>';
}
function viewStatement(end) {
  const r = S.statements[end];
  if (!r) return `<div class="empty">Not downloaded yet — sync while online.</div>`;
  const mk = (S.marks || {})[end] || {};
  return `<div class="row noprint"><button class="btn" data-back>← Statements</button><span class="sp"></span>
      <button class="btn" data-csv="${end}">Download CSV</button><button class="btn" data-copy="${end}">Copy CSV</button><button class="btn" data-print>Print</button></div>
    <h1 style="margin-top:14px">${range(r.period.start, r.period.end)} ${modeBadge(r)}</h1>
    <p class="lede">Payday ${fd(r.period.payday, 1)} · engine ${esc(r.engine)}</p>
    <div class="card noprint">
      <label class="chk"><input type="checkbox" data-mark="entered" ${mk.entered ? 'checked' : ''} ${r.mode !== 'LIVE' ? 'disabled' : ''}> Entered in QuickBooks ${mk.entered ? '<span class="dim">' + fd(mk.entered.slice(0, 10)) + '</span>' : ''}</label>
      <label class="chk"><input type="checkbox" data-mark="paid" ${mk.paid ? 'checked' : ''} ${r.mode !== 'LIVE' ? 'disabled' : ''}> Paid ${mk.paid ? '<span class="dim">' + fd(mk.paid.slice(0, 10)) + '</span>' : ''}</label>
      ${r.mode !== 'LIVE' ? '<div class="dim">Preview statements can’t be marked — pay regular hourly as usual during the trial.</div>' : ''}
    </div>${body(r, true)}
    <h2>QuickBooks CSV</h2><pre>${esc(S.csv[end] || '')}</pre>`;
}

function body(r, final) {
  const t = r.team, emps = employees(r);
  let o = `<div class="tiles">
    <div class="tile"><small>${final ? 'Total gross pay' : 'Gross pay so far'}</small><b>${money0(sumP(r, 'totalGross'))}</b><span>est. incl. 4% vacation (QuickBooks adds)</span></div>
    <div class="tile"><small>P4P top-ups</small><b>${money(t.totalTopUps)}</b><span>${emps.filter(p => num(p.topUp) > 0).length} of ${emps.length} crew</span></div>
    <div class="tile"><small>Team points</small><b>${num(t.points) >= 0 ? '+' : ''}${t.points} h</b><span>${h(t.budgetCompleted)} budget · ${h(t.hoursCompared)} worked</span></div>
    <div class="tile"><small>Team pool</small><b>${money0(t.pool)}</b><span>⅓ of labour revenue${t.capped ? ' · capped' : ''}</span></div></div>`;
  o += callouts(r);
  o += `<h2>P4P vs hourly</h2><div class="tw"><table><thead><tr><th>Person</th><th>Days</th><th>Hours</th><th>Rate</th><th>Hourly + overtime</th><th>P4P share</th><th>Top-up</th><th>Better</th></tr></thead><tbody>` +
    r.people.map(p => `<tr${p.owner ? ' class="dim"' : ''}><td>${esc(p.name)}${p.role ? ' <span class="dim">· ' + esc(p.role) + '</span>' : ''}${p.owner ? '<br><small>Owner share stays in the company — not paid</small>' : ''}</td>
      <td>${p.workDays}</td><td>${h(p.comparisonHours)}</td><td>${money(p.rate)}</td><td>${money(p.hourlyPlusOvertime ?? p.hourlyOnWorkDays)}${num(p.overtimePremium) ? '<br><small class="dim">incl. ' + money(p.overtimePremium) + ' overtime</small>' : ''}</td><td>${money(p.p4pShare)}</td>
      <td>${p.owner ? '—' : money(p.topUp)}</td><td class="${p.winner === 'P4P' ? 'win' : 'dim'}">${p.winner}</td></tr>`).join('') + `</tbody></table></div>`;
  if (r.people.some(p => num(p.heldHours) || num(p.carriedInHours))) o += `<p class="dim" style="margin-top:6px">Held = hours on jobs still open (counted when they close). ` +
    r.people.filter(p => num(p.heldHours) || num(p.carriedInHours)).map(p => `${esc(p.name)}: ${h(p.heldHours)} h held, ${h(p.carriedInHours)} h carried in`).join(' · ') + '</p>';
  const en = (p, k) => num((p.payroll.enter || {})[k] ?? ({ regularHours: p.payroll.regularHours, overtimeHours: p.payroll.ot15Hours, doubleTimeHours: p.payroll.ot2Hours, statPay: p.payroll.statPay, bonus: num(p.payroll.topUp) + num(p.payroll.otPremiumOnTopUp) })[k]);
  const sumE = k => emps.reduce((a, p) => a + en(p, k), 0);
  o += `<h2>Enter in QuickBooks ${final ? '' : '<small class="dim" style="font:500 14px var(--body)">so far</small>'}</h2><div class="tw"><table><thead><tr><th>Person</th><th>Regular h</th><th>Overtime h (1.5×)</th><th>Double-time h (2×)</th><th>Stat holiday $</th><th>Bonus $</th></tr></thead><tbody>` +
    emps.map(p => `<tr><td>${esc(p.name)}</td><td><b>${h(en(p, 'regularHours'))}</b></td><td><b>${h(en(p, 'overtimeHours'))}</b></td><td><b>${h(en(p, 'doubleTimeHours'))}</b></td><td><b>${money(en(p, 'statPay'))}</b></td><td><b>${money(en(p, 'bonus'))}</b>${num(p.payroll.otPremiumOnTopUp) ? '<br><small class="dim">top-up ' + money(p.payroll.topUp) + ' + OT prem. ' + money(p.payroll.otPremiumOnTopUp) + '</small>' : ''}</td></tr>`).join('') +
    `<tr class="tot"><td>Total</td><td>${h(sumE('regularHours'))}</td><td>${h(sumE('overtimeHours'))}</td><td>${h(sumE('doubleTimeHours'))}</td><td>${money(sumE('statPay'))}</td><td>${money(sumE('bonus'))}</td></tr></tbody></table></div>
    <p class="dim" style="margin-top:6px">Vacation isn’t entered — QuickBooks adds 4% on its own.</p>`;
  o += `<h2>Cost check <small class="dim" style="font:500 14px var(--body)">compare with the QuickBooks paycheque preview</small></h2><div class="tw"><table><thead><tr><th>Person</th><th>Hourly gross</th><th>Bonus</th><th>Stat</th><th>Vacation 4% (QuickBooks)</th><th>Est. total gross</th></tr></thead><tbody>` +
    emps.map(p => { const q = p.payroll; return `<tr><td>${esc(p.name)}</td><td>${money(q.hourlyGross)}</td><td>${money(en(p, 'bonus'))}</td><td>${money(q.statPay)}</td><td class="dim">${money(q.vacationPay4pct)}</td><td><b>${money(q.totalGross)}</b></td></tr>`; }).join('') +
    `<tr class="tot"><td>Total</td><td>${money(sumP(r, 'hourlyGross'))}</td><td>${money(sumE('bonus'))}</td><td>${money(sumP(r, 'statPay'))}</td><td>${money(sumP(r, 'vacationPay4pct'))}</td><td>${money(sumP(r, 'totalGross'))}</td></tr></tbody></table></div>`;
  const stats = emps.flatMap(p => p.payroll.statHolidays.map(s => ({ name: p.name, ...s })));
  if (stats.length) o += `<div class="call gry"><b>Stat holidays</b><ul>` + stats.map(s => `<li>${esc(s.name)} · ${fd(s.date)}: ${s.eligible ? 'eligible — average day ' + money(s.averageDayPay) + (num(s.premiumIfWorked) ? ' + worked ' + h(s.hoursWorkedOnStat) + ' h at premium ' + money(s.premiumIfWorked) : '') : 'not eligible'} (${s.daysWorkedIn30} days worked in last 30)${(s.notes || []).length ? '<br><small>' + s.notes.map(esc).join('; ') + '</small>' : ''}</li>`).join('') + '</ul></div>';
  o += `<div class="call amb"><b>How to enter it</b>Type the hours as usual, plus one Bonus amount per person (and stat pay if any). QuickBooks adds the 4% vacation — make sure your Bonus pay type counts toward vacation pay, because BC vacation pay applies to bonuses too. The top-up is what is left of the P4P share after hourly pay and overtime, so overtime never adds to the bonus. The owner's share stays in the company.</div>`;
  if (r.jobs.length) o += `<h2>Jobs</h2><div class="tw"><table><thead><tr><th>Job</th><th>Closed</th><th>Budget h</th><th>Labour rev.</th><th>Job timer h</th><th>Status</th></tr></thead><tbody>` +
    r.jobs.map(j => `<tr><td>${esc(j.title)}${j.customer ? ' <span class="dim">– ' + esc(j.customer) + '</span>' : ''}</td><td>${fd(j.closed)}</td><td>${h(j.budget)}</td><td>${money0(j.laborRevenue)}</td><td>${h(j.jobTimerHours)}</td><td class="${j.status === 'Credited' ? 'win' : 'dim'}">${esc(j.status)}</td></tr>`).join('') + '</tbody></table></div>';
  if ((r.pmBonus || []).length) o += `<h2>Project manager bonus <small class="dim" style="font:500 14px var(--body)">owner to allocate</small></h2><div class="tw"><table><thead><tr><th>Job</th><th>Budget h</th><th>Bonus</th></tr></thead><tbody>` +
    r.pmBonus.map(b => `<tr><td>${esc(b.title)}</td><td>${h(b.budget)}</td><td>${money(b.bonus)}</td></tr>`).join('') + `<tr class="tot"><td>Total</td><td></td><td>${money(r.pmBonusTotal)}</td></tr></tbody></table></div>`;
  return o;
}
function callouts(r) {
  let o = '';
  if ((r.notInPayConfig || []).length) o += `<div class="call red"><b>Someone clocked time but isn’t set up for payroll</b>Their hours are NOT in these numbers. Add them to the payroll task (name, rate, start date), or tell Claude to ignore them if they’re not crew.<ul>${r.notInPayConfig.map(x => `<li>Homeworks user ${esc(x.userId)} · ${h(x.hours)} h over ${x.days} day${x.days === 1 ? '' : 's'}</li>`).join('')}</ul></div>`;
  if ((r.team.safetyIncidents || []).length) o += `<div class="call red"><b>Safety incident — pool is $0 this period</b>${r.team.safetyIncidents.map(x => esc(x.title || x)).join(', ')}</div>`;
  if (r.team.capped) o += `<div class="call amb"><b>Capped at 30% over hours</b>Paid on ${h(r.team.budgetPaidOn)} of ${h(r.team.budgetCompleted)} budget hours. Check the budgets on this period’s jobs.</div>`;
  if ((r.checkTimers || []).length) o += `<div class="call amb"><b>Check timers — fix before payroll</b><ul>${r.checkTimers.map(x => `<li>${esc(x.name)} · ${fd(x.date, 1)} (closed automatically at midnight)</li>`).join('')}</ul></div>`;
  if ((r.heldJobs || []).length) o += `<div class="call gry"><b>Still open — hours held until complete</b><ul>${r.heldJobs.map(x => `<li>${esc(x.title)} · ${h(x.heldHours)} h</li>`).join('')}</ul></div>`;
  if ((r.forReview || []).length) o += `<div class="call amb"><b>For your review</b>Checklist ticks that may need a Safety Incident tag (your call — ticks alone never change pay).<ul>${r.forReview.map(x => `<li>${esc(x.title)} · ${fd(x.closed)} · “${esc(x.item)}”</li>`).join('')}</ul></div>`;
  return o;
}

function viewPeople() {
  const year = String(new Date().getFullYear());
  const sts = Object.values(S.statements || {}).filter(r => r && r.period.end.slice(0, 4) === year).sort((a, b) => a.period.end < b.period.end ? -1 : 1);
  if (!sts.length) return `<h1>People</h1><div class="empty">Season totals appear after the first final statement of ${year}.</div>`;
  const acc = {};
  for (const r of sts) for (const p of r.people) {
    const a = acc[p.name] = acc[p.name] || { name: p.name, role: p.role, owner: p.owner, periods: 0, wins: 0, hours: 0, gross: 0, topUp: 0, otp: 0, stat: 0, vac: 0, total: 0, share: 0, hourly: 0, series: [] };
    a.periods++; if (p.winner === 'P4P') a.wins++; a.share += num(p.p4pShare); a.hourly += num(p.hourlyOnWorkDays);
    if (p.payroll) { const q = p.payroll; a.hours += num(q.regularHours) + num(q.ot15Hours) + num(q.ot2Hours); a.gross += num(q.hourlyGross); a.topUp += num(q.topUp); a.otp += num(q.otPremiumOnTopUp); a.stat += num(q.statPay); a.vac += num(q.vacationPay4pct); a.total += num(q.totalGross); }
    a.series.push({ end: r.period.end, v: num(p.owner ? Math.max(0, num(p.p4pShare) - num(p.hourlyPlusOvertime ?? p.hourlyOnWorkDays)) : p.topUp) });
  }
  const preview = sts.some(r => r.mode !== 'LIVE');
  return `<h1>People</h1><p class="lede">${year} season · ${sts.length} final period${sts.length > 1 ? 's' : ''}${preview ? ' · includes PREVIEW periods (top-ups not actually paid)' : ''}</p>
    <div class="tw"><table><thead><tr><th>Person</th><th>Hours</th><th>Hourly gross</th><th>Top-ups</th><th>Stat</th><th>Vacation (QB)</th><th>Total gross</th><th>Effective $/h</th><th>P4P won</th></tr></thead><tbody>` +
    Object.values(acc).filter(a => !a.owner).map(a => `<tr><td>${esc(a.name)}</td><td>${h(a.hours)}</td><td>${money0(a.gross)}</td><td>${money0(a.topUp + a.otp)}</td><td>${money0(a.stat)}</td><td class="dim">${money0(a.vac)}</td><td><b>${money0(a.total)}</b></td><td>${a.hours ? money((a.total - a.vac) / a.hours) : '—'}</td><td>${a.wins} / ${a.periods}</td></tr>`).join('') +
    `</tbody></table></div>` + Object.values(acc).map(a => {
      const mx = Math.max(1, ...a.series.map(s => s.v));
      return `<div class="card" style="margin-top:12px"><b>${esc(a.name)}</b> <span class="dim">${a.owner ? 'owner share above hourly (stays in the company)' : 'top-up per period'}</span>
      <div class="bars" style="margin-bottom:20px">${a.series.map(s => `<div style="height:${Math.round(s.v / mx * 100)}%" title="${fd(s.end)}: ${money(s.v)}"><span>${fd(s.end)}</span></div>`).join('')}</div></div>`;
    }).join('');
}

function viewSettings() {
  const tasks = (S.status && S.status.tasks) || {};
  return `<h1>Settings</h1>
    <h2>Automation</h2>${Object.keys(tasks).length ? '<div class="tw"><table><thead><tr><th>Task</th><th>Last run</th><th>Result</th><th>Data check</th><th>Mode</th><th>Engine</th></tr></thead><tbody>' +
      Object.entries(tasks).map(([k, t]) => `<tr><td>${esc(k)}</td><td>${ago(t.at)}</td><td class="${t.result === 'OK' ? 'win' : ''}" style="${t.result === 'OK' ? '' : 'color:var(--red)'}">${esc(t.result)}</td><td>${t.dataCheck ? (t.dataCheck.checked ? '✓ ' : '') + t.dataCheck.entries + ' entries · ' + h(t.dataCheck.entrySeconds / 3600) + ' h' : '—'}</td><td>${esc(t.mode || '')}</td><td>${esc(t.engine || '')}</td></tr>`).join('') + '</tbody></table></div>' : '<div class="empty">No automatic runs recorded yet.</div>'}
    <h2>This device</h2>${tokenBanner()}<div class="card">
      <p>Repo <b>${esc(S.repo)}</b> · token expires <b>${S.tokenExpires ? fd(S.tokenExpires, 1) + ', ' + S.tokenExpires.slice(0, 4) : 'not set'}</b> · last sync ${ago(S.lastSync)}${S.lastError ? ' · <span style="color:var(--red)">' + esc(S.lastError) + '</span>' : ''}</p>
      <p class="dim">Data and token are encrypted on this device with your PIN. Locks after 5 minutes away. App ${APP_VERSION}.</p>
      <div class="row" style="margin-top:12px"><button class="btn pri" data-sync>Sync now</button><button class="btn" data-lock>Lock now</button><button class="btn" data-token>Replace token</button><button class="btn" data-pin>Change PIN</button><span class="sp"></span><button class="btn warn" data-erase>Erase this device</button></div></div>`;
}

function bind() {
  const m = $('#main');
  m.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { sel = b.dataset.open; render(); scrollTo(0, 0); });
  const q = s => m.querySelector(s);
  if (q('[data-back]')) q('[data-back]').onclick = () => { sel = null; render(); };
  if (q('[data-print]')) q('[data-print]').onclick = () => print();
  if (q('[data-csv]')) q('[data-csv]').onclick = e => { const end = e.target.dataset.csv; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([S.csv[end] || ''], { type: 'text/csv' })); a.download = 'OC payroll ' + end + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  if (q('[data-copy]')) q('[data-copy]').onclick = e => navigator.clipboard.writeText(S.csv[e.target.dataset.copy] || '').then(() => toast('CSV copied'), () => toast('Copy blocked — use Download'));
  m.querySelectorAll('[data-mark]').forEach(c => c.onchange = () => setMark(sel, c.dataset.mark, c.checked));
  if (q('[data-sync]')) q('[data-sync]').onclick = () => sync(false);
  if (q('[data-lock]')) q('[data-lock]').onclick = lock;
  if (q('[data-token]')) q('[data-token]').onclick = async () => { const t = prompt('Paste the new GitHub token'); if (!t) return;
    const ex = prompt('Its expiry date (YYYY-MM-DD) — GitHub shows it on the token page', S.tokenExpires || '');
    S.token = t.trim(); if (ex && /^\d{4}-\d{2}-\d{2}$/.test(ex.trim())) S.tokenExpires = ex.trim(); await save(); sync(false); };
  if (q('[data-pin]')) q('[data-pin]').onclick = async () => {
    const p1 = prompt('New PIN (6–8 digits)'); if (!p1) return; if (!/^\d{6,8}$/.test(p1)) return toast('PIN must be 6–8 digits');
    if (prompt('New PIN again') !== p1) return toast('PINs don’t match');
    SALT = crypto.getRandomValues(new Uint8Array(16)); KEY = await deriveKey(p1, SALT); await save(); toast('PIN changed');
  };
  if (q('[data-erase]')) q('[data-erase]').onclick = async () => { if (!confirm('Erase the token and saved payroll data from this device? GitHub copy is untouched.')) return; await kvSet('vault', undefined); S = null; KEY = null; showSetup('Erased from this device.'); };
}

/* ------------------------------------------------------------ boot */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (S && hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) lock();
  else if (S && Date.now() - Date.parse(S.lastSync || 0) > SYNC_EVERY_MS) sync(true);
});
setInterval(() => { if (S && !document.hidden && Date.now() - Date.parse(S.lastSync || 0) > SYNC_EVERY_MS) sync(true); }, 60000);
addEventListener('online', () => S && sync(true));
addEventListener('offline', () => S && setSync('off', 'Offline · saved ' + ago(S.lastSync)));
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js');
(async () => {
  if (!window.crypto || !crypto.subtle) { $('#main').innerHTML = '<div class="empty">This browser can’t encrypt data. Open the app over https in Chrome or Safari.</div>'; return; }
  (await kvGet('vault')) ? showLock() : showSetup();
})();
