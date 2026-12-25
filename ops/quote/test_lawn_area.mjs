// node ops/quote/test_lawn_area.mjs — offline GIS geometry, data minimization and handler checks
import assert from 'node:assert/strict';
import {scanArea, onRequest} from '../../functions/api/lawn-area.js';
const address = '123 Example St., Parksville, BC';
const feature = pts => ({geometry:{rings:[[...pts,pts[0]].map(([x,y])=>[403000+x,5463000+y])]}});
const rect = (x,y,w,h)=>feature([[x,y],[x+w,y],[x+w,y+h],[x,y+h]]);
const lot = {...rect(0,0,20,35),attributes:{HOUSE:123, STREET:'EXAMPLE STREET',UNIT:''}};
const home = rect(2,10,10,12), shed = rect(14,20,2,3);
let calls = 0;
function service(lots,buildings,meta={}) {
  return async (path, options) => {
    assert.equal(options.redirect, "manual");
    calls++;
    const url=new URL(path), query=url.searchParams;
    assert.equal(url.hostname,'services7.arcgis.com');
    assert.equal(query.get('outSR'),'26910');
    assert.ok(!/example/i.test(path));
    const parcel = url.pathname.endsWith('/60/query');
    assert.equal(query.get('where'),parcel?'HOUSE = 123':'1=1');
    assert.equal(query.get('outFields'),parcel?'HOUSE,STREET,UNIT':'OBJECTID');
    if (!parcel) assert.equal(query.get('geometryType'),'esriGeometryEnvelope');
    return Response.json({features:parcel?lots:buildings,spatialReference:{wkid:26910},...meta});
  };
}
const result = await scanArea(address,service([lot],[home,shed,rect(24,22,3,3)]));
assert.equal(result.open, Math.round((700-120-6)/0.09290304));
assert.equal(result.plan.length,3);
assert.ok(result.plan.flat(2).every(n=>Number.isInteger(n)&&n>=0&&n<=200));
assert.deepEqual(Object.keys(result).sort(),['open','plan']);
assert.equal(calls,2);
const east={...lot,attributes:{HOUSE:123,STREET:'Example Street East'}};
await scanArea('123 Example St E',service([lot,east],[home]));
for(const bad of ['Unit 1 - 123 Example St', '123-456 Example St', '1234', '', null, '1 '+ 'a'.repeat(111)])
  await assert.rejects(scanArea(bad,service([lot],[home])),{status:400});
assert.equal(calls,4);
const complex=structuredClone(lot);
complex.geometry.rings.push(shed.geometry.rings[0]);
const concave={...feature([[0,0],[20,0],[20,35],[8,35],[8,11],[6,11],[6,35],[0,35]]),attributes:lot.attributes};
for(const lots of [[], [lot,lot], [east], [complex], [concave], [{...lot,attributes:{...lot.attributes,UNIT:'B'}}]])
  await assert.rejects(scanArea(address,service(lots,[home])),{status:422});
for(const houses of [[],[shed],[rect(-2,4,10,10)],[home,rect(4,12,1,2)],[home,rect(9,15,7,8)],[home,rect(0,0,4,4)],[feature([[2,2],[12,12],[12,2],[2,12]])]])
  await assert.rejects(scanArea(address,service([lot],houses)),{status:422});
for(const meta of [{exceededTransferLimit:true},{spatialReference:{wkid:4326}},{error:{}}])
  await assert.rejects(scanArea(address, service([lot],[home],meta)),{status:503});
const origin='https://oc.test',headers={'content-type':'application/json',origin};
async function call(opts) {
  const res=await onRequest({request:new Request(origin+'/api/lawn-area',{method:'POST',headers,body:JSON.stringify({address}),...opts})});
  assert.match(res.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await res.json(),{});
  return res.status;
}
assert.equal(await call({method:'GET',body:null}),405);
assert.equal(await call({headers:{...headers,origin:'https://other.test'}}),403);
assert.equal(await call({headers:{origin,'content-type':'text/plain'}}),415);
assert.equal(await call({body:' '.repeat(700)}),400);
assert.equal(await call({body:'{'}),400);
assert.equal(await call({body:JSON.stringify({address,phone:'no'})}),400);
console.log('Parksville lookup, coverage, geometry, privacy & fallback checks passed');
