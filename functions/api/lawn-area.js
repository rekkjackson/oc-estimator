// Read-only City of Parksville GIS. No lead, contact, payment or business API access.
// Projected metres (NAD83 / UTM 10N). Results are estimates of OPEN land, never turf.
const ROOT = 'https://services7.arcgis.com/6Ys1qjTn2qXd9VRQ/ArcGIS/rest/services/';
const PARCEL = 'Parksville_Parcels/FeatureServer/60', BUILDING = 'Parksville_BLD_Footprint/FeatureServer/0';
const EPSG = 26910, SQFT = 1 / (0.3048 ** 2);
const fail = (status, reason='geometry') => { throw Object.assign(new Error('Area unavailable'), { status, reason }); };
const aliases = { ST:'STREET', RD:'ROAD', AVE:'AVENUE', AV:'AVENUE', DR:'DRIVE', CT:'COURT', PL:'PLACE', BLVD:'BOULEVARD',
  LN:'LANE', CRES:'CRESCENT', CR:'CRESCENT', HWY:'HIGHWAY', TER:'TERRACE', CRT:'COURT', CIR:'CIRCLE', PKWY:'PARKWAY' };
const directions = { W:'WEST', E:'EAST', N:'NORTH', S:'SOUTH' };
function street(raw) {
  const words = String(raw || '').trim().toUpperCase().replace(/\./g, '').split(/\s+/);
  const last = words.length - 1;
  if (directions[words[last]]) words[last] = directions[words[last]];
  const i = last - Number(Object.values(directions).includes(words[last]));
  if (i > 0 && aliases[words[i]]) words[i] = aliases[words[i]];
  return words.join(' ');
}
async function boundedJSON(source, cap, code) {
  if (+source.headers.get('content-length') > cap) fail(code);
  const reader = source.body?.getReader();
  if (!reader) fail(code);
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    cap -= value.length;
    if (cap < 0) { await reader.cancel(); fail(code); }
    text += decoder.decode(value, {stream:true});
  }
  try { return JSON.parse(text + decoder.decode()); } catch { fail(code); }
}
async function query(layer, params, fetcher, signal) {
  const args = new URLSearchParams({ f:'json', returnGeometry:'true', outSR:EPSG, resultRecordCount:80, ...params });
  // Workers with older compatibility dates support manual redirects. Reject any non-2xx response.
  const url = new URL(ROOT + layer + '/query');
  url.search = args.toString();
  let response;
  try {
    response = await fetcher(url.toString(), {headers:{Accept:'application/json'},redirect:'manual',signal});
  } catch {
    fail(503,signal.aborted ? 'timeout' : 'fetch');
  }
  if (!response.ok) fail(503,'upstream-'+response.status);
  const data = await boundedJSON(response, 1048576, 503).catch(()=>fail(503,'payload'));
  if (data?.error) fail(503,'provider-'+Number(data.error.code || 0));
  if (!Array.isArray(data?.features)) fail(503,'data');
  if (data.exceededTransferLimit || data.features.length >= 80) fail(503,'capacity');
  if (data.features.length && (data.spatialReference?.latestWkid ?? data.spatialReference?.wkid) !== EPSG) fail(503,'projection');
  return data.features;
}
function cross(a, b, c) {
  return (b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1]);
}
function intersects(a,b,c,d) {
  for (const i of [0,1]) if (Math.max(a[i],b[i]) < Math.min(c[i],d[i]) || Math.max(c[i],d[i]) < Math.min(a[i],b[i])) return false;
  return cross(a,b,c)*cross(a,b,d) <= 0 && cross(c,d,a)*cross(c,d,b) <= 0;
}
function polygon(feature) {
  const rings = feature?.geometry?.rings, p = rings?.[0];
  if (rings?.length !== 1 || !Array.isArray(p) || p.length < 4 || p.length > 180) fail(422);
  for (const pt of p) {
    if (!Array.isArray(pt) || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1]) ||
      pt[0] < 395000 || pt[0] > 420000 || pt[1] < 5450000 || pt[1] > 5480000) fail(422);
  }
  const n = p.length-1;
  if (p[0][0] !== p[n][0] || p[0][1] !== p[n][1]) fail(422);
  // Reject self-intersections, repeated vertices, holes and multipart geometry.
  for (let i=0; i<n; i++) {
    if (p[i][0] === p[i+1][0] && p[i][1] === p[i+1][1]) fail(422);
    for (let j=i+2; j<n; j++) if ((i || j !== n-1) && intersects(p[i],p[i+1],p[j],p[j+1])) fail(422);
  }
  return p;
}
function area(p) {
  let sum = 0;
  for (let i=1; i<p.length-1; i++) sum += cross(p[0],p[i],p[i+1]);
  return Math.abs(sum)/2;
}
function inside([x,y], p) {
  let hit = false;
  for (let i=1; i<p.length; i++) {
    const a=p[i-1], b=p[i];
    if ((a[1]>y) !== (b[1]>y) && x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]) hit = !hit;
  }
  return hit;
}
function checkSeparate(a,b) {
  for (let i=1; i<a.length; i++) for (let j=1; j<b.length; j++)
    if (intersects(a[i-1],a[i],b[j-1],b[j])) fail(422);
}
export async function scanArea(address, fetcher=fetch, progress=()=>{}) {
  if (typeof address !== 'string' || address.length > 100) fail(400);
  const raw = address.trim().replace(/,\s*Parksville(?:,?\s+BC)?$/i,'');
  const match = /^([1-9]\d{0,5})\s+([a-z][a-z0-9 .'-]{1,55})$/i.exec(raw);
  if (!match) fail(400);
  // Send only a numeric house number. Compare street names locally, no fuzzy address matches.
  progress('timer');
  const signal = AbortSignal.timeout(8000);
  progress('parcels');
  const parcels = await query(PARCEL, {where:'HOUSE = '+match[1], outFields:'HOUSE,STREET,UNIT'}, fetcher, signal);
  progress('match');
  const exact = parcels.filter(f => +f.attributes?.HOUSE === Number(match[1]) && street(f.attributes.STREET) === street(match[2]));
  if (exact.length !== 1 || String(exact[0].attributes.UNIT ?? '').trim()) fail(422);
  progress('parcel-outline');
  const lot = polygon(exact[0]), total = area(lot);
  const xs=lot.map(p=>p[0]), ys=lot.map(p=>p[1]);
  const xmin=Math.min(...xs), xmax=Math.max(...xs), ymin=Math.min(...ys), ymax=Math.max(...ys);
  if (total < 80 || total * SQFT > 100000 || xmax-xmin>250 || ymax-ymin>250) fail(422);
  progress('buildings');
  const features = await query(BUILDING, { where:'1=1', geometry:[xmin,ymin,xmax,ymax].join(','),
    geometryType:'esriGeometryEnvelope', inSR:EPSG, spatialRel:'esriSpatialRelIntersects', outFields:'OBJECTID' }, fetcher, signal);
  progress('footprints');
  if (!features.length || features.length > 20) fail(422);
  progress('outline');
  const buildings = [];
  let covered = 0;
  for (const f of features) {
    const p = polygon(f);
    checkSeparate(p,lot);
    if (inside(lot[0],p)) fail(422);
    if (!inside(p[0],lot)) continue; // neighbour entirely outside a rotated or concave lot
    for (const other of buildings) {
      checkSeparate(p,other);
      if (inside(p[0],other) || inside(other[0],p)) fail(422);
    }
    const m2 = area(p);
    if (m2 < 1) fail(422);
    covered += m2;
    buildings.push(p);
  }
  progress('coverage');
  if (!buildings.some(p=>area(p)>=25) || buildings.length > 8 || total-covered < 20) fail(422);
  // Only relative drawing coordinates leave this endpoint. Keep the plan to scale, north up.
  const scale = 180 / Math.max(xmax-xmin, ymax-ymin);
  const plan = p => p.slice(0,-1).map(([x,y])=>[Math.round(100+(x-(xmin+xmax)/2)*scale),Math.round(100-(y-(ymin+ymax)/2)*scale)]);
  return {open:Math.round((total-covered)*SQFT), plan:[lot,...buildings].map(plan)};
}
async function limited(request) {
  const cache = globalThis.caches?.default, ip = request.headers.get('cf-connecting-ip');
  if (!cache || !ip) return false;
  const slot = Math.floor(Date.now()/600000);
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(slot+'|yard|'+ip));
  const key = new URL('/.limits/yard/'+Array.from(new Uint8Array(digest)).join('-'),request.url).href;
  const hit = await cache.match(key), n = hit ? Number(await hit.text()) : 0;
  if (n >= 12) return true;
  await cache.put(key,new Response(String(n+1),{headers:{'Cache-Control':'max-age=600'}}));
  return false;
}
export async function onRequest({request}) {
  const reply = (status,data={}) => Response.json(data,{status,headers:{
    'Cache-Control':'private, no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'
  }});
  if (request.method !== 'POST') return reply(405);
  if (new URL(request.url).origin !== request.headers.get('origin')) return reply(403);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415);
  let stage = 'input';
  try {
    const data = await boundedJSON(request,512,400);
    if (typeof data?.address !== 'string' || Object.keys(data).length !== 1) return reply(400);
    stage = 'limit';
    if (await limited(request)) return reply(429);
    return reply(200,await scanArea(data.address,(url,opts)=>fetch(url,opts),step=>{stage=step;}));
  } catch (e) {
    const status = [400,422].includes(e?.status) ? e.status : 503;
    const reason = e?.reason || (e instanceof TypeError ? 'network' : 'unavailable');
    return reply(status, new URL(request.url).hostname.endsWith('.oc-quote.pages.dev') ? {stage,reason} : {});
  }
}
