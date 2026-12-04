/* On quote.outsideconcepts.ca the site root opens the instant quote (the repo root is the field estimator). */
export async function onRequest({ request, next }) {
  const u = new URL(request.url);
  if (u.hostname.startsWith('quote.') && (u.pathname === '/' || u.pathname === '/index.html')) return Response.redirect(u.origin + '/quote/' + u.search, 302);
  return next();
}
