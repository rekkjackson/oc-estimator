/* On the quote's addresses (oc-quote.pages.dev today, quote.outsideconcepts.ca once the domain is pointed here) the site
   root opens the instant quote (the repo root is the field estimator).
   The customer-facing address serves the instant quote and nothing else: the estimator, the crew apps, the price
   data and the ops scripts in this repo answer 404 there. (They are still served where they are actually used,
   GitHub Pages; this only keeps them off the address customers see.) */
// The estimator at the repo root installs an offline worker (sw.js) that saves pages and serves the saved copies first.
// Anyone who ever opened the bare address on a quote host got that worker, and it then kept showing them an old or mixed
// copy of the quote page. On quote hosts sw.js is therefore replaced by this one, which removes the worker and its saved
// copies and reloads the page. Browsers check sw.js on every visit, so affected phones clean themselves up.
const REMOVE_WORKER = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  try { for (const k of await caches.keys()) await caches.delete(k); } catch (x) {}
  try { await self.clients.claim(); } catch (x) {}
  const open = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  for (const c of open) { try { await c.navigate(c.url); } catch (x) {} }
})()));
`;
const QUOTE_ONLY = [/^\/quote\//, /^\/api\//, /^\/engine\.js$/, /^\/icons\//, /^\/fonts\//, /^\/cdn-cgi\//, /^\/(favicon\.ico|robots\.txt)$/];
// Keep other apps on the shared origin unchanged. Only the first-party
// script tags shipped with the quote can receive this response's nonce.
const quoteScript = /^(?:\.\.\/engine|quote|app|commercial)\.js\?v=\d+$/;
function quotePage(response, preview) {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const nonce = btoa(String.fromCharCode(...bytes));
  // Only the quote scripts, Turnstile and the Pages production analytics tag
  // may use this document's nonce. Keep preview page views out of analytics.
  const policy = [
    "default-src 'self'",
    "script-src 'nonce-" + nonce + "'",
    "script-src-attr 'none'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://*.copilotcrm.com", "font-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com", "frame-src https://challenges.cloudflare.com",
    "frame-ancestors 'self' https://outsideconcepts.ca https://*.outsideconcepts.ca",
    "base-uri 'none'", "form-action 'self'", "object-src 'none'"
  ].join('; ');
  const h = response.headers;
  h.set('Content-Security-Policy', policy);
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  h.set('Cache-Control', 'private, no-store');
  if (preview) h.set('X-Robots-Tag', 'noindex');
  for (const name of ['ETag', 'Last-Modified', 'Content-Length']) h.delete(name);
  if (!response.body) return response;
  return new HTMLRewriter().on('script[src]', {
    element(el) {
      const src = el.getAttribute('src');
      if (quoteScript.test(src)) el.setAttribute('nonce', nonce);
      if (el.hasAttribute('data-cf-beacon') && /^https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js(?:\/[a-z0-9]+)?$/i.test(src)) {
        if (preview) el.remove();
        else el.setAttribute('nonce', nonce);
      }
    }
  }).transform(response);
}

export async function onRequest({ request, next }) {
  const u = new URL(request.url);
  // VALIDATION BRANCH ONLY. Fail closed before routing, even if preview credentials
  // are accidentally present, and even on an unexpected deployment hostname.
  if (u.pathname === '/api' || u.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method)) {
    return new Response(JSON.stringify({ ok: false, error: 'validation preview: submissions disabled' }), {
      status: 403, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-oc-validation': 'read-only' }
    });
  }
  // the quote's own addresses: quote.<company domain> once it exists, and the Cloudflare address in use today
  const h = u.hostname;
  if (!(h.startsWith('quote.') || h === 'oc-quote.pages.dev' || h.endsWith('.oc-quote.pages.dev'))) return next();
  const res = await serve(request, u, next);
  const out = new Response(res.body, res);
  out.headers.set('X-Content-Type-Options', 'nosniff');
  // HTTPS-only quote hosts. Never change HSTS for sibling apps or subdomains.
  if (u.protocol === 'https:') out.headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (u.pathname.startsWith('/quote/') && out.status === 200 &&
      /^text\/html\b/i.test(out.headers.get('Content-Type') || '')) return quotePage(out, h.endsWith('.oc-quote.pages.dev'));
  return out;
}

async function serve(request, u, next) {
  // Return a real robots file on quote hosts instead of the estimator's HTML fallback.
  if (u.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /api/\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
  });
  if (u.pathname === '/sw.js') return new Response(REMOVE_WORKER, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' } });
  if (u.pathname === '/' || u.pathname === '/index.html' || u.pathname === '/quote') return Response.redirect(u.origin + '/quote/' + u.search, 302);
  if (!QUOTE_ONLY.some(re => re.test(u.pathname))) {
    // a person opening any other address here (old bookmark, saved estimator icon, mistyped link) lands on the quote
    // instead of a dead end; files requested by a page still answer 404
    const page = request.method === 'GET' && (request.headers.get('sec-fetch-mode') === 'navigate' || (!request.headers.get('sec-fetch-mode') && (request.headers.get('accept') || '').includes('text/html')));
    if (page) return Response.redirect(u.origin + '/quote/', 302);
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }
  return next();
}
