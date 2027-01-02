/* v68 setup-only onboarding. A filed, verified quote is the durable transaction.
   Every Homeworks write is behind a CAS reservation + shared CRM write gate.
   Unknown outcomes never retry automatically. Existing identities are office-reviewed.
   The private lead repo contains no plaintext Checkout URL or provider session id. */
import { instantPricing, pricingEnquiry, exactRequest, paidWorkHold } from './_paid-work.mjs';
import { oauthConfigured } from './_card-oauth.mjs';
import { emailReady, mailbox, relayAvailable } from './_card-email.mjs';
import { cardProvider, tokenReady, PROVIDER_ORIGIN, isQuoteOrigin } from './_card-provider.mjs';
export const VERSION = 'v68';
export const GATE_VERSION = 'v67.1';
export const CONSENT = 'card-save-v2';
export const CONSENT_TEXT = 'I authorize Outside Concepts to save my card through Homeworks and Stripe. No charge, estimate acceptance or booking today.';
function consentFor(r){
  return r.serviceSplit ? 'For '+r.lines.filter(l=>l.kind==='priced').map(l=>l.name).join(' · ')+' only. '+CONSENT_TEXT : CONSENT_TEXT;
}
export const GATE = 'leads/control/crm-create-gate-v67.json';
const START_TTL = 30 * 60e3, STATUS_TTL = 48 * 3600e3;
const enc = new TextEncoder(), dec = new TextDecoder('utf-8',{fatal:true});
const refOK = v => typeof v === 'string' && /^OCQ-\d{6}-[A-Z0-9]{4}$/.test(v);
const monthOK = v => typeof v === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const proofOK = v => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
const goodID = v => Number.isSafeInteger(v) && v > 0;
const iso = n => new Date(n).toISOString();
const quotePath = (ref,month) => `leads/quotes/${month}/${ref}.json`;
const b64 = bytes => { let s=''; for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(s); };
const unb64 = str => Uint8Array.from(atob(str.replace(/\s/g,'')),c=>c.charCodeAt(0));
const b64u = bytes => b64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function unb64u(v) { return unb64(v.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-v.length%4)%4)); }
const digest = async text => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text))));
const constantEqual = (a,b) => { if (typeof a!=='string'||typeof b!=='string'||a.length!==b.length) return false; let x=0; for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i); return x===0; };
const keyOK = v => { try { return proofOK(v) && unb64u(v).length === 32 && b64u(unb64u(v))===v; } catch { return false; } };
const proofHash = (ref,month,proof,origin=PROVIDER_ORIGIN) => digest(`${VERSION}|${origin}|${ref}|${month}|${proof}`);
const browserOrigin = m => m?.browserOrigin || PROVIDER_ORIGIN;
const validMonth = (ref,month) => refOK(ref) && monthOK(month) && month === '20'+ref.slice(4,6)+'-'+ref.slice(6,8);
const norm = v => String(v||'').normalize('NFKC').toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const mail = v => String(v||'').normalize('NFKC').trim().toLowerCase();
const aliasMail = v => {const [local,domain]=mail(v).split('@');return ['gmail.com','googlemail.com'].includes(domain)?local.split('+')[0].replace(/\./g,'')+'@gmail.com':mail(v);};
// Keep the original extension in the filed lead. Validate before trimming a
// country prefix so an invalid long number cannot be mistaken for a new contact.
const phoneDigits = v => String(v||'').replace(/\s*(?:ext\.?|x|#)\s*\d{1,6}\s*$/i,'').replace(/\D/g,'');
const phone = v => phoneDigits(v).slice(-10);
const pc = v => String(v||'').toUpperCase().replace(/\s/g,'');
const street = v => norm(v).split(' ').map(x=>({street:'st',road:'rd',avenue:'ave',drive:'dr',lane:'ln',court:'ct',crescent:'cres',place:'pl',boulevard:'blvd',terrace:'terr',highway:'hwy'}[x]||x)).join(' ');
const houseNumbers = v => street(v).match(/\b\d+\b/g)||[];
const sameAddress = (a,c) => !!a && street([a.street1,a.street2].filter(Boolean).join(' '))===street(c.address) && pc(a.zip)===pc(c.postal);
const possibleAddress = (a,c) => !!a && pc(a.zip)===pc(c.postal) && (street([a.street1,a.street2].filter(Boolean).join(' '))===street(c.address) || houseNumbers([a.street1,a.street2].filter(Boolean).join(' ')).some(n=>houseNumbers(c.address).includes(n)));
function completeContact(c) {
  return !!c && typeof c.name==='string' && norm(c.name).length>=3 && /\S+@[^@\s]+\.[^@\s]{2,}$/.test(mail(c.email)) && /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(mail(c.email)) && typeof c.address==='string' && /\d/.test(c.address) && /[a-zA-Z]{2}/.test(c.address) && !/\b(p\.?\s*o\.?\s*box|post office box|general delivery)\b/i.test(c.address) && /^V9P\d[ABCEGHJ-NPRSTV-Z]\d$/.test(pc(c.postal));
}
function validPrice(rec) {
  return completeContact(rec.contact) && instantPricing(rec);
}
// Digest covers the server-owned scope and identity, not the browser's displayed text or marketing.
const snapshot = r => digest(JSON.stringify({ref:r.ref,serviceRequested:r.serviceRequested,contact:r.contact,lines:r.lines,billing:r.billing,estimateCheck:r.estimateCheck,adjustments:r.adjustments,priceList:r.priceList,local:r.local,botCheck:r.botCheck,priceCheck:r.priceCheck,visit:r.visit??null,siteVisit:r.siteVisit,quickCheck:r.quickCheck,outsideArea:r.outsideArea,serviceSplit:r.serviceSplit,freeVisit:r.serviceSplit?r.freeVisit:undefined}));
export function cardEnabled(env, url) {
  try {
    return isQuoteOrigin(new URL(url).origin) && env.CARD_ON_FILE_MODE === 'production' &&
      env.CARD_ON_FILE_V67 === 'true' && env.CARD_AUTH_PAUSED !== 'true' &&
      env.CARD_ON_FILE_INTAKE_ACK === VERSION && emailReady(env) && oauthConfigured(env) &&
      !!env.GITHUB_TOKEN && !!env.TURNSTILE_SECRET && keyOK(env.CARD_ON_FILE_KEY) &&
      (!env.QUOTE_REPO || env.QUOTE_REPO==='rekkjackson/oc-leads') &&
      Number(env.HW_ONBOARDING_COMPANY_ID)===301 && Number(env.HW_ONBOARDING_USER_ID)===350;
  } catch { return false; }
}
export async function cardVisible(env,request) {
  if (!cardEnabled(env, request.url) || !await tokenReady(env)) return false;
  // Refuse to advertise a broken installation. The write itself reclaims the
  // current SHA and rechecks the lock under contention.
  const db=await env.HW_AUTH_DB.prepare('SELECT COUNT(*) AS n FROM card_email_challenge WHERE issued>?').bind(Date.now()-86400000).first();
  if(!Number.isInteger(db?.n)||db.n>=200)return false;
  const store=githubCardStore(env), g=await store.read(GATE);
  if(g?.rec?.version!==GATE_VERSION||g.rec.state!=='free')return false;
  const now=Date.now(), id='ready-'+await digest('ocq/preflight/v2/'+env.CARD_MAIL_DEPLOYMENT+'/'+env.CARD_ON_FILE_KEY);
  const ready=await env.HW_AUTH_DB.prepare('SELECT expires,data FROM card_intake_cache WHERE id=?').bind(id).first();
  if(ready?.expires>now)return ready.data==='ok';
  await env.HW_AUTH_DB.prepare('DELETE FROM card_intake_cache WHERE expires<=?').bind(now).run();
  let ok=false;
  try{await intakeOverlap(env,store,g,null,now);ok=await relayAvailable(env)&&await cardProvider(env).ready();}catch{}
  await env.HW_AUTH_DB.prepare('INSERT OR REPLACE INTO card_intake_cache(id,data,expires) VALUES(?,?,?)')
    .bind(id,ok?'ok':'retry',now+(ok?3600000:30000)).run();
  return ok;
}
export async function reserveCard(env, request, rec, raw, currentPriceList, now=Date.now()) {
  const proof=raw?.cardConsent?.proof, month=rec.receivedAt.slice(0,7);
  if((rec.contact?.phone && !/^1?[2-9]\d{2}[2-9]\d{6}$/.test(phoneDigits(rec.contact.phone)))||
     raw?.kind!=='quote'||raw.cardConsent?.verifyEmail!==true||!mailbox(rec.contact?.email)||
     raw.contact?.em?.trim()!==rec.contact.email || Object.hasOwn(raw.cardConsent,'pilot'))return null;
  if (!cardEnabled(env,request.url)||raw?.cardConsent?.version!==CONSENT||raw.cardConsent.accepted!==true||!keyOK(proof)||!validMonth(rec.ref,month)||!validPrice(rec)||!exactRequest(rec,raw,currentPriceList)) return null;
  if (!await tokenReady(env,now)) return null;
  return {version:VERSION,consentVersion:CONSENT,consentText:consentFor(rec),consentAt:iso(now),origin:PROVIDER_ORIGIN,browserOrigin:new URL(request.url).origin,state:'reserved',stage:'awaiting-email',emailVerificationRequested:true,crmOwner:'website',proofHash:await proofHash(rec.ref,month,proof,new URL(request.url).origin),snapshot:await snapshot(rec),updatedAt:iso(now),noCharge:true,officeHold:true};
}
// A missing challenge still files the lead. A retry marker has no authority to
// send a code or authorize setup. Only a newly validated, identical request
// with explicit consent and the original browser proof may progress.
export async function cardRetryMarker(env,request,r,q,now=Date.now()){
  const p=q?.cardConsent?.proof, mo=r.receivedAt.slice(0,7);
  if(!cardEnabled(env,request.url)||!['no token','failed verification'].includes(r.botCheck)||
    q.kind!=='quote'||q.cardConsent?.version!==CONSENT||q.cardConsent?.accepted!==true||
    q.cardConsent?.verifyEmail!==true||!keyOK(p)||!validMonth(r.ref,mo)||(r.visit&&!r.serviceSplit)||
    !validPrice({...r,botCheck:'passed'})||!exactRequest(r,q,r.priceList)||!mailbox(r.contact.email))return null;
  return {proofHash:await proofHash(r.ref,mo,p,new URL(request.url).origin),expires:now+START_TTL};
}
export async function retryCardRecord(prev,candidate,now=Date.now()){
  const m=candidate?.cardSetup, retry=prev?.cardRetry;
  if(!retry||!m||prev.cardSetup||prev.withdrawn||prev.deleted||prev.suppressed||
    prev.ref!==candidate.ref||prev.kind!=='quote'||!['no token','failed verification'].includes(prev.botCheck)||
    candidate.botCheck!=='passed'||m.stage!=='awaiting-email'||m.state!=='reserved'||
    !Number.isSafeInteger(retry.expires)||retry.expires<=now||retry.expires>now+START_TTL||
    prev.receivedAt.slice(0,7)!==candidate.receivedAt.slice(0,7)||
    prev.marketing!==candidate.marketing||prev.marketingEmail!==candidate.marketingEmail)return null;
  // An office-authorized retry for a legacy, interrupted form has no earlier
  // browser key. It still requires a full new submission, exact identity,
  // fresh Turnstile validation, fresh consent and verified email before CRM.
  if(!constantEqual(retry.proofHash,m.proofHash)&&
     !(retry.officeReopen===true&&!retry.proofHash&&prev.botCheck==='no token'))return null;
  const next={...prev,botCheck:candidate.botCheck,cardSetup:m,priorBotCheck:prev.botCheck,
    subject:prev.subject.replace(/^\[REVIEW\] /,'')};
  if(!constantEqual(m.snapshot,await snapshot(next))||!validPrice(next))return null;
  next.paidWorkHold=paidWorkHold(next);
  delete next.cardRetry;
  return next;
}
export async function receiptCard(rec, raw, candidate) {
  const m=rec?.cardSetup, month=rec?.receivedAt?.slice(0,7), proof=raw?.cardConsent?.proof;
  if (!candidate || !validMonth(rec?.ref,month) || !keyOK(proof)||m?.version!==VERSION||browserOrigin(m)!==browserOrigin(candidate.cardSetup)||!constantEqual(m.proofHash,await proofHash(rec.ref,month,proof,browserOrigin(m)))||!constantEqual(m.snapshot,await snapshot(rec))||!constantEqual(m.snapshot,await snapshot(candidate))) return null;
  return {ref:rec.ref,month};
}
function allowedPath(path){return path===GATE||/^leads\/(?:quotes|commercial)\/20\d{2}-(0[1-9]|1[0-2])\/OCQ-\d{6}-[A-Z0-9]{4}\.json$/.test(path);}
export function githubCardStore(env, fetchImpl=globalThis.fetch){
  const repo=env.QUOTE_REPO||'rekkjackson/oc-leads';if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo))throw Error('store-config');
  const headers={Authorization:'Bearer '+String(env.GITHUB_TOKEN).trim(),Accept:'application/vnd.github+json','User-Agent':'oc-card-onboarding','X-GitHub-Api-Version':'2022-11-28','content-type':'application/json'};
  async function request(path,init){if(!allowedPath(path))throw Error('store-path');const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);try{return await fetchImpl(`https://api.github.com/repos/${repo}/contents/${path}`,{...init,headers,signal:ctl.signal,redirect:'error',cache:'no-store'});}finally{clearTimeout(timer);}}
  return {
    async tree(){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
      try{
        const r=await fetchImpl(`https://api.github.com/repos/${repo}/git/trees/main?recursive=1`,{method:'GET',headers,signal:ctl.signal,redirect:'error',cache:'no-store'});
        if(!r.ok)throw Error('tree-unavailable');
        const j=await r.json();if(j.truncated!==false||!Array.isArray(j.tree))throw Error('tree-unverified');
        return j.tree;
      }finally{clearTimeout(timer);}
    },
    async overlap(g,r,now,requireDeferred){return intakeOverlap(env,this,g,r,now,requireDeferred);},
    async read(path){const r=await request(path,{method:'GET'});if(r.status===404)return null;if(!r.ok)throw Error('store-unavailable');const j=await r.json();if(typeof j.sha!=='string'||!j.content||j.encoding&&j.encoding!=='base64')throw Error('store-unverified');const rec=JSON.parse(dec.decode(unb64(j.content)));if(!rec||typeof rec!=='object'||Array.isArray(rec))throw Error('store-unverified');return {sha:j.sha,rec};},
    async write(path,rec,sha){if(path.startsWith('leads/commercial/'))throw Error('read-only');const body={message:'Card onboarding state update',content:b64(enc.encode(JSON.stringify(rec,null,1))),...(sha?{sha}:{})};const r=await request(path,{method:'PUT',body:JSON.stringify(body)});if(r.status===409||r.status===422)return null;if(!r.ok)throw Error('store-unavailable');const j=await r.json();if(typeof j.content?.sha!=='string')throw Error('store-unverified');return {sha:j.content.sha,rec};}
  };
}
// Claude has read-only access. While holding the website's SHA lock, check
// whether an older non-card request could already be in its hourly queue.
// Subsequent Claude reads see our reservation. Re-check the tree on every
// create. Cache only keyed match values tied to immutable, private blob IDs.
const day=86400000;
async function identityKeys(env,r) {
  const c=r.contact, a=r.property||c;
  if(!c?.name || (!c.email && !c.phone)) throw Error('invalid-prior-contact');
  const ids=[['name',norm(c.name)]];
  if(c.email)ids.push(['email',aliasMail(c.email)]);
  if(phone(c.phone).length===10)ids.push(['phone',phone(c.phone)]);
  if(pc(a.postal))for(const n of houseNumbers(a.address))ids.push(['address',pc(a.postal),n]);
  const key=await crypto.subtle.importKey('raw',unb64u(env.CARD_ON_FILE_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Promise.all(ids.map(async x=>b64u(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('ocq/intake/v1/'+JSON.stringify(x)))))));
}
// Never infer a safe retry just from an absent customer number. Require the
// original server-owned reservation and no evidence of provider activity.
function untouchedReservation(m) {
  return m?.version===VERSION && m.crmOwner==='website' && m.officeHold===true &&
    m.emailVerificationRequested===true && m.noCharge===true && m.origin===PROVIDER_ORIGIN &&
    m.consentVersion===CONSENT && m.consentText===CONSENT_TEXT && keyOK(m.proofHash) &&
    !['customerId','propertyId','sealed','expiresAt','recovery','providerVerified','verifiedAt',
      'gateNeedsReview','customerDeferredAt','accepted','charged','nextCheckAt'].some(k=>Object.hasOwn(m,k));
}
function untouchedHold(m) {
  return untouchedReservation(m)&&m.state==='office_review'&&m.stage==='held'&&m.safeNoCRMWrite===true;
}
const inactive = r => !!(r.deleted||r.suppressed||r.withdrawn);
// Compare identities only after verifying the *new* request. Never borrow
// email verification, consent, prices, a session or an ID from a prior lead.
async function priorDisposition(prior,current,now) {
  const m=prior.cardSetup, c=current?.cardSetup;
  const a=prior.contact,b=current?.contact;
  if(!c?.emailVerifiedAt||!(Date.parse(prior.receivedAt)<=Date.parse(c.emailVerifiedAt))||
     inactive(prior)||prior.serviceSplit||prior.cardRetry||prior.property||prior.customerId||prior.propertyId||
     prior.hiddenFieldFilled||prior.priceList!==current.priceList||!completeContact(a)||
     mail(a.email)!==mail(b.email)||mail(a.name)!==mail(b.name)||street(a.address)!==street(b.address)||
     pc(a.postal)!==pc(b.postal)||phoneDigits(a.phone)!==phoneDigits(b.phone))return 'block';
  // An all-instant prices-only request never queues a customer or a visit.
  // Photo, mixed, commercial and unverified requests still need reconciliation.
  if(!Object.hasOwn(prior,'cardSetup')&&pricingEnquiry(prior))return 'inert';
  if(!untouchedReservation(m)||!(Date.parse(m.updatedAt)<=Date.parse(c.emailVerifiedAt))||
     !(Date.parse(m.consentAt)<=Date.parse(m.updatedAt))||
     prior.paidWorkHold?.status!=='card_required'||prior.paidWorkHold.dispatchAllowed!==false||
     prior.paidWorkHold.cardVerified!==false||prior.paidWorkHold.accepted!==false||
     !validPrice(prior)||!constantEqual(m.snapshot,await snapshot(prior)))return 'block';
  const unstarted=!Object.hasOwn(m,'attempt')&&!Object.hasOwn(m,'emailVerifiedAt');
  if(unstarted && now-Date.parse(m.consentAt)>START_TTL &&
     ((m.state==='reserved'&&m.stage==='awaiting-email'&&!m.reason&&!Object.hasOwn(m,'safeNoCRMWrite'))||
      (untouchedHold(m)&&m.reason==='quote-or-consent-stale')))return 'inert';
  if(!untouchedHold(m))return 'block';
  if(m.reason==='customer-deferred-before-setup'&&unstarted&&
     constantEqual(c.snapshot,await snapshot({...prior,ref:current.ref,
       contact:{...a,timing:b.timing}})))return 'inert';
  // A historical collision is not itself evidence that the conflict is
  // resolved. Require an older, proven inert match and scan every other row.
  if(m.reason==='prior-intake-match'&&/^[A-F0-9]{32}$/.test(m.attempt)&&
     Date.parse(m.emailVerifiedAt)>=Date.parse(m.consentAt)&&
     Date.parse(m.emailVerifiedAt)<=Date.parse(m.updatedAt))return 'collision';
  return 'block';
}
async function intakeOverlap(env,store,gate,current,now,requireDeferred=false) {
  const tree=await store.tree();
  if(!tree.some(b=>b.path===GATE&&b.sha===gate.sha))throw Error('gate-snapshot');
  if(current&&!tree.some(b=>b.path===quotePath(current.ref,current.receivedAt.slice(0,7))&&b.sha===current.sha))throw Error('lead-snapshot');
  if(current&&tree.filter(b=>b.path.endsWith('/'+current.ref+'.json')&&allowedPath(b.path)).length!==1)return true;
  const rows=tree.filter(b=>b.type==='blob'&&b.path!==GATE&&allowedPath(b.path)&&
    b.path.split('/')[2]>=iso(now-8*day).slice(0,7)&&!b.path.endsWith('/'+current?.ref+'.json'));
  const db=env.HW_AUTH_DB, prefix='lead-'+(await digest('key-version/'+env.CARD_ON_FILE_KEY)).slice(0,16)+'-';
  const mine=current?new Set(await identityKeys(env,current)):new Set();
  const cache=await db.prepare("SELECT json_group_object(id,data) AS entries FROM card_intake_cache WHERE expires>? AND id LIKE 'lead-%'").bind(now).first();
  const known=JSON.parse(cache.entries), unknown=[];
  let firstInert=Infinity,firstCollision=Infinity;
  const matches=r=>r.until>now && r.keys.some(k=>mine.has(k));
  for(const b of rows) {
    const id=prefix+b.sha;
    // Cached hashes establish a potential collision, never permission to
    // skip one. Re-read positive hits and verify the exact private revision.
    if(!Object.hasOwn(known,id)||matches(JSON.parse(known[id])))unknown.push(b);
  }
  // Bound cold reads. A partial sweep can only defer checkout. Later checks
  // resume from the verified blobs. No partial sweep authorizes a CRM write.
  for(let i=0;i<Math.min(unknown.length,12);i+=4){
    const group=await Promise.all(unknown.slice(i,i+4).map(async b=>{
      const row=await store.read(b.path), r=row?.rec, received=Date.parse(r?.receivedAt);
      if(!row||!Number.isFinite(received)||!refOK(r.ref)||!b.path.endsWith('/'+r.ref+'.json'))throw Error('prior-unverified');
      const m=r.cardSetup;
      // A concurrent card start is serialized by the same CAS gate. A
      // reservation with time to spare cannot be processed by hourly intake.
      const sibling=!inactive(r) && m?.version===VERSION && m.crmOwner==='website' && m.officeHold===true &&
        (m.state==='reserved'||m.state==='processing'||(m.state==='office_review'&&m.reason==='crm-write-gate-busy'&&m.safeNoCRMWrite===true));
      const protectedUntil=sibling?Date.parse(m.consentAt)+START_TTL:0;
      // A simultaneous verified attempt may progress from claim to busy hold
      // between reads. Never cache two revisions as if they were identical.
      if(row.sha!==b.sha){
        if(protectedUntil>now)return false;
        throw Error('prior-changed');
      }
      const entry={until:received+8*day,keys:protectedUntil>now||received+8*day<=now?[]:await identityKeys(env,r)};
      await db.prepare('INSERT OR REPLACE INTO card_intake_cache(id,data,expires) VALUES(?,?,?)')
        .bind(prefix+b.sha,JSON.stringify(entry),protectedUntil>now?protectedUntil:now+40*day).run();
      if(!matches(entry))return false;
      if(b.path!==quotePath(r.ref,r.receivedAt.slice(0,7)))return true;
      const state=await priorDisposition(r,current,now);
      if(state==='inert')firstInert=Math.min(firstInert,received);
      else if(state==='collision')firstCollision=Math.min(firstCollision,received);
      else return true;
      return false;
    }));
    if(group.includes(true))return true;
  }
  if(unknown.length>12)throw Error('intake-syncing');
  return (requireDeferred&&firstInert===Infinity)||(firstCollision!==Infinity&&firstInert>=firstCollision);
}
const associated = (ref,month) => enc.encode(`${VERSION}|${PROVIDER_ORIGIN}|${ref}|${month}`);
async function secretKey(key){return crypto.subtle.importKey('raw',unb64u(key),{name:'AES-GCM'},false,['encrypt','decrypt']);}
async function seal(key,ref,month,data){const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:associated(ref,month)},await secretKey(key),enc.encode(JSON.stringify(data)));return {iv:b64u(iv),ct:b64u(new Uint8Array(bytes))};}
async function open(key,ref,month,box){if(!box||typeof box.iv!=='string'||typeof box.ct!=='string'||box.ct.length>12000)throw Error('invalid-session');return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64u(box.iv),additionalData:associated(ref,month)},await secretKey(key),unb64u(box.ct))));}
export function validHostedURL(v,expectedId){
  if(typeof v!=='string'||v.length>6000||/[\s\\\x00-\x1f\x7f]/.test(v))return false;
  try{
    const u=new URL(v);
    const match=/^\/(?:(?:c|g)\/)?pay\/(cs_live_[A-Za-z0-9_-]{8,247})$/.exec(u.pathname);
    return u.origin==='https://checkout.stripe.com'&&!u.username&&!u.password&&
      v.split(/[?#]/,1)[0]===u.origin+u.pathname&&!!match&&
      (expectedId===undefined||match[1]===expectedId);
  }catch{return false;}
}
// An operator can pin a confirmed open native session on a held private lead.
// No browser field can authorize recovery. No customer or property writes here.
function approvedResume(rec,m,priceList,now){
  const a=m.recovery, verified=Date.parse(m.emailVerifiedAt), confirmed=Date.parse(a?.confirmedAt);
  return a?.kind==='pending-setup-v1'&&m.stage==='held'&&m.officeHold===true&&
    m.reason==='setup-or-storage-unverified'&&m.gateNeedsReview===false&&
    !m.sealed&&!m.providerVerified&&!m.customerDeferredAt&&!m.safeNoCRMWrite&&
    rec.priceList===priceList&&goodID(m.customerId)&&goodID(m.propertyId)&&
    a.customerId===m.customerId&&a.propertyId===m.propertyId&&a.attempt===m.attempt&&
    /^[A-F0-9]{32}$/.test(m.attempt)&&keyOK(a.sessionHash)&&
    verified>=Date.parse(m.consentAt)&&verified-Date.parse(m.consentAt)<=START_TTL&&
    confirmed>=verified&&confirmed<=now&&Date.parse(a.expiresAt)>now+60000&&
    Date.parse(a.expiresAt)<=verified+STATUS_TTL;
}
const cardSummary = c => c&&typeof c.brand==='string'&&/^[a-z0-9 _-]{2,30}$/i.test(c.brand)&&/^\d{4}$/.test(c.last4||'')?{brand:c.brand,last4:c.last4}:null;
function scanCollision(d,c){
  for(const k of ['active','deleted','p1','p2','p3']) if(!Array.isArray(d[k])||d[k].length>=1000||d[k].some(x=>!goodID(x?.id)))throw Error('identity-unverified');
  const n=norm(c.name), e=mail(c.email), ph=phone(c.phone);
  return [...d.active,...d.deleted].some(x=>norm(x.fullName)===n||aliasMail(x.email)===aliasMail(e)||(ph.length===10&&[phone(x.phone),phone(x.cell)].includes(ph))||possibleAddress(x.address,c))||[...d.p1,...d.p2,...d.p3].some(x=>possibleAddress(x.address,c));
}
function customerMatches(c,rec,customerId,propertyId,requireCard){
  if(!c||c.id!==customerId||c.isDeleted!==false||c.status!=='ACTIVE'||c.autoChargePolicy!=='DISABLED'||c.isReceiveEmail!==false||c.isReceiveText!==false||c.isReceivePhone!==false||c.paymentMethodRequired!==true||c.portalNeedsPaymentMethod!==true||mail(c.email)!==mail(rec.contact.email)||norm(c.fullName)!==norm(rec.contact.name)||(phone(rec.contact.phone).length===10&&![phone(c.phone),phone(c.cell)].includes(phone(rec.contact.phone)))||!Array.isArray(c.properties)||c.properties.length!==1||!Array.isArray(c.paymentMethods)||c.paymentMethods.length>=100)return false;
  const p=c.properties[0];if(p.id!==propertyId||p.customerId!==customerId||p.deletedStatus!=='ACTIVE'||!sameAddress(p.address,rec.contact))return false;
  if(!requireCard)return c.hasPaymentMethod===false&&c.paymentMethods.length===0;
  return c.hasPaymentMethod===true&&c.paymentMethods.some(x=>x.type==='card'&&cardSummary(x.card));
}
function quoteSummary(r){
  const mow=r.lines.find(l=>l.id==='mow'&&l.kind==='priced');
  const one=r.lines.filter(l=>l.kind==='priced'&&l.id!=='mow');
  const reviews=r.serviceSplit?{visits:r.lines.filter(l=>l.kind==='siteVisit').map(l=>l.name),
    photos:r.lines.filter(l=>l.kind==='quickCheck').map(l=>l.name),window:r.visit?.label||''}:null;
  return {ref:r.ref,...(reviews?{reviews}:{}),frequency:mow?.freq,area:mow?.q,perVisit:r.billing.perVisit.total,
    firstExtra:r.billing.firstVisitExtra.total,firstTotal:r.totals.firstVisit,
    services:one.map(l=>l.name),oneTime:r.billing.oneTime.total,yearly:r.billing.oneTime.yearly>0};
}
const result=(state,rec,extra={})=>({ok:true,state,quote:quoteSummary(rec),...extra});
const denied=()=>({ok:false,state:'unavailable'});
export function cardService({store,hw,key,priceList,email,origin=PROVIDER_ORIGIN,clock=()=>Date.now()}={}){
  if(!keyOK(key)||!isQuoteOrigin(origin))throw Error('invalid-key-or-origin');
  return async function handle(body){
    if(!body||!['send_code','start','check','cancel'].includes(body.action)||!validMonth(body.ref,body.month)||!keyOK(body.proof))return denied();
    const {ref,month,proof,action}=body,path=quotePath(ref,month),now=clock();let cur=await store.read(path);
    if(!cur||cur.rec.ref!==ref||cur.rec.deleted||cur.rec.suppressed||cur.rec.withdrawn)return denied();let rec=cur.rec,m=rec.cardSetup;
    if(m?.version!==VERSION||m.crmOwner!=='website'||m.emailVerificationRequested!==true||m.consentVersion!==CONSENT||m.consentText!==consentFor(rec)||m.origin!==PROVIDER_ORIGIN||browserOrigin(m)!==origin||m.noCharge!==true||!constantEqual(m.proofHash,await proofHash(ref,month,proof,origin))||!constantEqual(m.snapshot,await snapshot(rec))||!validPrice(rec)||!Number.isFinite(Date.parse(m.consentAt))||Date.parse(m.consentAt)>now+30000||now-Date.parse(m.consentAt)>STATUS_TTL)return denied();
    async function update(patch){const next={...rec,cardSetup:{...m,...patch,updatedAt:iso(clock())}};next.paidWorkHold=paidWorkHold(next);const saved=await store.write(path,next,cur.sha);if(!saved)throw Error('record-conflict');cur=saved;rec=cur.rec;m=rec.cardSetup;return m;}
    async function hold(reason,extra={}){try{await update({state:'office_review',stage:'held',reason,officeHold:true,...extra});}catch{/* leave previous durable hold */}return result('office_review',rec);}
    async function gateAcquire(attempt){const g=await store.read(GATE);if(!g||g.rec.version!==GATE_VERSION||g.rec.state!=='free'||!g.sha)return null;return store.write(GATE,{version:GATE_VERSION,state:'busy',owner:ref,attempt,updatedAt:iso(clock())},g?.sha??null);}
    async function gateRelease(g){if(!g||g.rec.owner!==ref||g.rec.state!=='busy')throw Error('gate-unverified');const saved=await store.write(GATE,{version:GATE_VERSION,state:'free',lastOwner:ref,updatedAt:iso(clock())},g.sha);if(!saved)throw Error('gate-release-unverified');}
    if(['processing','checking','checkout','card_saved'].includes(m.state)&&!m.emailVerifiedAt)return denied();
    if(m.state==='card_saved'){
      if(m.stage!=='verified'||m.providerVerified!==true||m.officeHold!==false||!Number.isFinite(Date.parse(m.verifiedAt))||
         !goodID(m.customerId)||!goodID(m.propertyId)||m.charged!==false||m.accepted!==false)return denied();
      // A historical receipt cannot stand in for the customer's current card.
      try{
        const fresh=await hw.customer(m.customerId);
        if(!customerMatches(fresh,rec,m.customerId,m.propertyId,true))
          return hold('current-card-unverified',{providerVerified:false});
      }catch{return result('office_review',rec);}
      return result('card_saved',rec,{providerVerified:true,verifiedAt:m.verifiedAt});
    }
    async function hostedSetup(approval){
      const session=await hw.setup(m.customerId,'ocq-v67-'+ref+'-'+m.attempt,origin);
      if(!session||session.customerId!==m.customerId||session.status!=='PENDING'||
         typeof session.id!=='string'||!validHostedURL(session.hostedUrl,session.id)||
         !(Date.parse(session.expiresAt)>clock()&&Date.parse(session.expiresAt)<=clock()+STATUS_TTL))
        throw Error('setup-unverified');
      if(approval&&(Date.parse(session.expiresAt)!==Date.parse(approval.expiresAt)||
          !constantEqual(approval.sessionHash,await digest(session.id))))throw Error('different-setup');
      const box=await seal(key,ref,month,{id:session.id,url:session.hostedUrl,expiresAt:session.expiresAt});
      await update({state:'checkout',stage:'stripe-ready',sealed:box,expiresAt:session.expiresAt,reason:null});
      return result('checkout',rec,{url:session.hostedUrl});
    }
    // A verified quote blocked by a pre-verification deferral can continue in
    // its original tab during the original consent window. Checking never
    // claims the quote. Start must repeat the full scan under the write gate.
    let retryDeferred=false;
    if(m.state==='office_review'&&m.reason==='prior-intake-match'&&untouchedHold(m)&&
       rec.priceList===priceList&&/^[A-F0-9]{32}$/.test(m.attempt)&&
       Date.parse(m.emailVerifiedAt)>=Date.parse(m.consentAt)&&Date.parse(m.emailVerifiedAt)<=now&&
       now-Date.parse(m.consentAt)<=START_TTL){
      if(action==='cancel')return hold('customer-deferred',{customerDeferredAt:iso(now)});
      if(action!=='check'&&(action!=='start'||body.code!==undefined))return result('office_review',rec);
      try{
        const g=await store.read(GATE);
        if(g?.rec?.version!==GATE_VERSION||g.rec.state!=='free'||
           await store.overlap(g,{...rec,sha:cur.sha},clock(),true)||
           clock()-Date.parse(m.consentAt)>START_TTL)return result('office_review',rec);
      }catch{return result('office_review',rec);}
      if(action==='check')return result('resume_setup',rec);
      retryDeferred=true;
    }
    if(m.state==='office_review'&&!retryDeferred){
      if(!approvedResume(rec,m,priceList,now))return result('office_review',rec);
      if(action==='cancel')return hold('customer-deferred',{recovery:null,customerDeferredAt:iso(now)});
      if(action==='check')return result('resume_setup',rec);
      if(action!=='start'||body.code!==undefined)return result('office_review',rec);
      const approval=m.recovery;
      try{await update({state:'processing',stage:'recovering-setup',recovery:null});}
      catch{return result('checking',rec);}
      try{
        if(!await hw.ready()||!customerMatches(await hw.customer(m.customerId),rec,m.customerId,m.propertyId,false)||
           Date.parse(approval.expiresAt)<=clock()+30000)throw Error('resume-unverified');
        return await hostedSetup(approval);
      }catch{return hold('setup-reconciliation-unverified');}
    }
    if(action==='cancel'){
      if(m.state==='reserved')return hold('customer-deferred-before-setup',{safeNoCRMWrite:true});
      // No provider cancellation endpoint is asserted. A hosted session can still complete.
      if(m.state==='checkout'){try{await update({stage:'customer-deferred',customerDeferredAt:iso(clock())});}catch{}}
      return result('office_review',rec);
    }
    if(m.state==='processing'||m.state==='checking')return result(clock()-Date.parse(m.updatedAt)>120000?'office_review':'checking',rec);
    if(m.state==='checkout'){
      let session;try{session=await open(key,ref,month,m.sealed);}catch{return hold('session-read-unverified');}
      if(!validHostedURL(session.url,session.id)||!goodID(m.customerId)||!goodID(m.propertyId)||typeof session.id!=='string'||!Number.isFinite(Date.parse(session.expiresAt)))return hold('session-read-unverified');
      if(action==='start'){
        if(Date.parse(session.expiresAt)<=clock())return hold('checkout-expired');
        return result('checkout',rec,{url:session.url});
      }
      // Rate limit polling per quote, and claim the check across all worker instances.
      if(Number(m.nextCheckAt)>clock())return result('pending',rec);
      try{await update({state:'checking',stage:'sync',nextCheckAt:clock()+2500});}catch{return result('checking',rec);}
      try{
        const s=await hw.sync(session.id);
        if(!s||s.id!==session.id||s.customerId!==m.customerId)return hold('sync-identity-mismatch');
        if(s.status==='PENDING'){if(Date.parse(session.expiresAt)<=clock())return hold('checkout-expired');await update({state:'checkout',stage:'stripe-pending'});return result('pending',rec);}
        if(s.status!=='SUCCEEDED')return hold(['FAILED','CANCELED','EXPIRED'].includes(s.status)?'setup-'+s.status.toLowerCase():'sync-status-unverified');
        const summary=cardSummary(s.card);if(s.hasPaymentMethod!==true||!summary)return hold('sync-card-unverified');
        const fresh=await hw.customer(m.customerId);
        if(!customerMatches(fresh,rec,m.customerId,m.propertyId,true)||!fresh.paymentMethods.some(p=>p.type==='card'&&cardSummary(p.card)?.brand.toLowerCase()===summary.brand.toLowerCase()&&p.card.last4===summary.last4))return hold('card-readback-unverified');
        await update({state:'card_saved',stage:'verified',verifiedAt:iso(clock()),providerVerified:true,sealed:null,officeHold:false,accepted:false,charged:false});
        return result('card_saved',rec,{providerVerified:true,verifiedAt:m.verifiedAt});
      }catch{
        // Sync is idempotent on the same native session. Never create another session.
        try{await update({state:'checkout',stage:'sync-retry'});return result('pending',rec);}catch{return result('office_review',rec);}
      }
    }
    if(!retryDeferred){
      if(m.state!=='reserved'||m.officeHold!==true||m.stage!=='awaiting-email'||m.customerId||m.propertyId)return denied();
      if(rec.priceList!==priceList||now-Date.parse(m.consentAt)>START_TTL)return hold('quote-or-consent-stale',{safeNoCRMWrite:true});
      if(action==='send_code'){
        const gate=await store.read(GATE);
        if(gate?.rec?.version!==GATE_VERSION||gate.rec.state!=='free')return hold('crm-write-gate-busy',{safeNoCRMWrite:true});
        const sent=await email.send(rec,now);
        return result('verify_email',rec,{delivery:sent});
      }
      if(action!=='start'||!body.code)return result('verify_email',rec);
      if(!await email.verify(rec,body.code,now))return result('verify_email',rec,{delivery:'invalid'});
    }
    const attempt=crypto.randomUUID().replace(/-/g,'').toUpperCase();
    try{await update({state:'processing',stage:'claim',attempt,
      ...(retryDeferred?{safeNoCRMWrite:false,reason:null}:{emailVerifiedAt:iso(now)})});}catch{return result('checking',rec);}
    let g=null, uncertain=false;
    try{
      g=await gateAcquire(attempt);if(!g)return hold('crm-write-gate-busy',{safeNoCRMWrite:true});
      if(await store.overlap(g,{...rec,sha:cur.sha},clock(),retryDeferred)){
        await gateRelease(g);g=null;return hold('prior-intake-match',{safeNoCRMWrite:true});
      }
      const scan=await hw.scan();if(scanCollision(scan,rec.contact)){await gateRelease(g);g=null;return hold('existing-or-ambiguous-identity',{safeNoCRMWrite:true});}
      const c=rec.contact, address={street1:c.address,zip:c.postal,state:'BC',country:'CA'};
      await update({stage:'creating-customer'});uncertain=true;
      const created=await hw.create({fullName:c.name,email:c.email,...(c.phone?{phone:phone(c.phone)}:{}),address,description:`Website quote ${ref} · card setup`,tags:['Website quote'],isReceiveEmail:false,isReceiveText:false,isReceivePhone:false,autoChargePolicy:'DISABLED'});
      if(!goodID(created?.id)||created.status!=='ACTIVE'||created.isDeleted!==false)throw Error('customer-create-unverified');
      if(created.paymentMethodRequired!==true||created.portalNeedsPaymentMethod!==true||created.autoChargePolicy!=='DISABLED'||created.isReceiveEmail!==false||created.isReceiveText!==false||
          created.isReceivePhone!==false||!Array.isArray(created.properties)||created.properties.length>1)
        throw Error('customer-settings-unverified');
      const existing=created.properties.length===1;
      await update({stage:existing?'verifying-property':'creating-property',customerId:created.id});
      const p=existing?created.properties[0]:await hw.property({customerId:created.id,name:c.address,address,notes:`Website quote ${ref} · address as entered; office to verify`});
      if(!goodID(p?.id)||p.customerId!==created.id||p.deletedStatus!=='ACTIVE'||!sameAddress(p.address,c))throw Error('property-create-unverified');
      await update({stage:'crm-readback',propertyId:p.id});
      const fresh=await hw.customer(created.id);if(!customerMatches(fresh,rec,created.id,p.id,false))throw Error('crm-readback-unverified');
      await update({stage:'crm-verified'});await gateRelease(g);g=null;uncertain=false;
      // Persist intent before setup. Same key is used only for this reservation; no blind retry after a timeout.
      await update({stage:'creating-setup'});
      return await hostedSetup();
    }catch{
      // A known pre-write failure can release the gate. An ambiguous CRM write keeps
      // it locked until an operator reconciles the native records and durable history.
      if(g&&!uncertain){try{await gateRelease(g);g=null;}catch{/* manual release */}}
      return hold(uncertain?'crm-write-uncertain':'setup-or-storage-unverified',{gateNeedsReview:!!g});
    }
  };
}
