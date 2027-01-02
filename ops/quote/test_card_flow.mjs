#!/usr/bin/env node
/* Actual quote filer + actual card endpoint + fixed native provider transport.
   GitHub CAS, Homeworks and Stripe responses are isolated synthetic fixtures.
   No external network, no real customer data, no real card data. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {oauthStart,oauthCallback} from '../../functions/_card-oauth.mjs';
import {claimMail,emailVerification} from '../../functions/_card-email.mjs';
import {GATE,GATE_VERSION,VERSION,validHostedURL} from '../../functions/_card-onboarding.mjs';
const require=createRequire(import.meta.url), OCE=require('../../engine.js'), OCQ=require('../../quote/quote.js'), P=require('../../quote/prices.json'), E=OCE.Engine(P);
const filer=await import(pathToFileURL(path.resolve(process.argv[2]))), card=await import(pathToFileURL(path.resolve(process.argv[3])));
const SITE='https://oc-quote.pages.dev', BRAND='https://quote.outsideconcepts.ca', key=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const db = new DatabaseSync(':memory:');
for(const type of ['auth','email','intake']) db.exec(readFileSync(new URL('./card-'+type+'.sql',import.meta.url),'utf8'));
const cfg={
  GITHUB_TOKEN:'synthetic-lead-repo', TURNSTILE_SECRET:'synthetic-turnstile', CARD_ON_FILE_MODE:'production',
  CARD_ON_FILE_INTAKE_ACK:VERSION,CARD_ON_FILE_COMMS_ACK:'codes-only-v68',CARD_ON_FILE_KEY:key(),
  HW_ONBOARDING_COMPANY_ID:'301',HW_ONBOARDING_USER_ID:'350',HW_AUTH_KEY:key(),CARD_MAIL_DEPLOYMENT:'A'.repeat(60),
  HW_AUTH_DB:{prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {
    async first(){return stmt.get(...args)||null;},
    async run(){return {success:true,meta:{changes:stmt.run(...args).changes}};}
  };}};}}
};
const bootstrap=async url=>{
  if(url.endsWith('/oauth/register'))return json(200,{client_id:'synthetic-client'});
  if(url.endsWith('/oauth/token'))return json(200,{access_token:'synthetic-provider-token',refresh_token:'synthetic-refresh-token',expires_in:3600});
  if(url.endsWith('/graphql'))return json(200,{data:{company,currentUser:{id:350}}});
  throw Error('unexpected');
};
let envelope=null;const codes=new Map();
let env={...cfg},files=new Map(),versions=new Map(),calls=[],people=new Map(),scanExtra={},failAt='',setupPatch={},syncPatch={},cardPresent=false,readbackPatch={},delayAt='',sequence=0,active=null,networkCalls=0;
const json=(status,v)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const company={id:301,currency:'CAD',paymentMethodRequired:true};
const clone=v=>structuredClone(v);
const stored=ref=>[...files.entries()].find(([p])=>p.endsWith('/'+ref+'.json'))?.[1];
const recordPath=ref=>[...files.keys()].find(p=>p.endsWith('/'+ref+'.json'));
const authURL=new URL(await oauthStart(cfg,{fetchImpl:bootstrap}));
await oauthCallback(cfg,{code:'test',state:authURL.searchParams.get('state')},{fetchImpl:bootstrap});
cfg.CARD_ON_FILE_V67='true';
function reset(){env={...cfg};files.clear();versions.clear();files.set(GATE,{state:'free',version:GATE_VERSION});versions.set(GATE,'initial');db.exec('DELETE FROM card_email_challenge; DELETE FROM card_intake_cache');codes.clear();envelope=null;calls=[];people.clear();scanExtra={};failAt='';setupPatch={};syncPatch={};cardPresent=false;readbackPatch={};delayAt='';active=null;}
function opCount(op){return calls.filter(c=>c.op===op).length;}
const sessionId='cs_live_synthetic_session_12345';
const hosted='https://checkout.stripe.com/g/pay/'+sessionId+'#synthetic';
globalThis.fetch=async(url,opt={})=>{
  const u=String(url);networkCalls++;
  if(u==='https://challenges.cloudflare.com/turnstile/v0/siteverify')return json(200,{success:['valid','brand-valid'].includes(opt.body.get('response')),hostname:opt.body.get('response')==='brand-valid'?'quote.outsideconcepts.ca':'oc-quote.pages.dev',action:'quote'});
  if(u.startsWith('https://api.github.com/repos/')){
    if(u.endsWith('/git/trees/main?recursive=1'))return json(200,{truncated:failAt==='tree',tree:[...files.keys()].map(path=>({type:'blob',path,sha:versions.get(path)}))});
    const p=u.split('/contents/')[1];if(!p)return json(404,{});
    if((opt.method||'GET')==='GET')return files.has(p)?json(200,{sha:versions.get(p),encoding:'base64',content:Buffer.from(JSON.stringify(files.get(p))).toString('base64')}):json(404,{});
    const d=JSON.parse(opt.body);if(files.has(p)&&d.sha!==versions.get(p))return json(d.sha?409:422,{});if(!files.has(p)&&d.sha)return json(409,{});
    const v='sha-'+(++sequence);files.set(p,JSON.parse(Buffer.from(d.content,'base64').toString()));versions.set(p,v);return json(201,{content:{sha:v}});
  }
  if(u.startsWith('https://script.google.com/macros/s/')){
    const body=JSON.parse(opt.body);
    if(opt.body==='{}')return new Response(null,{status:302,headers:{location:failAt==='relay'?'https://accounts.google.com/signin':'https://script.googleusercontent.com/macros/echo?empty=1'}});
    const clock=db.prepare('SELECT MAX(issued) AS time FROM card_email_challenge').get().time;
    assert(!await claimMail(env,{...body,to:'other@example.test'},clock));
    assert(await claimMail(env,body,clock));assert(!await claimMail(env,body,clock));
    envelope=body;
    return new Response(null,{status:302,headers:{location:'https://script.googleusercontent.com/macros/echo?synthetic=1'}});
  }
  if(u.startsWith('https://script.googleusercontent.com/macros/echo?')){
    assert.equal(opt.method,'GET');assert(!opt.body);return new Response(u.endsWith('?empty=1')?'denied':'sent');
  }
  if(u==='https://api.home.works/graphql'){
    const b=JSON.parse(opt.body),v=b.variables||{},op=b.query.match(/(?:query|mutation)\s+(\w+)/)?.[1];calls.push({op,v:clone(v)});assert.equal(opt.headers.authorization,'Bearer synthetic-provider-token');
    if(delayAt===op)await new Promise(r=>setTimeout(r,60));
    if(failAt===op)throw Error('synthetic timeout');
    const linked={currentUser:{id:350},stripe:{stripeAccountId:'acct_synthetic'}};
    if(op==='CallbackCheck')return json(200,{data:{company,...linked,present:todos.filter(x=>x.title.includes(v.ref)),removed:[],...scanExtra}});
    if(op==='NewQuoteCallback'){
      const e={...v.input,id:todos.length+1,status:'OPEN',isDeleted:false};
      todos.push(e);
      if(failAt==='afterInsert')throw Error('lost response');
      return json(200,{data:{createEvent:e}});
    }
    if(op==='OnboardReady')return json(200,{data:{company,...linked,...scanExtra}});
    if(op==='OnboardIdentity')return json(200,{data:{company,...linked,active:[...people.values()].map(clone),deleted:[],p1:[],p2:[],p3:[],...scanExtra}});
    if(op==='OnboardCustomer'){
      assert.equal(v.input.autoChargePolicy,'DISABLED');assert.equal(v.input.isReceiveEmail,false);assert.equal(v.input.isReceiveText,false);assert.equal(v.input.isReceivePhone,false);assert(!Object.hasOwn(v.input,'cell'));
      const id=100+people.size+1;const c={id,status:'ACTIVE',isDeleted:false,fullName:v.input.fullName,email:v.input.email,phone:v.input.phone||'',cell:'',address:v.input.address,autoChargePolicy:'DISABLED',isReceiveEmail:false,isReceiveText:false,isReceivePhone:false,hasPaymentMethod:false,paymentMethodRequired:true,portalNeedsPaymentMethod:true,properties:[],paymentMethods:[]};if(delayAt==='attached'||delayAt==='conflict')c.properties=[{id:301,customerId:id,deletedStatus:'ACTIVE',address:delayAt==='attached'?c.address:{street1:'Unknown'}}];
      people.set(id,c);active=id;return json(200,{data:{createCustomer:c}});
    }
    if(op==='OnboardProperty'){const c=people.get(v.input.customerId);assert(c);const p={id:300+c.id,customerId:c.id,deletedStatus:'ACTIVE',address:v.input.address};c.properties.push(p);return json(200,{data:{createProperty:p}});}
    if(op==='OnboardReadback'){const c=people.get(v.customerId);assert(c);return json(200,{data:{company,customer:{...c,...readbackPatch}}});}
    if(op==='OnboardSetup'){assert([SITE,BRAND].some(origin=>v.returnUrl===origin+'/quote/card-return.html'));assert.match(v.idempotencyKey,/^ocq-v67-OCQ-/);assert.equal(v.customerId,active);return json(200,{data:{createCustomerPaymentSetup:{id:sessionId,customerId:v.customerId,status:'PENDING',hostedUrl:hosted,expiresAt:new Date(Date.now()+86400e3).toISOString(),...setupPatch}}});}
    if(op==='OnboardSync'){assert.equal(v.setupSessionId,sessionId);const c=people.get(active);if(cardPresent){c.hasPaymentMethod=true;c.paymentMethods=[{type:'card',card:{brand:'visa',last4:'4242'}}];}return json(200,{data:{syncCustomerPaymentSetup:{id:sessionId,customerId:active,status:cardPresent?'SUCCEEDED':'PENDING',hasPaymentMethod:cardPresent,card:cardPresent?{brand:'visa',last4:'4242'}:null,...syncPatch}}});}
    throw Error('Unexpected native operation '+op);
  }
  throw Error('Unexpected network call');
};
const factors={condition:'normal',slope:'flat',access:'direct',ground:'normal'};
let n=0;
function payload({freq='2w',first=false,q=5000,slope='flat',over={},contact={},proof=key()}={}){
  const f={...factors,slope};
  const o=P.offerings.find(x=>x.id==='mow'),l=OCQ.line(E,o,'X',q,f,{freq,first,times:1}),line={id:'mow',kind:'priced',name:o.name,tier:'',q,unit:'sq ft',per:'visit',t:l.tier,first:!!(l.first&&l.firstSell),freq:l.freq,times:l.times||1,price:l.sell,parts:l.parts,ans:{lawnlook:'open',reach:'yes'}};
  if(l.first&&l.firstSell)line.firstCutExtra=Math.round((l.firstSell-l.sell)*100)/100;
  const ref='OCQ-'+new Date().toISOString().slice(2,10).replaceAll('-','')+'-'+(++n).toString(36).toUpperCase().padStart(4,'0');
  return {kind:'quote',ref,contact:{nm:'Synthetic New Customer',ph:'250 555 0199',em:'new@example.test',ad:'123 Fictional Street',pc:'V9P 2M9',wh:'Start of the season (mid-March)',...contact},local:true,area:'Parksville',freeVisit:true,subject:'Synthetic quote',text:'Synthetic quote',marketing:false,lines:[line],pairs:[],book:[],check:[],outside:[],f,visit:null,track:{src:'isolated-qa'},page:'/quote/',priceList:P.built,elapsedMs:60000,ts:'valid',botcheck:'',cardConsent:{version:'card-save-v2',accepted:true,proof,verifyEmail:true},...over};
}
const post=(url,body,origin=SITE,headers={})=>new Request(url,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
async function quote(p){const r=await filer.onRequestPost({env,request:post(SITE+'/api/quote',p)});return {status:r.status,body:await r.json()};}
async function setup(p,action='start',patch={}){const r=await card.onRequestPost({env,request:post(SITE+'/api/card-setup',{action,ref:p.ref,month:'20'+p.ref.slice(4,6)+'-'+p.ref.slice(6,8),proof:p.cardConsent.proof,...(action==='start'?{code:codes.get(p.ref)}:{}),...patch})});return {status:r.status,body:await r.json()};}
async function ready(p=payload(),send=true){const r=await quote(p);assert.equal(r.status,200);assert.equal(r.body.cardSetup?.ref,p.ref,JSON.stringify(r.body));assert.equal(stored(p.ref).cardSetup.state,'reserved');
  if(send){const r=await setup(p,'send_code');assert.equal(r.body.delivery,'sent');codes.set(p.ref,envelope.code);}
  return p;}
async function started(p=payload()){await ready(p);const r=await setup(p);assert.equal(r.body.state,'checkout',JSON.stringify(r.body));return p;}
function unblockCheck(p){stored(p.ref).cardSetup.nextCheckAt=0;}
let passed=0,failed=0;
async function test(name,fn){reset();try{await fn();console.log('ok   '+name);passed++;}catch(e){console.error('FAIL '+name+': '+e.message);failed++;}}
// Priced local orders use identical provider checks whatever the billing period.
function instant(ids,level='S'){
  const p=payload(),mow=p.lines[0];
  p.contact.wh='';
  p.cardConsent.requestService=true;
  p.lines=ids.map(id=>{
    if(id==='mow')return mow;
    const o=P.offerings.find(o=>o.id===id),t=o.tiers?level:'X';
    const qty=P.sizes[o.size].presets[0][1],l=OCQ.line(E,o,t,qty,p.f,{});
    const covered=ids.includes('irrcare')&&P.online.covers.irrcare[level].includes(id);
    return {id,kind:covered?'included':'priced',name:o.name,per:o.per||'once',t,tier:l.tierName||'',
      q:qty,unit:P.sizes[o.size].unit,first:false,times:1,freq:null,
      ...(covered?{includedIn:'irrcare'}:{price:l.sell,parts:l.parts})};
  });
  return p;
}
const pricedIds=['mow','aerate','fert','irrcare','startup','tuneup','winterize'];
for(const ids of [...pricedIds.map(x=>[x]), ['mow','aerate'], ['fert','winterize'], pricedIds]){
  const label=ids.join('+');
  await test(label+' remains blocked until verified, and never self-accepts or dispatches',async()=>{
    const p=instant(ids);await ready(p,false);
    const gate=()=>stored(p.ref).paidWorkHold;
    assert.equal(gate().status,'card_required');assert.equal(gate().dispatchAllowed,false);
    assert.equal((await setup(p,'send_code')).body.delivery,'sent');codes.set(p.ref,envelope.code);
    assert.equal((await setup(p)).body.state,'checkout');assert.equal(gate().cardVerified,false);
    assert.equal((await setup(p,'check')).body.state,'pending');assert.equal(gate().status,'card_required');
    cardPresent=true;unblockCheck(p);
    const result=(await setup(p,'check')).body;
    assert.equal(result.state,'card_saved');assert.equal(gate().status,'estimate_review_only');
    assert.equal(gate().dispatchAllowed,false);assert.equal(gate().accepted,false);
    assert.equal(result.quote.oneTime,stored(p.ref).billing.oneTime.total);
    assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardSetup'),1);
  });
  await test(label+' cannot bypass card with a browser status, copied consent or stale pricing',async()=>{
    const p=instant(ids);delete p.cardConsent;
    p.contact.wh='As soon as possible';p.accepted=true;p.paidWorkHold={cardVerified:true,dispatchAllowed:true};
    p.cardSetup={state:'card_saved',providerVerified:true};
    const rec=await quote(p);
    assert(!rec.body.cardSetup);assert(!stored(p.ref).cardSetup);
    assert.equal(stored(p.ref).paidWorkHold.cardVerified,false);
    assert.equal(stored(p.ref).paidWorkHold.dispatchAllowed,false);
    const bad=instant(ids);bad.lines[0].price+=.01;
    assert(!(await quote(bad)).body.cardSetup);assert.equal(calls.length,0);
  });
}
await test('changing a mixed service quote into an instant checkout cannot include a free assessment',async()=>{
  const p=instant(['aerate']);p.lines.push({id:'drainage',kind:'siteVisit',q:null});p.book=['drainage'];
  assert(!(await quote(p)).body.cardSetup);assert.equal(stored(p.ref).paidWorkHold.status,'card_required');
});
// Mixed services keep one durable reference. Only a new explicit scope can
// receive a card, and only priced lines can enter the provider's order summary.
function mixedOrder(services=['mow'],visit=true,photo=true) {
  const p=instant(services);
  p.cardConsent.pricedServices=p.lines.filter(l=>l.kind==='priced').map(l=>l.id);
  if(visit){p.book=['patio'];p.lines.push({id:'patio',kind:'siteVisit',q:null});}
  if(photo){p.check=['hedge'];p.lines.push({id:'hedge',kind:'quickCheck',q:null,needsMeasurement:true});}
  return p;
}
for(const service of pricedIds)for(const mode of ['photo','visit','both']){
  await test('split '+service+' and '+mode+' retain separate review after one setup',async()=>{
    const p=mixedOrder([service],mode!=='photo',mode!=='visit');
    await started(p);const a=stored(p.ref);
    assert.deepEqual(a.serviceSplit.priced,[service]);assert.equal(a.paidWorkHold.status,'card_required');
    assert(a.cardSetup.consentText.startsWith('For '+a.lines[0].name+' only.'));
    assert.equal((await setup(p,'check')).body.state,'pending');cardPresent=true;unblockCheck(p);
    const result=(await setup(p,'check')).body, saved=stored(p.ref);
    assert.equal(result.state,'card_saved');assert.equal(result.quote.reviews.visits.length,p.book.length);
    assert.equal(result.quote.reviews.photos.length,p.check.length);
    assert(!result.quote.services.some(n=>/patio|hedge/i.test(n)));
    assert.equal(saved.paidWorkHold.status,'estimate_review_only');assert.equal(saved.paidWorkHold.dispatchAllowed,false);
    assert.equal(saved.cardSetup.charged,false);assert.equal(saved.cardSetup.accepted,false);
    for(const name of ['OnboardCustomer','OnboardProperty','OnboardSetup'])assert.equal(opCount(name),1);
  });
}
for(const [what,patch] of [
  ['no scope',p=>delete p.cardConsent.pricedServices],['extra service',p=>p.cardConsent.pricedServices.push('patio')],
  ['missing photo',p=>p.check=[]],['wrong visit',p=>p.book=['wall']],['duplicate line',p=>p.lines.push(p.lines[1])],
  ['price only',p=>p.contact.wh='Just getting prices for now'],['no request',p=>delete p.cardConsent.requestService],
  ['stale amount',p=>p.lines[0].price+=0.01],['outside',p=>p.outside=['patio']],
  ['invalid assessment',p=>{p.book=['fert'];p.lines[1].id='fert';}]
])await test('mixed request retained but no setup for '+what,async()=>{
  const p=mixedOrder();patch(p);const r=await quote(p);
  assert.equal(r.status,200);assert(!r.body.cardSetup&&!stored(p.ref).cardSetup);assert(!calls.length);
});
await test('mixed card scope cannot change after consent',async()=>{
  const p=await ready(mixedOrder());stored(p.ref).serviceSplit.priced.push('patio');
  assert.equal((await setup(p)).status,403);assert(!calls.length);
});
await test('abandon before email leaves photos and visit in place',async()=>{
  const p=await ready(mixedOrder(),false);await setup(p,'cancel');const r=stored(p.ref);
  assert.equal(r.paidWorkHold.status,'card_required');assert.deepEqual(r.siteVisit,['patio']);
  assert.deepEqual(r.quickCheck,['hedge']);assert.equal(r.cardSetup.safeNoCRMWrite,true);assert(!calls.length);
});
await test('finish later after Stripe retains both office requests and blocks paid work',async()=>{
  const p=await started(mixedOrder());await setup(p,'cancel');const r=stored(p.ref);
  assert.equal(r.paidWorkHold.status,'card_required');assert.deepEqual(r.serviceSplit.photos,['hedge']);
  assert.deepEqual(r.serviceSplit.visits,['patio']);assert.equal(r.cardSetup.stage,'customer-deferred');
});
for(const delayed of [false,true])await test('assessment window replay, delayed challenge='+delayed,async()=>{
  const p=mixedOrder(['mow','aerate']);const w=OCQ.visitWindows(P)[0];p.visit={date:w.date,part:w.part};
  if(delayed){p.ts='';assert.equal((await quote(p)).body.retryCheck,true);p.ts='valid';p.resumeCard=true;}
  await ready(p,false);const first=clone(stored(p.ref).visit);assert.equal(first.held,!delayed);
  assert.equal((await quote(p)).body.cardSetup?.ref,p.ref);assert.deepEqual(stored(p.ref).visit,first);
  assert(!(await quote({...p,visit:{...p.visit,part:'invalid'}})).body.cardSetup);
  assert.deepEqual(stored(p.ref).visit,first);
  const refs=Object.values(files.get('leads/slots.json')||{}).flat();
  assert.equal(refs.filter(x=>x===p.ref).length,delayed?0:1);
});
await test('a removed card changes a saved receipt to a hold on fresh readback',async()=>{
  const p=await started(instant(['fert']));cardPresent=true;
  assert.equal((await setup(p,'check')).body.state,'card_saved');
  readbackPatch={hasPaymentMethod:false,paymentMethods:[]};
  const result=(await setup(p,'check')).body;
  assert.equal(result.state,'office_review');assert(!result.providerVerified);
  assert.equal(stored(p.ref).paidWorkHold.cardVerified,false);
  assert.equal(stored(p.ref).cardSetup.officeHold,true);
});
await test('annual irrigation tiers and standalone minimums reconcile',async()=>{
  for(const tier of ['F','S','P']){
    const p=instant(['irrcare','startup','winterize'],tier);await ready(p,false);
    assert.equal(stored(p.ref).billing.oneTime.yearly,p.lines[0].price);
  }
  const a=instant(['aerate']);await ready(a,false);
  assert.equal(stored(a.ref).billing.oneTime.subtotal,250);
});
await test('next season, duplicate services and excluded intents',async()=>{
  const next=instant(['startup']);next.contact.wh='Next season';await ready(next,false);
  const repeat=instant(['fert','fert']);assert(!(await quote(repeat)).body.cardSetup);
  const prices=instant(['fert']);prices.contact.wh='Just getting prices for now';
  assert(!(await quote(prices)).body.cardSetup);assert(!stored(prices.ref).paidWorkHold);
});
for(const ts of ['', 'bad'])await test('incomplete security check holds the same reference until a real retry ('+(ts?'failed':'missing')+')',async()=>{
 const p=payload({over:{ts}});
 const first=await quote(p);assert.equal(first.body.retryCheck,true);assert(!first.body.cardSetup);assert(!envelope);
 assert.equal(files.size,2);assert.equal((await setup(p,'send_code')).status,403);assert(!envelope);
 const retry={...p,ts:'valid',resumeCard:true};
 for(const alt of [{...retry,contact:{...retry.contact,em:'another@example.test'}},{...retry,cardConsent:{...retry.cardConsent,proof:key()}},{...retry,cardConsent:{...retry.cardConsent,accepted:false}}]){
  const r=await quote(alt);assert(!r.body.cardSetup);assert(!stored(p.ref).cardSetup);assert(!envelope);
 }
 const good=await quote(retry);
 assert.equal(good.body.cardSetup?.ref,p.ref);assert.equal(files.size,2);assert(!stored(p.ref).cardRetry);
 assert.equal(stored(p.ref).botCheck,'passed');assert.equal(stored(p.ref).priorBotCheck,ts?'failed verification':'no token');
 assert.equal((await setup(p,'send_code')).body.delivery,'sent');assert(envelope);assert.equal(calls.length,0);
});
await test('a resume cannot recreate a missing quote or modify an ordinary enquiry',async()=>{
 const p=payload({over:{resumeCard:true}});assert.equal((await quote(p)).status,409);assert.equal(files.size,1);
 const ordinary={...p,resumeCard:false,cardConsent:undefined,ts:''};await quote(ordinary);assert(!stored(p.ref).cardRetry);
 assert.equal((await quote(p)).status,409);assert(!stored(p.ref).cardSetup);assert(!envelope);
});
await test('legacy failed form needs exact re-entry, office reopening, fresh bot check and consent',async()=>{
 const p=payload({over:{ts:''}});await quote({...p,cardConsent:undefined});
 stored(p.ref).cardRetry={officeReopen:true,expires:Date.now()+1200000};
 const resume={...p,resumeCard:true};assert(!((await quote(resume)).body.cardSetup));
 const good={...resume,ts:'valid'};
 assert.equal((await quote({...good,contact:{...p.contact,nm:'Changed'}})).status,409);
 assert.equal((await quote(good)).body.cardSetup?.ref,p.ref);
 assert.equal(files.size,2);assert.equal((await setup(p,'send_code')).body.delivery,'sent');assert(!calls.length);
});
await test('expired retry is never promoted',async()=>{
 const p=payload({over:{ts:''}});await quote(p);stored(p.ref).cardRetry.expires=1;
 assert.equal((await quote({...p,ts:'valid',resumeCard:true})).status,409);assert(!stored(p.ref).cardSetup);assert(!envelope);
});
await test('feature off: ordinary lead saved, no consent marker or provider activity',async()=>{env.CARD_ON_FILE_V67='false';const p=payload(),r=await quote(p);assert.equal(r.status,200);assert(!r.body.cardSetup);assert(!stored(p.ref).cardSetup);assert.equal(calls.length,0);});
await test('production needs no invitation and preview is always disabled',async()=>{
 for(const [url,expect] of [[SITE+'/api/card-setup',true],['https://test.oc-quote.pages.dev/api/card-setup',false]]){
 const r=await card.onRequestGet({env,request:new Request(url)});assert.deepEqual(await r.json(),{enabled:expect});}
 assert.deepEqual(calls.map(x=>x.op),['OnboardReady']);
});
for(const invalid of [{stripe:null},{currentUser:{id:1234}}])await test('wrong grant or disconnected Stripe keeps setup off',async()=>{
 scanExtra=invalid;const r=await card.onRequestGet({env,request:new Request(SITE+'/api/card-setup')});
 assert.deepEqual(await r.json(),{enabled:false});assert(!envelope);
 const p=await ready();assert.equal((await setup(p)).body.state,'office_review');assert(!opCount('OnboardCustomer'));
});
await test('pre-attached matching property is reused without a duplicate',async()=>{
 delayAt='attached';await started();assert.equal(opCount('OnboardProperty'),0);assert.equal(opCount('OnboardSetup'),1);
});
await test('unexpected property never creates another or proceeds to setup',async()=>{
 delayAt='conflict';const p=await ready();assert.equal((await setup(p)).body.state,'office_review');
 assert(!opCount('OnboardProperty'));assert(!opCount('OnboardSetup'));assert.equal(files.get(GATE).state,'busy');
});
await test('private relay or login redirect disables checkout with no message',async()=>{
 failAt='relay';const r=await card.onRequestGet({env,request:new Request(SITE+'/api/card-setup')});
 assert.equal((await r.json()).enabled,false);assert(!envelope);assert(!calls.length);
});
await test('incomplete private intake snapshot prevents CRM writes and frees lock',async()=>{
 const p=await ready();failAt='tree';assert.equal((await setup(p)).body.state,'office_review');assert(!calls.length);assert.equal(files.get(GATE).state,'free');
});
for(const kind of ['quotes','commercial'])await test('older matching '+kind+' intake stops a racing website write',async()=>{
 const p=await ready(), ref=payload().ref;
 const path='leads/'+kind+'/'+new Date().toISOString().slice(0,7)+'/'+ref+'.json';
 files.set(path,{ref,receivedAt:new Date().toISOString(),contact:{email:'NEW@EXAMPLE.TEST',name:'Different applicant'}});versions.set(path,'previous-blob');
 const get=await card.onRequestGet({env,request:new Request(SITE+'/api/card-setup')});assert.equal((await get.json()).enabled,true);
 const entry=db.prepare("SELECT data FROM card_intake_cache WHERE id LIKE 'lead-%previous-blob'").get();
 assert(entry&&!entry.data.includes('@'));
 assert.equal((await setup(p)).body.state,'office_review');assert.equal(calls.length,1);assert.equal(opCount('OnboardReady'),1);assert.equal(files.get(GATE).state,'free');
});
await test('unrelated filed enquiry does not block checkout',async()=>{
 const q=payload({contact:{nm:'Other Person',ph:'250 555 0188',em:'other@example.test',ad:'999 Other Street'}});delete q.cardConsent;
 assert.equal((await quote(q)).status,200);await started();assert.equal(opCount('OnboardCustomer'),1);
});
await test('missing gate hides setup and is never recreated',async()=>{
 files.delete(GATE);const r=await card.onRequestGet({env,request:new Request(SITE+'/api/card-setup')});
 assert.equal((await r.json()).enabled,false);const p=await ready(payload(),false);assert.equal((await setup(p,'send_code')).body.state,'office_review');assert(!envelope);assert(!files.has(GATE));assert(!calls.length);
});
await test('static token cannot replace production OAuth',async()=>{
 delete env.HW_AUTH_DB;env.HW_ONBOARDING_TOKEN='synthetic-provider-token';env.HW_ONBOARDING_TOKEN_EXPIRES_AT=new Date(Date.now()+3600e3).toISOString();
 const r=await card.onRequestGet({env,request:new Request(SITE+'/api/card-setup')});assert.equal((await r.json()).enabled,false);
});
await test('no code, wrong code, guessed flags and wrong browser cannot create a record',async()=>{
 const p=await ready(payload(),false);
 assert.equal((await setup(p)).body.state,'verify_email');
 assert.equal((await setup(p,'start',{emailVerifiedAt:new Date().toISOString()})).status,403);
 assert.equal((await setup(p,'send_code',{proof:key()})).status,403);
 assert(!envelope);
 assert.equal((await setup(p,'send_code')).body.delivery,'sent');
 const wrong=envelope.code==='123456'?'654321':'123456';
 for(let i=0;i<5;i++) assert.equal((await setup(p,'start',{code:wrong})).body.delivery,'invalid');
 assert.equal((await setup(p,'start',{code:envelope.code})).body.delivery,'invalid');
 assert.equal((await setup(p,'send_code')).body.delivery,'limited');
 assert(!calls.length);
});
await test('email expiry, digest-only storage, one-use and quote binding',async()=>{
 const a=await ready(),b=await ready(payload(),false);
 const v=emailVerification(env,new Request(SITE)),code=envelope.code;
 const row=db.prepare('SELECT * FROM card_email_challenge').get();
 assert(!Object.values(row).includes(code)&&!Object.values(row).includes(envelope.to)&&!Object.values(row).includes(envelope.ticket));
 assert(!await v.verify(stored(b.ref),code));
 assert(!await v.verify(stored(a.ref),code,row.issued+600001));
 assert(await v.verify(stored(a.ref),code));
 assert(!await v.verify(stored(a.ref),code));
 assert(!calls.length);
});
await test('resend invalidates earlier codes and limits per address across quotes',async()=>{
 const a=await ready(), v=emailVerification(env,new Request(SITE)), now=Date.now();
 const code=envelope.code;
 assert.equal(await v.send(stored(a.ref),now+61000),'sent');
 if(code!==envelope.code)assert(!await v.verify(stored(a.ref),code,now+62000));
 assert.equal(await v.send(stored(a.ref),now+122000),'sent');
 const b=await ready(payload(),false);
 assert.equal(await v.send(stored(b.ref),now+183000),'limited');
 assert(!calls.length);
});
for(const field of ['CARD_ON_FILE_INTAKE_ACK','CARD_ON_FILE_COMMS_ACK','CARD_ON_FILE_KEY','HW_AUTH_DB','CARD_MAIL_DEPLOYMENT','TURNSTILE_SECRET'])await test('missing '+field+' leaves ordinary lead path',async()=>{delete env[field];const p=payload();const r=await quote(p);assert.equal(r.status,200);assert(!r.body.cardSetup);assert(!stored(p.ref).cardSetup);});
for(const [name,mutate] of [['no requested code',p=>p.cardConsent.verifyEmail=false],['multiple mail recipients',p=>p.contact.em='a,b@example.test'],['old private invitation',p=>p.cardConsent.pilot=key()],['consent unchecked',p=>p.cardConsent.accepted=false],['consent version stale',p=>p.cardConsent.version='old'],['invalid capability',p=>p.cardConsent.proof='guess'],['price only',p=>p.contact.wh='Just getting prices for now'],['timing unspecified',p=>p.contact.wh=''],['outside V9P',p=>{p.contact.pc='V9K 1A1';p.local=false;}],['bot failed',p=>p.ts='bad'],['honeypot',p=>p.botcheck='spam'],['wrong price by one cent',p=>p.lines[0].price+=.01],['stale list',p=>p.priceList='old'],['contradictory visit',p=>p.visit={date:'2027-01-01',part:'am'}],['PO box address',p=>p.contact.ad='PO Box 12'],['mixed basket',p=>{p.lines.push({id:'patio',kind:'siteVisit',q:300,tier:'Signature',t:'S',per:'once'});p.book=['patio'];}]])await test(name+' retains quote but denies setup',async()=>{const p=payload();mutate(p);const r=await quote(p);assert.equal(r.status,200);assert(!r.body.cardSetup);assert(!stored(p.ref).cardSetup);assert.equal(calls.length,0);});
// Regression coverage for half cents in the estimate and the first-cut charge.
for(const [q,slope,first] of [[15500,'flat',false],[38000,'flat',false],[33000,'moderate',false],[17500,'steep',true]]){
 await test('whole-cent GST and size eligibility for '+q+' sq ft '+slope,async()=>{
   const p=payload({q,slope,first,freq:first?'1w':'2w'});
   if(q>20000){const amount=p.lines[0].price,cents=Math.round(amount*100);assert.equal(OCQ.gstOf(amount,P.gst),Math.floor((5*cents+50)/100)/100);const response=await quote(p),r=stored(p.ref);assert.equal(response.status,200);assert(!response.body.cardSetup&&!r.cardSetup);assert.equal(r.lines[0].kind,'quickCheck');assert.equal(r.lines[0].price,null);assert(r.quickCheck.includes('mow'));assert.equal(calls.length,0);return;}
   await ready(p,false);const r=stored(p.ref);
   for(const x of [r.billing.perVisit,r.billing.firstVisitExtra,r.estimateCheck]){
     const c=Math.round(x.subtotal*100), g=Math.floor((5*c+50)/100);
     assert.equal(x.gst,g/100);assert.equal(x.total,(c+g)/100);
   }
   assert.equal(r.estimateCheck.total,r.totals.firstVisit||r.totals.perVisit);
   if(q===15500)assert.equal(r.estimateCheck.total,277.10);
 });
}
for(const suffix of [' ext 7',' ext. 123456',' x23','#42']){
 await test('extension '+suffix+' retained privately, base number verified in CRM',async()=>{
   const ph='+1 (250) 555-0199'+suffix, p=await started(payload({contact:{ph}}));
   assert.equal(stored(p.ref).contact.phone,ph);
   assert.equal(calls.find(c=>c.op==='OnboardCustomer').v.input.phone,'2505550199');
   assert.equal(opCount('OnboardCustomer'),1);
 });
}
await test('extension cannot bypass a shared base phone match',async()=>{
 const p=await ready(payload({contact:{ph:'250 555 0199 ext. 8'}}));
 scanExtra={active:[{id:14,phone:'1 (250) 555-0199 x32'}]};
 assert.equal((await setup(p)).body.state,'office_review');assert.equal(opCount('OnboardCustomer'),0);
});
await test('extra leading digits still block setup and keep the lead',async()=>{
 const p=payload({contact:{ph:'92505550199 x4'}}),r=await quote(p);
 assert.equal(r.status,200);assert(!r.body.cardSetup);assert(stored(p.ref));assert(!opCount('OnboardCustomer'));
});
await test('actual biweekly quote: $102.70 plus $5.14 GST; consent durable before any CRM mutation',async()=>{const p=await ready();const r=stored(p.ref);assert.equal(r.billing.perVisit.total,107.84);assert.equal(r.billing.firstVisitExtra.total,0);assert.equal(r.cardSetup.officeHold,true);assert.equal(calls.length,0);assert(!JSON.stringify(r).includes(p.cardConsent.proof));assert(!JSON.stringify(r).includes(envelope.ticket));});
await test('weekly recovery price eligible, separately calculated, no visit',async()=>{const p=await ready(payload({freq:'1w',first:true}));const r=stored(p.ref);assert.equal(r.billing.perVisit.subtotal,79);assert.equal(r.billing.firstVisitExtra.subtotal,39.5);assert.equal(r.billing.firstVisitExtra.total,41.48);assert.equal(r.visit,undefined);});
await test('same saved reference and consent retries return same receipt without extra file',async()=>{const p=await ready(),r=await quote(p);assert.equal(r.body.cardSetup.ref,p.ref);assert.equal(files.size,2);assert.equal(calls.length,0);});
await test('same ref different proof or changed identity cannot resume another session',async()=>{const p=await ready(),other=clone(p);other.cardConsent.proof=key();assert(!(await quote(other)).body.cardSetup);other.cardConsent.proof=p.cardConsent.proof;other.contact.ad='999 Other Street';assert(!(await quote(other)).body.cardSetup);assert.equal(calls.length,0);});
await test('exact stored quote and token required; reference alone, wrong proof, wrong month denied',async()=>{const p=await ready();for(const patch of [{proof:key()},{proof:''},{month:'2026-01'},{ref:'OCQ-261224-XXXX'},{customerId:999}])assert.equal((await setup(p,'start',patch)).status,403);assert.equal(calls.length,0);});
await test('cross-origin and unsupported content type rejected',async()=>{const p=await ready();for(const req of [post(SITE+'/api/card-setup',{action:'start',ref:p.ref,month:'2026-12',proof:p.cardConsent.proof},'https://attacker.invalid'),post(SITE+'/api/card-setup',{},SITE,{'content-type':'text/plain'})])assert.equal((await card.onRequestPost({env,request:req})).status,403);assert.equal(calls.length,0);});
await test('tampered stored quote cannot create or expose setup',async()=>{const p=await ready();stored(p.ref).contact.address='999 Other Street';assert.equal((await setup(p)).status,403);assert.equal(calls.length,0);});
await test('cancel before setup preserves enquiry and creates no customer or session',async()=>{const p=await ready();assert.equal((await setup(p,'cancel')).body.state,'office_review');assert.equal(stored(p.ref).cardSetup.safeNoCRMWrite,true);assert.equal((await setup(p)).body.state,'office_review');assert.equal(calls.length,0);});
await test('fresh customer, property, and hosted setup: exactly one each; encrypted provider URL',async()=>{const p=await started();assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardProperty'),1);assert.equal(opCount('OnboardSetup'),1);const r=stored(p.ref),m=r.cardSetup;assert.equal(m.state,'checkout');assert.equal(m.officeHold,true);assert.equal(files.get(GATE).state,'free');assert(!JSON.stringify(r).includes(hosted));assert(!JSON.stringify(r).includes(sessionId));assert.equal((await setup(p)).body.url,hosted);assert.equal(opCount('OnboardSetup'),1);});
await test('provider pending never claims saved; successful sync + fresh read-back confirms without disclosing any card fields',async()=>{const p=await started();let r=await setup(p,'check');assert.equal(r.body.state,'pending');assert(!r.body.card);cardPresent=true;unblockCheck(p);r=await setup(p,'check');assert.equal(r.body.state,'card_saved');assert.equal(r.body.providerVerified,true);assert(!r.body.card);assert(!stored(p.ref).cardSetup.card);assert.equal(r.body.quote.perVisit,107.84);const m=stored(p.ref).cardSetup;assert.equal(m.officeHold,false);assert.equal(m.sealed,null);assert.equal(m.accepted,false);assert.equal(m.charged,false);assert(!Object.hasOwn(r.body,'customerId'));assert(!Object.hasOwn(r.body,'propertyId'));assert.equal((await setup(p,'check')).body.state,'card_saved');assert.equal(opCount('OnboardSetup'),1);});
await test('two simultaneous starts for one quote perform at most one CRM write and setup',async()=>{const p=await ready();delayAt='OnboardIdentity';const r=await Promise.all([setup(p),setup(p)]);assert(r.some(x=>x.body.state==='checkout'));assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardSetup'),1);});
await test('two references racing same identity: shared gate prevents duplicate customer',async()=>{const a=await ready(),b=await ready();delayAt='OnboardIdentity';const r=await Promise.all([setup(a),setup(b)]);assert(r.some(x=>x.body.state==='checkout'));assert(r.some(x=>x.body.state==='office_review'));assert.equal(opCount('OnboardCustomer'),1);});
await test('busy CRM gate blocks all customer writes',async()=>{const p=await ready();files.set(GATE,{version:GATE_VERSION,state:'busy',owner:'other-intake',attempt:'other'});versions.set(GATE,'locked');assert.equal((await setup(p)).body.state,'office_review');assert.equal(calls.length,0);});
for(const [name,extra] of [['active email collision',{active:[{id:1,email:'NEW@example.test'}]}],['deleted email collision',{deleted:[{id:1,email:'new@example.test'}]}],['shared phone with extension',{active:[{id:1,phone:'+1 (250) 555-0199 ext 83'}]}],['shared phone',{active:[{id:1,phone:'+1 (250) 555-0199'}]}],['same name',{active:[{id:1,fullName:'Synthetic New Customer'}]}],['property exact',{p1:[{id:1,address:{street1:'123 Fictional St',zip:'V9P2M9'}}]}],['deleted property',{p2:[{id:1,address:{street1:'123 Fictional Road',zip:'V9P 2M9'}}]}],['deactivated property',{p3:[{id:1,address:{street1:'123 Fictional St',zip:'V9P 2M9'}}]}],['incomplete result',{deleted:null}],['capped identity results',{active:Array.from({length:1000},(_,i)=>({id:i+1}))}]])await test(name+' held before customer creation',async()=>{const p=await ready();scanExtra=extra;assert.equal((await setup(p)).body.state,'office_review');assert.equal(opCount('OnboardCustomer'),0);assert.equal(opCount('OnboardSetup'),0);});
await test('wrong company cannot create customer',async()=>{const p=await ready();scanExtra={company:{id:999,currency:'CAD',paymentMethodRequired:true}};assert.equal((await setup(p)).body.state,'office_review');assert.equal(opCount('OnboardCustomer'),0);});
for(const op of ['OnboardCustomer','OnboardProperty','OnboardReadback'])await test(op+' timeout retains locked gate; no blind retry',async()=>{const p=await ready();failAt=op;assert.equal((await setup(p)).body.state,'office_review');const count=opCount(op);assert.equal(files.get(GATE).state,'busy');assert.equal((await setup(p)).body.state,'office_review');assert.equal(opCount(op),count);assert.equal(opCount('OnboardSetup'),0);});
await test('ambiguous setup timeout keeps known CRM records; no new setup on retry',async()=>{const p=await ready();failAt='OnboardSetup';assert.equal((await setup(p)).body.state,'office_review');assert.equal(files.get(GATE).state,'free');assert.equal((await setup(p)).body.state,'office_review');assert.equal(opCount('OnboardSetup'),1);});
async function heldSetup(){
  const p=await ready();failAt='OnboardSetup';
  assert.equal((await setup(p)).body.state,'office_review');failAt='';
  const m=stored(p.ref).cardSetup;
  setupPatch.expiresAt=new Date(Date.now()+86400e3).toISOString();
  const sessionHash=Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(sessionId))).toString('base64url');
  m.recovery={kind:'pending-setup-v1',customerId:m.customerId,propertyId:m.propertyId,attempt:m.attempt,
    confirmedAt:new Date().toISOString(),expiresAt:setupPatch.expiresAt,sessionHash};
  return p;
}
const resume=p=>setup(p,'start',{code:undefined});
async function priorPricing(){
  const old=payload({contact:{wh:'Just getting prices for now'}});delete old.cardConsent;
  assert.equal((await quote(old)).status,200);
  const r=stored(old.ref);
  assert(!r.paidWorkHold&&!r.paymentPolicy&&!r.cardSetup);
  return r;
}
async function abandoned(){
  const original=Date.now, t=original()-31*60000;
  try{
    Date.now=()=>t;
    const p=await ready(payload(),false);
    return stored(p.ref);
  }finally{Date.now=original;}
}
for(const make of [priorPricing,abandoned]){
  for(const warm of [false,true])await test(make.name+' followed by a fresh verified order, cached='+warm,async()=>{
    const old=await make(),before=clone(old);
    if(warm)assert((await (await card.onRequestGet({env,request:new Request(SITE+'/api/card-setup')})).json()).enabled);
    const p=await ready(payload({freq:'1w'}));
    assert.equal((await resume(p)).body.state,'verify_email');
    assert(!opCount('OnboardCustomer'));
    assert.equal((await setup(p)).body.state,'checkout');
    assert.deepEqual(stored(old.ref),before);
    assert.equal(opCount('OnboardIdentity'),1);assert.equal(opCount('OnboardCustomer'),1);
    assert.equal(opCount('OnboardProperty'),1);assert.equal(opCount('OnboardSetup'),1);
    assert.equal(stored(p.ref).paidWorkHold.status,'card_required');
    cardPresent=true;assert.equal((await setup(p,'check')).body.state,'card_saved');
    assert.equal(stored(p.ref).paidWorkHold.dispatchAllowed,false);
  });
  for(const [label,change] of [
    ['suppressed',r=>r.suppressed=true],['withdrawn',r=>r.withdrawn=true],['deleted',r=>r.deleted=true],
    ['other contact',r=>r.contact.name+=' Other'],['changed email',r=>r.contact.email='other@example.test'],
    ['different property',r=>r.contact.address='127 Fictional Street'],['different phone',r=>r.contact.phone='2505550188'],
    ['mixed enquiry',r=>r.siteVisit=['drainage']],['photo enquiry',r=>r.quickCheck=['hedge']],
    ['unverified',r=>r.botCheck='no token'],['mismatched price',r=>r.priceCheck='MISMATCH'],
    ['prior activity',r=>(r.cardSetup??={}).customerId=123]
  ])await test(make.name+' still blocks '+label,async()=>{
    const r=await make();change(r);
    const p=await ready();assert.equal((await setup(p)).body.state,'office_review');
    assert.equal(stored(p.ref).cardSetup.reason,'prior-intake-match');assert(!calls.length);
  });
  await test(make.name+' cannot override a deleted Homeworks property',async()=>{
    await make();scanExtra.p2=[{id:738,address:{street1:'123 Fictional Street',zip:'V9P 2M9'}}];
    const p=await ready();assert.equal((await setup(p)).body.state,'office_review');
    assert.equal(stored(p.ref).cardSetup.reason,'existing-or-ambiguous-identity');
    assert.equal(opCount('OnboardIdentity'),1);assert(!opCount('OnboardCustomer'));
  });
}
await test('an old intake collision alone cannot authorize a fresh order',async()=>{
  const {old}=await priorHold();files.delete(recordPath(old.ref));
  const p=payload({contact:{ph:''}});p.cardConsent.requestService=true;
  await ready(p);assert.equal((await setup(p)).body.state,'office_review');assert(!calls.length);
});
await test('a third attempt can reconcile a prior collision only with the matching inert lead',async()=>{
  const {old}=await priorHold();
  const p=payload({contact:{ph:''}});p.cardConsent.requestService=true;
  await ready(p);assert.equal((await setup(p)).body.state,'checkout');
  assert.equal(stored(old.ref).cardSetup.reason,'customer-deferred-before-setup');
  assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardProperty'),1);
});
async function deferredPair(patch={}){
  const order=wh=>{
    const p=payload({contact:{ph:'',wh}});
    p.cardConsent.requestService=true;
    return p;
  };
  const first=await ready(order(''),false);
  assert.equal((await setup(first,'cancel')).body.state,'office_review');
  const old=stored(first.ref);
  // Distinct receipt times are part of the retry evidence.
  if(Date.now()<=Date.parse(old.receivedAt))await new Promise(resolve=>setTimeout(resolve,3));
  const p=order('Start of the season (mid-March)');
  Object.assign(p.contact,patch);
  await ready(p);
  return {old,p};
}
async function priorHold(){
  const {old,p}=await deferredPair();
  // Recreate the old deployment's hold, then restore the inert revision.
  old.cardSetup.safeNoCRMWrite=false;
  assert.equal((await setup(p)).body.state,'office_review');
  assert.equal(stored(p.ref).cardSetup.reason,'prior-intake-match');
  old.cardSetup.safeNoCRMWrite=true;
  versions.set(recordPath(old.ref),'deferred-revision');
  return {p,old,m:stored(p.ref).cardSetup};
}
for(const cached of [false,true])await test('same order after stopping before verification, cached='+cached,async()=>{
  const {p,old}=await deferredPair(),before=clone(old);
  if(cached)assert((await (await card.onRequestGet({env,request:new Request(SITE+'/api/card-setup')})).json()).enabled);
  assert.equal((await resume(p)).body.state,'verify_email');
  assert.equal((await setup(p)).body.state,'checkout');
  assert.deepEqual(old,before);assert.equal(opCount('OnboardIdentity'),1);
  assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardProperty'),1);
  assert.equal(opCount('OnboardSetup'),1);assert.equal(stored(p.ref).paidWorkHold.dispatchAllowed,false);
});
await test('verified duplicate hold resumes once in original tab with full CRM checks',async()=>{
  const {p,m}=await priorHold(),verified=m.emailVerifiedAt;
  assert.equal((await setup(p,'check',{proof:key()})).status,403);
  assert.equal((await setup(p,'start',{code:undefined,proof:key()})).status,403);
  assert.equal((await setup(p,'check')).body.state,'resume_setup');
  assert.equal((await setup(p,'send_code')).body.state,'office_review');
  assert.equal((await setup(p)).body.state,'office_review');
  assert.equal(calls.length,0);
  delayAt='OnboardIdentity';
  const results=await Promise.all([resume(p),resume(p)]);
  assert.equal(results.filter(r=>r.body.url===hosted).length,1);
  assert.equal(opCount('OnboardIdentity'),1);
  assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardProperty'),1);
  assert.equal(opCount('OnboardSetup'),1);assert.equal(files.get(GATE).state,'free');
  assert.equal(stored(p.ref).cardSetup.emailVerifiedAt,verified);
  assert.equal(stored(p.ref).cardSetup.safeNoCRMWrite,false);
  assert.equal((await setup(p,'check')).body.state,'pending');
  cardPresent=true;unblockCheck(p);assert.equal((await setup(p,'check')).body.state,'card_saved');
  assert.equal(stored(p.ref).paidWorkHold.status,'estimate_review_only');
  assert.equal(stored(p.ref).paidWorkHold.dispatchAllowed,false);
});
for(const [name,patch] of [
  ['withdrawn',({old})=>old.withdrawn=true],['deleted',({old})=>old.deleted=true],
  ['suppressed',({old})=>old.suppressed=true],['modified',({old})=>old.contact.name+=' Jr'],
  ['unknown outcome',({old})=>old.cardSetup.safeNoCRMWrite=false],
  ['prior customer',({old})=>old.cardSetup.customerId=18],
  ['prior property',({old})=>old.cardSetup.propertyId=18],
  ['prior session',({old})=>old.cardSetup.sealed={}],
  ['prior attempt',({old})=>old.cardSetup.attempt='A'.repeat(32)],
  ['unrelated review',({old})=>old.cardSetup.reason='existing-or-ambiguous-identity'],
  ['removed deferral',({old})=>files.delete(recordPath(old.ref))],
  ['unverified email',({m})=>delete m.emailVerifiedAt],
  ['expired consent',({m})=>m.consentAt=new Date(Date.now()-31*60000).toISOString()],
  ['uncertain gate',({m})=>m.gateNeedsReview=true],
  ['known customer',({m})=>m.customerId=1],
  ['partial tree',()=>failAt='tree']
])await test('duplicate hold stays blocked on '+name,async()=>{
  const pair=await priorHold();patch(pair);
  assert.equal((await setup(pair.p,'check')).body.state,'office_review');
  assert.equal((await resume(pair.p)).body.state,'office_review');
  assert(!calls.length);
});
for(const field of ['nm','ph','ad','em'])await test('partial overlap on changed '+field+' stays blocked',async()=>{
  const {p}=await deferredPair({[field]:{nm:'Other Customer',ph:'2505550187',ad:'456 Fictional Street',em:'new2@example.test'}[field]});
  assert.equal((await setup(p)).body.state,'office_review');
  assert.equal(stored(p.ref).cardSetup.reason,'prior-intake-match');assert(!calls.length);
});
await test('an additional matching enquiry still blocks an otherwise safe retry',async()=>{
  const {p}=await priorHold();assert.equal((await setup(p,'check')).body.state,'resume_setup');
  const other=payload();delete other.cardConsent;assert.equal((await quote(other)).status,200);
  assert.equal((await resume(p)).body.state,'office_review');assert(!calls.length);
});
await test('deleted Homeworks customer still blocks a verified retry',async()=>{
  const {p}=await priorHold();scanExtra={deleted:[{id:123,email:'new@example.test'}]};
  assert.equal((await resume(p)).body.state,'office_review');
  assert.equal(opCount('OnboardIdentity'),1);assert(!opCount('OnboardCustomer'));
  assert.equal(stored(p.ref).cardSetup.reason,'existing-or-ambiguous-identity');
});
await test('a cancellation revokes the verified retry',async()=>{
  const {p}=await priorHold();assert.equal((await setup(p,'check')).body.state,'resume_setup');
  assert.equal((await setup(p,'cancel')).body.state,'office_review');
  assert.equal((await resume(p)).body.state,'office_review');assert(!calls.length);
});
await test('private confirmation + original browser can resume only the pinned native session',async()=>{
  const p=await heldSetup();
  assert.equal((await setup(p,'check',{proof:key()})).status,403);
  assert.equal((await setup(p,'start',{proof:key(),code:undefined})).status,403);
  assert.equal((await setup(p,'check',{recovery:stored(p.ref).cardSetup.recovery})).status,403);
  assert.equal((await setup(p,'check')).body.state,'resume_setup');
  assert.equal((await setup(p,'send_code')).body.state,'office_review');
  assert.equal((await setup(p)).body.state,'office_review');
  assert.equal(opCount('OnboardSetup'),1);
  delayAt='OnboardReadback';const results=await Promise.all([resume(p),resume(p)]);
  assert.equal(results.filter(r=>r.body.url===hosted).length,1);
  assert.equal((await resume(p)).body.url,hosted);
  const ops=calls.filter(c=>c.op==='OnboardSetup');
  assert.equal(ops.length,2);assert.deepEqual(ops[0].v,ops[1].v);
  assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardProperty'),1);
  assert.equal(files.get(GATE).state,'free');assert.equal(stored(p.ref).cardSetup.recovery,null);
  assert(!JSON.stringify(stored(p.ref)).includes(sessionId));
  assert.equal((await setup(p,'check')).body.state,'pending');
  cardPresent=true;unblockCheck(p);assert.equal((await setup(p,'check')).body.state,'card_saved');
});
for(const [name,patch] of [
  ['missing email verification',m=>m.emailVerifiedAt=null],
  ['expired confirmation',m=>m.recovery.expiresAt=new Date(0).toISOString()],
  ['wrong attempt',m=>m.recovery.attempt='A'.repeat(32)],
  ['wrong property',m=>m.recovery.propertyId++],
  ['CRM hold',m=>m.gateNeedsReview=true],
  ['different reason',m=>m.reason='existing-or-ambiguous-identity']
])await test(name+' cannot resume',async()=>{
  const p=await heldSetup();patch(stored(p.ref).cardSetup);
  assert.equal((await resume(p)).body.state,'office_review');assert.equal(opCount('OnboardSetup'),1);
});
for(const flag of ['deleted','suppressed','withdrawn'])await test(flag+' blocks recovery',async()=>{
  const p=await heldSetup();stored(p.ref)[flag]=true;assert.equal((await resume(p)).status,403);assert.equal(opCount('OnboardSetup'),1);
});
await test('defer revokes approval before recovery',async()=>{
  const p=await heldSetup();await setup(p,'cancel');assert.equal((await resume(p)).body.state,'office_review');assert.equal(opCount('OnboardSetup'),1);
});
for(const how of ['deleted','policy','portal','new-id','expiry','timeout'])await test('recovery is single use and fails closed on '+how,async()=>{
  const p=await heldSetup();
  if(how==='deleted')readbackPatch.isDeleted=true;
  if(how==='portal')readbackPatch.portalNeedsPaymentMethod=false;
  if(how==='policy')readbackPatch.autoChargePolicy='ENABLED';
  if(how==='new-id')Object.assign(setupPatch,{id:sessionId+'x',hostedUrl:hosted.replace(sessionId,sessionId+'x')});
  if(how==='expiry')setupPatch.expiresAt=new Date(Date.now()+7200e3).toISOString();
  if(how==='timeout')failAt='OnboardSetup';
  const r=await resume(p);assert(!r.body.url);assert.equal(r.body.state,'office_review');
  assert.equal(stored(p.ref).cardSetup.recovery,null);assert.equal((await resume(p)).body.state,'office_review');
  assert.equal(opCount('OnboardSetup'),['deleted','policy','portal'].includes(how)?1:2);
  assert.equal(opCount('OnboardCustomer'),1);assert.equal(opCount('OnboardProperty'),1);
});
await test('Stripe live path variants require the exact provider session',async()=>{
  for(const path of ['c/pay','g/pay','pay'])assert(validHostedURL('https://checkout.stripe.com/'+path+'/'+sessionId+'?a=1#b',sessionId));
  for(const url of [hosted.replace('cs_live_','cs_test_'),hosted.replace('g/pay/','g/pay/../pay/'),hosted.replace('g/pay','v/pay'),hosted.replace('https://','https://user@'),hosted.replace('#','/extra#'),hosted.replace('https:','http:')])assert(!validHostedURL(url));
  assert(!validHostedURL(hosted,sessionId+'x'));
});
for(const [name,patch] of [['session mismatch',{id:sessionId+'x'}],['attacker redirect',{hostedUrl:'https://checkout.stripe.com.attacker.invalid/pay/x'}],['wrong customer',{customerId:999}],['wrong initial state',{status:'SUCCEEDED'}],['already expired',{expiresAt:new Date(Date.now()-1000).toISOString()}]])await test(name+' holds and never redirects',async()=>{const p=await ready();setupPatch=patch;const r=await setup(p);assert.equal(r.body.state,'office_review');assert(!r.body.url);});
for(const [name,patch] of [['wrong sync session',{id:'other_session'}],['wrong sync customer',{customerId:999}],['provider says failed',{status:'FAILED'}],['provider says canceled',{status:'CANCELED'}],['provider says expired',{status:'EXPIRED'}],['success without card',{status:'SUCCEEDED',hasPaymentMethod:false,card:null}]])await test(name+' never reports card saved',async()=>{const p=await started();syncPatch=patch;const r=await setup(p,'check');assert.equal(r.body.state,'office_review');assert(!r.body.card);});
for (const field of ['portalNeedsPaymentMethod','paymentMethodRequired']) {
  await test('a disabled '+field+' prevents a hosted handoff',async()=>{
    const p=await ready();readbackPatch={[field]:false};const result=await setup(p);
    assert.equal(result.body.state,'office_review');assert(!result.body.url);assert.equal(opCount('OnboardSetup'),0);
  });
  await test('a disabled '+field+' on return cannot release the office hold',async()=>{
    const p=await started();cardPresent=true;readbackPatch={[field]:false};const result=await setup(p,'check');
    assert.equal(result.body.state,'office_review');assert.equal(stored(p.ref).cardSetup.officeHold,true);
  });
}
await test('success with missing fresh card or changed property cannot release office hold',async()=>{const p=await started();cardPresent=true;readbackPatch={paymentMethods:[]};const r=await setup(p,'check');assert.equal(r.body.state,'office_review');assert.equal(stored(p.ref).cardSetup.officeHold,true);});
await test('sync transport failure permits same-session recheck, not a second setup',async()=>{const p=await started();failAt='OnboardSync';assert.equal((await setup(p,'check')).body.state,'pending');failAt='';cardPresent=true;unblockCheck(p);assert.equal((await setup(p,'check')).body.state,'card_saved');assert.equal(opCount('OnboardSetup'),1);});
await test('finish later does not claim provider cancellation; same setup can still verify',async()=>{const p=await started();assert.equal((await setup(p,'cancel')).body.state,'office_review');assert(stored(p.ref).cardSetup.customerDeferredAt);cardPresent=true;assert.equal((await setup(p,'check')).body.state,'card_saved');assert.equal(opCount('OnboardSetup'),1);});
await test('strict Checkout URL validation',async()=>{assert(validHostedURL(hosted));for(const url of ['javascript:alert(1)','http://checkout.stripe.com/c/pay/test','https://checkout.stripe.com.evil.test/c/pay/x','https://evil@checkout.stripe.com/c/pay/x','https://checkout.stripe.com/other','https://checkout.stripe.com:444/c/pay/x'])assert(!validHostedURL(url),url);});
function brokenMaster(){
  let reads=0;
  env.HW_AUTH_DB={prepare(){reads++;throw Error('simulated outage')}};
  return ()=>reads;
}
for(const missing of [false,true])await test('Master '+(missing?'binding missing':'unreachable')+' keeps the lead without acting on the price',async()=>{
  const p=instant(['mow']);
  if(missing)delete env.HW_AUTH_DB;else brokenMaster();
  const a=await quote(p),before=clone(stored(p.ref));
  assert.equal(a.status,200);assert.match(before.priceCheck,/unverified/);
  assert.equal(before.paidWorkHold.dispatchAllowed,false);
  assert(!before.cardSetup&&!before.cardRetry&&!before.serverTotals&&!a.body.onboarding);
  assert.equal(a.body.text,'skipped');assert.equal((await quote(p)).status,200);
  assert.deepEqual(stored(p.ref),before);assert(!calls.length&&!envelope);
});
await test('Master outage keeps saved contact on hold and still allows withdrawal',async()=>{
  const reads=brokenMaster(),p=payload({over:{kind:'partial',wantsCopy:true,copyEmail:'test@example.test',seq:1}});
  assert.equal((await quote(p)).status,200);assert(stored(p.ref).held);assert.match(stored(p.ref).priceCheck,/unverified/);
  assert((await quote({...p,wantsCopy:false,seq:2})).body.withdrawn);
  assert(!stored(p.ref).copyEmail);assert.equal(reads(),1);assert(!calls.length&&!envelope);
});
await test('Commercial requests do not read Master, anonymous progress records the outage',async()=>{
  const reads=brokenMaster(),p=payload({over:{kind:'commercial',property:{ad:'1 Test Lane',pc:'V9P 2M9'},wants:['Regular grounds maintenance']}});
  assert.equal((await quote(p)).status,200);assert.equal(stored(p.ref).kind,'commercial');assert.equal(reads(),0);
  const vid='Vabcdef1234';
  assert((await quote({kind:'visit',vid,stage:'service',elapsedMs:6000})).body.ok);
  assert.equal(stored(vid).priceList,'unverified');assert.equal(reads(),1);assert(!calls.length&&!envelope);
});
await test('First load enquiry has no price, calendar or card actions even if pricing recovers',async()=>{
  const p=payload({over:{kind:'callback'}});
  assert.equal((await quote(p)).status,200);const r=stored(p.ref);
  assert(r.callbackOnly&&!r.lines.length&&!r.visit&&!r.cardSetup&&!r.paidWorkHold);assert.match(r.priceCheck,/unverified/);
  assert(!calls.length&&!envelope);
});
await test('Master outage retains the requested visit without holding it twice',async()=>{
  brokenMaster();
  const visit=OCQ.visitWindows(P)[0], offer=P.offerings.find(o=>o.book&&!o.photo);
  const p=payload({over:{lines:[{kind:'siteVisit',id:offer.id}],book:[offer.id],visit,cardConsent:null}});
  for(let i=0;i<2;i++){const a=await quote(p);assert.equal(a.status,200);assert.equal(a.body.visitHeld,false);}
  assert.equal(stored(p.ref).visit.held,false);assert(!files.has('leads/slots.json'));assert(!calls.length&&!envelope);
});
// Phone-only callbacks go through the same handler, token check and SQL reservation.
const todos=[];
function callRequest(wh='2098-04-15',measure=false){
  const p=payload({freq:'1w',contact:{wh,ad:'',em:''},over:{kind:'quoteCallback',services:['mow'],measure}});
  delete p.cardConsent;
  if(measure)p.lines=[];
  return p;
}
await test('landline, exact date, tax-inclusive amount and one callback after retry',async()=>{
  const p=callRequest(),r=await quote(p);
  assert.deepEqual(r.body,{ok:true,ref:p.ref,callbackConfirmed:true});
  const e=todos.at(-1);
  assert.equal(e.type,'TODO');assert.deepEqual(e.userIds,[350]);assert.equal(e.categoryId,114);
  assert.equal(e.startDate,new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
  assert(e.title.includes('(250) 555-0199'));assert(e.title.includes(p.ref));
  assert(e.description.includes('Requested service start: 2098-04-15.'));
  assert(e.description.includes('$82.95 incl. GST'),e.description);
  assert.deepEqual((await quote(p)).body,r.body);assert.equal(opCount('NewQuoteCallback'),1);
  p.contact.wh='Next season';assert.equal((await quote(p)).status,409);
  assert(!stored(p.ref)&&!people.size&&!envelope&&!files.has('leads/slots.json'));
});
for(const wh of ['As soon as possible','Within the next month','Start of the season (mid-March)','Next season','I’m not sure yet','Just getting prices for now','']){
  await test('measurement without invented size or price, timing '+(wh||'unspecified'),async()=>{
    const p=callRequest(wh,true);assert.equal((await quote(p)).body.callbackConfirmed,true);
    const e=todos.at(-1);assert(e.description.includes('Requested service start: '+(wh||'Not specified')+'.'));
    assert(e.description.includes('Needs help measuring'));assert(!e.description.includes('$'));
  });
}
await test('parallel clicks create one TODO',async()=>{
  delayAt='NewQuoteCallback';const p=callRequest();
  const results=await Promise.all([quote(p),quote(p)]);
  assert(results.some(r=>r.body.callbackConfirmed));assert.equal(opCount('NewQuoteCallback'),1);
});
await test('lost provider response confirms by readback only',async()=>{
  failAt='afterInsert';const p=callRequest();assert((await quote(p)).body.callbackConfirmed);
  assert((await quote(p)).body.callbackConfirmed);assert.equal(opCount('NewQuoteCallback'),1);
});
await test('no false receipt or repeat mutation on uncertain write',async()=>{
  failAt='NewQuoteCallback';const p=callRequest();assert.equal((await quote(p)).status,503);
  failAt='';assert.equal((await quote(p)).status,503);assert.equal(opCount('NewQuoteCallback'),1);
});
await test('wrong account, deleted task or provider outage halts callback',async()=>{
  const p=callRequest();scanExtra={company:{id:1}};assert.equal((await quote(p)).status,503);
  scanExtra={removed:[{id:99}]};assert.equal((await quote(p)).status,503);
  scanExtra={};failAt='CallbackCheck';assert.equal((await quote(p)).status,503);assert.equal(opCount('NewQuoteCallback'),0);
});
await test('reject invalid date, phone, bot, stale date and combined card request',async()=>{
  for(const edit of [p=>p.contact.wh='2098-02-30',p=>p.contact.wh='2001-01-01',p=>p.contact.ph='250',p=>p.ts='',p=>p.botcheck='spam',p=>p.cardConsent={accepted:true}]){
    const p=callRequest();edit(p);assert((await quote(p)).status>=400);
  }
  assert(!calls.length);
});
await test('non-card pricing enquiry preserves start separately from booking intent',async()=>{
  const p=payload({contact:{wh:'Just getting prices for now',requestedStart:'As soon as possible'}});delete p.cardConsent;
  assert.equal((await quote(p)).status,200);const rec=stored(p.ref);
  assert.equal(rec.contact.requestedStart,'As soon as possible');assert.equal(rec.contact.timing,'Just getting prices for now');
  assert(rec.text.includes('As soon as possible'));assert(!rec.visit?.held&&!rec.cardSetup);
});
for(const wh of ['2027-04-15','I’m not sure yet'])await test('card setup accepts the start the customer chose: '+wh,async()=>{
  const p=payload({contact:{wh,requestedStart:wh}});p.cardConsent.requestService=true;await ready(p);
  const rec=stored(p.ref);assert.equal(rec.contact.timing,wh);assert.equal(rec.serviceRequested,true);assert.equal(rec.paidWorkHold.status,'card_required');
});
for(const wh of ['2027-02-31','tomorrow','2027-4-5'])await test('an invalid start never opens card setup: '+wh,async()=>{
  const p=payload({contact:{wh}});p.cardConsent.requestService=true;const r=await quote(p);assert.equal(r.status,200);assert.equal(r.body.cardSetup,undefined);assert.equal(stored(p.ref).cardSetup,undefined);
});
await test('explicit no-card service request preserves timing and blocks paid work',async()=>{
  const p=payload({contact:{wh:'Start of the season (mid-March)',requestedStart:'Start of the season (mid-March)'}});delete p.cardConsent;p.serviceRequested=true;
  assert.equal((await quote(p)).status,200);const rec=stored(p.ref);
  assert.equal(rec.contact.requestedStart,'Start of the season (mid-March)');assert.equal(rec.contact.timing,'Start of the season (mid-March)');assert.equal(rec.serviceRequested,true);
  assert(rec.paidWorkHold);assert(rec.paymentPolicy?.verifyBeforePaidWork);assert(!rec.cardSetup&&!rec.visit?.held);
});
await test('pricing-only choice overrides contradictory service intent',async()=>{
  const p=payload({contact:{wh:'Just getting prices for now'}});delete p.cardConsent;p.serviceRequested=true;
  assert.equal((await quote(p)).status,200);const rec=stored(p.ref);
  assert(!rec.serviceRequested&&!rec.paidWorkHold&&!rec.cardSetup&&!rec.visit?.held);
});
await test('branded domain keeps card capability and hosted return on the originating host',async()=>{
 const p=payload();p.ts='brand-valid';
 const r=await filer.onRequestPost({env,request:post(BRAND+'/api/quote',p,BRAND)});assert.equal(r.status,200);assert.equal((await r.json()).cardSetup?.ref,p.ref);
 const m=stored(p.ref).cardSetup;assert.equal(m.browserOrigin,BRAND);
 const body={action:'send_code',ref:p.ref,month:'20'+p.ref.slice(4,6)+'-'+p.ref.slice(6,8),proof:p.cardConsent.proof};
 assert.equal((await card.onRequestPost({env,request:post(SITE+'/api/card-setup',body,SITE)})).status,403);
 const sent=await card.onRequestPost({env,request:post(BRAND+'/api/card-setup',body,BRAND)});assert.equal((await sent.json()).delivery,'sent');
 const started=await card.onRequestPost({env,request:post(BRAND+'/api/card-setup',{...body,action:'start',code:envelope.code},BRAND)});assert.equal((await started.json()).state,'checkout');
 assert.equal(calls.find(c=>c.op==='OnboardSetup').v.returnUrl,BRAND+'/quote/card-return.html');
});
await test('mowing threshold is inclusive at 20,000 and review begins at 20,001',async()=>{
 await ready(payload({q:20000}),false);
 const p=payload({q:20001});const response=await quote(p),r=stored(p.ref);assert.equal(response.status,200);assert(!response.body.cardSetup&&!r.cardSetup);assert.equal(r.lines[0].kind,'quickCheck');assert.equal(r.lines[0].price,null);
});
// Review only. A failed check must not create a public path to native tasks.
function manualRequest(){
 const p=callRequest();p.kind='callbackReview';p.reviewConsent=true;
 delete p.ts;return p;
}
await test('review replay keeps one private, unverified phone-only request with requested timing',async()=>{
 const p=manualRequest(),a=await quote(p);assert.equal(a.status,202);
 assert.deepEqual(a.body,{ok:true,ref:p.ref,reviewReceived:true,callbackConfirmed:false});
 const rec=stored(p.ref);assert(rec.reviewRequired&&rec.callbackOnly&&!rec.serviceRequested);
 assert.equal(rec.contact.requestedStart,p.contact.wh);assert.equal(rec.botCheck,'unverified: manual review only');
 assert(rec.suggestedCallback.description.includes('Requested service start: '+p.contact.wh));
 assert(rec.suggestedCallback.description.includes('$82.95 incl. GST'));
 const before=versions.get(recordPath(p.ref));
 assert.equal((await quote(p)).status,202);assert.equal(versions.get(recordPath(p.ref)),before);
 p.contact.wh='Next season';assert.equal((await quote(p)).status,409);
 assert(!calls.length&&!people.size&&!envelope&&!files.has('leads/slots.json'));
});
await test('review requires consent and blocks hidden spam fields, booking and payment setup',async()=>{
 for(const patch of [{reviewConsent:false},{cardConsent:{}},{visit:{}},{botcheck:'filled'},{ts:'valid'},{marketing:true}]){
   const p=Object.assign(manualRequest(),patch);assert((await quote(p)).status>=400);assert(!stored(p.ref));
 }
 assert(!calls.length&&!envelope);
});
await test('failed check by itself files nothing, explicit office review prevents a second direct action',async()=>{
 const p=manualRequest();const bad={...p,kind:'quoteCallback'};delete bad.reviewConsent;
 assert.equal((await quote(bad)).status,403);assert(!stored(p.ref));
 assert.equal((await quote(p)).status,202);
 assert.equal((await quote({...bad,ts:'valid'})).status,409);
 assert(!calls.length&&!envelope);
});
await test('one outcome when manual and direct submissions race',async()=>{
 const p=manualRequest(),a=await Promise.all([quote({...p,kind:'quoteCallback',ts:'valid',reviewConsent:false}),quote(p)]);
 assert.equal(Number(!!stored(p.ref))+opCount('NewQuoteCallback'),1);
 assert.equal(a.filter(r=>r.body.ok).length,1);
});
await test('never acknowledge a different or unreadable office record',async()=>{
 const p=manualRequest(),path='leads/quotes/20'+p.ref.slice(4,6)+'-'+p.ref.slice(6,8)+'/'+p.ref+'.json';
 files.set(path,{kind:'quote',ref:p.ref,subject:'existing'});versions.set(path,'existing');
 assert.equal((await quote(p)).status,503);assert.equal(files.get(path).subject,'existing');
 assert(!calls.length&& !envelope);
});
await test('a direct callback cannot be filed as a second manual one',async()=>{
 const p=manualRequest();assert.equal((await quote({...p,kind:'quoteCallback',ts:'valid',reviewConsent:false})).status,200);
 assert.equal((await quote(p)).status,409);assert(!stored(p.ref));assert.equal(opCount('NewQuoteCallback'),1);
});
console.log(`${passed}/${passed+failed} actual handler checks passed; all provider and GitHub calls isolated`);process.exit(failed?1:0);
