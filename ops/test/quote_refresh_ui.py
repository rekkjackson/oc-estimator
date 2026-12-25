"""Isolated browser checks for instant quote service selection and the one-page mowing details."""
import os
from harness import attach, ORIGIN
from playwright.sync_api import sync_playwright

def exercise(browser, width):
    ctx = browser.new_context(viewport={'width':width,'height':800},has_touch=width<800,
                              timezone_id='America/Vancouver',service_workers='block')
    attach(ctx)
    errors, sent = [], []
    pg = ctx.new_page()
    pg.on('pageerror',lambda err: errors.append(str(err)))
    pg.on('request',lambda req: sent.append(req.url) if '/api/lawn-area' in req.url else None)
    pg.set_default_timeout(10000)
    def capture(key):
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"),(key,width)
        if os.getenv('OC_SHOTS'):
            pg.screenshot(path=os.path.join(os.environ['OC_SHOTS'],f'{width}-{key}.png'))
    def choose(field,val):
        pg.click(f'[data-ask="{field}"][data-v="{val}"]')
    pg.goto(ORIGIN+'quote/index.html')
    pg.wait_for_selector('[data-need=lawn]')
    assert pg.locator('.need').count()==6 and not pg.locator('#pc').count()
    capture('home')
    pg.click('[data-need=lawn]')
    assert pg.locator('.tile').first.get_attribute('data-tog')=='mow'
    pg.click('[data-tog=mow]')
    pg.click('#nextb')
    assert 'Lawn mowing' in pg.inner_text('.job-preview')
    pg.click('.job-preview [data-back]')
    assert pg.get_attribute('[data-tog=mow]','aria-pressed')=='true'
    pg.click('#nextb')
    pg.fill('#pc','V9')
    pg.press('#pc','Enter')
    assert pg.inner_text('#pcerr')
    pg.fill('#pc','V9P 2M9')
    pg.press('#pc','Enter')
    assert pg.locator('[data-pre=mow]').count()==4
    assert pg.locator('[data-yard]').count()==0
    pg.click('[data-pre=mow][data-i="0"]')
    assert '2,500' in pg.inner_text('.size-choice')
    pg.click('.size-choice')
    pg.click('[data-pre=mow][data-i="1"]')
    assert '5,000' in pg.inner_text('.size-choice')
    assert '$79.00' in pg.inner_text('#bar')
    assert not pg.locator('[data-first][aria-pressed=true]').count()
    pg.click('#nextb')
    assert pg.evaluate("document.activeElement.dataset.ask")=='lawnlook'
    choose('lawnlook','open')
    pg.click('#nextb')
    assert pg.evaluate("document.activeElement.dataset.ask")=='reach'
    choose('reach','yes')
    pg.click('#nextb')
    assert pg.evaluate("document.activeElement.dataset.first")=='mow'
    pg.click('[data-first=mow][data-v="0"]')
    assert pg.locator('[data-f=slope]').count()==3
    pg.click('[data-f=slope][data-v=steep]')
    assert '$82.95' not in pg.inner_text('#bar')
    pg.click('[data-f=slope][data-v=flat]')
    assert '$82.95' in pg.inner_text('#bar')
    pg.click('[data-freq=mow][data-v="2w"]')
    assert '$107.84' in pg.inner_text('#bar')
    capture('details')
    pg.click('#nextb')
    pg.wait_for_selector('#wh')
    assert '$107.84' in pg.inner_text('table.sum')
    capture('estimate')
    pg.go_back()
    pg.wait_for_selector('.size-choice')
    assert pg.get_attribute('[data-freq=mow][data-v="2w"]','aria-pressed')=='true'
    pg.click('.size-choice')
    pg.click('[data-exact=mow]')
    pg.fill('#q-mow','5k')
    pg.locator('#q-mow').blur()
    assert pg.get_attribute('#q-mow','aria-invalid')=='true'
    pg.click('[data-pre=mow][data-i="1"]')
    assert not pg.locator('#qerr-mow').count()
    pg.reload()
    pg.wait_for_selector('.size-choice')
    assert '$107.84' in pg.inner_text('#bar')
    pg.click('#nextb')
    pg.select_option('#wh',label='Just getting prices for now')
    pg.click('#nextb')
    pg.wait_for_selector('#ad')
    assert not pg.locator('#card-consent').count()
    capture('pricing-only')
    assert not errors and not sent,(errors,sent)
    ctx.close()
    print('Passed at',width)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('OC_CHROMIUM'))
    for width in (390,320,1280):
        exercise(browser,width)
    browser.close()
