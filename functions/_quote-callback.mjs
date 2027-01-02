// One operator-owned callback. No customer, quote, appointment or payment writes.
// The ledger contains only a digest, reference, timestamp and event ID. Homeworks
// holds the actual contact data. Never retry an ambiguous CreateEvent mutation.
import {getOAuthToken} from './_card-oauth.mjs';
const FIELD='id title type description status startDate isDeleted';
const READ='query CallbackCheck($ref:String!){company{id} currentUser{id} present:events(take:3,where:{isDeleted:false,type:{equals:TODO},title:{contains:$ref}}){'+FIELD+'} removed:events(take:3,where:{isDeleted:true,type:{equals:TODO},title:{contains:$ref}}){id}}';
const CREATE='mutation NewQuoteCallback($input:CreateEventInput!){createEvent(input:$input){'+FIELD+'}}';
const dates=['','As soon as possible','Start of the season (mid-March)','Within the next month','Next season','Just getting prices for now','I’m not sure yet'];
const today=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
const flat=(s,n)=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
export function requestedStart(v) {
 if(typeof v!=='string')return null;
 if(dates.includes(v))return v;
 if(!/^20\d\d-\d\d-\d\d$/.test(v))return null;
 const d=new Date(v+'T12:00:00Z');
 return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v?v:null;
}
function fields(q,rec,P) {
 const c=rec.contact,ref=rec.ref;
 const name=flat(c.name,65).replace(/[()·]/g,' ').trim();
 const start=requestedStart(q.contact?.wh??'');
 const m=/^1?([2-9]\d{2})([2-9]\d{2})(\d{4})$/.exec(c.phone.replace(/[\s+.()-]/g,''));
 if(!m||!name||!/[\p{L}]/u.test(name)||start===null||!/^OCQ-\d{6}-[A-Z0-9]{4}$/.test(ref)||q.ref!==ref||
   !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] \d[ABCEGHJ-NPRSTV-Z]\d$/.test(c.postal)||
   !Array.isArray(q.services)||!q.services.length||q.services.length>30||q.cardConsent||q.visit||q.resumeCard)return null;
 const items=q.services.map(id=>P.offerings.find(o=>o.id===id));
 if(items.some(o=>!o)||new Set(q.services).size!==items.length)return null;
 const phone='('+m[1]+') '+m[2]+'-'+m[3];
 const measure=q.measure===true&&q.services.includes('mow');
 const services=items.map(o=>o.name).join(', ');
 const timing=start||'Not specified';
 const notes=flat(c.notes,500),address=flat(c.address,180);
 const title='[Hub] Call back '+name+' '+phone+' · '+(measure?'Lawn size help':flat(items[0].name,32))+' · '+ref;
 const parts=['Phone call requested. Do not text.','Requested service start: '+timing+'.','Services: '+services+'.',measure?'Needs help measuring the lawn. No price established.':''];
 const b=rec.priceCheck==='ok'&&!measure&&rec.lines.length===items.length&&rec.lines.every((l,i)=>l.id===items[i].id)?rec.billing:null;
 if(b){
   const lawn=rec.lines.find(l=>l.id==='mow'&&l.kind==='priced');
   if(lawn)parts.push('Mowing: '+(lawn.freq==='2w'?'every two weeks':'weekly')+', '+lawn.q+' sq ft.');
   for(const [s,n] of [['Per visit',b.perVisit.total],['First visit extra',b.firstVisitExtra.total],['One-time / yearly',b.oneTime.total]])
    if(n>0)parts.push(s+': $'+n.toFixed(2)+' incl. GST.');
 }
 parts.push('Location: '+[address,c.postal].filter(Boolean).join(' ')+'.','Call only. No visit, work, acceptance or payment authorized.',notes?'Customer note: '+notes:'','Source: Instant Quote '+ref+'.');
 return {title,description:parts.filter(Boolean).join(' '),identity:[name,phone,c.postal,start,measure,services,address,notes,Array.isArray(q.lines)?q.lines.slice(0,30).map(l=>[l?.id,l?.q,l?.freq]):[]]};
}
async function fingerprint(identity){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(identity)))),b=>b.toString(16).padStart(2,'0')).join('');
}
async function hw(token,query,variables) {
 const r=await fetch('https://api.home.works/graphql',{method:'POST',redirect:'error',cache:'no-store',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(9000)});
 if(!r.ok)throw Error('Homeworks unavailable');
 const j=await r.json();
 if(!j.data||j.errors?.length)throw Error('Unconfirmed response');
 return j.data;
}
const table='CREATE TABLE IF NOT EXISTS quote_callbacks_v1 (ref TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, created INTEGER NOT NULL, event_id INTEGER)';
// The office route only files an unverified request. It cannot write Homeworks,
// send a message or approve a request. Share the primary key with the direct
// route, so a delayed request, tab or double tap cannot start both workflows.
export async function holdForOffice({env,request,q,rec,prices,saveReview,now=Date.now()}) {
 const fail=(status,error)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});
 if(q.kind!=='callbackReview'||q.reviewConsent!==true||q.ts||q.botcheck||
    !Number.isFinite(q.elapsedMs)||q.elapsedMs<4000||q.marketing||q.book?.length||
    q.contact?.em||q.cardConsent||q.resumeCard||q.visit)return fail(400,'check details');
 if(!['https://oc-quote.pages.dev','https://quote.outsideconcepts.ca'].includes(new URL(request.url).origin)||!env.HW_AUTH_DB||
    (env.QUOTE_REPO||'rekkjackson/oc-leads')!=='rekkjackson/oc-leads')return fail(503,'review unavailable');
 const data=fields(q,rec,prices);
 if(!data)return fail(400,'check details');
 const {title,description,identity}=data,{ref}=rec;
 const day='20'+ref.slice(4,6)+'-'+ref.slice(6,8)+'-'+ref.slice(8,10);
 if(!requestedStart(day)||Math.abs(new Date(day+'T12:00:00Z')-now)>48*3600000)return fail(400,'check details');
 const db=env.HW_AUTH_DB,tag='review:'+await fingerprint(identity);
 const conflict=()=>fail(409,'reference already used');
 try{
   await db.prepare(table).bind().run();
   const state=()=>db.prepare('SELECT fingerprint,event_id FROM quote_callbacks_v1 WHERE ref=?').bind(ref).first();
   let row=await state();
   if(!row){
     if(/^20\d\d-/.test(identity[3])&&identity[3]<today(now))return fail(400,'check details');
     await db.prepare('INSERT OR IGNORE INTO quote_callbacks_v1(ref,fingerprint,created) VALUES(?,?,?)').bind(ref,tag,now).run();
     row=await state();
   }
   if(!row||row.fingerprint!==tag||row.event_id!=null)return conflict();
   const [name,phone,postal,timing,measure,services,address,notes]=identity;
   const record={
     kind:'quote',ref,receivedAt:rec.receivedAt,subject:'Office review required — phone request '+ref,
     botCheck:'unverified: manual review only',priceCheck:'unverified: confirm with office',
     reviewRequired:true,callbackOnly:true,serviceRequested:false,marketing:false,
     contact:{name,phone,postal,address,notes,timing,requestedStart:timing,email:''},
     services,measure,lines:[],siteVisit:[],quickCheck:[],outsideArea:[],local:false,
     text:'HOLD for office review. Check for an existing callback by reference and phone before action. '+description,
     suggestedCallback:{title,description},reviewKey:tag
   };
   const ok=await saveReview('leads/quotes/'+day.slice(0,7)+'/'+ref+'.json',record);
   if(ok!==true)return fail(503,'review not confirmed');
   return Response.json({ok:true,ref,reviewReceived:true,callbackConfirmed:false},{status:202,headers:{'cache-control':'no-store'}});
 }catch{return fail(503,'review not confirmed');}
}
export async function createCallback({env,request,q,rec,prices,now=Date.now()},authorize=getOAuthToken) {
 const result=(status,error)=>Response.json(error?{ok:false,error}:{ok:true,ref:rec.ref,callbackConfirmed:true},{status,headers:{'cache-control':'no-store'}});
 const invalid=()=>result(400,'check details'), pending=()=>result(503,'callback not confirmed');
 if(rec.botCheck!=='passed'||q.botcheck||!Number.isFinite(q.elapsedMs)||q.elapsedMs<4000)return result(403,'verify');
 if(!['https://oc-quote.pages.dev','https://quote.outsideconcepts.ca'].includes(new URL(request.url).origin)||Number(env.HW_ONBOARDING_COMPANY_ID)!==301||
    Number(env.HW_ONBOARDING_USER_ID)!==350||env.CARD_AUTH_PAUSED==='true'||!env.HW_AUTH_DB)return pending();
 const data=fields(q,rec,prices);
 if(!data)return invalid();
 const {title,description,identity}=data, ref=rec.ref, db=env.HW_AUTH_DB;
 const hash=await fingerprint(identity);
 const stmt=(sql,...values)=>db.prepare(sql).bind(...values);
 const conflict=()=>result(409,'reference already used');
 const matches=e=>e&&Number.isSafeInteger(e.id)&&e.id>0&&e.type==='TODO'&&e.title===title&&e.description===description&&e.isDeleted===false;
 try{
   await stmt(table).run();
   const prior=await stmt('SELECT fingerprint,event_id FROM quote_callbacks_v1 WHERE ref=?',ref).first();
   if(prior&&prior.fingerprint!==hash)return conflict();
   if(prior?.event_id)return result(200);
   if(!prior&&/^20\d\d-/.test(identity[3])&&identity[3]<today(now))return invalid();
   const token=await authorize(env);
   const lookup=async()=>{
     const a=await hw(token,READ,{ref});
     if(a.company?.id!==301||a.currentUser?.id!==350||!Array.isArray(a.present)||!Array.isArray(a.removed)||a.removed.length||a.present.length>1)throw Error('Review');
     return a.present[0];
   };
   let found=await lookup();
   if(found&&!matches(found))return conflict();
   if(!prior){
     const lock=await stmt('INSERT OR IGNORE INTO quote_callbacks_v1(ref,fingerprint,created) VALUES(?,?,?)',ref,hash,now).run();
     if(lock.meta?.changes!==1)return pending();
     if(!found){
       const input={title,description,type:'TODO',startDate:today(now),categoryId:114,userIds:[350]};
       let event;
       try {event=(await hw(token,CREATE,{input})).createEvent;}catch{/* read back a potentially committed write */}
       found=await lookup();
       if(!matches(found)||found.status!=='OPEN'||found.startDate!==input.startDate||event&&event.id!==found.id)return pending();
     }
   }
   if(!matches(found))return pending();
   await stmt('UPDATE quote_callbacks_v1 SET event_id=? WHERE ref=? AND fingerprint=?',found.id,ref,hash).run();
   return result(200);
 }catch{return pending();}
}
