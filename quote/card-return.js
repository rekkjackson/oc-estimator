/* Same-tab hosted Checkout return. Only the server can declare that a card was saved.
   Neither provider parameters nor an OCQ reference alone authorize a status check. */
'use strict';
(function(){
  const key='ocq-card-67', box=document.getElementById('card-status');let active=false,ctx=null;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>Number.isFinite(v)&&v>=0?'$'+v.toFixed(2):'—';
  function read(){try{const p=JSON.parse(sessionStorage.getItem(key)||'null');return p&&p.filed===true&&/^OCQ-\d{6}-[A-Z0-9]{4}$/.test(p.ref)&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(p.month)&&/^[A-Za-z0-9_-]{43}$/.test(p.proof)?p:null;}catch{return null;}}
  function save(p){try{sessionStorage.setItem(key,JSON.stringify(p));return true;}catch{return false;}}
  function validURL(url){try{const u=new URL(url);return typeof url==='string'&&url.length<=6000&&u.origin==='https://checkout.stripe.com'&&!u.username&&!u.password&&/^\/(?:c\/)?pay\/[A-Za-z0-9_-]+$/.test(u.pathname);}catch{return false;}}
  function summary(q){if(!q||q.ref!==ctx?.ref||!['1w','2w'].includes(q.frequency)||!Number.isSafeInteger(q.area)||q.area<1||!Number.isFinite(q.perVisit))return '';return `<div class="card-review-service"><div><b>${q.frequency==='2w'?'Biweekly':'Weekly'} mowing</b><span>${esc(q.area.toLocaleString('en-CA'))} sq. ft.</span></div><div class="price">${money(q.perVisit)}<small>per visit incl. GST</small></div></div>${q.firstExtra>0?`<p class="help">First visit: ${money(q.perVisit+q.firstExtra)} incl. GST.</p>`:''}<p class="help">Reference ${esc(q.ref)}</p>`;}
  function draw(state,q,card){
    let h='';const end='<p class="help">Your estimate and start date still need confirmation.</p>';
    if(state==='card_saved'&&card&&/^[a-z0-9 _-]{2,30}$/i.test(card.brand||'')&&/^\d{4}$/.test(card.last4||''))h=`<div class="status-icon" aria-hidden="true">✓</div><h1>Card saved</h1><p>You haven't been charged for service.</p><p style="margin:12px 0"><b>${esc(card.brand.toUpperCase())} ending in ${esc(card.last4)}</b></p>${summary(q)}${end}<a class="btn" id="card-done" href="./">Done</a>`;
    else if(state==='pending'||state==='checking'||state==='reserved')h=`<h1>${state==='reserved'?'Preparing secure card setup':'Checking your card'}</h1><p>${state==='reserved'?'Request saved. Continue to Stripe.':'Card not verified yet.'}</p>${summary(q)}${end}<button type="button" class="btn" id="card-check">${state==='reserved'?'Continue to Stripe':'Check again'}</button>${state==='pending'&&ctx.stage==='return'?'<button type="button" class="btn ghost" id="card-resume">Return to Stripe</button>':''}<button type="button" class="btn ghost" id="card-defer">Finish later</button>`;
    else h=`<h1>${ctx?'Your request is in':'Check your request'}</h1><p>${ctx?'Request saved. We’ll review it; please don’t resubmit.':'Unable to verify. If you sent a request, contact us with its reference.'}</p>${summary(q)}${end}${ctx?'<button type="button" class="btn" id="card-check">Check again</button>':''}<a class="btn ghost" href="./" id="card-done">Done</a>`;
    box.innerHTML=h;const done=document.getElementById('card-done');if(done)done.onclick=()=>{try{sessionStorage.removeItem(key);}catch{}};
    const check=document.getElementById('card-check');if(check)check.onclick=()=>run(state==='reserved'||ctx?.stage==='start'?'start':'check');
    const resume=document.getElementById('card-resume');if(resume)resume.onclick=()=>run('start');
    const defer=document.getElementById('card-defer');if(defer)defer.onclick=()=>run('cancel');
  }
  async function run(action){
    if(active||!ctx)return;active=true;box.innerHTML=`<h1>${action==='start'?'Preparing secure card setup':'Checking your card'}</h1><p>Your request is saved.</p>`;
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),45000);
    try{
      const r=await fetch('/api/card-setup',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,ref:ctx.ref,month:ctx.month,proof:ctx.proof}),signal:ctl.signal});const j=await r.json();
      if(!r.ok||!j.ok||j.quote?.ref!==ctx.ref){draw('unavailable');return;}
      if(action==='start'&&j.state==='checkout'){
        if(!validURL(j.url)){draw('unavailable',j.quote);return;}
        ctx={...ctx,stage:'return'};if(!save(ctx)){draw('unavailable',j.quote);return;}
        location.assign(j.url);return;
      }
      if(j.state==='checkout'){draw('pending',j.quote);return;}
      if(j.state==='card_saved'){ctx={...ctx,stage:'return'};save(ctx);draw('card_saved',j.quote,j.card);return;}
      if(j.state==='office_review'){ctx={...ctx,stage:'return'};save(ctx);}
      draw(j.state,j.quote);
    }catch{draw('unavailable');}finally{clearTimeout(timer);active=false;}
  }
  // Never trust query strings appended by a payment provider as success evidence.
  try{if(location.search||location.hash)history.replaceState(null,'',location.pathname);}catch{}
  ctx=read();if(!ctx){draw('unavailable');return;}
  run(ctx.stage==='start'?'start':'check');
  addEventListener('pageshow',e=>{if(e.persisted){ctx=read();if(ctx)run('check');else draw('unavailable');}});
})();
