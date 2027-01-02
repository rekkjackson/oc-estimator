#!/usr/bin/env python3
"""Actual v68 DOM, review, quote payload and return script; isolated browser document.
Only origin/navigation and provider transports are replaced. No real records/cards.
"""
import json,re,os,pathlib,sys
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[2]
P=json.loads((ROOT/'quote/prices.json').read_text())
P['online']['turnstileSiteKey']=''
css=re.sub(r'url\([^)]*\)','none',(ROOT/'quote/app.css').read_text())
def shell(name):
 s=(ROOT/'quote'/name).read_text()
 s=re.sub(r'<script\b[^>]*src="[^"]+"[^>]*></script>','',s)
 s=re.sub(r'<link\b[^>]*>','',s)
 return s.replace('</head>','<style>'+css+'</style></head>')
app=(ROOT/'quote/app.js').read_text().replace("location.assign('/quote/card-return.html')","window.__qaNavigate('/quote/card-return.html')")
ret=(ROOT/'quote/card-return.js').read_text().replace('location.assign(j.url)','window.__qaNavigate(j.url)')
mock='''({prices,variant,stored})=>{
 const data=new Map(Object.entries(stored||{}));
 const ss={getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k),clear:()=>data.clear()};
 Object.defineProperty(window,'sessionStorage',{configurable:true,value:ss});
 Object.defineProperty(window,'localStorage',{configurable:true,value:ss});
 window.__requests=[];window.__nav=[];window.__qaNavigate=url=>window.__nav.push(url);
 window.__variant=variant;window.__saved=false;
 if(variant==='poll'){
  const schedule=window.setTimeout.bind(window);
  window.setTimeout=(fn,ms,...args)=>{
   if(ms===3500){window.__recheck=fn;return 0;}
   return schedule(fn,ms,...args);
  };
 }
 window.fetch=async(url,opt={})=>{
  if(url==='prices.json')return new Response(JSON.stringify(prices),{headers:{'content-type':'application/json'}});
  if(url==='/api/quote?slots=1')return new Response(JSON.stringify({ok:false}));
  const q=JSON.parse(opt.body||'{}');window.__requests.push({url,...q});
  if(url==='/api/quote'&&q.kind==='callbackReview')return Response.json({ok:true,ref:q.ref,reviewReceived:variant==='office',callbackConfirmed:false},{status:202});
  if(url==='/api/quote'&&q.kind==='quoteCallback')return Response.json({ok:true,ref:q.ref,callbackConfirmed:variant!=='unconfirmed'});
  if(url==='/api/quote'&&q.cardConsent&&window.__variant==='retry'&&!q.resumeCard)return new Response(JSON.stringify({ok:true,ref:q.ref,retryCheck:true}));
  if(url==='/api/quote')return new Response(JSON.stringify({ok:true,ref:q.ref,text:'off',...(q.cardConsent&&window.__variant!=='mismatch'?{cardSetup:{ref:q.ref,month:'20'+q.ref.slice(4,6)+'-'+q.ref.slice(6,8)}}:{})}));
  if(url==='/api/card-setup'){
   const quote={ref:window.__variant==='wrongref'?'OCQ-000000-WRNG':q.ref,frequency:'2w',area:5000,perVisit:107.84,firstExtra:0};
   if(q.action==='send_code')return new Response(JSON.stringify({ok:true,state:'verify_email',delivery:'sent',quote}));
   if(window.__variant==='poll'&&q.action==='check'&&window.__requests.length===2)
     await new Promise(resolve=>window.__release=resolve);
   if(window.__variant==='reconcile'&&q.action==='check')return new Response(JSON.stringify({ok:true,state:'resume_setup',quote}));
   if(q.action==='start'&&q.code!=='012345'&&!['reconcile','poll'].includes(window.__variant))return new Response(JSON.stringify({ok:true,state:'verify_email',delivery:'invalid',quote}));
   if(q.action==='start')return new Response(JSON.stringify({ok:true,state:'checkout',url:window.__variant==='badurl'?'https://wrong.example/pay/x':'https://checkout.stripe.com/g/pay/cs_live_synthetic_qa',quote}));
   if(q.action==='cancel')return new Response(JSON.stringify({ok:true,state:'office_review',quote}));
   return new Response(JSON.stringify({ok:true,state:window.__saved?'card_saved':'pending',quote,...(window.__saved?{providerVerified:true,verifiedAt:new Date().toISOString()}:{})}));
  }
  throw Error('Unexpected network');
 };
}'''
checks=[]
def check(n,ok):
 checks.append((n,bool(ok)));print(('ok   ' if ok else 'FAIL ')+n,flush=True)
with sync_playwright() as p:
 args={'headless':True}
 if os.getenv('OC_CHROMIUM'): args['executable_path']=os.environ['OC_CHROMIUM']
 b=p.chromium.launch(**args)
 def page(width,variant='ok',stored=None,screen='index.html'):
  c=b.new_context(viewport={'width':width,'height':820},service_workers='block');c.route('**/*',lambda r:r.abort());pg=c.new_page();pg.set_default_timeout(7000)
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.set_content(shell(screen),wait_until='domcontentloaded');pg.evaluate(mock,{'prices':P,'variant':variant,'stored':stored})
  if screen=='index.html':
   for src in ['engine.js','quote/quote.js']:pg.add_script_tag(content=(ROOT/src).read_text())
   pg.add_script_tag(content=app);pg.wait_for_selector('#app h2')
   pg.evaluate("()=>{phoneCheck=async()=>({id:'isolated-dom-fixture'})}")
  else:pg.add_script_tag(content=ret)
  return c,pg,errors
 def fill(pg):
  for k,v in {'nm':'Synthetic QA','em':'qa@example.test','ad':'1 Fictional Road'}.items():pg.fill('#'+k,v)
 def seed(pg,scenario='biweekly'):
  pg.evaluate('''(scenario)=>{cardAvailable=true;S.pc=scenario==='outside'?'V9K 1A1':'V9P 2M9';add('mow');const l=S.sel[0];l.q=5000;l.todo={size:false,first:false};l.first=false;l.freq='2w';S.ans={lawnlook:'open',reach:'yes'};S.c.wh=scenario==='pricing'?'Just getting prices for now':'Start of the season (mid-March)';if(scenario==='mixed')add('patio');if(scenario==='busy')S.ans.lawnlook='busy';go('contact');}''',scenario)
 def quotes(pg):return pg.evaluate('window.__requests.filter(q=>q.kind===\'quote\')')
 # Isolate pending, cancelled and unavailable checks. The actual widget and SQLite
 # verification are exercised separately in callback_widget.py.
 for scenario in ['slow','cancel','expired','server']:
  c,pg,errors=page(320,scenario)
  seed(pg)
  pg.evaluate("""()=>{
   const orig=fetch.bind(window);
   window.__pending=[];
   window.fetch=async(u,o={})=>{
     const q=JSON.parse(o.body||'{}');
     if(q.kind==='quoteCallback'&&q.callbackCheck?.id==='rejected'){
       window.__rejected=q;
       return Response.json({ok:false,error:'verify'},{status:403});
     }
     return orig(u,o);
   };
   phoneCheck=(p,controller)=>new Promise((resolve,reject)=>{
     window.__pending.push(resolve);
     controller.signal.addEventListener('abort',()=>reject(Error('cancelled')));
   });
   const schedule=setTimeout.bind(window);
   window.setTimeout=(fn,ms,...args)=>{if(ms===45000){window.__expire=fn;return 0;}return schedule(fn,ms,...args)};
  }""")
  pg.click('#req [data-phone-help=quote]');pg.fill('#nm','Synthetic QA');pg.fill('#ph','2505550136')
  pg.select_option('#wh','specific');pg.fill('#preferred-date','2098-04-15')
  pg.evaluate('S.started-=420000')
  check(scenario+' no premature check during seven minutes of typing',pg.evaluate('!window.__pending.length') and not pg.is_visible('#cancel-check'))
  pg.click('#send-call');pg.evaluate("document.getElementById('call-form').requestSubmit()")
  check(scenario+' one pending check and no premature callback',pg.evaluate("window.__pending.length===1&&!window.__requests.some(q=>q.kind==='quoteCallback')") and pg.is_visible('#cancel-check') and 'automatically' in pg.inner_text('#call-state'))
  if scenario=='slow':
   check('extra tap does not resubmit or ask for human action',pg.is_disabled('#send-call') and not pg.locator('iframe').count())
  else:
   if scenario=='expired':pg.evaluate('window.__expire()')
   if scenario=='cancel':pg.click('#cancel-check')
   if scenario=='server':pg.evaluate("window.__pending[0]({id:'rejected'})")
   pg.wait_for_selector('#send-call:enabled')
   check(scenario+' no false receipt, clear status and retained date',not pg.locator('#done').count() and pg.input_value('#preferred-date')=='2098-04-15' and ('Nothing was sent' in pg.inner_text('#call-state') or 'hasn’t been sent' in pg.inner_text('#err')))
   pg.click('#send-call');pg.evaluate("window.__pending[0]({id:'old'})")
   check(scenario+' replacement check ignores old success',pg.evaluate("window.__pending.length===2&&!window.__requests.some(q=>q.kind==='quoteCallback')"))
  pg.evaluate("window.__pending.at(-1)({id:'fresh'})")
  pg.wait_for_selector('#done')
  sends=pg.evaluate("window.__requests.filter(q=>q.kind==='quoteCallback')")
  check(scenario+' one confirmed send, same reference and start',len(sends)==1 and sends[0]['callbackCheck']['id']=='fresh' and sends[0]['contact']['wh']=='2098-04-15' and not errors and (scenario!='server' or pg.evaluate('window.__rejected.ref')==sends[0]['ref']))
  c.close()
 for variant in ['office','lost-review']:
  c,pg,errors=page(320,variant)
  seed(pg);pg.click('#req [data-phone-help=quote]')
  pg.fill('#nm','Synthetic Office Test');pg.fill('#ph','2505550136')
  pg.select_option('#wh','specific');pg.fill('#preferred-date','2098-04-15')
  pg.evaluate("()=>{phoneCheck=async()=>{throw Error('check unavailable')}}")
  pg.click('#send-call')
  pg.wait_for_selector('#send-review:enabled')
  check(variant+' failed check offers review but never forwards automatically',pg.is_visible('#send-review') and not pg.evaluate("window.__requests.some(q=>q.kind==='callbackReview'||q.kind==='quoteCallback')"))
  pg.click('#send-review')
  if variant=='office':
   pg.wait_for_selector('#done')
   check('office-only receipt, exact date, no false confirmation','Our office received' in pg.inner_text('#done') and '2098' in pg.inner_text('#done') and 'We’ll call you' not in pg.inner_text('#done'))
  else:
   pg.wait_for_selector('#err a')
   check('no false office confirmation when save fails',not pg.locator('#done').count() and pg.input_value('#preferred-date')=='2098-04-15')
  req=pg.evaluate("window.__requests.filter(q=>q.kind!=='visit')")
  check(variant+' one explicit office request with the original timing and phone only',len(req)==1 and req[0]['kind']=='callbackReview' and req[0]['reviewConsent'] and not req[0].get('ts') and req[0]['contact']['wh']=='2098-04-15' and not errors)
  check(variant+' no narrow screen overflow',pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  c.close()
 for width,mode in [(320,'measure'),(390,'normal'),(768,'unconfirmed'),(1280,'card')]:
  c,pg,errors=page(width,mode)
  if mode in ('card','unconfirmed'):
   seed(pg);pg.click('#req [data-phone-help=quote]')
  else:
   pg.click('[data-need=lawn]');pg.click('[data-tog=mow]');pg.click('#nextb');pg.fill('#pc','V9P 2M9');pg.press('#pc','Enter')
   if mode=='measure':
    pg.click('[data-phone-help=measure]')
    pg.select_option('#wh','As soon as possible')
   else:
    pg.click('.sz[data-pre=mow][data-i="1"]');pg.click('[data-ask=lawnlook][data-v="open"]');pg.click('[data-ask=reach][data-v="yes"]')
    for opt in ['[data-f=slope][data-v="flat"]','[data-first=mow][data-v="0"]']:
     if pg.locator(opt).count():pg.click(opt)
    for _ in range(6):
     if pg.locator('#wh').count():break
     pg.click('#nextb');pg.wait_for_timeout(60)
    pg.select_option('#wh','specific');pg.fill('#preferred-date','2098-04-15');pg.click('#bar .call-now')
    check('exact date remains visible on callback',pg.input_value('#preferred-date')=='2098-04-15')
  check('callback no overflow '+mode,pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  pg.fill('#nm','Synthetic QA');pg.fill('#ph','250555');pg.click('#send-call')
  check('inline phone error '+mode,pg.locator('#ph-issue').is_visible() and pg.evaluate('document.activeElement.id')=='ph')
  pg.fill('#ph','250-555-0199');pg.click('#send-call')
  if mode=='unconfirmed':
   pg.wait_for_selector('#err a');check('unconfirmed callback retains details, no receipt',not pg.locator('#done').count() and pg.input_value('#ph')=='250-555-0199')
  else:
   pg.wait_for_selector('#done')
   check('phone receipt '+mode,'email' not in pg.inner_text('#done').lower() and '250-555-0199' in pg.inner_text('#done'))
  requests=pg.evaluate("window.__requests.filter(q=>q.kind!=='visit')")
  check('one callback without card, email or booking '+mode,len(requests)==1 and requests[0]['kind']=='quoteCallback' and 'em' not in requests[0]['contact'] and not requests[0].get('cardConsent') and not requests[0].get('visit'))
  check('preserves timing '+mode,requests[0]['contact']['wh']=={'normal':'2098-04-15','measure':'As soon as possible'}.get(mode,'Start of the season (mid-March)'))
  check('measurement help only when requested '+mode,requests[0]['measure']==(mode=='measure') and (mode!='measure' or requests[0]['lines']==[]))
  check('no page errors '+mode,not errors);c.close()
 stored=None
 for width in [390,1280]:
  c,pg,errors=page(width);label=str(width)
  # Entire service and timing path (no seeded answers).
  pg.click('[data-need=all]');pg.click('[data-tog=mow]');pg.click('#nextb');pg.wait_for_selector('#pc');pg.fill('#pc','V9P 2M9');pg.press('#pc','Enter')
  pg.click('.sz[data-pre=mow][data-i="1"]');pg.click('[data-freq=mow][data-v="2w"]');pg.click('[data-ask=lawnlook][data-v="open"]');pg.click('[data-ask=reach][data-v="yes"]')
  for _ in range(6):
   if pg.locator('#wh').count():break
   pg.click('#nextb');pg.wait_for_timeout(60)
  check('no projected mowing total '+str(width),'Season estimate' not in pg.inner_text('#app') and '≈' not in pg.inner_text('#app'))
  pg.select_option('#wh','Start of the season (mid-March)');pg.click('#nextb');pg.evaluate('cardAvailable=true;render()');fill(pg)
  check(label+' contact reminder checkbox removed',pg.locator('#rm2').count()==0 and 'If I leave before sending' not in pg.locator('#req').inner_text())
  pg.evaluate("dispatchEvent(new Event('pagehide'))")
  check(label+' contact entry and leaving never saves a partial',pg.evaluate("window.__requests.filter(q=>q.kind==='partial').length===0"))
  s=pg.locator('#req').inner_text()
  check(label+' one review, no pop-up or repeated disclosure',pg.locator('dialog,#payment-method-info').count()==0)
  check(label+' actual price, due now and frequency',all(t in s for t in ['107.84','$0.00','Biweekly lawn mowing']))
  check(label+' three original fields plus optional visible phone',pg.locator('#req input.f:visible').count()==4 and pg.locator('#ph').is_visible() and not pg.locator('#ph').get_attribute('required'))
  check(label+' exact consent',pg.locator('#req .confirm').inner_text().strip()=="I authorize Outside Concepts to save my card through Homeworks and Stripe. No charge, estimate acceptance or booking today.")
  check(label+' consent is never prechecked',not pg.is_checked('#card-consent'))
  check(label+' saving the card is the main button and the estimate is the smaller choice under it',pg.inner_text('#card-continue')=='Save my card and request service' and pg.inner_text('#go')=='Send me the estimate' and
        pg.evaluate("(()=>{const a=document.querySelector('#card-continue'),b=document.querySelector('#go'),A=a.getBoundingClientRect(),B=b.getBoundingClientRect();return a.type==='submit'&&b.type==='button'&&!a.classList.contains('ghost')&&b.classList.contains('lnk')&&A.top<B.top&&B.height>=44&&A.height>=44})()"))
  pg.click('#card-continue');pg.wait_for_timeout(60)
  check(label+' main button without the tick explains both choices and sends nothing',len(quotes(pg))==0 and 'Tick the box to save your card' in pg.inner_text('#err') and 'Send me the estimate' in pg.inner_text('#err') and pg.evaluate("document.activeElement.id")=='card-consent' and pg.get_attribute('#card-consent','aria-invalid')=='true')
  pg.focus('#em');pg.keyboard.press('Enter');pg.wait_for_timeout(60)
  check(label+' Enter never sends a request without a card by accident',len(quotes(pg))==0)
  pg.check('#card-consent');check(label+' ticking clears the message',pg.inner_text('#err')=='' and pg.get_attribute('#card-consent','aria-invalid') is None);pg.uncheck('#card-consent')
  check(label+' no quote sent before consent',len(quotes(pg))==0)
  check(label+' no card fields and no horizontal overflow',pg.locator('input[autocomplete^=cc-]').count()==0 and pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  pg.click('#req [data-back]');pg.wait_for_selector('#wh')
  check(label+' timing on price screen',pg.locator('body').get_attribute('data-step')=='price')
  pg.click('#nextb');pg.wait_for_selector('#req')
  check(label+' edit retains details',pg.input_value('#em')=='qa@example.test' and pg.input_value('#ad')=='1 Fictional Road')
  pg.check('#card-consent');check(label+' continuation stays available after consent',pg.is_enabled('#card-continue'))
  pg.click('#card-continue');pg.wait_for_function('window.__nav.length===1');q=quotes(pg)
  check(label+' exactly one saved quote with consent and real price',len(q)==1 and q[0]['lines'][0]['price']==102.7 and q[0]['cardConsent']['accepted'] is True and q[0]['cardConsent']['version']=='card-save-v2' and not q[0].get('visit'))
  ctx=pg.evaluate("JSON.parse(sessionStorage.getItem('ocq-card-67'))")
  check(label+' proof retained only in tab and matched receipt',ctx['filed'] is True and ctx['proof']==q[0]['cardConsent']['proof'] and pg.evaluate('window.__nav[0]')=='/quote/card-return.html')
  check(label+' no JS errors',not errors)
  if width==390:stored={'ocq-card-67':json.dumps(ctx)}
  c.close()
 # A resumed draft with the retired checkbox checked must not reactivate it; keep deliberate copies.
 for copied in [False,True]:
  c,pg,errors=page(390);seed(pg);fill(pg)
  d=pg.evaluate("()=>{let d=JSON.parse(sessionStorage.getItem('ocq-draft-2'));Object.assign(d,{remind:true,remindTo:'old@example.test',remindCopy:true,filed:true,pseq:7,sentChoice:'old@example.test|old@example.test|'});return d}")
  if copied: d['saved']='copy@example.test'
  c.close();c,pg,errors=page(390,stored={'ocq-draft-2':json.dumps(d)})
  pg.wait_for_selector('#req');pg.wait_for_function("window.__requests.some(q=>q.kind==='partial')")
  last=pg.evaluate("window.__requests.filter(q=>q.kind==='partial').at(-1)")
  check('legacy restore copy='+str(copied)+' clears retired consent',last['seq']>7 and last['reminder'] is False and not last.get('reminderEmail') and last['wantsCopy']==copied and (not copied or last['copyEmail']=='copy@example.test'))
  check('legacy restore has no errors and no removed checkbox',not errors and pg.locator('#rm2').count()==0);c.close()
 # Every supported service uses the same consent and never turns the alternate CTA into an order.
 for group in [['mow'],['aerate'],['fert'],['irrcare'],['startup'],['winterize'],['tuneup'],['mow','aerate','irrcare','tuneup','fert']]:
  c,pg,errors=page(320)
  pg.evaluate("""ids=>{cardAvailable=true;S.pc='V9P 2M9';for(const id of ids)add(id);
    S.sel.forEach(l=>l.todo={});S.ans={lawnlook:'open',reach:'yes'};S.c.wh='';go('contact')}""",group)
  label=' + '.join(group)
  check(label+' offers setup without a start date and never prechecks consent',
        pg.locator('#card-consent').count()==1 and not pg.is_checked('#card-consent') and pg.is_enabled('#card-continue'))
  check(label+' card first, estimate second', pg.inner_text('#card-continue')=='Save my card and request service' and pg.inner_text('#go')=='Send me the estimate')
  check(label+' fits mobile review and keeps GST',pg.evaluate("document.documentElement.scrollWidth<=innerWidth") and 'GST' in pg.inner_text('#sending'))
  fill(pg);pg.check('#card-consent');pg.click('#card-continue')
  pg.wait_for_function('window.__nav.length===1')
  q=quotes(pg)
  check(label+' submits service intent with no acceptance or visit',len(q)==1 and q[0]['cardConsent'].get('requestService') is True and
        q[0]['contact']['wh']=='' and not q[0].get('accepted') and not q[0].get('visit') and [row['id'] for row in q[0]['lines']]==group and not errors)
  c.close()
 c,pg,errors=page(390);seed(pg);fill(pg);pg.check('#card-consent');pg.click('#go');pg.wait_for_selector('#done')
 q=quotes(pg)
 check('request without card keeps start and service intent even after checking consent',len(q)==1 and not q[0].get('cardConsent') and q[0].get('serviceRequested') is True and q[0]['contact']['wh']=='Start of the season (mid-March)' and q[0]['contact']['requestedStart']=='Start of the season (mid-March)' and 'No card yet, so no paid work is booked.' in pg.inner_text('#app') and 'Accept it and save your card' in pg.inner_text('#app') and not errors)
 c.close()
 c,pg,errors=page(390);seed(pg);fill(pg);pg.fill('#em','');pg.check('#card-consent');pg.click('#card-continue');pg.wait_for_timeout(60)
 check('no email: the card button says what to do and the estimate still works by phone','Send me the estimate' in pg.inner_text('#err') and not quotes(pg));pg.fill('#ph','250 555 0100');pg.click('#go');pg.wait_for_selector('#done')
 check('phone only: the estimate request goes through once',len(quotes(pg))==1 and not quotes(pg)[0].get('cardConsent') and not errors)
 c.close()
 for width in [320,390,768,1280]:
  c,pg,errors=page(width);seed(pg,'mixed')
  pg.evaluate("add('hedge');render()")
  check('separate assessment and photo '+str(width),all(t in pg.inner_text('#req') for t in ['Free site visit','Patio','Photo review','Hedge trimming','For Lawn mowing only.','$107.84']) and not pg.is_checked('#card-consent') and pg.inner_text('#go')=='Send me the estimate and arrange my free visit' and pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
  # The thumbnail is optional. Without it the second child is the price, not the label.
  pg.evaluate("document.querySelector('#sending img')?.remove()")
  pg.add_style_tag(content=':root{--head:"DejaVu Sans",monospace;--body:"DejaVu Sans",monospace}')
  check('price fits without image or web fonts '+str(width),pg.evaluate('''()=>{
   const row=document.querySelector('#sending'),price=row.querySelector('.price');
   return row.scrollWidth<=row.clientWidth && price.scrollWidth<=price.clientWidth+1 &&
     price.getBoundingClientRect().right<=row.getBoundingClientRect().right && document.documentElement.scrollWidth<=innerWidth;
  }'''))
  fill(pg);pg.check('#card-consent');pg.click('#card-continue');pg.wait_for_function('window.__nav.length===1')
  q=quotes(pg);check('one consent for mowing only '+str(width),len(q)==1 and q[0]['cardConsent']['pricedServices']==['mow'] and q[0]['book']==['patio'] and q[0]['check']==['hedge'] and not errors)
  c.close()
 c,pg,errors=page(390);seed(pg,'mixed');fill(pg);pg.click('#go');pg.wait_for_selector('#done')
 q=quotes(pg);check('free visit without a card', len(q)==1 and not q[0].get('cardConsent') and q[0]['book']==['patio'] and not errors)
 c.close()
 for sc in ['pricing','outside','busy']:
  c,pg,errors=page(390);seed(pg,sc);check(sc+' scope cannot enter direct setup',pg.locator('#card-consent,#card-continue').count()==0);c.close()
 for variant in ['later','mismatch']:
  c,pg,errors=page(390,variant);seed(pg);fill(pg)
  if variant=='later':pg.click('#go')
  else:pg.check('#card-consent');pg.click('#card-continue')
  pg.wait_for_selector('#done');q=quotes(pg)
  check(variant+' preserves one ordinary receipt and no navigation',len(q)==1 and pg.evaluate('window.__nav.length')==0 and (not q[0].get('cardConsent') if variant=='later' else bool(q[0].get('cardConsent'))));c.close()
 c,pg,errors=page(390,'retry');seed(pg);fill(pg);pg.check('#card-consent');pg.click('#card-continue')
 pg.wait_for_selector('text=Retry verification')
 check('no-token receipt explicitly stops waiting', 'no code was sent' in pg.inner_text('#err') and pg.evaluate('window.__nav.length===0'))
 pg.click('#card-continue');pg.wait_for_function('window.__nav.length===1');q=quotes(pg)
 check('one retry keeps original quote and proof',len(q)==2 and q[1]['resumeCard'] and q[0]['ref']==q[1]['ref'] and q[0]['cardConsent']==q[1]['cardConsent']);c.close()
 c,pg,errors=page(390);seed(pg);fill(pg)
 ok=pg.evaluate('''async()=>{P.online.turnstileSiteKey="isolated";tsWidget=null;window.__tsLoading=true;
 const promise=tsToken(true);const waiting=!!tsWait;tsWait("verified");const result=await promise;
 tsWidget=1;tsTok='stale';tsAt=Date.now()-301000;window.turnstile={reset:()=>tsWait('fresh')};
 return waiting && result==='verified' && await tsToken(true)==='fresh'}''')
 check('a loading or expired check waits for its fresh result',ok);c.close()
 # Simulate just the UI callbacks locally to check the widget lifecycle. No network or production proof.
 c,pg,errors=page(355)
 pg.evaluate("""()=>{P.online.turnstileSiteKey='isolated';
   window.__widgets=[];
   window.turnstile={render:(el,o)=>{window.__widgets.push(o);return 0},remove:()=>window.__removed=true};
   render();
 }""")
 check('no challenge runs while choosing services',pg.evaluate('window.__widgets.length===0'))
 seed(pg);fill(pg)
 check('attached inline widget lets Cloudflare control visibility',pg.evaluate("""()=>{
   const w=window.__widgets.at(-1),b=document.getElementById('tsbox');
   return b.closest('#req')&&getComputedStyle(b).visibility==='visible'&&w.appearance==='interaction-only'&&w.retry==='never';
 }"""))
 pg.evaluate("window.__widgets.at(-1)['before-interactive-callback']()")
 pg.check('#card-consent');pg.click('#card-continue')
 check('pending challenge is visible and does not file a request', 'Complete the check' in pg.inner_text('#err') and not quotes(pg))
 pg.evaluate("window.__widgets.at(-1).callback('local-ui-only')")
 pg.wait_for_function('window.__nav.length===1')
 check('no second click after interaction',len(quotes(pg))==1 and not errors)
 c.close()
 c,pg,errors=page(390);seed(pg)
 ok=pg.evaluate("""()=>{P.online.turnstileSiteKey='isolated';
   window.turnstile={render:(el,o)=>{window.prev=o;return 0},remove:()=>window.__removed=true};
   tsInit();const old=window.prev;render();old.callback('old');
   return window.__removed&&!tsTok&&window.prev!==old;
 }""")
 check('a replaced form ignores a late callback',ok and not errors);c.close()
 assert stored
 for variant in ['ok','badurl','wrongref','missing']:
  c,pg,errors=page(390,variant,stored if variant!='missing' else {},'card-return.html')
  if variant in ['ok','badurl']:
   pg.wait_for_selector('#email-code')
   check('one-time email input before Stripe '+variant,pg.locator('#email-code').get_attribute('autocomplete')=='one-time-code' and pg.evaluate('window.__nav.length')==0)
   check('masked delivery destination and resend cooldown '+variant,'q•••@example.test' in pg.inner_text('#card-status') and 'qa@example.test' not in pg.inner_text('#card-status') and pg.is_disabled('#resend-code'))
   pg.fill('#email-code','999999');pg.wait_for_selector('text=incorrect or expired')
   check('invalid code cannot navigate '+variant,pg.evaluate('window.__nav.length')==0)
   pg.evaluate("()=>{let c=new DataTransfer();c.setData('text/plain','012 345');document.querySelector('#email-code').dispatchEvent(new ClipboardEvent('paste',{clipboardData:c,cancelable:true}));}")
  if variant=='ok':
   pg.wait_for_function('window.__nav.length===1');ctx=pg.evaluate("JSON.parse(sessionStorage.getItem('ocq-card-67'))")
   check('start routes only to hosted Stripe and records return state',pg.evaluate('window.__nav[0]')=='https://checkout.stripe.com/g/pay/cs_live_synthetic_qa' and ctx['stage']=='return')
   c.close();c,pg,errors=page(390,'ok',{'ocq-card-67':json.dumps(ctx)},'card-return.html');pg.wait_for_selector('#card-check');check('pending never says Card saved','Card setup pending' in pg.locator('#card-status').inner_text() and 'Card saved' not in pg.locator('#card-status').inner_text());pg.evaluate('window.__saved=true');pg.click('#card-check');pg.wait_for_selector('#card-done');s=pg.locator('#card-status').inner_text()
   check('verified success confirms no charge and no card data','ending in' not in s and all(t in s for t in ['Card saved','107.84',"haven't been charged",'Accept it and we’ll confirm your start date']))
   check('verified success contains no raw card field',pg.locator('input').count()==0 and not errors)
  else:
   pg.wait_for_selector('#card-done');check(variant+' blocked safely without hosted navigation or false success',pg.evaluate('window.__nav.length')==0 and 'Card saved' not in pg.locator('#card-status').inner_text());
   if variant=='missing':check('missing capability makes no API call',pg.evaluate('window.__requests.length')==0)
  c.close()
 ctx=json.loads(stored['ocq-card-67']);ctx['stage']='return'
 c,pg,errors=page(390,'reconcile',{'ocq-card-67':json.dumps(ctx)},'card-return.html')
 pg.wait_for_selector('#card-check')
 check('verified recovery is one tap with no repeat email','Continue to Stripe' in pg.inner_text('#card-check') and pg.locator('input').count()==0 and pg.evaluate('window.__nav.length')==0)
 pg.click('#card-check');pg.wait_for_function('window.__nav.length===1')
 check('recovery navigates only on request',pg.evaluate("window.__requests.map(r=>r.action)") == ['check','start'] and pg.evaluate('window.__nav[0]')=='https://checkout.stripe.com/g/pay/cs_live_synthetic_qa' and not errors)
 c.close()
 # A tap during an automatic status check must neither disappear nor reopen a verified session.
 for width,saved in [(320,False),(390,True),(1280,False)]:
  c,pg,errors=page(width,'poll',{'ocq-card-67':json.dumps(ctx)},'card-return.html')
  pg.wait_for_selector('#card-resume')
  check(str(width)+' primary unfinished action returns to Stripe',pg.locator('#card-status button').first.inner_text()=='Return to Stripe' and pg.locator('#card-status .btn:not(.ghost)').count()==1 and pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
  pg.evaluate("()=>{window.__recheck();}");pg.wait_for_function("typeof window.__release==='function'")
  check(str(width)+' background check keeps controls stable',pg.locator('#card-resume').is_visible() and pg.locator('#card-check').inner_text()=='Check card status')
  pg.click('#card-resume')
  check(str(width)+' tap waits for the status response',pg.evaluate('window.__requests.length===2 && !window.__nav.length'))
  pg.evaluate("saved=>{window.__saved=saved;window.__release()}",saved)
  if saved:
   pg.wait_for_selector('#card-done')
   check('late verification wins without redirect',pg.locator('h1').inner_text()=='Card saved' and pg.evaluate('window.__requests.length===2 && !window.__nav.length') and not errors)
  else:
   pg.wait_for_function('window.__nav.length===1')
   check(str(width)+' one tap resumes without another code',pg.evaluate("window.__requests.map(q=>q.action)")==['check','check','start'] and not errors)
  c.close()
 # finish later from a genuinely pending context; no implication of provider cancellation.
 ctx=json.loads(stored['ocq-card-67']);ctx['stage']='return';c,pg,errors=page(390,'ok',{'ocq-card-67':json.dumps(ctx)},'card-return.html');pg.wait_for_selector('#card-defer');pg.click('#card-defer');pg.wait_for_selector('#card-done');check('finish later retains request and does not claim success','Your request is in' in pg.locator('#card-status').inner_text() and pg.evaluate("window.__requests.some(q=>q.action==='cancel')"));c.close();b.close()
print(f'{sum(ok for _,ok in checks)}/{len(checks)} v69 browser checks passed (origin/navigation simulated)')
sys.exit(0 if all(ok for _,ok in checks) else 1)
