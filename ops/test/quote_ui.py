#!/usr/bin/env python3
"""Browser checks for the website quote page (step by step, Dec 2026). Exit 1 on any failure.
   python3 ops/test/quote_ui.py        (no passcode needed: the page uses the public price list)
   Requests to /api/quote are answered here (nothing leaves the machine); sent requests are captured and checked."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import attach, ORIGIN
from playwright.sync_api import sync_playwright

FAILS, CHECKS = [], [0]
PRICES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../quote/prices.json'), encoding='utf8'))
FREE_VISITS = bool(PRICES['online'].get('assessFree'))
RANGES = PRICES.get('ranges', {})
OFF = {o['id']: o for o in PRICES['offerings']}


def check(name, ok, detail=''):
    CHECKS[0] += 1
    if not ok:
        FAILS.append(f'{name}: {detail}')
        print('  FAIL', name, str(detail)[:400])


def money0(v):
    return '$' + f'{round(v):,}'


def open_quote(p, query='', W=390, H=800, keep_pc=None, text=None):
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': W, 'height': H}, service_workers='block', has_touch=True, timezone_id='America/Vancouver')
    attach(c)
    sent = []

    def api(route):
        req = route.request
        if req.method == 'POST':
            body = json.loads(req.post_data or '{}')
            sent.append(body)
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(dict({'ok': True, 'ref': body.get('ref', '')}, **({'text': text} if text and body.get('kind') == 'quote' else {}))))
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': False}))
    c.route('**/api/quote*', api)
    if keep_pc:
        c.add_init_script(f"localStorage.setItem('ocq-postal-1', '{keep_pc}')")
    pg = c.new_page()
    pg.set_default_timeout(8000)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.goto(ORIGIN + 'quote/index.html' + query)
    pg.wait_for_selector('#app h2')
    return b, pg, errs, sent


def h2(pg):
    return pg.locator('#app h2').first.inner_text()


def nxt(pg, wait=350):
    pg.click('#nextb', force=True)   # force: a Next that is not ready yet (aria-disabled) still explains why when tapped
    pg.wait_for_timeout(wait)


def step_label(pg):
    return pg.inner_text('.stepn')


def fits(pg):
    return pg.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0


with sync_playwright() as p:
    # 1 the start: six problem tiles, nothing asked yet, Next waits for a service
    b, pg, errs, sent = open_quote(p)
    check('start: "What’s your Outside Concept?", six photo choices, banner shown', 'Outside Concept?' in pg.inner_text('.hero h1') and 'Outside Concept' in h2(pg) and pg.locator('.need').count() == 6 and pg.locator('.hero').is_visible())
    check('start: no step counter before a choice is made', pg.locator('.stephd').is_hidden() and pg.locator('.prog').is_hidden())
    check('start: no postal code asked on the first screen', pg.locator('#pc').count() == 0)
    check('start: no Next until a service is picked', pg.locator('#bar').is_hidden())
    pg.click('[data-need=season]')
    pg.wait_for_timeout(200)
    check('season: three services and the package', pg.locator('.tile').count() == 3 and pg.locator('.pkg').count() == 1)
    check('season: banner hidden once inside', not pg.locator('.hero').is_visible())
    pg.click('.pkg')
    pg.wait_for_timeout(200)
    check('package picks mowing, garden care and cleanup', pg.inner_text('#bar').startswith('3 services'), pg.inner_text('#bar'))
    nxt(pg)
    check('step 2: where is the property', 'Where is the property' in h2(pg) and pg.locator('#pc').count() == 1, h2(pg))
    nxt(pg)
    check('step 2: Next without a postal code asks for one', 'Please enter your postal code' in pg.inner_text('#pcerr') and 'Where is the property' in h2(pg))
    pg.fill('#pc', 'V9P 2M9')
    pg.wait_for_timeout(150)
    check('step 2: area named as you type', 'Parksville' in pg.inner_text('#area'), pg.inner_text('#area'))
    pg.press('#pc', 'Enter')
    pg.wait_for_timeout(350)
    check('step 3: one service at a time', h2(pg).startswith('Lawn mowing') and '1 of 4' in h2(pg), h2(pg))
    check('step 3: mowing shows its price, size pictures, how often and first cut', pg.locator('.sz').count() == 4 and pg.locator('[data-freq]').count() == 2 and pg.locator('[data-first]').count() == 2 and re.search(r'\$\d+\.\d\d', pg.inner_text('#c-mow .price')))
    before = pg.inner_text('#c-mow .price')
    pg.click('.sz[data-pre=mow][data-i="2"]')
    pg.wait_for_timeout(500)
    check('step 3: a bigger lawn raises the price, and stays on the screen (more to answer)', pg.inner_text('#c-mow .price') != before and h2(pg).startswith('Lawn mowing'))
    check('sizes: pictures load', pg.evaluate("[...document.querySelectorAll('.sz img')].every(i => i.complete && i.naturalWidth > 0)"))
    check('sizes: fits a phone', fits(pg))
    nxt(pg)
    check('garden care: a typical per-visit range, not an instant price', h2(pg).startswith('Garden care') and 'typical, plus GST, per visit' in pg.inner_text('#c-gardencare') and pg.locator('#c-gardencare .tier').count() == 0, pg.inner_text('#c-gardencare')[:300])
    r = RANGES['gardencare'][1]
    check('garden care: the range is the price list\'s for the size shown', f'{money0(r[0])} to {money0(r[1])}' in pg.inner_text('#c-gardencare .price'), pg.inner_text('#c-gardencare .price'))
    pg.click('[data-pre=gardencare][data-i="0"]')
    pg.wait_for_timeout(700)
    check('garden care: a size picture on a size-only screen moves straight on', h2(pg).startswith('Seasonal cleanup'), h2(pg))
    check('cleanup: spring and fall already chosen by the package, asked before the size', pg.locator('[data-times=cleanup][data-v="2"]').get_attribute('aria-pressed') == 'true'
          and pg.evaluate("document.querySelector('[data-times=cleanup]').getBoundingClientRect().top < document.querySelector('.szs').getBoundingClientRect().top"))
    rc = RANGES['cleanup'][1]
    check('cleanup: both visits in the range', f'{money0(rc[0] * 2)} to {money0(rc[1] * 2)}' in pg.inner_text('#c-cleanup .price') and 'both visits' in pg.inner_text('#c-cleanup .price'), pg.inner_text('#c-cleanup .price'))
    check('cleanup: no level asked (at the visit)', pg.locator('#c-cleanup .tier').count() == 0)
    nxt(pg)
    check('yard questions come last, only for priced services', 'quick questions about your yard' in h2(pg) and pg.locator('[data-f=condition]').count() == 0 and pg.locator('[data-f=slope]').count() == 3, h2(pg))
    nxt(pg)
    page = pg.inner_text('#app')
    check('step 4: your price, one line each', 'Your price' in h2(pg) and pg.locator('.pline').count() == 3, page[:400])
    check('step 4: mowing exact, garden care and cleanup as ranges', re.search(r'Lawn mowing[\s\S]*\$\d+\.\d\d', page) and f'{money0(RANGES["gardencare"][0][0])} to {money0(RANGES["gardencare"][0][1])}' in page and 'both visits' in page, page[:600])
    check('step 4: totals with GST for the instant part', 'Each visit' in pg.inner_text('table.sum') and 'GST' in pg.inner_text('table.sum'))
    check('step 4: emailing the quote is one small link', pg.locator('#em0').count() == 0 and pg.locator('[data-emopen]').count() == 1)
    check('step counter: six steps when there are details', 'of 6' in step_label(pg), step_label(pg))
    pg.click('.pline [data-edit="1"]')
    pg.wait_for_timeout(300)
    check('Change on a line opens that service', h2(pg).startswith('Garden care'), h2(pg))
    pg.go_back()
    pg.wait_for_timeout(300)
    check('the phone\'s Back button steps back', 'Your price' in h2(pg), h2(pg))
    nxt(pg)
    check('step 5: visit times and a season start', 'When can we come by' in h2(pg) and pg.locator('.vbtn').count() > 2 and 'season plan to start' in pg.inner_text('#app'))
    pg.locator('.vbtn:not(.none)').first.click()
    pg.wait_for_timeout(200)
    nxt(pg)
    check('step 6: your details, postal code not asked again', 'Your details' in h2(pg) and pg.locator('#pc2').count() == 0 and 'V9P 2M9' in pg.inner_text('#req') and pg.locator('#bar').is_hidden())
    check('step 6: source question not answered for them', pg.locator('#hr').input_value() == '')
    pg.fill('#nm', 'Test Person')
    pg.fill('#ph', '250 555 0100')
    pg.fill('#ad', '1 Test Rd')
    pg.wait_for_timeout(4200)   # the filer refuses sends faster than 4 s
    pg.click('#go')
    pg.wait_for_selector('#done', timeout=15000)
    q = [s for s in sent if s.get('kind') == 'quote']
    check('sent: one request filed', len(q) == 1, [s.get('kind') for s in sent])
    if q:
        L = {l['id']: l for l in q[0]['lines']}
        check('sent: mowing priced, garden care and cleanup as site visits with their ranges', L['mow']['kind'] == 'priced' and L['gardencare']['kind'] == 'siteVisit' and L['gardencare']['range'] == RANGES['gardencare'][0]
              and L['cleanup']['kind'] == 'siteVisit' and L['cleanup']['times'] == 2 and L['cleanup']['range'] == [rc[0] * 2, rc[1] * 2], q[0]['lines'])
        check('sent: the visit window and the season start', q[0]['visit'] and q[0]['contact']['wh'].startswith('Start of the season') and q[0]['contact']['pc'] == 'V9P 2M9', [q[0]['visit'], q[0]['contact']])
        check('sent: office text names the ranges shown', 'customer was shown a typical' in q[0]['text'], q[0]['text'][-600:])
    check('done: calendar link for the visit', pg.locator('#ics').count() == 1 and pg.locator('#ics').get_attribute('href').startswith('data:text/calendar'))
    visits = [s for s in sent if s.get('kind') == 'visit']
    check('steps: recorded as flow 2 with no personal fields', visits and all(v.get('flow') == 2 for v in visits) and not any('V9P' in json.dumps(v) or 'Test Person' in json.dumps(v) for v in visits) and visits[-1]['stage'] == 'sent', [(v.get('stage'), v.get('flow')) for v in visits])
    check('no page errors (season plan)', not errs, '; '.join(errs))
    b.close()

    # 2 a website link naming services, postal code remembered on this device: straight to the details
    b, pg, errs, sent = open_quote(p, '?s=hedge,shrubs&src=web-shrubs', keep_pc='V9P 2M9', text='sent')
    check('link: opens on the first linked service', h2(pg).startswith('Hedge trimming') and '1 of 2' in h2(pg), h2(pg))
    rh = RANGES.get('hedge')
    if rh:
        check('link: photo-priced hedge shows its typical range', f'{money0(rh[1][0])} to {money0(rh[1][1])}' in pg.inner_text('#c-hedge .price'), pg.inner_text('#c-hedge .price'))
    check('link: a Not sure choice for photo-priced work', pg.locator('[data-unsure=hedge]').count() == 1)
    check('link: fits a phone', fits(pg))
    pg.click('[data-unsure=hedge]')
    pg.wait_for_timeout(700)
    pg.click('[data-unsure=shrubs]')
    pg.wait_for_timeout(700)
    page = pg.inner_text('#app')
    check('link: Not sure moves on and reads "size to measure"', 'Your price' in h2(pg) and 'size to measure' in page, page[:400])
    nxt(pg)
    check('link: photos explained at booking, no visit picker', 'priced from photos' in pg.inner_text('#app') and pg.locator('.vbtn').count() == 0, pg.inner_text('#app')[:400])
    nxt(pg)
    pg.fill('#nm', 'Test Person')
    pg.fill('#ph', '250 555 0100')
    pg.fill('#ad', '1 Test Rd')
    pg.wait_for_timeout(4200)
    pg.click('#go')
    pg.wait_for_selector('#done', timeout=15000)
    page = pg.inner_text('#app')
    check('done: says we just texted from the office number, reply there with photos', 'texted you from (778) 909-1136' in page and 'reply to our text with 3–4 photos' in page.lower() and 'Text photos now' not in page, page[:600])
    check('no page errors (link)', not errs, '; '.join(errs))
    b.close()

    # 3 projects: no questions, "most start around", free visit; outside the instant area too
    b, pg, errs, sent = open_quote(p, '?s=patio,walkway&src=web-patio', keep_pc='V9T 1A1')
    page = pg.inner_text('#app')
    check('projects: straight to the price (nothing to measure)', 'Your price' in h2(pg) and pg.locator('.sz, .tier').count() == 0, h2(pg))
    check('projects: patio shows "most start around", walkway priced at the visit', f'Most start around {money0(OFF["patio"]["startsAt"])}' in page and 'Priced at your free site visit' in page, page[:600])
    check('projects: step counter skips the details step', 'of 5' in step_label(pg), step_label(pg))
    nxt(pg)
    nxt(pg)
    page = pg.inner_text('#app')
    if FREE_VISITS:
        check('projects: booked as a free site visit, no fee', 'Book my free site visit' in page and '$45' not in page and 'assessment' not in page.lower(), page[-800:])
    check('no page errors (projects)', not errs, '; '.join(errs))
    b.close()

    # 4 outside the instant-price area: maintenance is priced from photos, never an instant price
    b, pg, errs, sent = open_quote(p, '?s=mow', keep_pc='V9T 1A1')
    check('far mowing: priced from photos, no dollar price', 'Priced from photos' in pg.inner_text('#c-mow .price') and '$' not in pg.inner_text('#c-mow .price'), pg.inner_text('#c-mow .price'))
    check('no page errors (far)', not errs, '; '.join(errs))
    b.close()

    # 5 the exact size is one tap away; a reload keeps the screen and the choices
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    check('exact box tucked away until asked', pg.locator('[data-q=aerate]').count() == 0)
    pg.click('[data-exact=aerate]')
    pg.wait_for_timeout(300)
    check('exact box opens with the figure focused', pg.evaluate("document.activeElement && document.activeElement.dataset.q === 'aerate'"))
    pg.fill('[data-q=aerate]', '6100')
    pg.keyboard.press('Tab')
    pg.wait_for_timeout(300)
    check('an exact figure clears the picked card and keeps the box open', pg.locator('.sz[aria-pressed=true]').count() == 0 and pg.locator('[data-q=aerate]').input_value() == '6100')
    pg.reload()
    pg.wait_for_selector('#app h2')
    pg.wait_for_timeout(300)
    check('reload keeps the screen and the size', h2(pg).startswith('Core aeration') and pg.locator('[data-q=aerate]').input_value() == '6100', h2(pg))
    check('no page errors (exact)', not errs, '; '.join(errs))
    b.close()

    # 6 a follow-up link reopens the same quote on the price screen
    b, pg, errs, sent = open_quote(p, '?r=mow.X.5000.2w.1.0~cleanup.F.2500.1w.2.1&src=followup', keep_pc='V9P 2M9')
    page = pg.inner_text('#app')
    check('follow-up link: price screen, welcome back, both services', 'Your price' in h2(pg) and 'Welcome back' in page and pg.locator('.pline').count() == 2, page[:300])
    check('no page errors (follow-up)', not errs, '; '.join(errs))
    b.close()

print(f'quote page: {CHECKS[0]} checks, {len(FAILS)} failed')
sys.exit(1 if FAILS else 0)
