"""Offline regression checks for mixed enquiries, free visits and failed submissions."""
import json, os
from pathlib import Path
from harness import attach, ORIGIN
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
prices = json.loads((root / 'quote/prices.json').read_text())
prices['online']['turnstileSiteKey'] = ''
for file in ('app.js', 'commercial.js'):
    src = (root / 'quote' / file).read_text()
    assert 'location.href = mailto' not in src and 'mailto(subject' not in src

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.getenv('OC_CHROMIUM') or None)
    for commercial in (False, True):
        for width, failure in [(320,'network'), (390,503), (1280,429)]:
            ctx = b.new_context(viewport={'width':width,'height':800}, service_workers='block')
            attach(ctx)
            ctx.route('**/prices.json*',lambda r:r.fulfill(json=prices))
            ctx.route('**/api/card-setup*',lambda r:r.fulfill(json={'enabled':True}))
            sent, errors = [], []
            def post(route):
                if route.request.method != 'POST':
                    return route.fulfill(json={'ok':False})
                q = route.request.post_data_json
                if q.get('kind') == 'visit':
                    return route.fulfill(json={'ok':True})
                sent.append(q)
                if failure=='network':
                    return route.abort()
                if failure:
                    return route.fulfill(status=failure,json={'ok':False,'error':'unavailable'})
                return route.fulfill(json={'ok':True,'ref':q['ref'],'visitHeld':False,'inArea':True})
            ctx.route('**/api/quote*',post)
            pg=ctx.new_page()
            pg.set_default_timeout(12000)
            pg.on('pageerror',lambda e:errors.append(str(e)))
            path='commercial.html' if commercial else 'index.html'
            pg.goto(ORIGIN+'quote/'+path+'?utm_source=website&utm_medium=referral&utm_campaign=instant_quote')
            if commercial:
                pg.click('[data-many=wants] button:first-child')
                pg.click("details.more summary")
            else:
                pg.wait_for_selector('#app h2')
                pg.evaluate("""() => {
                  S.pc='V9P 2M9'; add('mow'); add('drainage');
                  Object.assign(S.sel[0],{q:5000,todo:{size:false,first:false},first:false,freq:'1w'});
                  S.ans={lawnlook:'open',reach:'yes'};
                  S.slots=OCQ.visitWindows(P).map(w=>({...w,left:1}));go('book');
                }""")
                pg.locator('.vw [data-visit]').first.click()
                pg.select_option('#wh','As soon as possible')
                pg.click('#nextb')
                assert 'site visit is free' in pg.inner_text('#acceptance-info')
                assert not pg.locator('#card-consent').count()
                assert pg.inner_text('#go') == 'Request quote & free visit'
            values = {'nm':'Offline Check','em':'qa@example.test','ad':'1 QA Road','nt':'Keep this note'}
            for k,v in values.items():
                pg.fill('#'+k,v)
            before=pg.url
            pg.click('#go')
            pg.wait_for_function("() => !document.querySelector('#go').disabled && document.querySelector('#err').innerText.includes('reference')")
            assert pg.url==before and not pg.locator('#done:visible').count()
            assert len(sent)==(1 if failure==429 else 2)
            assert not pg.locator('#err a[href^="mailto:"]').count()
            assert all(pg.input_value('#'+k)==v for k,v in values.items())
            assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth")
            if not commercial:
                assert sent[0]['visit'] and {l['id'] for l in sent[0]['lines']}=={'mow','drainage'}
                assert not sent[0].get('cardConsent') and sent[0]['lines'][0]['price']==79
            label=str(failure)
            failure=None
            pg.click('#go')
            pg.wait_for_selector('#done')
            assert len({q['ref'] for q in sent})==1 and sent[0]['ref'] in pg.inner_text('#done')
            if not commercial:
                assert sent[0]['visit']==sent[-1]['visit'] and 'Before paid work' in pg.inner_text('#app')
                assert not pg.locator('#ics').count()
            assert not errors, errors
            print('ok',path,width,label,'retry with original reference')
            ctx.close()
    b.close()

