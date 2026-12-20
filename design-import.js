/* Local-only Design Studio measurement staging. No pricing or network calls. */
(function(root){'use strict';const api=(function designImport(){
 const types={patio:'sq ft',path:'sq ft',lawn:'sq ft',bed:'sq ft',wall:'linear ft',tree:'count',shrub:'count',grass:'count',perennial:'count',furniture:'count'};
 const text=(v,max)=>typeof v==='string'?v.slice(0,max):'',num=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
 function parse(p){
  if(!p||p.format!=='oc-design-estimate-handoff'||p.schema!==1||p.status!=='DRAFT_REVIEW_ONLY'||!p.source||typeof p.source.conceptId!=='string'||!p.source.conceptId||p.source.conceptId.length>160||!Number.isSafeInteger(p.source.revision)||p.source.revision<0||!Array.isArray(p.lines)||p.lines.length<1||p.lines.length>500)throw Error('Choose a Design Studio draft handoff JSON with 1–500 proposed items.');
  let seen=new Set(),rows=p.lines.map(l=>{
   if(!l||typeof l.objectId!=='string'||!l.objectId||l.objectId.length>160||seen.has(l.objectId)||!Object.hasOwn(types,l.type)||l.unit!==types[l.type]||!num(l.quantity,0.000001,100000000)||(l.unit==='count'&&l.quantity!==1)||typeof l.name!=='string'||!l.name.trim()||l.name.length>150||l.reviewRequired!==true)throw Error('Invalid or duplicate proposed design measurement.');
   seen.add(l.objectId);
   let candidate=l.serviceCandidate,ids=candidate?.ids||[];if(!Array.isArray(ids)||ids.length>20||ids.some(x=>!Number.isSafeInteger(x)||x<=0))throw Error('Invalid service candidates.');
   let optional=(v,max)=>v==null?null:num(v,0,max)?v:(()=>{throw Error('Invalid design dimension.');})();
   return {id:l.objectId,name:l.name,type:l.type,unit:l.unit,quantity:l.quantity,perimeterFt:optional(l.perimeterFt,10000000),depthIn:optional(l.designDepthIn,1000),volumeYd3:optional(l.inPlaceVolumeYd3,100000000),assetId:text(l.assetId,80),paletteId:text(l.plantPaletteId,80),candidates:[...new Set(ids)],note:text(candidate?.note,350),resolution:null};
  });
  return {schema:1,source:{conceptId:p.source.conceptId,revision:p.source.revision,name:text(p.source.name,100),estimatorCommit:text(p.source.estimatorCommit,80),paletteVersion:text(p.source.paletteVersion,80)},rows,issues:(Array.isArray(p.issues)?p.issues:[]).slice(0,30).map(s=>text(s,400)).filter(Boolean),excluded:(Array.isArray(p.excluded)?p.excluded:[]).slice(0,500).map(x=>({name:text(x?.name,150),status:text(x?.status,30)})),importedAt:new Date().toISOString()}
 }
 // Generic geometry is not a confirmed material choice. Resolve known service references against the unlocked Master.
 const typeIds={lawn:[474937,474936],bed:[474938,474939,474940,474941,474943,474952],patio:[474967,474972,474968,474966,474973,474974,474804],path:[474962,474963,474964,474952],wall:[474976,474977,474824]};
 function candidates(row,E){return [...new Set([...(row.candidates||[]),...(typeIds[row.type]||[])])].map(id=>E.S[id]).filter(s=>s&&Number.isSafeInteger(+s.id)&&row.unit!=='count'&&typeof s.kind==='string'&&s.kind!=='assess'&&((row.unit==='sq ft'&&(s.unit==='sq ft'||s.unit==='yd³'||s.kind!=='unit'))||(row.unit==='linear ft'&&(s.unit==='linear ft'||s.kind!=='unit'))));}
 function measurements(row,s,E){if(!candidates(row,E).some(x=>+x.id===+s.id))throw Error('Select a current compatible Master service.');return row.unit==='sq ft'?{area:row.quantity}:{len:row.quantity}}
 function unresolved(j){let d=j?.designImport;if(!d)return 0;if(!Array.isArray(d.rows)||!d.rows.length||d.rows.length>500||d.rows.some(r=>!r||typeof r.id!=='string'))return 1;let items=(j.areas||[]).flatMap(a=>a.items||[]);return d.rows.filter(r=>{let v=r.resolution;if(!v)return true;if(v.kind==='manual')return typeof v.note!=='string'||v.note.trim().length<8||items.some(i=>i.designSource===r.id);if(v.kind==='mapped'){let matches=items.filter(i=>i.designSource===r.id);return matches.length!==1||matches[0].id!==v.itemId}return true}).length}
 function same(d,p){return d?.source?.conceptId===p.source.conceptId&&d?.source?.revision===p.source.revision}
 return {parse,candidates,measurements,unresolved,same,typeIds}
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.OCDesignImport=api;})(typeof self!=='undefined'?self:this);
