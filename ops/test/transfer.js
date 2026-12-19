#!/usr/bin/env node
/* Homeworks transfer checks (no passcode, no network): the upload in hw.js run against a stand-in Homeworks that keeps
   the lines it is given, switches them off when asked and reports its totals. From the December 2026 field audit (04):
   - a clean send is verified line by line and to the cent
   - a wrong GST, a subtotal off by cents, a missing line or a line left on is caught, never reported as matching
   - sending the same estimate twice, or again after an interrupted try, never makes a second draft
   - a service card whose wording changed in Homeworks does not replace the wording the client was shown
   - the property is the linked one or the one whose full address and unit match; otherwise the estimator chooses
   node ops/test/transfer.js   (exit 1 on any failure) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const hw = fs.readFileSync(path.join(__dirname, '../../hw.js'), 'utf8');
const fragment = hw.slice(hw.indexOf('async function upload('), hw.indexOf('// ---------- draft cleanup'));
const OCHW = (() => { const ctx = { self: {} }; vm.createContext(ctx); vm.runInContext(hw, ctx); return ctx.self.OCHW; })();
let fails = 0, n = 0;
const check = (name, ok, detail) => { n++; if (!ok) { fails++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } };

const LINES = [{ itemId: 100, price: 400, hours: 5, include: true, name: 'Clear rear only' }, ...[1, 2, 3, 4].map(k => ({ itemId: 100 + k, price: 100, hours: 1, include: false, name: 'Option ' + k }))];
const fileOf = () => ({ customer: {}, estimate: { title: 'Transfer check', totals: { pre: 400, gst: 20 },
  lines: LINES.map((x, i) => { const est = i === 0 ? '<h3>Your estimate</h3><p>Stack on site. Hauling is optional.</p>' : '<h3>Your estimate</h3><p>Additional area.</p>'; return { ...x, quantity: 1, taxPercent1: 5, budgetedHours: x.hours, description: '<p>Approved wording</p>' + est, est }; }) } });
const CATALOG = [{ id: 100, name: 'Generic clearing', description: '<p>All brush hauled away</p>' }];

// a stand-in Homeworks: drafts with lines that keep their price, quantity, hours and switch
function server(fault) {
  const S = { drafts: {}, next: 1, created: 0, failLinesOnce: fault === 'interrupt' };
  const est = id => S.drafts[id];
  S.gql = async (doc, v) => {
    const id = +((doc.match(/estimateId: (\d+)/) || doc.match(/equals: (\d+)/) || [])[1] || 0);
    if (doc.startsWith('mutation E(')) { const d = { id: S.next++, number: 900 + S.created, lines: [] }; S.created++; S.drafts[d.id] = d; return { createEstimate: { id: d.id, number: d.number } }; }
    if (doc.startsWith('query I ')) return { items: CATALOG };
    if (doc.startsWith('mutation L(')) {
      if (S.failLinesOnce) { S.failLinesOnce = false; throw Object.assign(new Error('Network dropped'), { code: 'offline' }); }
      Object.values(v).forEach(x => est(id).lines.push(Object.assign({ id: est(id).lines.length + 1, isIncluded: true }, x))); return {};
    }
    if (doc.startsWith('mutation T ')) { [...doc.matchAll(/lineItemId: (\d+), include: false/g)].forEach(m => { const l = est(id).lines.find(x => x.id === +m[1]); if (l && fault !== 'stuck') l.isIncluded = false; }); return {}; }
    if (doc.startsWith('query Q') && doc.includes('lineItems')) {
      const d = est(id); if (!d) return { estimates: [] };
      let ls = d.lines.map(l => ({ id: l.id, sortOrder: l.sortOrder, isIncluded: l.isIncluded, name: l.name, price: String(l.price), quantity: String(l.quantity), budgetedHours: String(l.budgetedHours) }));
      if (fault === 'missing') ls = ls.slice(0, 4);
      return { estimates: [{ id, number: d.number, status: 'DRAFT', isSent: false, isDeleted: false, lineItems: ls }] };
    }
    if (doc.startsWith('query Q') && doc.includes('subtotal')) {
      const d = est(id), on = d.lines.filter(l => l.isIncluded), sub = on.reduce((a, l) => a + l.price * l.quantity, 0) + (fault === 'cents' ? 0.04 : 0);
      const tax = Math.round(on.reduce((a, l) => a + l.price * l.quantity * l.taxPercent1, 0)) / 100 + (fault === 'tax' ? 1 : 0);
      return { estimates: [{ id, number: d.number, status: 'DRAFT', subtotal: sub.toFixed(2), tax: tax.toFixed(2), total: (sub + tax).toFixed(2) }] };
    }
    throw Error('Unexpected operation: ' + doc.slice(0, 40));
  };
  return S;
}
const run = (S, jf, progress) => vm.runInNewContext('(' + fragment.trim() + ')', { gql: S.gql })(jf, 10, 20, () => { }, progress);

(async () => {
  for (const fault of ['clean', 'tax', 'cents', 'missing', 'stuck']) {
    const S = server(fault), jf = fileOf(), r = await run(S, jf);
    if (fault === 'clean') {
      check('clean send is verified', r.ok && r.match, r.problems);
      const first = S.drafts[1].lines[0];
      check('the approved line name is kept', first.name === 'Clear rear only', first.name);
      check('a changed catalogue card does not replace the approved wording', !first.description.includes('hauled away') && first.description.includes('Stack on site'), first.description);
      check('options are switched off in Homeworks', S.drafts[1].lines.filter(l => !l.isIncluded).length === 4);
    } else check(`${fault}: not reported as matching`, r.ok && !r.match && r.problems.length > 0, r);
  }
  { const S = server('clean'), jf = fileOf(); await run(S, jf); const r = await run(S, jf); check('sending twice makes one draft', S.created === 1 && r.match, [S.created, r.problems]); }
  { const S = server('interrupt'), jf = fileOf(); let kept = null;
    const r1 = await run(S, jf, p => { kept = JSON.parse(JSON.stringify(p)); });
    check('an interrupted send reports the unfinished draft and keeps its progress', !r1.ok && r1.partial && kept && kept.draft && kept.draft.id === r1.partial.id, [r1, kept]);
    const jf2 = fileOf(); jf2.progress = kept; const r2 = await run(S, jf2);
    check('trying again finishes that draft instead of making another', S.created === 1 && r2.ok && r2.match, [S.created, r2]); }
  { const S = server('clean'), jf = fileOf(); await run(S, jf); S.drafts[1].lines.splice(2); const jf2 = fileOf(); jf2.progress = jf.progress; const r = await run(S, jf2);
    check('a half-written draft from an earlier try is reported, not added to', !r.ok && r.code === 'partial' && S.created === 1, r); }
  // property choice
  const props = [{ id: 11, address: { street1: '100 Sample Road Unit A' } }, { id: 12, address: { street1: '100 Sample Road Unit B' } }];
  check('linked property is kept', OCHW.pickProperty({ propertyId: 12, address: { street1: '100 Sample Road Unit B' } }, props) === 12);
  check('full address and unit pick the property', OCHW.pickProperty({ address: { street1: '100 Sample Rd., Unit B' } }, [{ id: 11, address: { street1: '100 Sample Rd Unit A' } }, { id: 12, address: { street1: '100 Sample Rd', street2: '#B' } }]) === 12);
  check('no exact match: the estimator chooses', OCHW.pickProperty({ address: { street1: '100 Sample Road' } }, props) === null);
  check('a deleted property is never picked', OCHW.pickProperty({ address: { street1: '100 Sample Road Unit B' } }, [{ id: 12, deletedStatus: 'DELETED', address: { street1: '100 Sample Road Unit B' } }]) === 'new');
  check('an inactive customer does not win on name and email alone', OCHW.score({ fullName: 'A B', email: 'a@b.ca' }, { fullName: 'A B', email: 'a@b.ca', status: 'INACTIVE' }) < 3);
  check('a phone number counts toward the match', OCHW.score({ phone: '(250) 555-0100' }, { cell: '+1 250 555 0100', status: 'ACTIVE' }) >= 3);
  // every field the app asks Homeworks for exists (checked against the live schema, 2026-12-18). Property has deletedStatus, not status.
  const FIELDS = { Customer: 'id fullName email phone cell status address properties isDeleted', Property: 'id name deletedStatus address isDeleted', Address: 'street1 street2 city state zip country',
    Estimate: 'id number status isSent isDeleted subtotal tax total lineItems customer property', EstimateLineItem: 'id sortOrder isIncluded name price quantity budgetedHours description' };
  const ok = (t, list) => list.every(f => FIELDS[t].split(' ').includes(f));
  const cf = hw.match(/const CF = '([^']+)'/)[1], pf = cf.match(/properties \{ ([^{}]+?) address/)[1].trim().split(/\s+/), cust = cf.replace(/\{[^{}]*\}/g, '').replace(/\{[^{}]*\}/g, '').trim().split(/\s+/).filter(x => x);
  check('customer search asks only for real customer fields', ok('Customer', cust), cust);
  check('customer search asks only for real property fields', ok('Property', pf), pf);
  [...hw.matchAll(/lineItems \{ ([^}]+) \}/g)].forEach(m => check('line read-back fields exist', ok('EstimateLineItem', m[1].trim().split(/\s+/)), m[1]));
  [...hw.matchAll(/estimates\(take: 1, where: \{ id: \{ equals: [^}]+\} \} \) \{ ([^{}]+?)(?: lineItems| \})/g)].forEach(m => check('estimate read-back fields exist', ok('Estimate', m[1].trim().split(/\s+/)), m[1]));
  console.log(JSON.stringify({ checked: n, failed: fails }));
  process.exit(fails ? 1 : 0);
})();
