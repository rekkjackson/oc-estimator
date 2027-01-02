// Paid work and a free assessment have different gates. No website event accepts an
// estimate, authorizes dispatch, or grants future permission to charge.
const instantIds = new Set(['mow','aerate','fert','irrcare','startup','tuneup','winterize']);
const cents = v => typeof v === 'number' && Number.isSafeInteger(Math.round(v*100)) &&
  v>=0 && Math.abs(v*100-Math.round(v*100))<1e-6 ? Math.round(v*100) : null;
function matches(b, amount) {
  const tax=Math.round(amount*5/100);
  return cents(b?.subtotal)===amount && cents(b?.gst)===tax && cents(b?.total)===amount+tax;
}

// Only the validated, priced subset can acquire a card. Site assessments and
// photo reviews share the same identity and reference, never the paid scope.
const ids=(r,k)=>r.lines.filter(x=>x.kind===k).map(x=>x.id);
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
export function splitScope(r,q,prices){
  const priced=ids(r,'priced'), visits=ids(r,'siteVisit'), photos=ids(r,'quickCheck');
  if(!visits.length&&!photos.length)return;
  if(!priced.length||q.cardConsent?.requestService!==true||q.cardConsent.accepted!==true||
     !same(q.cardConsent.pricedServices,priced)||!same(visits,r.siteVisit)||!same(photos,r.quickCheck)||
     (visits.length&&r.freeVisit!==true)||r.outsideArea.length||r.lines.some(l=>!l.id)||
     new Set(r.lines.map(l=>l.id)).size!==r.lines.length)return;
  for(const l of r.lines){
    const o=prices.offerings.find(o=>o.id===l.id);
    if(!o)return;
    if(l.kind==='siteVisit'&&!((o.book&&!o.photo)||l.answersNeed==='site visit'))return;
    if(l.kind==='quickCheck'&&(!(o.photo||l.answersNeed==='photos'||l.needsMeasurement)||l.answersNeed==='site visit'))return;
  }
  return {version:'instant-only-v1',priced,visits,photos};
}
function validSplit(r){
  const s=r.serviceSplit;
  return s?.version==='instant-only-v1'&&r.serviceRequested===true&&same(s.priced,ids(r,'priced'))&&
    same(s.photos,ids(r,'quickCheck'))&&same(s.visits,ids(r,'siteVisit'))&&
    same(s.photos,r.quickCheck)&&same(s.visits,r.siteVisit)&&s.photos.length+s.visits.length>0&&
    (!s.visits.length||r.freeVisit===true)&&(!r.visit||s.visits.length>0)&&
    r.lines.every(l=>!!l.id)&&new Set(r.lines.map(l=>l.id)).size===r.lines.length;
}

// Only the server's normalized and independently repriced lines enter this check.
// Reconcile all amounts to cents, including included visits and the taxable minimum.
// A pricing enquiry can explain an earlier identity match. It can never
// satisfy the service intent check for a new reservation or release work.
export function pricingEnquiry(r) {
  return r?.contact?.timing==='Just getting prices for now' &&
    !r.serviceRequested && !r.paidWorkHold && !r.paymentPolicy && instantAmounts(r);
}
// A start the page really offers: a listed choice, a real calendar day, or "not sure yet". The office confirms the date.
export function startDay(t) {
  if(typeof t!=='string'||!/^20\d\d-\d\d-\d\d$/.test(t))return false;
  const d=new Date(t+'T12:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===t;
}
export function instantPricing(r) {
  if(!instantAmounts(r))return false;
  const recurring=r.lines.some(l=>l?.per==='visit'||l?.per==='year');
  const timing=r.contact?.timing;
  return ((timing===''||timing==='I’m not sure yet'||startDay(timing))&&r.serviceRequested===true)||['As soon as possible','Within the next month',
      recurring?'Start of the season (mid-March)':'Next season'].includes(timing);
}
function instantAmounts(r) {
  if(r?.kind!=='quote'||r.local!==true||r.priceCheck!=='ok'||r.botCheck!=='passed'||
     !Array.isArray(r.outsideArea)||r.outsideArea.length||
     !Array.isArray(r.lines)||!r.lines.length||r.lines.length>30||
     (r.serviceSplit?!validSplit(r):(r.visit||![r.siteVisit,r.quickCheck].every(a=>Array.isArray(a)&&!a.length)))||
     !Array.isArray(r.adjustments)||r.adjustments.length>1)return false;
  const seen=new Set();let visit=0,extra=0,year=0,once=0;
  for(const l of r.lines){
    if(r.serviceSplit&&(l.kind==='siteVisit'||l.kind==='quickCheck'))continue;
    if(!instantIds.has(l?.id)||seen.has(l.id)||l.answersNeed||l.needsMeasurement||
       !Number.isSafeInteger(l.q)||l.q<1)return false;
    seen.add(l.id);
    if(l.kind==='included'){
      if(!['startup','tuneup','winterize'].includes(l.id)||l.includedIn!=='irrcare'||
         !r.lines.some(x=>x.id==='irrcare'&&x.kind==='priced')||l.price!==null)return false;
      continue;
    }
    const amount=cents(l.price),first=cents(l.firstCutExtra??0);
    if(l.kind!=='priced'||l.times!==1||!amount||first===null)return false;
    if(l.id==='mow'){
      if(l.per!=='visit'||!['1w','2w'].includes(l.freq)||(l.freq==='2w'&&first))return false;
      visit=amount;extra=first;
    }else{
      if(first||l.freq||l.per!==(l.id==='irrcare'?'year':'once'))return false;
      if(l.id==='irrcare')year=amount;else once+=amount;
    }
  }
  if(!seen.size||!ids(r,'priced').length)return false;
  const b=r.billing,adj=r.adjustments[0],delta=adj?cents(adj.price):0;
  if(adj&&(!delta||adj.kind!=='minimum'||adj.quantity!==1||adj.per!=='once'||adj.taxable!==true))return false;
  return matches(b?.perVisit,visit)&&matches(b?.firstVisitExtra,extra)&&matches(b?.oneTime,once+year+delta)&&
    cents(b.oneTime.services)===once&&cents(b.oneTime.yearly)===year&&cents(b.oneTime.minimumAdjustment)===delta&&
    matches(r.estimateCheck,visit+extra+once+year+delta)&&r.estimateCheck.adjustmentLines===r.adjustments.length;
}

export function exactRequest(r,q,priceList){
  if(!priceList||r.priceList!==priceList||q.priceList!==priceList||
      !Array.isArray(q.lines)||q.lines.length!==r.lines.length||
      !Array.isArray(q.outside)||q.outside.length)return false;
  if(r.serviceSplit){
    if(!validSplit(r)||!same(q.cardConsent?.pricedServices,r.serviceSplit.priced)||
       !same(q.book,r.siteVisit)||!same(q.check,r.quickCheck)||!!q.visit!==!!r.visit||
       (q.visit&&(q.visit.date!==r.visit.date||q.visit.part!==r.visit.part)))return false;
  }else if(q.visit||q.cardConsent?.pricedServices!==undefined||![q.book,q.check].every(a=>Array.isArray(a)&&!a.length))return false;
  return r.lines.every((l,i)=>{
    const x=q.lines[i];
    if(!x||l.id!==x.id||l.kind!==x.kind)return false;
    if(r.serviceSplit&&(l.kind==='siteVisit'||l.kind==='quickCheck'))return true;
    if(x.q!==l.q||x.needsMeasurement||x.times!==1||
       (x.freq??null)!==(l.freq??null)||x.per!==l.per)return false;
    if(l.kind==='included')return x.includedIn===l.includedIn&&x.price==null;
    return cents(x.price)===cents(l.price)&&cents(x.firstCutExtra??0)===cents(l.firstCutExtra??0);
  });
}

// Derive on every save. Never copy a status or an override from the browser.
// Card verification releases only an office review. Dispatch is a separate decision.
export function paidWorkHold(r){
  const ids=r.lines.filter(l=>l.kind==='priced'&&instantIds.has(l.id)).map(l=>l.id);
  if(!ids.length||r.contact.timing==='Just getting prices for now')return null;
  const m=r.cardSetup;
  const verified=m?.state==='card_saved'&&m.stage==='verified'&&m.providerVerified===true&&
    m.officeHold===false&&m.accepted===false&&m.charged===false&&Number.isFinite(Date.parse(m.verifiedAt))&&
    Number.isSafeInteger(m.customerId)&&m.customerId>0&&Number.isSafeInteger(m.propertyId)&&m.propertyId>0&&instantPricing(r);
  return {instantServices:ids,status:verified?'estimate_review_only':'card_required',cardVerified:verified,
    accepted:false,dispatchAllowed:false,requireCurrentCardBeforeDispatch:true};
}
