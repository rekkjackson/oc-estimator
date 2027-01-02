// Phone-only anti-spam gate. Never accepted as card, identity, booking or payment verification.
// The browser receives only a short-lived challenge. D1 keeps the signed original
// and per-request verification keys until consumption or expiration.
import {createChallenge,verifySolution,randomInt,deriveKey} from './_altcha-v2.mjs';
const SITES=new Set(['https://oc-quote.pages.dev','https://quote.outsideconcepts.ca']);
const ttl=180000;
const key=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const pattern=/^OCQ-(\d\d)(\d\d)(\d\d)-[A-Z0-9]{4}$/;
function recent(ref,now) {
 const m=typeof ref==='string'&&pattern.exec(ref);
 if(!m)return false;
 const date='20'+m[1]+'-'+m[2]+'-'+m[3];
 const t=Date.parse(date+'T12:00:00Z');
 return Math.abs(now-t)<48*3600000&&new Date(t).toISOString().slice(0,10)===date;
}
function allowed(env,request,q,now){
 const origin=new URL(request.url).origin;
 return SITES.has(origin)&&request.headers.get('origin')===origin&&
   !!env.HW_AUTH_DB&&env.CARD_AUTH_PAUSED!=='true'&&!q.botcheck&&
   Number.isFinite(q.elapsedMs)&&q.elapsedMs>=4000&&recent(q.ref,now)&&
   !q.visit&&!q.cardConsent&&!q.resumeCard&&!q.marketing&&!q.ts;
}
const respond=(data,status)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
const table='CREATE TABLE IF NOT EXISTS oc_phone_checks (id TEXT PRIMARY KEY, ref TEXT NOT NULL, expires INTEGER NOT NULL, original TEXT NOT NULL, signing TEXT NOT NULL, verifier TEXT NOT NULL)';
export async function issuePhoneCheck(env,request,q,now=Date.now()){
 if(q.kind!=='callbackCheck'||!allowed(env,request,q,now))return respond({ok:false,error:'check request'},400);
 const db=env.HW_AUTH_DB,ref=q.ref;
 try{
   await db.prepare(table).bind().run();
   await db.prepare('DELETE FROM oc_phone_checks WHERE expires<=?').bind(now).run();
   const id=crypto.randomUUID(),signing=key(),verifier=key(),expires=now+ttl;
   const challenge=await createChallenge({
     algorithm:'PBKDF2/SHA-256',cost:5000,counter:randomInt(1000,1600),deriveKey,
     hmacSignatureSecret:signing,hmacKeySignatureSecret:verifier,
     expiresAt:new Date(expires),data:{ref,id,action:'quoteCallback'}
   });
   const lock=await db.prepare('INSERT INTO oc_phone_checks (id,ref,expires,original,signing,verifier) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM oc_phone_checks WHERE ref=?)<4 AND (SELECT COUNT(*) FROM oc_phone_checks)<200')
       .bind(id,ref,expires,JSON.stringify(challenge),signing,verifier,ref).run();
   if(lock.meta?.changes!==1)return respond({ok:false,error:'wait'},429);
   return respond({ok:true,id,challenge},200);
 }catch{return respond({ok:false,error:'check unavailable'},503);}
}
export async function confirmPhoneCheck(env,request,q,now=Date.now()){
 if(q.kind!=='quoteCallback'||!allowed(env,request,q,now))return false;
 const {id,solution}=q.callbackCheck||{};
 if(typeof id!=='string'||!(/^[a-f0-9-]{36}$/).test(id)||!solution||
   typeof solution.derivedKey!=='string'||!/^[0-9a-f]{64}$/i.test(solution.derivedKey)||
   !Number.isSafeInteger(solution.counter)||solution.counter<0||solution.counter>1600)return false;
 const db=env.HW_AUTH_DB;
 try{
   const row=await db.prepare('SELECT original,signing,verifier,expires FROM oc_phone_checks WHERE id=? AND ref=? AND expires>?').bind(id,q.ref,now).first();
   if(!row)return false;
   const challenge=JSON.parse(row.original),data=challenge.parameters.data;
   if(data.id!==id||data.ref!==q.ref||data.action!=='quoteCallback')return false;
   const result=await verifySolution({challenge,solution:{derivedKey:solution.derivedKey,counter:solution.counter},deriveKey,
     hmacSignatureSecret:row.signing,hmacKeySignatureSecret:row.verifier});
   if(result.verified!==true||result.expired)return false;
   // Only one simultaneous request can consume this check. A genuine retry
   // gets a fresh check but keeps the same downstream idempotency reference.
   const used=await db.prepare('DELETE FROM oc_phone_checks WHERE id=? AND ref=? AND expires>?').bind(id,q.ref,Date.now()).run();
   return used.meta?.changes===1;
 }catch{return false;}
}
