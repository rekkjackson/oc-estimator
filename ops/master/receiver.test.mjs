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
const env={HW_AUTH_DB:{prepare(q){const s=sql.prepare(q);const wrap=(...a)=>({first:()=>s.get(...a),all:()=>s.columns().length?{results:s.all(...a)}:{meta:{changes:s.run(...a).changes}},run:()=>({meta:{changes:s.run(...a).changes}})});return {...wrap(),bind:wrap};}}};
env.HW_AUTH_DB.batch=async queries=>{sql.exec('BEGIN');try{const result=queries.map(q=>q.all());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}};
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
assert.equal((await serve({env,request:new Request(url+'?view=design')})).status,503);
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
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const activeBefore=sql.prepare('SELECT * FROM oc_pricing_releases_v1 ORDER BY serial').all();
const design=await get('design');
assert.deepEqual(design,{format:'oc-master-design-release-1',serial:0,foundation,built:base.built,issued:body.issued,file,fileHash:digest(file),prices:base,priceHash:digest(base)});
assert.deepEqual(sql.prepare('SELECT * FROM oc_pricing_releases_v1 ORDER BY serial').all(),activeBefore);
sql.prepare('UPDATE oc_pricing_releases_v1 SET sealed=? WHERE serial=0').run(JSON.stringify({...file,v:file.v+1}));
assert.equal((await serve({env,request:new Request(url+'?view=design')})).status,503);
sql.prepare('UPDATE oc_pricing_releases_v1 SET sealed=? WHERE serial=0').run(JSON.stringify(file));
console.log('Atomic design snapshot, no-write read and corrupt-baseline hold passed.');
const dry={action:'rehearse',serial:1,activeIssued:body.issued,fileHash:digest(file)};
assert.equal((await post(dry,false)).status,403);
for(const x of [{serial:0},{serial:2},{priceHash:'incorrect'},{activeIssued:0},{fileHash:'incorrect'},{patch:[['job_min',base.job_min+1]]},{file:{...file,v:2}}]){
  assert.ok((await post({...dry,...x})).status>=400);
}
assert.deepEqual(sql.prepare('SELECT * FROM oc_pricing_releases_v1 ORDER BY serial').all(),activeBefore);
for(let i=0;i<2;i++){
  const response=await post(dry);
  assert.equal(response.status,200,await response.clone().text());
  const ack=await response.json();
  assert.equal(ack.action,'rehearse');assert.equal(ack.trial,1);assert.equal(ack.active,0);
  assert.equal(ack.verified,true);assert.equal(ack.cleared,true);assert.equal(ack.readBack,true);assert.equal(ack.publicChanges,0);
  assert.equal(ack.priceHash,priceHash);assert.equal(ack.fileHash,foundation);
  assert.equal(sql.prepare('SELECT count(*) n FROM oc_pricing_rehearsal_v1').get().n,0);
  assert.deepEqual(sql.prepare('SELECT * FROM oc_pricing_releases_v1 ORDER BY serial').all(),activeBefore);
  assert.deepEqual(await currentPrices(env),base);assert.deepEqual(await get('atlas'),file)
}
const originalBatch=env.HW_AUTH_DB.batch;
env.HW_AUTH_DB.batch=async list=>originalBatch([list[0],{all:()=>{throw Error('temporary D1 failure')}}]);
await assert.rejects(post(dry),/temporary D1 failure/);
assert.deepEqual(sql.prepare('SELECT * FROM oc_pricing_releases_v1 ORDER BY serial').all(),activeBefore);
assert.equal(sql.prepare('SELECT count(*) n FROM oc_pricing_rehearsal_v1').get().n,0);
env.HW_AUTH_DB.batch=originalBatch;
console.log('Signed rehearsal, exact copy, isolated write, read, cleanup, rollback and unchanged live identity passed');

assert.throws(()=>applyPrices([['gst',0]],1));
assert.equal((await post({action:'release',serial:1,patch:[['job_min',base.job_min+1]]})).status,200);
assert.equal((await post()).status,409);
assert.equal((await currentPrices(env)).job_min,base.job_min+1);
console.log('Signed baseline, replay, wrong target, unchanged live payloads and stale revision checks passed in memory.');

const after=await get('status'),p1=await currentPrices(env);
assert.equal((await post(dry)).status,409);
const test2=await post({...dry,serial:2,activeIssued:after.issued,patch:[['job_min',base.job_min+1]],priceHash:digest(p1)});
assert.equal(test2.status,200);
assert.equal((await get('status')).serial,1);
assert.deepEqual(await currentPrices(env),p1);
console.log('Rehearsal also preserves a later nonzero active release');

const newDesign=await get('design');
assert.equal(newDesign.serial,1);assert.equal(newDesign.built,p1.built);assert.deepEqual(newDesign.prices,p1);assert.deepEqual(newDesign.file,file);assert.equal(newDesign.priceHash,digest(p1));assert.equal(newDesign.fileHash,digest(file));
console.log('Atomic design view follows the active release, without mixing revisions.');
