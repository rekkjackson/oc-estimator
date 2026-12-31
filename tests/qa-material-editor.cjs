/* Isolated material-check regression, no network or real records.
   node tests/qa-material-editor.cjs */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),{Engine}=require(path.join(root,'engine.js'));
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
function section(start,end){const a=app.indexOf(start),b=app.indexOf(end,a+start.length);assert(a>=0&&b>a,start);return app.slice(a,b)}
const book={built:'QA-R0',version:'qa',services:[{id:10001,name:'Synthetic QA',kind:'unit',unit:'sq ft',base:73,base_ph:.5,above:0,min:0,tasks:[],slots:[{slot:'qa',def:'QA-MAT',on:true,per1000:4}]}],tasks:[],materials:[{id:'QA-MAT',name:'Synthetic material',unit:'kg',landed:2.75,markup:.25}],families:[],rentals:[],rates:{Standard:80},factor_tasks:{},factors:{},recurring:[],plan_cost:40,day_bh:8,job_min:0,gst:.05};
const seed=()=>({id:'qa-only',client:{name:'Synthetic'},prop:{street:'Test'},areas:[{id:'a',items:[{id:'i',kind:'svc',svc:10001,m:{area:2000},cfg:{}}],f:{}}],settings:{level:1,hourly:'matrix',crew:1},status:'draft'});
let nextSave='ok',stored=null,copy=null,saveCalls=0,renders=0,release;
const lsData=new Map();
const ctx=vm.createContext({M:book,E:Engine(book),PIDX:{},job:seed(),sheet:null,view:'send',jobs:[],CAL:null,ls:{get:(k,d)=>lsData.get(k)??d,set:(k,v)=>lsData.set(k,v)},Date,structuredClone,console,CLIENT:false,DELETED:new Set(),logistics:()=>[],money:n=>String(n),num:n=>String(n),esc:String,blockCount:()=>0,confidence:()=>({outliers:[]}),toast(){},touch(){},flushSave:async()=>{saveCalls++;if(nextSave==='fail')return false;if(nextSave==='conflict'){copy=structuredClone(ctx.job);ctx.job=structuredClone(stored);return true}if(nextSave==='delay')await new Promise(r=>release=r);stored=structuredClone(ctx.job);return true},renderSheet(){renders++},render(){renders++},rerenderKeepScroll(){renders++},$(){return null},setTimeout,clearTimeout,window:{prompt(){throw Error('Native prompt should not be used')},confirm(){throw Error('Native confirm should not be used')}},persist(){}});
vm.runInContext([section('const PB =','// pricing confidence:'),section('let FIELD_PLAN=null;','// End of job-only supplier confirmations'),'globalThis.qa={TOT,orderRows,planningSummary,orderEdit,orderEditSheet,orderEditSave,orderEditValue,orderCard,reviewOrder,orderNotice,setPlan:p=>FIELD_PLAN=p};'].join('\n'),ctx);
const q=ctx.qa;
function snapshot(){const j=ctx.job,t=q.TOT(j),rows=q.orderRows(j),v=q.planningSummary(j,t,rows);return {customer:JSON.stringify(t),direct:v.cost,purchase:v.purchases,row:rows[0],approval:j.supplyApproval}}
function open(n,pack=9){q.orderEdit(0);ctx.sheet.values.stock=String(n);ctx.sheet.values.pack=String(pack)}
async function stock(n,pack=9){open(n,pack);await q.orderEditSave()}
(async()=>{
 const plan={built:book.built,edition:0,checked:'2020-01-01T00:00:00Z',rates:{'QA-MAT':{price:2.5,unit:'kg',source:'Synthetic receipt'}},packs:{'QA-MAT':{size:9,unit:'kg'}},care:[]};q.setPlan(plan);
 const original=snapshot();assert.equal(original.row.rate,2.5);assert.equal(original.purchase,22.5);assert.equal(original.row.buy,9);assert.equal(original.row.dated,true);
 q.orderEdit(0);assert.equal(ctx.sheet.values.price,'2.5');assert.match(q.orderEditSheet(ctx.sheet),/Available on hand/);assert.match(q.orderCard(ctx.job),/22\.5/);
 await stock(8);const changed=snapshot();assert.equal(changed.row.buy,0);assert.equal(changed.direct,original.direct);assert.equal(changed.customer,original.customer);assert.equal(changed.purchase,0);
 for(let i=0;i<5;i++){ctx.job=structuredClone(stored);const next=snapshot();assert.equal(next.row.stock,8);assert.equal(next.purchase,0);assert.equal(next.customer,original.customer)}
 open(3);ctx.sheet.values.price='99';await q.orderEditSave();assert.match(ctx.sheet.error,/unusual price/);assert.equal(snapshot().purchase,0);
 ctx.sheet.values.price='2.5';ctx.sheet.values.pack='0.00001';await q.orderEditSave();assert.match(ctx.sheet.error,/pack size/);assert.equal(snapshot().row.stock,8);
 ctx.sheet.values.pack='9';nextSave='fail';await q.orderEditSave();assert.match(ctx.sheet.error,/not saved/);assert.equal(snapshot().row.stock,8);assert.equal(ctx.sheet.values.stock,'3');
 nextSave='ok';await q.orderEditSave();assert.equal(snapshot().row.stock,3);assert.equal(snapshot().customer,original.customer);
 const key=q.reviewOrder(ctx.job,q.orderRows(ctx.job),'2020-01-01').key;ctx.job.supplyApproval={key,source:'Synthetic',date:'2020-01-01',until:'2020-01-02'};assert.equal(q.reviewOrder(ctx.job,q.orderRows(ctx.job),'2020-01-01').approved,true);
 open(4);nextSave='delay';const pending=q.orderEditSave();assert.equal(ctx.sheet.busy,true);const before=saveCalls;await q.orderEditSave();assert.equal(saveCalls,before);release();await pending;assert.equal(snapshot().row.stock,4);assert.equal(snapshot().approval,undefined);assert.equal(snapshot().customer,original.customer);
 open(6);nextSave='conflict';await q.orderEditSave();assert.equal(snapshot().row.stock,4);assert.match(q.orderNotice(ctx.job),/changed elsewhere/);assert.equal(Object.values(copy.orderInputs)[0].stock,6);
 // Logistics: waiver only with reference, extreme price must be confirmed, and packs/stock ignored for rentals.
 const validate=q.orderEditValue;assert.throws(()=>validate({logistic:true,sourceRate:10},{price:'0',why:''}),/reference/);assert.equal(validate({logistic:true,sourceRate:10},{price:'0',why:'Supplier quote'}).waived,true);
 assert.throws(()=>validate({rental:true,sourceRate:5},{price:'50',checked:false}),/unusual price/);assert.equal(validate({rental:true,sourceRate:5},{price:'50',checked:true}).price,50);
 q.setPlan({...plan,rates:{'QA-MAT':{price:2.5,unit:'lb',source:'Wrong unit'}}});ctx.job=seed();assert.equal(snapshot().row.rate,2.75);
 // Recreate the second dated-cost regression separately. Both screens must
 // use the same pack cost before stock and after each save and reopen.
 nextSave='ok';book.materials[0].landed=3.80;
 ctx.E=Engine(book);ctx.job=seed();
 q.setPlan({...plan,rates:{'QA-MAT':{price:3.20,unit:'kg',source:'Synthetic allowance'}}});
 const baseline=snapshot();assert.equal(baseline.row.sourceRate,3.80);
 assert.equal(baseline.row.qty,8);assert.equal(baseline.row.rate,3.20);
 assert.equal(baseline.purchase,28.8);assert.equal(baseline.row.buy*baseline.row.rate,28.8);
 for(const [available,expected] of [[0,28.8],[7.999,28.8],[8,0],[12,0],[0,28.8]]){
  await stock(available);
  ctx.job=structuredClone(stored);
  const next=snapshot();
  assert.equal(next.row.stock,available);assert.equal(next.purchase,expected);
  assert.equal(next.row.buy*next.row.rate,expected);assert.equal(next.direct,baseline.direct);
  assert.equal(next.customer,baseline.customer);assert.equal(next.approval,undefined);
 }
 console.log('PASS: second dated purchase regression and stock boundaries, including reopen');
 console.log('PASS: dated allowance agreement, stock/pack deduction, price invariance, 5 serialized reopen simulations, validation, failed-save rollback and retry, duplicate-save prevention, supplier approval invalidation, conflict copy warning and unit safety.');
})().catch(e=>{console.error(e);process.exit(1)});
