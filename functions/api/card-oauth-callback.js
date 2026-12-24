import { oauthCallback, oauthOrigin } from '../_card-oauth.mjs';
export async function onRequestGet({request,env}){
  const u=new URL(request.url);if(u.origin!==oauthOrigin)return new Response('Not found',{status:404,headers:{'cache-control':'no-store'}});
  let ok=false;try{if(!u.searchParams.has('error'))ok=await oauthCallback(env,{code:u.searchParams.get('code'),state:u.searchParams.get('state')});}catch{}
  // Remove the transient OAuth code and state before rendering any HTML.
  return new Response(null,{status:303,headers:{location:oauthOrigin+'/quote/card-admin.html?connection='+(ok?'complete':'review'),'cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex'}});
}
