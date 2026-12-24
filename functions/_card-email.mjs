// Card setup only. D1 stores keyed digests, never a mailbox, delivery ticket or code.
// A deployment identifier is not authority to send. The office relay must redeem
// a one-use ticket for the exact recipient and code against the production origin.
const enc = new TextEncoder();
const bytes = n => crypto.getRandomValues(new Uint8Array(n));
const b64u = b => btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();
const changed = r => r?.success === true && r?.meta?.changes === 1;
const minute = 60000;
export const emailReady = env => /^[A-Za-z0-9_-]{40,140}$/.test(env.CARD_MAIL_DEPLOYMENT || '') &&
  env.CARD_ON_FILE_COMMS_ACK === 'codes-only-v68';
export function mailbox(value) {
  if (typeof value !== 'string' || value.length > 160 || value.includes('..') ||
      !/^[a-z0-9_+%-][a-z0-9._+%-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(value)) return '';
  return value.toLowerCase();
}
function newCode(){
  const a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= 4294000000);
  return String(a[0] % 1000000).padStart(6,'0');
}
async function digester(env) {
  const material = await crypto.subtle.digest('SHA-256',enc.encode('ocq/mail/v68/'+env.CARD_ON_FILE_KEY));
  const key = await crypto.subtle.importKey('raw',material,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return async (...parts) => b64u(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(JSON.stringify(parts)))));
}
export async function claimMail(env,body,now=Date.now()) {
  const {ticket,to,code} = body || {};
  if(!emailReady(env) || typeof ticket!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket) ||
     !mailbox(to) || to!==mailbox(to) || typeof code!=='string' || !/^\d{6}$/.test(code)) return false;
  const hash = await digester(env);
  return changed(await run(env.HW_AUTH_DB,`UPDATE card_email_challenge AS current SET claimed=1
    WHERE ticket=? AND claimed=0 AND verified=0 AND issued BETWEEN ? AND ?
    AND issued=(SELECT MAX(issued) FROM card_email_challenge WHERE binding=current.binding)`,
    await hash('ticket',ticket,to,code),now-minute,now));
}
export function emailVerification(env,request,fetchImpl=globalThis.fetch) {
  const db = env.HW_AUTH_DB;
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  async function bind(rec) {
    const hash = await digester(env), m=rec.cardSetup;
    const binding=await hash('quote',rec.ref,m.snapshot,m.proofHash,m.consentAt);
    return {hash,binding};
  }
  return {
    async send(rec,now=Date.now()) {
      const to=mailbox(rec.contact.email);
      if(!to || !emailReady(env)) return 'unavailable';
      const {hash,binding}=await bind(rec);
      const ticket=b64u(bytes(32)),code=newCode();
      const recipient=await hash('recipient',to.replace(/\+[^@]*@/,'@').replace(/^(.*)@(gmail|googlemail)\.com$/,(_,u)=>u.replace(/\./g,'')+'@gmail.com'));
      const source=await hash('source',ip);
      await run(db,'DELETE FROM card_email_challenge WHERE issued<?',now-86400000);
      // Atomic limits across edge locations. Resends invalidate every older code.
      const inserted=await run(db,`INSERT INTO card_email_challenge(ticket,binding,recipient,source,answer,issued)
        SELECT ?,?,?,?,?,? WHERE
        NOT EXISTS (SELECT 1 FROM card_email_challenge WHERE binding=? AND (verified=1 OR issued>?))
        AND (SELECT COUNT(*) FROM card_email_challenge WHERE recipient=? AND issued>?)<3
        AND (SELECT COUNT(*) FROM card_email_challenge WHERE source=? AND issued>?)<10
        AND (SELECT COUNT(*) FROM card_email_challenge WHERE issued>?)<60
        AND (SELECT COUNT(*) FROM card_email_challenge WHERE issued>?)<200`,
        await hash('ticket',ticket,to,code),binding,recipient,source,await hash('answer',binding,code),now,
        binding,now-minute,recipient,now-60*minute,source,now-60*minute,now-60*minute,now-86400000);
      if(!changed(inserted)) return 'limited';
      const abort=new AbortController(), timer=setTimeout(()=>abort.abort(),20000);
      try {
        const r=await fetchImpl('https://script.google.com/macros/s/'+env.CARD_MAIL_DEPLOYMENT+'/exec',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,to,code}),
          signal:abort.signal,cache:'no-store',redirect:'manual'});
        // ContentService uses a 302 to a one-use result. Never forward POST data.
        if(r.status!==302) return 'unavailable';
        const url=new URL(r.headers.get('location'));
        if(url.origin!=='https://script.googleusercontent.com'||url.pathname!=='/macros/echo'||url.username||url.password) return 'unavailable';
        const response=await fetchImpl(url.href,{method:'GET',signal:abort.signal,cache:'no-store',redirect:'error'});
        if(!response.ok || (await response.text())!=='sent') return 'unavailable';
        return 'sent';
      } catch { return 'unavailable'; } finally { clearTimeout(timer); }
    },
    async verify(rec,code,now=Date.now()){
      if(typeof code!=='string'||!/^\d{6}$/.test(code))return false;
      const {hash,binding}=await bind(rec);
      // Claim exactly once even under concurrent submissions. A wrong attempt
      // is counted in the very same statement, with five across all resends.
      const row=await db.prepare(`UPDATE card_email_challenge SET attempts=attempts+1, verified=(answer=?)
        WHERE binding=? AND claimed=1 AND verified=0 AND issued BETWEEN ? AND ?
        AND issued=(SELECT MAX(issued) FROM card_email_challenge WHERE binding=?)
        AND (SELECT COALESCE(SUM(attempts),0) FROM card_email_challenge WHERE binding=?)<5
        RETURNING verified`).bind(await hash('answer',binding,code),binding,now-10*minute,now,binding,binding).first();
      return row?.verified===1;
    }
  };
}
// No recipient or code. Only the deployed fixed-purpose relay returns the
// expected denial through Google's one-time ContentService redirect.
export async function relayAvailable(env,fetchImpl=globalThis.fetch){
  const stop=new AbortController(), timer=setTimeout(()=>stop.abort(),12000);
  try{
    const init={signal:stop.signal,cache:'no-store',redirect:'manual'};
    const res=await fetchImpl('https://script.google.com/macros/s/'+env.CARD_MAIL_DEPLOYMENT+'/exec',
      {...init,method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if(res.status!==302)return false;
    const u=new URL(res.headers.get('location'));
    if(u.origin!=='https://script.googleusercontent.com'||u.pathname!=='/macros/echo'||u.username||u.password)return false;
    const echo=await fetchImpl(u.href,{...init,method:'GET',redirect:'error'});
    return echo.ok&&(await echo.text())==='denied';
  }catch{return false;}finally{clearTimeout(timer);}
}
