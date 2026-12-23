#!/usr/bin/env python3
"""Test v65 receipt using real quote HTML/JS/CSS in an isolated Chromium document.
No site navigation, no outbound requests, no live data. The shell uses local content
because the hosted runner blocks test-origin navigation. Resources/HTTP are mocked;
this is not a substitute for the normal served-origin browser suite.
"""
import json,re,os, pathlib, sys
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[2]
P=json.loads((ROOT/'quote/prices.json').read_text())
html=(ROOT/'quote/index.html').read_text()
html=re.sub(r'<script\b[^>]*src="[^"]+"[^>]*></script>','',html)
html=re.sub(r'<link\b[^>]*>','',html)
# Load the production layout and style; local document has no URL origin.
css=(ROOT/'quote/app.css').read_text()
# Remove external-resource references (fonts/background images) in the test document only.
css=re.sub(r'url\([^)]*\)','none',css)
html=html.replace('</head>', '<style>'+css+'</style></head>')
# use only an in-memory mock, leaving real public prices and app logic unchanged
MOCK='''({prices,scenario}) => {
 window.__requests=[];
 window.fetch=async (url,opt={})=>{
  if(url==='prices.json') return new Response(JSON.stringify(prices),{headers:{'content-type':'application/json'}});
  if(url==='/api/quote?slots=1') return new Response(JSON.stringify({ok:false}));
  if(url!=='/api/quote') throw Error('Unexpected external request');
  const q=JSON.parse(opt.body||'{}');window.__requests.push(q);
  const j={ok:true,ref:q.ref,text:'off'};
  if(q.kind==='quote'&&scenario!=='off')j.onboarding='native-estimate-review';
  if(q.kind==='quote'&&scenario==='mismatch')j.ref='OCQ-000000-WRNG';
  if(q.kind==='quote'&&scenario==='pricing')j.visitHeld=true; // even contradictory mock receipt cannot suggest a booking
  return new Response(JSON.stringify(j),{headers:{'content-type':'application/json'}});
 };
}'''
checks=[]
def check(n,ok):
 checks.append((n,bool(ok)));print(('ok   ' if ok else 'FAIL ')+n,flush=True)
with sync_playwright() as p:
 args={'headless':True}
 if os.getenv('OC_CHROMIUM'): args['executable_path']=os.environ['OC_CHROMIUM']
 b=p.chromium.launch(**args)
 for scenario,width in [('on',390),('on',1280),('off',390),('mismatch',390),('pricing',390)]:
  label=f'{scenario}/{width}'
  c=b.new_context(viewport={'width':width,'height':800},service_workers='block')
  c.route('**/*',lambda route:route.abort())
  pg=c.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.set_content(html,wait_until='domcontentloaded')
  pg.evaluate(MOCK,{'prices':P,'scenario':scenario})
  for src in ['engine.js','quote/quote.js','quote/app.js']:
   pg.add_script_tag(content=(ROOT/src).read_text())
  pg.wait_for_selector('#app h2')
  if scenario=='on':
   # Full interaction for the new eligible mowing flow (no seeded selections).
   pg.click('[data-need=all]');pg.click('[data-tog=mow]');pg.click('#nextb');pg.wait_for_selector('#pc')
   pg.fill('#pc','V9P 2M9');pg.press('#pc','Enter')
   pg.click('.sz[data-pre=mow][data-i="1"]');pg.click('[data-first=mow][data-v="0"]')
   pg.click('[data-ask=lawnlook][data-v="open"]');pg.click('[data-ask=reach][data-v="yes"]')
   for _ in range(6):
    if pg.locator('#wh').count(): break
    pg.click('#nextb');pg.wait_for_timeout(100)
   pg.wait_for_selector('#wh');pg.select_option('#wh','As soon as possible');pg.click('#nextb')
   check(label+' full service selection and timing path',pg.locator('#req').count()==1)
  else:
   # Seed only prior selection answers for the targeted receipt variants.
   pg.evaluate('''(scenario)=>{S.pc='V9P 2M9';add('mow');const l=S.sel[0];l.q=5000;l.todo={size:false,first:false};l.first=false;l.freq='1w';S.ans={lawnlook:'open',reach:'yes'};S.c.wh=scenario==='pricing'?'Just getting prices for now':'As soon as possible';go('contact');}''',scenario)
  pg.wait_for_selector('#req')
  for k,v in {'nm':'Synthetic QA','ph':'250 555 0100','em':'qa@example.test','ad':'1 Test Road'}.items():pg.fill('#'+k,v)
  pg.click('#go');pg.wait_for_selector('#done',timeout=12000)
  text=pg.locator('#app').inner_text(); reqs=pg.evaluate('window.__requests.filter(q=>q.kind===\'quote\')');
  check(label+' exactly one synthetic enquiry',len(reqs)==1)
  check(label+' actual quote payload retained',len(reqs)==1 and reqs[0]['lines'][0]['id']=='mow' and reqs[0]['lines'][0]['price']==79)
  check(label+' no card field or checkout link',pg.locator('input[autocomplete^=cc-], a[href*="checkout.stripe.com"]').count()==0)
  check(label+' receipt follows server flag and reference',('Review your official estimate' in text)==(scenario=='on'))
  if scenario=='pricing':
   check(label+' pricing-only wording and no booking', 'Pricing enquiry only' in text and 'No visit or work has been booked' in text and 'Your first visit' not in text and 'Work begins' not in text and pg.locator('#ics').count()==0)
   check(label+' pricing-only payload no visit',reqs[0]['contact']['wh']=='Just getting prices for now' and not reqs[0].get('visit'))
  elif scenario=='on':
   check(label+' no payment taken and conditional acceptance', 'No payment has been taken' in text and 'accept the estimate' in text and 'confirm availability' in text)
  check(label+' no horizontal overflow',pg.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  check(label+' no page errors',not errors)
  pg.click('#again');check(label+' start over clears native receipt',pg.locator('#done').count()==0 and 'Review your official estimate' not in pg.locator('#app').inner_text())
  c.close()
 b.close()
print(f'{sum(ok for _,ok in checks)}/{len(checks)} passed')
sys.exit(0 if all(ok for _,ok in checks) else 1)
