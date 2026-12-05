/* Cloudflare Pages Function: POST /api/quote — receives a website instant-quote request and files it in the
   PRIVATE repo rekkjackson/oc-leads as leads/quotes/<YYYY-MM>/<ref>.json. The hourly lead intake reads that folder
   and alerts the office. An unfinished quote where the visitor gave an email (kind "partial") is filed as
   leads/partial/<YYYY-MM>/<ref>.json (updated in place, at most a few times) for follow-up. Needs the secret GITHUB_TOKEN: fine-grained, Contents read/write on oc-leads ONLY (never a
   token that can reach payroll data). Optional QUOTE_REPO overrides the repo.
   Guards: same-site Origin only, JSON only, 12 KB max, hidden honeypot field (flagged, not dropped), 4 s minimum fill time,
   5 requests per 10 minutes per visitor (per Cloudflare location). No IP address is stored. */
const MAX = 32000;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const clean = (v, n = 300) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const b64 = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o); };

// one chosen service as filed for the office systems; numbers only where numbers belong
const num = (v, max = 1e6) => { const n = +v; return isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null; };
const cleanLine = l => { l = l || {}; const o = { id: clean(l.id, 20), kind: ['priced', 'quickCheck', 'siteVisit', 'outside'].includes(l.kind) ? l.kind : 'unknown', name: clean(l.name, 80), tier: clean(l.tier, 20), q: num(l.q), unit: clean(l.unit, 20), per: clean(l.per, 10) };
  if (o.kind === 'priced' || o.kind === 'quickCheck') { o.freq = ['1w', '2w'].includes(l.freq) ? l.freq : null; o.times = l.times === 2 ? 2 : 1; o.price = num(l.price, 100000); o.firstCutExtra = num(l.firstCutExtra, 100000); o.seasonVisits = num(l.seasonVisits, 60);
    o.parts = Array.isArray(l.parts) ? l.parts.slice(0, 6).map(p => ({ itemId: Number.isInteger(+p.itemId) ? +p.itemId : null, price: num(p.price, 100000), hours: num(p.hours, 1000) })) : []; }
  return o; };

async function limited(request) {
  // small per-visitor limit using the edge cache (no extra setup needed)
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const key = new Request('https://rate.limit/quote/' + encodeURIComponent(ip));
  const cache = caches.default, hit = await cache.match(key);
  const n = hit ? (+(await hit.text()) || 0) + 1 : 1;
  await cache.put(key, new Response(String(n), { headers: { 'cache-control': 'max-age=600' } }));
  return n > 5;
}

export async function onRequestPost({ request, env }) {
  if (!env.GITHUB_TOKEN) return json({ ok: false, error: 'not configured' }, 503);
  // browsers always send Origin on a POST; scripts without one, or from another site, are refused
  const origin = request.headers.get('origin');
  let sameSite = false; try { sameSite = !!origin && new URL(origin).host === new URL(request.url).host; } catch { sameSite = false; }
  if (!sameSite) return json({ ok: false, error: 'forbidden' }, 403);
  if (!/^application\/json/i.test(request.headers.get('content-type') || '')) return json({ ok: false, error: 'bad request' }, 415);
  if (typeof caches !== 'undefined' && await limited(request)) return json({ ok: false, error: 'too many requests' }, 429);
  const raw = await request.text();
  if (raw.length > MAX) return json({ ok: false, error: 'too large' }, 413);
  let q; try { q = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad request' }, 400); }
  // spam guards: hidden field must stay empty; a real person takes more than 4 s to fill the form
  // a filled hidden field is filed and flagged, never dropped: browser autofill can fill it for a real customer
  const hp = !!q.botcheck;
  if (typeof q.elapsedMs === 'number' && q.elapsedMs < 4000) return json({ ok: false, error: 'too fast' }, 429);
  const ref = /^OCQ-\d{6}-[A-Z0-9]{4}$/.test(q.ref || '') ? q.ref : 'OCQ-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
  const postal = v => { const m = clean(v, 10).toUpperCase().replace(/\s+/g, '').match(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/); return m ? m[1] + ' ' + m[2] : ''; };
  const track = Object.fromEntries(Object.entries(q.track || {}).slice(0, 8).map(([k, v]) => [clean(k, 30), clean(v, 80)]));
  const repo = env.QUOTE_REPO || 'rekkjackson/oc-leads';
  if (q.kind === 'partial') {
    const email = clean(q.email, 160);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return json({ ok: false, error: 'missing email' }, 400);
    const rec = { kind: 'partial', ref, hiddenFieldFilled: hp, wantsCopy: q.wantsCopy === true, savedAt: new Date().toISOString(), email, postal: postal(q.postal), area: clean(q.area, 80), marketing: q.marketing === true,
      total: clean(q.total, 60), text: clean(q.text, 3000), track, page: clean(q.page, 200), priceList: clean(q.priceList, 20), country: (request.cf && request.cf.country) || '' };
    const ok = await put(env, repo, `leads/partial/${rec.savedAt.slice(0, 7)}/${ref}.json`, `Unfinished quote ${ref}`, rec, true);
    return ok === true ? json({ ok: true, ref }) : json({ ok: false, error: 'store failed ' + ok }, 502);
  }
  // bot check never blocks a lead: the result is filed with it and the office treats a failure as possible spam
  let botCheck = 'off';
  if (env.TURNSTILE_SECRET) {
    if (!q.ts) botCheck = 'no token';
    else {
      const fd = new FormData(); fd.append('secret', env.TURNSTILE_SECRET); fd.append('response', String(q.ts)); const ipx = request.headers.get('cf-connecting-ip'); if (ipx) fd.append('remoteip', ipx);
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 5000);
      const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd, signal: ctl.signal }).then(r => r.json()).catch(() => ({ success: false, 'error-codes': ['verify unreachable'] }));
      clearTimeout(tm);
      botCheck = v.success ? 'passed' : 'failed ' + ((v['error-codes'] || []).join(',') || '');
    }
  }
  const c = q.contact || {};
  const rec = {
    kind: 'quote', ref, botCheck: hp ? 'hidden field filled; ' + botCheck : botCheck,
    receivedAt: new Date().toISOString(),
    subject: clean(q.subject, 200),
    contact: { name: clean(c.nm, 120), phone: clean(c.ph, 40), email: clean(c.em, 160), address: clean(c.ad, 240), postal: postal(c.pc), area: clean(q.area, 80), timing: clean(c.wh, 60), notes: clean(c.nt, 2000) },
    marketing: q.marketing === true,
    siteVisit: Array.isArray(q.book) ? q.book.slice(0, 20).map(x => clean(x, 20)) : [],
    lines: Array.isArray(q.lines) ? q.lines.slice(0, 30).map(cleanLine) : [],
    quickCheck: Array.isArray(q.check) ? q.check.slice(0, 20).map(x => clean(x, 20)) : [],
    local: q.local === true,
    freeVisit: q.freeVisit === true,
    outsideArea: Array.isArray(q.outside) ? q.outside.slice(0, 20).map(x => clean(x, 20)) : [],
    text: clean(q.text, 6000),
    track,
    page: clean(q.page, 200), priceList: clean(q.priceList, 20),
    country: (request.cf && request.cf.country) || '',
  };
  if (!rec.contact.name || !(rec.contact.phone || rec.contact.email)) return json({ ok: false, error: 'missing contact' }, 400);
  const ok = await put(env, repo, `leads/quotes/${rec.receivedAt.slice(0, 7)}/${rec.ref}.json`, `Instant quote ${rec.ref} — ${rec.contact.name}`, rec, false);
  if (ok !== true) return json({ ok: false, error: 'store failed ' + ok }, 502);
  return json({ ok: true, ref: rec.ref });
}

// write one file to the leads repo; upsert replaces an existing file (needs its sha)
async function put(env, repo, path, message, rec, upsert) {
  const url = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'oc-instant-quote', 'X-GitHub-Api-Version': '2022-11-28' };
  const body = { message, content: b64(JSON.stringify(rec, null, 1)) };
  if (upsert) { const g = await fetch(url, { headers }); if (g.ok) { const j = await g.json().catch(() => ({})); if (j.sha) body.sha = j.sha; } }
  const r = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(body) });
  // a repeat send of the same quote (already filed under this reference) counts as filed
  if (!upsert && r.status === 422) { const g = await fetch(url, { headers }); if (g.ok) return true; }
  return r.ok ? true : r.status;
}
// GET /api/quote = health check, safe to be public: ready or not, and with ?check=1 what is wrong (no token details)
export async function onRequestGet({ request, env }) {
  const out = { ok: true, filer: '2026-12-05a', ready: !!env.GITHUB_TOKEN, botCheck: !!env.TURNSTILE_SECRET };
  if (new URL(request.url).searchParams.get('check') && env.GITHUB_TOKEN) {
    if (typeof caches !== 'undefined' && await limited(request)) return json({ ok: false, error: 'too many requests' }, 429);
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
