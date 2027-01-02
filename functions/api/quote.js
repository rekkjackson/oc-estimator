/* Cloudflare Pages Function: POST /api/quote — receives a website instant-quote request and files it in the
   PRIVATE repo rekkjackson/oc-leads as leads/quotes/<YYYY-MM>/<ref>.json. The hourly lead intake reads that folder
   and alerts the office. An unfinished quote where the visitor gave an email (kind "partial") is filed as
   leads/partial/<YYYY-MM>/<ref>.json (updated in place, at most a few times) for follow-up. Needs the secret GITHUB_TOKEN: fine-grained, Contents read/write on oc-leads ONLY (never a
   token that can reach payroll data). Optional QUOTE_REPO overrides the repo.
   Guards: same-origin JSON only, 32,000 characters max, hidden honeypot field (flagged, not dropped), 4 s minimum fill time,
   8 quote requests, 6 unfinished-quote saves and 10 visit steps per 10 minutes per visitor (per Cloudflare location). No IP address is stored.
   Anonymous visit steps (kind "visit": how far a visitor got, which services, no name, email, address or postal code) go to
   leads/visits/<YYYY-MM>/<id>.json so the office can see where people drop off (ops/quote/funnel.js). Capped per visitor and per hour;
   a failed visit write never affects a quote.
   Site-visit windows (online.visits in the price list): GET ?slots=1 lists the windows on offer and how many spots are left;
   a verified quote that asks for one claims it in leads/slots.json (one small file, updated atomically). A full window answers 409 so
   the page can offer another; if the claim cannot be recorded the quote is still filed, marked "not held".
   Records carry `resume`: a link back to the same choices (services, sizes, site answers; nothing personal) for follow-up emails.
   Strata, commercial and property-manager requests (kind "commercial", from quote/commercial.html: no prices, a site walk
   and a written proposal) go to leads/commercial/<YYYY-MM>/<ref>.json with the same guards, bot check and text-back.
   Prices are never taken on trust: every priced line is recomputed here from quote/prices.json with the same engine the
   page uses (verifyPrices). The server figure is what gets filed; a difference is flagged for the office, the lead is still kept. */
import {issuePhoneCheck,confirmPhoneCheck} from '../_callback-check.mjs';
import {createCallback, requestedStart, holdForOffice} from '../_quote-callback.mjs';
import OCE from '../../engine.js';
import OCQ from '../../quote/quote.js';
import PRICES from '../../quote/prices.json';
import {currentPrices} from '../_master.mjs';
import {capturePriceContext} from '../_master-capture.mjs';
import { nativeReviewEligible, pricingOnly } from '../_native-review.mjs';
import { reserveCard, receiptCard, retryCardRecord, cardRetryMarker } from '../_card-onboarding.mjs';
import { paidWorkHold, splitScope } from '../_paid-work.mjs';
const MAX = 32000;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
// the only answers kept for "How did you hear about us?" (same list as quote/app.js)
const HEARD = ['Google search', 'A neighbour or friend', 'Door hanger', 'Mail flyer', 'Saw your truck or a job sign', 'Facebook', 'Other'];
const clean = (v, n = 300) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
// a usable phone number: 10 digits (Canada and the US), optionally +1 first and an extension after
const phoneOK = v => /^1?[2-9]\d{2}[2-9]\d{6}$/.test(String(v || '').replace(/\s*(?:ext\.?|x|#)\s*\d{1,6}\s*$/i, '').replace(/\D/g, ''));
const emailOK = v => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(v || ''));
const b64 = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o); };

// one chosen service as filed for the office systems; numbers only where numbers belong
const num = (v, max = 1e6) => { const n = +v; return isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null; };
const cleanLine = l => { l = l || {}; const o = { id: clean(l.id, 20), kind: ['priced', 'quickCheck', 'siteVisit', 'outside', 'included'].includes(l.kind) ? l.kind : 'unknown', name: clean(l.name, 80), tier: clean(l.tier, 20), q: l.q == null ? null : num(l.q), unit: clean(l.unit, 20), per: clean(l.per, 10) };
  if (o.kind === 'priced' || o.kind === 'quickCheck') { o.freq = ['1w', '2w'].includes(l.freq) ? l.freq : null; o.times = l.times === 2 ? 2 : 1; o.price = num(l.price, 100000); o.firstCutExtra = num(l.firstCutExtra, 100000); o.seasonVisits = num(l.seasonVisits, 60);
    o.parts = Array.isArray(l.parts) ? l.parts.slice(0, 6).filter(p => p && typeof p === 'object').map(p => ({ itemId: Number.isInteger(+p.itemId) ? +p.itemId : null, price: num(p.price, 100000), hours: num(p.hours, 1000) })) : []; }
  else if (l.times === 2) o.times = 2;   // a cleanup booked as a site visit: spring and fall
  // the typical range (or "most start around") the customer was shown; checked against the price list in verifyPrices
  if ((o.kind === 'siteVisit' || o.kind === 'quickCheck') && Array.isArray(l.range) && l.range.length === 2) { const a = num(l.range[0], 1e6), b = num(l.range[1], 1e6); if (a != null && b != null && b >= a) o.range = [a, b]; }
  if (o.kind === 'siteVisit' && l.startsAt != null) o.startsAt = num(l.startsAt, 1e6);
  // answers to the service's own questions and the level they lean toward: checked against the price list in normalizeLines
  if (l.ans && typeof l.ans === 'object' && !Array.isArray(l.ans)) o._ans = l.ans;
  if (typeof l.pref === 'string') o.pref = clean(l.pref, 20);
  if (o.kind === 'priced' && l.zonesUnsure === true) o.zonesUnsure = true;
  return o; };

const okMail = v => { const e = clean(v, 160); return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e) ? e : ''; };
// service names, units and billing period are taken from the price list by id: nothing the visitor typed can end up in a
// service name (these lines are later shown to the office and used in customer emails)
function normalizeLines(lines, P = PRICES) {
  return lines.map(l => { const o = P.offerings.find(x => x.id === l.id);
    if (!o) return { id: '', kind: 'unknown', name: '', tier: '', q: null, unit: '', per: '' };
    l.name = o.name; l.unit = l.q == null ? '' : (P.sizes[o.size] || {}).unit || ''; l.per = o.per || 'once';   // site visits: no size given
    l.tier = o.tiers && TIER_CODE[l.tier] && o.tiers[TIER_CODE[l.tier]] ? l.tier : '';
    if (o.includes && l.kind === 'priced') l.includes = o.includes;
    // only real choices of this service's questions are kept; what they mean (photos, a visit) is worked out here, not taken from the page
    const a = OCQ.answers(P, o, l._ans); delete l._ans; if (Object.keys(a).length) l.ans = a; else delete l.ans;
    const fx = OCQ.effect(P, o, l.ans); if (fx.visit && !(o.book && !o.photo)) l.answersNeed = 'site visit'; else if (fx.check) l.answersNeed = 'photos';
    if (!(l.pref && o.tiers && TIER_CODE[l.pref] && o.tiers[TIER_CODE[l.pref]])) delete l.pref;
    // OC-05: a service whose level is a preference confirmed later (photos or a visit) has one level: the preference, or none
    if (o.pref && o.tiers && l.kind !== 'priced') { l.tier = l.pref || ''; l.pref = l.pref || 'no preference'; }
    if (l.zonesUnsure && !o.unsureZones) delete l.zonesUnsure;
    return l; });
}
// services chosen together that share some work (online.overlap): both stay on the quote. The record names the pairing,
// the customer's answer (only a choice the price list offers) and the office rule for the final quote. No visitor text.
export function normalizePairs(pairs, lines, P = PRICES) {
  const ids = new Set((lines || []).map(l => l.id)), sent = Array.isArray(pairs) ? pairs.slice(0, 20) : [];
  return ((P.online || {}).overlap || []).filter(x => ids.has(x.a) && ids.has(x.b)).map(x => {
    const p = sent.find(y => y && y.k === x.k) || {};
    const pref = x.prefOf && lines.find(l => l.id === x[x.prefOf])?.pref;
    const value = x.prefOf ? (TIER_CODE[pref] || (p.v === 'unsure' ? p.v : '')) : p.v;
    const o = (x.opts || []).find(y => y[0] === value);
    const name = id => (P.offerings.find(z => z.id === id) || {}).name || id;
    return { services: [x.a, x.b], names: name(x.a) + ' + ' + name(x.b), question: x.q || '', answer: o ? o[1] : '', answerCode: o ? o[0] : '', rule: x.office || '' }; });
}
// an unfinished quote's lines as filed: checked against the price list, pairings, and the link that reopens it
export function savedLines(q, base = {}, P = PRICES, priceUnavailable = false) {
  const rec = Object.assign({}, base, { local: q.local === true, lines: normalizeLines(q.lines.slice(0, 30).map(cleanLine), P) });
  if (priceUnavailable) rec.priceCheck = 'unverified: active Master unavailable';
  else try { verifyPrices(q, rec, P); } catch (x) { rec.priceCheck = 'unverified: check failed (' + clean(x && x.message, 80) + ')'; }
  rec.pairs = normalizePairs(q.pairs, rec.lines, P);
  rec.resume = resumeLink(q, rec, P);
  return rec;
}
// link back to the same quote: service ids, level, size, frequency, visits, first cut, preferred level and the site answers.
// No personal data. Token: id.level.size.freq.visits.firstcut[.pref]; size "u" = not known (never an assumed measurement).
// The same grammar is checked by the page (fromLink) and by Lead Intake before a link is put in an email (RESUME_RE).
export const RESUME_RE = /^\/quote\/\?r=[a-z0-9]+\.[A-Z]\.(u|\d{1,6})\.(1w|2w)\.[12]\.[01](\.[A-Z])?(~[a-z0-9]+\.[A-Z]\.(u|\d{1,6})\.(1w|2w)\.[12]\.[01](\.[A-Z])?){0,29}(&f=[a-z.]+)?(&a=[a-z0-9._~]+)?(&p=[a-z0-9]+\.[A-Za-z0-9]+(~[a-z0-9]+\.[A-Za-z0-9]+){0,19})?&src=followup$/;
export function resumeLink(q, rec, P = PRICES) {
  const raw = Array.isArray(q.lines) ? q.lines : [], parts = [];
  rec.lines.forEach((l, i) => { const o = P.offerings.find(x => x.id === l.id), r = raw[i] || {}; if (!o) return;
    const visitOnly = o.book && !o.photo, size = !l.zonesUnsure && l.q >= 1 ? String(Math.round(l.q)) : 'u';
    // the level the page calculated with (site visits: the first, never shown); the customer's preference rides separately
    let t = o.tiers ? (o.tiers[r.t] ? r.t : TIER_CODE[l.tier] || '') : 'X'; if (o.tiers && !o.tiers[t]) t = o.tiers.S ? 'S' : Object.keys(o.tiers)[0];
    const pref = o.tiers && l.pref && TIER_CODE[l.pref] && o.tiers[TIER_CODE[l.pref]] ? TIER_CODE[l.pref] : '';
    parts.push([o.id, t, size, l.freq === '2w' ? '2w' : '1w', l.times === 2 ? 2 : 1, r.first === false || visitOnly ? 0 : 1].concat(pref ? [pref] : []).join('.')); });
  if (!parts.length) return '';
  const f = ['condition', 'slope', 'access', 'ground'].map(k => q.f && typeof q.f[k] === 'string' && P.factors[k] && Object.prototype.hasOwnProperty.call(P.factors[k], q.f[k]) ? q.f[k] : '').join('.');
  // the answers to the services' own questions (already checked in normalizeLines): id.value, several values joined by _
  const ans = {}; rec.lines.forEach(l => Object.assign(ans, l.ans || {}));
  const a = Object.entries(ans).map(([k, v]) => k + '.' + (Array.isArray(v) ? v.join('_') : v)).filter(x => /^[a-z0-9]+\.[a-z0-9_]+$/.test(x)).join('~');
  // Pass only catalogue identifiers and validated option codes, never customer text.
  const paired = normalizePairs(q.pairs, rec.lines, P).flatMap(pair => {
    const rule = P.online.overlap.find(x => x.a === pair.services[0] && x.b === pair.services[1]);
    if (rule?.onlyTwice && !rec.lines.some(l => l.id === rule[rule.onlyTwice] && l.times === 2)) return [];
    return rule && pair.answerCode ? [rule.k + '.' + pair.answerCode] : [];
  }).join('~');
  const link = '/quote/?r=' + parts.join('~') + (/[a-z]/.test(f) ? '&f=' + f : '') + (a ? '&a=' + a : '') + (paired ? '&p=' + paired : '') + '&src=followup';
  return RESUME_RE.test(link) && link.length < 1800 ? link : '';
}

async function limited(request, bucket = 'quote', max = 8, all = false) {
  // small per-visitor limit using the edge cache (no extra setup needed); unfinished-quote saves have their own
  // bucket so they can never use up a customer's real sends
  const ip = all ? 'everyone' : request.headers.get('cf-connecting-ip') || 'unknown';
  const key = new Request('https://rate.limit/' + bucket + '/' + encodeURIComponent(ip));
  const cache = caches.default, hit = await cache.match(key);
  const n = hit ? (+(await hit.text()) || 0) + 1 : 1;
  await cache.put(key, new Response(String(n), { headers: { 'cache-control': 'max-age=' + (all ? 3600 : 600) } }));
  return n > max;
}

export async function onRequestPost({ request, env }) {
  if (!env.GITHUB_TOKEN) return json({ ok: false, error: 'not configured' }, 503);
  // browsers always send Origin on a POST; scripts without one, or from another site, are refused
  const origin = request.headers.get('origin');
  const page = new URL(request.url);
  if (origin !== page.origin) return json({ ok: false, error: 'forbidden' }, 403);
  if ((request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') return json({ ok: false, error: 'bad request' }, 415);
  if (+(request.headers.get('content-length') || 0) > MAX * 4) return json({ ok: false, error: 'too large' }, 413);
  // Bound memory even if the request does not include Content-Length.
  const reader = request.body?.getReader();
  if (!reader) return json({ ok: false, error: 'bad request' }, 400);
  const decoder = new TextDecoder();
  let raw = '', bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX * 4 || (raw += decoder.decode(value, { stream: true })).length > MAX) {
      await reader.cancel();
      return json({ ok: false, error: 'too large' }, 413);
    }
  }
  raw += decoder.decode();
  if (raw.length > MAX) return json({ ok: false, error: 'too large' }, 413);
  let q; try { q = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad request' }, 400); }
  if (!q || typeof q !== 'object' || Array.isArray(q)) return json({ ok: false, error: 'bad request' }, 400);
  if(!q || typeof q!=='object' || Array.isArray(q))return json({ok:false,error:'bad request'},400);
  if(q.kind==='callbackCheck'){
    if(typeof caches!=='undefined'&&(await limited(request,'phone-start',10)||await limited(request,'phone-start-total',180,true)))return json({ok:false,error:'too many requests'},429);
    return issuePhoneCheck(env,request,q);
  }
  const partial = q.kind === 'partial', visit = q.kind === 'visit';
  // a withdrawal (an unfinished quote with neither a copy nor a reminder left) can only clear what is filed: it skips the
  // timing check below and has its own allowance, so a customer can always opt out, even right after a reload
  const withdrawal = partial && q.wantsCopy !== true && q.reminder !== true;
  if (typeof caches !== 'undefined' && await limited(request, visit ? 'visit' : withdrawal ? 'withdraw' : partial ? 'partial' : q.kind === 'commercial' ? 'commercial' : 'quote', visit ? 10 : withdrawal ? 12 : partial ? 10 : q.kind === 'commercial' ? 5 : 8)) return json({ ok: false, error: 'too many requests' }, 429);
  // spam guards: hidden field must stay empty; a real person takes more than 4 s to fill the form
  // a filled hidden field is filed and flagged, never dropped: browser autofill can fill it for a real customer
  const {prices: activePrices, priceUnavailable} = q.kind === 'callback' ? { prices: PRICES, priceUnavailable: true } : await capturePriceContext(q.kind, withdrawal, () => currentPrices(env,request), PRICES);
  const hp = !!q.botcheck;
  if (!withdrawal && typeof q.elapsedMs === 'number' && q.elapsedMs < 4000) return json({ ok: false, error: 'too fast' }, 429);
  const ref = /^OCQ-\d{6}-[A-Z0-9]{4}$/.test(q.ref || '') ? q.ref : 'OCQ-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
  const postal = v => { const m = clean(v, 10).toUpperCase().replace(/\s+/g, '').match(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/); return m ? m[1] + ' ' + m[2] : ''; };
  const track = Object.fromEntries(Object.entries(q.track || {}).slice(0, 8).map(([k, v]) => [clean(k, 30), clean(v, 80)]));
  const repo = env.QUOTE_REPO || 'rekkjackson/oc-leads';
  if (visit) {
    // anonymous step counter: fixed vocabulary only, nothing typed by the visitor is stored
    const vid = /^V[a-z0-9]{10}$/.test(q.vid || '') ? q.vid : '';
    // flow 2 (step-by-step page, Dec 2026): service, postal, details, price, book, form, sent. The first page sent postal, service, form, sent.
    const stage = ['postal', 'service', 'details', 'price', 'book', 'form', 'sent'].includes(q.stage) ? q.stage : '';
    if (!vid || !stage || hp) return json({ ok: true, skipped: true });
    if (typeof caches !== 'undefined' && await limited(request, 'visit-all', 60, true)) return json({ ok: true, skipped: true });
    const now = new Date().toISOString();
    const rec = { kind: 'visit', vid, at: now, stage, flow: q.flow === 2 ? 2 : 1, zone: ['local', 'far', 'outside'].includes(q.zone) ? q.zone : '',
      services: (Array.isArray(q.services) ? q.services : []).slice(0, 12).map(x => clean(x, 20)).filter(id => activePrices.offerings.some(o => o.id === id)),
      priced: q.priced === true, emailGiven: q.emailGiven === true, returning: q.returning === true, phone: q.phone === true, seconds: num(q.seconds, 86400), ref: /^OCQ-\d{6}-[A-Z0-9]{4}$/.test(q.ref || '') ? q.ref : '', track, priceList: priceUnavailable ? 'unverified' : activePrices.built };
    const ok = await put(env, repo, `leads/visits/${now.slice(0, 7)}/${vid}.json`, `Visit ${vid} ${stage}`, rec, true);
    return json({ ok: ok === true });
  }
  if (partial) {
    // Kept only when the visitor asked: a copy of the quote ("Email it") and/or one reminder, each with its own address.
    // An unticked reminder is sent too and replaces the earlier save, so a withdrawn choice is never acted on.
    // seq orders one browser's saves: an older save that arrives late never overwrites a newer choice.
    const okEm = v => { const e = clean(v, 160); return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e) ? e : ''; };
    // OC-07: each message only to the address given for it. An older page that sent one generic email for both is not
    // guessed at: it is filed as held, with no copy and no reminder, for the office to confirm with the customer.
    const legacy = (q.wantsCopy === true && q.copyEmail == null) || (q.reminder === true && q.reminderEmail == null);
    const copyEmail = q.wantsCopy === true && !legacy ? okEm(q.copyEmail) : '';
    const reminderEmail = q.reminder === true && !legacy ? okEm(q.reminderEmail) : '';
    if (!legacy && ((q.wantsCopy === true && !copyEmail) || (q.reminder === true && !reminderEmail))) return json({ ok: false, error: 'missing email' }, 400);
    // offers by email: only with the address they were ticked beside
    const marketingEmail = q.marketing === true ? okEm(q.marketingEmail) : '';
    const seq = Number.isInteger(q.seq) && q.seq > 0 ? Math.min(q.seq, 1e6) : 0;
    const m = ref.match(/^OCQ-(\d\d)(\d\d)/), file = `leads/partial/${m ? '20' + m[1] + '-' + m[2] : new Date().toISOString().slice(0, 7)}/${ref}.json`;
    if (withdrawal && ref !== q.ref) return json({ ok: true, ref, stored: false });   // nothing of ours to withdraw
    const now = new Date().toISOString();
    // built once; the fields that depend on what is filed are added per attempt
    let base = null;
    if (!withdrawal) {
      // email is the address for the copy (or the reminder if no copy was asked for); the reminder only ever goes to reminderEmail
      base = { kind: 'partial', ref, hiddenFieldFilled: hp, wantsCopy: !!copyEmail, reminder: !!reminderEmail, seq, savedAt: now, copyEmail, reminderEmail,
        postal: postal(q.postal), area: clean(q.area, 80), marketing: !!marketingEmail, marketingEmail,
        total: clean(q.total, 60), text: clean(q.text, 3000), track, page: clean(q.page, 200), priceList: clean(q.priceList, 20), country: (request.cf && request.cf.country) || '' };
      if (q.done === true) base.completed = true;   // the full request was sent: never a reminder
      if (legacy) Object.assign(base, { held: 'older page: one address for both the copy and the reminder; confirm with the customer before sending anything', heldEmail: okEm(q.email) });
      if (q.marketing === true && !marketingEmail) base.marketingHeld = 'offers ticked without a confirmed address';
      // same price check as a sent quote, so a follow-up email can be built from figures the server computed itself
      if (priceUnavailable) { base.priceCheck = 'unverified: active Master unavailable'; base.held='Pricing unavailable. Confirm amounts before sending.'; }
      if (Array.isArray(q.lines)) {
        Object.assign(base, savedLines(q, base, activePrices, priceUnavailable));
      }
    }
    // compare and write against the same version of the record; if someone else wrote in between, read again and compare again
    for (let attempt = 0; attempt < 4; attempt++) {
      const prev = await readRecord(env, repo, file);
      if (prev === 'error') return json({ ok: false, error: 'store failed read' }, 502);
      if (prev && +prev.rec.seq > seq) return json({ ok: true, ref, stale: true });   // a newer choice is already filed
      if (withdrawal && !prev && !seq) return json({ ok: true, ref, stored: false });   // an older page without sequence numbers: nothing to keep
      // a withdrawal is filed even when it arrives before the save it cancels: it keeps the sequence, never an address
      const rec = withdrawal
        ? { kind: 'partial', ref, wantsCopy: false, reminder: false, withdrawn: true, completed: q.done === true, withdrawnAt: now, savedAt: (prev && prev.rec.savedAt) || now, seq, email: '', copyEmail: '', reminderEmail: '' }
        : Object.assign({}, base, prev && prev.rec.reminder === true && !base.reminder ? { reminderWithdrawnAt: now } : {});
      const w = await putVersion(env, repo, file, withdrawal ? `Unfinished quote ${ref}: choices withdrawn` : `Unfinished quote ${ref}`, rec, prev ? prev.sha : null);
      if (w === true) return json(withdrawal ? { ok: true, ref, withdrawn: true } : { ok: true, ref });
      if (w !== 409 && w !== 422) return json({ ok: false, error: 'store failed ' + w }, 502);
    }
    return json({ ok: false, error: 'store failed conflict' }, 502);
  }
  // bot check never blocks a lead: the result is filed with it and the office treats a failure as possible spam
  // Only the phone-only operation can use the self-hosted verification.
  // Already-open older pages may still have a valid quote Turnstile token.
  const automatic=q.kind==='quoteCallback'&&Object.hasOwn(q,'callbackCheck');
  const botCheck=automatic?(await confirmPhoneCheck(env,request,q)?'passed':'failed verification'):
    await verifyBot(env, request, q, page.hostname, q.kind === 'commercial' ? 'commercial' : 'quote');
  if(q.resumeCard===true && (q.kind!=='quote'||!q.cardConsent||(q.visit&&!Array.isArray(q.cardConsent.pricedServices))))return json({ok:false,error:'invalid resume'},400);
  if (q.kind === 'commercial') return fileCommercial(env, request, q, { ref, hp, botCheck, track, repo, postal });
  // Still file a legitimate customer's lead during an outage, but require a
  // verified quote for automatic holds and outgoing texts.
  const trusted = !priceUnavailable && !hp && botCheck === 'passed';
  const c = q.contact || {}, PQ = (activePrices.online || {}).projectQs || {}, pick = (Q, v) => Q && Q.opts.includes(clean(v, 60)) ? clean(v, 60) : '';
  const rec = {
    kind: 'quote', ref, botCheck: hp ? 'hidden field filled; ' + botCheck : botCheck,
    receivedAt: new Date().toISOString(),
    subject: clean(q.subject, 200),
    contact: { name: clean(c.nm, 120), phone: clean(c.ph, 40), email: clean(c.em, 160), address: clean(c.ad, 240), postal: postal(c.pc), area: clean(q.area, 80), timing: clean(c.wh, 60), heard: HEARD.includes(clean(c.hr, 40)) ? clean(c.hr, 40) : '', notes: clean(c.nt, 2000),
      budget: pick(PQ.budget, c.bud), planning: pick(PQ.stage, c.pst) },
    // offers by email: bound to the address they were ticked beside (an older page sent none: held, not assumed)
    marketing: q.marketing === true && !!okMail(q.marketingEmail), marketingEmail: q.marketing === true ? okMail(q.marketingEmail) : '',
    ...(q.marketing === true && !okMail(q.marketingEmail) ? { marketingHeld: 'offers ticked on an older page without a confirmed address' } : {}),
    siteVisit: Array.isArray(q.book) ? q.book.slice(0, 20).map(x => clean(x, 20)) : [],
    lines: Array.isArray(q.lines) ? normalizeLines(q.lines.slice(0, 30).map(cleanLine), activePrices) : [],
    quickCheck: Array.isArray(q.check) ? q.check.slice(0, 20).map(x => clean(x, 20)) : [],
    local: q.local === true,
    freeVisit: q.freeVisit === true,
    outsideArea: Array.isArray(q.outside) ? q.outside.slice(0, 20).map(x => clean(x, 20)) : [],
    text: clean(q.text, 6000),
    track,
    page: clean(q.page, 200), priceList: clean(q.priceList, 20),
    country: (request.cf && request.cf.country) || '',
  };
  if(q.kind==='callbackReview'){
    if(typeof caches!=='undefined'&&(await limited(request,'office-callback',3)||await limited(request,'office-callback-all',20,true)))return json({ok:false,error:'too many requests'},429);
    if(!hp&&!priceUnavailable&&q.measure!==true){
      try{verifyPrices(q,rec,activePrices);}catch{rec.priceCheck='unverified';}
    }
    return holdForOffice({env,request,q,rec,prices:activePrices,saveReview:async(file,held)=>{
      // Only create. Never replace a quote, an older submission or a staff decision.
      const saved=await putVersion(env,repo,file,'Phone request for office review '+held.ref,held,null);
      if(saved!==true&&saved!==409&&saved!==422&&saved!=='network')return false;
      const copy=(await readRecord(env,repo,file))?.rec;
      return copy?.ref===held.ref&&copy.reviewRequired===true&&copy.reviewKey===held.reviewKey&&
        copy.botCheck===held.botCheck&&copy.contact?.requestedStart===held.contact.requestedStart&&
        copy.contact?.phone===held.contact.phone&&copy.suggestedCallback?.title===held.suggestedCallback.title;
    }});
  }
  if(q.kind==='quoteCallback'){
    if(botCheck==='passed'&&typeof caches!=='undefined'&&(await limited(request,'phone-write',5)||await limited(request,'phone-write-total',60,true)))return json({ok:false,error:'too many requests'},429);
    if(!hp && botCheck==='passed' && !priceUnavailable && q.measure!==true){
      try { verifyPrices(q,rec,activePrices); } catch { rec.priceCheck='unverified'; }
    }
    return createCallback({env,request,q,rec,prices:activePrices});
  }
  // An enquiry may decline card setup without losing the desired service date.
  // This field is informational and never releases paid work or reserves a visit.
  const preferred=requestedStart(c.requestedStart);
  if(preferred&&q.kind==='quote'){
    rec.contact.requestedStart=preferred;
    if(preferred!==rec.contact.timing)rec.text=('Preferred service start (no booking): '+preferred+'\n'+rec.text).slice(0,6000);
  }
  if (!rec.contact.name || !(phoneOK(rec.contact.phone) || emailOK(rec.contact.email))) return json({ ok: false, error: 'missing contact' }, 400);
  if (q.kind==='callback') {
    rec.subject='Request a call or email about landscaping';
    rec.lines=[]; rec.siteVisit=[]; rec.quickCheck=[]; rec.outsideArea=[]; rec.callbackOnly=true;
    rec.text='Customer requested office follow-up. No price or appointment promised. '+rec.contact.notes;
  }
  if (!trusted) rec.subject = '[REVIEW] ' + rec.subject;
  // price check: never blocks a lead. Any failure inside it files the lead as "unverified" instead.
  if (priceUnavailable) rec.priceCheck = 'unverified: active Master unavailable';
  else try { verifyPrices(q, rec, activePrices); } catch (x) { rec.priceCheck = 'unverified: check failed (' + clean(x && x.message, 80) + ')'; }
  if (priceUnavailable || /^MISMATCH/.test(rec.priceCheck)) rec.subject = '[CHECK PRICE] ' + rec.subject;
  // Requesting setup without picking a start date requires explicit service intent.
  if (!pricingOnly(rec.contact.timing) && ((q.cardConsent?.requestService === true && q.cardConsent.accepted === true) ||
      (q.serviceRequested === true && rec.lines.some(l=>l.kind==='priced' && l.id)))) rec.serviceRequested = true;
  const hold = paidWorkHold(rec);
  if (hold) {
    rec.paidWorkHold = hold;
    rec.subject = (rec.subject.slice(0,170) + ' [PAID WORK ON HOLD]');
  }
  // An enquiry never accepts paid work. Derive the office requirement here, even on
  // mixed requests, independently of the customer's optional early setup or a client flag.
  if (!pricingOnly(rec.contact.timing) && rec.lines.some(l =>
      l.id && l.id !== 'drainage' && ['priced','quickCheck','siteVisit'].includes(l.kind))) {
    rec.paymentPolicy = {
      requiredAt: 'homeworks-paid-estimate-acceptance', method: 'card',
      requiredForFreeVisit: false, verifyBeforePaidWork: true
    };
  }
  rec.pairs = normalizePairs(q.pairs, rec.lines, activePrices);
  rec.resume = resumeLink(q, rec, activePrices);
  rec.text = (rec.text + '\nPrice check (server): ' + (rec.priceCheck === 'ok' ? 'OK, matches price list ' + activePrices.built : rec.priceCheck.replace(/^MISMATCH/, 'DO NOT CONFIRM THIS PRICE YET')) ).slice(0, 6400);
  if (rec.lines.length && rec.lines.every(l => l.kind === 'outside')) rec.text += '\nSERVICE AREA REVIEW: enquiry only. Do not promise pricing, a visit or service until coverage is confirmed.';
  if (rec.serviceRequested && !q.cardConsent) rec.text += '\nSERVICE REQUESTED, no card yet. Prepare the draft estimate; Homeworks asks for the card when they accept.';
  if (hold) rec.text += '\nPAID WORK ON HOLD. Free assessment only if requested. Verify a current card and accepted estimate in Homeworks before dispatch.';
  else if (rec.paymentPolicy) rec.text += '\nPaid work only — require a saved card at Homeworks acceptance. Verify before dispatch. Free assessments need no card.';
  // site-visit window: only for quotes with a project to price on site, only a window currently on offer
  const file = `leads/quotes/${rec.receivedAt.slice(0, 7)}/${rec.ref}.json`;
  const want = !pricingOnly(rec.contact?.timing) && q.visit && typeof q.visit === 'object' ? { date: clean(q.visit.date, 10), part: clean(q.visit.part, 4) } : null;
  // The website calendar is exclusively for assessments. A paid line or a
  // browser-supplied label alone can never reserve time for paid work.
  const assessment = rec.lines.some(l => {
    const o=activePrices.offerings.find(item=>item.id===l.id);
    return l.kind==='siteVisit' && o && ((o.book && !o.photo) || l.answersNeed==='site visit');
  });
  if (want && assessment) {
    // An existing mixed request can only resume the original consent and
    // original window. Never make another calendar claim on a retry.
    const splitRetry=Array.isArray(q.cardConsent?.pricedServices);
    const previous = await findVisit(env, repo, file, rec, want).catch(() => 'unknown');
    if (typeof previous==='boolean' && splitRetry) {
      const old=(await readRecord(env,repo,file).catch(()=>null))?.rec;
      if(!old?.serviceSplit||old.visit?.date!==want.date||old.visit?.part!==want.part||
          old.suppressed||old.deleted||old.withdrawn)return json({ok:false,error:'cannot resume'},409);
      rec.visit=old.visit;
    } else if(q.resumeCard===true) return json({ok:false,error:'cannot resume'},409);
    else if (OCQ.visitWindows(activePrices).some(w => w.date === want.date && w.part === want.part)) {
      if (typeof previous === 'boolean') return json({ ok: true, ref, text: 'skipped', visitHeld: previous });
      const got = trusted && previous !== 'unknown'
        ? await claimSlot(env, repo, want.date, want.part, rec.ref).catch(() => 'error') : 'review';
      if (got === 'full') return json({ ok: false, error: 'window full', slots: await slotList(env, repo).catch(() => null) }, 409);
      rec.visit = { date: want.date, part: want.part, label: OCQ.visitLabel(activePrices, want.date, want.part), held: got === 'ok' };
      rec.subject = (rec.subject + ' — visit ' + rec.visit.label + (rec.visit.held ? '' : ' (NOT HELD, confirm)')).slice(0, 260);
    } else return json({ ok: false, error: 'window closed', slots: await slotList(env, repo).catch(() => null) }, 409);
  }
  const split=priceUnavailable?null:splitScope(rec,q,activePrices);
  if(split)rec.serviceSplit=split;
  // Save consent + a durable office hold with the lead, before any CRM/Stripe operation.
  try { if (!priceUnavailable) { const card = await reserveCard(env, request, rec, q, activePrices.built); if (card) rec.cardSetup = card; } } catch { /* ordinary lead remains available */ }
  try{
    if(!priceUnavailable && !rec.cardSetup && q.cardConsent && !hp){
      const marker=await cardRetryMarker(env,request,rec,q);
      if(marker)rec.cardRetry=marker;
    }
  }catch{/* Ordinary capture remains independent. */}
  // A resume is never permission to create a replacement for a missing file.
  const resume=q.resumeCard===true;
  if(resume && (!q.cardConsent||(rec.visit&&!rec.serviceSplit)))return json({ok:false,error:'invalid resume'},400);
  const ok = resume?'dup':await put(env, repo, file, `Instant quote ${rec.ref}`, rec, false);
  if (ok !== true && ok !== 'dup') return json({ ok: false, error: 'store failed ' + ok }, 502);
  // a repeat send of a quote already filed never texts the customer a second time
  // A retry may have a fresh verification result. Only confirm a hold on the
  // exact window saved by the original request. Never send a second text.
  const text = ok === true && trusted && !q.cardConsent && !rec.cardSetup && rec.visit?.held !== false ? await textBack(env, request, rec) : 'skipped';
  const visitHeld = ok === 'dup' && rec.visit
    ? (await findVisit(env, repo, file, rec, want).catch(() => false)) === true : rec.visit?.held;
  // Preserve lead filing even if the optional receipt hint cannot be evaluated.
  let nativeReview = false;
  try { nativeReview = !priceUnavailable && !rec.paidWorkHold && nativeReviewEligible(env, rec, q, ok, activePrices.built); } catch { /* do not fail a saved lead */ }
  let cardSetup = null, retryCheck=false;
  try {
    if(rec.cardSetup||rec.cardRetry){
      const old=ok===true?null:await readRecord(env,repo,file);
      let filed=ok===true?rec:old?.rec;
      if(rec.cardSetup && old?.sha && old.rec?.cardRetry) {
        const next=await retryCardRecord(old.rec,rec);
        if(next && await putVersion(env,repo,file,'Complete challenge on the original card request',next,old.sha)===true)filed=next;
      }
      if(rec.cardSetup)cardSetup=await receiptCard(filed,q,rec);
      retryCheck=!!rec.cardRetry && !!filed?.cardRetry && filed.cardRetry.expires>Date.now() &&
        (filed.cardRetry.proofHash===rec.cardRetry.proofHash||filed.cardRetry.officeReopen===true);
    }
  }catch{/* no trusted receipt, no email or checkout */}
  if(resume&&!cardSetup&&!retryCheck)return json({ok:false,error:'cannot resume'},409);
  return json({ ok: true, ref: rec.ref, text, visitHeld, ...(retryCheck?{retryCheck:true}:{}), ...(nativeReview ? { onboarding: 'native-estimate-review' } : {}), ...(cardSetup ? { cardSetup } : {}) });
}

// Cloudflare Turnstile result for this send: 'off' (no secret), 'no token', 'passed' or 'failed verification'. The token
// must be for this host and for the page's own action ('quote' on the instant quote, 'commercial' on the strata page).
async function verifyBot(env, request, q, host, action) {
  if (!env.TURNSTILE_SECRET) return 'off';
  if (typeof q.ts !== 'string' || !q.ts || q.ts.length > 2048) return 'no token';
  const fd = new FormData(); fd.append('secret', env.TURNSTILE_SECRET); fd.append('response', String(q.ts)); const ipx = request.headers.get('cf-connecting-ip'); if (ipx) fd.append('remoteip', ipx);
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 5000);
  const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd, signal: ctl.signal }).then(r => r.ok ? r.json() : null).catch(() => null);
  clearTimeout(tm);
  return v?.success === true && v.hostname === host && v.action === action ? 'passed' : 'failed verification';
}

// ---- strata, commercial and property-manager requests (quote/commercial.html): no prices, a site walk and a written
// proposal. Filed as leads/commercial/<YYYY-MM>/<ref>.json. Every choice must be one of the page's own options (anything
// else is dropped); typed fields are cleaned and capped. Same guards and bot check as a quote; a lead is never dropped
// over the bot check, only flagged.
export const COMMERCIAL = {
  role: ['Strata council member', 'Property manager', 'Business owner or manager', 'Facilities or operations', 'Other'],
  type: ['Strata or HOA', 'Apartment or rental building', 'Commercial or retail', 'Office or industrial', 'Institution or non-profit', 'Other'],
  grounds: ['Small (under a quarter acre)', 'Medium (a quarter acre to 1 acre)', 'Large (1 to 3 acres)', 'Very large (over 3 acres)', 'Not sure'],
  count: ['1 property', '2 to 5 properties', '6 or more properties'],
  wants: ['Regular grounds maintenance', 'Spring and fall cleanups', 'Hedge, shrub and tree pruning', 'Irrigation', 'Landscape improvements or a project', 'Something else', 'Not sure yet'],
  timing: ['Contract starting this spring', 'As soon as possible', 'Budgeting for next year', 'Just gathering prices'],
  approval: ['Council or board vote', 'Property manager decides', 'Owner decides', 'Not sure'],
};
const oneOf = (list, v) => list.includes(clean(v, 80)) ? clean(v, 80) : '';
export function commercialRecord(q, { ref, hp, botCheck, track, postal }, P = PRICES) {
  const c = q.contact || {}, p = q.property || {}, on = P.online || {};
  const pc = postal(p.pc), fsa = pc.slice(0, 3);
  const area = !pc ? '' : (on.localFSA || ['V9P']).includes(fsa) ? 'local' : OCQ.inProjectArea(P, pc) ? 'service area' : 'outside service area';
  const deadline = /^\d{4}-\d{2}-\d{2}$/.test(clean(p.deadline, 10)) ? clean(p.deadline, 10) : '';
  const rec = {
    kind: 'commercial', ref, botCheck: hp ? 'hidden field filled; ' + botCheck : botCheck, receivedAt: new Date().toISOString(),
    contact: { name: clean(c.nm, 120), role: oneOf(COMMERCIAL.role, c.role), organization: clean(c.org, 160), managementCompany: clean(c.mgmt, 160), phone: clean(c.ph, 40), email: clean(c.em, 160) },
    property: { name: clean(p.name, 160), address: clean(p.ad, 240), postal: pc, area, type: oneOf(COMMERCIAL.type, p.type), units: num(p.units, 5000), grounds: oneOf(COMMERCIAL.grounds, p.grounds), count: oneOf(COMMERCIAL.count, p.count) },
    wants: (Array.isArray(q.wants) ? q.wants : []).slice(0, 10).map(w => oneOf(COMMERCIAL.wants, w)).filter((w, i, a) => w && a.indexOf(w) === i),
    timing: oneOf(COMMERCIAL.timing, q.timing), proposalDue: deadline, approval: oneOf(COMMERCIAL.approval, q.approval), needsInsuranceDocs: q.insurance === true,
    notes: clean(q.notes, 2000), track, page: clean(q.page, 200), country: '',
  };
  if (rec.property.units === 0) rec.property.units = null;
  // OC-17: what to check before a site walk or a permanent property record (the office verifies; nothing is refused for it)
  rec.verify = [!pc && 'no postal code: confirm where the property is', area === 'outside service area' && 'outside our service area: check whether we can help before promising a walk',
    rec.property.address && !/\d/.test(rec.property.address) && 'no street number: confirm the address before a visit or a property record',
    !rec.property.address && 'no street address: confirm the address before a visit or a property record'].filter(Boolean);
  rec.inArea = area === 'local' || area === 'service area';
  const who = rec.contact.organization || rec.property.name || rec.contact.name;
  rec.subject = ((rec.verify.length ? '[VERIFY] ' : '') + 'Strata / commercial request — ' + who + (rec.property.area === 'outside service area' ? ' (outside our area)' : '')).slice(0, 200);
  // plain-text copy for the office, in sections; empty fields are left out
  const sec = (...a) => a.filter(Boolean).join('\n');
  rec.text = [`STRATA / COMMERCIAL REQUEST ${ref}`,
    sec(`Contact: ${rec.contact.name}${rec.contact.role ? ' (' + rec.contact.role + ')' : ''}`,
      rec.contact.organization && `Organization / strata: ${rec.contact.organization}`, rec.contact.managementCompany && `Management company: ${rec.contact.managementCompany}`,
      rec.contact.phone && `Phone: ${rec.contact.phone}`, rec.contact.email && `Email: ${rec.contact.email}`),
    sec(`Property: ${[rec.property.name, rec.property.address, rec.property.postal].filter(Boolean).join(', ')}${area ? ' (' + area + ')' : ''}`,
      rec.property.type && `Type: ${rec.property.type}`, rec.property.units && `Units: ${rec.property.units}`, rec.property.grounds && `Grounds: ${rec.property.grounds}`, rec.property.count && `Properties: ${rec.property.count}`),
    sec(`Wants: ${rec.wants.join('; ') || 'not given'}`, rec.timing && `Timing: ${rec.timing}`, rec.proposalDue && `Proposal due: ${rec.proposalDue}`, rec.approval && `Who approves: ${rec.approval}`,
      rec.needsInsuranceDocs && 'Needs a certificate of insurance and WorkSafeBC clearance with the proposal', rec.notes && `Notes: ${rec.notes}`),
    rec.verify.length ? 'VERIFY FIRST: ' + rec.verify.join('; ') : ''].filter(Boolean).join('\n\n').slice(0, 6000);
  return rec;
}
async function fileCommercial(env, request, q, ctx) {
  const rec = commercialRecord(q, ctx);
  rec.country = (request.cf && request.cf.country) || '';
  if (!rec.contact.name || !(phoneOK(rec.contact.phone) || emailOK(rec.contact.email))) return json({ ok: false, error: 'missing contact' }, 400);
  if (!rec.property.address && !rec.property.name) return json({ ok: false, error: 'missing property' }, 400);
  if (!rec.wants.length && !rec.notes) return json({ ok: false, error: 'missing scope' }, 400);   // a service, Not sure yet, or a description
  const ok = await put(env, ctx.repo, `leads/commercial/${rec.receivedAt.slice(0, 7)}/${rec.ref}.json`, `Strata/commercial request ${rec.ref} — ${rec.contact.name}`, rec, false);
  if (ok !== true && ok !== 'dup') return json({ ok: false, error: 'store failed ' + ok }, 502);
  const text = ok === true ? await textBack(env, request, rec, ctx.hp) : 'skipped';
  return json({ ok: true, ref: rec.ref, text, inArea: rec.inArea });
}

// ---- text-back: right after a lead is filed, one text from the Quo business number (needs the secret QUO_API_KEY; optional
// QUO_FROM, default the office line, and QUO_API_URL). The customer replies in that Quo thread, photos included, so the office
// sees them with the conversation. Never for a lead that may be spam (hidden field filled, bot check failed), only to a
// North American number, at most 30 texts an hour from the whole site. A failed text never affects the lead.
// Returns 'sent', 'off' (no key), 'skipped' or 'failed <reason>'.
export function textBackMessage(rec, P = PRICES) {
  if (rec.kind === 'commercial') {
    const f = (String(rec.contact.name || '').trim().split(/\s+/)[0] || '').replace(/[^A-Za-zÀ-ÿ'-]/g, '').slice(0, 20);
    return `Hi${f ? ' ' + f : ''}, it's Outside Concepts Landscaping. Thanks for your request (${rec.ref}). We'll call within one business day to set up a site walk, then send a written proposal. Questions? Reply here anytime.`;
  }
  const first = (String(rec.contact.name || '').trim().split(/\s+/)[0] || '').replace(/[^A-Za-zÀ-ÿ'-]/g, '').slice(0, 20);
  const name = s => (P.offerings.find(o => o.id === s.id) || {}).name || '';
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const photos = rec.lines.filter(l => l.kind === 'quickCheck').map(l => name(l).toLowerCase()).filter(Boolean);
  const visit = rec.lines.some(l => l.kind === 'siteVisit'), outside = rec.lines.length && rec.lines.every(l => l.kind === 'outside');
  const priced = rec.lines.some(l => l.kind === 'priced');
  const out = [`Hi${first ? ' ' + first : ''}, it's Outside Concepts Landscaping.`];
  if (rec.visit && rec.visit.label) out.push(`Thanks for booking a site visit for ${rec.visit.label}. We'll text to confirm your arrival time.`);
  else if (visit) out.push(`Thanks for booking a site visit (${rec.ref}). We'll text you to set a time.`);
  else out.push(`Thanks for your ${outside ? 'enquiry' : priced && !photos.length ? 'quote request' : 'request'} (${rec.ref}).`);
  if (photos.length) out.push(`To price your ${list(photos)}, reply here with 3–4 photos of the work area. We'll text your price within one business day.`);
  else if (visit) out.push('Photos of the area help us prepare: just reply here.');
  else if (priced) out.push("We'll review your enquiry within one business day. No work is booked. Questions? Reply here anytime.");
  else out.push("We'll get back to you within one business day. Questions? Reply here anytime.");
  return out.join(' ');
}
export const mobileE164 = v => { const d = String(v || '').replace(/\D/g, ''); const n = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(n) ? '+1' + n : ''; };
async function textBack(env, request, rec) {
  if (!env.QUO_API_KEY) return 'off';
  if (rec.botCheck !== 'passed') return 'skipped';
  const to = mobileE164(rec.contact.phone); if (!to) return 'skipped';
  if (typeof caches !== 'undefined' && await limited(request, 'text-all', 30, true)) return 'skipped';
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(env.QUO_API_URL || 'https://api.openphone.com/v1/messages', { method: 'POST', signal: ctl.signal,
      headers: { Authorization: String(env.QUO_API_KEY).trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: textBackMessage(rec).slice(0, 1600), from: env.QUO_FROM || '+17789091136', to: [to] }) });
    return r.ok ? 'sent' : 'failed ' + r.status;
  } catch (x) { return 'failed ' + (x && x.name === 'AbortError' ? 'timeout' : 'network'); } finally { clearTimeout(tm); }
}

// Recompute every priced line from the published price list and compare with what the page sent.
// Files the server's figures (price, hours per Homeworks item, first-cut extra, totals incl. GST) and sets rec.priceCheck:
// "ok", "MISMATCH: …" (page and server disagree: tampered page, stale price list or a bug) or "unverified: …".
const LIMIT = { area: 100000, len: 5000, count: 200, zones: 60 };
const TIER_CODE = Object.fromEntries(Object.entries(OCQ.TIER_NAME).map(([k, v]) => [v, k]));
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
// Use the same cent rounding as the amount shown to the customer. Multiplying
// the subtotal by 1.05 separately can round half-cents in the other direction.
function billed(subtotal, rate) {
  const gst = OCQ.gstOf(subtotal, rate);
  return { subtotal, gst, total: (Math.round(subtotal * 100) + Math.round(gst * 100)) / 100 };
}
export function verifyPrices(q, rec, P = PRICES) {
  const raw = Array.isArray(q.lines) ? q.lines.slice(0, 30) : [];
  const pcode = rec.contact ? rec.contact.postal : rec.postal || '';
  const on = P.online || {}, fsa = pcode.slice(0, 3);
  const local = !!fsa && (on.localFSA || ['V9P']).includes(fsa);
  const issues = [];
  if (rec.local !== local) issues.push('page said ' + (rec.local ? 'local' : 'not local') + ' for ' + (pcode || 'no postal code'));
  const inProject = OCQ.inProjectArea(P, pcode);
  // free site visits everywhere projects are taken while online.assessFree is on; otherwise free in the local area only
  rec.local = local; rec.freeVisit = (!!on.assessFree && (local || inProject)) || (local && !!on.assessFreeLocal);
  if (clean(q.priceList, 20) !== P.built) issues.push('page used price list ' + (clean(q.priceList, 20) || '?') + ', current is ' + P.built);
  // Coverage is derived from the postal code. An outside-area enquiry survives; no price or visit is promised.
  if (pcode && !local && !inProject) {
    const outside = [];
    for (const out of rec.lines) {
      if (!P.offerings.some(o => o.id === out.id)) continue;
      if (out.kind !== 'outside') issues.push(out.id + ': outside service area; confirm coverage');
      Object.assign(out,{kind:'outside', price:null, parts:[], firstCutExtra:null});
      delete out.range; delete out.startsAt; delete out.includedIn;
      outside.push(out.id);
    }
    rec.outsideArea = [...new Set(outside)];
    rec.siteVisit = []; rec.quickCheck = [];
  }
  // Legacy ranges and historical starters are not verified full-job budgets.
  // Keep the enquiry and its actual measurements. Never confirm, replace or
  // silently reintroduce stale prices left in an older browser/tab.
  rec.lines.forEach(out => {
    if (out.range != null) { issues.push(out.id + ': unverified budget example; confirm scope and full price'); delete out.range; }
    if (out.startsAt != null) { issues.push(out.id + ': project example differs; historical starting price on hold'); delete out.startsAt; }
  });
  if (!raw.some(l => l && (l.kind === 'priced' || l.kind === 'quickCheck' || l.kind === 'included'))) { rec.priceCheck = issues.length ? 'MISMATCH: ' + issues.join('; ') : 'ok'; return rec; }
  if (!q.f || typeof q.f !== 'object') { rec.priceCheck = 'unverified: sent from an older copy of the page'; return rec; }
  const E = OCE.Engine(P), f = {};
  for (const k of Object.keys(P.factors || {})) if (typeof q.f[k] === 'string' && Object.prototype.hasOwnProperty.call(P.factors[k], q.f[k])) f[k] = q.f[k];
  const lines = [];
  // a yearly plan already includes these visits (by level): never charged twice
  // A plan routed to photos covers the same visits without becoming an instant price.
  // Never allow covered() to fall back to the first tier for a missing or inconsistent level.
  const plans = (P.online || {}).covers || {};
  const coverage = rec.lines.map((l, i) => {
    if (!Object.hasOwn(plans, l.id)) return { id: l.id };
    if (l.kind !== 'priced' && l.kind !== 'quickCheck') return null;
    const tier = TIER_CODE[l.tier], input = raw[i] || {};
    if (!tier || !Object.hasOwn(plans[l.id], tier) || (input.t && input.t !== tier)) {
      issues.push(l.id + ': confirm plan level');
      return null;
    }
    return { id: l.id, tier };
  }).filter(Boolean);
  const cov = OCQ.covered(P, coverage);
  // OC-08: a visit the page shows as included in a yearly plan must really be included by a plan on this request
  rec.lines.forEach(out => { if (out.kind !== 'included') return; Object.assign(out, { price: null, parts: [], tier: '' });
    if (cov[out.id]) out.includedIn = cov[out.id]; else { issues.push(out.id + ': shown as included, but no plan on this request includes it'); out.includedIn = null; } });
  raw.forEach((l, i) => {
    const out = rec.lines[i]; l = l || {};
    if (out.kind === 'unknown' && (l.kind === 'priced' || l.kind === 'quickCheck')) { issues.push('a service the price list does not have was dropped'); return; }
    if (out.kind !== 'priced' && out.kind !== 'quickCheck') return;
    const o = P.offerings.find(x => x.id === out.id);
    // photo-quoted services the office prices from photos: no online price to check (and never an instant price)
    if (o && o.photo && out.kind === 'priced') issues.push(o.id + ': priced from photos, not online');
    if (o && o.photo && o.book) { out.kind = 'quickCheck'; out.price = null; out.parts = []; return; }
    if (!o || o.book) { issues.push(out.id + ': not a service priced online'); out.price = null; out.parts = []; return; }
    if (out.kind === 'priced' && !local) issues.push(o.id + ': instant price outside the local area');
    if (out.kind === 'priced' && out.answersNeed) issues.push(o.id + ': answers need ' + out.answersNeed + ', not an instant price');
    // OC-02: priced from photos with the size not known ("Not sure"): nothing to verify and no price to file. It needs
    // measuring, which is not a failed price check; the rest of the request stays actionable. Instant prices stay strict.
    if (out.kind === 'quickCheck' && (l.q == null || l.q === '')) { Object.assign(out, { q: null, unit: '', price: null, parts: [], firstCutExtra: null, needsMeasurement: true }); return; }
    if (out.kind === 'priced' && cov[o.id]) { issues.push(o.id + ': included in the ' + cov[o.id] + ' plan, not charged twice'); out.price = null; out.parts = []; out.includedIn = cov[o.id]; return; }
    const t = o.fam ? (o.tiers[l.t] ? l.t : TIER_CODE[out.tier]) : 'X';
    if (o.fam && !o.tiers[t]) { issues.push(o.id + ': unknown level'); out.price = null; out.parts = []; return; }
    const qty = Math.round(+l.q);
    if (!(qty >= 1 && qty <= (LIMIT[o.m] || 100000))) { issues.push(o.id + ': size out of range'); out.price = null; out.parts = []; return; }
    if (OCQ.largeLawn(o.id, qty)) {
      if(out.kind==='priced')issues.push(o.id + ': large lawn requires review');
      Object.assign(out,{kind:'quickCheck',q:qty,price:null,parts:[],firstCutExtra:null,answersNeed:'photos'});
      rec.quickCheck=[...new Set([...rec.quickCheck,o.id])];
      return;
    }
    const first = l.first === true || (l.first == null && +l.firstCutExtra > 0);
    const s = OCQ.line(E, o, t, qty, f, { first, freq: out.freq === '2w' ? '2w' : '1w', times: out.times });
    const price = s.unit != null ? s.unit : s.sell, extra = s.first && s.firstSell ? r2(s.firstSell - s.sell) : null;
    if (out.price == null || Math.abs(out.price - price) > 0.01) { issues.push(o.id + ': page ' + (out.price == null ? 'sent no price' : '$' + out.price.toFixed(2)) + ', price list $' + price.toFixed(2)); out.pagePrice = out.price; }
    if (Math.abs((out.firstCutExtra || 0) - (extra || 0)) > 0.01) issues.push(o.id + ': first-cut extra differs');
    Object.assign(out, { q: qty, tier: OCQ.TIER_NAME[t] || '', price, firstCutExtra: extra, parts: s.parts });
    if (out.kind === 'quickCheck') s.check = true;
    lines.push(s);
  });
  const T = OCQ.totals(P, lines);
  // totals incl. GST as the customer saw them (only instant-priced lines count)
  rec.totals = { perVisit: T.visit.total || null, firstVisit: T.visit.firstExtra ? T.visit.firstTotal : null, oneTime: T.once.total || null, minimumTopUp: T.once.minTop || null };
  // OC-01: the minimum charge as its own taxable line for the office estimate, and the figures to reconcile that estimate
  // against, by billing period, from this same calculation (never re-added from the parts by whoever builds the estimate)
  const fl = OCQ.floorOf(P, lines);
  rec.adjustments = T.once.minTop ? [{ kind: 'minimum', name: 'Minimum charge adjustment' + (fl.sid && fl.name ? ' (a visit with ' + String(fl.name).toLowerCase() + ')' : ''),
    price: T.once.minTop, quantity: 1, per: 'once', taxable: true }] : [];
  const yearly = r2(T.once.lines.filter(l => l.per === 'year').reduce((a, l) => a + l.sell, 0));
  rec.billing = {
    oneTime: { services: r2(T.once.sub - yearly), minimumAdjustment: T.once.minTop || 0, yearly, subtotal: T.once.pre, gst: T.once.gst, total: T.once.total },
    perVisit: { subtotal: T.visit.sub, gst: T.visit.gst, total: T.visit.total },
    firstVisitExtra: billed(T.visit.firstExtra || 0, P.gst),
  };
  // what the office's draft estimate must add up to: every priced line once (price x visits), the first-cut extra, the adjustment
  const estSub = r2(T.once.pre + T.visit.sub + (T.visit.firstExtra || 0));
  rec.estimateCheck = { ...billed(estSub, P.gst), adjustmentLines: rec.adjustments.length };
  rec.priceCheck = issues.length ? 'MISMATCH: ' + issues.join('; ').slice(0, 600) : 'ok';
  return rec;
}

// write one file to the leads repo; upsert replaces an existing file (needs its sha)
// ---- site-visit windows: leads/slots.json = { "<date>|<window>": ["<quote ref>", …] }
const GH = env => ({ Authorization: 'Bearer ' + String(env.GITHUB_TOKEN).trim(), Accept: 'application/vnd.github+json', 'User-Agent': 'oc-instant-quote', 'X-GitHub-Api-Version': '2022-11-28' });
function readJsonFile(content) {
  const buffer = Uint8Array.from(atob(content), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(buffer));
}
// write one record only if it is still the version read (sha), or new (no sha): true, or the HTTP status (409/422 = changed)
async function putVersion(env, repo, file, message, rec, sha) {
  const body = { message, content: b64(JSON.stringify(rec, null, 1)) }; if (sha) body.sha = sha;
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/contents/${file}`, { method: 'PUT', headers: GH(env), body: JSON.stringify(body) });
    return r.ok ? true : r.status;
  } catch (x) { return 'network'; }
}
// a filed record: null when there is none, 'error' when GitHub could not be read (never treated as "none")
async function readRecord(env, repo, file) {
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/contents/${file}`, { headers: GH(env) });
    if (r.status === 404) return null;
    if (!r.ok) return 'error';
    const j = await r.json(); const rec = readJsonFile(String(j.content || '').replace(/\s/g, ''));
    return rec && typeof rec === 'object' && !Array.isArray(rec) ? { rec, sha: j.sha } : 'error';
  } catch (x) { return 'error'; }
}
// null for a new reference, otherwise only return whether this customer's
// original quote holds precisely the requested window. No contact data leaves the worker.
async function findVisit(env, repo, file, rec, want) {
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${file}`, { headers: GH(env) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('quote read failed');
  const saved = readJsonFile((await res.json()).content);
  return !!(saved.ref === rec.ref && saved.contact?.phone === rec.contact.phone && saved.contact?.email === rec.contact.email &&
    saved.visit?.held === true && saved.visit.date === want.date && saved.visit.part === want.part);
}
async function readSlots(env, repo) {
  const r = await fetch(`https://api.github.com/repos/${repo}/contents/leads/slots.json`, { headers: GH(env) });
  if (r.status === 404) return { map: {}, sha: null };
  if (!r.ok) throw new Error('slots read ' + r.status);
  const j = await r.json();
  // Never overwrite availability with an empty calendar after a damaged read.
  const map = readJsonFile(j.content);
  if (!j.sha || !map || typeof map !== 'object' || Array.isArray(map) || !Object.values(map).every(Array.isArray)) throw new Error('invalid calendar');
  return { map, sha: j.sha };
}
const slotCount = (map, key) => Array.isArray(map[key]) ? map[key].length : 0;
// "ok" = this quote holds a spot (also when it already did), "full" = no spot left, "error" = could not be recorded
export async function claimSlot(env, repo, date, part, ref, P = PRICES) {
  const V = (P.online || {}).visits || {}, key = date + '|' + part, cap = V.perWindow || 1;
  for (let attempt = 0; attempt < 4; attempt++) {
    let cur; try { cur = await readSlots(env, repo); } catch (x) { return 'error'; }
    const list = Array.isArray(cur.map[key]) ? cur.map[key] : [];
    if (list.includes(ref)) return 'ok';
    if (Object.values(cur.map).some(refs => refs.includes(ref))) return 'error';
    if (list.length >= cap) return 'full';
    const today = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), next = {};
    Object.keys(cur.map).filter(k => k.slice(0, 10) >= today).sort().forEach(k => { next[k] = cur.map[k]; });   // drop past days
    next[key] = list.concat(ref);
    const body = { message: `Site visit window ${key} held for ${ref}`, content: b64(JSON.stringify(next, null, 1)) }; if (cur.sha) body.sha = cur.sha;
    const r = await fetch(`https://api.github.com/repos/${repo}/contents/leads/slots.json`, { method: 'PUT', headers: GH(env), body: JSON.stringify(body) });
    if (r.ok) return 'ok';
    if (r.status !== 409 && r.status !== 422) return 'error';   // 409/422 = someone else just wrote: read again and retry
  }
  return 'error';
}

async function put(env, repo, path, message, rec, upsert) {
  const url = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'oc-instant-quote', 'X-GitHub-Api-Version': '2022-11-28' };
  const body = { message, content: b64(JSON.stringify(rec, null, 1)) };
  if (upsert) { const g = await fetch(url, { headers }); if (g.ok) { const j = await g.json().catch(() => ({})); if (j.sha) body.sha = j.sha; } }
  const r = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(body) });
  // a repeat send of the same quote (already filed under this reference) counts as filed
  if (!upsert && (r.status === 422 || r.status === 409)) {
    const g = await fetch(url, { headers });
    if (g.ok) return 'dup';
  }
  return r.ok ? true : r.status;
}
// windows on offer with spots left (no personal data)
async function slotList(env, repo) {
  const V = (PRICES.online || {}).visits || {}, cap = V.perWindow || 1, cur = await readSlots(env, repo);
  return OCQ.visitWindows(PRICES).map(w => ({ date: w.date, part: w.part, left: Math.max(0, cap - slotCount(cur.map, w.date + '|' + w.part)) }));
}
// GET /api/quote = health check, safe to be public: ready or not, and with ?check=1 what is wrong (no token details)
export async function onRequestGet({ request, env }) {
  if (new URL(request.url).searchParams.get('slots')) {
    if (!env.GITHUB_TOKEN) return json({ ok: false, error: 'not configured' }, 503);
    if (typeof caches !== 'undefined' && await limited(request, 'slots', 40)) return json({ ok: false, error: 'too many requests' }, 429);
    try { return json({ ok: true, slots: await slotList(env, env.QUOTE_REPO || 'rekkjackson/oc-leads') }); } catch (x) { return json({ ok: false, error: 'slots unavailable' }, 502); }
  }
  let PRICES;
  try { PRICES = await currentPrices(env,request); } catch {return json({ok:false,ready:false},503)}
  const out = { ok: true, filer: '2026-12-26a', textBack: !!env.QUO_API_KEY, priceList: PRICES.built, ready: !!env.GITHUB_TOKEN, botCheck: !!env.TURNSTILE_SECRET };
  if (new URL(request.url).searchParams.get('check') && env.GITHUB_TOKEN) {
    if (typeof caches !== 'undefined' && await limited(request, 'check', 5)) return json({ ok: false, error: 'too many requests' }, 429);
    const repo = env.QUOTE_REPO || 'rekkjackson/oc-leads';
    const r = await fetch(`https://api.github.com/repos/${repo}`, { headers: { Authorization: 'Bearer ' + String(env.GITHUB_TOKEN).trim(), Accept: 'application/vnd.github+json', 'User-Agent': 'oc-instant-quote', 'X-GitHub-Api-Version': '2022-11-28' } });
    const j = await r.json().catch(() => ({}));
    out.canWrite = !!(j.permissions && j.permissions.push);
    out.ready = out.ready && r.ok && out.canWrite;
    out.hint = r.status === 401 ? 'token invalid or expired' : r.status === 404 ? 'token cannot see the leads repo' : !r.ok ? 'GitHub answered ' + r.status : out.canWrite ? 'ok' : 'token needs Contents: Read and write';
  }
  return json(out);
}
export const onRequest = () => json({ ok: false, error: 'POST only' }, 405);

