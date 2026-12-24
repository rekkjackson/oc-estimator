import { oauthAdminAllowed, oauthHealth, oauthStart, oauthOrigin } from '../_card-oauth.mjs';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex'}});
export async function onRequestPost({request,env}){
  if(request.headers.get('origin')!==oauthOrigin||!oauthAdminAllowed(env,request)||request.headers.get('content-type')?.split(';')[0]!=='application/json')return json({ok:false},403);
  // Only a high-entropy admin capability can invoke the two fixed operations.
  try{const reader=request.body?.getReader();if(!reader)return json({ok:false},400);let n=0,parts=[];for(;;){const {value,done}=await reader.read();if(done)break;n+=value.length;if(n>512){await reader.cancel();return json({ok:false},400);}parts.push(value);}const bytes=new Uint8Array(n);let o=0;for(const p of parts){bytes.set(p,o);o+=p.length;}const b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(b.action==='health')return json({ok:true,status:await oauthHealth(env),featureEnabled:env.CARD_ON_FILE_V67==='true'});if(b.action==='connect'&&env.CARD_ON_FILE_V67!=='true')return json({ok:true,url:await oauthStart(env)});return json({ok:false},409);}catch{return json({ok:false},503);}
}
