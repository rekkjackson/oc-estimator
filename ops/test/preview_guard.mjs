// Test only the validation-branch middleware. No credentials, network or live data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../../functions/_middleware.js', import.meta.url), 'utf8');
const { onRequest } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
let calls = 0, count = 0;
const next = async () => { calls++; throw Error('API lock fell through'); };
for (const host of ['iq-v65-validation.oc-quote.pages.dev','oc-quote.pages.dev','quote.outsideconcepts.ca','unknown.example']) {
  for (const [method,path] of [['POST','/api/quote'],['POST','/api/quote?slots=1'],['GET','/api/quote?check=1'],['GET','/api/quote?slots=1'],['GET','/api'],['HEAD','/api/quote'],['PUT','/api/payment/setup'],['DELETE','/quote/'],['OPTIONS','/api/quote']]) {
    const res = await onRequest({request:new Request('https://'+host+path,{method}),next,env:{GITHUB_TOKEN:'synthetic-not-a-credential',NATIVE_ESTIMATE_HANDOFF:'true',QUO_API_KEY:'synthetic-not-a-credential'}});
    assert.equal(res.status,403);
    assert.equal(res.headers.get('x-oc-validation'),'read-only');
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.equal((await res.json()).ok,false);
    count++;
  }
}
assert.equal(calls,0);
console.log('Preview write/read lock: '+count+'/'+count+' passed; zero downstream calls.');
