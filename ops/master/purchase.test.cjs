// Actual ATLAS card and job action with isolated job/storage fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8');
const code=app.slice(app.indexOf('// Job-only supplier confirmations.'),app.indexOf('// End of job-only supplier confirmations'));
const line={id:'FERT',name:'Product',unit:'kg',ord:2,landed:4,cost:8};
const job={id:1,client:{name:'Sample'},prop:{street:'Mystreet'},issued:{number:'D1',tot:{pre:77}},areas:[{id:'Test',items:[{id:'1'},{id:'2'}]}]};
let writes=0,allow=true,source='Account supplier quote 123',until='2099-01-01',storage=true,outliers=[];
// Pin the clock to the evening of Dec 26 in Vancouver, when UTC is already Dec 27.
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : ['2026-12-27T06:30:00Z'])); }
  static now() { return Date.parse('2026-12-27T06:30:00Z'); }
}
const ctx={Date:TestDate,job,M:{built:'baseline'},E:{priceItem:()=>({parts:[{sid:1,mats:[line]}]}),MAT:{},chosenTier:()=>1},optsJ:()=>({}),PIDX:{},esc:String,num:Number,money:Number,
 confidence:()=>({outliers}),blockCount:()=>0,TOT:()=>({}),touch:()=>writes++,flushSave:async()=>storage,rerenderKeepScroll(){},toast(){},
 window:{confirm:()=>allow},$:s=>({value:s==='#orderSource'?source:until})};
const ui=vm.runInNewContext(code+'\n;({orderRows,reviewOrder,orderCard,confirmOrder})',ctx);
const check=(d='2026-12-26')=>ui.reviewOrder(job,ui.orderRows(job),d);
(async()=>{
 const before=JSON.stringify(job);
 assert.equal(ui.orderRows(job)[0].qty,4);
 assert.match(ui.orderCard(job),/firm quote/);assert.match(ui.orderCard(job,true),/estimated/);
 source='';await ui.confirmOrder(false);source='Supplier number';until='2001-04-23';await ui.confirmOrder(false);
 until='2099-01-01';allow=false;await ui.confirmOrder(false);allow=true;
 outliers=['price'];await ui.confirmOrder(false);outliers=[];
 assert.equal(writes,0);assert.equal(JSON.stringify(job),before);
 await ui.confirmOrder(false);assert.equal(check().approved,true);assert.equal(ui.orderCard(job,true),'');
 assert.equal(job.supplyApproval.date,'2026-12-26');
 assert.equal(check('2026-12-25').approved,false);
 assert.equal(check('2099-01-01').approved,true);
 assert.equal(check('2099-01-02').approved,false);
 assert.equal(check('2100-01-01').approved,false);
 for(const [item,k,v] of [[job,'id',2],[line,'ord',3],[line,'landed',5],[line,'unit','bag'],[ctx.M,'built','next'],[job.prop,'street','Other']]){
  const old=item[k];item[k]=v;assert.equal(check().approved,false);item[k]=old;
 }
 assert.equal(check().approved,true);
 await ui.confirmOrder(true);assert.equal(check().approved,false);
 storage=false;await ui.confirmOrder(false);assert.equal(check().approved,false);storage=true;
 assert.equal(JSON.stringify(job),before);
 line.landed=null;line.cost=0;assert.equal(check().invalid,true);
 line.id='LOG-002';assert.equal(ui.orderRows(job).length,0);
 line.id='GTN';line.name='Cedar';line.pot='2 gal';line.cost=40;assert.equal(ui.orderRows(job)[0].rate,20);
 assert.equal(job.issued.tot.pre,77);console.log('ATLAS material warning, purchase confirmation, change, expiry, failed persistence and issued price tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
