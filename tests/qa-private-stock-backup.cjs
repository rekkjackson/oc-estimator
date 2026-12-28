/* ATLAS isolated regression for private stock edits and legacy backup warnings.
   Run: node tests/qa-private-stock-backup.cjs
   All data, storage and supplier references below are synthetic; no network or CRM writes. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const {Engine} = require(path.join(root,'engine.js'));
const app = fs.readFileSync(path.join(root,'app.js'),'utf8');
function section(start,end) {
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert(a>=0&&b>a,'source section not found: '+start);return app.slice(a,b);
}
const book={built:'QA-R0',version:'qa',services:[{id:10001,name:'Synthetic QA',kind:'unit',unit:'sq ft',base:73.00,base_ph:.5,above:0,min:0,tasks:[],slots:[{slot:'qa',def:'QA-MAT',on:true,per1000:4}]}],tasks:[],materials:[{id:'QA-MAT',name:'Synthetic material',unit:'kg',landed:2.75,markup:.25}],families:[],rentals:[],rates:{Standard:80},factor_tasks:{},factors:{},recurring:[],plan_cost:40,day_bh:8,job_min:0,gst:.05};
const seed=()=>({id:'qa-only',client:{name:'Synthetic'},prop:{street:'Test'},areas:[{id:'a',items:[{id:'i',kind:'svc',svc:10001,m:{area:2000},cfg:{}}],f:{}}],settings:{level:1,hourly:'matrix',crew:1},status:'draft'});
let answers=[],permitSave=true,photos=[];
const lsData=new Map();
const ctx=vm.createContext({M:book,E:Engine(book),PIDX:{},job:seed(),jobs:[],CAL:null,CUST:null,photoCache:{},uid:()=>Math.random().toString(36),known(){},relinkPlants:async()=>{},ls:{get:(k,d)=>lsData.get(k)??d,set:(k,v)=>lsData.set(k,v)},DB:{all:async()=>photos,put:async(t,v)=>{if(t==='photos')photos.push(v)}},Date,structuredClone,console,CLIENT:false,logistics:()=>[],money:n=>String(n),num:n=>String(n),esc:String,blockCount:()=>0,confidence:()=>({outliers:[]}),toast(){},touch(){},flushSave:async()=>permitSave,rerenderKeepScroll(){},$(){return null},window:{prompt:(msg,def)=>{const v=answers.shift();return v==='DEFAULT'?def:v},confirm:()=>true},persist(){}});
vm.runInContext([section('const PB =','// pricing confidence:'),section('let FIELD_PLAN=null;','// End of job-only supplier confirmations'),section('function sigOf(x)','// ---------- goal matching ----------'),'globalThis.qa={TOT,orderRows,planningSummary,orderEdit,reviewOrder,restoreBackup,localInfo,setPlan:p=>FIELD_PLAN=p};'].join('\n'),ctx);
const q=ctx.qa,j=ctx.job;
function snapshot() {const total=q.TOT(j),rows=q.orderRows(j),v=q.planningSummary(j,total,rows);return {customer:JSON.stringify(total),privateCost:v.cost,purchase:v.purchases,qty:rows[0].buy}}
async function stock(n,pack=9){answers=['DEFAULT',String(pack),String(n)];await q.orderEdit(0)}
(async()=>{
 const plan={built:book.built,edition:0,checked:'2020-01-01T00:00:00Z',rates:{'QA-MAT':{price:2.5,unit:'kg',source:'Synthetic receipt'}},packs:{'QA-MAT':{size:9,unit:'kg'}},care:[]};
 q.setPlan(plan);
 const original=snapshot();assert.equal(original.qty,9);assert.equal(original.purchase,22.5);
 await stock(8);const changed=snapshot();assert(changed.qty===0);assert.equal(changed.purchase,0);assert.equal(changed.privateCost,original.privateCost);assert.equal(changed.customer,original.customer);
 const key=q.reviewOrder(j,q.orderRows(j),'2020-01-01').key;j.supplyApproval={key,source:'Synthetic',date:'2020-01-01',until:'2020-01-02'};
 await stock(3);assert.equal(q.reviewOrder(j,q.orderRows(j),'2020-01-01').approved,false);assert.equal(snapshot().customer,original.customer);
 permitSave=false;const saved=JSON.stringify(j.orderInputs);await stock(5);assert.equal(JSON.stringify(j.orderInputs),saved);permitSave=true;
 const old=seed();old.id='old-qa';
 const restored=await q.restoreBackup({format:'oc-backup',jobs:[old]});
 assert.equal(restored.incompleteBasis,1);assert.equal(ctx.jobs[0].priceBasis.incomplete,true);assert.match(q.localInfo(ctx.jobs[0]),/lacks original price/);assert.equal(q.TOT(ctx.jobs[0]).total,q.TOT(old).total);
 const repeated=await q.restoreBackup({format:'oc-backup',jobs:[old]});assert.equal(repeated.same,1);
 console.log('PASS: dated planning cost retained, purchase stock deduction, pricing invariance, approval clear, failed-save rollback, legacy-warning and duplicate restore.');
})().catch(e=>{console.error(e);process.exit(1)});
