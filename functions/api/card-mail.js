// Server-to-server ticket redemption by the fixed Workspace mail relay.
// No destination data, code or bearer capability is returned to any caller.
import { cardEnabled } from '../_card-onboarding.mjs';
import { claimMail } from '../_card-email.mjs';
export async function onRequestPost({request,env}) {
  const answer=ok=>new Response(ok?'ok':'denied',{status:ok?200:403,headers:{
    'content-type':'text/plain','cache-control':'no-store','x-robots-tag':'noindex'
  }});
  try{
    if(!cardEnabled(env,request.url) || request.headers.has('origin') ||
       request.headers.get('content-type')?.split(';')[0]!=='application/json' ||
       Number(request.headers.get('content-length'))>1024)return answer(false);
    const rd=request.body.getReader(), data=new Uint8Array(1024);
    let pos=0;
    for(;;){
      const {value,done}=await rd.read(); if(done)break;
      if(pos+value.length>1024){await rd.cancel();return answer(false);}
      data.set(value,pos);pos+=value.length;
    }
    return answer(await claimMail(env,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,pos)))));
  }catch{return answer(false);}
}
