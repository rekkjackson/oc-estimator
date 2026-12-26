// Only run with a local, temporary, already-unlocked price book.
// Check the same transformation used by the owner app, printing aggregate results only.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const OCE=require('../../engine.js'),OCQ=require('../../quote/quote.js'),P=require('../../quote/prices.json')
const src=name=>fs.readFileSync(path.join(__dirname,name+'.js'),'utf8')
const {pricesFrom,parity,overlay,comparison}=vm.runInNewContext(src('project')+'\n'+src('rules')+'\n;({pricesFrom,parity,overlay,comparison})',{OCE,OCQ,structuredClone})
let stage='source'
try{
 const master=JSON.parse(fs.readFileSync(process.argv[2],'utf8'))
 const guard=x=>{if(!x)throw Error('Failed')}
 const fits=JSON.stringify(master).length<549000
 const ids=master.tasks.every(t=>/^[a-zA-Z0-9._-]{1,90}$/.test(t.id))
 console.log('Master input checks '+JSON.stringify({fits,ids,services:master.services.length,materials:master.materials.length,tasks:master.tasks.length}))
 guard(master.services.length===80&&master.tasks.length===117&&master.materials.length===350)
 stage='reference projection'
 const project=delta=>pricesFrom(P,master,delta),base=project({})
 guard(comparison(P,base).length===0)
 stage='reference quote comparison'
 const checked=parity(master,base)
 const price=p=>OCQ.line(OCE.Engine(p),p.offerings.find(o=>o.id==='mow'),'F',5000,{},{}).sell
 const original=price(base),id=P.offerings.find(o=>o.id==='mow').svc
 const key='service:'+id,patch={[key]:{base:P.services.find(s=>s.id===id).base+5}}
 stage='temporary edit'
 const after=project(patch)
 guard(price(after)===original+5&&comparison(P,after).length===1)
 guard(parity(overlay(master,P,patch).m,after)===checked)
 stage='restore'
 guard(price(project({}))===original&&comparison(P,project({})).length===0)
 stage='modifier'
 const factors={'offer:mow':{biweekly:1.4,firstCut:1.6}}
 const updated=project(factors),field=overlay(master,P,factors).m
 guard(parity(field,updated)===checked)
 const {apply}=require('../../questions.js')
 for(const [answer,value] of [['long',1.6],['biweekly',1.4]]){
  const it=OCQ.item(updated.offerings.find(o=>o.id==='mow'),5000,'F',0)
  it.qa={'mow.grass':answer}
  apply(it,OCE.Engine(field))
  guard(it.qf[id]===value)
 }
 console.log('Master projection passed '+JSON.stringify({checked,changed:checked,restored:true,modifiers:2}))
}catch{console.error('Master projection failed at '+stage);process.exitCode=1}
