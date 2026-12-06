/* On the quote's addresses (oc-quote.pages.dev today, quote.outsideconcepts.ca once the domain is pointed here) the site
   root opens the instant quote (the repo root is the field estimator).
   The customer-facing address serves the instant quote and nothing else: the estimator, the crew apps, the price
   data and the ops scripts in this repo answer 404 there. (They are still served where they are actually used,
   GitHub Pages; this only keeps them off the address customers see.) */
const QUOTE_ONLY = [/^\/quote\//, /^\/api\//, /^\/engine\.js$/, /^\/icons\//, /^\/fonts\//, /^\/cdn-cgi\//, /^\/(favicon\.ico|robots\.txt)$/];
export async function onRequest({ request, next }) {
  const u = new URL(request.url);
  // the quote's own addresses: quote.<company domain> once it exists, and the Cloudflare address in use today
  const h = u.hostname;
  if (!(h.startsWith('quote.') || h === 'oc-quote.pages.dev' || h.endsWith('.oc-quote.pages.dev'))) return next();
  if (u.pathname === '/' || u.pathname === '/index.html' || u.pathname === '/quote') return Response.redirect(u.origin + '/quote/' + u.search, 302);
  if (!QUOTE_ONLY.some(re => re.test(u.pathname))) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  return next();
}
