'use strict';
// Standalone, offline checks for the export boundary. Run against two trusted ATLAS files.
// Pricing, catalogue, and surrounding browser state are fixtures. No live network calls.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function testBuild(path) {
 const src=fs.readFileSync(path,'utf8');
 new vm.Script(src);
 const section=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j)};
 const lines=src.split('\n');
 const functions=['const APP_VERSION =','const esc =','const money =','const money0 =','const num =','const li =','const estHtml =','const TN =','function sigOf(','function payKey('].map(x=>lines.find(l=>l.startsWith(x))).join('\n')+
 '\n'+section('function notesHtml(','// Planning evidence lives')+'\n'+section(src.includes('function orderInputKey(')?'function orderInputKey(':'function orderRows(j)','function reviewOrder(');
 const script=new vm.Script(functions+'\n;({orderRows,buildPayload,payKey})');
 return (qty,basis,stock,pack,missing=false)=>{
   const mat={id:'TUR-008',name:"Fertilizer & soil <sample>",unit:'kg',q:qty,ord:basis,cost:missing?null:3.8*basis,landed:missing?null:3.8,sell:38};
   const part={sid:474916,mode:'fixed',ph:0.56,lab:45,mat:38,tasks:[],mats:[mat]};
   const job={id:'fixture',client:{name:'QA'},prop:{},settings:{level:1,crew:2,hourly:'flat'},wants:{},title:'QA',override:{reason:'INTERNAL TEST'},areas:[{name:'Lawn',id:'x',f:{},items:[{id:'y',m:{area:2000}}]}]};
   const E={chosenTier:()=> 'X',itemTiers:()=>['X'],priceItem:()=>({ph:0.56,sell:83,parts:[part],flags:[]}),S:{474916:{name:'Lawn Fertilization'}},MAT:{}};
   const empty=()=>[],nil=()=>null;
   const ctx={job,E,M:{built:'qa',version:'test',valid_days:30},CONF_GATE:0.95,PIDX:{},OCC:{groups:empty,FIXED:{}},OCQ:{summary:empty},observations:empty,
   TOT:()=>({list:149.99,sub:83,top:66.99,pre:149.99,gst:7.5,total:157.49,ph:.56,crewDays:.04,deposit:0,flags:[],logi:[]}),
   opts:nil,optsJ:nil,itemTitle:()=>E.S[474916].name,designMaterialSummary:nil,cardHtml:()=>'<p>Test</p>',measureText:()=> '2000 sq ft',estRows:()=>['2000 sq ft'],addrLine:()=>'',confidence:()=>({score:.85,mats:['Fertilizer'],materials:[],labour:[]})};
   const api=script.runInNewContext(ctx,{timeout:2000});
   const key=api.orderRows(job)[0].inputKey;
   job.orderInputs=missing?{}:{[key]:{price:3.80,stock,pack,loose:!pack}};
   const before=JSON.stringify(job);
   const row=api.orderRows(job)[0],p=api.buildPayload();
   assert.equal(JSON.stringify(job),before);
   const {internalNotes,internalText,crewText,...client}=p;
   assert.equal(api.payKey({estimate:p}),api.payKey({estimate:api.buildPayload()}));
   return {internalNotes,internalText,crewText,client:JSON.stringify(client),row:JSON.stringify(row),buy:row.buy};
 };
}
const old=testBuild(process.argv[2]),fixed=testBuild(process.argv[3]);
const cases=[[8,8,8,9,0],[8,8,0,9,9],[8,8,3,9,9],[8,8,10,9,0],[12,12,0,9,18],[8,8,2,0,6],[7.125,8,0,9,9],[8,8,0,9,9,true]];
let first;
for(const [q,b,s,k,buy,missing] of cases){
 const a=old(q,b,s,k,missing),z=fixed(q,b,s,k,missing);
 assert.equal(a.client,z.client); assert.equal(a.row,z.row);assert.equal(z.buy, a.buy); // Both versions use Math.ceil(-1e-9) for zero packs.
 assert.equal(z.buy,k && buy===0 ? -0 : buy);
 assert.equal(String(z.buy),String(buy));
 assert.equal(JSON.parse(z.client).lines.length,2);
 assert.equal(JSON.parse(z.client).totals.total,157.49);
 assert.doesNotMatch(z.client,/INTERNAL TEST|stock deductions|before buying/);
 assert.match(a.internalNotes,/order [0-9.]+ kg/);
 for(const note of [z.internalNotes,z.internalText]){
   assert.doesNotMatch(note,/order [0-9.]+ kg/);
   assert.ok(note.includes('need '+q+' kg'));assert.ok(note.includes('check stock and packs in ATLAS'));
   assert.ok(note.includes('INTERNAL TEST'));if(q!==b)assert.ok(note.includes('priced for '+b+' kg'));
   if(missing)assert.ok(note.includes('NO PRICE'));
 }
 assert.match(z.internalNotes,/Fertilizer &amp; soil &lt;sample&gt;/);
 assert.match(z.crewText,/before stock deductions/i);assert.doesNotMatch(z.crewText,/\$|INTERNAL TEST/);
 if(q===8&&b===8&&!missing){if(!first)first=z.internalNotes;assert.equal(z.internalNotes,first)}
}
console.log('PASS',cases.length,'export fixtures. Customer fields and order rows unchanged. Old wording reproduced, new staff wording verified.');
