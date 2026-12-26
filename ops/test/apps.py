#!/usr/bin/env python3
"""Browser tests for the Lockup equipment app and a load check of the Payroll Manager app. Exit 1 on any failure.
   python3 ops/test/apps.py        (no passcode needed: neither app holds price data)"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import attach, ORIGIN
from playwright.sync_api import sync_playwright

FAILS, CHECKS = [], [0]


def check(name, ok, detail=''):
    CHECKS[0] += 1
    if not ok:
        FAILS.append(f'{name}: {detail}')
        print('  FAIL', name, detail)


def page(p, W, H, touch=True):
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': W, 'height': H}, service_workers='block', has_touch=touch, timezone_id='America/Vancouver')
    attach(c)
    pg = c.new_page()
    pg.set_default_timeout(8000)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.on('dialog', lambda d: d.accept('5200') if d.type == 'prompt' else d.accept())
    return b, pg, errs


def overflow(pg):
    return pg.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")


def toast(pg):
    return pg.evaluate("(()=>{const t=document.querySelector('#toast');return t&&!t.hidden?t.textContent:''})()")


def lockup(p):
    b, pg, errs = page(p, 1280, 800, False)
    pg.goto(ORIGIN + 'lockup/index.html')
    pg.wait_for_selector('.tile', timeout=15000)
    go = lambda v: (pg.locator(f'#nav [data-go={v}]').click(), pg.wait_for_timeout(250))
    # add and audit a piece of equipment from the quick list
    go('setup')
    pg.locator('[data-quick="0"]').click(); pg.wait_for_timeout(300)
    pg.fill('#fName', 'Test trimmer'); pg.fill('#fMake', 'Stihl')
    pg.locator('#assetForm button[type=submit]').click(); pg.wait_for_timeout(400)
    go('fleet')
    check('equipment added', pg.locator('.tile .nm', has_text='Test trimmer').count() == 1)
    # report a problem: needs a name first
    go('board')
    pg.locator('[data-act=report]').first.click(); pg.wait_for_timeout(300)
    check('report asks who you are first', pg.locator('#sheet [data-person]').count()>0)
    pg.locator('#sheet [data-person]').first.click()
    pg.locator('[data-repfor]', has_text='Test trimmer').click(); pg.wait_for_timeout(300)
    pg.locator('[data-prob]').first.click(); pg.locator('#repForm button[type=submit]').click(); pg.wait_for_timeout(400)
    go('board')
    check('problem shows on the board', pg.locator('[data-col=reported] .card', has_text='Test trimmer').count() == 1)
    # Hold until Derek sets a local PIN, even with drag and drop.
    pg.locator('[data-col=reported] .card', has_text='Test trimmer').click()
    check('cannot skip approval', pg.locator('[data-move$="|done"]').count()==0)
    pg.locator('[data-move$="|approval"]').click()
    pg.locator('[data-move$="|done"]').click()
    check('unset PIN keeps equipment on hold', 'locked' in toast(pg).lower())
    pg.keyboard.press('Escape')
    go('setup'); pg.fill('#pin1', '4821'); pg.locator('[data-act=setPin]').click(); pg.wait_for_timeout(400)
    go('board'); pg.locator('[data-col=approval] .card', has_text='Test trimmer').click()
    pg.locator('[data-move$="|done"]').click()
    check('release PIN box is masked', pg.locator('#pinAsk input[type=password]').count() == 1)
    pg.fill('#pinIn', '0000'); pg.locator('#pinAsk button[type=submit]').click(); pg.wait_for_timeout(400)
    check('wrong PIN does not release', pg.evaluate("document.querySelector('#pinAsk')===null") and 'wrong' in toast(pg).lower(), toast(pg))
    pg.locator('[data-move$="|done"]').click(); pg.wait_for_timeout(300)
    pg.fill('#pinIn', '4821'); pg.locator('#pinAsk button[type=submit]').click(); pg.wait_for_timeout(500)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('right PIN releases', pg.locator('[data-col=done] .card', has_text='Test trimmer').count() == 1)
    # truck check: an evening check must not count for the next morning
    go('checkin'); pg.locator('[data-who]').first.click(); pg.wait_for_timeout(200)
    pg.locator('.tile[data-act=truckcheck]').first.click(); pg.wait_for_timeout(300)
    pg.locator('[data-act=allok]').click(); pg.locator('#ckForm button[type=submit]').click(); pg.wait_for_timeout(400)
    check('truck check counted today', '1 of' in pg.locator('h2', has_text='truck checks').text_content())
    stale = pg.evaluate("""(()=>{ const y=new Date(Date.now()-864e5); y.setHours(20,30,0,0); S.checks.forEach(c=>{c.at=y.toISOString();}); render(); return document.querySelector('h2 small') ? [...document.querySelectorAll('h2')].find(h=>/truck checks/.test(h.textContent)).textContent : ''; })()""")
    check("yesterday evening's check does not count today", '0 of' in stale, stale)
    # stock and stored materials
    go('stock'); pg.locator('[data-act=addStock]').click(); pg.wait_for_timeout(300)
    pg.fill('#sName', 'Trimmer line'); pg.fill('#stockForm [name=onHand]', '3'); pg.fill('#stockForm [name=min]', '2')
    pg.locator('#stockForm button[type=submit]').click(); pg.wait_for_timeout(400)
    pg.locator('[data-take]').first.click(); pg.wait_for_timeout(300)
    check('taking stock lowers the count and flags low', 'low' in toast(pg).lower() and pg.locator('tr.low').count() == 1, toast(pg))
    check('shopping list offered when low', pg.locator('[data-act=shopping]').count() == 1)
    go('materials'); pg.locator('[data-act=addMat]').click(); pg.wait_for_timeout(300)
    pg.fill('#mName', 'Allan Block'); pg.fill('#matForm [name=qty]', '40'); pg.locator('#matForm button[type=submit]').click(); pg.wait_for_timeout(400)
    pg.locator('[data-mat]').first.click(); pg.wait_for_timeout(300)
    pg.fill('#uQty', '15'); pg.fill('#uJob', 'Test job'); pg.locator('[data-usemat]').click(); pg.wait_for_timeout(400)
    check('using stored material lowers the count', '25' in pg.locator('[data-mat] .qty').first.text_content())
    # typing is not wiped by a background refresh
    go('setup'); pg.fill('#newCrew', 'Half typed'); pg.focus('#newCrew'); pg.evaluate("render(true)")
    check('background refresh keeps what is being typed', pg.input_value('#newCrew') == 'Half typed')
    # sync keeps edits made while an upload is in flight (GitHub replaced by a slow fake)
    kept = pg.evaluate("""(async()=>{ L.repo='x/y'; L.token='t'; let stored=null;
      window.fetch=async(u,o={})=>{ const J=(s,b)=>new Response(JSON.stringify(b),{status:s,headers:{'content-type':'application/json'}});
        if(!String(u).includes('/contents/lockup.json')) return J(200,{private:true});
        if((o.method||'GET')==='GET') return stored?J(200,{sha:'s1',content:btoa(unescape(encodeURIComponent(stored)))}):J(404,{});
        await new Promise(r=>setTimeout(r,400)); stored=decodeURIComponent(escape(atob(JSON.parse(o.body).content))); return J(200,{content:{sha:'s2'}}); };
      const p=syncNow(false); await new Promise(r=>setTimeout(r,150));
      S.stock[0].onHand=99; touch(S.stock[0]); S.updatedAt=now();          // an edit while the upload is in flight
      S.materials.push(touch({id:'during',name:'Added during sync',qty:1,unit:'each',at:now()}));
      await p; return [S.stock[0].onHand, S.materials.some(m=>m.id==='during'), L.syncErr||'']; })()""")
    check('edits made during a sync are kept', kept[0] == 99 and kept[1] is True, str(kept))
    check('lockup: no script errors', not errs, '; '.join(errs))
    # every view fits a phone, a laptop and the TV
    for W, H in ((390, 844), (1280, 800), (1920, 1080)):
        pg.set_viewport_size({'width': W, 'height': H})
        for v in ('fleet', 'board', 'checkin', 'stock', 'materials', 'setup'):
            pg.evaluate(f"go('{v}')"); pg.wait_for_timeout(200)
            check(f'lockup {v} fits {W} px', overflow(pg) <= 0, f'overflow {overflow(pg)}')
    # TV mode: both pages fit one screen with nothing cut off
    pg.set_viewport_size({'width': 1920, 'height': 1080})
    for i, name in ((0, 'fleet'), (1, 'board')):
        pg.evaluate(f"location.hash='tv'; tvPage={i}; render()"); pg.wait_for_timeout(400)
        over = pg.evaluate("[document.documentElement.scrollHeight-innerHeight, document.documentElement.scrollWidth-innerWidth]")
        check(f'TV {name} page fits 1920x1080', over[0] <= 2 and over[1] <= 0, str(over))
        pg.screenshot(path=f'/tmp/lockup_tv_{name}.png')
    crowded = pg.evaluate("""(()=>{ const a=S.assets[0]; for(let i=0;i<40;i++) S.orders.push({id:'x'+i,assetId:a.id,title:'Problem number '+i+' with a long description here',detail:'',safety:i%5===0,stage:['reported','tagged','repair','testing','approval'][i%5],by:'Shaun',at:now(),updatedAt:now(),log:[]});
      location.hash='tv'; const seen=new Set(); let fits=true;
      for(let p=1;p<=4;p++){
        tvPage=p; render(); const cards=document.querySelectorAll('.screenGrid article');
        for(const card of cards){
          const m=card.innerText.match(/Problem number ([0-9]+)/); if(m)seen.add(m[1]);
          if(card.getBoundingClientRect().bottom>innerHeight || card.scrollHeight>card.clientHeight+1)fits=false;
        }
        if(seen.size===40)break;
      }
      return [document.documentElement.scrollHeight-innerHeight,seen.size,fits]; })()""")
    check('TV pages cover all 40 open cards without overflow', crowded[0]<=2 and crowded[1]==40 and crowded[2], str(crowded))
    pg.screenshot(path='/tmp/lockup_tv_crowded.png')
    b.close()


def payroll(p):
    for W, H in ((390, 844), (1280, 800)):
        b, pg, errs = page(p, W, H)
        pg.goto(ORIGIN + 'payroll/index.html'); pg.wait_for_timeout(1200)
        check(f'payroll app opens at {W} px', 'Payroll Manager' in pg.evaluate("document.body.innerText") and overflow(pg) <= 0 and not errs, '; '.join(errs))
        b.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        for name, fn in (('lockup', lockup), ('payroll', payroll)):
            n0, f0 = CHECKS[0], len(FAILS)
            try:
                fn(p)
            except Exception as e:
                check(name + ' ran to the end', False, str(e).split('\n')[0][:300])
            print(f'{name}: {CHECKS[0] - n0} checks, {len(FAILS) - f0} failed', flush=True)
    print(json.dumps({'checked': CHECKS[0], 'failed': len(FAILS)}))
    sys.exit(1 if FAILS else 0)
