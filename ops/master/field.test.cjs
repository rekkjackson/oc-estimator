
'use strict';
// Run from the repository root. Only the public test book and synthetic data.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const src=fs.readFileSync('app.js','utf8'),fixture=structuredClone(require('../../quote/prices.json'))
const mem={},ctx={fixture,assert,console,localStorage:{getItem:k=>mem[k]||null,setItem:(k,v)=>{mem[k]=v}},OCE:require('../../engine.js'),OCQ:require('../../questions.js'),
 document:{addEventListener(){},querySelectorAll(){return []},querySelector(){return null}},navigator:{onLine:true},addEventListener(){},confirm:()=>false,structuredClone,Intl,setTimeout,clearTimeout,URL,TextEncoder}
ctx.self=ctx.window=ctx
vm.runInNewContext(src.slice(0,src.indexOf('(async function boot()'))+`
return (async()=>{
 const original=structuredClone(fixture),stock={cols:['variety','pot'],rows:[['Example','#1']]};
 const kv=new Map([['pass',{v:'example'}]]),writes=[];
 DB.get=async(_,k)=>kv.get(k);DB.put=async(tab,j)=>{if(tab==='kv')kv.set(j.id,j);else writes.push(tab)};
 DB.all=async()=>[]; DB.putMany=async(_,rows)=>{for(const x of rows)kv.set(x.id,x);writes.push('book')};
 relinkPlants=async()=>{};toast=()=>{};rerenderKeepScroll=()=>{};updateHeader=()=>{};cacheTemplateImages=()=>{};
 decryptFile=async url=>structuredClone(url.includes('master')?original:stock);
 assert.equal(await backgroundRefresh(),true);
 await Promise.all([backgroundRefresh(),backgroundRefresh()]);await backgroundRefresh();
 assert.equal(writes.join(','),'book');
 const stamp=ls.get('oce-datasync',0),oldM=M;
 const mock=decryptFile;
 for(const code of ['network','pass']){
  decryptFile=async()=>{throw Object.assign(Error(),{code})};assert.equal(await backgroundRefresh(),false);assert.equal(DATA_ISSUE,code);
 }
 decryptFile=mock;stock.rows=[];assert.equal(await backgroundRefresh(),false);assert.equal(DATA_ISSUE,'data');
 stock.rows=[['Changed','#1']];const put=DB.putMany;
 DB.putMany=async()=>{throw Object.assign(Error(),{name:'QuotaExceededError'})};
 assert.equal(await backgroundRefresh(),false);assert.equal(DATA_ISSUE,'store');assert.equal(M,oldM);assert.equal(ls.get('oce-datasync'),stamp);
 DB.putMany=put;assert.equal(await backgroundRefresh(),true);assert.equal(DATA_ISSUE,null);assert.equal(writes.join(','),'book,book');
 function make(){
  job=blankJob();job.client.name='Example';const a=ensureArea('Lawn'),it=newItem('474916');OCQ.apply(it,E);it.m.area=3000;a.items.push(it);return job;
 }
 const base=make(),t=TOT(base),id='TUR-008',list={[id]:{p:7,d:'2025-03-01'}};
 jobs=[base];delete base.priceBasis;ls.set('oce-pricebook',list);CAL={factors:{474916:{n:3,f:1.2}}};
 const before=JSON.stringify(base);await preserveDraftInputs();
 assert.equal(writes.length,2);assert.equal(mpFor(base)[id],7);assert.equal(calFor(base)[474916],1.2);
 assert.equal(confidence(base).materials[0].confirmed,false);
 const legacyTotal=TOT(base).total,backup=backupInputs([JSON.parse(before)]);assert.equal(backup[0].priceBasis.materials[id].p,7);
 ls.set('oce-pricebook',{[id]:{p:12}});CAL=null;
 assert.equal(TOT(base).total,legacyTotal);
 const fresh=make();assert.equal(mpFor(fresh)[id],undefined);assert.equal(calFor(fresh),null);assert.equal(TOT(fresh).total,t.total);
 assert.equal(allowJobPrice(id,{p:500}),false);assert.equal(TOT(fresh).total,t.total);
 jobs=[];await restoreBackup({format:'oc-backup',jobs:backup,photos:[]});assert.equal(TOT(jobs[0]).total,legacyTotal);
 assert.equal(calFor(jobs[0])[474916],1.2);assert.equal(mpFor(jobs[0])[id],7);
 const j=fresh,day=orderDay(),rows=orderRows(j);assert.equal(rows[0].qty,12);assert.equal(rows[0].buy,18);assert.equal(rows[0].left,6);
 const state=()=>reviewOrder(j,orderRows(j),day);
 j.supplyApproval={key:state().key,date:day,until:'2099-12-31',source:'Simulation'};
 assert.equal(state().approved,true);
 j.orderInputs={[rows[0].inputKey]:{price:1,pack:9,stock:4}};
 assert.equal(state().approved,false);assert.equal(orderRows(j)[0].buy,9);assert.equal(TOT(j).total,t.total);
 const oldLogistics=logistics;
 logistics=()=>[{key:'freight',id:'TEST',unit:'trip',label:'Freight',on:true,q:1,cost:0,sell:0}];
 assert.equal(state().invalid,true);assert.match(orderCard(j,true),/Quote required/);
 j.orderInputs[orderRows(j)[1].inputKey]={price:0,stock:0,pack:0,waived:true,why:'Simulation'};
 assert.equal(state().invalid,false);logistics=oldLogistics;
 const plan={format:'oc-private-plan',version:1,built:M.built,edition:bookSerial(),asOf:day,checked:new Date().toISOString(),specs:{swap:1.25,prep:1},rates:{[id]:{unit:'kg',source:'Synthetic',price:1.5}},packs:{},care:[{property:10,series:100,n:4,group:'L',routine:2,monthly:Array(12).fill(.25)}]};
 assert.throws(()=>validatePlan({...plan,edition:1001}));
 FIELD_PLAN=validatePlan(plan);delete j.orderInputs;
 const summary=planningSummary(j,TOT(j),orderRows(j));assert.equal(summary.purchases,27);assert.equal(TOT(j).total,t.total);
 CLIENT=true;assert.equal(privateCard(j,t),'');CLIENT=false;
 const fake=(ids,qty)=>({...t,areas:[{items:[{r:{parts:ids.map(sid=>({sid,unitQty:qty,ph:1}))}}]}]});
 for(const [ids,qty,delta] of [[[474958],1,.25],[[474918,474919,474920,474921],2000,1],[[474902],1000,1.5]]){
  const test=fake(ids,qty);j.prop.hwPropId=10;const x=planningSummary(j,test,[]);assert.ok(x.key);assert.equal(x.active,false);
  j.privateChoice=x.key;assert.equal(planningSummary(j,test,[]).hours,t.ph+delta);assert.equal(TOT(j).total,t.total);
  j.prop.hwPropId=11;assert.equal(planningSummary(j,test,[]).active,false);
 }
 j.issued={tot:{total:123.45}};assert.equal(TOT(j).total,123.45);
 console.log('Refresh, failed writes, draft isolation, backup restore, stock, freight, planning and issued totals passed.');
})()})();`,ctx).catch(e=>{console.error(e);process.exitCode=1})

