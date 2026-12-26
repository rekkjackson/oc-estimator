// Only aggregate counts appear on the public CI surface.
const assert=require('node:assert/strict'), M=require(process.argv[2]), {G,apply}=require('../../questions.js'),Q=require('../../quote/quote.js'),P=require('../../quote/prices.json'),E=require('../../engine.js').Engine(M)
const stats={}; for (const k of ['services','tasks','materials','rentals','vendors','families']){
 const a=M[k];stats[k]=Array.isArray(a)?a.length:0;if(Array.isArray(a)&&a.every(x=>x.id!=null))assert.equal(new Set(a.map(x=>x.id)).size,a.length,'duplicate '+k)
}
const counts={unit:0,missingTask:0,missingMaterial:0,withoutLanded:0,unmatchedPrefix:0,questionServicesMissing:0,taskFactorOnUnit:0,inactiveTaskFactor:0}
for(const s of M.services){
 if(s.kind==='unit')counts.unit++;
 counts.missingTask+=(s.tasks||[]).filter(t=>!E.T[t]).length;
 counts.missingMaterial+=(s.slots||[]).filter(x=>x.def&&!E.MAT[x.def]).length;
}
counts.withoutLanded=M.materials.filter(m=>m.landed==null).length
for(const pres of Object.values(M.factor_tasks))counts.unmatchedPrefix+=pres.filter(p=>!M.tasks.some(t=>t.id.startsWith(p))).length;
for(const g of Object.values(G))for(const id of g.svcs){
 const s=E.S[id];if(!s){counts.questionServicesMissing++;continue}
 for(const q of g.qs)for(const opt of q.opts||[]){
 const tf=opt[2]?.tf;if(!tf)continue;
 if(q.only&&!(s.tasks||[]).some(t=>[].concat(q.only).some(p=>t.startsWith(p))))continue;
 if(s.kind==='unit')counts.taskFactorOnUnit++;else if(!(s.tasks||[]).some(t=>tf[0].some(p=>t.startsWith(p))))counts.inactiveTaskFactor++;
 }
}
console.log('Master counts '+JSON.stringify(stats));console.log('Master coverage '+JSON.stringify(counts))
const o=P.offerings.find(x=>x.id==='mow')
for(const [answer,factor] of [['reg',1],['long',o.firstCut],['biweekly',o.biweekly]]){
 const item=Q.item(o,5000,'F',0);item.qa={'mow.grass':answer};apply(item,E)
 assert.equal(item.qf[o.svc]||1,factor)
}
