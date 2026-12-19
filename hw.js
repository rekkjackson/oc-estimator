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
    const withAddr = OR.slice(); if (q == null && c.address && c.address.street1) { const n = c.address.street1.match(/^\s*(\d+)\s+(\S+)/); if (n) withAddr.push({ address: { street1: { contains: n[1] + ' ' + n[2] } } }); }
    if (!withAddr.length) return [];
    try { return (await gql(`query Find($w: CustomerFilter) { customers(take: 12, where: $w) { ${CF} } }`, { w: { isDeleted: false, OR: withAddr } })).customers || []; }
    catch (e) { if (e.code === 'graphql' && /address/.test(e.message) && OR.length) return (await gql(`query Find($w: CustomerFilter) { customers(take: 12, where: $w) { ${CF} } }`, { w: { isDeleted: false, OR } })).customers || []; throw e; }
  }
  // a full street address, unit included, in one comparable form: "100 Sample Rd., Unit B" = "100 sample rd b"
  const normAddr = a => String([a && a.street1, a && a.street2].filter(Boolean).join(' ')).toLowerCase().replace(/[.,#\-/]/g, ' ').replace(/\b(unit|suite|ste|apt|apartment|no)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const digits = v => String(v || '').replace(/\D/g, '').slice(-10);
  // match strength: id, email, phone, name, the full address with its unit. A customer who is not active never wins on its own.
  function score(c, m) {
    let s = 0;
    if (c.homeworksId && m.id === c.homeworksId) s += 10;
    if (c.email && m.email && m.email.toLowerCase() === c.email.toLowerCase()) s += 3;
    const ph = digits(c.phone || c.cell); if (ph.length === 10 && [m.phone, m.cell].some(x => digits(x) === ph)) s += 3;
    if (c.fullName && m.fullName && m.fullName.toLowerCase() === c.fullName.toLowerCase()) s += 2;
    const want = normAddr(c.address);
    if (want && (normAddr(m.address) === want || (m.properties || []).some(p => normAddr(p.address) === want))) s += 2;
    if (m.status && m.status !== 'ACTIVE') s -= 5;
    return s;
  }
  // the property for this estimate: the one already linked, else the single property whose full address (unit included)
  // matches; null when the estimator has to choose (audit 04: unit B was matched to unit A on the first ten characters)
  // Homeworks marks a property's state in deletedStatus (Property has no status field)
  const propLive = p => (p.deletedStatus || p.status || 'ACTIVE') === 'ACTIVE';
  function pickProperty(c, props) {
    const live = (props || []).filter(propLive);
    if (c.propertyId && live.some(p => p.id === c.propertyId)) return c.propertyId;
    const want = normAddr(c.address); if (!want) return live.length ? null : 'none';
    const hit = live.filter(p => normAddr(p.address) === want);
    return hit.length === 1 ? hit[0].id : live.length ? null : 'new';
  }
  // jf: the job file object; customerId: number or 'new'; propertyChoice: number | 'new' | 'none'
  // jf.progress carries what an earlier, interrupted try already made (customer, property, draft), so trying again finishes
  // that draft instead of making a second one (audit 04). onProgress(progress) is called after each step so the app can keep it.
  async function upload(jf, customerId, propertyChoice, log, onProgress) {
    const e = jf.estimate, c = jf.customer, P = jf.progress = jf.progress || {}; let est = null, propertyId = typeof propertyChoice === 'number' ? propertyChoice : null;
    const note = async () => { if (onProgress) await onProgress(P); };
    try {
      if (customerId === 'new') {
        if (P.customerId) { customerId = P.customerId; log('Using the customer made on the earlier try'); }
        else {
          log('Creating customer…');
          const r = await gql('mutation C($i: CustomerInput!) { createCustomer(input: $i) { id fullName } }', { i: { fullName: c.fullName, email: c.email || undefined, phone: c.phone || undefined, address: c.address && c.address.street1 ? c.address : undefined } });
          customerId = P.customerId = r.createCustomer.id; await note(); log('Customer created: ' + r.createCustomer.fullName);
        }
      }
      if (propertyChoice === 'new') {
        if (P.propertyId) propertyId = P.propertyId;
        else {
          log('Adding property…');
          const r = await gql('mutation P($i: PropertyInput!) { createProperty(input: $i) { id name } }', { i: { customerId, name: c.address.street1, address: c.address } });
          propertyId = P.propertyId = r.createProperty.id; await note(); log('Property added: ' + r.createProperty.name);
        }
      }
      // an earlier try made a draft: read it back before writing anything
      let have = null;
      if (P.draft) {
        const ex = ((await gql(`query Q { estimates(take: 1, where: { id: { equals: ${Number(P.draft.id)} } }) { id number status isSent isDeleted lineItems { id sortOrder isIncluded } } }`)).estimates || [])[0];
        if (!ex || ex.isDeleted || ex.isSent || (ex.status && ex.status !== 'DRAFT')) { log(`Draft #${P.draft.number} from the earlier try is gone or was sent: making a new draft.`, true); P.draft = null; await note(); }
        else {
          est = { id: P.draft.id, number: ex.number != null ? ex.number : P.draft.number }; have = ex.lineItems || [];
          log(`Found draft #${est.number} from the earlier try (${have.length} of ${e.lines.length} lines)`);
          if (have.length && have.length !== e.lines.length) return { ok: false, partial: est, message: `Draft #${est.number} from the earlier try has ${have.length} of ${e.lines.length} lines. Delete it in Homeworks (or with Clean up drafts), then send again.`, code: 'partial' };
        }
      }
      if (!est) {
        log('Creating estimate…');
        est = (await gql('mutation E($i: CreateEstimateInput) { createEstimate(input: $i) { id number } }', { i: { customerId, title: e.title, notes: e.notes, terms: e.terms, internalNotes: e.internalNotes, tags: 'Estimator app' } })).createEstimate;
        P.draft = { id: est.id, number: est.number }; await note();
        log('Draft estimate #' + est.number + ' created');
      }
      if (!have || !have.length) {
        // each service card as it is in Homeworks now (current banner), with this job's "Your estimate" filled in, unless the
        // card's wording changed since the estimate was priced: then the estimate keeps the wording the client was shown (audit 04)
        const ids = [...new Set(e.lines.map(l => l.itemId).filter(Boolean).map(Number))]; let cards = {};
        if (ids.length) try { (await gql(`query I { items(take: ${ids.length}, where: { id: { in: [${ids.join(',')}] } }) { id name description } }`)).items.forEach(it => { cards[it.id] = it; }); }
        catch (err) { log('Could not read the service cards; using the copies in the app.'); }
        const words = h => String(h || '').replace(/<h3>\s*Your estimate\s*<\/h3>[\s\S]*$/i, '').replace(/<[^>]+>/g, ' ').replace(/&[#a-z0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        const changed = [];
        const descOf = l => {
          const cd = cards[Number(l.itemId)], own = l.description || '';
          if (l.local || !cd || l.est == null || !cd.description) return own;
          const mine = own.endsWith(l.est) ? own.slice(0, own.length - l.est.length) : own;
          if (words(cd.description) !== words(mine)) { changed.push(l.name); return own; }
          return cd.description.replace(/<h3>\s*Your estimate\s*<\/h3>[\s\S]*$/i, '').trim() + l.est;
        };
        for (let k = 0; k < e.lines.length; k += 8) {
          const vars = {}, defs = [], body = [];
          e.lines.slice(k, k + 8).forEach((l, j) => {
            const i = k + j, input = { name: l.name, description: descOf(l), price: +l.price, quantity: +(l.quantity || 1), taxPercent1: +(l.taxPercent1 ?? 5), budgetedHours: +(l.budgetedHours || 0), sortOrder: i + 1 };
            if (l.itemId) input.itemId = l.itemId; if (propertyId) input.propertyId = propertyId;
            vars['i' + i] = input; defs.push(`$i${i}: EstimateLineItemInput`); body.push(`l${i}: createEstimateLineItem(estimateId: ${est.id}, input: $i${i}) { id }`);
          });
          await gql(`mutation L(${defs.join(', ')}) { ${body.join(' ')} }`, vars);
          log(`Lines ${k + 1}–${Math.min(k + 8, e.lines.length)} of ${e.lines.length} added`);
        }
        if (changed.length) log(`${changed.length} service card${changed.length === 1 ? '' : 's'} changed in Homeworks since these prices were built (${changed.join('; ')}): kept the estimate's own wording. Check the card.`, true);
      } else log('Lines already on the draft');
      const read = async () => ((await gql(`query Q { estimates(take: 1, where: { id: { equals: ${est.id} } }) { id lineItems { id sortOrder isIncluded name price quantity budgetedHours } } }`)).estimates[0] || {}).lineItems || [];
      let items = await read();
      const offs = e.lines.map((l, i) => ({ l, i })).filter(x => !x.l.include).map(x => items.find(it => it.sortOrder === x.i + 1)).filter(it => it && it.isIncluded);
      for (let k = 0; k < offs.length; k += 10) await gql(`mutation T { ${offs.slice(k, k + 10).map((it, j) => `t${j}: toggleEstimateLineItem(estimateId: ${est.id}, lineItemId: ${it.id}, include: false) { id }`).join(' ')} }`);
      if (offs.length) { log(offs.length + ' option lines switched off'); items = await read(); }
      // read-back: every line in order, switched on or off as sent, at the price, quantity and hours sent; then the totals to the cent
      const problems = [], cents = v => Math.round(+v * 100);
      if (items.length !== e.lines.length) problems.push(`Homeworks shows ${items.length} lines, the estimate has ${e.lines.length}`);
      e.lines.forEach((l, i) => {
        const it = items.find(x => x.sortOrder === i + 1); if (!it) { if (items.length) problems.push(`Line ${i + 1} (${l.name}) is missing`); return; }
        if (it.isIncluded != null && !!it.isIncluded !== !!l.include) problems.push(`Line ${i + 1} (${l.name}) is switched ${it.isIncluded ? 'on' : 'off'}, should be ${l.include ? 'on' : 'off'}`);
        if (it.price != null && cents(it.price) !== cents(l.price)) problems.push(`Line ${i + 1} (${l.name}) price ${it.price}, sent ${l.price}`);
        if (it.quantity != null && Math.abs(+it.quantity - +(l.quantity || 1)) > 1e-6) problems.push(`Line ${i + 1} (${l.name}) quantity ${it.quantity}`);
        if (it.budgetedHours != null && Math.abs(+it.budgetedHours - +(l.budgetedHours || 0)) > 0.005) problems.push(`Line ${i + 1} (${l.name}) hours ${it.budgetedHours}, sent ${l.budgetedHours}`);
        if (it.name != null && it.name !== l.name) problems.push(`Line ${i + 1} is named "${it.name}", sent "${l.name}"`);
      });
      const fin = (await gql(`query Q { estimates(take: 1, where: { id: { equals: ${est.id} } }) { id number status subtotal tax total } }`)).estimates[0];
      const inc = e.lines.filter(l => l.include);
      const want = e.totals.list != null ? +e.totals.list : e.totals.pre != null ? +e.totals.pre : inc.reduce((a, l) => a + +l.price * +(l.quantity || 1), 0);
      const wantTax = e.totals.gst != null ? +e.totals.gst : Math.round(inc.reduce((a, l) => a + +l.price * +(l.quantity || 1) * +(l.taxPercent1 ?? 5), 0)) / 100;
      const slack = inc.length; // Homeworks may round the tax line by line: at most half a cent a line
      if (cents(fin.subtotal) !== cents(want)) problems.push(`Subtotal ${(+fin.subtotal).toFixed(2)} in Homeworks, ${want.toFixed(2)} in the app`);
      if (Math.abs(cents(fin.tax) - cents(wantTax)) > slack) problems.push(`GST ${(+fin.tax).toFixed(2)} in Homeworks, ${wantTax.toFixed(2)} in the app`);
      if (Math.abs(cents(fin.total) - cents(want + wantTax)) > slack || Math.abs(cents(fin.total) - cents(fin.subtotal) - cents(fin.tax)) > 1) problems.push(`Total ${(+fin.total).toFixed(2)} in Homeworks, ${(want + wantTax).toFixed(2)} in the app`);
      if (fin.status && fin.status !== 'DRAFT') problems.push('The estimate is no longer a draft (' + fin.status + ')');
      problems.forEach(x => log(x, true));
      return { ok: true, id: est.id, number: fin.number != null ? fin.number : est.number, subtotal: +fin.subtotal, tax: +fin.tax, total: +fin.total, match: !problems.length, problems, want };
    } catch (err) { return { ok: false, partial: est, message: err.message, code: err.code }; }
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
    const d = await gql('query All { customers(take: 20000, where: { isDeleted: false }) { id fullName email phone cell address { street1 city zip } properties { id name address { street1 city zip } } } }');
    return (d.customers || []).map(c => ({ id: c.id, n: c.fullName, e: c.email || '', ph: c.phone || c.cell || '', a: c.address && c.address.street1 || '', c: c.address && c.address.city || '', z: c.address && c.address.zip || '',
      p: (c.properties || []).map(q => ({ id: q.id, n: q.name, a: q.address && q.address.street1 || '', c: q.address && q.address.city || '', z: q.address && q.address.zip || '' })) }));
  }
  const api = { RELAY, API, normRelay, checkRelay, connect, handleCallback, gql, status, disconnect, findCustomers, customerList, score, pickProperty, propLive, normAddr, upload, listDrafts, deleteDrafts, restoreDrafts, REDIR, ISS, GQL, HWError };
  root.OCHW = api;
})(self);
