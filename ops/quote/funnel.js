#!/usr/bin/env node
/* Where do visitors drop off? Reads a checkout of the private leads repo and prints the instant-quote funnel.
     node ops/quote/funnel.js <path to oc-leads> [days=30]
   Sources: leads/visits (anonymous steps: postal code entered -> service picked -> form started -> sent),
   leads/partial (left an email, did not send) and leads/quotes (sent). Visits that never entered a postal code are not
   recorded here; compare with page views in Cloudflare Web Analytics for the very top of the funnel. */
'use strict';
const fs = require('fs'), path = require('path');
const root = process.argv[2], days = +process.argv[3] || 30;
if (!root) { console.error('usage: node funnel.js <oc-leads checkout> [days]'); process.exit(2); }
const since = Date.now() - days * 864e5;
const read = dir => { const out = [], base = path.join(root, 'leads', dir); if (!fs.existsSync(base)) return out;
  for (const m of fs.readdirSync(base)) { const d = path.join(base, m); if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d)) if (f.endsWith('.json')) { try { out.push(JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))); } catch (x) { /* skip unreadable */ } } }
  return out; };
const isTest = r => /example\.com$/i.test((r.email || (r.contact || {}).email || '')) || /test/i.test((r.contact || {}).name || '');
const visits = read('visits').filter(v => Date.parse(v.at) >= since);
const quotes = read('quotes').filter(q => Date.parse(q.receivedAt) >= since && !isTest(q));
const partials = read('partial').filter(p => Date.parse(p.savedAt) >= since && !isTest(p) && !quotes.some(q => q.ref === p.ref));
// flow 1 (the one-page form, to Dec 2026): postal code first, then a service. Flow 2 (step by step): a service first, then the
// postal code, details, the price screen, booking, the form. Each flow is counted on its own steps.
const RANK1 = { postal: 1, service: 2, form: 3, sent: 4 }, RANK2 = { service: 1, postal: 2, details: 3, price: 4, book: 5, form: 6, sent: 7 };
const v1 = visits.filter(v => v.flow !== 2), v2 = visits.filter(v => v.flow === 2);
const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
const funnel = (list, RANK, labels) => labels.map((label, i) => [label, list.filter(v => (RANK[v.stage] || 0) >= i + 1).length]);
const rows = v2.length && !v1.length ? funnel(v2, RANK2, ['Picked a service', 'Entered a postal code', 'Answered the details', 'Saw their price', 'Reached booking', 'Started their details', 'Sent the request'])
  : funnel(v1, RANK1, ['Entered a postal code', 'Picked a service', 'Started the booking form', 'Sent the request']);
if (v1.length && v2.length) { console.log('Step-by-step page (flow 2):'); funnel(v2, RANK2, ['Picked a service', 'Entered a postal code', 'Answered the details', 'Saw their price', 'Reached booking', 'Started their details', 'Sent the request']).forEach(([l, n]) => console.log('  ' + l.padEnd(24) + String(n).padStart(5))); console.log('One-page form (flow 1):'); }
console.log(`Instant quote funnel, last ${days} days (${visits.length} recorded visits)\n`);
rows.forEach(([label, n], i) => console.log(`${label.padEnd(28)} ${String(n).padStart(5)}   ${i ? pct(n, rows[i - 1][1]) + ' of previous step' : ''}`));
const drop = rows.slice(1).map(([label, n], i) => ({ label, lost: rows[i][1] - n })).sort((a, b) => b.lost - a.lost)[0];
if (drop && drop.lost > 0) console.log(`\nBiggest drop: ${drop.lost} visitors left before "${drop.label.toLowerCase()}".`);
const by = (list, key) => { const m = {}; list.forEach(v => { const k = key(v) || '(none)'; m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
const line = (title, list) => console.log(`\n${title}\n` + (list.length ? list.map(([k, n]) => `  ${k.padEnd(24)} ${n}`).join('\n') : '  (nothing yet)'));
line('By area', by(visits, v => ({ local: 'Parksville/Nanoose (instant price)', far: 'Nanaimo to Qualicum (quick check)', outside: 'Outside the service area' }[v.zone])));
line('Device', by(visits, v => v.phone ? 'Phone' : 'Larger screen'));
line('Services picked (all visits)', by(visits.flatMap(v => v.services || []), x => x));
line('Services picked by visitors who left without sending', by(visits.filter(v => v.stage !== 'sent').flatMap(v => v.services || []), x => x));
line('Came from', by(visits, v => (v.track && (v.track.src || v.track.utm_source)) || 'direct / not tagged'));
console.log(`\nSent quotes on file: ${quotes.length}   ·   Left an email but did not send: ${partials.length}   ·   Came back from a follow-up link: ${visits.filter(v => v.track && v.track.src === 'followup').length}`);
