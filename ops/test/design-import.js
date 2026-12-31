#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../..'),api=require(path.join(root,'design-import.js'));
const line={objectId:'p',name:'Patio',type:'patio',assetId:'paver-smooth',unit:'sq ft',quantity:200,perimeterFt:60,designDepthIn:6,inPlaceVolumeYd3:3.7,serviceCandidate:{ids:[474968,474966,474973],note:'Review choice'},reviewRequired:true};
const packet={format:'oc-design-estimate-handoff',schema:1,status:'DRAFT_REVIEW_ONLY',source:{conceptId:'design-a',revision:2,name:'Back garden'},lines:[line],excluded:[{objectId:'e',name:'Existing house',status:'existing'}]};
const d=api.parse(packet),row=d.rows[0],E={S:{474968:{id:474968,kind:'unit',unit:'sq ft',name:'Pavers'},474966:{id:474966,kind:'unit',unit:'count',name:'Wrong unit'},474973:{id:474973,kind:'assess',unit:'sq ft',name:'Assessment'}}};
assert.equal(d.rows.length,1);assert.equal(row.quantity,200);assert.equal(d.excluded.length,1);assert.deepEqual(api.candidates(row,E).map(s=>s.id),[474968]);assert.deepEqual(api.measurements(row,E.S[474968],E),{area:200});assert.throws(()=>api.measurements(row,E.S[474966],E));
const j={designImport:d,areas:[]};assert.equal(api.unresolved(j),1);row.resolution={kind:'mapped',itemId:'i'};j.areas=[{items:[{id:'i',designSource:'p'}]}];assert.equal(api.unresolved(j),0);j.areas[0].items.push({id:'i2',designSource:'p'});assert.equal(api.unresolved(j),1);j.areas[0].items=[];assert.equal(api.unresolved(j),1);row.resolution={kind:'manual',note:'Handled in planting schedule'};assert.equal(api.unresolved(j),0);row.resolution.note='x';assert.equal(api.unresolved(j),1);assert.equal(api.same(d,d),true);assert.equal(api.same(d,{source:{conceptId:'design-a',revision:3}}),false);
for(let patch of [{schema:2},{status:'FINAL'},{lines:[line,line]},{lines:[{...line,quantity:-1}]},{lines:[{...line,unit:'yd³'}]}])assert.throws(()=>api.parse({...packet,...patch}));
const wall=api.parse({...packet,lines:[{...line,objectId:'w',type:'wall',unit:'linear ft',quantity:20,serviceCandidate:{ids:[474977]}}]}).rows[0];assert.deepEqual(api.measurements(wall,{id:474977},{S:{474977:{id:474977,kind:'hours',unit:'linear ft'}}}),{len:20});
const plant=api.parse({...packet,lines:[{...line,objectId:'t',type:'tree',unit:'count',quantity:1}]}).rows[0];assert.equal(api.candidates(plant,E).length,0);
const src=fs.readFileSync(path.join(root,'app.js'),'utf8');assert.ok(src.includes('st.add(j)'));assert.ok(src.includes('design:review'));assert.ok(src.includes('Review imported design measurements before exporting a job file.'));new Function(src);
console.log('Design handoff checks passed');

const generic=[["lawn","Open lawn",440.46621079353264],["bed","Privacy border",182.00590637292385],["patio","Dining patio",191.9894978678846],["path","Garden path",41.51017017311812],["tree","Existing cedar",1]];
const master={"S":{"474937":{"id":474937,"kind":"unit","unit":"sq ft","name":"Fixture sod"},"474943":{"id":474943,"kind":"unit","unit":"yd³","name":"Fixture mulch"},"474963":{"id":474963,"kind":"hours","unit":"sq ft","name":"Fixture gravel"},"474968":{"id":474968,"kind":"unit","unit":"sq ft","name":"Fixture paver"}}};
const sample=api.parse({...packet,lines:generic.map(([type,name,quantity],i)=>({...line,objectId:'generic-'+i,type,name,quantity,unit:type==='tree'?'count':'sq ft',assetId:null,serviceCandidate:null}))});
assert.deepEqual(sample.rows.slice(0,4).map(r=>api.candidates(r,master).map(s=>s.id)),[[474937],[474943],[474968],[474963]]);
assert.equal(api.candidates(sample.rows[4],master).length,0);
for(let r of sample.rows.slice(0,4)){const s=api.candidates(r,master)[0];assert.deepEqual(api.measurements(r,s,master),{area:r.quantity});}
assert.equal(api.candidates(sample.rows[0],{S:{}}).length,0);

const art={schema:1,mode:'after',plan:{kind:'measured-plan',data:'data:image/png;base64,AA==',width:1,height:1},concept:{kind:'ai',data:'data:image/jpeg;base64,AA==',width:2,height:1,caption:'Concept only'}};
const staged=api.parse({...packet,artwork:art}),jArt={designImport:staged,areas:[{id:'area',name:'Design plan',items:[{id:'i',designSource:'p',svc:474968,m:{area:200}}]}]};
assert.equal(staged.artwork.plan.kind,'measured-plan');assert.equal(api.sameRows(d,staged),true);assert.equal(api.approved(jArt),false);
staged.rows[0].resolution={kind:'mapped',itemId:'i'};staged.artReviewed=api.artBasis(jArt);assert.equal(api.approved(jArt),true);
jArt.areas[0].items[0].m.area=210;assert.equal(api.approved(jArt),false);jArt.areas[0].items[0].m.area=200;assert.equal(api.approved(jArt),true);
staged.artwork.concept.caption='Changed';assert.equal(api.approved(jArt),false);
assert.equal(api.sameRows(staged,api.parse({...packet,lines:[{...line,quantity:201}]})),false);
assert.throws(()=>api.parse({...packet,artwork:{...art,plan:{...art.plan,data:'data:image/svg+xml;base64,AA=='}}}));
assert.throws(()=>api.parse({...packet,artwork:{...art,plan:{...art.plan,width:1601}}}));
assert.throws(()=>api.parse({...packet,artwork:{...art,mode:'all'}}));
assert.equal(api.parse(packet).artwork,null);
console.log('Proposal artwork checks passed');

const l=[{code:'01',name:'Patio',material:'',scope:'proposed',quantity:192,unit:'ft²',type:'patio'}];
const keyArt=api.parse({...packet,artwork:{...art,plan:{...art.plan,legend:l}}});
assert.deepEqual(keyArt.artwork.plan.legend,l);
assert.throws(()=>api.parse({...packet,artwork:{...art,plan:{...art.plan,legend:[...l,...l]}}}));
assert.throws(()=>api.parse({...packet,artwork:{...art,plan:{...art.plan,legend:[{...l[0],scope:'remove'}]}}}));
assert.deepEqual(api.comparison({unit:'sq ft',quantity:192,perimeterFt:56},{m:{area:192,len:60}}),{unit:'sq ft',original:192,current:192,adjusted:false,edgeInput:60,planPerimeter:56});
assert.equal(api.comparison({unit:'sq ft',quantity:192},{m:{area:200}}).adjusted,true);
assert.equal(api.comparison({unit:'sq ft',quantity:192},{m:{area:''}}).current,null);
assert.equal(api.comparison({unit:'linear ft',quantity:10},{m:{len:10}}).edgeInput,null);

const OCC=require(path.join(root,'choices.js')),snapshot=require(path.join(root,'data/design-materials.json'));
assert.deepEqual(api.shared,snapshot);
const mids=Object.values(OCC.MATS),fakeMat=Object.fromEntries(mids.map(m=>[m.mid,{}]));
for(const f of snapshot.entries){const id=f.serviceIds[0],s={id,kind:'hours',unit:f.type==='wall'?'linear ft':'sq ft',slots:mids.map(m=>({slot:m.slot}))},E={S:{[id]:s},MAT:fakeMat},row={assetId:f.id,type:f.type,unit:s.unit,candidates:[]};assert.deepEqual(api.finish(row,s,E,OCC).choices,f.choices);assert.equal(api.candidates({...row,type:'tree'},E).length,0)}
const exact=snapshot.entries.find(x=>x.id==='oc-paver-standard-charcoal-herring'),sExact={id:exact.serviceIds[0],kind:'unit',unit:'sq ft',slots:[{slot:'pavers'}]},rExact={assetId:exact.id,type:'patio',unit:'sq ft',candidates:[]};
assert.throws(()=>api.finish(rExact,sExact,{S:{[sExact.id]:sExact},MAT:{}},OCC));
assert.equal(api.finish({assetId:'paver-smooth'},sExact,E,OCC),null);
const inventory=api.masterInventory({version:'test',materials:[{id:'m',name:'Material',unit:'yd³',cat:'base',landed:100}],services:[{id:1,name:'Install',kind:'unit',unit:'sq ft',base:999,slots:[{slot:'base',def:'m',on:true,price:123}]}],map_key:'secret'});
assert.deepEqual(Object.keys(inventory.materials[0]),['id','name','unit','category']);assert.ok(!JSON.stringify(inventory).includes('secret'));assert.ok(!JSON.stringify(inventory).includes('landed'));assert.equal(inventory.services[0].slots[0].defaultMaterialId,'m');

const direct=api.directFinishes['master-sod-rmf-001'];
const sd={id:474937,kind:'hours',unit:'worker-hours',slots:[{slot:'sod',def:'SOD-RMF-001',on:true}]};
const ed={S:{474937:sd},MAT:{'SOD-RMF-001':{id:'SOD-RMF-001',unit:'sq ft'}}};
const dr={assetId:'master-sod-rmf-001',type:'lawn',unit:'sq ft',candidates:[474937]};
assert.deepEqual(api.candidates(dr,ed).map(x=>x.id),[474937]);
assert.equal(api.finish(dr,sd,ed,OCC).defaultMaterialId,'SOD-RMF-001');
assert.equal(api.candidates(dr,{...ed,S:{474937:{...sd,slots:[{slot:'sod',def:'TUR-001',on:true}]}}}).length,0);
assert.equal(api.candidates(dr,{...ed,S:{474937:{...sd,slots:[{slot:'sod',def:'SOD-RMF-001',on:false}]}}}).length,0);
assert.equal(api.candidates({...dr,assetId:'master-tur-001'},ed).length,0);
assert.equal(api.candidates({...dr,type:'patio'},ed).length,0);
assert.throws(()=>api.finish({...dr,assetId:'master-tur-001'},sd,ed,OCC));

const raisedSvc={id:478122,kind:'unit',unit:'count',slots:[['bedBoards','RB-CEDAR-2X6-8',true],['bedPosts','RB-CEDAR-4X4-8',true],['bedHardware','RB-SCREWS',true],['soil','OC-SOI',true],['bedMesh','RB-MESH',false]].map(([slot,def,on])=>({slot,def,on}))};
const raisedE={S:{478122:raisedSvc},MAT:Object.fromEntries(raisedSvc.slots.map(s=>[s.def,{}]))};
for(let [id,b] of Object.entries(api.raisedBeds)){let r={assetId:id,type:'furniture',unit:'count',quantity:1,candidates:[]};assert.equal(api.candidates(r,raisedE)[0].id,478122);assert.deepEqual(api.finish(r,raisedSvc,raisedE,OCC).raised,b);assert.deepEqual(api.measurements(r,raisedSvc,raisedE),{count:1,rows:b.rows})}
const choiceRow={assetId:'master-scr-018',type:'path',unit:'sq ft',quantity:100,candidates:[]},choiceSvc={id:474952,kind:'unit',unit:'yd³',slots:[{slot:'stone',def:'AGG-009',on:true,opts:['AGG-009','SCR-018']}]},choiceE={S:{474952:choiceSvc},MAT:{'AGG-009':{unit:'yd³'},'SCR-018':{unit:'yd³'}}};
assert.equal(api.finish(choiceRow,choiceSvc,choiceE,OCC).slotOverride.mid,'SCR-018');choiceSvc.slots[0].opts=['AGG-009'];assert.equal(api.candidates(choiceRow,choiceE).length,0);choiceSvc.slots[0].opts.push('SCR-018');choiceSvc.slots[0].on=false;assert.equal(api.candidates(choiceRow,choiceE).length,0);

// Irrigation rows are deliberately not auto-mapped or priced even if current Master exposes a service.
const irrigationLine={objectId:'irrigation:bed',name:'Irrigation — Bed',type:'irrigation',unit:'count',quantity:1,serviceCandidate:{ids:[474793,474957],note:'IDC-001 65.6 lin ft; IRR-014 1 each. Verify scope.'},reviewRequired:true};
const ir=api.parse({...packet,lines:[line,irrigationLine]}),irRow=ir.rows[1];
assert.equal(irRow.type,'irrigation');assert.match(irRow.note,/IDC-001/);
assert.equal(api.candidates(irRow,{S:{474957:{id:474957,kind:'unit',unit:'count'}}}).length,0);
assert.throws(()=>api.measurements(irRow,{id:474957},{S:{474957:{id:474957,kind:'unit',unit:'count'}}}));
assert.equal(api.unresolved({designImport:ir,areas:[]}),2);
assert.equal(api.sameRows(ir,api.parse({...packet,lines:[line,{...irrigationLine,serviceCandidate:{...irrigationLine.serviceCandidate,note:'Changed irrigation quantities'}}]})),false);
assert.throws(()=>api.parse({...packet,lines:[{...irrigationLine,quantity:2}]}));

// A chooser failure must not consume the selected file before reading it, and
// a browser with File.text() trouble gets an independent FileReader fallback.
(async()=>{
 const vm=require('node:vm'),start=src.indexOf('async function readDesignFile('),end=src.indexOf('async function validateDesignImages(',start);
 assert.ok(start>=0&&end>start);
 const read=vm.runInNewContext(src.slice(start,end)+'\nreadDesignFile',{FileReader:class{
  readAsText(file){if(file.fallbackError){this.error={name:'NotReadableError'};this.onerror();}else{this.result=file.fallback;this.onload();}}
 }});
 const ok=JSON.stringify(packet);assert.equal((await read({size:ok.length,text:async()=>ok})).source.conceptId,'design-a');
 assert.equal((await read({size:ok.length,text:async()=>{throw {name:'NotReadableError'}},fallback:ok})).source.conceptId,'design-a');
 await assert.rejects(read({size:ok.length,text:async()=>{throw {name:'NotReadableError'}},fallbackError:true}),/Cannot read the selected file \(NotReadableError\)/);
 await assert.rejects(read({size:0,text:async()=>''}),/empty/);
 await assert.rejects(read({size:2,text:async()=>'{'}),/not valid design JSON/);
 await assert.rejects(read({size:6000000}),/exceeds 5 MB/);
 const handler=src.slice(src.indexOf("if (t.id === 'designIn'"),src.indexOf("if (t.id === 'restoreIn'"));
 assert.ok(handler.indexOf('await readDesignFile(file)')<handler.indexOf("t.value=''"));
 assert.ok(handler.includes('Import stopped while'));
 console.log('Design file read, fallback and stage reporting checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});

// Storage failures must not create phantom drafts or claim successful persistence.
(async()=>{
  const vm=require('node:vm'); const messages=[], persisted=[], jobs=[], known=[]; let fail=true, blob;
  const ctx={jobs,DELETED:new Set(),PENDING:new Map(),CUST:null,CAL:null,APP_VERSION:'test',known:j=>known.push(j.id),DB:{put:async(_,j)=>{if(fail)throw Object.assign(new Error('quota'),{name:'QuotaExceededError'});persisted.push(j)},all:async st=>st==='jobs'?persisted:[]},designImportMessage:m=>{ctx.DESIGN_IMPORT_MESSAGE=m;messages.push(m)},toast:m=>messages.push(m),Blob,URL:{createObjectURL:x=>{blob=x;return 'blob:test'},revokeObjectURL:()=>{}},document:{createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}},setTimeout:(fn,ms)=>ms===2000?setTimeout(fn,1):undefined,clearTimeout,console};
  vm.createContext(ctx);vm.runInContext(src.slice(src.indexOf('async function storeNew(j)'),src.indexOf('// deleting: cancel pending writes'))+'\nthis.create=createSavedJob;this.recover=recoveryBackup;',ctx);
  assert.equal(await ctx.create({id:'new'}),false);assert.equal(jobs.length,0);assert.equal(known.length,0);assert.ok(messages[0].includes('No new draft was saved'));
  fail=false;assert.equal(await ctx.create({id:'new'}),true);assert.equal(jobs.length,1);assert.equal(known.length,1);
  ctx.PENDING.set('new',{id:'new',notes:'unsaved'});await ctx.recover();const out=JSON.parse(await blob.text());assert.equal(out.recovery,true);assert.equal(out.jobs.length,2);assert.ok(out.jobs.some(j=>j.notes==='unsaved'));assert.equal(out.partial,false);
  ctx.DB.all=()=>new Promise(()=>{});await ctx.recover();
  const partial=JSON.parse(await blob.text());assert.equal(partial.partial,true);assert.ok(partial.jobs.some(j=>j.notes==='unsaved'));
  console.log('Storage failure, bounded partial recovery and emergency recovery checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});

// Additional work may already be included elsewhere. Keep it visible and
// unpriced until it has an explicit disposition, even on a scope-only import.
(()=>{
 const vm=require('node:vm');
 const extra={id:'scope:edge',kind:'edge-removal',label:'Old edging',qty:40,unit:'linear ft',basis:'measured',
   source:'Field tape',control:0,wasteLoads:[40,75],reviewRequired:true};
 const read=(list,lines=[])=>api.parse({...packet,lines,additionalScope:list});
 const mixed=read([{...extra,amount:111,candidates:[474968],resolution:{kind:'manual',note:'Already priced'}}],[line]);
 assert.deepEqual(mixed.rows[0],api.parse(packet).rows[0]);
 const r=mixed.rows[1];
 assert.deepEqual([r.name,r.quantity,r.unit,r.type,r.resolution],['Old edging',40,'linear ft','additional',null]);
 assert.deepEqual(r.scope.wasteLoads,[40,75]);assert.match(r.note,/40 \/ 75 kg/);assert.equal('amount' in r,false);
 assert.deepEqual(api.candidates(r,E),[]);assert.throws(()=>api.measurements(r,E.S[474968],E));
 const j={designImport:read([extra]),areas:[]},row=j.designImport.rows[0];
 assert.equal(api.unresolved(j),1);
 row.resolution={kind:'mapped',itemId:'m'};j.areas=[{items:[{id:'m',designSource:row.id}]}];
 assert.equal(api.unresolved(j),1);
 row.resolution={kind:'manual',note:'Included in the site preparation allowance'};
 assert.equal(api.unresolved(j),1);j.areas=[];assert.equal(api.unresolved(j),0);
 assert.equal(api.sameRows(j.designImport,read([extra])),true);
 const basis=api.artBasis(j);
 for(const change of [{source:'Updated tape'},{qty:50},{basis:'provisional'},{wasteLoads:[115]},{wasteLoads:undefined,control:1}]){
    const update=read([{...extra,...change}]);update.rows[0].resolution=row.resolution;
    assert.equal(api.sameRows(j.designImport,update),false);
    assert.notEqual(api.artBasis({...j,designImport:update}),basis);
 }
 const all={'mulch-topup':'sq ft','soil-volume':'yd³','mulch-volume':'yd³','edge-removal':'linear ft','poly-extra':'linear ft','drip-extra':'linear ft',cleanup:'sq ft','tree-move':'each','required-review':'each'};
 const rows=Object.entries(all).map(([kind,unit])=>({...extra,kind,id:'scope:'+kind,unit,control:kind==='mulch-topup'?2:null,wasteLoads:undefined,qty:unit==='each'?2:1.625,basis:'provisional'}));
 const missing={...extra,qty:null,basis:'unresolved',control:null,wasteLoads:undefined};
 const staged=read([...rows,missing]);
 assert.equal(staged.rows.length,10);assert.equal(staged.rows.at(-1).quantity,null);
 rows.forEach((v,i)=>{const r=staged.rows[i];assert.equal(r.quantity,v.qty);assert.equal(r.unit,v.unit);assert.deepEqual(api.candidates(r,E),[])});
 staged.issues=['Additional work 1 · Old edging','Additional work 2 · Original • Site review warning'];
 const html=vm.runInNewContext(src.slice(src.indexOf('function designImportCard()'),src.indexOf('function logiCard(t)'))+';designImportCard()',
   {job:{designImport:staged,areas:[]},OCDesignImport:api,E,designArtReview:()=>'',num:String,esc:String});
 assert.match(html,/Quantity unresolved \(linear ft\)/);assert.match(html,/2 in deep/);assert.match(html,/1.625 yd³/);
 assert.match(html,/10 unresolved/);assert.match(html,/class="flag">Additional work 2 · Original • Site review warning/);
 assert.doesNotMatch(html,/Add measured draft item/);
 for(const change of [{unit:'sq ft'},{id:'wrong'},{qty:0},{qty:null},{qty:Infinity},{qty:1e7+1},{source:''},{basis:'guess'},
   {reviewRequired:false},{control:2},{control:1},{wasteLoads:[-1]},{wasteLoads:[]},{wasteLoads:[0.5]},{wasteLoads:Array(21).fill(1)},
   {kind:'tree-move',unit:'each',qty:1.1,control:null,wasteLoads:undefined},{kind:'constructor'}]){
   assert.throws(()=>read([{...extra,...change}]));
 }
 assert.throws(()=>read([extra,extra]));assert.throws(()=>read([extra],[{...line,objectId:extra.id}]));
 assert.throws(()=>read([]));assert.throws(()=>read({length:1}));assert.throws(()=>read(null,[line]));
 const extras=Array.from({length:100},(_,i)=>({...extra,id:'scope:'+i}));
 const lines=Array.from({length:400},(_,i)=>({...line,objectId:'p'+i}));
 assert.equal(read(extras,lines).rows.length,500);
 assert.throws(()=>read([...extras,extra]));assert.throws(()=>read(extras,[...lines,line]));
 console.log('Additional work transfer, review, compatibility and validation checks passed');
})();

// A soil-only service cannot supply an exact bark finish.
(()=>{
 const svc=(id,slot,on)=>({id,unit:'yd³',kind:'unit',slots:[{slot,on}]});
 const book={S:{474941:svc(474941,'soil',true),474943:svc(474943,'mulch',true),474938:svc(474938,'mulch',false)}};
 for(const assetId of ['bark-dark','oc-mulch-finedark','oc-mulch-medium']){
  const r={type:'bed',assetId,unit:'sq ft',quantity:100};
  assert.deepEqual(api.candidates(r,book).map(x=>x.id),[474943]);
  assert.throws(()=>api.measurements(r,book.S[474941],book));
 }
 console.log('Exact bark finish compatibility checks passed');
})();

// Re-exporting an older Studio revision with new structured scope must
// distinguish a conflict from a retry. Neither may overwrite the draft.
(async()=>{
 const vm=require('node:vm'),records=[];
 const open=async()=>({transaction(){
   const t={objectStore:()=>({add:j=>records.push(j),getAll:()=>{
      const request={result:records};
      queueMicrotask(()=>{request.onsuccess();t.oncomplete()});return request;
   }})};
   return t;
 }});
 const importer=vm.runInNewContext('({'+src.slice(src.indexOf('importDesignJob: async j'),src.indexOf('putMany: (st, vs)'))+'}).importDesignJob',{open,OCDesignImport:api});
 const original={id:'existing',designImport:api.parse(packet)};
 assert.equal((await importer(original)).created,true);
 assert.equal((await importer({id:'retry',designImport:api.parse(packet)})).different,false);
 const extra={id:'scope:south',kind:'cleanup',label:'South',qty:2150,unit:'sq ft',basis:'measured',source:'Site visit',control:null,reviewRequired:true};
 const conflict=await importer({id:'changed',designImport:api.parse({...packet,additionalScope:[extra]})});
 assert.equal(conflict.created,false);assert.equal(conflict.different,true);assert.equal(conflict.id,'existing');
 assert.equal(records.length,1);assert.equal(records[0].designImport.rows.length,1);
 console.log('Duplicate revision and changed scope checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
