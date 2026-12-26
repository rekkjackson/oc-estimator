import {serve} from '../_master.mjs';
export async function onRequest(ctx){
  try{return await serve(ctx)}catch{return Response.json({error:'Release not available'},{status:503,headers:{'cache-control':'no-store'}})}
}
