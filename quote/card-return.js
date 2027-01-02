/* Same-tab hosted Checkout return. Only the server can declare that a card was saved.
   Neither provider parameters nor an OCQ reference alone authorize a status check. */
'use strict';
(function(){
  const key='ocq-card-67', box=document.getElementById('card-status');let active=false,ctx=null,rechecks=0,timerId,poll;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>Number.isFinite(v)&&v>=0?'$'+v.toFixed(2):'—';
  function read(){try{const p=JSON.parse(sessionStorage.getItem(key)||'null');return p&&p.filed===true&&/^OCQ-\d{6}-[A-Z0-9]{4}$/.test(p.ref)&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(p.month)&&/^[A-Za-z0-9_-]{43}$/.test(p.proof)?p:null;}catch{return null;}}
  function save(p){try{sessionStorage.setItem(key,JSON.stringify(p));return true;}catch{return false;}}
  function validURL(v){
    if(typeof v!=='string'||v.length>6000||/[\s\\\x00-\x1f\x7f]/.test(v))return false;
    try{
      const u=new URL(v);
      const match=/^\/(?:(?:c|g)\/)?pay\/(cs_live_[A-Za-z0-9_-]{8,247})$/.exec(u.pathname);
      return u.origin==='https://checkout.stripe.com'&&!u.username&&!u.password&&
        v.split(/[?#]/,1)[0]===u.origin+u.pathname&&!!match;
    }catch{return false;}
  }
  function reviewNote(q){
    const r=q?.ref===ctx?.ref&&q?.reviews;
    if(!r||!Array.isArray(r.visits)||!Array.isArray(r.photos))return '';
    return `<section class="separate-review" aria-label="Separate requests">
      ${r.visits.length?`<div><b>Free visit requested</b><span>${esc(r.visits.join(' · '))}</span><small>${r.window?esc(r.window)+' · ':''}Time to confirm</small></div>`:''}
      ${r.photos.length?`<div><b>Photo review requested</b><span>${esc(r.photos.join(' · '))}</span></div>`:''}
      <small>These requests are saved separately from card setup.</small></section>`;
  }
  function summary(q){
    if(!q||q.ref!==ctx?.ref)return '';
    let rows='';
    if(['1w','2w'].includes(q.frequency)&&Number.isSafeInteger(q.area)&&q.area>0&&Number.isFinite(q.perVisit)){
      rows+=`<div class="card-review-service"><div><b>${q.frequency==='2w'?'Biweekly':'Weekly'} mowing</b><span>${esc(q.area.toLocaleString('en-CA'))} sq. ft.</span></div><div class="price">${money(q.perVisit)}<small>per visit incl. GST</small></div></div>`;
      if(q.firstExtra>0&&Number.isFinite(q.firstTotal))rows+=`<p class="help">First visit with recovery cut <b>${money(q.firstTotal)}</b> incl. GST.</p>`;
    }
    if(Array.isArray(q.services)&&q.services.length&&Number.isFinite(q.oneTime)&&q.oneTime>0){
      rows+=`<div class="card-review-service"><div><b>${esc(q.services.join(' · '))}</b></div><div class="price">${money(q.oneTime)}<small>${q.yearly?'yearly plan &amp; extras':'one-time'} incl. GST</small></div></div>`;
    }
    return rows+reviewNote(q)+`<p class="help">Reference ${esc(q.ref)}</p>`;
  }
  function draw(state,q,verified){
    let h='';const end=state==='card_saved'&&verified===true
      ? '<p class="help">We’ll email your estimate within one business day. Accept it and we’ll confirm your start date.</p>'
      : '<p class="help">No paid work can be booked until your card is verified.</p>';
    if(state==='card_saved'&&verified===true)h=`<div class="status-icon" aria-hidden="true">✓</div><h1>Card saved</h1><p>You haven't been charged for service.</p>${summary(q)}${end}<a class="btn" id="card-done" href="./">Done</a>`;
    else if(state==='pending'||state==='checking'||state==='resume_setup'){
      const ready=state==='resume_setup',pending=state==='pending'&&ctx.stage==='return';
      const heading=ready?'Email verified':pending?'Card setup pending':'Waiting for confirmation';
      const button=ready?'Continue to Stripe':pending?'Return to Stripe':'Check status';
      h=`<h1>${heading}</h1><p>Your request is saved. No charge today.</p>${summary(q)}${end}
        <button type="button" class="btn" id="${pending?'card-resume':'card-check'}">${button}</button>
        <button type="button" class="btn ghost" id="card-defer">Finish for now</button>
        ${pending?'<button type="button" class="lnk" id="card-check">Check card status</button>':''}`;
    }
    else h=`<h1>${ctx?'Your request is in':'Check your request'}</h1><p>${ctx?'We couldn’t confirm a saved card, so no paid work is booked yet. We’ll email your estimate within one business day, and you can save a card when you accept it. Please don’t send this again.':'Unable to verify. If you sent a request, contact us with its reference.'}</p>${summary(q)}${ctx?'':end}<a class="btn" href="./" id="card-done">Done</a>${ctx?'<button type="button" class="btn ghost" id="card-check">Check again</button>':''}`;
    box.innerHTML=h;const done=document.getElementById('card-done');if(done)done.onclick=()=>{try{sessionStorage.removeItem(key);}catch{}};
    // A tap during a background check waits for its result. Never continue
    // to Stripe if that check has already replaced the pending screen.
    function bind(id,action){
      const button=document.getElementById(id);
      if(button)button.onclick=async()=>{
        if(poll)await poll;
        if(button.isConnected)run(action);
      };
    }
    bind('card-check',state==='resume_setup'?'start':'check');
    bind('card-resume','start');
    bind('card-defer','cancel');
  }
  function verifyEmail(delivery,q){
    const sent=delivery==='sent';
    const dest=typeof ctx.hint==='string'&&/^.[•]{3}@[a-z0-9.-]{3,155}$/i.test(ctx.hint)?' to '+esc(ctx.hint):'';
    if(sent){ctx.sentAt=Date.now();save(ctx);}
    const note=({check:'Enter the latest code or request a new one.',invalid:'That code is incorrect or expired. Try the latest email.',limited:'No new code sent. Use your last code or try again later.',sent:'Code sent'+dest+'. Enter it within 10 minutes.'})[delivery] || 'We couldn’t confirm delivery. If no code arrives, try again here.';
    box.innerHTML=`<h1>${sent?'Check your email':'Verify your email'}</h1><p role="status">${note}</p>
      <form id="code-form"><label class="l" for="email-code">6-digit code</label>
      <input class="f" style="font-size:1.45rem;letter-spacing:.3em;text-align:center" id="email-code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>
      <button class="btn" type="submit">Continue to Stripe</button></form>
      <button type="button" class="lnk" id="resend-code">Send a new code</button>
      <button type="button" class="btn ghost" id="card-defer">Finish without a card</button>
      ${reviewNote(q)}<p class="help">Request saved · ${esc(ctx.ref)}</p>`;
    const field=document.getElementById('email-code');
    field.onpaste=e=>{
      const digits=e.clipboardData?.getData('text')?.replace(/[\s-]/g,'');
      if(!/^[0-9]{6}$/.test(digits||''))return;
      e.preventDefault();field.value=digits;field.oninput();
    };
    field.oninput=()=>{
      if(/^[0-9]{6}$/.test(field.value)&&!active)run('start',field.value);
    };
    document.getElementById('code-form').onsubmit=e=>{
      e.preventDefault();if(/^[0-9]{6}$/.test(field.value))run('start',field.value);
    };
    const resend=document.getElementById('resend-code');
    const countdown=()=>{
      if(!resend.isConnected)return;
      const seconds=Math.ceil((Number(ctx.sentAt||0)+60000-Date.now())/1000);
      resend.disabled=seconds>0&&seconds<=60;
      resend.textContent=resend.disabled?'Resend in '+seconds+'s':'Send a new code';
      if(resend.disabled)setTimeout(countdown,1000);
    };
    countdown();
    resend.onclick=()=>run('send_code');
    document.getElementById('card-defer').onclick=()=>run('cancel');
    field.focus();
  }
  async function run(action,code,background=false){
    if(active||!ctx)return;clearTimeout(timerId);active=true;
    if(action==='send_code'){
      ctx={...ctx,stage:'verify_email'};
      if(!save(ctx)){active=false;draw('unavailable');return;}
    }
    if(!background)box.innerHTML=`<h1>${action==='send_code'?'Sending your code':action==='start'?'Preparing secure card setup':action==='cancel'?'Finishing up':'Checking your card'}</h1><p>Your request is saved.</p>`;
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),45000);
    try{
      const r=await fetch('/api/card-setup',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,ref:ctx.ref,month:ctx.month,proof:ctx.proof,code}),signal:ctl.signal});const j=await r.json();
      if(!r.ok||!j.ok||j.quote?.ref!==ctx.ref){if(action==='send_code'&&(r.status===429||r.status>=500))verifyEmail('unavailable');else draw('unavailable');return;}
      if(j.state==='verify_email'){
        if(action==='check'&&!j.delivery)verifyEmail('check',j.quote);
        else verifyEmail(j.delivery,j.quote);
        return;
      }
      if(action==='start'&&j.state==='checkout'){
        if(!validURL(j.url)){draw('unavailable',j.quote);return;}
        ctx={...ctx,stage:'return'};if(!save(ctx)){draw('unavailable',j.quote);return;}
        location.assign(j.url);return;
      }
      if(action==='check'&&['pending','checking'].includes(j.state)&&rechecks<2){
        timerId=setTimeout(async()=>{
          if(document.hidden||read()?.ref!==ctx.ref)return;
          poll=run('check',undefined,true);
          try{await poll;}finally{poll=null;}
        },3500*(++rechecks));
      }
      if(j.state==='checkout'||j.state==='pending'){
        ctx={...ctx,stage:'return'};save(ctx);
        if(!background||!document.getElementById('card-resume'))draw('pending',j.quote);
        return;
      }
      if(j.state==='card_saved'){ctx={...ctx,stage:'return'};save(ctx);draw('card_saved',j.quote,j.providerVerified===true&&Number.isFinite(Date.parse(j.verifiedAt)));return;}
      if(j.state==='office_review'){ctx={...ctx,stage:'return'};save(ctx);}
      draw(j.state,j.quote);
    }catch{if(action==='send_code')verifyEmail('unavailable');else draw('unavailable');}finally{clearTimeout(timer);active=false;}
  }
  // Never trust query strings appended by a payment provider as success evidence.
  try{if(location.search||location.hash)history.replaceState(null,'',location.pathname);}catch{}
  ctx=read();if(!ctx){draw('unavailable');return;}
  run(ctx.stage==='send_code'?'send_code':'check');
  addEventListener('pageshow',e=>{if(e.persisted){ctx=read();if(ctx)run('check');else draw('unavailable');}});
})();
