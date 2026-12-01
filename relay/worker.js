// Outside Concepts Estimator: Homeworks relay (Cloudflare Worker)  v2
// Homeworks does not accept requests from web pages, so the field app sends three kinds of call here and this
// passes them to Homeworks unchanged, adding the permission header the browser needs. It stores nothing and
// holds no passwords or keys: the app's own Homeworks sign-in travels with each request.
// Every answer, including errors, carries the permission header, so the app can always show what went wrong.
const UPSTREAM = 'https://api.home.works';
const ALLOWED_ORIGINS = ['https://rekkjackson.github.io'];
const PATHS = ['/oauth/register', '/oauth/token', '/graphql'];
const VERSION = 2;

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      // echo the caller's origin so even a refusal is readable by the app; the refusal itself still stands
      'Access-Control-Allow-Origin': origin || '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
      'cache-control': 'no-store',
    };
    const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'content-type': 'application/json' } });
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      const path = new URL(request.url).pathname;
      if (request.method === 'GET' && path === '/') return new Response('Outside Concepts relay is running (v' + VERSION + ').', { headers: { ...cors, 'content-type': 'text/plain' } });
      if (request.method === 'GET' && path === '/check') {
        // can the relay itself reach Homeworks?
        let upstream = null, detail = '';
        try {
          const r = await fetch(UPSTREAM + '/.well-known/oauth-authorization-server', { headers: { accept: 'application/json', 'user-agent': 'OutsideConcepts-Estimator-Relay/' + VERSION } });
          upstream = r.status; if (!r.ok) detail = (await r.text()).slice(0, 200);
        } catch (e) { detail = String(e && e.message || e); }
        return json(200, { relay: VERSION, originAllowed: allowed, origin, upstream, detail });
      }
      if (!allowed) return json(403, { error: 'relay_origin', message: 'This relay only serves the Outside Concepts app (' + ALLOWED_ORIGINS.join(', ') + '); request came from ' + (origin || 'no origin') + '.' });
      if (request.method !== 'POST' || !PATHS.includes(path)) return json(403, { error: 'relay_path', message: 'The relay does not pass ' + request.method + ' ' + path + '.' });
      const headers = new Headers({ accept: 'application/json', 'user-agent': 'OutsideConcepts-Estimator-Relay/' + VERSION });
      for (const k of ['authorization', 'content-type']) { const v = request.headers.get(k); if (v) headers.set(k, v); }
      let upstream;
      try { upstream = await fetch(UPSTREAM + path, { method: 'POST', headers, body: await request.text() }); }
      catch (e) { return json(502, { error: 'relay_upstream', message: 'The relay could not reach Homeworks: ' + String(e && e.message || e) }); }
      const out = new Headers(cors);
      out.set('content-type', upstream.headers.get('content-type') || 'application/json');
      return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: out });
    } catch (e) {
      return json(500, { error: 'relay_crash', message: 'The relay hit an error: ' + String(e && e.message || e) });
    }
  },
};
