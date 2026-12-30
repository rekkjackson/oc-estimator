#!/usr/bin/env node
/* Private launch QA. Pass only an authorized decrypted Master from the existing
 * encrypted reference CI. Reads (never modifies) the Master, and publishes NO
 * customer prices. Confidential output is solely hypothetical SELL totals and review codes,
 * never private rates, costs, customer records, encrypted keys or Master rows.
 * The ATLAS logic is evaluated verbatim, like ops/quote/parity.js, rather than
 * duplicating its material delivery, disposal and travel formulas.
 */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');
const Q=require(path.join(ROOT,'quote/quote.js'));
const legacy=require('./ranges.js');
const P=require(path.join(ROOT,'quote/prices.json'));
const load=p=>fs.readFileSync(path.join(ROOT,p),'utf8');
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const cents=x=>Math.round(Number(x)*100);
function runtime(M){
 const ctx={Math,console,structuredClone};ctx.self=ctx;vm.createContext(ctx);
 for(const f of ['engine.js','questions.js','choices.js'])vm.runInContext(load(f),ctx,{filename:f});
 Object.assign(ctx,{M,E:ctx.OCE.Engine(M),PIDX:{},optsJ:(j,a)=>({level:j.settings.level,hourly:j.settings.hourly,f:a.f}),calFor:()=>null,mpFor:()=>null,planAmt:()=>0,WINTER_PCT:0.10,num:n=>String(n),money:n=>String(n)});
 const app=load('app.js'), grab=(a,b)=>{
   const i=app.indexOf(a),j=app.indexOf(b,i);
   assert.ok(i>=0&&j>i,'ATLAS function markers changed; review the adapter');
   return app.slice(i,j);
 };
 const logic=grab('const ORGANIC = ','// ---------- measuring:')+grab('const ZONE_BY_TOWN = ','\nfunction zoneFor')+'\n'+grab('function zoneFor(j) {','\n')+'\n'+grab('const TOT = (j, force, live) => {','// pricing confidence:')+'\nthis.fullJob=(j)=>TOT(j,null,true); this.logistics=logistics;';
 vm.runInContext(logic,ctx,{filename:'atlas-exact-full-job.js'});
 return ctx;
}
const conditionalHaul=new Set(['gardencare','cleanup','leaves','hedge','shrubs','treeprune','mulch','edging','lawnreno','newbed','newlawn','patio','wall']);
const preflight={edging:'confirm edging type, fasteners and access',mulch:'confirm 3 inches of new mulch and removal',soil:'confirm 3 inches of soil and access',rock:'confirm 3 inches of decorative rock and prep',gravel:'confirm top-up depth and sound base',raised:'confirm 4 x 8 ft, height, fill, and hardware',treeremove:'medium tree, open drop, flush stump, haul all; safety review',pavercare:'confirm condition, cleaner and joint sand',patio:'confirm excavation, base, drainage and product',wall:'confirm height, base, drainage and structural suitability'};
function itemFor(ctx,o,q,t){
 const it=Q.item(o,q,t,0);it.id='qa-item';it.title=o.id;it.qa={};
 // Known website scope, not an inferred customer measurement. Apply the same
 // guided field answers and product defaults used by a new ATLAS item.
 if(o.id==='mulch'){it.qa['beds.target']=3;it.qa['beds.existing']=0;}
 if(o.id==='treeremove')Object.assign(it.qa,{'treerm.size':'med','treerm.drop':'open','treerm.stump':'flush','treerm.wood':'haul'});
 if(o.id==='raised')Object.assign(it.qa,{'raised.rows':'2','raised.mesh':'no','raised.ground':'level','raised.carry':'short'});
 if(o.id==='soil'||o.id==='rock'){it.m.depth=3;for(const sid of ctx.E.itemTiers(it).flatMap(k=>it.kind==='svc'?[it.svc]:ctx.E.FAM[it.fam]?.tiers[k]||[])){
   const s=ctx.E.S[sid];if(!s)continue;it.cfg??={};it.cfg[sid]??={};it.cfg[sid].slots??={};
   for(const sl of s.slots||[])if(sl.slot.split('.')[0]===(o.id==='soil'?'soil':'stone')&&sl.on){it.cfg[sid].slots[sl.slot]={...(it.cfg[sid].slots[sl.slot]||{}),depth:3};}
 }}
 ctx.OCQ.apply(it,ctx.E);
 return it;
}
function codes(ctx,t,it,job,o,tier){
 const result=new Set();
 const actual=t.areas[0].items[0].r;
 if(!Number.isFinite(t.pre)||!Number.isFinite(t.total)||t.pre<=0)result.add('NO_VALID_SELL');
 for(const f of actual.flags||[]){if(ctx.E.BLOCK.test(f)||/priced after on-site assessment/i.test(f))result.add(/no price|missing from the price data/i.test(f)?'INPUT_OR_MATERIAL_MISSING':'SCOPE_OR_MEASUREMENT');}
 for(const l of t.logi||[])if(l.on&&l.q>0){
   if(l.feeMissing)result.add('TRAVEL_UNVERIFIED');
   if(l.price==null&&(!ctx.E.MAT[l.id]||ctx.E.MAT[l.id].landed==null))result.add('LOGISTICS_PRICE_MISSING');
   if(!Number.isFinite(l.sell)||l.sell<0)result.add('LOGISTICS_PRICE_MISSING');
 }
 // No assumed green-waste quantity for garden care, cleanups or pruning; the
 // no-measured-haul calculation documents one explicit scenario only.
 if(conditionalHaul.has(o.id))result.add('HAUL_VOLUME_REVIEW');
 // The existing catalogue makes fixings optional. A flexible installed edge
 // must have its fastening detail and the actual material allowance reviewed.
 if(o.id==='edging'&&tier==='S')result.add('FIXINGS_SCOPE_REVIEW');
 // Supplier quote-required materials may be used for an internal allowance,
 // not a confirmed firm customer price. Never expose their identity or costs.
 for(const p of actual.parts||[])for(const m of p.mats||[]){
   const row=ctx.E.MAT[m.id];
   if(m.flag||!row||row.landed==null)result.add('INPUT_OR_MATERIAL_MISSING');
   if(row&&/QUOTE REQUIRED|ALLOWANCE|BALLPARK|PROXY|REFERENCE/i.test(row.status||''))result.add('SUPPLIER_CONFIRMATION');
 }
 if(!Number.isFinite(t.cost)||t.pre<t.cost)result.add('COST_REVIEW');
 if(o.startsAt!=null)result.add('HISTORICAL_STARTER_REVIEW');
 return [...result].sort();
}
function scenario(ctx,o,q,tier,variant='normal',city='Parksville',green=0){
 const it=itemFor(ctx,o,q,tier),f={condition:'normal',ground:'normal',slope:'flat',wetness:'dry',access:'direct'};
 if(variant==='difficult'){
  const alternate={condition:'heavy',ground:'roots',slope:'moderate',access:'restricted'};
  for(const k of o.factors||[])if(alternate[k])f[k]=alternate[k];
 }
 const j={id:'synthetic',prop:{city},settings:{level:1,crew:2,minOn:true,hourly:'flat'},areas:[{id:'a',f,items:[it],green}],logi:{}};
 const r=ctx.fullJob(j),logi=(r.logi||[]).reduce((n,x)=>n+cents(x.sell),0);
 assert.equal(cents(r.logiSum),logi,'job logistics reconciliation');
 const base=cents(r.once)+cents(r.visit)+logi+cents(r.top);
 assert.equal(cents(r.pre),base,'job minimum/settlement reconciliation');
 assert.equal(cents(r.total),base+cents(r.gst),'GST reconciliation');
 assert.equal(cents(r.gst),Math.round(base*Math.round(ctx.M.gst*10000)/10000),'GST arithmetic');
 const issues=codes(ctx,r,it,j,o,tier);
 if(issues.some(x=>['NO_VALID_SELL','INPUT_OR_MATERIAL_MISSING','SCOPE_OR_MEASUREMENT','TRAVEL_UNVERIFIED','LOGISTICS_PRICE_MISSING'].includes(x)))
   return {pre:null,total:null,issues};
 return {pre:r.pre,total:r.total,issues};
}
function audit(M){
 assert.equal(M.version,P.version,'Master version mismatch');
 assert.equal(M.built,P.built,'Master build mismatch');
 assert.ok(M.services.length>=80&&M.materials.length>=350&&M.tasks.length>=117&&M.travel&&M.day_bh>0,'Full Master required; do not derive missing prices from web JSON');
 const ctx=runtime(M);
 // Check exact old reference separately. It uses the original node engine
 // (no field choices applied) to match the approved public price book.
 const E=require(path.join(ROOT,'engine.js')).Engine(M);
 const old=legacy.allRanges(E,M,P,false).ranges;
 assert.deepEqual(old,P.ranges,'Original published 47 bands no longer match this Master');
 const rows=[],historical=[];let cases=0,counts={};
 for(const o of P.offerings.filter(x=>x.range||x.startsAt!=null)){
  const pre=P.sizes[o.size].presets;
  for(const [i,[,q]] of pre.entries()){
   const ts=Q.tiersOf(o);
   const tiers=Object.fromEntries(ts.map(t=>{
    // Every case is a standalone hypothetical job, not a commitment. Parksville
    // is the reference location. Difficult cases are explicit, not a maximum.
    const normal=scenario(ctx,o,q,t),difficult=scenario(ctx,o,q,t,'difficult');cases+=2;
    for(const x of [...new Set([...normal.issues,...difficult.issues])])counts[x]=(counts[x]||0)+1;
    // Include an explicit measured 1-yard waste variation for the medium size
    // and only where waste is possible. It is not an estimated volume.
    let oneYard=null;
    if(conditionalHaul.has(o.id)&&i===0){oneYard=scenario(ctx,o,q,t,'normal','Parksville',1);cases++;}
    return [t,{normal,difficult,...(oneYard?{oneYard}: {})}];
   }));
   const x={id:o.id,q,unit:P.sizes[o.size].unit,old:o.range?P.ranges[o.id][i]:o.startsAt,scope:preflight[o.id]||'confirm actual site scope, access and disposal',tiers};
   (o.range?rows:historical).push(x);
  }
 }
 assert.equal(rows.length,47,'Expected all current published size examples');
 assert.equal(historical.length,18,'Expected all historical size examples');
 const totals={version:M.version,built:M.built,rangeBands:rows.length,historicalScenarios:historical.length,calculations:cases,reviewCodes:counts};
 return {rows,historical,totals};
}
if(require.main===module){
 const only=process.argv[3]==='--verify-only';
 // CI may run a count-only check after approval. Never log proposed values or
 // errors containing Master inputs; private output is forbidden on CI.
 try {
  if(!process.argv[2] || !process.argv[3])throw Error('Provide an authorized decrypted Master file and a private output path or --verify-only');
  if(process.env.CI && !only)throw Error('Confidential output must not be written or logged by public CI');
  // Anchor encrypted reference to the signed baseline (not a pricing release).
  const enc=JSON.parse(load('data/master.enc'));
  assert.equal(hash(enc),'39a5b8881f4e8741e45a2fbbd7bcd1bc772125db73e0c4692585bf55ddcb5132','Encrypted reference differs from approved baseline');
  const report=audit(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));
  if(only) console.log('Full-job calculation QA: '+report.totals.rangeBands+' published bands; '+report.totals.historicalScenarios+' historical size scenarios; '+report.totals.calculations+' hypothetical calculations. Scope and proposed prices still require owner review.');
  else {
   fs.writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
   console.log('Private report generated; '+report.totals.rangeBands+' published bands and '+report.totals.calculations+' hypothetical calculations.');
  }
 } catch(e) {
  console.error('Full-job calculation QA stopped. Check the authorized baseline, adapter and output destination in a private environment.');
  process.exitCode=1;
 }
}
module.exports={runtime,scenario,audit};
