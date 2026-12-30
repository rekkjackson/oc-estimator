// Only the owner's private Master can sign a release. The public surface contains
// a narrow numeric change set and the encrypted ATLAS file. Never accept a catalogue here.
import base from '../quote/prices.json';
const KEY={"kty":"EC","x":"o21p24yVIjWdjDNW4SUm75-AfS-SfWI2QWTRtkSZC4o","y":"q0u0rOayoADZMw-7yRX1hBw8IX4MB-KRsPNCksEgkM0","crv":"P-256"};
export const foundation='39a5b8881f4e8741e45a2fbbd7bcd1bc772125db73e0c4692585bf55ddcb5132';
const SELECT='SELECT serial,prices,issued FROM oc_pricing_releases_v1 ORDER BY serial DESC LIMIT 1';
const SCHEMA='CREATE TABLE IF NOT EXISTS oc_pricing_releases_v1 (serial INTEGER PRIMARY KEY, prices TEXT NOT NULL, sealed TEXT NOT NULL, issued INTEGER NOT NULL)';
export function applyPrices(changes,serial) {
  if(!Number.isSafeInteger(serial)||serial<1||serial>99999999||!Array.isArray(changes)||changes.length>1500)throw Error('revision');
  const p=structuredClone(base), used=new Set();
  for(const [path,n] of changes){
    if(typeof path!=='string'||used.has(path)||!(Number.isFinite(n)&&n>=0&&n<=1000000)||
      !/^(?:rates\/Standard|job_min|custom_rate|tm_rate|factors\/[a-z]+\/[a-z]+|services\/\d+\/(?:min|base|base_ph|above|inc|inc_price|inc_ph|above2|inc2_price|inc2_ph|fee|fee_hrs|tm_rate)|materials\/\d+\/(?:landed|per1000)|tasks\/\d+\/(?:bh\/[012]|rate)|ranges\/[a-z0-9]+\/\d+\/[01]|offerings\/\d+\/(?:firstCut|biweekly|startsAt))$/.test(path))throw Error('field');
    used.add(path);
    const keys=path.split('/'),k=keys.pop(),obj=keys.reduce((acc,a)=>acc[a],p);
    if(typeof obj[k]!=='number'||(obj[k]>0&&n<=0))throw Error('value');
    obj[k]=n;
  }
  for(const o of p.offerings)if(o.id==='mow'){
    const old=base.offerings.find(x=>x.id==='mow');
    for(const k of ['scope','note'])if(typeof o[k]==='string'){
      const matcher=/\b\d+(?:\.\d+)?(?: times|×)/g;
      o[k]=o[k].replace(matcher,part=>parseFloat(part)===old.biweekly?o.biweekly+part.slice(String(old.biweekly).length):parseFloat(part)===old.firstCut?o.firstCut+part.slice(String(old.firstCut).length):part);
    }
  }
  for(const ranges of Object.values(p.ranges))if(ranges.some(([a,b])=>a>b))throw Error('range');
  p.built=base.built+'-R'+serial;
  return p;
}

async function last(db,withFile){
  if(!db)return null;
  try{return await db.prepare(withFile?SELECT.replace('serial,prices','serial,prices,sealed'):SELECT).first()}
  catch(e){if(/no such table: (?:main\.)?oc_pricing_releases_v1/i.test(e.message))return null;throw e}
}
function active(row){
  if(!row)return base;
  if(row.serial===0){
    if(row.prices!=='[]')throw Error('Invalid baseline');
    return base;
  }
  return applyPrices(JSON.parse(row.prices),row.serial);
}
export async function currentPrices(env,request){
  if(!env.HW_AUTH_DB && (request?.cf || env.CARD_ON_FILE_MODE==='production'))throw Error('Missing price binding');

  const row=await last(env.HW_AUTH_DB,false);
  return active(row);
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'access-control-allow-origin':'*','cache-control':'no-store','x-content-type-options':'nosniff'}});
const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
export async function serve({request,env}){
  const db=env.HW_AUTH_DB;
  if(!db)return json({error:'No binding'},503);
  if(request.method==='GET'){
    const view=new URL(request.url).searchParams.get('view');
    const row=await last(db,view==='atlas'||view==='design');
    // Atomic release: existing encrypted catalogue and public prices in one row.
    if(view==='design'){
      if(!row)return json({error:'Master release unavailable'},503);
      try{
        const prices=active(row),file=JSON.parse(row.sealed);
        const fileHash=await hashJSON(file);
        if(row.serial===0&&fileHash!==foundation)throw Error('Invalid baseline');
        return json({format:'oc-master-design-release-1',serial:row.serial,foundation,built:prices.built,issued:row.issued,file,fileHash,prices,priceHash:await hashJSON(prices)});
      }catch{return json({error:'Master release invalid'},503)}
    }
    if(view==='quote')return json(active(row));
    if(view==='atlas'&&row)return json(JSON.parse(row.sealed));
    return json({serial:row?.serial||0,foundation,built:active(row).built,connected:!!row,issued:row?.issued||null});
  }
  if(request.method!=='POST')return json({},405);
  const signature=request.headers.get('X-OC-Master')||'';
  if(!/^[A-Za-z0-9+/]{86}==$/.test(signature)||!request.body)return json({},403);
  const reader=request.body.getReader(), decoder=new TextDecoder();let raw='',size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>280000)return json({},413);raw+=decoder.decode(value,{stream:true})}
  raw+=decoder.decode();
  const key=await crypto.subtle.importKey('jwk',KEY,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,decode(signature),new TextEncoder().encode(raw)))return json({},403);
  const b=JSON.parse(raw);
  if(b.foundation!==foundation||!Number.isSafeInteger(b.issued)||Math.abs(Date.now()-b.issued)>120000||b.aud!==new URL(request.url).origin||b.aud!=='https://oc-quote.pages.dev')return json({},403);
  if(b.action==='rehearse')return rehearsal(db,b);
  await db.prepare(SCHEMA).run();
  const current=(await last(db,false))?.serial||0;
  if(b.action==='check')return json({serial:current,foundation,verified:true});
  // Only enroll an exact copy of the existing encrypted field file. Serial zero
  // keeps the prior price-list ID for saved requests and in-progress cards.
  if(b.action==='connect'){
    if(current!==0||b.serial!==0||b.built!==base.built||JSON.stringify(b.patch)!=='[]')return json({},409);
    const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),n=>n.toString(16).padStart(2,'0')).join('');
    if(await digest(base)!==b.priceHash||await digest(b.file)!==foundation)return json({},422);
    await db.prepare('INSERT OR IGNORE INTO oc_pricing_releases_v1 (serial,prices,sealed,issued) VALUES (?,?,?,?)').bind(0,'[]',JSON.stringify(b.file),b.issued).run();
    const installed=await last(db,true);
    if(installed?.serial!==0||installed.prices!=='[]'||installed.sealed!==JSON.stringify(b.file))return json({},409);
    return json({serial:0,foundation,verified:true,connected:true,built:base.built,issued:installed.issued});
  }
  if(b.action!=='release'||b.serial!==current+1)return json({serial:current},409);
  const payload=candidate(b);
  if(!payload)return json({},400);
  const {out}=payload;
  const result=await db.prepare('INSERT OR IGNORE INTO oc_pricing_releases_v1 (serial,prices,sealed,issued) VALUES (?,?,?,?)').bind(b.serial,payload.prices,payload.sealed,b.issued).run();
  if(result.meta.changes!==1)return json({},409);
  return json({serial:b.serial,built:out.built});
}

// This code has no write path to the live table. Even concurrent readers can
// only see the active serial. Stage, read and clear the copy in one D1 batch.
const TEST_SCHEMA='CREATE TABLE IF NOT EXISTS oc_pricing_rehearsal_v1 (run_id TEXT PRIMARY KEY,serial INTEGER NOT NULL,prices TEXT NOT NULL,sealed TEXT NOT NULL,issued INTEGER NOT NULL)';
const hashJSON=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),n=>n.toString(16).padStart(2,'0')).join('');
async function rehearsal(db,b){
  const row=await last(db,true);
  if(!row||b.serial!==row.serial+1||b.activeIssued!==row.issued||b.patch==null||JSON.stringify(b.patch)!==row.prices)return json({error:'Check current version'},409);
  if(!b.file||JSON.stringify(b.file)!==row.sealed)return json({error:'Active field file required'},422);
  const original=active(row);
  const expected=await hashJSON(original),fileHash=await hashJSON(b.file);
  if(b.priceHash!==expected||b.fileHash!==fileHash)return json({error:'Reference changed'},409);
  const payload=candidate(b);
  if(!payload||payload.sealed!==row.sealed||payload.prices!==row.prices)return json({error:'Check release format'},422);
  // Only the trial version string may differ. Compare every other value,
  // including all wording, size ranges and ordering of services.
  const sameBook=async p=>await hashJSON({...p,built:original.built})===expected;
  if(!await sameBook(payload.out))return json({error:'Trial differs'},422);
  const id=crypto.randomUUID();
  await db.prepare(TEST_SCHEMA).run();
  const [write,read,clear,empty,stillActive]=await db.batch([
    db.prepare('INSERT INTO oc_pricing_rehearsal_v1 (run_id,serial,prices,sealed,issued) VALUES (?,?,?,?,?)').bind(id,b.serial,payload.prices,payload.sealed,b.issued),
    db.prepare('SELECT serial,prices,sealed,issued FROM oc_pricing_rehearsal_v1 WHERE run_id=?').bind(id),
    db.prepare('DELETE FROM oc_pricing_rehearsal_v1 WHERE run_id=?').bind(id),
    db.prepare('SELECT COUNT(*) AS n FROM oc_pricing_rehearsal_v1 WHERE run_id=?').bind(id),
    db.prepare(SELECT.replace('serial,prices','serial,prices,sealed'))
  ]);
  const test=read.results?.[0],live=stillActive.results?.[0];
  if(write.meta?.changes!==1||clear.meta?.changes!==1||empty.results?.[0]?.n!==0||
     test?.serial!==b.serial||test.issued!==b.issued||test.prices!==row.prices||test.sealed!==row.sealed||
     !await sameBook(active(test)))return json({error:'Test copy not verified'},503);
  if(live?.serial!==row.serial||live.issued!==row.issued||live.prices!==row.prices||live.sealed!==row.sealed)return json({error:'Concurrent release'},409);
  return json({action:'rehearse',verified:true,active:row.serial,activeIssued:row.issued,built:original.built,trial:test.serial,
    issued:b.issued,priceHash:expected,fileHash,readBack:true,cleared:true,publicChanges:0});
}
function candidate(b){
  const {ct,it,iv,salt,v}=b.file||{};
  if(![ct,iv,salt].every(s=>typeof s==='string'&&/^[A-Za-z0-9+/]+=*$/.test(s))||decode(iv).length!==12||ct.length<40000||ct.length>210000||salt.length>128||!Number.isInteger(it)||it<10000||it>5000000||!Number.isInteger(v))return null;
  const out=applyPrices(b.patch,b.serial);
  return {out,prices:JSON.stringify(b.patch),sealed:JSON.stringify({v,it,salt,iv,ct})};
}
