const assert=require('node:assert/strict');
const E=require('../../engine.js');
const Q=require('../../quote/quote.js');
const book={version:'synthetic-arithmetic',built:'synthetic',plan_cost:50,rates:{Standard:80},gst:.05,
 services:[{id:1,name:'Synthetic unit service',kind:'unit',unit:'sq ft',base:50.05,base_ph:1,above:0,tasks:['QA']}],
 tasks:[{id:'QA',unit:'sq ft',bh:[.1,.1,.1],rate:80}],materials:[],families:[],
 factors:{access:{standard:1,adjusted:1.5}},factor_tasks:{access:['QA']},recurring:[],job_min:0};
const engine=E.Engine(book), offering={id:'qa',svc:1,m:'area',factors:['access']};
const field=()=>engine.priceItem({kind:'svc',svc:1,m:{area:1}},'X',{f:{access:'adjusted'},level:1},{});
const web=()=>Q.line(engine,offering,'X',1,{access:'adjusted'},{});
assert.equal(field().sell,75.08);
assert.equal(web().sell,75.08);
assert.equal(web().parts[0].price,75.08);
for(const [value,expected] of [[75.0749999999,75.07],[75.075,75.08],[75.0750000001,75.08],[10.075,10.08],[1.005,1.01],[.0049999999,0],[.005,.01]]){
 book.services[0].base=value;book.factors.access.adjusted=1;
 assert.equal(field().sell,expected);assert.equal(web().sell,expected);
}
let count=0;
for(let cents=5000;cents<=31000;cents+=13)for(const bp of [10000,10500,11000,11500,12000,12500,13500,15000]){
 book.services[0].base=cents/100;book.factors.access.adjusted=bp/10000;
 const expected=Number((BigInt(cents)*BigInt(bp)+5000n)/10000n)/100;
 assert.equal(field().sell,expected,'field '+cents+' '+bp);
 assert.equal(web().sell,expected,'web '+cents+' '+bp);
 assert.equal(web().parts[0].price,expected,'parts '+cents+' '+bp);
 count++;
}
assert.equal(count,16008);
console.log('Half-cent regression: '+count+' synthetic factor cases across field, website and component cents; all passed.');
