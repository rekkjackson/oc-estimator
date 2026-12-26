// Exercise the Pages receiver with a temporary key and memory-only DB.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
const dir=new URL('../../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,dir),'utf8');
const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
const source=read('functions/_master.mjs').replace("import base from '../quote/prices.json';",'const base='+read('quote/prices.json')+';').replace(/^const KEY=.*$/m,'const KEY='+JSON.stringify(publicKey)+';');
const {serve,foundation,currentPrices,applyPrices}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const sql=new DatabaseSync(':memory:');
const env={HW_AUTH_DB:{prepare(q){const s=sql.prepare(q);const wrap=(...a)=>({first:()=>s.get(...a),run:()=>({meta:{changes:s.run(...a).changes}})});return {...wrap(),bind:wrap};}}};
const aud='https://oc-quote.pages.dev',url=aud+'/api/master-release';
const base=JSON.parse(read('quote/prices.json')),file=JSON.parse(read('data/master.enc'));
const priceHash=createHash('sha256').update(JSON.stringify(base)).digest('hex');
const body={action:'connect',issued:Date.now(),foundation,aud,serial:0,patch:[],file,priceHash,built:base.built};
async function post(x={},valid=true){
  const raw=JSON.stringify({...body,...x});
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(raw));
  return serve({env,request:new Request(url,{method:'POST',body:valid?raw:raw+' ',headers:{'X-OC-Master':Buffer.from(sig).toString('base64')}})});
}
const get=async view=>(await serve({env,request:new Request(url+'?view='+view)})).json();
assert.equal((await get('status')).connected,false);
assert.equal((await post({},false)).status,403);
for(const x of [{aud:'https://example.invalid'},{issued:1},{patch:[['job_min',20]]},{file:{...file,v:2}},{priceHash:'wrong'},{serial:1}]){
  assert.ok((await post(x)).status>=400);
}
assert.equal((await get('status')).connected,false);
for(let i=0;i<2;i++){
  const receipt=await (await post({issued:body.issued+i})).json();
  assert.equal(receipt.connected,true);
  assert.equal(receipt.issued,body.issued);
  assert.equal((await get('status')).issued,body.issued);
}
assert.equal(sql.prepare('SELECT count(*) c FROM oc_pricing_releases_v1').get().c,1);
assert.deepEqual(await get('quote'),base);
assert.deepEqual(await get('atlas'),file);
assert.deepEqual(await currentPrices(env),base);
assert.throws(()=>applyPrices([['gst',0]],1));
assert.equal((await post({action:'release',serial:1,patch:[['job_min',base.job_min+1]]})).status,200);
assert.equal((await post()).status,409);
assert.equal((await currentPrices(env)).job_min,base.job_min+1);
console.log('Signed baseline, replay, wrong target, unchanged live payloads and stale revision checks passed in memory.');
