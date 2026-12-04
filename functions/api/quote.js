/* Cloudflare Pages Function: POST /api/quote — receives a website instant-quote request and files it in the
   PRIVATE repo rekkjackson/oc-leads as leads/quotes/<YYYY-MM>/<ref>.json. The hourly lead intake reads that folder
   and alerts the office. Needs the secret GITHUB_TOKEN: fine-grained, Contents read/write on oc-leads ONLY (never a
   token that can reach payroll data). Optional QUOTE_REPO overrides the repo.
   Guards: same-site Origin only, JSON only, 12 KB max, hidden honeypot field, 4 s minimum fill time,
   5 requests per 10 minutes per visitor (per Cloudflare location). No IP address is stored. */
const MAX = 12000;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const clean = (v, n = 300) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const b64 = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o); };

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
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return json({ ok: false, error: 'forbidden' }, 403);
  if (!/^application\/json/i.test(request.headers.get('content-type') || '')) return json({ ok: false, error: 'bad request' }, 415);
  if (typeof caches !== 'undefined' && await limited(request)) return json({ ok: false, error: 'too many requests' }, 429);
  const raw = await request.text();
  if (raw.length > MAX) return json({ ok: false, error: 'too large' }, 413);
  let q; try { q = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad request' }, 400); }
  // spam guards: hidden field must stay empty; a real person takes more than 4 s to fill the form
  if (q.botcheck) return json({ ok: true, ref: 'OCQ-0' });
  if (typeof q.elapsedMs === 'number' && q.elapsedMs < 4000) return json({ ok: false, error: 'too fast' }, 429);
  const c = q.contact || {};
  const rec = {
    ref: /^OCQ-\d{6}-[A-Z0-9]{4}$/.test(q.ref || '') ? q.ref : 'OCQ-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
    receivedAt: new Date().toISOString(),
    subject: clean(q.subject, 200),
    contact: { name: clean(c.nm, 120), phone: clean(c.ph, 40), email: clean(c.em, 160), address: clean(c.ad, 240), town: clean(q.town, 60), timing: clean(c.wh, 60), notes: clean(c.nt, 2000) },
    text: clean(q.text, 6000),
    track: Object.fromEntries(Object.entries(q.track || {}).slice(0, 8).map(([k, v]) => [clean(k, 30), clean(v, 80)])),
    page: clean(q.page, 200), priceList: clean(q.priceList, 20),
    country: (request.cf && request.cf.country) || '',
  };
  if (!rec.contact.name || !(rec.contact.phone || rec.contact.email)) return json({ ok: false, error: 'missing contact' }, 400);
  const repo = env.QUOTE_REPO || 'rekkjackson/oc-leads';
  const path = `leads/quotes/${rec.receivedAt.slice(0, 7)}/${rec.ref}.json`;
  const r = await fetch(`https://api.github.com/repos/${repo}/contents/${path}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'oc-instant-quote', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ message: `Instant quote ${rec.ref} — ${rec.contact.name}`, content: b64(JSON.stringify(rec, null, 1)) }),
  });
  if (!r.ok) return json({ ok: false, error: 'store failed ' + r.status }, 502);
  return json({ ok: true, ref: rec.ref });
}
export const onRequest = () => json({ ok: false, error: 'POST only' }, 405);
