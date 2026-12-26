// Shared field contract and version replay. Works in the owner page and the Worker.
const groupLabels={service:'Services',offer:'Website offers',package:'Packages',material:'Materials',vendor:'Suppliers',directory:'Accounting names',task:'Tasks',resource:'Resources',rental:'Rentals',factor:'Site factors',question:'Field questions',online:'Customer questions',policy:'Legacy rules',crm:'CRM items',history:'Job history',retired:'Deleted items',grade:'Plant grades',paving:'Paving',component:'Components',guided:'Guided work',settings:'Company rates',custom:'Proposed records'}
const numFields={base:'Base price ($)',min:'Minimum ($)',base_ph:'Base person-hours',above:'First break',inc:'Step size',inc_price:'Price per step ($)',inc_ph:'Hours per step',above2:'Second break',inc2_price:'Next price per step ($)',inc2_ph:'Next hours per step',rate:'Labour rate ($/h)',firstCut:'First weekly cut ×',biweekly:'Biweekly ×',startsAt:'Starting price ($)',landed:'Landed cost ($)',markup:'Markup (fraction)',Standard:'Standard labour ($/h)',job_min:'One-time minimum ($)',custom_rate:'Custom rate ($/h)',tm_rate:'Time & materials ($/h)',plan_cost:'Planning labour cost ($/h)',bh0:'Level 1 h/unit',bh1:'Level 2 h/unit',bh2:'Level 3 h/unit'}
const general=['Standard','job_min','tm_rate','custom_rate','plan_cost'], matrix=['base','min','base_ph','above','inc','inc_price','inc_ph','above2','inc2_price','inc2_ph']
const infoFields={note:'Owner note',evidence:'Source or reference',checked:'Evidence date',expires:'Valid through',contact:'Contact or branch',vendorName:'Supplier / location',skuRef:'Supplier SKU',quoteCost:'Supplier pack price ($)',packSize:'Units per pack',unitName:'Price unit',review:'Review outcome',proposed:'Proposed value',title:'Name',category:'Record type'}
const internal=k=>Object.hasOwn(infoFields,k)
const findID=(arr,id)=>arr?.find(a=>String(a.id)===String(id))
const guard=(ok,msg)=>{if(!ok)throw new Error(msg)}
const clone=x=>structuredClone(x)
const fieldsFor=(r,p,m)=>{
 let o={},x; const select=(obj,names)=>{for(const f of names)if(typeof obj?.[f]==='number')o[f]=obj[f]}
 if(r.kind==='service'){
   x=findID(m?.services,r.id)||findID(p.services,r.id)
   if(x?.kind==='unit')select(x,matrix)
   else if(x&&x.kind==='hours')select(x,['min'])
   else if(!x&&r.basis==='unit'&&r.crm>0) o.base=r.crm
 }
 if(r.kind==='task'){x=findID(m?.tasks,r.id)||findID(p.tasks,r.id);select(x,['rate']);x?.bh?.forEach((n,i)=>{if(typeof n==='number'&&i<3)o['bh'+i]=n})}
 if(r.kind==='material'&&!r.flags?.some(x=>['Retired','Unit conflict','Legacy only'].includes(x))){x=findID(m?.materials,r.id);if(x?.landed!=null)select(x,['landed','markup'])}
 if(r.kind==='factor')for(let [k,b] of Object.entries(r.values))if(b!==1)o[k]=b
 if(r.kind==='offer')select(findID(p.offerings,r.id),['firstCut','biweekly','startsAt'])
 if(r.kind==='question')for(const [k,n] of Object.entries(r.values))if(r.id!=='mow.grass')o['opt.'+k]=n
 if(r.kind==='settings'){select(p,['job_min','tm_rate','custom_rate']);o.Standard=p.rates.Standard;if(m)select(m,['plan_cost'])}
 return o
}
function checkDelta(r,change,p,extra){
 const f=fieldsFor(r,p,null), full={...f,...extra}
 guard(r.kind!=='retired','Deleted records are protected')
 for(const [k,val] of Object.entries(change)){
   if(internal(k)){
    guard(typeof val==='string'&&val.length<=700,'Invalid entry')
    if(['checked','expires'].includes(k)&&val)guard(/^\d{4}-\d\d-\d\d$/.test(val)&&Number.isFinite(Date.parse(val)),'Enter a valid date')
    if(['quoteCost','packSize'].includes(k)&&val)guard(Number.isFinite(+val)&&+val>0,'Purchase values must be positive')
    continue
   }
   guard(Object.hasOwn(full,k),'Unlock ATLAS to edit this field')
   const factor=r.kind==='factor'||k.startsWith('opt.')||['biweekly','firstCut'].includes(k)
   guard(Number.isFinite(val)&&val>=0&&val<=1000000&&(!factor||val>=0.1&&val<=5),'Value outside supported range')
   if(k!=='markup'&&!(full[k]===0&&k==='min'))guard(val>0,'Enter a positive value')
   if(k==='markup')guard(val<=5,'Check the markup fraction')
   if(['base','min','inc_price','inc2_price','startsAt','job_min','Standard','tm_rate','custom_rate'].includes(k))guard(Math.abs(val*100-Math.round(val*100))<1e-6,'Use cents for selling prices')
 }
 const vals={...full,...change}
 if(vals.above2)guard(vals.above2>vals.above,'The second break must be higher than the first')
 if(change.expires&&change.checked)guard(change.expires>=change.checked,'Expiry precedes the evidence date')
 if(('landed' in change||change.quoteCost)&&!change.evidence?.trim())throw Error('Add the supplier or source reference')
 if(r.kind==='custom')guard(change.title?.trim()&&change.category?.trim(),'Choose a type and name')
}
function replay(events){
 let state={rev:0,edition:0,approved:{},drafts:{},versions:[],history:[],published:0}
 for(const e of events){
  const {kind,revision,record_key:key,reason,recorded_at:at}=e,b=JSON.parse(e.payload)
  if(kind==='draft')state.drafts[key]=b
  if(kind==='remove')delete state.drafts[key]
  if(kind==='restore')state.drafts=b
  if(kind==='approve'){
   const changed=Object.keys(state.drafts)
   for(const k of changed){if(Object.keys(state.drafts[k]).length)state.approved[k]=state.drafts[k];else delete state.approved[k]}
   state.edition=revision;state.drafts={}
   state.versions.push({revision,at,reason,changed})
  }
  if(kind==='publish')state.published=b.edition
  state.rev=revision;state.history.unshift({kind,revision,key,at,reason,values:kind==='draft'?b:undefined})
 }
 return state
}
function overlay(M,off,changes,strict=true){
 const m=clone(M), o=clone(off)
 for(const [key,update] of Object.entries(changes)){
  let pos=key.indexOf(':'),kind=key.slice(0,pos),id=key.slice(pos+1)
  for(const [field,n] of Object.entries(update)){
   if(internal(field))continue
   if(kind==='settings'){
     if(field==='Standard')m.rates.Standard=n;else m[field]=n
   }else if(kind==='factor')m.factors[id][field]=n
   else if(kind==='offer'){
     let offer=findID(o.offerings,id);offer[field]=n
     if(field==='firstCut'||field==='biweekly'){m.fieldFactors??={};m.fieldFactors['mow.grass.'+(field==='firstCut'?'long':'biweekly')]=n}
   }else if(kind==='question'){
     m.fieldFactors??={};m.fieldFactors[id+'.'+field.slice(4)]=n
   }else{
     const x=findID(m[{service:'services',material:'materials',task:'tasks'}[kind]],id)
     if(!x){if(strict)throw Error('Unknown ATLAS record '+key);continue}
     if(kind==='material'&&!strict)continue
     if(field.startsWith('bh'))x.bh[+field.slice(-1)]=n;else x[field]=n
   }
  }
 }
 return {m,o}
}
function pricesFrom(base,model,changes){
 const off={...base,factors:base.factorLabels}
 if(!model){let {m,o}=overlay(base,off,changes,false);m.offerings=o.offerings;return m}
 const {m,o}=overlay(model,off,changes);return project(m,o,OCE,OCQ)
}
function comparison(P0,P){
 const diffs=[]
 function walk(a,b,k){
  if(typeof a==='object'&&a!==null){
   guard(b&&Object.keys(a).length===Object.keys(b).length,'Projection structure differs at '+k)
   for(let j of Object.keys(a)){guard(Object.hasOwn(b,j),'Missing '+k+'/'+j);walk(a[j],b[j],k?k+'/'+j:j)}
  }else if(k!=='published'&&a!==b){
    guard(typeof a==='number'&&Number.isFinite(b),'Unexpected change at '+k)
    diffs.push([k,b])
  }
 }
 walk(P0,P,'');return diffs
}
function parity(model,prices){
 const E=OCE.Engine(clone(model)),B=OCE.Engine(clone(prices));let count=0
 for(const o of prices.offerings){
  if(o.book)continue
  const variants=[{},...o.factors.flatMap(k=>Object.keys(prices.factors[k]).map(z=>({[k]:z})))]
  for(const t of OCQ.tiersOf(o))for(const f of variants)for(const freq of o.biweekly?['1w','2w']:['1w']){
   let prev=0
   for(const q of [...new Set([1,37,999,...prices.sizes[o.size].presets.map(x=>x[1])])].sort((a,b)=>a-b)){
    const a=OCQ.line(E,o,t,q,f,{freq}),b=OCQ.line(B,o,t,q,f,{freq})
    guard(a.sell===b.sell&&a.firstSell===b.firstSell&&a.sell>=prev&&a.sell>0&&JSON.stringify(a.parts)===JSON.stringify(b.parts),'Price comparison failed on '+o.id)
    prev=a.sell;count++
   }
  }
 }
 return count
}
