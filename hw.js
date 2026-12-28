/* Direct Homeworks connection for the field app.
   OAuth 2.1 authorization code with PKCE, no client secret (Homeworks API OAuth guide):
   register once (self-serve), sign in once, then refresh tokens (access 1 h, refresh 14 days, rotating).
   The upload follows the same steps as the Claude Send page: match customer, property, draft estimate,
   lines in order, switch off options not chosen, then check the subtotal against the app. */
(function (root) {
  const LS = 'oce-hw';
  const st = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } };
  const put = o => localStorage.setItem(LS, JSON.stringify(Object.assign(st(), o)));
  const ISS = () => (localStorage.getItem('oce-hw-iss') || 'https://api.home.works').replace(/\/$/, '');
  // Homeworks does not accept requests from web pages, so API calls can go through a relay that adds that permission.
  // The sign-in page itself is always Homeworks' own (a normal page visit, no relay).
  // accept the address however it was pasted: missing https://, trailing slash or path, stray spaces
  const normRelay = v => { v = (v || '').trim().replace(/\s+/g, ''); if (!v) return ''; if (!/^https?:\/\//i.test(v)) v = 'https://' + v; try { return new URL(v).origin; } catch (e) { return v.replace(/\/+$/, ''); } };
  const RELAY = () => normRelay(localStorage.getItem('oce-hw-relay'));
  const API = () => RELAY() || ISS();
  const GQL = () => localStorage.getItem('oce-hw-gql') || API() + '/graphql';
  const REDIR = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));

  class HWError extends Error { constructor(code, message, step) { super(message); this.code = code; this.step = step; } }
  // a fetch that fails before any answer is almost always the browser refusing a cross-origin request
  async function call(url, init, step) {
    let r;
    try { r = await fetch(url, init); }
    catch (e) {
      if (!navigator.onLine) throw new HWError('offline', 'No connection. Send when you have signal.', step);
      throw new HWError('blocked', RELAY() ? `The relay did not answer the ${step} step. Check the relay address in Settings.` : `Homeworks did not answer the ${step} step from this app: it does not accept requests from web pages. Set up the relay (Settings, Homeworks connection).`, step);
    }
    return r;
  }

  // with a relay, first make sure the relay answers and is the current version, so a failure names its cause
  async function checkRelay() {
    const R = RELAY(); if (!R) return;
    let r;
    try { r = await fetch(R + '/check', { cache: 'no-store' }); }
    catch (e) {
      if (!navigator.onLine) throw new HWError('offline', 'No connection. Send when you have signal.', 'relay');
      throw new HWError('relay', 'This app cannot reach the relay at ' + R + '. Copy the address again from Cloudflare (the one ending in workers.dev) and paste it into Settings. If it is right, paste the newest relay file into Cloudflare and tap Deploy.', 'relay');
    }
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!j || !j.relay) throw new HWError('relay', 'The relay at ' + R + ' is the old version. In Cloudflare, open the worker, tap Edit code, paste in the newest oc-relay-worker.js and tap Deploy.', 'relay');
    if (!j.originAllowed) throw new HWError('relay', 'The relay refused this app (opened from ' + (j.origin || 'unknown') + '). Open the app from https://rekkjackson.github.io/oc-estimator/.', 'relay');
    if (j.upstream == null) throw new HWError('relay', 'The relay is running but could not reach Homeworks: ' + (j.detail || 'no answer') + '.', 'relay');
    return j;
  }

  async function register() {
    const s = st(); if (s.client_id && s.redirect === REDIR() && s.iss === ISS()) return s.client_id;
    const chk = await checkRelay();
    const r = await call(API() + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      client_name: 'Outside Concepts Estimator', redirect_uris: [REDIR()], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) }, 'registration');
    const txt = await r.text().catch(() => ''); let j = {}; try { j = JSON.parse(txt); } catch (e) {}
    if (!r.ok || !j.client_id) throw new HWError('register', (String(j.error || '').startsWith('relay_') ? j.message : 'Homeworks refused the app registration (' + r.status + '): ' + (j.error_description || j.message || j.error || txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || 'no details')), 'registration');
    put({ client_id: j.client_id, redirect: REDIR(), iss: ISS() });
    return j.client_id;
  }

  // step 1: send the user to Homeworks to sign in
  async function connect() {
    const client_id = await register();
    const verifier = rand(48), state = rand(16);
    const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    put({ verifier, state, pending: Date.now() });
    const q = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: REDIR(), scope: 'openid company', state, code_challenge: challenge, code_challenge_method: 'S256' });
    location.href = ISS() + '/oauth/authorize?' + q;
  }

  // step 2: Homeworks sends the user back with ?code=…&state=…
  async function handleCallback() {
    const u = new URL(location.href), code = u.searchParams.get('code'), state = u.searchParams.get('state'), err = u.searchParams.get('error');
    if (!code && !err) return null;
    const clean = () => history.replaceState(null, '', REDIR() + location.hash);
    const s = st();
    if (err) { clean(); put({ verifier: null, state: null }); return { ok: false, message: 'Homeworks sign-in was cancelled: ' + (u.searchParams.get('error_description') || err) }; }
    if (!s.state || state !== s.state) { clean(); return { ok: false, message: 'Sign-in did not match this tablet. Tap Connect Homeworks again.' }; }
    const r = await call(API() + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIR(), client_id: s.client_id, code_verifier: s.verifier }) }, 'sign-in');
    const j = await r.json().catch(() => ({}));
    clean();
    if (!r.ok || !j.access_token) return { ok: false, message: 'Homeworks did not issue a sign-in: ' + (j.error_description || j.error || r.status) };
    save(j); put({ verifier: null, state: null });
    try { const d = await gql('query Me { company { name } currentUser { fullName } }'); put({ company: d.company && d.company.name, user: d.currentUser && d.currentUser.fullName }); }
    catch (e) { return { ok: true, message: 'Signed in to Homeworks, but its API did not answer at ' + GQL() + ': ' + e.message + ' Check the API address in Settings.' }; }
    return { ok: true, message: 'Connected to Homeworks' + (st().company ? ' as ' + st().company : '') + '.' };
  }
  function save(j) {
    let claims = {}; try { claims = JSON.parse(atob(j.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { }
    put({ access: j.access_token, refresh: j.refresh_token || st().refresh, exp: Date.now() + ((j.expires_in || 3600) - 60) * 1000, rexp: j.refresh_token ? Date.now() + 14 * 86400 * 1000 : st().rexp, username: claims.username || st().username });
  }
  async function token() {
    const s = st();
    if (s.access && s.exp > Date.now()) return s.access;
    if (!s.refresh) throw new HWError('signin', 'Not connected to Homeworks. Connect it in Settings.', 'token');
    const r = await call(API() + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.client_id }) }, 'refresh');
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) { put({ access: null, refresh: null }); throw new HWError('signin', 'The Homeworks sign-in has expired. Connect again in Settings.', 'refresh'); }
    save(j); return j.access_token;
  }
  async function gql(query, variables) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const t = await token();
      const r = await call(GQL(), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(variables ? { query, variables } : { query }) }, 'request');
      if (r.status === 401 && attempt === 0) { put({ exp: 0 }); continue; }
      const j = await r.json().catch(() => null);
      if (!j) throw new HWError('server', `Homeworks answered ${r.status} without data.`, 'request');
      if (j.errors && j.errors.length) throw new HWError('graphql', j.errors.map(x => x.message).join('; '), 'request');
      if (!r.ok) throw new HWError('server', `Homeworks answered ${r.status}.`, 'request');
      return j.data;
    }
  }
  const status = () => { const s = st(); return { connected: !!(s.refresh || (s.access && s.exp > Date.now())), company: s.company, user: s.user || s.username, rexp: s.rexp, client: !!s.client_id }; };
  const disconnect = () => put({ access: null, refresh: null, exp: 0, rexp: 0, company: null, user: null });

  // ---------- upload (same steps as the Send page) ----------
  const CF = 'id fullName email phone cell status address { street1 street2 city zip } properties { id name deletedStatus address { street1 street2 city zip } }';
  async function findCustomers(c, q) {
    const name = (q != null ? q : c.fullName || '').trim(), OR = [];
    if (name) OR.push({ fullName: { contains: name } });
    if (q == null && c.email) OR.push({ email: { equals: c.email } });
    if (q == null && c.homeworksId) OR.push({ id: { equals: c.homeworksId } });
    // the phone number too (retest 120, item 3): Homeworks stores it formatted, so the last four digits find the candidates
    // and score() compares all ten. A name typed differently no longer hides an existing customer.
    const ph = q == null ? String(c.phone || c.cell || '').replace(/\D/g, '') : '';
    if (ph.length >= 10) { const l4 = ph.slice(-4); OR.push({ phone: { contains: l4 } }, { cell: { contains: l4 } }); }
    const withAddr = OR.slice(); if (q == null && c.address && c.address.street1) { const n = c.address.street1.match(/^\s*(\d+)\s+(\S+)/); if (n) withAddr.push({ address: { street1: { contains: n[1] + ' ' + n[2] } } }); }
    if (!withAddr.length) return [];
    const keep = list => list.filter(m => !ph || ph.length < 10 || score(c, m) > 0 || (name && String(m.fullName || '').toLowerCase().includes(name.toLowerCase())));
    try { return keep((await gql(`query Find($w: CustomerFilter) { customers(take: 40, where: $w) { ${CF} } }`, { w: { isDeleted: false, OR: withAddr } })).customers || []); }
    catch (e) { if (e.code === 'graphql' && /address/.test(e.message) && OR.length) return (await gql(`query Find($w: CustomerFilter) { customers(take: 12, where: $w) { ${CF} } }`, { w: { isDeleted: false, OR } })).customers || []; throw e; }
  }
  // a street address with its unit, in one comparable form: "100 Sample Rd., Unit B" = "100 sample rd b". A town written
  // into the street line ("1450 Driftwood Lane, Nanoose Bay") is set aside; the town is compared on its own.
  const UNITW = /^\s*(unit|suite|ste|apt|apartment|no|#)\b|^\s*#|^\s*[a-z]\s*$|\d/i;
  const streetParts = a => { const p = String((a && a.street1) || '').split(','); return [p[0]].concat(p.slice(1).filter(x => UNITW.test(x)), [(a && a.street2) || '']); };
  const normAddr = a => streetParts(a).join(' ').toLowerCase().replace(/[.,#\-/]/g, ' ').replace(/\b(unit|suite|ste|apt|apartment|no)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const townOf = a => { if (!a) return ''; if (a.city) return String(a.city).trim().toLowerCase(); const p = String(a.street1 || '').split(',').slice(1).filter(x => !UNITW.test(x)); return p.length ? p[p.length - 1].trim().toLowerCase() : ''; };
  const sameTown = (a, b) => { const x = townOf(a), y = townOf(b); return !x || !y || x === y; };
  const digits = v => String(v || '').replace(/\D/g, '').slice(-10);
  const active = m => !m.status || m.status === 'ACTIVE';
  // match strength: id, email, phone, name, the full address with its unit in the same town. A customer who is not active
  // never reaches the automatic threshold (repair register 03).
  function score(c, m) {
    let s = 0;
    if (c.homeworksId && m.id === c.homeworksId) s += 10;
    if (c.email && m.email && m.email.toLowerCase() === c.email.toLowerCase()) s += 3;
    const ph = digits(c.phone || c.cell); if (ph.length === 10 && [m.phone, m.cell].some(x => digits(x) === ph)) s += 3;
    if (c.fullName && m.fullName && m.fullName.toLowerCase() === c.fullName.toLowerCase()) s += 2;
    const want = normAddr(c.address), at = x => x && normAddr(x) === want && sameTown(c.address, x);
    if (want && (at(m.address) || (m.properties || []).some(p => propLive(p) && at(p.address)))) s += 2;
    return active(m) ? s : Math.min(s, 2);
  }
  // the customer to preselect: one active match, clearly ahead of the next, in the typed town. Several close matches, or
  // a match in another town, wait for the estimator (null). No candidate at all: a new customer.
  function autoPick(c, matches) {
    // a full phone number shared by two or more returned customers: the estimator chooses, even when a name or email matches
    // exactly (retest 121). Each customer counts once, phone and cell together; an estimate already linked to one keeps it.
    const want = [c.phone, c.cell].map(x => String(x || '').replace(/\D/g, '')).filter(x => x.length >= 10).map(digits);
    if (want.length && !(c.homeworksId && (matches || []).some(m => m.id === c.homeworksId))) {
      const sharing = (matches || []).filter(m => [m.phone, m.cell].some(x => { const d = String(x || '').replace(/\D/g, ''); return d.length >= 10 && want.includes(digits(d)); }));
      if (sharing.length > 1) return null;
    }
    const sc = (matches || []).map(m => ({ m, s: score(c, m) })).sort((a, b) => b.s - a.s);
    const top = sc[0];
    const lower = x => String(x || '').trim().toLowerCase(), alsoNamed = m => (c.homeworksId && m.id === c.homeworksId) || (c.email && lower(m.email) === lower(c.email)) || (c.fullName && lower(m.fullName) === lower(c.fullName));
    if (top && active(top.m) && top.s >= 3 && alsoNamed(top.m) && !(sc[1] && sc[1].s >= top.s - 1) && (c.homeworksId === top.m.id || !c.address || sameTown(c.address, top.m.address) || (top.m.properties || []).some(p => sameTown(c.address, p.address)))) return top.m.id;
    return sc.some(x => x.s >= 2) ? null : 'new';
  }
  // Homeworks marks a property's state in deletedStatus (Property has no status field)
  const propLive = p => (p.deletedStatus || p.status || 'ACTIVE') === 'ACTIVE';
  // the property for this estimate: the linked one if it is still the typed address, else the single active property whose
  // full address (unit included) and town match; null when the estimator has to choose
  function pickProperty(c, props) {
    const live = (props || []).filter(propLive), want = normAddr(c.address);
    const linked = c.propertyId && live.find(p => p.id === c.propertyId);
    if (linked && (!want || (normAddr(linked.address) === want && sameTown(c.address, linked.address)))) return linked.id;
    if (!want) return live.length ? null : 'none';
    const hit = live.filter(p => normAddr(p.address) === want && sameTown(c.address, p.address));
    return hit.length === 1 ? hit[0].id : live.length ? null : 'new';
  }

  // jf: the job file object; customerId: number or 'new'; propertyChoice: number | 'new' | 'none'
  // jf.progress records each step (repair register 05): before any create, the intent is stored; if the reply is lost, the
  // next try looks for the record that create may have made before making another. One match is adopted, none is made
  // again, several are held for review. A draft that was sent, deleted or is gone is never replaced without a new revision.
  // onProgress(progress) is awaited after each step so the app keeps it on the tablet.
  async function upload(jf, customerId, propertyChoice, log, onProgress) {
    const e = jf.estimate, c = jf.customer, P = jf.progress = jf.progress || {}; let est = null, propertyId = typeof propertyChoice === 'number' ? propertyChoice : null;
    const hold = (message, code, extra) => Object.assign({ ok: false, hold: true, message, code }, extra || {});
    const text = h => String(h == null ? '' : h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
    const cents = v => Math.round(+v * 100);
    // a checkpoint that must reach the tablet before going on: if it cannot be saved, nothing more is created
    const save = async () => { if (!onProgress) return; if ((await onProgress(P)) === false) throw Object.assign(new Error('The tablet could not save the send progress, so nothing more was created. Free some space or keep the app open, then try again.'), { code: 'checkpoint' }); };
    // one create whose reply can be lost (retest 120, item 1). Before the create, its reference is saved; the record carries
    // that reference in Homeworks. Afterwards the new id and the cleared marker are saved in ONE write. A retry with an
    // unknown outcome looks for the reference: one match is adopted; none or several hold the send until resolved (the
    // estimator checks Homeworks and confirms it is not there, which sets absentOk). Nothing is ever created on a guess.
    async function step(name, field, find, make) {
      if (P.pending && P.pending.step === name) {
        const hits = await find(P.pending.op);
        if (hits.length === 1) { P[field] = hits[0]; P.pending = null; await save(); log(`Found the ${name} the earlier try made`); return hits[0]; }
        if (hits.length > 1) throw Object.assign(new Error(`Homeworks has ${hits.length} ${name}s from the earlier try. Delete the extra one in Homeworks, then try again.`), { code: 'ambiguous', step: name });
        if (!P.pending.absentOk) throw Object.assign(new Error(`The earlier try may have created the ${name}, but Homeworks does not show it yet. Wait a minute and tap Check again. If you have checked Homeworks and it is not there, tap "Not in Homeworks: create it".`), { code: 'unresolved', step: name });
      }
      const op = 'atl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      P.pending = { step: name, op, at: Date.now() }; await save();
      const out = await make('ATLAS ref ' + op);
      P[field] = out; P.pending = null; await save();
      return out;
    }
    // Check the selected destination before any create, including lost-reply retries.
    const dest=P.destination;
    if (dest && !((customerId===dest.customerId || customerId===P.customerId) &&
                  (propertyChoice===dest.propertyChoice || propertyChoice===P.propertyId)))
      return hold('Use the original customer and property to resume this transfer.', 'target');
    if (!dest && (P.draft || P.pending?.step==='draft'))
      return hold('This transfer started on an older version. Check the draft in Homeworks before starting a new revision.', 'closed', {draft:P.draft});
    if (!dest) P.destination={customerId,propertyChoice};
    try {
      if (customerId === 'new') {
        if (P.customerId) { customerId = P.customerId; log('Using the customer made on the earlier try'); }
        else {
          customerId = await step('customer', 'customerId',
            async op => ((await gql('query RC($op: String!) { customers(take: 5, where: { isDeleted: false, description: { contains: $op } }) { id } }', { op: 'ATLAS ref ' + op })).customers || []).map(x => x.id),
            async ref => { log('Creating customer…'); return (await gql('mutation C($i: CustomerInput!) { createCustomer(input: $i) { id fullName } }', { i: { fullName: c.fullName, email: c.email || undefined, phone: c.phone || undefined, address: c.address && c.address.street1 ? c.address : undefined, description: 'Created by the ATLAS estimator (' + ref + ')' } })).createCustomer.id; });
          log('Customer ready');
        }
      }
      if (propertyChoice === 'new') {
        if (P.propertyId) propertyId = P.propertyId;
        else {
          propertyId = await step('property', 'propertyId',
            async op => ((await gql(`query RP { properties(take: 200, where: { customerId: { equals: ${Number(customerId)} } }) { id notes deletedStatus } }`)).properties || []).filter(x => propLive(x) && String(x.notes || '').includes('ATLAS ref ' + op)).map(x => x.id),
            async ref => { log('Adding property…'); return (await gql('mutation P($i: PropertyInput!) { createProperty(input: $i) { id name } }', { i: { customerId, name: [c.address.street1, c.address.street2].filter(Boolean).join(' '), address: c.address, notes: ref } })).createProperty.id; });
          log('Property ready');
        }
      }
      if (P.draft) {
        est = P.draft;
        log(`Checking draft #${est.number} from the earlier try`);
      } else {
        est = await step('draft', 'draft',
          async op => ((await gql(`query RE($op: String!) { estimates(take: 5, where: { customerId: { equals: ${Number(customerId)} }, internalNotes: { contains: $op }, isDeleted: false }) { id number status isSent } }`, { op: 'ATLAS ref ' + op })).estimates || []).map(x => ({ id: x.id, number: x.number })),
          async ref => { log('Creating estimate…'); const r = (await gql('mutation E($i: CreateEstimateInput) { createEstimate(input: $i) { id number } }', { i: { customerId, title: e.title, notes: e.notes, terms: e.terms, internalNotes: [e.internalNotes, ref].filter(Boolean).join('\n\n'), tags: 'Estimator app' } })).createEstimate; return { id: r.id, number: r.number }; });
        log('Draft estimate #' + est.number + ' ready');
      }
      // the words for each line: the service card as it is in Homeworks now (current banner) with this job's "Your estimate",
      // unless the card's wording changed since the estimate was priced: then the estimate keeps the wording the client saw
      const ids = [...new Set(e.lines.map(l => l.itemId).filter(Boolean).map(Number))]; let cards = {};
      if (ids.length) try { (await gql(`query I { items(take: ${ids.length}, where: { id: { in: [${ids.join(',')}] } }) { id name description } }`)).items.forEach(it => { cards[it.id] = it; }); }
      catch (err) { log('Could not read the service cards; using the copies in the app.'); }
      const words = h => text(String(h || '').replace(/<h3>\s*Your estimate\s*<\/h3>[\s\S]*$/i, '').replace(/<h3>\s*(?:What you get|Service scope)\s*<\/h3>/gi, '<h3>Service scope</h3>')).toLowerCase(), changed = [];
      const descs = e.lines.map(l => {
        const cd = cards[Number(l.itemId)], own = l.description || '';
        if (l.local || !cd || l.est == null || !cd.description) return own;
        const mine = own.endsWith(l.est) ? own.slice(0, own.length - l.est.length) : own;
        if (words(cd.description) !== words(mine)) { changed.push(l.name); return own; }
        return cd.description.replace(/<h3>\s*Your estimate\s*<\/h3>[\s\S]*$/i, '').trim() + l.est;
      });
      // The same pre-write check applies to a saved ID and a draft recovered by
      // reference. Never interpret a missing draft or missing lines as an empty draft.
      const read = async () => {
        const d=(await gql(`query Q { estimates(take: 1, where: { id: { equals: ${est.id} } }) { id status isSent isArchived isDeleted customerId lineItems { id sortOrder isIncluded name price quantity budgetedHours description itemId propertyId taxPercent1 } } }`)).estimates?.[0];
        if (!d || d.id!==est.id || d.isDeleted!==false || d.isSent!==false || d.isArchived!==false || d.status!=='DRAFT')
          throw Object.assign(Error(`Draft #${est.number} is missing, closed or unavailable. Check Homeworks before starting a new revision.`),{code:'closed'});
        if (d.customerId!==customerId || !Array.isArray(d.lineItems) || d.lineItems.some(it=>it.propertyId===undefined || (it.propertyId||null)!==(propertyId||null)))
          throw Object.assign(Error(`Check the customer, property and lines of draft #${est.number} in Homeworks before continuing.`),{code:'conflict'});
        return d.lineItems;
      };
      // lines: only the ones not there yet, by position, so a retry never doubles a line
      let items = await read();
      const pos = new Map(items.map(x => [x.sortOrder, x]));
      if (items.length > e.lines.length || pos.size !== items.length || items.some(x => !(x.sortOrder >= 1 && x.sortOrder <= e.lines.length)))
        return hold(`Draft #${est.number} has lines this estimate did not send (extra or repeated). Delete it in Homeworks, then start a new revision.`, 'conflict', { partial: est });
      const todo = e.lines.map((l, i) => i).filter(i => !pos.has(i + 1));
      if (items.length && todo.length) log(`${items.length} of ${e.lines.length} lines are already on the draft; adding the other ${todo.length}`);
      for (let k = 0; k < todo.length; k += 8) {
        const vars = {}, defs = [], body = [];
        todo.slice(k, k + 8).forEach(i => {
          const l = e.lines[i], input = { name: l.name, description: descs[i], price: +l.price, quantity: +(l.quantity || 1), taxPercent1: +(l.taxPercent1 ?? 5), budgetedHours: +(l.budgetedHours || 0), sortOrder: i + 1 };
          if (l.itemId) input.itemId = l.itemId; if (propertyId) input.propertyId = propertyId;
          vars['i' + i] = input; defs.push(`$i${i}: EstimateLineItemInput`); body.push(`l${i}: createEstimateLineItem(estimateId: ${est.id}, input: $i${i}) { id }`);
        });
        await gql(`mutation L(${defs.join(', ')}) { ${body.join(' ')} }`, vars);
        log(`Lines added: ${Math.min(k + 8, todo.length)} of ${todo.length}`);
      }
      if (changed.length) log(`${changed.length} service card${changed.length === 1 ? '' : 's'} changed in Homeworks since these prices were built (${changed.join('; ')}): kept the estimate's own wording. Check the card.`, true);
      if (todo.length) items = await read();
      const offs = e.lines.map((l, i) => ({ l, i })).filter(x => !x.l.include).map(x => items.find(it => it.sortOrder === x.i + 1)).filter(it => it && it.isIncluded !== false);
      for (let k = 0; k < offs.length; k += 10) await gql(`mutation T { ${offs.slice(k, k + 10).map((it, j) => `t${j}: toggleEstimateLineItem(estimateId: ${est.id}, lineItemId: ${it.id}, include: false) { id }`).join(' ')} }`);
      if (offs.length) { log(offs.length + ' option lines switched off'); items = await read(); }
      // verification (repair register 06): every line, every field, the customer, property, words, terms and the totals.
      // A field Homeworks does not return counts as a failure, never as a pass.
      const problems = [], need = (v, what) => { if (v == null) { problems.push(`${what}: not returned by Homeworks`); return false; } return true; };
      if (items.length !== e.lines.length) problems.push(`Homeworks shows ${items.length} lines, the estimate has ${e.lines.length}`);
      e.lines.forEach((l, i) => {
        const it = items.find(x => x.sortOrder === i + 1), w = `Line ${i + 1} (${l.name})`;
        if (!it) { problems.push(`${w} is missing`); return; }
        if (need(it.isIncluded, w + ' on/off') && !!it.isIncluded !== !!l.include) problems.push(`${w} is switched ${it.isIncluded ? 'on' : 'off'}, should be ${l.include ? 'on' : 'off'}`);
        if (need(it.name, w + ' name') && it.name !== l.name) problems.push(`${w} is named "${it.name}"`);
        if (need(it.price, w + ' price') && cents(it.price) !== cents(l.price)) problems.push(`${w} price ${it.price}, sent ${l.price}`);
        if (need(it.quantity, w + ' quantity') && Math.abs(+it.quantity - +(l.quantity || 1)) > 1e-6) problems.push(`${w} quantity ${it.quantity}`);
        if (need(it.budgetedHours, w + ' hours') && Math.abs(+it.budgetedHours - +(l.budgetedHours || 0)) > 0.005) problems.push(`${w} hours ${it.budgetedHours}, sent ${l.budgetedHours}`);
        if (need(it.taxPercent1, w + ' tax rate') && Math.abs(+it.taxPercent1 - +(l.taxPercent1 ?? 5)) > 1e-6) problems.push(`${w} tax rate ${it.taxPercent1}%`);
        if (need(it.description, w + ' description') && text(it.description) !== text(descs[i])) problems.push(`${w} description differs from what was sent`);
        if ((it.itemId == null ? null : +it.itemId) !== (l.itemId ? +l.itemId : null)) problems.push(`${w} is linked to catalogue item ${it.itemId == null ? 'none' : it.itemId}, sent ${l.itemId || 'none'}`);
        if ((it.propertyId == null ? null : +it.propertyId) !== (propertyId ? +propertyId : null)) problems.push(`${w} is on property ${it.propertyId == null ? 'none' : it.propertyId}, should be ${propertyId || 'none'}`);
      });
      const fin = (await gql(`query Q { estimates(take: 1, where: { id: { equals: ${est.id} } }) { id number status isSent customerId title terms subtotal tax total } }`)).estimates[0] || {};
      if (need(fin.customerId, 'Customer') && +fin.customerId !== +customerId) problems.push(`The draft belongs to customer ${fin.customerId}, should be ${customerId}`);
      if (need(fin.status, 'Draft status') && (fin.status !== 'DRAFT' || fin.isSent)) problems.push('The estimate is no longer a draft (' + fin.status + ')');
      if (need(fin.title, 'Title') && fin.title !== e.title) problems.push('The title differs from what was sent');
      if (need(fin.terms, 'Terms') && text(fin.terms) !== text(e.terms)) problems.push('The terms differ from what was sent');
      need(fin.number, 'Estimate number');
      // Homeworks keeps the estimate's GST unrounded (5% of $838.50 is stored as 41.925) and rounds the total half up
      // ($880.43): the check follows the same rule, and the total must equal the app's total to the cent
      const inc = e.lines.filter(l => l.include), wantC = inc.reduce((a, l) => a + Math.round(+l.price * 100 * +(l.quantity || 1)), 0);
      const taxX = inc.reduce((a, l) => a + Math.round(+l.price * 100 * +(l.quantity || 1)) * +(l.taxPercent1 ?? 5) / 100, 0) / 100, totC = Math.round(wantC + taxX * 100 + 1e-7);
      const appC = e.totals.list != null ? cents(e.totals.list) : e.totals.pre != null ? cents(e.totals.pre) : wantC;
      if (appC !== wantC) problems.push(`The switched-on lines add up to ${(wantC / 100).toFixed(2)}, the app's total is ${(appC / 100).toFixed(2)}`);
      if (need(fin.subtotal, 'Subtotal') && cents(fin.subtotal) !== wantC) problems.push(`Subtotal ${(+fin.subtotal).toFixed(2)} in Homeworks, ${(wantC / 100).toFixed(2)} sent`);
      if (need(fin.tax, 'GST') && Math.abs(+fin.tax - taxX) > 0.0006) problems.push(`GST ${(+fin.tax).toFixed(3)} in Homeworks, ${taxX.toFixed(3)} expected`);
      if (need(fin.total, 'Total') && cents(fin.total) !== totC) problems.push(`Total ${(+fin.total).toFixed(2)} in Homeworks, ${(totC / 100).toFixed(2)} expected`);
      if (e.totals.total != null && cents(e.totals.total) !== totC) problems.push(`Total ${(totC / 100).toFixed(2)} in Homeworks, ${(+e.totals.total).toFixed(2)} in the app`);
      const taxC = totC - wantC;
      problems.forEach(x => log(x, true));
      const number = fin.number != null ? fin.number : est.number;
      return { ok: true, created: true, verified: !problems.length, match: !problems.length, problems, id: est.id, number, subtotal: fin.subtotal == null ? null : +fin.subtotal, tax: fin.tax == null ? null : +fin.tax, total: fin.total == null ? null : +fin.total, want: wantC / 100, wantTax: taxC / 100, customerId, propertyId };
    } catch (err) {
      if (err.code==='closed' || err.code==='conflict') return hold(err.message,err.code,{draft:est});
      return ['ambiguous', 'unresolved', 'checkpoint'].includes(err.code) ? hold(err.message, err.code, { partial: est, step: err.step }) : { ok: false, partial: est, message: err.message, code: err.code }; }
  }

  // ---------- draft cleanup ----------
  // drafts the app made carry internal notes that start with "Pricing confidence"; templates and anything sent are never offered
  async function listDrafts(knownIds) {
    const F = 'id number title createdAt updatedAt subtotal isSent customer { fullName }';
    const all = (await gql(`query D { estimates(take: 1000, orderBy: { createdAt: desc }, where: { isDeleted: false, status: { equals: DRAFT } }) { ${F} } }`)).estimates || [];
    const mine = new Set(((await gql('query M { estimates(take: 1000, where: { isDeleted: false, status: { equals: DRAFT }, internalNotes: { contains: "Pricing confidence" } }) { id } }')).estimates || []).map(x => x.id));
    (knownIds || []).forEach(id => mine.add(id));
    return all.filter(e => !e.isSent && !/#TEMPLATE#/i.test((e.customer && e.customer.fullName) || '')).map(e => Object.assign(e, { app: mine.has(e.id), age: Math.floor((Date.now() - new Date(e.createdAt).getTime()) / 86400000) }));
  }
  async function deleteDrafts(ids) {
    // re-check each one is still an unsent draft right before deleting
    const cur = (await gql(`query C { estimates(take: ${ids.length}, where: { id: { in: [${ids.map(Number).join(',')}] } }) { id status isSent isDeleted customer { fullName } } }`)).estimates || [];
    const ok = cur.filter(e => e.status === 'DRAFT' && !e.isSent && !e.isDeleted && !/#TEMPLATE#/i.test((e.customer && e.customer.fullName) || '')).map(e => e.id);
    if (!ok.length) return [];
    const r = await gql(`mutation X { deleteEstimates(estimateIds: [${ok.join(',')}]) { id } }`);
    return (r.deleteEstimates || []).map(x => x.id);
  }
  async function restoreDrafts(ids) {
    for (let k = 0; k < ids.length; k += 10) await gql(`mutation R { ${ids.slice(k, k + 10).map((id, j) => `r${j}: restoreEstimate(estimateId: ${Number(id)}) { id }`).join(' ')} }`);
    return ids.length;
  }

  // full customer list for on-tablet matching (same shape the Send page saves)
  async function customerList() {
    const d = await gql('query All { customers(take: 20000, where: { isDeleted: false }) { id fullName email phone cell status address { street1 street2 city zip } properties { id name deletedStatus address { street1 street2 city zip } } } }');
    return (d.customers || []).map(c => ({ id: c.id, n: c.fullName, e: c.email || '', ph: c.phone || c.cell || '', s: c.status || 'ACTIVE', a: c.address && c.address.street1 || '', a2: c.address && c.address.street2 || '', c: c.address && c.address.city || '', z: c.address && c.address.zip || '',
      p: (c.properties || []).filter(propLive).map(q => ({ id: q.id, n: q.name, a: q.address && q.address.street1 || '', a2: q.address && q.address.street2 || '', c: q.address && q.address.city || '', z: q.address && q.address.zip || '' })) }));
  }
  const api = { RELAY, API, normRelay, checkRelay, connect, handleCallback, gql, status, disconnect, findCustomers, customerList, score, autoPick, pickProperty, propLive, normAddr, sameTown, upload, listDrafts, deleteDrafts, restoreDrafts, REDIR, ISS, GQL, HWError };
  root.OCHW = api;
})(self);
