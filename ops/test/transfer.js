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
function server(fault, lose) {
  const S = { customers: [], properties: [], drafts: {}, next: 1, created: { customer: 0, property: 0, draft: 0, line: 0 }, lose: new Set(lose || []) };
  const lost = op => { if (S.lose.has(op)) { S.lose.delete(op); throw Object.assign(new Error('Network dropped'), { code: 'offline' }); } };
  const now = () => new Date().toISOString();
  const est = id => S.drafts[id];
  S.gql = async (doc, v) => {
    const num = re => +((doc.match(re) || [])[1] || 0);
    if (doc.startsWith('query RC')) return { customers: S.customers.filter(c => c.fullName === v.n) };
    if (doc.startsWith('mutation C(')) { const c = { id: 5000 + S.next++, fullName: v.i.fullName, email: v.i.email, createdAt: now() }; S.customers.push(c); S.created.customer++; lost('customer'); return { createCustomer: c }; }
    if (doc.startsWith('query RP')) { const cid = num(/customerId: \{ equals: (\d+)/); return { properties: S.properties.filter(p => p.customerId === cid && p.street1 === v.s) }; }
    if (doc.startsWith('mutation P(')) { const p = { id: 7000 + S.next++, customerId: v.i.customerId, street1: v.i.address.street1, createdAt: now(), deletedStatus: 'ACTIVE' }; S.properties.push(p); S.created.property++; lost('property'); return { createProperty: { id: p.id, name: p.street1 } }; }
    if (doc.startsWith('query RE')) { const cid = num(/customerId: \{ equals: (\d+)/); return { estimates: Object.values(S.drafts).filter(d => d.customerId === cid && !d.isDeleted).map(d => ({ id: d.id, number: d.number, title: d.title, tags: d.tags, status: d.status, isSent: d.isSent, createdAt: d.createdAt })) }; }
    if (doc.startsWith('mutation E(')) { const d = { id: S.next++, number: 900 + S.created.draft, customerId: v.i.customerId, title: v.i.title, terms: fault === 'terms' ? 'Changed terms' : v.i.terms, tags: v.i.tags, status: 'DRAFT', isSent: false, isDeleted: false, createdAt: now(), lines: [] }; S.created.draft++; S.drafts[d.id] = d; lost('draft'); return { createEstimate: { id: d.id, number: d.number } }; }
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
      return { estimates: [{ id, number: d.number, status: d.status, isSent: d.isSent, isDeleted: d.isDeleted, lineItems: ls }] };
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
  // anything changed or missing in Homeworks fails verification
  for (const fault of ['tax', 'cents', 'missing', 'stuck', 'property', 'customer', 'scope', 'terms',
    'null:price', 'null:name', 'null:quantity', 'null:budgetedHours', 'null:isIncluded', 'null:description', 'null:taxPercent1',
    'nullfin:status', 'nullfin:number', 'nullfin:subtotal', 'nullfin:tax', 'nullfin:total', 'nullfin:customerId', 'nullfin:terms']) {
    const S = server(fault), r = await run(S, fileOf());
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
  { const S = server(null, ['customer']), jf = fileOf(); await run(S, jf); S.customers.push({ id: 1, fullName: 'Test Client', email: 't@example.ca', createdAt: new Date().toISOString() });
    const r = await run(S, jf); check('two possible customers from the earlier try: held for review', r.hold && r.code === 'ambiguous' && S.created.customer === 1, r); }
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

  // every field the app asks Homeworks for exists (checked against the live schema, 2026-12-19). Property has deletedStatus, not status.
  const FIELDS = { Customer: 'id fullName email phone cell status address properties isDeleted createdAt', Property: 'id name deletedStatus address isDeleted createdAt customerId',
    Estimate: 'id number status isSent isDeleted subtotal tax total lineItems customerId title terms tags createdAt', EstimateLineItem: 'id sortOrder isIncluded name price quantity budgetedHours description itemId propertyId taxPercent1' };
  const ok = (t, list) => list.every(f => FIELDS[t].split(' ').includes(f));
  const cf = hw.match(/const CF = '([^']+)'/)[1], pf = cf.match(/properties \{ ([^{}]+?) address/)[1].trim().split(/\s+/), cust = cf.replace(/\{[^{}]*\}/g, '').replace(/\{[^{}]*\}/g, '').trim().split(/\s+/).filter(x => x);
  check('customer search asks only for real customer fields', ok('Customer', cust), cust);
  check('customer search asks only for real property fields', ok('Property', pf), pf);
  const all = hw.match(/customers\(take: 20000[^']+/)[0], lpf = all.match(/properties \{ ([^{}]+?) address/)[1].trim().split(/\s+/);
  check('customer list asks only for real property fields', ok('Property', lpf), lpf);
  [...hw.matchAll(/lineItems \{ ([^}]+) \}/g)].forEach(m => check('line fields exist', ok('EstimateLineItem', m[1].trim().split(/\s+/)), m[1]));
  [...hw.matchAll(/\) \{ (id number [^{}]+?)(?: lineItems| \})/g)].forEach(m => check('estimate fields exist', ok('Estimate', m[1].trim().split(/\s+/)), m[1]));
  [...hw.matchAll(/properties\(take: 20, [^`]*?\) \{ ([^{}]+) \}/g)].forEach(m => check('property lookup fields exist', ok('Property', m[1].trim().split(/\s+/)), m[1]));
  console.log(JSON.stringify({ checked: n, failed: fails }));
  process.exit(fails ? 1 : 0);
})();
