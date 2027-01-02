import { getOAuthToken, oauthConfigured, oauthOrigin } from '../_card-oauth.mjs';
import { emailVerification } from '../_card-email.mjs';
import {currentPrices} from '../_master.mjs';
import { cardEnabled, cardVisible, cardService, githubCardStore } from '../_card-onboarding.mjs';
import { cardProvider, tokenReady, isQuoteOrigin } from '../_card-provider.mjs';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-robots-tag':'noindex'}});
export async function onRequestGet({request,env}) {
  // Warm the existing production grant before offering checkout. Only an expired
  // or nearly expired access token causes a rotation, serialized by D1. No
  // connection creation, CRM mutation, credential or auth state in the response.
  try {
    if (isQuoteOrigin(new URL(request.url).origin) && oauthConfigured(env) &&
        env.CARD_AUTH_PAUSED !== 'true') await getOAuthToken(env);
    return json({enabled: env.CARD_AUTH_PAUSED !== 'true' && await cardVisible(env,request)});
  } catch { return json({enabled:false}); }
}
export async function onRequestPost({request,env}){
  const denied=()=>json({ok:false,state:'unavailable'},403);
  if(!cardEnabled(env,request.url)||request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return denied();
  // The quote filer already verifies Turnstile. This endpoint additionally needs
  // an unguessable 256-bit same-tab capability and exact stored consent snapshot.
  let body;try{
    if(Number(request.headers.get('content-length')||0)>2048)return denied();
    const rd=request.body?.getReader();if(!rd)return denied();let n=0,parts=[];for(;;){const {value,done}=await rd.read();if(done)break;n+=value.length;if(n>2048){await rd.cancel();return denied();}parts.push(value);}const bytes=new Uint8Array(n);let o=0;for(const p of parts){bytes.set(p,o);o+=p.length;}body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!body||Array.isArray(body)||Object.keys(body).some(k=>!['action','ref','month','proof','code'].includes(k)))return denied();
    if(Object.hasOwn(body,'code') && (body.action!=='start'||typeof body.code!=='string'||!/^\d{6}$/.test(body.code)))return denied();
    if(typeof caches!=='undefined'){
      const ip=request.headers.get('cf-connecting-ip')||'unknown',ck=new Request('https://rate.limit/card-onboarding/'+encodeURIComponent(ip));const old=await caches.default.match(ck),count=old?(Number(await old.text())||0)+1:1;await caches.default.put(ck,new Response(String(count),{headers:{'cache-control':'max-age=60'}}));if(count>20)return json({ok:false,state:'try_later'},429);
    }
    if(!await tokenReady(env))return json({ok:false,state:'try_later'},503);
    const service=cardService({origin:new URL(request.url).origin,email:emailVerification(env,request),store:githubCardStore(env),hw:cardProvider(env),key:env.CARD_ON_FILE_KEY,priceList:(await currentPrices(env,request)).built});
    const out=await service(body);return json(out,out.ok?200:403);
  }catch{return json({ok:false,state:'try_later'},503);}
}
