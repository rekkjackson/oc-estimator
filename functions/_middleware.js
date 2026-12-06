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
export async function onRequest({ request, next }) {
  const u = new URL(request.url);
  // the quote's own addresses: quote.<company domain> once it exists, and the Cloudflare address in use today
  const h = u.hostname;
  if (!(h.startsWith('quote.') || h === 'oc-quote.pages.dev' || h.endsWith('.oc-quote.pages.dev'))) return next();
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
