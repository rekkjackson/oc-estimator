// Standalone Node 20+ check. No live network, customer data, or credentials.
// Pass the real HTML script URLs through the middleware's HTMLRewriter handler.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const html = readFileSync(new URL('quote/index.html', root), 'utf8');
const source = readFileSync(new URL('functions/_middleware.js', root), 'utf8');
const { onRequest } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
let scripts = Array.from(html.matchAll(/<script\b[^>]+src="([^"]+)"/g), m => m[1]);
assert.equal(scripts.length, 3);
const beacon = 'https://static.cloudflareinsights.com/beacon.min.js';
const tagged = new Map();
let removed;
globalThis.HTMLRewriter = class {
  on(selector, handler) {
    assert.equal(selector, 'script[src]');
    this.handler = handler;
    return this;
  }
  transform(response) {
    tagged.clear();
    removed = null;
    for (const src of [...scripts, beacon, 'unlisted.js', 'https://other.example/app.js?v=1']) {
      this.handler.element({
        hasAttribute(name) { return name === 'data-cf-beacon' && src === beacon; },
        remove() { removed = src; },
        getAttribute(name) { assert.equal(name, 'src'); return src; },
        setAttribute(name, value) { assert.equal(name, 'nonce'); tagged.set(src, value); }
      });
    }
    return response;
  }
};
const request = (host, path = '/quote/', type = 'text/html; charset=UTF-8') => onRequest({
  request: new Request('https://' + host + path),
  next: async () => new Response(html, { headers: { 'Content-Type': type, ETag: '"old"', 'Content-Length': String(Buffer.byteLength(html)) } })
});
const seen = new Set();
for (const host of ['oc-quote.pages.dev', 'quote.outsideconcepts.ca', 'example.oc-quote.pages.dev']) {
  for (let test = 0; test < 2; test++) {
    const { headers: h } = await request(host);
    const policy = h.get('Content-Security-Policy');
    const nonce = policy.match(/script-src 'nonce-([^']+)'/)[1];
    assert.equal(Buffer.from(nonce, 'base64').length, 18);
    assert(!seen.has(nonce));
    seen.add(nonce);
    const preview = host.endsWith('.oc-quote.pages.dev');
    assert.deepEqual([...tagged.keys()], preview ? scripts : scripts.concat(beacon));
    assert.equal(removed, preview ? beacon : null);
    if (!preview) assert.equal(tagged.get(beacon), nonce);
    for (const src of scripts) assert.equal(tagged.get(src), nonce);
    assert(!/script-src [^;]*'(unsafe-inline|unsafe-eval|self)'/.test(policy));
    for (const rule of ["object-src 'none'", "base-uri 'none'", "script-src-attr 'none'", "form-action 'self'",
      "frame-ancestors 'self' https://outsideconcepts.ca https://*.outsideconcepts.ca", 'frame-src https://challenges.cloudflare.com']) {
      assert(policy.split('; ').includes(rule), rule);
    }
    assert.equal(h.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(h.get('Strict-Transport-Security'), 'max-age=31536000');
    assert.match(h.get('Cache-Control'), /no-store/);
    assert(!h.has('ETag') && !h.has('Content-Length'));
    assert.equal(h.has('X-Robots-Tag'), preview);
    assert.equal(policy.split('; ').find(rule => rule.startsWith('script-src ')), "script-src 'nonce-" + nonce + "'");
  }
}
const asset = await request('oc-quote.pages.dev', '/quote/app.js', 'application/javascript');
assert(!asset.headers.has('Content-Security-Policy') && asset.headers.has('ETag'));
const robots = await request('oc-quote.pages.dev', '/robots.txt');
assert.match(robots.headers.get('Content-Type'), /^text\/plain/);
assert.match(await robots.text(), /Disallow: \/api\//);
const external = await request('estimator.example');
assert(!external.headers.has('Strict-Transport-Security') && !external.headers.has('Content-Security-Policy'));
const redirect = await request('oc-quote.pages.dev', '/?s=mow');
assert.equal(redirect.headers.get('Location'), 'https://oc-quote.pages.dev/quote/?s=mow');
assert.equal(redirect.headers.get('Strict-Transport-Security'), 'max-age=31536000');
// the strata / commercial page (quote/commercial.html) runs under the same policy: its own script must get the nonce
scripts = Array.from(readFileSync(new URL('quote/commercial.html', root), 'utf8').matchAll(/<script\b[^>]+src="([^"]+)"/g), m => m[1]);
assert(scripts.length >= 1);
{ const { headers: h } = await request('oc-quote.pages.dev', '/quote/commercial.html');
  const nonce = h.get('Content-Security-Policy').match(/script-src 'nonce-([^']+)'/)[1];
  for (const src of scripts) assert.equal(tagged.get(src), nonce, 'strata page script ' + src + ' would be blocked'); }
// Pages may canonicalize .html to the extensionless URL. Both are private.
for (const page of ['card-return','card-admin']) {
  scripts = Array.from(readFileSync(new URL('quote/'+page+'.html', root), 'utf8').matchAll(/<script\b[^>]+src="([^"]+)"/g), m => m[1]);
  assert(scripts.length >= 1);
  for (const suffix of ['', '.html', '/']) {
    const { headers: h } = await request('oc-quote.pages.dev', '/quote/'+page+suffix);
    const policy = h.get('Content-Security-Policy');
    const nonce = policy.match(/script-src 'nonce-([^']+)'/)[1];
    for (const src of scripts) assert.equal(tagged.get(src), nonce);
    assert(policy.includes("frame-ancestors 'none'"));
    assert.equal(h.get('Referrer-Policy'), 'no-referrer');
    assert.equal(h.get('X-Robots-Tag'), 'noindex');
    assert.equal(removed, beacon);
  }
}
console.log('Private card return/admin routes: 6/6 header checks passed');
const size = path => statSync(new URL('quote/img/' + path, root)).size;
const cards = ['season', 'lawn', 'gardens', 'cleanup', 'sprinklers', 'project'];
const shared = cards.reduce((n, name) => n + size('work/' + name + '-card.avif'), size('brand.webp'));
const mobile = shared + size('intro-sm.avif'), desktop = shared + size('intro.avif');
assert(mobile <= 140000 && desktop <= 165000, 'Check the landing image sizes');
// strata page banner: logo plus the photo for each screen size
const strata = { mobile: size('brand.webp') + size('commercial-sm.avif'), desktop: size('brand.webp') + size('commercial.avif') };
assert(strata.mobile <= 60000 && strata.desktop <= 80000, 'Check the strata banner sizes');
// the four irrigation service cards: small AVIFs beside the 800 x 600 WebPs
const irr = ['yearly', 'startup', 'tuneup', 'winterize'].reduce((n, k) => n + size('work/irrigation-' + k + '-card.avif'), 0);
assert(irr <= 80000, 'Check the irrigation card sizes');
console.log('Quote headers and script coverage passed. Landing images in bytes', { mobile, desktop, strata, irrigationCards: irr });
