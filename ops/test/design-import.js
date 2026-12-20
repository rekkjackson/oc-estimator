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
