'use strict';
// Offline integration regression. Only a fake GraphQL service and a public fixture.
// node tests/qa-transfer.cjs [path-to-previous-release]
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const copy=x=>JSON.parse(JSON.stringify(x));
function server(fault='') {
 const calls=[], drafts=[], issues=[];
 const s={calls,drafts,issues,customer:11,prop:22,failAt:fault};
 const fail=at=>{if(s.failAt===at){s.failAt='';throw new Error('simulated lost reply')}};
 s.fetch=async (_,options)=>{
   const {query:q,variables:v}=JSON.parse(options.body);calls.push(q);
   const reply=data=>({status:200,ok:true,json:async()=>({data:copy(data)})});
   if(q.startsWith('mutation E(')){
     fail('before');
     const draft={...v.i,id:100+drafts.length,number:10+drafts.length,isSent:false,isDeleted:false,isArchived:false,status:'DRAFT',lineItems:[]};
     drafts.push(draft);fail('create');return reply({createEstimate:{id:draft.id,number:draft.number}});
   }
   if(q.startsWith('query RE(')){
     const cid=Number(q.match(/customerId: *\{ *equals: *(\d+)/)?.[1]);
     return reply({estimates:drafts.filter(x=>(!cid||cid===x.customerId)&&x.internalNotes.includes(v.op)&&!x.isDeleted)});
   }
   if(q.startsWith('query I ')) return reply({items:[]});
   const d=drafts[0];
   if(q.startsWith('query Q ')){
     const sub=d.lineItems.filter(x=>x.isIncluded).reduce((a,l)=>a+Math.round(l.quantity*l.price*100),0);
     return reply({estimates:[{...d,subtotal:sub/100,tax:sub/2000,total:(sub+Math.round(sub*5/100))/100}]});
   }
   if(q.startsWith('mutation L(')){
     for(const l of Object.values(v)) {
       d.lineItems.push({...l,isIncluded:true,id:500+d.lineItems.length});
       fail('first-line');
     }
     fail('all-lines');return reply({});
   }
   issues.push(q.slice(0,40));throw Error('unexpected API operation');
 };
 return s;
}
function tablet(s,dir=root) {
 const app=fs.readFileSync(path.join(dir,'app.js'),'utf8'), hw=fs.readFileSync(path.join(dir,'hw.js'),'utf8');
 const ctx={fixture:copy(require(path.join(root,'quote/prices.json'))),File,URL,URLSearchParams,TextEncoder,Intl,setTimeout,clearTimeout,structuredClone,console,
   OCE:require(path.join(root,'engine.js')),OCQ:require(path.join(root,'questions.js')),OCC:require(path.join(root,'choices.js')),
   document:{addEventListener(){},querySelectorAll(){return []},querySelector(){return null}},navigator:{onLine:true},addEventListener(){},fetch:s.fetch,
   localStorage:{getItem:k=>k==='oce-hw'?JSON.stringify({access:'fixture',exp:Date.now()+86400000}):null,setItem(){}},
   read:()=>s.saved?copy(s.saved):null,write:j=>{if(s.offlineStorage)return false;s.saved=copy(j);return true}};
 ctx.window=ctx.self=ctx;vm.createContext(ctx);vm.runInContext(hw,ctx);
 const end=app.indexOf('(async function boot()');assert(end>0);
 vm.runInContext(app.slice(0,end)+`
   M=fixture; E=OCE.Engine(M);PIDX={};
   job=read();
   if(!job){
    job=blankJob();job.client.name='Synthetic';job.title='QA offline draft';
    const a=ensureArea('Lawn'),it=newItem('474916');OCQ.apply(it,E);it.m.area=2000;a.items.push(it);
    const row=orderRows(job)[0];
    job.orderInputs={[row.inputKey]:{price:3.80,pack:9,stock:8}}; job.override={reason:'QA private'};
   }
   jobs=[job];persist=async j=>write(j);renderSheet=()=>{};
   self.test={
      // Keep all customer fields. The three omitted fields are staff-only.
      compare(service,q,winter,legacy,stock){
        job=blankJob();jobs=[job];job.winter=winter;job.client.name='Synthetic';
        const a=ensureArea('Lawn'),it=newItem(String(service));
        OCQ.apply(it,E);Object.assign(it.m,{area:q,count:q,len:q,zones:q,height:5});a.items.push(it);
        if(legacy) job.priceBasis=priorBasis({'TUR-008':{p:4.25,d:'2026-10-31'}},{factors:{[service]:{f:1.15}}},job.settings);
        for(const row of orderRows(job)) {
          if(row.mid==='TUR-008') job.orderInputs={[row.inputKey]:{price:4.05,pack:9,stock}};
        }
        const {internalNotes,internalText,crewText,...client}=buildPayload();
        return JSON.parse(JSON.stringify(client));
      },
      job, payload:()=>exportEstimate(), row:()=>orderRows(job)[0], card:()=>orderCard(job),link:(c,p)=>linkVerifiedDraft(job,{customerId:c,propertyId:p}),
      async run(customerId=11,propertyId=22,twice=false){
        const jf=JSON.parse(await (await jobFile()).text());
        const H=HWS={jf,jobId:job.id,started:job.updated,choice:customerId,prop:propertyId,log:[],tot:TOT(job)};
        if(twice) await Promise.all([hwGo(),hwGo()]);else await hwGo();
        return H.res;
      }
   }
 })();`,ctx);return ctx.test;
}
async function run(){
 for(const failure of ['','create','first-line','all-lines']){
   const s=server(failure),t=tablet(s);
   const first=await t.run(11,22,true);
   if(failure)assert(!first.ok, failure);
   const r=failure?await tablet(s).run():first;
   assert.deepEqual(s.issues,[]);assert(r?.verified,JSON.stringify(r));
   assert.equal(s.drafts.length,1);assert.equal(s.drafts[0].lineItems.length,2);
   assert.deepEqual(s.drafts[0].lineItems.map(l=>l.propertyId),[22,22]);
   assert.equal(s.drafts[0].isSent,false);assert.equal(s.saved.hwPending,undefined);
   assert.equal(r.total,157.49);assert.equal(s.saved.issued.estimate.totals.pre,149.99);
   assert.equal(s.saved.issued.estimate.totals.gst,7.50);
   assert.doesNotMatch(JSON.stringify(s.drafts[0].lineItems),/QA private|before stock deductions/);
   assert.match(s.drafts[0].internalNotes,/QA private/);
   const reopened=tablet(s);
   assert(reopened.row().buy===0 && reopened.row().stock===8);
   assert.equal(reopened.row().rate,3.8);assert.equal(reopened.row().pack,9);
   assert.equal(reopened.job.client.hwId,11);assert.equal(reopened.job.prop.hwPropId,22);
   assert.equal(reopened.payload().totals.total,157.49);
 }
 console.log('PASS: normal, double tap, lost draft reply, first line interruption, lost final line reply');
 for(const fault of ['before','create']){
   const s=server(fault);await tablet(s).run();
   if(fault==='create')s.drafts.push({...s.drafts[0],id:123});
   const r=await tablet(s).run();assert(r.hold&&!r.ok);assert.equal(s.calls.filter(q=>q.startsWith('mutation')).length,1);
 }
 const noStore=server();noStore.offlineStorage=true;
 assert.equal((await tablet(noStore).run()).code,'checkpoint');assert.equal(noStore.calls.length,0);
 console.log('PASS: absent and ambiguous results, failed checkpoint');
 const unsafe=[];
 for(const fault of ['create','first-line'])for(const mode of ['sent','property','customer','archived','edited','deleted']){
   const s=server(fault);await tablet(s).run();const draft=s.drafts[0],t=tablet(s);
   if(mode==='sent'){draft.isSent=true;draft.status='PENDING'}
   if(mode==='archived')draft.isArchived=true;
   if(mode==='deleted')draft.isDeleted=true;
   if(mode==='edited')t.job.title='Edited locally';
   const n=s.calls.length;
   const result=await t.run(mode==='customer'?12:11,mode==='property'?23:22);
   if(s.calls.slice(n).some(q=>q.startsWith('mutation'))||result?.ok||s.issues.length)unsafe.push([fault,mode]);
 }
 console.log('Unexpected retry writes or acceptance',unsafe);
 assert.deepEqual(unsafe,[]);
 const s=server('create');await tablet(s).run();
 assert.match(s.drafts[0].internalNotes,/need 8 kg .*check stock and packs in ATLAS/);
 assert.doesNotMatch(s.drafts[0].internalNotes,/order 8 kg/);
 const old=process.argv[2];
 if(old){
   const a=tablet(server(),path.resolve(old)), b=tablet(server());
   let count=0; const totals=new Set();
   for(const {id,unit} of require(path.join(root,'quote/prices.json')).services) {
     const sizes=unit==='sq ft'?[1,2000,2500,2501,10000,10001,15000]:[1,2,4,6,8,12,20];
     for(const q of sizes) for(const winter of [false,true]) for(const legacy of [false,true])
       for(const stock of (id===474916?[0,4,8,20]:[0])){
         const args=[id,q,winter,legacy,stock];
         const before=copy(a.compare(...args)),after=copy(b.compare(...args));
         assert(before.lines.length && Number.isFinite(before.totals.total) && before.totals.total>0,JSON.stringify(args));
         assert.deepEqual(after,before,'customer export '+JSON.stringify(args));
         count++;totals.add(before.totals.total);
       }
   }
   assert(totals.size>10);
   console.log('PASS: '+count+' customer exports matched, '+totals.size+' distinct totals');
   const past=server();
   const baseline=await tablet(past,path.resolve(old)).run();
   assert(baseline.verified);
   assert.equal(tablet(past,path.resolve(old)).row().buy,9,'reproduce 26c stock reset');
   const backup=JSON.stringify(past.saved), seen=tablet(past);
   assert(seen.row().recoveredStock && seen.row().buy===0 && seen.row().stock===8);
   assert.match(seen.card(),/Stock restored/);
   assert.match(seen.card(),/Buy 0 × 9 kg/);
   assert.equal(JSON.stringify(seen.payload()),JSON.stringify(past.saved.issued.estimate));
   assert.equal(JSON.stringify(seen.job),backup);
   for(const change of [j=>j.revising='new',j=>j.hw.verified=false,j=>j.issued.number++,j=>j.prop.city='Different',
                         j=>j.areas[0].items[0].m.area=2100,j=>j.client.name='Different',j=>j.issued.key='other',
                         j=>j.hwPending={},j=>j.issued.customer.propertyId=55,j=>j.hw.at='unknown']){
     const other=tablet(past);change(other.job);assert(!other.row().recoveredStock);
   }
   const edited=tablet(past);
   edited.job.orderInputs[edited.row().inputKey]={price:3.8,pack:9,stock:0};
   assert(!edited.row().recoveredStock && edited.row().buy===9);
   const change=tablet(server());change.job.supplyApproval={key:'prior'};
   change.link(11,22);assert.equal(change.row().stock,8);assert(!change.job.supplyApproval);
   change.link(11,99);assert.equal(change.row().stock,0);
   console.log('PASS: 26c stock reset reproduced, exact input recovered without rewriting job, scope and approval guards');
   const prior=server('create');await tablet(prior,path.resolve(old)).run();
   const t=tablet(prior),n=prior.calls.length,r=await t.run();
   assert(r.hold&&!r.ok);assert.equal(prior.calls.length,n);assert.equal(prior.drafts.length,1);
   assert.match(prior.drafts[0].internalNotes,/order 8 kg/);
   console.log('PASS: previous version interrupted draft held without a write');
 }
 console.log('PASS: closed, redirected, edited and archived drafts held. New notes separate buying from need.');
}
run().catch(e=>{console.error(e);process.exitCode=1});
