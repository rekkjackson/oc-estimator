/* Local-only Design Studio measurement staging. No pricing or network calls. */
(function(root){'use strict';const api=(function designImport(){
 const types={patio:'sq ft',path:'sq ft',lawn:'sq ft',bed:'sq ft',wall:'linear ft',tree:'count',shrub:'count',grass:'count',perennial:'count',furniture:'count',irrigation:'count'};
 const text=(v,max)=>typeof v==='string'?v.slice(0,max):'',num=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
 function legend(v){if(v===undefined)return [];if(!Array.isArray(v)||v.length>40)throw Error('Invalid plan legend.');let seen=new Set();return v.map(r=>{if(!r||typeof r.code!=='string'||(r.code!==''&&!/^\d{2}$/.test(r.code))||(r.code&&seen.has(r.code))||typeof r.name!=='string'||!r.name.trim()||r.name.length>150||!['proposed','existing','unclassified'].includes(r.scope)||!['ft²','m²','linear ft','m','count'].includes(r.unit)||!num(r.quantity,0,100000000)||(!['house',...Object.keys(types)].includes(r.type)||r.type==='irrigation'))throw Error('Invalid plan legend entry.');if(r.code)seen.add(r.code);return {code:r.code,name:r.name,material:text(r.material,120),scope:r.scope,quantity:r.quantity,unit:r.unit,type:r.type}})}
 function artwork(a){if(a===undefined||a===null)return null;if(!a||a.schema!==1||a.mode!=='after'||(!a.plan&&!a.concept))throw Error('Invalid proposal artwork.');const clean=(r,kinds)=>{if(!r||!kinds.includes(r.kind)||typeof r.data!=='string'||r.data.length>1800000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(r.data)||!Number.isInteger(r.width)||!Number.isInteger(r.height)||r.width<1||r.height<1||r.width>1600||r.height>1600)throw Error('Invalid or oversized proposal image.');return {kind:r.kind,data:r.data,width:r.width,height:r.height,caption:text(r.caption,160),...(r.kind==='measured-plan'&&r.legend!==undefined?{legend:legend(r.legend)}:{})}};return {schema:1,mode:'after',plan:a.plan?clean(a.plan,['measured-plan']):null,concept:a.concept?clean(a.concept,['ai','artist']):null}}
 function hash(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(16).padStart(8,'0')}
 function sameRows(a,b){if(!same(a,b)||!Array.isArray(a.rows)||!Array.isArray(b.rows)||a.rows.length!==b.rows.length)return false;const sig=x=>JSON.stringify(x.rows.map(r=>[r.id,r.name,r.type,r.unit,r.quantity,r.assetId,r.perimeterFt,r.depthIn,r.paletteId,r.type==='additional'?r.scope:r.type==='irrigation'?r.note:null]).sort((a,b)=>a[0].localeCompare(b[0])));return sig(a)===sig(b)}
 function artBasis(j){return hash(JSON.stringify([j.designImport?.source,j.designImport?.rows?.map(r=>r.type==='additional'?[r.id,r.resolution,r.name,r.quantity,r.unit,r.scope]:[r.id,r.resolution]),j.areas?.map(a=>[a.id,a.name,a.items.map(i=>[i.id,i.designSource,i.kind,i.svc,i.fam,i.m,i.pick,i.qa,i.sel,i.cfg,i.plants,i.q,i.lv,i.finish,i.extra,i.mode,i.tm,i.sep])]),j.designImport?.artwork?.plan?hash(JSON.stringify(j.designImport.artwork.plan)):null,j.designImport?.artwork?.concept?hash(JSON.stringify(j.designImport.artwork.concept)):null]))}
 function approved(j){let d=j?.designImport;if(!d?.artwork||unresolved(j)||typeof d.artReviewed!=='string')return false;try{artwork(d.artwork);return d.artReviewed===artBasis(j)}catch{return false}}
 // Additional work supplied by Studio is a separate manual review. It is
 // neither drawing geometry nor a priced service, even if the units match.
 const extraUnits={'mulch-topup':'sq ft','soil-volume':'yd³','mulch-volume':'yd³','edge-removal':'linear ft','poly-extra':'linear ft','drip-extra':'linear ft',cleanup:'sq ft','tree-move':'each','required-review':'each'};
 function additionalRow(a,seen){
  const bad=()=>{throw Error('Check the additional work in Design Studio and export again.')};
  if(!a||typeof a.id!=='string'||!/^scope:[a-zA-Z0-9_-]{1,90}$/.test(a.id)||seen.has(a.id)||
     typeof a.kind!=='string'||!Object.hasOwn(extraUnits,a.kind)||extraUnits[a.kind]!==a.unit||a.reviewRequired!==true||
     typeof a.label!=='string'||!a.label.trim()||a.label.length>120||typeof a.source!=='string'||!a.source.trim()||a.source.length>300||
     !['unresolved','measured','provisional'].includes(a.basis))bad();
  const {id,kind,label,qty,unit,basis,source,control,wasteLoads}=a;
  if(qty===null?basis==='measured':(!num(qty,0,1e7)||qty<=0||(unit==='each'&&!Number.isSafeInteger(qty))))bad();
  const edge=kind==='edge-removal',mulch=kind==='mulch-topup';
  if(control!==null&&!(edge?[0,1].includes(control):mulch&&num(control,.001,12)))bad();
  if(wasteLoads!==undefined&&(!edge||control!==0||qty===null||basis==='unresolved'||
     !Array.isArray(wasteLoads)||!wasteLoads.length||wasteLoads.length>20||
     wasteLoads.some(n=>!Number.isSafeInteger(n)||n<1||n>1e5)))bad();
  seen.add(id);
  const details=[kind.replaceAll('-',' '),basis];
  if(mulch)details.push(control===null?'depth unresolved':control+' in deep');
  if(edge){
   details.push(control===null?'disposal unresolved':control===1?'retain onsite':'haul offsite');
   if(control===0)details.push(wasteLoads?'loads '+wasteLoads.join(' / ')+' kg':'load weights unresolved');
  }
  details.push('Source '+source);
  return {id,type:'additional',name:label,quantity:qty,unit,note:details.join(' · '),candidates:[],resolution:null,
   scope:{kind,basis,source,control,...(wasteLoads?{wasteLoads:[...wasteLoads]}:{})}};
 }
 function parse(p){
  if(!p||p.format!=='oc-design-estimate-handoff'||p.schema!==1||p.status!=='DRAFT_REVIEW_ONLY'||!p.source||typeof p.source.conceptId!=='string'||!p.source.conceptId||p.source.conceptId.length>160||!Number.isSafeInteger(p.source.revision)||p.source.revision<0||!Array.isArray(p.lines)||p.lines.length>500||(!p.lines.length&&!p.additionalScope?.length))throw Error('Choose a Design Studio draft handoff JSON with 1–500 review items.');
  let seen=new Set(),rows=p.lines.map(l=>{
   if(!l||typeof l.objectId!=='string'||!l.objectId||l.objectId.length>160||seen.has(l.objectId)||!Object.hasOwn(types,l.type)||l.unit!==types[l.type]||!num(l.quantity,0.000001,100000000)||(l.unit==='count'&&l.quantity!==1)||typeof l.name!=='string'||!l.name.trim()||l.name.length>150||l.reviewRequired!==true)throw Error('Invalid or duplicate proposed design measurement.');
   seen.add(l.objectId);
   let candidate=l.serviceCandidate,ids=candidate?.ids||[];if(!Array.isArray(ids)||ids.length>20||ids.some(x=>!Number.isSafeInteger(x)||x<=0))throw Error('Invalid service candidates.');
   let optional=(v,max)=>v==null?null:num(v,0,max)?v:(()=>{throw Error('Invalid design dimension.');})();
   return {id:l.objectId,name:l.name,type:l.type,unit:l.unit,quantity:l.quantity,perimeterFt:optional(l.perimeterFt,10000000),depthIn:optional(l.designDepthIn,1000),volumeYd3:optional(l.inPlaceVolumeYd3,100000000),assetId:text(l.assetId,80),materialId:text(l.materialId,120),paletteId:text(l.plantPaletteId,80),candidates:[...new Set(ids)],note:text(candidate?.note,350),resolution:null};
  });
  if(p.additionalScope!==undefined){
   if(!Array.isArray(p.additionalScope)||p.additionalScope.length>100||rows.length+p.additionalScope.length>500)throw Error('Split the additional work into smaller handoffs.');
   for(const extra of p.additionalScope)rows.push(additionalRow(extra,seen));
  }
  return {schema:1,artwork:artwork(p.artwork),source:{conceptId:p.source.conceptId,revision:p.source.revision,name:text(p.source.name,100),estimatorCommit:text(p.source.estimatorCommit,80),paletteVersion:text(p.source.paletteVersion,80)},rows,issues:(Array.isArray(p.issues)?p.issues:[]).slice(0,30).map(s=>text(s,400)).filter(Boolean),excluded:(Array.isArray(p.excluded)?p.excluded:[]).slice(0,500).map(x=>({name:text(x?.name,150),status:text(x?.status,30)})),importedAt:new Date().toISOString()}
 }
 // Generic geometry is not a confirmed material choice. Resolve known service references against the unlocked Master.
 const shared={
  "schema": 1,
  "source": "383524b4f20b119a02cf58e3da34333acb8b58a3",
  "entries": [
    {
      "id": "oc-paver-standard-charcoal-running",
      "name": "Classic Standard (smooth) · Charcoal · Running bond",
      "type": "patio",
      "style": "paver",
      "color": "#3d3f41",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "standard",
        "tone": "charcoal",
        "pattern": "running"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "running"
    },
    {
      "id": "oc-paver-standard-charcoal-herring",
      "name": "Classic Standard (smooth) · Charcoal · Herringbone",
      "type": "patio",
      "style": "paver",
      "color": "#3d3f41",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "standard",
        "tone": "charcoal",
        "pattern": "herring"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "herring"
    },
    {
      "id": "oc-paver-standard-natural-running",
      "name": "Classic Standard (smooth) · Natural · Running bond",
      "type": "patio",
      "style": "paver",
      "color": "#b49e82",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "standard",
        "tone": "natural",
        "pattern": "running"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "running"
    },
    {
      "id": "oc-paver-standard-natural-herring",
      "name": "Classic Standard (smooth) · Natural · Herringbone",
      "type": "patio",
      "style": "paver",
      "color": "#b49e82",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "standard",
        "tone": "natural",
        "pattern": "herring"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "herring"
    },
    {
      "id": "oc-paver-standard-shadedgrey-running",
      "name": "Classic Standard (smooth) · Shaded Grey · Running bond",
      "type": "patio",
      "style": "paver",
      "color": "#8d8b85",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "standard",
        "tone": "shadedgrey",
        "pattern": "running"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "running"
    },
    {
      "id": "oc-paver-standard-shadedgrey-herring",
      "name": "Classic Standard (smooth) · Shaded Grey · Herringbone",
      "type": "patio",
      "style": "paver",
      "color": "#8d8b85",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "standard",
        "tone": "shadedgrey",
        "pattern": "herring"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "herring"
    },
    {
      "id": "oc-paver-rough-charcoal-running",
      "name": "Old Country Stone (tumbled, costs more) · Charcoal · Running bond",
      "type": "patio",
      "style": "tumbled",
      "color": "#3d3f41",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "rough",
        "tone": "charcoal",
        "pattern": "running"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "running"
    },
    {
      "id": "oc-paver-rough-charcoal-herring",
      "name": "Old Country Stone (tumbled, costs more) · Charcoal · Herringbone",
      "type": "patio",
      "style": "tumbled",
      "color": "#3d3f41",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "rough",
        "tone": "charcoal",
        "pattern": "herring"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "herring"
    },
    {
      "id": "oc-paver-rough-natural-running",
      "name": "Old Country Stone (tumbled, costs more) · Natural · Running bond",
      "type": "patio",
      "style": "tumbled",
      "color": "#b49e82",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "rough",
        "tone": "natural",
        "pattern": "running"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "running"
    },
    {
      "id": "oc-paver-rough-natural-herring",
      "name": "Old Country Stone (tumbled, costs more) · Natural · Herringbone",
      "type": "patio",
      "style": "tumbled",
      "color": "#b49e82",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "rough",
        "tone": "natural",
        "pattern": "herring"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "herring"
    },
    {
      "id": "oc-paver-rough-shadedgrey-running",
      "name": "Old Country Stone (tumbled, costs more) · Shaded Grey · Running bond",
      "type": "patio",
      "style": "tumbled",
      "color": "#8d8b85",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "rough",
        "tone": "shadedgrey",
        "pattern": "running"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "running"
    },
    {
      "id": "oc-paver-rough-shadedgrey-herring",
      "name": "Old Country Stone (tumbled, costs more) · Shaded Grey · Herringbone",
      "type": "patio",
      "style": "tumbled",
      "color": "#8d8b85",
      "tier": "Signature",
      "depth": 152,
      "set": "pavers",
      "choices": {
        "style": "rough",
        "tone": "shadedgrey",
        "pattern": "herring"
      },
      "serviceIds": [
        474966,
        474968,
        474973,
        474974
      ],
      "pattern": "herring"
    },
    {
      "id": "oc-slab-utility-grid",
      "name": "Grey utility slab · Grid",
      "type": "patio",
      "style": "slab",
      "color": "#bfc1b9",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "utility",
        "pattern": "grid"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "grid"
    },
    {
      "id": "oc-slab-utility-offset",
      "name": "Grey utility slab · Offset",
      "type": "patio",
      "style": "slab",
      "color": "#bfc1b9",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "utility",
        "pattern": "offset"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "offset"
    },
    {
      "id": "oc-slab-smooth-grey-grid",
      "name": "Traditional smooth slab · Natural grey · Grid",
      "type": "patio",
      "style": "slab",
      "color": "#a3a39d",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "smooth",
        "pattern": "grid",
        "tone": "grey"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "grid"
    },
    {
      "id": "oc-slab-smooth-grey-offset",
      "name": "Traditional smooth slab · Natural grey · Offset",
      "type": "patio",
      "style": "slab",
      "color": "#a3a39d",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "smooth",
        "pattern": "offset",
        "tone": "grey"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "offset"
    },
    {
      "id": "oc-slab-smooth-charcoal-grid",
      "name": "Traditional smooth slab · Charcoal · Grid",
      "type": "patio",
      "style": "slab",
      "color": "#4a4c4e",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "smooth",
        "pattern": "grid",
        "tone": "charcoal"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "grid"
    },
    {
      "id": "oc-slab-smooth-charcoal-offset",
      "name": "Traditional smooth slab · Charcoal · Offset",
      "type": "patio",
      "style": "slab",
      "color": "#4a4c4e",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "smooth",
        "pattern": "offset",
        "tone": "charcoal"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "offset"
    },
    {
      "id": "oc-slab-aggregate-grid",
      "name": "Exposed aggregate slab · Grid",
      "type": "patio",
      "style": "slab",
      "color": "#a19b90",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "aggregate",
        "pattern": "grid"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "grid"
    },
    {
      "id": "oc-slab-aggregate-offset",
      "name": "Exposed aggregate slab · Offset",
      "type": "patio",
      "style": "slab",
      "color": "#a19b90",
      "tier": "Foundation",
      "depth": 152,
      "set": "slabs",
      "choices": {
        "finish": "aggregate",
        "pattern": "offset"
      },
      "serviceIds": [
        474967,
        474972
      ],
      "pattern": "offset"
    },
    {
      "id": "oc-stone-sanjuan",
      "name": "San Juan Grey slate",
      "type": "patio",
      "style": "slate",
      "color": "#6e7273",
      "tier": "Premier",
      "depth": 152,
      "set": "stone",
      "choices": {
        "stone": "sanjuan"
      },
      "serviceIds": [
        474804
      ]
    },
    {
      "id": "oc-stone-cowboy",
      "name": "Cowboy Coffee mica",
      "type": "patio",
      "style": "slate",
      "color": "#7b5d41",
      "tier": "Premier",
      "depth": 152,
      "set": "stone",
      "choices": {
        "stone": "cowboy"
      },
      "serviceIds": [
        474804
      ]
    },
    {
      "id": "oc-gravel-drive",
      "name": "Driveway chip, 1/2 in",
      "type": "path",
      "style": "chip",
      "color": "#8d8780",
      "tier": "",
      "depth": 76,
      "set": "chips",
      "choices": {
        "stone": "drive"
      },
      "serviceIds": [
        474962,
        474963,
        474964
      ]
    },
    {
      "id": "oc-gravel-cart",
      "name": "Cart path chip, 1/4 to 3/8 in",
      "type": "path",
      "style": "chip",
      "color": "#a39a8c",
      "tier": "",
      "depth": 76,
      "set": "chips",
      "choices": {
        "stone": "cart"
      },
      "serviceIds": [
        474962,
        474963,
        474964
      ]
    },
    {
      "id": "oc-rock-path-river",
      "name": "River rock",
      "type": "path",
      "style": "river",
      "color": "#9c968c",
      "tier": "",
      "depth": 76,
      "set": "rock",
      "choices": {
        "rock": "river"
      },
      "serviceIds": [
        474952
      ]
    },
    {
      "id": "oc-rock-path-pea",
      "name": "Pea gravel",
      "type": "path",
      "style": "river",
      "color": "#b7a88e",
      "tier": "",
      "depth": 76,
      "set": "rock",
      "choices": {
        "rock": "pea"
      },
      "serviceIds": [
        474952
      ]
    },
    {
      "id": "oc-rock-bed-river",
      "name": "River rock bed",
      "type": "bed",
      "style": "river",
      "color": "#9c968c",
      "tier": "",
      "depth": 76,
      "set": "rock",
      "choices": {
        "rock": "river"
      },
      "serviceIds": [
        474952
      ]
    },
    {
      "id": "oc-rock-bed-pea",
      "name": "Pea gravel bed",
      "type": "bed",
      "style": "river",
      "color": "#b7a88e",
      "tier": "",
      "depth": 76,
      "set": "rock",
      "choices": {
        "rock": "pea"
      },
      "serviceIds": [
        474952
      ]
    },
    {
      "id": "oc-mulch-finedark",
      "name": "Fine dark bark",
      "type": "bed",
      "style": "bark",
      "color": "#3b2a1f",
      "tier": "",
      "depth": 76,
      "set": "mulch",
      "choices": {
        "mulch": "finedark"
      },
      "serviceIds": [
        474938,
        474939,
        474940,
        474941,
        474943
      ]
    },
    {
      "id": "oc-mulch-medium",
      "name": "Dark medium bark",
      "type": "bed",
      "style": "bark",
      "color": "#5a3f2c",
      "tier": "",
      "depth": 76,
      "set": "mulch",
      "choices": {
        "mulch": "medium"
      },
      "serviceIds": [
        474938,
        474939,
        474940,
        474941,
        474943
      ]
    },
    {
      "id": "oc-wall-ab",
      "name": "Allan Block AB Collection · Grey",
      "type": "wall",
      "style": "block",
      "color": "#9a9a96",
      "tier": "Signature",
      "depth": 0,
      "set": "fixed",
      "choices": {},
      "serviceIds": [
        474977
      ],
      "fixed": "Wall block: Allan Block AB Collection, Grey"
    },
    {
      "id": "oc-wall-keystone-natural",
      "name": "Keystone Compac SmoothStone · Natural",
      "type": "wall",
      "style": "smooth",
      "color": "#b9b2a6",
      "tier": "Premier",
      "depth": 0,
      "set": "smoothwall",
      "choices": {
        "tone": "natural"
      },
      "serviceIds": [
        474824
      ]
    },
    {
      "id": "oc-wall-keystone-charcoal",
      "name": "Keystone Compac SmoothStone · Charcoal",
      "type": "wall",
      "style": "smooth",
      "color": "#4a4c4e",
      "tier": "Premier",
      "depth": 0,
      "set": "smoothwall",
      "choices": {
        "tone": "charcoal"
      },
      "serviceIds": [
        474824
      ]
    },
    {
      "id": "oc-wall-keystone-graphite",
      "name": "Keystone Compac SmoothStone · Graphite",
      "type": "wall",
      "style": "smooth",
      "color": "#6b6d70",
      "tier": "Premier",
      "depth": 0,
      "set": "smoothwall",
      "choices": {
        "tone": "graphite"
      },
      "serviceIds": [
        474824
      ]
    },
    {
      "id": "oc-edge-paver-charcoal-sailor",
      "name": "Classic Standard (smooth) edging · Charcoal · Laid flat (single row)",
      "type": "wall",
      "style": "smooth",
      "color": "#3d3f41",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "paver",
        "tone": "charcoal",
        "layout": "sailor"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-paver-charcoal-soldier",
      "name": "Classic Standard (smooth) edging · Charcoal · On end (soldier course)",
      "type": "wall",
      "style": "smooth",
      "color": "#3d3f41",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "paver",
        "tone": "charcoal",
        "layout": "soldier"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-paver-natural-sailor",
      "name": "Classic Standard (smooth) edging · Natural · Laid flat (single row)",
      "type": "wall",
      "style": "smooth",
      "color": "#b49e82",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "paver",
        "tone": "natural",
        "layout": "sailor"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-paver-natural-soldier",
      "name": "Classic Standard (smooth) edging · Natural · On end (soldier course)",
      "type": "wall",
      "style": "smooth",
      "color": "#b49e82",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "paver",
        "tone": "natural",
        "layout": "soldier"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-paver-shadedgrey-sailor",
      "name": "Classic Standard (smooth) edging · Shaded Grey · Laid flat (single row)",
      "type": "wall",
      "style": "smooth",
      "color": "#8d8b85",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "paver",
        "tone": "shadedgrey",
        "layout": "sailor"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-paver-shadedgrey-soldier",
      "name": "Classic Standard (smooth) edging · Shaded Grey · On end (soldier course)",
      "type": "wall",
      "style": "smooth",
      "color": "#8d8b85",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "paver",
        "tone": "shadedgrey",
        "layout": "soldier"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-tumbled-charcoal-sailor",
      "name": "Old Country Stone (tumbled, costs more) edging · Charcoal · Laid flat (single row)",
      "type": "wall",
      "style": "smooth",
      "color": "#3d3f41",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "tumbled",
        "tone": "charcoal",
        "layout": "sailor"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-tumbled-charcoal-soldier",
      "name": "Old Country Stone (tumbled, costs more) edging · Charcoal · On end (soldier course)",
      "type": "wall",
      "style": "smooth",
      "color": "#3d3f41",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "tumbled",
        "tone": "charcoal",
        "layout": "soldier"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-tumbled-natural-sailor",
      "name": "Old Country Stone (tumbled, costs more) edging · Natural · Laid flat (single row)",
      "type": "wall",
      "style": "smooth",
      "color": "#b49e82",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "tumbled",
        "tone": "natural",
        "layout": "sailor"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-tumbled-natural-soldier",
      "name": "Old Country Stone (tumbled, costs more) edging · Natural · On end (soldier course)",
      "type": "wall",
      "style": "smooth",
      "color": "#b49e82",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "tumbled",
        "tone": "natural",
        "layout": "soldier"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-tumbled-shadedgrey-sailor",
      "name": "Old Country Stone (tumbled, costs more) edging · Shaded Grey · Laid flat (single row)",
      "type": "wall",
      "style": "smooth",
      "color": "#8d8b85",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "tumbled",
        "tone": "shadedgrey",
        "layout": "sailor"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    },
    {
      "id": "oc-edge-tumbled-shadedgrey-soldier",
      "name": "Old Country Stone (tumbled, costs more) edging · Shaded Grey · On end (soldier course)",
      "type": "wall",
      "style": "smooth",
      "color": "#8d8b85",
      "tier": "",
      "depth": 0,
      "set": "border",
      "choices": {
        "style": "tumbled",
        "tone": "shadedgrey",
        "layout": "soldier"
      },
      "serviceIds": [
        474950
      ],
      "edge": true
    }
  ],
  "legacy": {
    "bark-dark": "oc-mulch-finedark",
    "river-rock": "oc-rock-path-river",
    "bed-river": "oc-rock-bed-river"
  }
};
 const finishById=Object.assign(Object.create(null),Object.fromEntries(shared.entries.map(x=>[x.id,x])));for(let [k,v] of Object.entries(shared.legacy))finishById[k]=finishById[v];
 const directFinishes={"master-sod-rmf-001":{"type":"lawn","materialId":"SOD-RMF-001","materialUnit":"sq ft","serviceIds":[474936,474937],"binding":{"474936":"sod","474937":"sod"},"name":"River Meadow premium sod"},"master-tur-001":{"type":"lawn","materialId":"TUR-001","materialUnit":"sq ft","serviceIds":[],"binding":{},"name":"Sod - standard lawn"},"master-tur-002":{"type":"lawn","materialId":"TUR-002","materialUnit":"sq ft","serviceIds":[],"binding":{},"name":"Sod - specialty mix"},"master-tur-003":{"type":"lawn","materialId":"TUR-003","materialUnit":"kg","serviceIds":[],"binding":{},"name":"Country Green Overseeder, 2 kg, #3241"},"master-tur-004":{"type":"lawn","materialId":"TUR-004","materialUnit":"kg","serviceIds":[],"binding":{},"name":"Country Green Front Lawn seed, 20 kg, #16399"},"master-tur-005":{"type":"lawn","materialId":"TUR-005","materialUnit":"kg","serviceIds":[],"binding":{},"name":"Country Green Shady Lawn seed, 2 kg, #3232"},"master-soi-002":{"type":"bed","materialId":"SOI-002","materialUnit":"yd³","serviceIds":[474941,474942],"binding":{"474941":"soil","474942":"soil"},"name":"Garden Soil"},"master-soi-001":{"type":"bed","materialId":"SOI-001","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Lawn Soil"},"master-soi-003":{"type":"bed","materialId":"SOI-003","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Fish Soil"},"master-soi-006":{"type":"bed","materialId":"SOI-006","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Screened topsoil"},"master-soi-007":{"type":"bed","materialId":"SOI-007","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Lawn topdressing mix"},"master-scr-022":{"type":"bed","materialId":"SCR-022","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Soil - BedBuilder"},"master-scr-023":{"type":"bed","materialId":"SCR-023","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"SOIL - GrowMix Garden"},"master-scr-024":{"type":"bed","materialId":"SCR-024","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"SOIL - Turf Blend"},"master-oc-soi":{"type":"bed","materialId":"OC-SOI","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Garden blend - usual garden-bed soil"},"master-soi-004":{"type":"bed","materialId":"SOI-004","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Garden Compost"},"master-soi-005":{"type":"bed","materialId":"SOI-005","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Fish Compost"},"master-scr-005":{"type":"bed","materialId":"SCR-005","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Compost, CERTIFIED"},"master-mul-003":{"type":"bed","materialId":"MUL-003","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Wood Chip"},"master-mul-004":{"type":"bed","materialId":"MUL-004","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Arborist chips"},"master-mul-005":{"type":"bed","materialId":"MUL-005","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Specialty or coloured mulch"},"master-scr-001":{"type":"bed","materialId":"SCR-001","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Mulch - FINE Bark"},"master-scr-002":{"type":"bed","materialId":"SCR-002","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Mulch - MEDIUM Bark"},"master-scr-008":{"type":"bed","materialId":"SCR-008","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Mulch - DARK Bark"},"master-oc-mul":{"type":"bed","materialId":"OC-MUL","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Fine bark mulch - usual selection"},"master-agg-010":{"type":"path","materialId":"AGG-010","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Decorative blue or white stone"},"master-scr-007":{"type":"path","materialId":"SCR-007","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Crushed 1/2″ Clear"},"master-scr-014":{"type":"path","materialId":"SCR-014","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Fractured Rock, 3/4″"},"master-scr-017":{"type":"path","materialId":"SCR-017","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Pea Gravel, 1/2″"},"master-scr-018":{"type":"path","materialId":"SCR-018","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"River Rock, 2″ to 12″ (non-washed)"},"master-scr-020":{"type":"path","materialId":"SCR-020","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Rumble Rock, 1-1/2″-3″"},"master-scr-025":{"type":"path","materialId":"SCR-025","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Village Creek, 3/4″"},"master-scr-012":{"type":"path","materialId":"SCR-012","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Driveway Chip, 5/8″"},"master-scr-004":{"type":"path","materialId":"SCR-004","materialUnit":"yd³","serviceIds":[],"binding":{},"name":"Cart Path Chip"},"master-alb-007":{"type":"wall","materialId":"ALB-007","materialUnit":"lin ft","serviceIds":[474976],"binding":{"474976":"timber"},"name":"Landscape tie - brown pressure treated"},"master-geo-005":{"type":"wall","materialId":"GEO-005","materialUnit":"lin ft","serviceIds":[474949],"binding":{"474949":"edgeBoard"},"name":"Ocean Edge recycled-plastic board, 1\" x 4\" x 8 ft, #24832"},"master-alb-003":{"type":"wall","materialId":"ALB-003","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Landscape edging - black, light grade"},"master-alb-004":{"type":"wall","materialId":"ALB-004","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Landscape edging - black, heavy grade"},"master-geo-006":{"type":"wall","materialId":"GEO-006","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Precision Edge, nominal 1\" x 4\", black 20 ft, #18785"},"master-geo-007":{"type":"wall","materialId":"GEO-007","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Steel edging"},"master-geo-008":{"type":"wall","materialId":"GEO-008","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Aluminium edging"},"master-oc-edge-board-1x6":{"type":"wall","materialId":"OC-EDGE-BOARD-1X6","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Recycled-plastic landscape edging board, nominal 1 × 6 in"},"master-oc-edge-board-2x4":{"type":"wall","materialId":"OC-EDGE-BOARD-2X4","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Recycled-plastic landscape edging board, nominal 2 × 4 in"},"master-alb-009":{"type":"wall","materialId":"ALB-009","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Precision Edge black 2 × 4, 19 ft 8 in section (Albertsons 9344)"},"master-oc-edge-beltis":{"type":"wall","materialId":"OC-EDGE-BELTIS","materialUnit":"each","serviceIds":[],"binding":{},"name":"Beltis tumbled garden edging block, regular"},"master-oc-edge-beltis-mini":{"type":"wall","materialId":"OC-EDGE-BELTIS-MINI","materialUnit":"each","serviceIds":[],"binding":{},"name":"Mini Beltis tumbled garden edging block"},"master-oc-timber-8x8":{"type":"wall","materialId":"OC-TIMBER-8X8","materialUnit":"lin ft","serviceIds":[],"binding":{},"name":"Pressure-treated timber, 8 x 8, brown, ground contact"},"master-hsc-001":{"type":"patio","materialId":"HSC-001","materialUnit":"sq ft","serviceIds":[],"binding":{},"name":"Newstone Standard paver, 4.5\" x 9\" x 60 mm"},"master-hsc-003":{"type":"patio","materialId":"HSC-003","materialUnit":"each","serviceIds":[],"binding":{},"name":"Brownsey grey utility slab, 24\" x 24\", #20551"}};
 const slotPolicies={"master-tur-001":{"474936":"sod","474937":"sod"},"master-tur-002":{"474936":"sod","474937":"sod"},"master-soi-003":{"474941":"soil","474942":"soil"},"master-soi-006":{"474941":"soil","474942":"soil"},"master-soi-007":{"474941":"soil","474942":"soil"},"master-scr-022":{"474941":"soil","474942":"soil"},"master-scr-023":{"474941":"soil","474942":"soil"},"master-oc-soi":{"474941":"soil","474942":"soil"},"master-soi-004":{"474941":"soil","474942":"soil"},"master-soi-005":{"474941":"soil","474942":"soil"},"master-scr-005":{"474941":"soil","474942":"soil"},"master-mul-003":{"474938":"mulch","474939":"mulch","474940":"mulch","474943":"mulch"},"master-mul-004":{"474938":"mulch","474939":"mulch","474940":"mulch","474943":"mulch"},"master-mul-005":{"474938":"mulch","474939":"mulch","474940":"mulch","474943":"mulch"},"master-scr-001":{"474938":"mulch","474939":"mulch","474940":"mulch","474943":"mulch"},"master-scr-002":{"474938":"mulch","474939":"mulch","474940":"mulch","474943":"mulch"},"master-scr-008":{"474938":"mulch","474939":"mulch","474940":"mulch","474943":"mulch"},"master-oc-mul":{"474938":"mulch","474939":"mulch","474940":"mulch","474943":"mulch"},"master-agg-010":{"474952":"stone"},"master-scr-014":{"474952":"stone"},"master-scr-017":{"474952":"stone"},"master-scr-018":{"474952":"stone"},"master-scr-020":{"474952":"stone"},"master-scr-025":{"474952":"stone"},"master-scr-012":{"474962":"stone","474963":"stone","474964":"stone"},"master-scr-004":{"474962":"stone","474963":"stone","474964":"stone"},"master-alb-003":{"474949":"edgeBoard"},"master-alb-004":{"474949":"edgeBoard"},"master-geo-006":{"474949":"edgeBoard"},"master-geo-007":{"474949":"edgeBoard"},"master-geo-008":{"474949":"edgeBoard"},"master-oc-edge-board-1x6":{"474949":"edgeBoard"},"master-oc-edge-board-2x4":{"474949":"edgeBoard"},"master-alb-009":{"474949":"edgeBoard"},"master-hsc-001":{"474966":"pavers","474968":"pavers","474973":"pavers"},"master-hsc-003":{"474967":"slabUnits","474972":"slabUnits"}};
 const raisedBeds={"raised-cedar-2":{"rows":2,"mesh":false},"raised-cedar-2-mesh":{"rows":2,"mesh":true},"raised-cedar-3":{"rows":3,"mesh":false},"raised-cedar-3-mesh":{"rows":3,"mesh":true},"raised-cedar-4":{"rows":4,"mesh":false},"raised-cedar-4-mesh":{"rows":4,"mesh":true}};
 const typeIds={lawn:[474937,474936],bed:[474938,474939,474940,474941,474943,474952],patio:[474967,474972,474968,474966,474973,474974,474804],path:[474962,474963,474964,474952],wall:[474976,474977,474824]};
 function approvedSlot(row,s,E){let f=Object.hasOwn(directFinishes,row.assetId)?directFinishes[row.assetId]:null;if(!f||f.type!==row.type||!s||s.kind==='assess')return null;let slot=f.binding[s.id]||slotPolicies[row.assetId]?.[s.id],sl=(s.slots||[]).find(x=>x.slot===slot&&x.on);let m=E.MAT?.[f.materialId],def=E.MAT?.[sl?.def];if(!sl||!m||m.unit!==f.materialUnit)return null;if(sl.def===f.materialId)return {slot,mid:f.materialId,override:false};if(!Array.isArray(sl.opts)||!sl.opts.includes(f.materialId)||!def||def.unit!==m.unit||m.unit!==f.materialUnit)return null;return {slot,mid:f.materialId,override:true}}
 function raised(row,E){let b=Object.hasOwn(raisedBeds,row.assetId)?raisedBeds[row.assetId]:null,s=E.S[478122];if(!b||row.type!=='furniture'||row.unit!=='count'||row.quantity!==1||!s||s.kind!=='unit'||s.unit!=='count')return null;let req={bedBoards:'RB-CEDAR-2X6-8',bedPosts:'RB-CEDAR-4X4-8',bedHardware:'RB-SCREWS',soil:'OC-SOI'};if(b.mesh)req.bedMesh='RB-MESH';if(!Object.entries(req).every(([k,id])=>E.MAT?.[id]&&(s.slots||[]).some(x=>x.slot===k&&x.def===id&&(k==='bedMesh'||x.on))))return null;return b}
 function candidates(row,E){if(row.type==='additional'||row.type==='irrigation')return [];if(Object.hasOwn(raisedBeds,row.assetId))return raised(row,E)?[E.S[478122]]:[];let exact=finishById[row.assetId],direct=Object.hasOwn(directFinishes,row.assetId)?directFinishes[row.assetId]:null;if(exact&&exact.type!==row.type||direct&&direct.type!==row.type)return [];if(direct)return [...new Set([...direct.serviceIds,...Object.keys(slotPolicies[row.assetId]||{}).map(Number)])].map(id=>E.S[id]).filter(s=>approvedSlot(row,s,E));return [...new Set(exact?exact.serviceIds:[...(row.candidates||[]),...(typeIds[row.type]||[])])].map(id=>E.S[id]).filter(s=>s&&Number.isSafeInteger(+s.id)&&row.unit!=='count'&&typeof s.kind==='string'&&s.kind!=='assess'&&(exact?.set!=='mulch'||s.slots?.some(sl=>sl.slot==='mulch'&&sl.on!==false))&&((row.unit==='sq ft'&&(s.unit==='sq ft'||s.unit==='yd³'||s.kind!=='unit'))||(row.unit==='linear ft'&&(s.unit==='linear ft'||s.kind!=='unit'))));}
 function finish(row,s,E,OCC){if(Object.hasOwn(raisedBeds,row.assetId)){let b=raised(row,E);if(!b||+s?.id!==478122)throw Error('Raised bed assembly no longer matches the current Master.');return {label:'4 × 8 ft cedar raised bed',choices:{},raised:b}}let direct=Object.hasOwn(directFinishes,row.assetId)?directFinishes[row.assetId]:null;if(direct){if(!candidates(row,E).some(x=>+x.id===+s?.id))throw Error('No current enabled Master default matches this material. Handle manually.');let slot=approvedSlot(row,s,E);return {label:direct.name,choices:{},defaultMaterialId:direct.materialId,...(slot.override?{slotOverride:slot}:{})}}let f=finishById[row.assetId];if(!f)return null;if(f.type!==row.type||!s||!f.serviceIds.includes(+s.id)||!candidates(row,E).some(x=>+x.id===+s.id))throw Error('Selected service does not match the design finish.');if(f.fixed){if(OCC.FIXED[s.id]!==f.fixed)throw Error('Wall product reference changed; review manually.');return {label:f.name,choices:{}}}if(OCC.BY[s.id]!==f.set)throw Error('Master finish group changed; review manually.');let groups=OCC.groups(s.id);for(let [g,v] of Object.entries(f.choices)){let group=groups.find(x=>x.id===g);if(!group||!group.options.some(x=>x[0]===v)||group.only&&f.choices[group.only[0]]!==group.only[1])throw Error('Design finish is no longer a current option. Review manually.');}
 const mappings=Object.entries(OCC.MATS).filter(([key])=>key.startsWith(f.set+'.')&&key.slice(f.set.length+1).split('&').every(c=>{let [g,v]=c.split('.');return f.choices[g]===v})).sort((a,b)=>b[0].split('&').length-a[0].split('&').length);let used=new Set();for(let [,m] of mappings.filter(([,m])=>!used.has(m.slot)&&used.add(m.slot))){if(!E.MAT?.[m.mid]||!(s.slots||[]).some(x=>x.slot===m.slot))throw Error('Selected finish material is not available for this Master service. Review manually.');}return {label:f.name,choices:{...f.choices}}}
 function masterInventory(M){if(!M||!Array.isArray(M.materials)||!Array.isArray(M.services))throw Error('Unlock Master price data first.');return {format:'oc-master-design-inventory',schema:1,version:text(M.version,100),built:text(M.built_at||M.built,100),materials:M.materials.map(m=>({id:text(String(m.id??''),120),name:text(m.name,180),unit:text(m.unit,50),category:text(m.cat,100)})),services:M.services.map(s=>({id:s.id,name:text(s.name,180),kind:text(s.kind,60),unit:text(s.unit,60),slots:(s.slots||[]).map(sl=>({slot:text(sl.slot,120),defaultMaterialId:text(String(sl.def??''),120),enabled:!!sl.on}))}))};}
 function measurements(row,s,E){if(!candidates(row,E).some(x=>+x.id===+s.id))throw Error('Select a current compatible Master service.');return Object.hasOwn(raisedBeds,row.assetId)?{count:1,rows:raisedBeds[row.assetId].rows}:row.unit==='sq ft'?{area:row.quantity}:{len:row.quantity}}
 function unresolved(j){let d=j?.designImport;if(!d)return 0;if(!Array.isArray(d.rows)||!d.rows.length||d.rows.length>500||d.rows.some(r=>!r||typeof r.id!=='string'))return 1;let items=(j.areas||[]).flatMap(a=>a.items||[]);return d.rows.filter(r=>{let v=r.resolution;if(!v)return true;if(v.kind==='manual')return typeof v.note!=='string'||v.note.trim().length<8||items.some(i=>i.designSource===r.id);if(r.type==='additional')return true;if(v.kind==='mapped'){let matches=items.filter(i=>i.designSource===r.id);return matches.length!==1||matches[0].id!==v.itemId}return true}).length}
 function comparison(row,it){if(!row||!it||!['sq ft','linear ft'].includes(row.unit))return null;let key=row.unit==='sq ft'?'area':'len',v=it.m?.[key],actual=v==null||v===''?null:Number(v),valid=Number.isFinite(actual)&&actual>0;let extra=row.unit==='sq ft'&&Number.isFinite(Number(it.m?.len))&&Number(it.m.len)>0?Number(it.m.len):null;return {unit:row.unit,original:row.quantity,current:valid?actual:null,adjusted:valid&&Math.abs(actual-row.quantity)>.5,edgeInput:extra,planPerimeter:row.perimeterFt??null}}
 function same(d,p){return d?.source?.conceptId===p.source.conceptId&&d?.source?.revision===p.source.revision}
 return {parse,candidates,measurements,unresolved,same,typeIds,artwork,sameRows,artBasis,approved,comparison,finish,finishById,shared,masterInventory,directFinishes,slotPolicies,raisedBeds,approvedSlot}
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.OCDesignImport=api;})(typeof self!=='undefined'?self:this);
