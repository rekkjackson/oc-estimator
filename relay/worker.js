// Outside Concepts Estimator: Homeworks relay (Cloudflare Worker)
// Homeworks does not accept requests from web pages, so the field app sends three kinds of call here and this
// passes them to Homeworks unchanged, adding the permission header the browser needs. It stores nothing and
// holds no passwords or keys: the app's own Homeworks sign-in travels with each request.
const UPSTREAM = 'https://api.home.works';
const ALLOWED_ORIGINS = ['https://rekkjackson.github.io'];
const PATHS = ['/oauth/register', '/oauth/token', '/graphql'];

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/') return new Response('Outside Concepts relay is running.', { headers: { 'content-type': 'text/plain' } });
    if (!allowed || request.method !== 'POST' || !PATHS.includes(path)) return new Response('Not allowed', { status: 403, headers: cors });
    const headers = new Headers();
    for (const k of ['authorization', 'content-type']) { const v = request.headers.get(k); if (v) headers.set(k, v); }
    const upstream = await fetch(UPSTREAM + path, { method: 'POST', headers, body: await request.arrayBuffer() });
    const out = new Headers(cors);
    out.set('content-type', upstream.headers.get('content-type') || 'application/json');
    out.set('cache-control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};
