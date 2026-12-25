"""Browser checks for the optional yard map. All requests are intercepted by harness.attach."""
import os
from harness import attach, ORIGIN
from playwright.sync_api import sync_playwright

def check_yard(b, width):
    c = b.new_context(viewport={'width':width,'height':820}, service_workers='block')
    attach(c)
    sent, scans, errors = [], [], []
    def lookup(route):
        scans.append(route.request.post_data_json)
        if len(scans) == 1:
            return route.fulfill(status=422,json={})
        route.fulfill(json={'open':6531,'plan':[[[30,10],[170,10],[170,190],[30,190]],[[50,76],[120,76],[120,100],[146,100],[146,146],[50,146]]]})
    def file(route):
        sent.append(route.request.post_data)
        route.fulfill(json={'ok':True})
    c.route('**/api/lawn-area',lookup)
    c.route('**/api/quote',file)
    pg = c.new_page()
    pg.on('pageerror',lambda e:errors.append(str(e)))
    pg.set_default_timeout(4500)
    def snap(name):
        assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), name
        assert pg.evaluate("!document.querySelector('dialog[open]') || document.querySelector('dialog[open]').scrollWidth <= document.querySelector('dialog[open]').clientWidth"), name
        if os.getenv('OC_SHOTS'):
            pg.wait_for_timeout(180)
            pg.screenshot(path=os.path.join(os.environ['OC_SHOTS'],str(width)+name+'.png'))
    pg.goto(ORIGIN+'quote/index.html')
    pg.wait_for_selector('[data-need=lawn]')
    snap('menu')
    pg.click('[data-need=lawn]')
    pg.click('[data-tog=mow]')
    pg.click('#nextb')
    pg.fill('#pc','V9P 2M9')
    pg.press('#pc','Enter')
    pg.wait_for_selector('[data-yard=mow]')
    snap('size')
    pg.click('[data-yard=mow]')
    snap('entry')
    pg.keyboard.press('Escape')
    pg.wait_for_selector('#yard',state='detached')
    assert not scans
    pg.click('[data-yard=mow]')
    pg.fill('#yard-address','123 Example Street')
    pg.press('#yard-address','Enter')
    pg.wait_for_selector('#yard .err:has-text("No clear match")')
    pg.click('#yard form button')
    pg.wait_for_selector('.yard-apply')
    assert pg.is_disabled('.yard-apply')
    pg.click('[data-share-pct="50"]')
    assert '3,266' in pg.inner_text('.yard-apply')
    snap('map')
    pg.click('.yard-change')
    pg.click('#yard form button')
    pg.wait_for_selector('.yard-apply')
    assert pg.is_disabled('.yard-apply')
    pg.click('[data-share-pct="75"]')
    pg.click('.yard-apply')
    assert pg.input_value('#q-mow')=='4898'
    assert '4,898' in pg.inner_text('[data-yard=mow]')
    assert pg.evaluate('yardMirror()')=='123 Example Street'
    assert 'Example Street' not in pg.evaluate('JSON.stringify(sessionStorage)')
    assert not pg.is_visible('[data-pre=mow][data-i="1"]')
    snap('used')
    pg.click('.yard-other summary')
    assert pg.is_visible('[data-pre=mow][data-i="1"]')
    pg.click('.yard-other summary')
    pg.fill('#q-mow','1800')
    pg.locator('#q-mow').blur()
    pg.wait_for_selector('[data-yard=mow]:has-text("Scan my yard")')
    assert pg.input_value('#q-mow')=='1800'
    assert not pg.evaluate('yardMirror()')
    pg.click('[data-pre=mow][data-i="1"]')
    assert pg.evaluate('S.sel[0].q')==5000
    pg.goto(ORIGIN+'quote/index.html?s=mow&pc=V9K1A1')
    pg.wait_for_selector('[data-pre=mow]')
    assert pg.locator('[data-yard]').count()==0
    for service in ('aerate','fert','lawnreno','drainage'):
        pg.goto(ORIGIN+'quote/index.html?s='+service+'&pc=V9P2M9')
        pg.wait_for_selector('#nextb')
        if service in ('aerate','fert'):
            pg.wait_for_selector('[data-yard='+service+']')
        else:
            assert not pg.locator('[data-yard]').count(), service
    assert scans==[{'address':'123 Example Street'}]*3
    pg.goto(ORIGIN+'quote/index.html?s=mow&pc=V9P2M9')
    pg.click('[data-yard=mow]')
    pg.fill('#yard-address','123 Example Street')
    pg.press('#yard-address','Enter')
    pg.click('[data-share-pct="75"]')
    pg.click('.yard-apply')
    pg.click('[data-first=mow][data-v="0"]')
    for field, value in [('lawnlook','open'),('reach','yes')]:
        pg.click(f'[data-ask={field}][data-v="{value}"]')
    for _ in range(5):
        if pg.locator('#ad').count(): break
        if pg.locator('#wh').count():
            pg.select_option('#wh',label="Just getting prices for now")
        pg.click('#nextb')
        pg.wait_for_timeout(180)
    assert pg.input_value('#ad')=='123 Example Street'
    assert not pg.locator('#card-consent').count()
    assert pg.evaluate("lines()[0].q") == 4898
    assert '4,898' in pg.evaluate("chosen(lines())[0]")
    assert 'customer-selected grass coverage' in pg.evaluate("chosen(lines())[0]")
    assert scans==[{'address':'123 Example Street'}]*4
    assert all('Example Street' not in (r or '') for r in sent)
    assert not errors, errors
    c.close()
    print(width, 'pass')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('OC_CHROMIUM'))
    for w in [390,320,1280]:
        check_yard(browser,w)
    browser.close()
