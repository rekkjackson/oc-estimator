import assert from 'node:assert/strict';
import {capturePriceContext} from '../../functions/_master-capture.mjs';
const baseline=Object.freeze({built:'2026-12-16',offerings:[]}),active=Object.freeze({built:'2026-12-16-R1',offerings:[]});
let reads=0,checks=0;
const live=async()=>{reads++;return active};
const outage=async()=>{reads++;throw Error('simulated D1 failure')};
for(const [kind,withdrawal,read,expected,unavailable,count] of [
 ['commercial',false,outage,baseline,false,0],
 ['partial',true,outage,baseline,false,0],
 ['quote',false,live,active,false,1],
 ['partial',false,live,active,false,1],
 ['visit',false,live,active,false,1],
 ['quote',false,outage,baseline,true,1],
 ['partial',false,outage,baseline,true,1],
 ['visit',false,outage,baseline,true,1],
 ['quote',false,async()=>{reads++;return null},baseline,true,1],
 ['quote',false,async()=>{reads++;return {built:'x'}},baseline,true,1]
]){reads=0;const ctx=await capturePriceContext(kind,withdrawal,read,baseline);
 assert.equal(ctx.prices,expected);assert.equal(ctx.priceUnavailable,unavailable);assert.equal(reads,count);checks++;}
console.log(checks+'/'+checks+' isolated Master capture-context cases passed');
