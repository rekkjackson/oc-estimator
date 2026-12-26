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
    const row=await last(db,view==='atlas');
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
  const {ct,it,iv,salt,v}=b.file;
  if(![ct,iv,salt].every(s=>typeof s==='string'&&/^[A-Za-z0-9+/]+=*$/.test(s))||decode(iv).length!==12||ct.length<40000||ct.length>210000||salt.length>128||!Number.isInteger(it)||it<10000||it>5000000||!Number.isInteger(v))return json({},400);
  const out=applyPrices(b.patch,b.serial);
  const result=await db.prepare('INSERT OR IGNORE INTO oc_pricing_releases_v1 (serial,prices,sealed,issued) VALUES (?,?,?,?)').bind(b.serial,JSON.stringify(b.patch),JSON.stringify({v,it,iv,salt,ct}),b.issued).run();
  if(result.meta.changes!==1)return json({},409);
  return json({serial:b.serial,built:out.built});
}
