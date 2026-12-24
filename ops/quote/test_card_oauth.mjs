/* Real SQLite statements through a D1-shaped local adapter. OAuth traffic is a fixture. */
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {oauthConfigured,oauthAdminAllowed,oauthHealth,oauthStart,oauthCallback,getOAuthToken} from '../../functions/_card-oauth.mjs';
const schema=readFileSync(new URL('./card-auth.sql',import.meta.url),'utf8');
const NOW=Date.parse('2026-12-24T04:00:00Z'), SITE='https://oc-quote.pages.dev', ISS='https://api.home.works';
const randomKey=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
let SQLite;try{SQLite=(await import('node:sqlite')).DatabaseSync;}catch{}
const py=`import sqlite3,json,sys\np,method,sql,args=sys.argv[1:]\nc=sqlite3.connect(p);c.row_factory=sqlite3.Row\nif method=='schema': c.executescript(sql); c.commit(); print('{}')\nelse:\n r=c.execute(sql,json.loads(args))\n if method=='first':\n  v=r.fetchone(); print(json.dumps(dict(v) if v else None))\n else: c.commit(); print(json.dumps({'success':True,'meta':{'changes':r.rowcount}}))`;
function database(){
 if(SQLite){const db=new SQLite(':memory:');db.exec(schema);return {prepare(sql){return {bind(...args){return {async first(){return db.prepare(sql).get(...args)||null},async run(){return {success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}}}}},close(){db.close()}};}
 const dir=mkdtempSync(join(tmpdir(),'oc-card-oauth-')),file=join(dir,'test.sqlite');const invoke=(mode,sql,args=[])=>JSON.parse(execFileSync('python3',['-c',py,file,mode,sql,JSON.stringify(args)],{encoding:'utf8'}));invoke('schema',schema);return {prepare(sql){return {bind(...args){return {async first(){return invoke('first',sql,args)},async run(){return invoke('run',sql,args)}}}}},close(){rmSync(dir,{recursive:true,force:true})}};
}
let env,log,mode,issued,identity,delay=false,authUrl;
function reset(){env?.HW_AUTH_DB.close();env={HW_AUTH_DB:database(),HW_AUTH_KEY:randomKey(),HW_AUTH_ADMIN_KEY:randomKey(),CARD_ON_FILE_KEY:randomKey(),HW_ONBOARDING_COMPANY_ID:'42',HW_ONBOARDING_USER_ID:'7',CARD_ON_FILE_V67:'false'};log=[];mode='ok';issued=0;identity={company:{id:42,currency:'CAD',paymentMethodRequired:true},currentUser:{id:7}};delay=false;authUrl=null;}
const resp=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const fetchImpl=async(url,init)=>{
 assert(url.startsWith(ISS+'/'));assert.equal(init.redirect,'error');
 const path=new URL(url).pathname;log.push(path);
 if(path==='/oauth/register'){const b=JSON.parse(init.body);assert.deepEqual(b.redirect_uris,[SITE+'/api/card-oauth-callback']);assert.equal(b.token_endpoint_auth_method,'none');return resp({client_id:'synthetic-client'});}
 if(path==='/oauth/token'){
  const p=init.body;assert.equal(p.get('client_id'),'synthetic-client');if(delay)await new Promise(r=>setTimeout(r,30));
  if(mode==='timeout')throw Error('synthetic ambiguous exchange');if(mode==='invalid')return resp({error:'invalid_grant'},400);
  if(p.get('grant_type')==='authorization_code'){
   assert.equal(p.get('redirect_uri'),SITE+'/api/card-oauth-callback');assert.equal(p.get('code'),'synthetic-code');assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(p.get('code_verifier')))).toString('base64url'),authUrl.searchParams.get('code_challenge'));
  }else{assert.equal(p.get('grant_type'),'refresh_token');assert.equal(p.get('refresh_token'),'synthetic-refresh-'+issued);}
  issued++;return resp({access_token:'synthetic-access-'+issued,refresh_token:mode==='missing-refresh'?null:mode==='same-refresh'?'synthetic-refresh-'+(issued-1):'synthetic-refresh-'+issued,expires_in:3600});
 }
 if(path==='/graphql'){assert.equal(init.headers.authorization,'Bearer synthetic-access-'+issued);return resp({data:identity});}
 throw Error('Unexpected path');
};
const row=(table='card_auth_connection')=>env.HW_AUTH_DB.prepare('SELECT * FROM '+table+' WHERE id=1').bind().first();
const opts=(now=NOW)=>({fetchImpl,now});
async function start(){authUrl=new URL(await oauthStart(env,opts()));return authUrl.searchParams.get('state');}
async function connect(){const state=await start();assert.equal(await oauthCallback(env,{code:'synthetic-code',state},opts()),true);return state;}
let pass=0,fail=0;
async function test(name,fn){reset();try{await fn();console.log('ok   '+name);pass++;}catch(e){console.error('FAIL '+name+': '+e.message);fail++;}}
await test('a paused production grant does not rotate or serve access tokens',async()=>{
 await connect();env.CARD_AUTH_PAUSED='true';const count=log.length;
 await assert.rejects(getOAuthToken(env,opts(NOW+4000e3)));
 assert.equal(log.length,count);assert.equal((await row()).revision,1);
});
await test('configuration requires distinct server keys and pinned company/user',async()=>{assert(oauthConfigured(env));assert(!oauthConfigured({...env,HW_AUTH_KEY:env.CARD_ON_FILE_KEY}));assert(!oauthConfigured({...env,HW_ONBOARDING_USER_ID:''}));});
await test('admin capability never accepted on preview or wrong bearer',async()=>{for(const [origin,key,expected] of [[SITE,env.HW_AUTH_ADMIN_KEY,true],[SITE,randomKey(),false],['https://preview.oc-quote.pages.dev',env.HW_AUTH_ADMIN_KEY,false]])assert.equal(oauthAdminAllowed(env,new Request(origin+'/api/card-admin',{headers:{authorization:'Bearer '+key}})),expected);});
await test('empty database is not connected; no provider calls',async()=>{assert.equal(await oauthHealth(env,NOW),'not-connected');assert.equal(log.length,0);});
await test('PKCE registration, hashed state, encrypted verifier and pinned redirect',async()=>{const state=await start();const p=await row('card_auth_pending');assert.match(state,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(p.state_hash,state);assert(!p.sealed.includes(state));assert.equal(authUrl.origin,ISS);assert.equal(authUrl.searchParams.get('code_challenge_method'),'S256');assert.equal(authUrl.searchParams.get('redirect_uri'),SITE+'/api/card-oauth-callback');assert(!authUrl.href.includes(env.HW_AUTH_KEY));assert(!authUrl.href.includes(env.HW_AUTH_ADMIN_KEY));});
await test('connect verifies company and user, stores encrypted rotating tokens, clears state',async()=>{await connect();const c=await row();assert.equal(c.status,'connected');assert.equal(c.revision,1);assert(!c.sealed.includes('synthetic-access'));assert(!c.sealed.includes('synthetic-refresh'));assert.equal((await row('card_auth_pending')).sealed,'');assert.equal(await oauthHealth(env,NOW),'connected');assert.equal(await getOAuthToken(env,opts()),'synthetic-access-1');assert.equal(log.filter(x=>x==='/oauth/token').length,1);});
await test('wrong and replayed state cannot exchange a code',async()=>{const state=await start();await assert.rejects(oauthCallback(env,{code:'synthetic-code',state:randomKey()},opts()));assert(!log.includes('/oauth/token'));await oauthCallback(env,{code:'synthetic-code',state},opts());await assert.rejects(oauthCallback(env,{code:'synthetic-code',state},opts()));assert.equal(log.filter(x=>x==='/oauth/token').length,1);});
await test('expired state does not exchange code',async()=>{const state=await start();await assert.rejects(oauthCallback(env,{code:'synthetic-code',state},opts(NOW+601000)));assert(!log.includes('/oauth/token'));});
await test('connect is refused while feature enabled',async()=>{env.CARD_ON_FILE_V67='true';await assert.rejects(oauthStart(env,opts()));assert.equal(log.length,0);});
await test('wrong company, currency, policy and user all fail closed',async()=>{for(const d of [{company:{id:999,currency:'CAD',paymentMethodRequired:true},currentUser:{id:7}},{company:{id:42,currency:'USD',paymentMethodRequired:true},currentUser:{id:7}},{company:{id:42,currency:'CAD',paymentMethodRequired:false},currentUser:{id:7}},{company:{id:42,currency:'CAD',paymentMethodRequired:true},currentUser:{id:9}}]){identity=d;const state=await start();await assert.rejects(oauthCallback(env,{code:'synthetic-code',state},opts()));assert.equal(await row(),null);}});
await test('missing refresh token fails before storing connection',async()=>{mode='missing-refresh';const state=await start();await assert.rejects(oauthCallback(env,{code:'synthetic-code',state},opts()));assert.equal(await row(),null);});
await test('expiry triggers one rotating refresh and persists next revision',async()=>{await connect();assert.equal(await getOAuthToken(env,opts(NOW+3600000)),'synthetic-access-2');const c=await row();assert.equal(c.revision,2);assert.equal(c.status,'connected');assert(!c.sealed.includes('synthetic-refresh-2'));assert.equal(await getOAuthToken(env,opts(NOW+3601000)),'synthetic-access-2');assert.equal(log.filter(x=>x==='/oauth/token').length,2);});
await test('two simultaneous refreshes only consume token once',async()=>{await connect();delay=true;const r=await Promise.allSettled([getOAuthToken(env,opts(NOW+3600000)),getOAuthToken(env,opts(NOW+3600000))]);assert(r.some(x=>x.status==='fulfilled'&&x.value==='synthetic-access-2'));assert.equal(log.filter(x=>x==='/oauth/token').length,2);assert.equal((await row()).revision,2);});
await test('lost or invalid rotating refresh leaves hold and never retries',async()=>{await connect();mode='timeout';await assert.rejects(getOAuthToken(env,opts(NOW+3600000)));assert.equal((await row()).status,'hold');assert.equal(await oauthHealth(env,NOW+3600000),'reconnect-required');const n=log.length;await assert.rejects(getOAuthToken(env,opts(NOW+3600001)));assert.equal(log.length,n);});
await test('same refresh token is not assumed rotated',async()=>{await connect();mode='same-refresh';await assert.rejects(getOAuthToken(env,opts(NOW+3600000)));assert.equal((await row()).status,'hold');});
await test('expired refresh token does not send provider request',async()=>{await connect();const n=log.length;await assert.rejects(getOAuthToken(env,opts(NOW+15*86400e3)));assert.equal(log.length,n);assert.equal(await oauthHealth(env,NOW+15*86400e3),'reconnect-required');});
await test('tampered encryption key or mismatched company prevents token access',async()=>{await connect();await assert.rejects(getOAuthToken({...env,HW_AUTH_KEY:randomKey()},opts()));await assert.rejects(getOAuthToken({...env,HW_ONBOARDING_COMPANY_ID:'43'},opts()));assert.equal(log.filter(x=>x==='/oauth/token').length,1);});
await test('owner reconnect after hold uses new authorization and advances revision',async()=>{await connect();mode='timeout';await assert.rejects(getOAuthToken(env,opts(NOW+3600000)));mode='ok';const state=await start();await oauthCallback(env,{code:'synthetic-code',state},opts());assert.equal((await row()).status,'connected');assert.equal((await row()).revision,2);assert.equal(log.filter(x=>x==='/oauth/register').length,1);});
env?.HW_AUTH_DB.close();console.log(`${pass}/${pass+fail} OAuth / SQL checks passed (${SQLite?'native SQLite':'Python SQLite'}; provider simulated)`);process.exit(fail?1:0);
