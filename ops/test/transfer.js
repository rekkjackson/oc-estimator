#!/usr/bin/env node
/* Homeworks transfer checks (no passcode, no network): the upload in hw.js run against a stand-in Homeworks that keeps
   customers, properties, drafts and lines, switches lines off when asked, rounds GST line by line as Homeworks does, and
   can lose a reply after doing the work. From the December 2026 field audit (04) and repair register (03, 05, 06):
   - a clean send is verified line by line and to the cent, for 1 to 41 lines
   - a changed property, customer, wording, terms, price, a cent off, a missing line, any field not returned: never "verified"
   - a lost reply at any creation step, or a double send, never makes a second customer, property, draft or line
   - a draft that was sent, deleted or is gone is never replaced without a new revision
   - a service card whose wording changed in Homeworks does not replace the wording the client was shown
   - customer and property matching: active only, full address with unit, same town, no silent picks
   - every field asked for exists in the live schema
   node ops/test/transfer.js   (exit 1 on any failure) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const hw = fs.readFileSync(path.join(__dirname, '../../hw.js'), 'utf8');
const fragment = hw.slice(hw.indexOf('async function upload('), hw.indexOf('// ---------- draft cleanup'));
const OCHW = (() => { const ctx = { self: {} }; vm.createContext(ctx); vm.runInContext(hw, ctx); return ctx.self.OCHW; })();
let fails = 0, n = 0;
const check = (name, ok, detail) => { n++; if (!ok) { fails++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 600)); } };

const fileOf = (count = 5) => {
  const lines = Array.from({ length: count }, (_, i) => {
    const est = i === 0 ? '<h3>Your estimate</h3><p>Stack on site. Hauling is optional.</p>' : `<h3>Your estimate</h3><p>Area ${i}.</p>`;
    return { itemId: 100 + (i % 7), name: i === 0 ? 'Clear rear only' : 'Option ' + i, price: i === 0 ? 400 : 39.5 + i, quantity: 1, taxPercent1: 5, budgetedHours: i === 0 ? 5 : 1, include: i === 0, description: '<p>Approved wording</p>' + est, est };
  });
  return { customer: { fullName: 'Test Client', email: 't@example.ca', address: { street1: '100 Sample Road Unit B', city: 'Parksville' } },
    estimate: { title: 'Transfer check', notes: 'Notes', terms: 'Estimate valid 30 days.', internalNotes: 'x', totals: { pre: 400 }, lines } };
};
const CATALOG = [{ id: 100, name: 'Generic clearing', description: '<p>All brush hauled away</p>' }];

// fault: a way the stand-in misbehaves. lose: operations whose work is done but whose reply is lost (once each).
function server(fault, lose, blind) {
  // blind: lookups (RC, RP, RE) that answer an empty list once, as Homeworks may right after a write
  const S = { customers: [], properties: [], drafts: {}, next: 1, created: { customer: 0, property: 0, draft: 0, line: 0 }, lose: new Set(lose || []), blind: new Set(blind || []) };
  const blindOnce = q => { if (S.blind.has(q)) { S.blind.delete(q); return true; } return false; };
  const lost = op => { if (S.lose.has(op)) { S.lose.delete(op); throw Object.assign(new Error('Network dropped'), { code: 'offline' }); } };
  const now = () => new Date().toISOString();
  const est = id => S.drafts[id];
  S.gql = async (doc, v) => {
    const num = re => +((doc.match(re) || [])[1] || 0);
    if (doc.startsWith('query RC')) return { customers: blindOnce('RC') ? [] : S.customers.filter(c => String(c.description || '').includes(v.op)) };
    if (doc.startsWith('mutation C(')) { const c = { id: 5000 + S.next++, fullName: v.i.fullName, email: v.i.email, description: v.i.description, createdAt: now() }; S.customers.push(c); S.created.customer++; lost('customer'); return { createCustomer: c }; }
    if (doc.startsWith('query RP')) { const cid = num(/customerId: \{ equals: (\d+)/); return { properties: blindOnce('RP') ? [] : S.properties.filter(p => p.customerId === cid) }; }
    if (doc.startsWith('mutation P(')) { const p = { id: 7000 + S.next++, customerId: v.i.customerId, street1: v.i.address.street1, street2: v.i.address.street2, notes: v.i.notes, createdAt: now(), deletedStatus: 'ACTIVE' }; S.properties.push(p); S.created.property++; lost('property'); return { createProperty: { id: p.id, name: p.street1 } }; }
    if (doc.startsWith('query RE')) { const cid = num(/customerId: \{ equals: (\d+)/); return { estimates: blindOnce('RE') ? [] : Object.values(S.drafts).filter(d => d.customerId === cid && !d.isDeleted && String(d.internalNotes || '').includes(v.op)).map(d => ({ id: d.id, number: d.number, status: d.status, isSent: d.isSent })) }; }
    if (doc.startsWith('mutation E(')) { const d = { id: S.next++, number: 900 + S.created.draft, customerId: v.i.customerId, title: v.i.title, internalNotes: v.i.internalNotes, terms: fault === 'terms' ? 'Changed terms' : v.i.terms, tags: v.i.tags, status: 'DRAFT', isSent: false, isDeleted: false, createdAt: now(), lines: [] }; S.created.draft++; S.drafts[d.id] = d; lost('draft'); return { createEstimate: { id: d.id, number: d.number } }; }
    if (doc.startsWith('query I ')) return { items: CATALOG };
    if (doc.startsWith('mutation L(')) {
      const id = num(/estimateId: (\d+)/);
      Object.values(v).forEach(x => { est(id).lines.push(Object.assign({ id: 30000 + S.next++, isIncluded: true }, x, fault === 'property' ? { propertyId: 999 } : {}, fault === 'scope' && x.sortOrder === 1 ? { description: '<p>Everything hauled away</p>' } : {})); S.created.line++; });
      lost('lines'); return {};
    }
    if (doc.startsWith('mutation T ')) { const id = num(/estimateId: (\d+)/); [...doc.matchAll(/lineItemId: (\d+), include: false/g)].forEach(m => { const l = est(id).lines.find(x => x.id === +m[1]); if (l && fault !== 'stuck') l.isIncluded = false; }); lost('toggle'); return {}; }
    if (doc.startsWith('query Q') && doc.includes('lineItems')) {
      const id = num(/equals: (\d+)/), d = est(id); if (!d || d.gone) return { estimates: [] };
      let ls = d.lines.map(l => ({ id: l.id, sortOrder: l.sortOrder, isIncluded: l.isIncluded, name: l.name, price: String(l.price), quantity: String(l.quantity), budgetedHours: String(l.budgetedHours), description: l.description, itemId: l.itemId ?? null, propertyId: l.propertyId ?? null, taxPercent1: String(l.taxPercent1) }));
      if (fault === 'missing') ls = ls.slice(0, ls.length - 1);
      if (fault && fault.startsWith('null:')) { const k = fault.slice(5); ls = ls.map(l => Object.assign({}, l, { [k]: null })); }
      return { estimates: [{ id, number: d.number, status: d.status, isSent: d.isSent, isDeleted: d.isDeleted, isArchived: d.isArchived ?? false, customerId: d.customerId, lineItems: ls }] };
    }
    if (doc.startsWith('query Q') && doc.includes('subtotal')) {
      const id = num(/equals: (\d+)/), d = est(id); lost('final');
      const on = d.lines.filter(l => l.isIncluded), sub = on.reduce((a, l) => a + Math.round(l.price * 100 * l.quantity), 0) + (fault === 'cents' ? 1 : 0);
      // as live Homeworks does (estimate 993: subtotal 838.5, tax 41.925, total 880.43): GST unrounded, total rounded half up
      const tax = on.reduce((a, l) => a + Math.round(l.price * 100 * l.quantity) * l.taxPercent1 / 100, 0) / 100 + (fault === 'tax' ? 1 : 0);
      const out = { id, number: d.number, status: d.status, isSent: d.isSent, customerId: fault === 'customer' ? 1 : d.customerId, title: d.title, terms: d.terms, subtotal: String(sub / 100), tax: String(+tax.toFixed(4)), total: (Math.round(sub + tax * 100 + 1e-7) / 100).toFixed(2) };
      if (fault && fault.startsWith('nullfin:')) out[fault.slice(8)] = null;
      return { estimates: [out] };
    }
    throw Error('Unexpected operation: ' + doc.slice(0, 40));
  };
  return S;
}
const run = (S, jf, cust = 'new', prop = 'new', progress) => vm.runInNewContext('(' + fragment.trim() + ')', { gql: S.gql, propLive: OCHW.propLive })(jf, cust, prop, () => { }, progress);
// send, and if it fails, send again with the progress kept (as the app does)
async function sendUntil(S, jf, tries = 4) { let r; for (let k = 0; k < tries; k++) { r = await run(S, jf); if (r.ok || r.hold) return r; } return r; }

(async () => {
  // clean sends of 1 to 41 lines, one line selected, options switched off, GST rounded line by line
  for (const count of [1, 2, 3, 5, 8, 9, 12, 16, 17, 24, 33, 41]) {
    const S = server(), jf = fileOf(count), r = await run(S, jf);
    check(`${count} lines: verified`, r.ok && r.verified, r.problems);
    const d = Object.values(S.drafts)[0];
    check(`${count} lines: exactly one line switched on`, d.lines.length === count && d.lines.filter(l => l.isIncluded).length === 1, d.lines.map(l => l.isIncluded));
  }
  { const jf = fileOf(3); jf.estimate.lines.forEach((l, i) => { l.price = [79, 39.5, 720][i]; l.include = true; }); jf.estimate.totals = { pre: 838.5, total: 880.43 };
    const S = server(), r = await run(S, jf); check('live estimate 993 figures verify (GST 41.925 unrounded, total 880.43)', r.verified && r.total === 880.43, r); }
  { const jf = fileOf(3); jf.estimate.lines.forEach((l, i) => { l.price = [79, 39.5, 720][i]; l.include = true; }); jf.estimate.totals = { pre: 838.5, total: 880.42 };
    const S = server(), r = await run(S, jf); check('an app total a cent away from Homeworks is caught', r.ok && !r.verified, r); }
  { const S = server(), jf = fileOf(), r = await run(S, jf), first = Object.values(S.drafts)[0].lines[0];
    check('approved line name kept', first.name === 'Clear rear only', first.name);
    check('a changed catalogue card does not replace the approved wording', !first.description.includes('hauled away') && first.description.includes('Stack on site'), first.description);
    check('result says created, not delivered', r.created === true && r.verified === true); }
  { const original = CATALOG[0].description; CATALOG[0].description = '<h3>What you get</h3><p>Approved wording</p><h3>Your estimate</h3><p>Generic card text</p>';
    const S=server(), jf=fileOf(); jf.estimate.lines[0].description = '<h3>Service scope</h3><p>Approved wording</p>'+jf.estimate.lines[0].est;
    const r=await run(S,jf), first=Object.values(S.drafts)[0].lines[0];
    check('equivalent service scope heading allows current card while retaining specific estimate', r.verified && first.description.includes('What you get') && first.description.includes('Stack on site') && !first.description.includes('Generic card text'), first.description);
    CATALOG[0].description=original; }
  // anything changed or missing in Homeworks fails verification
  for (const fault of ['tax', 'cents', 'missing', 'stuck', 'property', 'customer', 'scope', 'terms',
    'null:price', 'null:name', 'null:quantity', 'null:budgetedHours', 'null:isIncluded', 'null:description', 'null:taxPercent1',
    'nullfin:status', 'nullfin:number', 'nullfin:subtotal', 'nullfin:tax', 'nullfin:total', 'nullfin:customerId', 'nullfin:terms']) {
    const S = server(fault), r = await run(S, fileOf());
    if (fault === "property") {
      check("changed property stops before toggling options", !r.ok && !r.verified && r.hold && r.code === "conflict" && Object.values(S.drafts)[0].lines.every(l=>l.isIncluded),r);
      continue;
    }
    check(`${fault}: not verified`, r.ok && !r.verified && r.problems.length > 0, r);
  }
  // a lost reply after the work was done, at every step: one record chain, verified
  for (const op of ['customer', 'property', 'draft', 'lines', 'toggle', 'final']) {
    const S = server(null, [op]), jf = fileOf(), r = await sendUntil(S, jf);
    check(`lost reply at ${op}: finished on retry`, r.ok && r.verified, r);
    check(`lost reply at ${op}: one customer, one property, one draft, no doubled line`, S.created.customer === 1 && S.created.property === 1 && S.created.draft === 1 && S.created.line === 5, S.created);
  }
  { const S = server(), jf = fileOf(); await run(S, jf); const r = await run(S, jf); check('sending twice makes one draft', S.created.draft === 1 && S.created.line === 5 && r.verified, S.created); }
  // two possible records from the earlier try: held, nothing made
  { const S = server(null, ['customer']), jf = fileOf(); await run(S, jf); S.customers.push({ id: 1, fullName: 'Someone', description: S.customers[0].description, createdAt: new Date().toISOString() });
    const r = await run(S, jf); check('two records carrying the earlier reference: held for review', r.hold && r.code === 'ambiguous' && S.created.customer === 1, r); }

  // ---------- retest 120, item 1: an interrupted create never becomes two records ----------
  // (a) the reply is lost AND the recovery lookup finds nothing once: held, nothing created; checking again adopts the one record
  for (const [op, q, key] of [['customer', 'RC', 'customer'], ['property', 'RP', 'property'], ['draft', 'RE', 'draft']]) {
    const S = server(null, [op], [q]), jf = fileOf();
    const r1 = await run(S, jf); const r2 = await run(S, jf);
    check(`${op}: lost reply, empty lookup: held as unresolved`, r2.hold && r2.code === 'unresolved', r2);
    check(`${op}: lost reply, empty lookup: still one record`, S.created[key] === 1, S.created);
    const r3 = await run(S, jf);
    check(`${op}: checking again adopts the one record and finishes`, r3.ok && r3.verified && S.created.customer === 1 && S.created.property === 1 && S.created.draft === 1, [r3, S.created]);
  }
  // (b) the device stops after any saved checkpoint of a normal send, with Homeworks already holding what was created:
  // restarting from every one of those saved states finishes with one customer, one property and one draft
  { const S0 = server(), jf0 = fileOf(), snaps = [];
    await run(S0, jf0, 'new', 'new', P => { snaps.push(JSON.parse(JSON.stringify(P))); });
    snaps.forEach((snap, i) => {
      check(`checkpoint ${i}: never a cleared marker without its id`, !(i > 0 && snaps[i - 1].pending && !snap.pending && !(snaps[i - 1].pending.step === 'customer' ? snap.customerId : snaps[i - 1].pending.step === 'property' ? snap.propertyId : snap.draft)), [snaps[i - 1], snap]);
    });
    for (let i = 0; i < snaps.length; i++) {
      // Homeworks state at the moment of that checkpoint: replay the send up to it on a fresh server
      // checkpoint i is saved, then the device stops before anything else happens
      const S = server(), jf = fileOf(); let k = 0, last = {};
      await run(S, jf, 'new', 'new', P => { last = JSON.parse(JSON.stringify(P)); if (k++ === i) throw Object.assign(new Error('device stopped'), { code: 'offline' }); });
      const jf2 = fileOf(); jf2.progress = last;
      let r = await sendUntil(S, jf2);
      // a checkpoint saved just before a create that never went out: Homeworks has nothing, so the send holds; once the
      // estimator confirms it is not in Homeworks, it is created exactly once
      if (r.hold && r.code === 'unresolved') { const key = { customer: 'customer', property: 'property', draft: 'draft' }[r.step];
        check(`restart after checkpoint ${i}: holds with nothing created for the ${r.step}`, S.created[key] === 0, S.created);
        jf2.progress.pending.absentOk = true; r = await sendUntil(S, jf2); }
      check(`restart after checkpoint ${i}: one of each, verified`, r.ok && r.verified && S.created.customer === 1 && S.created.property === 1 && S.created.draft === 1, [i, r.message || r.problems, S.created]);
    }
  }
  // (c) a checkpoint that cannot be saved: nothing is created
  { const S = server(), jf = fileOf(); const r = await run(S, jf, 'new', 'new', () => false);
    check('progress cannot be saved: held before any create', r.hold && r.code === 'checkpoint' && S.created.customer === 0 && S.created.draft === 0, [r, S.created]); }
  // (d) confirmed absent: created once
  { const S = server(), jf = fileOf(); jf.progress = { pending: { step: 'customer', op: 'atl-lost', at: Date.now(), absentOk: true } };
    const r = await run(S, jf); check('confirmed not in Homeworks: created once', r.ok && r.verified && S.created.customer === 1, [r, S.created]); }
  // (e) every record carries its reference
  { const S = server(), jf = fileOf(); await run(S, jf); const d = Object.values(S.drafts)[0];
    check('customer, property and draft carry an ATLAS reference', /ATLAS ref atl-/.test(S.customers[0].description) && /ATLAS ref atl-/.test(S.properties[0].notes) && /ATLAS ref atl-/.test(d.internalNotes), [S.customers[0], S.properties[0], d.internalNotes]); }
  // (f) the unit goes to Homeworks with the new property
  { const S = server(), jf = fileOf(); jf.customer.address = { street1: '100 Sample Road', street2: 'Unit B', city: 'Parksville' }; await run(S, jf);
    check('a new property keeps its unit', S.properties[0].street2 === 'Unit B', S.properties[0]); }
  // a draft from the earlier try that was sent, deleted or is gone: held, never replaced silently
  for (const state of ['sent', 'deleted', 'gone', 'accepted']) {
    const S = server(null, ['toggle']), jf = fileOf(); await run(S, jf); const d = Object.values(S.drafts)[0];
    if (state === 'sent') { d.isSent = true; d.status = 'PENDING'; } if (state === 'deleted') d.isDeleted = true; if (state === 'gone') d.gone = true; if (state === 'accepted') d.status = 'ACCEPTED';
    const r = await run(S, jf); check(`earlier draft ${state}: held for a new revision, no new draft`, r.hold && r.code === 'closed' && S.created.draft === 1, r);
  }
  // a half-written draft: only the missing lines are added
  { const S = server(), jf = fileOf(); await run(S, jf); const d = Object.values(S.drafts)[0]; d.lines.splice(2); d.lines.forEach(l => { l.isIncluded = true; });
    const r = await run(S, jf); check('a half-written draft is finished without doubling lines', r.ok && r.verified && d.lines.length === 5 && S.created.draft === 1, [r.problems, d.lines.length]); }

  // customer and property choice
  const props = [{ id: 11, address: { street1: '100 Sample Road Unit A', city: 'Parksville' } }, { id: 12, address: { street1: '100 Sample Road Unit B', city: 'Parksville' } }];
  check('linked property kept when it is the typed address', OCHW.pickProperty({ propertyId: 12, address: { street1: '100 Sample Road Unit B' } }, props) === 12);
  check('a stale linked unit does not outrank the typed unit', OCHW.pickProperty({ propertyId: 11, address: { street1: '100 Sample Road Unit B' } }, props) === 12);
  check('full address and unit pick the property', OCHW.pickProperty({ address: { street1: '100 Sample Rd., Unit B' } }, [{ id: 11, address: { street1: '100 Sample Rd Unit A' } }, { id: 12, address: { street1: '100 Sample Rd', street2: '#B' } }]) === 12);
  check('a town in the street line still matches', OCHW.pickProperty({ address: { street1: '1450 Driftwood Lane', city: 'Nanoose Bay' } }, [{ id: 9, address: { street1: '1450 Driftwood Lane, Nanoose Bay', city: '' } }]) === 9);
  check('same street in another town is not picked', OCHW.pickProperty({ address: { street1: '100 Sample Road Unit B', city: 'Nanaimo' } }, props) === null);
  check('no exact match: the estimator chooses', OCHW.pickProperty({ address: { street1: '100 Sample Road' } }, props) === null);
  check('a deleted property is never picked', OCHW.pickProperty({ address: { street1: '100 Sample Road Unit B' } }, [{ id: 12, deletedStatus: 'DELETED', address: { street1: '100 Sample Road Unit B' } }]) === 'new');
  const c = { fullName: 'A B', email: 'a@b.ca', homeworksId: 7, address: { street1: '1 Main St', city: 'Parksville' } };
  check('an inactive linked customer is not picked automatically', OCHW.autoPick(c, [{ id: 7, fullName: 'A B', email: 'a@b.ca', status: 'INACTIVE' }]) !== 7);
  check('an inactive customer never scores past the threshold', OCHW.score(c, { id: 7, fullName: 'A B', email: 'a@b.ca', status: 'INACTIVE' }) < 3);
  check('two equally close customers wait for a choice', OCHW.autoPick({ fullName: 'A B', email: 'a@b.ca' }, [{ id: 1, fullName: 'A B', email: 'a@b.ca', status: 'ACTIVE' }, { id: 2, fullName: 'A B', email: 'a@b.ca', status: 'ACTIVE' }]) === null);
  check('a match in another town waits for a choice', OCHW.autoPick({ fullName: 'A B', email: 'a@b.ca', address: { street1: '1 Main St', city: 'Nanaimo' } }, [{ id: 1, fullName: 'A B', email: 'a@b.ca', status: 'ACTIVE', address: { street1: '9 Elm', city: 'Parksville' } }]) === null);
  check('one clear active match is picked', OCHW.autoPick({ fullName: 'A B', email: 'a@b.ca', address: { street1: '1 Main St', city: 'Parksville' } }, [{ id: 1, fullName: 'A B', email: 'a@b.ca', status: 'ACTIVE', address: { street1: '1 Main St', city: 'Parksville' } }, { id: 2, fullName: 'Someone Else', status: 'ACTIVE' }]) === 1);
  check('a phone number counts toward the match', OCHW.score({ phone: '(250) 555-0100' }, { cell: '+1 250 555 0100', status: 'ACTIVE' }) >= 3);
  check('no candidate at all: a new customer', OCHW.autoPick({ fullName: 'Nobody' }, []) === 'new');

  // ---------- retest 120, item 3: direct search by phone ----------
  { const calls = []; const people = [
      { id: 1, fullName: 'Robert Smith', email: '', phone: '(250) 555-0142', cell: '', status: 'ACTIVE', properties: [] },
      { id: 2, fullName: 'Ann Other', email: '', phone: '(250) 555-9142', cell: '', status: 'ACTIVE', properties: [] }];
    const ls = { 'oce-hw': JSON.stringify({ access: 't', exp: Date.now() + 3600e3 }), 'oce-hw-gql': 'https://hw.test/graphql' };
    const ctx = { self: {}, localStorage: { getItem: k => ls[k] ?? null, setItem: (k, v) => { ls[k] = v; } }, location: { origin: 'https://x.test', pathname: '/' }, URL, URLSearchParams, setTimeout, console,
      fetch: async (url, init) => { const b = JSON.parse(init.body); calls.push(b); const w = b.variables.w; const ph = (w.OR || []).filter(o => o.phone).map(o => o.phone.contains);
        const out = people.filter(p => (w.OR || []).some(o => (o.phone && p.phone.includes(o.phone.contains)) || (o.cell && p.cell.includes(o.cell.contains)) || (o.fullName && p.fullName.includes(o.fullName.contains))));
        return { status: 200, ok: true, json: async () => ({ data: { customers: out } }) }; } };
    vm.createContext(ctx); vm.runInContext(hw, ctx); const H = ctx.self.OCHW;
    const c = { fullName: 'Bob Smith', phone: '250-555-0142', address: { street1: '' } };
    const found = await H.findCustomers(c, null);
    check('a changed name with a known phone number finds the customer', found.some(m => m.id === 1), found.map(m => m.id));
    check('a number sharing only the last four digits is dropped', !found.some(m => m.id === 2), found.map(m => m.id));
    check('a phone match alone waits for the estimator (no silent pick, no silent new customer)', H.autoPick(c, found) === null, H.autoPick(c, found));
    people.push({ id: 3, fullName: 'Robert Smith Jr', email: '', phone: '250.555.0142', cell: '', status: 'ACTIVE', properties: [] });
    const shared = await H.findCustomers(c, null);
    check('a shared number shows both and waits', shared.filter(m => [1, 3].includes(m.id)).length === 2 && H.autoPick(c, shared) === null, shared.map(m => m.id));
    people.forEach(p => { p.status = 'INACTIVE'; });
    check('inactive profiles are never picked', H.autoPick(Object.assign({ email: '' }, c), await H.findCustomers(c, null)) === null);
    check('the search asks Homeworks by phone', calls.some(b => (b.variables.w.OR || []).some(o => o.phone && o.phone.contains === '0142')));
  }

  // ---------- retest 121, item 2: a full phone number shared by returned customers always waits ----------
  { const people = [
      { id: 71, fullName: 'Jamie Example', email: 'jamie@example.invalid', phone: '(250) 555-0101', cell: '', status: 'ACTIVE', address: { street1: '100 Sample Road', city: 'Parksville' }, properties: [] },
      { id: 72, fullName: 'Morgan Example', email: '', phone: '', cell: '250.555.0101', status: 'ACTIVE', address: { street1: '100 Sample Road', city: 'Parksville' }, properties: [] },
      { id: 73, fullName: 'Pat Elsewhere', email: '', phone: '(250) 555-7101', cell: '', status: 'ACTIVE', address: { street1: '9 Elm', city: 'Parksville' }, properties: [] }];
    const ls = { 'oce-hw': JSON.stringify({ access: 't', exp: Date.now() + 3600e3 }), 'oce-hw-gql': 'https://hw.test/graphql' };
    const ctx = { self: {}, localStorage: { getItem: k => ls[k] ?? null, setItem: (k, v) => { ls[k] = v; } }, location: { origin: 'https://x.test', pathname: '/' }, URL, URLSearchParams, setTimeout, console,
      fetch: async (url, init) => { const w = JSON.parse(init.body).variables.w;
        const out = people.filter(p => (w.OR || []).some(o => (o.phone && p.phone.includes(o.phone.contains)) || (o.cell && p.cell.includes(o.cell.contains)) || (o.fullName && p.fullName.includes(o.fullName.contains)) || (o.email && p.email && p.email.includes(o.email.contains))));
        return { status: 200, ok: true, json: async () => ({ data: { customers: out } }) }; } };
    vm.createContext(ctx); vm.runInContext(hw, ctx); const H = ctx.self.OCHW;
    const addr = { street1: '100 Sample Road', city: 'Parksville' };
    const jamie = { fullName: 'Jamie Example', phone: '2505550101', address: addr };
    const got = await H.findCustomers(jamie, null);
    check('121: the search returns both customers on the shared number (one by phone, one by cell)', [71, 72].every(id => got.some(m => m.id === id)), got.map(m => m.id));
    check('121: an exact name on a shared number waits for a choice', H.autoPick(jamie, got) === null, H.autoPick(jamie, got));
    const jamieMail = Object.assign({}, jamie, { email: 'jamie@example.invalid' });
    check('121: an exact name and email on a shared number still waits', H.autoPick(jamieMail, await H.findCustomers(jamieMail, null)) === null);
    check('121: an unrelated name on the shared number waits', H.autoPick({ fullName: 'Someone New', phone: '250-555-0101', address: addr }, await H.findCustomers({ fullName: 'Someone New', phone: '250-555-0101', address: addr }, null)) === null);
    check('121: the number written +1 (250) 555-0101 counts as the same number', H.autoPick(Object.assign({}, jamie, { phone: '+1 (250) 555-0101' }), got) === null);
    check('121: a number given only as the cell counts too', H.autoPick({ fullName: 'Jamie Example', cell: '250 555 0101', address: addr }, got) === null);
    check('121: a customer whose phone and cell are both the number counts once', H.autoPick(jamie, [Object.assign({}, people[0], { cell: '2505550101' })]) === 71);
    check('121: one customer on the number with the exact name is still picked', H.autoPick(jamie, [people[0]]) === 71);
    check('121: a customer sharing only the last four digits does not block a clear match', H.autoPick(jamie, [people[0], people[2]]) === 71);
    check('121: an estimate already linked to one of them keeps it', H.autoPick(Object.assign({}, jamie, { homeworksId: 71, email: 'jamie@example.invalid' }), got) === 71);
    check('121: a choice made in the panel is not undone (the pick list keeps both)', got.length >= 2);
    check('121: no phone given: name and email decide as before', H.autoPick({ fullName: 'Jamie Example', email: 'jamie@example.invalid', address: addr }, got) === 71);
  }

  // Fields used by the app (including the 2026-12-27 pre-write check). Property has deletedStatus, not status.
  const FIELDS = { Customer: 'id fullName email phone cell status address properties isDeleted createdAt', Property: 'id name deletedStatus address isDeleted createdAt customerId notes',
    Estimate: 'id number status isSent isArchived isDeleted subtotal tax total lineItems customerId title terms tags createdAt internalNotes', EstimateLineItem: 'id sortOrder isIncluded name price quantity budgetedHours description itemId propertyId taxPercent1' };
  const ok = (t, list) => list.every(f => FIELDS[t].split(' ').includes(f));
  const cf = hw.match(/const CF = '([^']+)'/)[1], pf = cf.match(/properties \{ ([^{}]+?) address/)[1].trim().split(/\s+/), cust = cf.replace(/\{[^{}]*\}/g, '').replace(/\{[^{}]*\}/g, '').trim().split(/\s+/).filter(x => x);
  check('customer search asks only for real customer fields', ok('Customer', cust), cust);
  check('customer search asks only for real property fields', ok('Property', pf), pf);
  const beforeWrite = hw.match(/\) \{ (id status [^{}]+) lineItems/);
  check('pre-write fields exist', beforeWrite && ok('Estimate', beforeWrite[1].split(/\s+/)));
  check('pre-write checks include identity and open state',beforeWrite && ['id','customerId','isArchived','isDeleted','status','isSent'].every(f=>beforeWrite[1].split(/\s+/).includes(f)));
  const all = hw.match(/customers\(take: 20000[^']+/)[0], lpf = all.match(/properties \{ ([^{}]+?) address/)[1].trim().split(/\s+/);
  check('customer list asks only for real property fields', ok('Property', lpf), lpf);
  [...hw.matchAll(/lineItems \{ ([^}]+) \}/g)].forEach(m => check('line fields exist', ok('EstimateLineItem', m[1].trim().split(/\s+/)), m[1]));
  [...hw.matchAll(/\) \{ (id number [^{}]+?)(?: lineItems| \})/g)].forEach(m => check('estimate fields exist', ok('Estimate', m[1].trim().split(/\s+/)), m[1]));
  [...hw.matchAll(/properties\(take: 20, [^`]*?\) \{ ([^{}]+) \}/g)].forEach(m => check('property lookup fields exist', ok('Property', m[1].trim().split(/\s+/)), m[1]));
  console.log(JSON.stringify({ checked: n, failed: fails }));
  process.exit(fails ? 1 : 0);
})();
