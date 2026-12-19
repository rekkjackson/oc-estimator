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
