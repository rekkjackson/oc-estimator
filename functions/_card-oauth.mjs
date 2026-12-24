/* Dedicated server-owned OAuth 2.1 / PKCE connection for Instant Quote v67.
   D1 stores encrypted credentials only. No ATLAS/MCP/browser tokens are reused.
   A lost rotating-refresh result requires owner reconnect, never a blind retry. */
const ISS='https://api.home.works', SITE='https://oc-quote.pages.dev', REDIRECT=SITE+'/api/card-oauth-callback';
const ENC=new TextEncoder(), DEC=new TextDecoder('utf-8',{fatal:true});
const id=v=>Number.isSafeInteger(v)&&v>0;
const b64u=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64u=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const keyOK=v=>{try{return typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v)&&b64u(unb64u(v))===v;}catch{return false;}};
const rand=()=>b64u(crypto.getRandomValues(new Uint8Array(32)));
const sha=async v=>b64u(new Uint8Array(await crypto.subtle.digest('SHA-256',ENC.encode(v))));
const eq=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;};
const token=v=>typeof v==='string'&&v.length>=12&&v.length<=16000&&!/[\s\x00-\x1f\x7f]/.test(v);
const cid=v=>typeof v==='string'&&v.length>0&&v.length<=500&&!/[\s\x00-\x1f\x7f]/.test(v);
const clock=()=>Date.now();
export const oauthOrigin=SITE;
export function oauthConfigured(env){return !!env?.HW_AUTH_DB&&typeof env.HW_AUTH_DB.prepare==='function'&&keyOK(env.HW_AUTH_KEY)&&env.HW_AUTH_KEY!==env.CARD_ON_FILE_KEY&&id(Number(env.HW_ONBOARDING_COMPANY_ID))&&id(Number(env.HW_ONBOARDING_USER_ID));}
export function oauthAdminAllowed(env,request){return oauthConfigured(env)&&new URL(request.url).origin===SITE&&keyOK(env.HW_AUTH_ADMIN_KEY)&&env.HW_AUTH_ADMIN_KEY!==env.HW_AUTH_KEY&&env.HW_AUTH_ADMIN_KEY!==env.CARD_ON_FILE_KEY&&eq(request.headers.get('authorization'),'Bearer '+env.HW_AUTH_ADMIN_KEY);}
const first=(db,sql,...v)=>db.prepare(sql).bind(...v).first();
const run=(db,sql,...v)=>db.prepare(sql).bind(...v).run();
const changed=r=>r?.success!==false&&r?.meta?.changes===1;
const connection=db=>first(db,'SELECT * FROM card_auth_connection WHERE id=1');
async function cryptKey(env){return crypto.subtle.importKey('raw',unb64u(env.HW_AUTH_KEY),{name:'AES-GCM'},false,['encrypt','decrypt']);}
// Bound input sizes before using spread in base64 conversion.
function encodeBytes(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
async function seal(env,tag,data){const iv=crypto.getRandomValues(new Uint8Array(12));const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:ENC.encode(tag)},await cryptKey(env),ENC.encode(JSON.stringify(data)));return JSON.stringify({iv:b64u(iv),ct:encodeBytes(new Uint8Array(ct))});}
async function open(env,tag,blob){if(typeof blob!=='string'||blob.length>100000)throw Error('auth-unverified');const b=JSON.parse(blob);return JSON.parse(DEC.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64u(b.iv),additionalData:ENC.encode(tag)},await cryptKey(env),unb64u(b.ct))));}
async function request(fetchImpl,path,options){const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),10000);try{const r=await fetchImpl(ISS+path,{...options,redirect:'error',cache:'no-store',signal:ctl.signal});if(!r.ok||!/^application\/(json|graphql-response\+json)(?:\s*;|$)/i.test(r.headers.get('content-type')||''))throw Error('auth-unavailable');const rd=r.body?.getReader();if(!rd)throw Error('auth-unavailable');let n=0,parts=[];for(;;){const {value,done}=await rd.read();if(done)break;n+=value.length;if(n>100000){await rd.cancel();throw Error('auth-unavailable');}parts.push(value);}const b=new Uint8Array(n);let pos=0;for(const p of parts){b.set(p,pos);pos+=p.length;}return JSON.parse(DEC.decode(b));}catch{throw Error('auth-unverified');}finally{clearTimeout(timer);}}
async function verifyIdentity(env,access,fetchImpl){const j=await request(fetchImpl,'/graphql',{method:'POST',headers:{authorization:'Bearer '+access,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({query:'query CardConnectionIdentity { company { id currency paymentMethodRequired } currentUser { id } }'})});const d=j.data;if(j.errors?.length||d?.company?.id!==Number(env.HW_ONBOARDING_COMPANY_ID)||d.company.currency!=='CAD'||d.company.paymentMethodRequired!==true||d?.currentUser?.id!==Number(env.HW_ONBOARDING_USER_ID))throw Error('identity-unverified');}
function parseTokens(env,j,now){if(!token(j?.access_token)||!token(j?.refresh_token)||!Number.isFinite(Number(j.expires_in))||Number(j.expires_in)<180||Number(j.expires_in)>86400)throw Error('auth-unverified');return {access:j.access_token,refresh:j.refresh_token,accessUntil:now+Math.floor(Number(j.expires_in)*1000)-30000,refreshUntil:now+14*86400e3-60000,companyId:Number(env.HW_ONBOARDING_COMPANY_ID),userId:Number(env.HW_ONBOARDING_USER_ID)};}
const connTag=(env,rev)=>`card-oauth|${env.HW_ONBOARDING_COMPANY_ID}|${env.HW_ONBOARDING_USER_ID}|${rev}`;
export async function oauthHealth(env,now=clock()){
  if(!oauthConfigured(env))return 'not-configured';
  try{const c=await connection(env.HW_AUTH_DB);if(!c)return 'not-connected';if(c.status!=='connected')return c.status==='refreshing'?'refreshing':'reconnect-required';if(c.access_until<=now+120000&&c.refresh_until<=now+120000)return 'reconnect-required';const j=await open(env,connTag(env,c.revision),c.sealed);if(j.companyId!==Number(env.HW_ONBOARDING_COMPANY_ID)||j.userId!==Number(env.HW_ONBOARDING_USER_ID)||j.accessUntil!==c.access_until||j.refreshUntil!==c.refresh_until||!token(j.access)||!token(j.refresh))return 'reconnect-required';return 'connected';}catch{return 'unavailable';}
}
export async function oauthReady(env,now=clock()){return env.CARD_AUTH_PAUSED!=='true' && (await oauthHealth(env,now))==='connected';}
export async function oauthStart(env,{fetchImpl=globalThis.fetch,now=clock()}={}){
  if(!oauthConfigured(env)||env.CARD_ON_FILE_V67==='true')throw Error('turn-feature-off');
  const db=env.HW_AUTH_DB,c=await connection(db);let client=c?.client_id;
  if(!cid(client)){const reg=await request(fetchImpl,'/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'Outside Concepts Instant Quote Card Onboarding',redirect_uris:[REDIRECT],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'})});client=reg.client_id;if(!cid(client))throw Error('registration-unverified');}
  const state=rand(),hash=await sha(state),verifier=rand(),challenge=await sha(verifier),base=c?.revision??0;
  const box=await seal(env,'card-oauth-state|'+hash,{verifier,client,base});
  const r=await run(db,`INSERT INTO card_auth_pending(id,state_hash,status,sealed,expires_at,base_revision) VALUES(1,?,'pending',?,?,?) ON CONFLICT(id) DO UPDATE SET state_hash=excluded.state_hash,status='pending',sealed=excluded.sealed,expires_at=excluded.expires_at,base_revision=excluded.base_revision WHERE card_auth_pending.status<>'exchanging' OR card_auth_pending.expires_at<?`,hash,box,now+10*60e3,base,now);
  if(!changed(r))throw Error('connection-busy');
  return ISS+'/oauth/authorize?'+new URLSearchParams({response_type:'code',client_id:client,redirect_uri:REDIRECT,scope:'openid company',state,code_challenge:challenge,code_challenge_method:'S256'});
}
export async function oauthCallback(env,{code,state},{fetchImpl=globalThis.fetch,now=clock()}={}){
  if(!oauthConfigured(env)||env.CARD_ON_FILE_V67==='true'||!keyOK(state)||typeof code!=='string'||!code.length||code.length>4096||/[\x00-\x1f]/.test(code))throw Error('connection-unverified');
  const db=env.HW_AUTH_DB,hash=await sha(state),p=await first(db,'SELECT * FROM card_auth_pending WHERE id=1 AND state_hash=?',hash);
  if(!p||p.status!=='pending'||p.expires_at<=now)throw Error('connection-unverified');
  const claim=await run(db,"UPDATE card_auth_pending SET status='exchanging' WHERE id=1 AND state_hash=? AND status='pending' AND expires_at>?",hash,now);if(!changed(claim))throw Error('connection-unverified');
  try{
    const z=await open(env,'card-oauth-state|'+hash,p.sealed);if(z.base!==p.base_revision||!keyOK(z.verifier)||!cid(z.client))throw Error('connection-unverified');
    const j=await request(fetchImpl,'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:REDIRECT,client_id:z.client,code_verifier:z.verifier})});
    const data=parseTokens(env,j,now);await verifyIdentity(env,data.access,fetchImpl);
    const rev=z.base+1,box=await seal(env,connTag(env,rev),data);
    const r=z.base===0?await run(db,"INSERT OR IGNORE INTO card_auth_connection(id,revision,status,client_id,access_until,refresh_until,sealed,updated_at) VALUES(1,?,'connected',?,?,?,?,?)",rev,z.client,data.accessUntil,data.refreshUntil,box,now):await run(db,"UPDATE card_auth_connection SET revision=?,status='connected',client_id=?,access_until=?,refresh_until=?,sealed=?,updated_at=? WHERE id=1 AND revision=?",rev,z.client,data.accessUntil,data.refreshUntil,box,now,z.base);
    if(!changed(r))throw Error('connection-conflict');
    await run(db,"UPDATE card_auth_pending SET status='done',sealed='' WHERE id=1 AND state_hash=? AND status='exchanging'",hash);return true;
  }catch{try{await run(db,"UPDATE card_auth_pending SET status='hold',sealed='' WHERE id=1 AND state_hash=? AND status='exchanging'",hash);}catch{}throw Error('connection-unverified');}
}
export async function getOAuthToken(env,{fetchImpl=globalThis.fetch,now=clock()}={}){
  if(!oauthConfigured(env)||env.CARD_AUTH_PAUSED==='true')throw Error('auth-unverified');const db=env.HW_AUTH_DB,c=await connection(db);if(!c||c.status!=='connected'||!cid(c.client_id))throw Error('auth-unverified');
  const data=await open(env,connTag(env,c.revision),c.sealed);if(data.companyId!==Number(env.HW_ONBOARDING_COMPANY_ID)||data.userId!==Number(env.HW_ONBOARDING_USER_ID)||data.accessUntil!==c.access_until||data.refreshUntil!==c.refresh_until||!token(data.access)||!token(data.refresh))throw Error('auth-unverified');
  if(c.access_until>now+120000)return data.access;if(c.refresh_until<=now+120000)throw Error('auth-expired');
  // Claim refresh by revision and state; do not retry a possibly consumed rotating token.
  const claim=await run(db,"UPDATE card_auth_connection SET status='refreshing',updated_at=? WHERE id=1 AND revision=? AND status='connected'",now,c.revision);if(!changed(claim))throw Error('auth-refresh-busy');
  try{const j=await request(fetchImpl,'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:c.client_id,refresh_token:data.refresh})});const z=parseTokens(env,j,now);if(z.refresh===data.refresh)throw Error('rotation-unverified');await verifyIdentity(env,z.access,fetchImpl);const rev=c.revision+1,box=await seal(env,connTag(env,rev),z);const r=await run(db,"UPDATE card_auth_connection SET revision=?,status='connected',access_until=?,refresh_until=?,sealed=?,updated_at=? WHERE id=1 AND revision=? AND status='refreshing'",rev,z.accessUntil,z.refreshUntil,box,now,c.revision);if(!changed(r))throw Error('rotation-conflict');return z.access;}catch{try{await run(db,"UPDATE card_auth_connection SET status='hold',updated_at=? WHERE id=1 AND revision=? AND status='refreshing'",now,c.revision);}catch{}throw Error('auth-reconnect-required');}
}
