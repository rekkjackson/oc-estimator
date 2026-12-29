#!/usr/bin/env python3
"""Browser checks for the website quote page (step by step, Dec 2026). Exit 1 on any failure.
   python3 ops/test/quote_ui.py        (no passcode needed: the page uses the public price list)
   Requests to /api/quote are answered here (nothing leaves the machine); sent requests are captured and checked."""
import json, os, re, sys
from urllib.parse import parse_qsl, urlencode, urlsplit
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
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(dict({'ok': True, 'ref': body.get('ref', ''), 'visitHeld': bool(body.get('visit'))}, **({'text': text} if text and body.get('kind') == 'quote' else {}))))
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


def ans(pg, *pairs):
    for q, v in pairs:
        pg.click(f'[data-ask={q}][data-v="{v}"]')
        pg.wait_for_timeout(120)


def step_label(pg):
    return pg.inner_text('.stepn')


def fits(pg):
    return pg.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0


with sync_playwright() as p:
    # 1 the start: six problem tiles, nothing asked yet, Next waits for a service
    b, pg, errs, sent = open_quote(p)
    check('start: "What’s your Outside Concept?", six photo choices, banner shown', 'Outside Concept?' in pg.inner_text('.hero h1') and 'Outside Concept' in h2(pg) and pg.locator('.need').count() == 6 and pg.locator('.hero').is_visible())
    pg.wait_for_function("[...document.querySelectorAll('.need img')].every(i => i.complete)", timeout=10000)
    check('start: the six photos are our edited job photos, loaded, each with a focus point', pg.evaluate("[...document.querySelectorAll('.need img')].every(i => i.src.includes('/img/work/') && i.src.endsWith('.webp') && i.naturalWidth >= 500 && i.style.objectPosition)"))
    import json as _j
    _o = _j.load(open('quote/prices.json'))
    check('photos: every service photo is a 4:3 edited job photo that exists', all(o['img'].startswith('img/work/') and os.path.exists('quote/' + o['img']) for o in _o['offerings'] if o['id'] not in ('lawnreno', 'raised')) and all(os.path.exists('quote/' + v) for o in _o['offerings'] for v in (o.get('tierImg') or {}).values()))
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
    check('step 3: one service at a time, counted by service (the yard screen is never counted)', h2(pg).startswith('Lawn mowing') and '1 of 3' in h2(pg), h2(pg))
    check('step 3: no size picked for them, no price until they pick', pg.locator('.sz').count() == 4 and pg.locator('.sz[aria-pressed=true]').count() == 0 and 'Pick a size' in pg.inner_text('#c-mow .price')
          and pg.locator('[data-freq]').count() == 0 and pg.locator('#nextb').get_attribute('aria-disabled') == 'true', pg.inner_text('#c-mow .price'))
    check('step 3: the lawn size help says grass only', 'Only the grass, not beds' in pg.inner_text('#c-mow'))
    nxt(pg)
    check('step 3: Next without a size explains what to do', 'Tap the picture closest' in pg.inner_text('#dterr') and h2(pg).startswith('Lawn mowing'), pg.inner_text('#dterr'))
    pg.click('.sz[data-pre=mow][data-i="2"]')
    pg.wait_for_timeout(500)
    check('step 3: after the size, how often and the first-cut question (not answered for them)', h2(pg).startswith('Lawn mowing') and pg.locator('[data-freq]').count() == 2 and pg.locator('[data-first]').count() == 2
          and pg.locator('[data-first][aria-pressed=true]').count() == 0 and pg.locator('#nextb').get_attribute('aria-disabled') == 'true' and re.search(r'\$\d+\.\d\d', pg.inner_text('#c-mow .price')))
    check('step 3: both visit prices shown together', re.search(r'Regular visits \$\d+\.\d\d[\s\S]*first visit is \$\d+\.\d\d', pg.inner_text('#c-mow')), pg.inner_text('#c-mow')[-400:])
    pg.click('[data-first=mow][data-v="1"]')
    pg.wait_for_timeout(300)
    check('step 3: mowing asks about the lawn and access before Next', pg.locator('[data-ask=lawnlook]').count() == 3 and pg.locator('[data-ask=reach]').count() == 4
          and pg.locator('#nextb').get_attribute('aria-disabled') == 'true' and 'Answer the questions' in pg.inner_text('#bar'), pg.inner_text('#bar'))
    nxt(pg)
    check('step 3: Next with a question unanswered names it', 'Please answer' in pg.inner_text('#dterr'), pg.inner_text('#dterr'))
    ans(pg, ('lawnlook', 'some'), ('reach', 'yes'))
    check('step 3: the bar shows the order total in cents', re.search(r'\$\d+\.\d\d', pg.inner_text('#bar')) and pg.locator('#nextb').get_attribute('aria-disabled') is None, pg.inner_text('#bar'))
    check('sizes: pictures load', pg.evaluate("[...document.querySelectorAll('.sz img')].every(i => i.complete && i.naturalWidth > 0)"))
    check('sizes: fits a phone', fits(pg))
    nxt(pg)
    check('garden care: no instant price, size is requested to scope the work', h2(pg).startswith('Garden care') and 'help us price your request' in pg.inner_text('#c-gardencare .price') and pg.locator('#c-gardencare .tier:not(.pref)').count() == 0, pg.inner_text('#c-gardencare')[:300])
    pg.click('[data-pre=gardencare][data-i="0"]')
    pg.wait_for_timeout(700)
    check('garden care: a size picture never moves on by itself, so scope can be reviewed', h2(pg).startswith('Garden care') and 'Priced on site' in pg.inner_text('#c-gardencare .price'), h2(pg))
    check('garden care: asks how the gardens are now, and how often (optional)', pg.locator('[data-ask=gardenstate]').count() == 4 and pg.locator('[data-ask=gardenfreq]').count() == 4)
    ans(pg, ('gardenstate', 'overgrown'))
    check('garden care: an overgrown answer explains the separate cleanup', 'one-time cleanup' in pg.inner_text('#c-gardencare'), pg.inner_text('#c-gardencare .price'))
    ans(pg, ('gardenstate', 'kept'))
    nxt(pg)
    check('garden care: Next moves on once answered', h2(pg).startswith('Seasonal cleanup'), h2(pg))
    check('cleanup: spring and fall already chosen by the package, asked before the size', pg.locator('[data-times=cleanup][data-v="2"]').get_attribute('aria-pressed') == 'true'
          and pg.evaluate("document.querySelector('[data-times=cleanup]').getBoundingClientRect().top < document.querySelector('.szs').getBoundingClientRect().top"))
    check('cleanup: asks "Which areas need cleanup?" with the cleanup-area pictures', 'Which areas need cleanup?' in pg.inner_text('#c-cleanup') and 'Cleanup area' in pg.inner_text('#c-cleanup')
          and pg.locator('#c-cleanup .sz').count() == 4 and pg.locator('#c-cleanup .sz2').count() == 2 and 'Front and back yards' in pg.inner_text('#c-cleanup'), pg.inner_text('#c-cleanup')[:300])
    pg.wait_for_timeout(500)
    check('cleanup: the pictures load', pg.evaluate("[...document.querySelectorAll('#c-cleanup .sz img')].every(i => i.complete && i.naturalWidth > 200)"))
    pg.click('[data-unsure=cleanup]')
    pg.wait_for_timeout(400)
    rc = RANGES['cleanup'][1]
    check('cleanup: Not sure still requires site assessment', 'Priced on site' in pg.inner_text('#c-cleanup .price') and '$' not in pg.inner_text('#c-cleanup .price'), pg.inner_text('#c-cleanup .price'))
    check('cleanup: both visits remain selected without a budget', pg.locator('[data-times=cleanup][data-v="2"]').get_attribute('aria-pressed') == 'true' and '$' not in pg.inner_text('#c-cleanup .price'), pg.inner_text('#c-cleanup .price'))
    check('cleanup: a level preference is offered, none picked for them, each marked for review', pg.locator('#c-cleanup .tier.pref').count() == 3 and pg.locator('#c-cleanup .tier[aria-pressed=true]').count() == 0 and pg.locator('#c-cleanup .tier.pref em').count() == 3)
    check('cleanup: the garden answer given on garden care is kept', pg.locator('[data-ask=gardenstate][data-v=kept]').get_attribute('aria-pressed') == 'true')
    pg.click('[data-pref=cleanup][data-t=P]')
    pg.wait_for_timeout(200)
    check('cleanup: the preferred level shows its own list', 'Premier usually includes' in pg.inner_text('#c-cleanup .incl'), pg.inner_text('#c-cleanup .incl')[:200])
    nxt(pg)
    check('yard questions come last, only those that change a price here (slope, not access, for mowing)', 'About the yard' in h2(pg) and 'apply to Lawn mowing' in pg.inner_text('#app') and pg.locator('[data-f=condition]').count() == 0
          and pg.locator('[data-f=slope]').count() == 3 and pg.locator('[data-f=access]').count() == 0, h2(pg))
    nxt(pg)
    page = pg.inner_text('#app')
    check('step 4: your price, one line each', 'Your price' in h2(pg) and pg.locator('.pline').count() == 3, page[:400])
    check('step 4: grouped into the price now and what the visit confirms', pg.locator('h3.grp').count() == 2 and 'YOUR PRICE NOW' in pg.inner_text('#app').upper(), page[:400])
    check('step 4: the per-visit figure says it is for mowing', 'for lawn mowing' in pg.inner_text('#bar'), pg.inner_text('#bar'))
    check('step 4: mowing exact, garden care and cleanup as site reviews', re.search(r'Lawn mowing[\s\S]*\$\d+\.\d\d', page) and 'Priced on site' in pg.inner_text('#p-gardencare') and 'spring and fall' in pg.inner_text('#p-cleanup'), page[:600])
    check('step 4: totals with GST for the instant part', 'Each visit' in pg.inner_text('table.sum') and 'GST' in pg.inner_text('table.sum'))
    check('step 4: emailing the quote is one small link', pg.locator('#em0').count() == 0 and pg.locator('[data-emopen]').count() == 1)
    check('progress: a stage name, no step count that changes', step_label(pg) == 'Estimate', step_label(pg))
    check('step 4: the button says what is next', pg.inner_text('#nextb') == 'Choose a visit time', pg.inner_text('#nextb'))
    check('step 4: Not sure remains size to measure', 'size to measure' in page, page[-600:])
    pg.click('#p-gardencare [data-rm]')
    pg.wait_for_timeout(300)
    check('remove: a service comes off the price screen, with Undo', pg.locator('.pline').count() == 2 and 'Removed Garden care' in pg.inner_text('#app') and 'Your price' in h2(pg), pg.inner_text('#app')[:300])
    pg.click('[data-undo]')
    pg.wait_for_timeout(300)
    check('remove: Undo puts it back as it was', pg.locator('.pline').count() == 3 and pg.locator('#p-gardencare').count() == 1 and pg.locator('[data-undo]').count() == 0)
    pg.click('.pline [data-edit="1"]')
    pg.wait_for_timeout(300)
    check('Change on a line opens that service', h2(pg).startswith('Garden care'), h2(pg))
    pg.go_back()
    pg.wait_for_timeout(300)
    check('the phone\'s Back button steps back', 'Your price' in h2(pg), h2(pg))
    nxt(pg)
    check('step 5: visit times and a season start', 'When can we come by' in h2(pg) and pg.locator('.vbtn').count() > 2 and 'season plan to start' in pg.inner_text('#app'))
    check('step 5: no start time chosen for them', pg.locator('#wh').input_value() == '')
    pg.select_option('#wh', index=1)
    pg.locator('.vbtn:not(.none)').first.click()
    pg.wait_for_timeout(200)
    nxt(pg)
    check('step 6: the requested visit repeated, and the button asks rather than books', 'Requested site visit' in pg.inner_text('#req') and pg.inner_text('#go') == 'Request quote & free visit', pg.inner_text('#go'))
    check('step 6: what is being sent is listed, each with Remove', pg.locator('#sending .mrow').count() == 3 and pg.locator('#sending [data-rm]').count() == 3)
    pg.fill('#nm', 'Test Person')
    pg.click('#sending [data-rm=mow]')
    pg.wait_for_timeout(300)
    check('step 6: removing keeps the details typed so far', pg.locator('#sending .mrow').count() == 2 and pg.locator('#nm').input_value() == 'Test Person' and 'Your details' in h2(pg))
    pg.click('[data-undo]')
    pg.wait_for_timeout(300)
    check('step 6: Undo brings it back', pg.locator('#sending .mrow').count() == 3)
    check('step 6: gate codes not invited', "don't send gate codes" in pg.inner_text('#req'))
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
        check('sent: mowing priced, garden care and cleanup as site visits without unverified examples', L['mow']['kind'] == 'priced' and L['gardencare']['kind'] == 'siteVisit' and 'range' not in L['gardencare']
              and L['cleanup']['kind'] == 'siteVisit' and L['cleanup']['times'] == 2 and 'range' not in L['cleanup'], q[0]['lines'])
        check('sent: the visit window and the season start', q[0]['visit'] and q[0]['contact']['wh'].startswith('Start of the season') and q[0]['contact']['pc'] == 'V9P 2M9', [q[0]['visit'], q[0]['contact']])
        check('sent: office text does not claim budgets were shown', 'customer was shown' not in q[0]['text'], q[0]['text'][-600:])
        check('sent: answers and the level preference go to the office', L['mow'].get('ans') == {'lawnlook': 'some', 'reach': 'yes'} and L['cleanup'].get('pref') == 'Premier'
              and L['gardencare']['ans'].get('gardenstate') == 'kept' and 'What does your lawn look like: A few trees' in q[0]['text'], [L['mow'].get('ans'), L['cleanup'].get('pref')])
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
        check('link: photo-priced hedge asks for a size to scope review', 'Pick a size' in pg.inner_text('#c-hedge .price'), pg.inner_text('#c-hedge .price'))
    check('link: a Not sure choice for photo-priced work', pg.locator('[data-unsure=hedge]').count() == 1)
    check('link: fits a phone', fits(pg))
    pg.click('[data-unsure=hedge]')
    pg.wait_for_timeout(300)
    check('link: hedge asks height, sides, top and kind of trim', all(pg.locator(f'[data-ask={k}]').count() >= 2 for k in ('hedgeheight', 'hedgesides', 'hedgetop', 'hedgework')))
    ans(pg, ('hedgeheight', '4to6'), ('hedgesides', 'one'), ('hedgework', 'maint'))
    nxt(pg)
    pg.click('[data-unsure=shrubs]')
    pg.wait_for_timeout(300)
    ans(pg, ('shrubsize', 'waist'), ('shrubwork', 'shape'))
    check('link: shrubs renamed for pruning and shaping', h2(pg).startswith('Shrub pruning'), h2(pg))
    nxt(pg)
    page = pg.inner_text('#app')
    check('link: Not sure moves on and reads "size to measure"', 'Your request' in h2(pg) and 'size to measure' in page, page[:400])
    if rh:
        check('link: hedge has no unsupported price example', 'Priced from photos' in pg.inner_text('#p-hedge') and '$' not in pg.inner_text('#p-hedge'), pg.inner_text('#p-hedge'))
    check('link: photo instructions on the estimate screen, before sending', 'Priced from photos:' in page and 'within one business day of getting your photos' in page, page[-500:])
    nxt(pg)
    check('link: what to photograph, as pictures', pg.locator('.pg li svg').count() == 4, pg.locator('.pg li').count())
    check('link: photos explained at booking, no visit picker', 'priced from photos' in pg.inner_text('#app') and pg.locator('.vbtn').count() == 0, pg.inner_text('#app')[:400])
    nxt(pg)
    pg.fill('#nm', 'Test Person')
    pg.fill('#ph', '250 555 0100')
    pg.fill('#ad', '1 Test Rd')
    pg.wait_for_timeout(4200)
    pg.click('#go')
    pg.wait_for_selector('#done', timeout=15000)
    page = pg.inner_text('#app')
    check('done: what happens next, the first two steps done and photos next', pg.locator('.steps li').count() == 5 and pg.locator('.steps li.done').count() == 2 and 'Send 3–4 photos' in pg.inner_text('.steps li.now'), pg.inner_text('.nx') if pg.locator('.nx').count() else '')
    check('done: the photo guide with a hedge tip, and nothing left to remove', pg.locator('.note.photos .pg li').count() == 4 and 'Hedges:' in pg.inner_text('.note.photos') and pg.locator('#app [data-rm]').count() == 0)
    check('done: says we just texted from the office number, reply there with photos', 'texted you from (778) 909-1136' in page and 'reply to our text with 3–4 photos' in page.lower() and 'Text photos now' not in page, page[:600])
    check('no page errors (link)', not errs, '; '.join(errs))
    b.close()

    # 3 projects: no questions, "most start around", free visit; outside the instant area too
    b, pg, errs, sent = open_quote(p, '?s=patio,walkway&src=web-patio', keep_pc='V9T 1A1')
    page = pg.inner_text('#app')
    check('projects: straight to the price (nothing to measure)', 'Your request' in h2(pg) and pg.locator('.sz, .tier').count() == 0, h2(pg))
    check('projects: patio and walkway priced at the visit, no historical starter', 'Most start around' not in page and 'Priced on site' in page and 'Priced at your free site visit' in page, page[:600])
    check('projects: stage named, details skipped', step_label(pg) == 'Estimate', step_label(pg))
    nxt(pg)
    nxt(pg)
    page = pg.inner_text('#app')
    if FREE_VISITS:
        check('projects: booked as a free site visit, no fee', 'Request my free visit' in page and '$45' not in page and 'assessment' not in page.lower(), page[-800:])
    check('no page errors (projects)', not errs, '; '.join(errs))
    b.close()

    # 4 outside the instant-price area: maintenance is priced from photos, never an instant price
    b, pg, errs, sent = open_quote(p, '?s=mow', keep_pc='V9T 1A1')
    pg.click('.sz[data-pre=mow][data-i="1"]')
    ans(pg, ('lawnlook', 'open'), ('reach', 'yes'))
    nxt(pg)
    check('far mowing: priced from photos, no dollar price', 'Priced from photos' in pg.inner_text('#p-mow') and '$' not in pg.inner_text('#p-mow') and 'Your request' in h2(pg), pg.inner_text('#app')[:400])
    check('far mowing: the button does not promise a booking', pg.inner_text('#nextb') == 'Next: timing', pg.inner_text('#nextb'))
    check('no page errors (far)', not errs, '; '.join(errs))
    b.close()

    # 4b removing the only service from its own screen goes back to the start, and Undo returns
    b, pg, errs, sent = open_quote(p, '?s=hedge', keep_pc='V9P 2M9')
    pg.click('[data-rm=hedge]')
    pg.wait_for_timeout(400)
    check('remove: the last service removed goes back to the choices', pg.locator('.need').count() == 6 and 'Removed Hedge trimming' in pg.inner_text('#app'), pg.inner_text('#app')[:200])
    pg.click('[data-undo]')
    pg.wait_for_timeout(400)
    check('remove: Undo returns to that service', h2(pg).startswith('Hedge trimming'), h2(pg))
    check('no page errors (remove)', not errs, '; '.join(errs))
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
    b, pg, errs, sent = open_quote(p, '?r=mow.X.5000.2w.1.0~cleanup.F.2500.1w.2.1&a=lawnlook.open~reach.yes~gardenstate.kept&src=followup', keep_pc='V9P 2M9')
    page = pg.inner_text('#app')
    check('follow-up link: price screen, welcome back, both services', 'Your price' in h2(pg) and 'Welcome back' in page and pg.locator('.pline').count() == 2, page[:300])
    check('no page errors (follow-up)', not errs, '; '.join(errs))
    b.close()
    # the answers travel with the link: tight access keeps mowing on a photo quote
    b, pg, errs, sent = open_quote(p, '?r=mow.X.5000.1w.1.0&a=lawnlook.open~reach.tight~lawngoal.moss_hard&src=followup', keep_pc='V9P 2M9')
    check('follow-up link: answers kept, tight access still priced from photos', 'Priced from photos' in pg.inner_text('#p-mow') and '$' not in pg.inner_text('#p-mow'), pg.inner_text('#app')[:300])
    b.close()
    # an older link without answers never shows a price before the questions
    b, pg, errs, sent = open_quote(p, '?r=mow.X.5000.1w.1.0~hedge.X.60.1w.1.1&src=followup', keep_pc='V9P 2M9')
    check('follow-up link without answers: opens on the first unanswered service, not the price', h2(pg).startswith('Lawn mowing') and pg.locator('[data-ask=reach][aria-pressed=true]').count() == 0, h2(pg))
    check('no page errors (follow-up answers)', not errs, '; '.join(errs))
    b.close()

    # 7 one-time work under the job minimum: one figure everywhere, in cents, with the minimum explained
    b, pg, errs, sent = open_quote(p, '?s=winterize', keep_pc='V9P 2M9')
    pg.click('[data-pre=winterize][data-i="1"]')
    pg.wait_for_timeout(300)
    nxt(pg)
    page = pg.inner_text('#app')
    if 'Minimum charge' in page:
        tot = re.search(r'One-time total\s*(\$[\d,]+\.\d\d)', pg.inner_text('table.sum'))
        check('minimum: the bar shows the same total as the table, in cents', tot and pg.inner_text('#bar').startswith(tot.group(1)), [pg.inner_text('#bar'), pg.inner_text('table.sum')])
        check('minimum: explained on the price screen', 'minimum, so' in page, page[-500:])
        pg.click('.pline [data-edit="0"]')
        pg.wait_for_timeout(300)
        check('minimum: the service screen says what it comes to on its own', tot and 'minimum applies' in pg.inner_text('#c-winterize') and tot.group(1) in pg.inner_text('#c-winterize'), pg.inner_text('#c-winterize')[-400:])
    else:
        check('minimum: six zones is under the minimum (test assumption)', False, page[:300])
    check('no page errors (minimum)', not errs, '; '.join(errs))
    b.close()

    # 8 sprinkler leaks go to the phone; the package is worded for photo areas
    b, pg, errs, sent = open_quote(p)
    pg.click('[data-need=irrigation]')
    pg.wait_for_timeout(200)
    check('sprinklers: a leak goes to the phone, not the form', "doesn't send a crew" in pg.inner_text('#app') and pg.locator('#app a[href^="tel:"]').count() >= 1)
    b.close()
    b, pg, errs, sent = open_quote(p, '', keep_pc='V9K 1A1')
    pg.click('[data-need=season]')
    pg.wait_for_timeout(200)
    check('package outside the instant area: mowing priced from photos, not "the price shown"', 'priced from a few photos' in pg.inner_text('.pkg') and 'price shown' not in pg.inner_text('.pkg'), pg.inner_text('.pkg'))
    check('no page errors (package)', not errs, '; '.join(errs))
    b.close()

    # 9 pictures: our work, the season at a glance, what's included, the yard questions, the visit calendar
    b, pg, errs, sent = open_quote(p, '', keep_pc='V9P 2M9')
    pg.click('[data-need=cleanup]')
    pg.wait_for_timeout(300)
    check('our work: before and after photos on the cleanup list', pg.locator('.ba figure').count() == 2 and pg.locator('.ba img[alt^="Before"]').count() == 2)
    pg.locator('.ba').scroll_into_view_if_needed()
    pg.wait_for_timeout(600)
    check('our work: the photos load', pg.evaluate("[...document.querySelectorAll('.ba img')].every(i => i.complete && i.naturalWidth >= 600)"))
    pg.click('[data-need=""]')
    pg.click('[data-need=season]')
    pg.wait_for_timeout(300)
    check('season at a glance: mowing, garden care, cleanups and sprinklers', pg.locator('.tl .tlr').count() == 4 and 'Lawn mowing' in pg.inner_text('.tl') and 'Cleanups' in pg.inner_text('.tl'), pg.inner_text('.tl') if pg.locator('.tl').count() else '')
    check('no page errors (pictures, lists)', not errs, '; '.join(errs))
    b.close()
    b, pg, errs, sent = open_quote(p, '?s=cleanup,mow', keep_pc='V9P 2M9')
    check('included: no default cleanup scope before preference', pg.locator('#c-cleanup .incl').count() == 0)
    pg.click('[data-pref=cleanup][data-t=S]')
    check('included: selected Signature scope shows icons', pg.locator('#c-cleanup .incl li svg').count() == 5 and 'Signature usually includes' in pg.inner_text('#c-cleanup .incl') and pg.locator('#c-cleanup p.inc').count() == 0)
    check('included: the full wording is one tap away', pg.locator('#c-cleanup .incl details').count() == 1)
    check('our work: one before and after on the service screen', pg.locator('#c-cleanup .ba figure').count() == 1)
    pg.click('[data-pre=cleanup][data-i="1"]')
    pg.wait_for_timeout(300)
    ans(pg, ('gardenstate', 'slipping'))
    nxt(pg)
    pg.click('[data-pre=mow][data-i="1"]')
    pg.click('[data-first=mow][data-v="0"]')
    ans(pg, ('lawnlook', 'open'), ('reach', 'yes'))
    check('included: mowing lists its three parts', pg.locator('#c-mow .incl li').count() == 3 and 'What’s included' in pg.inner_text('#c-mow .incl'))
    nxt(pg)
    check('yard questions as pictures', 'About the yard' in h2(pg) and pg.locator('button.fp svg').count() == 3 and pg.locator('[data-f=slope][data-v=steep] b').inner_text() == 'Steep', h2(pg))
    pg.click('[data-f=slope][data-v=steep]')
    check('yard questions: a picture answer is kept', pg.locator('[data-f=slope][data-v=steep]').get_attribute('aria-pressed') == 'true')
    nxt(pg)
    check('season at a glance on the price screen, single cleanup said as spring or fall', pg.locator('.tl .tlr').count() == 2 and 'spring or fall' in pg.inner_text('.tl'), pg.inner_text('.tl') if pg.locator('.tl').count() else '')
    nxt(pg, 800)
    days = pg.locator('button.cd')
    labels = [days.nth(i).get_attribute('aria-label') for i in range(days.count())]
    check('calendar: only visit days can be tapped, one already open', days.count() >= 4 and all(re.match(r'(Wed|Sat)', x or '') for x in labels) and pg.locator('button.cd[aria-pressed=true]').count() == 1, labels)
    pick = pg.locator('button.cd:not([disabled])').nth(1)
    d = pick.get_attribute('data-vday')
    pick.click()
    pg.wait_for_timeout(150)
    win = pg.locator('.vbtn:not(.none)')
    check('calendar: a day shows its own time windows', win.count() >= 2 and all((win.nth(i).get_attribute('data-visit') or '').startswith(d + '|') for i in range(win.count())), d)
    win.first.click()
    pg.wait_for_timeout(150)
    check('calendar: the chosen day is marked', '✓' in pg.inner_text(f'button.cd[data-vday="{d}"]') and win.first.get_attribute('aria-pressed') == 'true')
    check('calendar: fits a phone', fits(pg))
    check('no page errors (pictures, flow)', not errs, '; '.join(errs))
    b.close()
    b, pg, errs, sent = open_quote(p, '?s=mow,treeprune,irrcare', keep_pc='V9P 2M9')
    pg.wait_for_timeout(600)
    check('size art: four lawn pictures from the artwork set, all loaded', pg.locator('#c-mow .sz img[src$=".webp"]').count() == 4 and pg.evaluate("[...document.querySelectorAll('#c-mow .sz img')].every(i => i.complete && i.naturalWidth === 720)") and 'Lawn we mow' in pg.inner_text('#c-mow'))
    pg.click('[data-pre=mow][data-i="0"]')
    pg.click('[data-first=mow][data-v="0"]')
    ans(pg, ('lawnlook', 'open'), ('reach', 'yes'))
    nxt(pg)
    check('size art: trees counted in pictures, no "About 1 tree"', pg.locator('#c-treeprune .sz').count() == 3 and 'About 1 tree' not in pg.inner_text('#c-treeprune') and '3 or more' in pg.inner_text('#c-treeprune'), pg.inner_text('#c-treeprune')[:300])
    pg.click('[data-pre=treeprune][data-i="0"]')
    pg.wait_for_timeout(600)
    if pg.locator('[data-pre=treeprune]').count():
        nxt(pg)
    check('zones: the controller picture shows what to count', pg.locator('#c-irrcare .szguide img').count() == 1 and 'numbered stations' in pg.inner_text('#c-irrcare .szguide'), h2(pg))
    check('no page errors (size art)', not errs, '; '.join(errs))
    b.close()
    b, pg, errs, sent = open_quote(p, '?s=patio', keep_pc='V9P 2M9')
    check('projects: our before and after photos on the estimate (no details screen)', pg.locator('.ba figure').count() >= 1, h2(pg))
    b.close()

    # 10 audit round (Dec 2026)
    # a yearly irrigation plan already includes its visits: they come off, the total is the plan alone
    b, pg, errs, sent = open_quote(p, '?s=irrcare,startup,tuneup,winterize', keep_pc='V9P 2M9')
    pg.wait_for_timeout(300)
    check('plan overlap: start-up, tune-up and winterizing included in a Signature plan (kept, not charged), with a note', '1 of' not in h2(pg) and h2(pg).startswith('Irrigation care plan') and 'included in your Signature' in pg.inner_text('#app') and "don’t pay twice" in pg.inner_text('#app'), pg.inner_text('#app')[:300])
    pg.click('[data-pre=irrcare][data-i="1"]')
    pg.wait_for_timeout(200)
    check('plan wording: the zones are the customer\'s own count', '6 zones' in pg.inner_text('#c-irrcare') and 'up to six zones' not in pg.inner_text('#c-irrcare'))
    pg.click('[data-pre=irrcare][data-i="3"]')
    pg.wait_for_timeout(200)
    pg.click('#c-irrcare .incl summary')
    check('plan wording follows 12 zones', '12 zones' in pg.inner_text('#c-irrcare .incl'), pg.inner_text('#c-irrcare .incl')[-300:])
    pg.click('[data-pre=irrcare][data-i="1"]')
    nxt(pg)
    check('plan overlap (OC-08): the visits stay listed as included, the total is the plan price alone', pg.locator('.pline').count() == 4 and pg.inner_text('#app').count('in your Signature irrigation care plan') == 3 and '$430.50' in pg.inner_text('table.sum'), pg.inner_text('#app')[:400])
    pg.click('[data-addmore]')
    pg.wait_for_timeout(300)
    check('plan overlap: included visits shown as included, not addable', pg.locator('.tile.inc[data-tog=startup][disabled]').count() == 1 and 'Included in your plan' in pg.inner_text('.tile[data-tog=startup]'))
    check('no page errors (plan overlap)', not errs, '; '.join(errs))
    b.close()

    # single visits: the yearly plan is suggested at the same price, and switching keeps the zones
    b, pg, errs, sent = open_quote(p, '?s=startup,winterize', keep_pc='V9P 2M9')
    pg.click('[data-pre=startup][data-i="1"]')
    pg.wait_for_timeout(200)
    nxt(pg)
    check('shared size: winterizing uses the zones already given', 'Using the same' in pg.inner_text('#app') and '6 zones' in pg.inner_text('.note.shared'), pg.inner_text('#app')[:300])
    nxt(pg)
    check('suggestion: the yearly plan, one tap', pg.locator('[data-recadd=irrcare]').count() == 1 and 'While we’re there' in pg.inner_text('#app'))
    pg.click('[data-recadd=irrcare]')
    pg.wait_for_timeout(400)
    page = pg.inner_text('#app')
    check('suggestion (OC-08): switching to the plan picks Foundation, keeps the single visits as included, same price', pg.locator('.pline').count() == 3 and 'Foundation' in pg.inner_text('#p-irrcare') and 'Included' in pg.inner_text('#p-startup') and 'Included' in pg.inner_text('#p-winterize') and '$262.50' in pg.inner_text('table.sum'), page[:500])
    check('no page errors (suggestion)', not errs, '; '.join(errs))
    b.close()

    # aeration after mowing uses the same lawn; tight access sends both to photos
    b, pg, errs, sent = open_quote(p, '?s=mow,aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=mow][data-i="2"]')
    pg.click('[data-first=mow][data-v="0"]')
    ans(pg, ('lawnlook', 'open'), ('reach', 'yes'))
    nxt(pg)
    check('aeration: asks about the lawn it aerates, not "do we mow"', 'Using the same lawn' in pg.inner_text('#c-aerate') and '8,000 sq ft' in pg.inner_text('#c-aerate') and re.search(r'\$\d+\.\d\d', pg.inner_text('#c-aerate .price')), pg.inner_text('#c-aerate')[:300])
    check('aeration: the access answer given on mowing is kept', pg.locator('[data-ask=reach][data-v=yes]').get_attribute('aria-pressed') == 'true')
    ans(pg, ('lawngoal', 'moss'), ('lawngoal', 'hard'))
    check('lawn goals: several can be picked, each with advice', pg.locator('[data-ask=lawngoal][aria-pressed=true]').count() == 2 and 'Moss often grows where grass struggles' in pg.inner_text('#c-aerate') and 'soil test' in pg.inner_text('#c-aerate') and 'right first step' in pg.inner_text('#c-aerate'))
    pg.click('[data-unshare=aerate]')
    pg.wait_for_timeout(200)
    check('shared size: Different area brings back the pictures', pg.locator('#c-aerate .sz').count() == 4 and 'Pick a size' in pg.inner_text('#c-aerate .price'))
    pg.click('[data-pre=aerate][data-i="1"]')
    ans(pg, ('reach', 'tight'))
    check('tight access: aeration moves to photos, with the reason', 'Priced from photos' in pg.inner_text('#c-aerate .price') and 'photo of the gate' in pg.inner_text('#c-aerate'), pg.inner_text('#c-aerate')[:400])
    check('no page errors (lawn)', not errs, '; '.join(errs))
    b.close()

    # hedges: over 8 ft or a hard cut goes to a site visit; both sides doubles the length for the range
    b, pg, errs, sent = open_quote(p, '?s=hedge', keep_pc='V9P 2M9', text='sent')
    pg.click('[data-pre=hedge][data-i="1"]')
    ans(pg, ('hedgeheight', '4to6'), ('hedgework', 'maint'), ('hedgesides', 'both'))
    if rh:
        check('hedge: both sides of a 60 ft hedge are kept for review', 'Priced from photos' in pg.inner_text('#c-hedge .price') and pg.locator('[data-ask=hedgesides][data-v=both]').get_attribute('aria-pressed') == 'true', pg.inner_text('#c-hedge .price'))
    ans(pg, ('hedgeheight', 'o8'))
    check('hedge: over 8 ft is priced at a site visit, no range', 'Priced on site' in pg.inner_text('#c-hedge .price') and 'ladders or a lift' in pg.inner_text('#c-hedge'), pg.inner_text('#c-hedge')[:300])
    nxt(pg)
    nxt(pg)
    nxt(pg)
    pg.fill('#nm', 'Test Person')
    pg.fill('#ph', '250 555 0100')
    pg.fill('#ad', '1 Test Rd')
    pg.wait_for_timeout(4200)
    pg.click('#go')
    pg.wait_for_selector('#done', timeout=15000)
    q = [x for x in sent if x.get('kind') == 'quote']
    if q:
        hl = q[0]['lines'][0]
        check('hedge sent as a site visit with its answers, no range', hl['kind'] == 'siteVisit' and hl.get('why') == 'visit' and 'range' not in hl and hl['ans']['hedgeheight'] == 'o8' and 'ANSWERS NEED A SITE VISIT' in q[0]['text'], hl)
    check('no page errors (hedge)', not errs, '; '.join(errs))
    b.close()

    # mulch: what is on the beds now sets how much material, shown in cubic yards
    b, pg, errs, sent = open_quote(p, '?s=mulch', keep_pc='V9P 2M9')
    pg.click('[data-pre=mulch][data-i="1"]')
    ans(pg, ('mulchnow', 'refresh'))
    check('mulch: 800 sq ft at 1 to 2 in is 2.5 to 4.9 yd³, and the depth advice', '2.5 to 4.9 yd³' in pg.inner_text('#c-mulch') and '2 to 3 in deep' in pg.inner_text('#c-mulch'), pg.inner_text('#c-mulch')[:500])
    ans(pg, ('mulchnow', 'fabric'))
    check('mulch over fabric or rock goes to a site visit', 'Priced on site' in pg.inner_text('#c-mulch .price'), pg.inner_text('#c-mulch .price'))
    check('no page errors (mulch)', not errs, '; '.join(errs))
    b.close()

    # trees: "3 or more" asks for the real count, and seven trees never show the figure for three
    b, pg, errs, sent = open_quote(p, '?s=treeprune', keep_pc='V9P 2M9')
    pg.click('[data-pre=treeprune][data-i="2"]')
    pg.wait_for_timeout(200)
    check('trees: 3 or more opens the count box', pg.locator('[data-q=treeprune]').count() == 1 and 'How many exactly' in pg.inner_text('#c-treeprune'))
    three = pg.inner_text('#c-treeprune .price')
    pg.fill('[data-q=treeprune]', '7')
    pg.keyboard.press('Tab')
    pg.wait_for_timeout(300)
    rt = RANGES.get('treeprune')
    if rt:
        hi = -(-(rt[2][1] * 7 / 3) // 10) * 10
        check('trees: seven trees stay in photo review without extrapolating', 'Priced from photos' in pg.inner_text('#c-treeprune .price') and '$' not in pg.inner_text('#c-treeprune .price'), pg.inner_text('#c-treeprune .price'))
    check('no page errors (trees)', not errs, '; '.join(errs))
    b.close()

    # projects: budget and planning stage on the timing screen (optional), sent to the office
    b, pg, errs, sent = open_quote(p, '?s=patio', keep_pc='V9P 2M9', text='sent')
    nxt(pg)
    check('projects: budget and planning questions, nothing picked', pg.locator('#bud').count() == 1 and pg.locator('#pst').count() == 1 and pg.locator('#bud').input_value() == '')
    pg.select_option('#bud', label='$5,000 to $10,000')
    pg.select_option('#pst', label='Comparing estimates')
    nxt(pg)
    pg.fill('#nm', 'Test Person')
    pg.fill('#ph', '250 555 0100')
    pg.fill('#ad', '1 Test Rd')
    pg.wait_for_timeout(4200)
    pg.click('#go')
    pg.wait_for_selector('#done', timeout=15000)
    q = [x for x in sent if x.get('kind') == 'quote']
    check('projects: budget and stage sent', q and q[0]['contact'].get('bud') == '$5,000 to $10,000' and 'Planning stage: Comparing estimates' in q[0]['text'], q and q[0]['contact'])
    check('no page errors (project questions)', not errs, '; '.join(errs))
    b.close()
    # a drainage assessment is a plain site visit: no budget, planning stage or design-fee wording
    b, pg, errs, sent = open_quote(p, '?s=drainage', keep_pc='V9P 2M9')
    for _ in range(5):
        if pg.locator('#wh').count():
            break
        nxt(pg)
    body = pg.inner_text('#app')
    check('drainage: no budget or planning questions', pg.locator('#wh').count() == 1 and pg.locator('#bud').count() == 0 and pg.locator('#pst').count() == 0, body[:300])
    check('drainage: no design fee, plain visit wording', 'detailed plan and proposal' not in body and 'look at the work with you' in body, body[-600:])
    check('no page errors (drainage visit)', not errs, '; '.join(errs))
    b.close()

    # the hero promise and the postal-code privacy line
    b, pg, errs, sent = open_quote(p, '?s=fert')
    check('hero: see prices as you go (no one-minute promise)', 'about a minute' not in pg.content().lower())
    check('postal code: says what is sent and when', 'only when you submit the request' in pg.inner_text('#app'), pg.inner_text('#app')[:300])
    b.close()

    # a level they lean toward moves the figure: Foundation = low end, Signature = high end, Premier = from the high end
    b, pg, errs, sent = open_quote(p, '?s=gardencare', keep_pc='V9P 2M9')
    pg.click('[data-pre=gardencare][data-i="1"]')
    ans(pg, ('gardenstate', 'kept'))
    check('level: all preferences are offered with price after review', 'Priced on site' in pg.inner_text('#c-gardencare .price')
          and all('Price after review' in pg.inner_text(f'[data-pref=gardencare][data-t={t}]') for t in ('F','S','P')), pg.inner_text('#c-gardencare .tiers'))
    for t in ('F','S','P'):
        pg.click(f'[data-pref=gardencare][data-t={t}]')
        pg.wait_for_timeout(200)
        check(f'level {t}: preference is recorded without an estimate', pg.locator(f'[data-pref=gardencare][data-t={t}]').get_attribute('aria-pressed') == 'true' and '$' not in pg.inner_text('#c-gardencare .price'), pg.inner_text('#c-gardencare .price'))
    pg.click('[data-pref=gardencare][data-t=P]')
    pg.wait_for_timeout(200)
    check('level: tapping chosen level clears preference, still reviewed', pg.locator('#c-gardencare .pref[aria-pressed=true]').count() == 0 and 'Priced on site' in pg.inner_text('#c-gardencare .price'), pg.inner_text('#c-gardencare .price'))
    check('no page errors (level figures)', not errs, '; '.join(errs))
    b.close()

    # Live-preview defect: never show a default edging scope; summary preserves selected type.
    b, pg, errs, sent = open_quote(p, '?s=edging', keep_pc='V9P 2M9')
    pg.click('[data-pre=edging][data-i="0"]')
    check('edging: 40 ft shows no irrelevant default scope', pg.locator('#c-edging .incl').count() == 0 and '$' not in pg.inner_text('#c-edging .price'))
    for t, name in [('F','Natural edge recut'),('S','Flexible edging installation'),('P','Brick or paver border')]:
        pg.click(f'[data-pref=edging][data-t={t}]')
        check(f'edging {t}: selected scope has its own plain label, no price', name in pg.inner_text('#c-edging .incl') and '$' not in pg.inner_text('#c-edging .price'), pg.inner_text('#c-edging .price'))
    nxt(pg)
    check('edging: estimate preserves 40 ft and selected brick type', '40 ft' in pg.inner_text('#p-edging') and 'Brick or paver border' in pg.inner_text('#p-edging') and '$' not in pg.inner_text('#p-edging'))
    check('edging: no contact or submission', not any(v.get('kind') == 'quote' for v in sent))
    b.close()

    # reassessment round (Dec 16): six named stages, counts by service, the property summary with what the slope added,
    # lawn follow-up questions only when they apply, access split three ways, the plan against single visits
    b, pg, errs, sent = open_quote(p, '?s=mow,aerate', keep_pc='V9P 2M9')
    check('stages: the same six, by name, current marked', pg.locator('.stages li').count() == 6 and pg.inner_text('.stages li.on') == 'Details'
          and [t.strip() for t in pg.locator('.stages li').all_inner_texts()] == ['Services', 'Location', 'Details', 'Estimate', 'Timing', 'Contact'], pg.inner_text('.stages'))
    check('count: services only, not the yard screen', '1 of 2' in h2(pg), h2(pg))
    pg.click('[data-pre=mow][data-i="1"]')
    pg.click('[data-first=mow][data-v="0"]')
    ans(pg, ('lawnlook', 'open'), ('reach', 'yes'))
    check('next: the button names the next service', pg.inner_text('#nextb') == 'Next: core aeration', pg.inner_text('#nextb'))
    nxt(pg)
    check('count: second service is 2 of 2', '2 of 2' in h2(pg), h2(pg))
    check('follow-ups: none before the answer they follow', pg.locator('[data-ask=mosssun]').count() == 0 and pg.locator('[data-ask=wetlong]').count() == 0 and pg.locator('[data-ask=thinwhere]').count() == 0)
    ans(pg, ('lawngoal', 'moss'))
    check('follow-ups: moss asks about sun', pg.locator('[data-ask=mosssun]').count() == 4 and pg.locator('#ask-mosssun.fu').count() == 1)
    ans(pg, ('mosssun', 'shade'))
    check('follow-ups: heavy shade gets shade advice', 'Shade-tolerant seed' in pg.inner_text('#c-aerate'), pg.inner_text('#c-aerate')[-600:])
    ans(pg, ('lawngoal', 'moss'))
    check('follow-ups: taking moss off hides the sun question and its advice', pg.locator('[data-ask=mosssun]').count() == 0 and 'Shade-tolerant seed' not in pg.inner_text('#c-aerate'))
    ans(pg, ('lawngoal', 'wet'), ('wetlong', 'days'), ('lawngoal', 'thin'), ('thinwhere', 'spots'))
    check('follow-ups: standing water for days and thin spots each get their own advice', 'below the surface' in pg.inner_text('#c-aerate') and 'dog urine' in pg.inner_text('#c-aerate'), pg.inner_text('#c-aerate')[-800:])
    check('next: the last service names the yard screen', pg.inner_text('#nextb') == 'Next: about the yard', pg.inner_text('#nextb'))
    nxt(pg)
    check('yard: no count on the yard screen', 'About the yard' in h2(pg) and ' of ' not in h2(pg), h2(pg))
    pg.click('[data-f=slope][data-v=steep]')
    pg.wait_for_timeout(200)
    nxt(pg)
    prop = pg.inner_text('#prop') if pg.locator('#prop').count() else ''
    check('property: size, slope and answers summarised', 'Your property' in prop and '5,000 sq ft' in prop and 'Slope: Steep' in prop and 'Lawn: Open and easy to mow' in prop and 'Sun' not in prop, prop)
    m = re.search(r'extra time for the steep slope: \+\$(\d+\.\d\d) a visit on lawn mowing and \+\$(\d+\.\d\d) on core aeration', prop)
    check('property: what the slope added, per service', bool(m), prop)
    if m:
        mow = float(re.search(r'\$(\d+\.\d\d)', pg.inner_text('#p-mow .pp')).group(1))
        check('property: the slope figure adds up (steep is 1.4x flat)', abs(mow - float(m.group(1)) * 1.4 / 0.4) < 0.02, [mow, m.group(1)])
    check('price lines: say what the slope did', 'includes steep slope' in pg.inner_text('#p-mow') and 'includes steep slope' in pg.inner_text('#p-aerate'), pg.inner_text('#p-mow'))
    rec = pg.inner_text('.recs') if pg.locator('.recs').count() else ''
    check('findings: standing water for days recommends a drainage look', 'Lawn drainage assessment' in rec, rec)
    check('no page errors (property summary)', not errs, '; '.join(errs))
    b.close()

    # aeration-only requests: the yard size is the lawn area, not the lawn we mow
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    prop = pg.inner_text('#prop') if pg.locator('#prop').count() else ''
    check('property: aeration alone says lawn area', 'Lawn area' in prop and 'we mow' not in prop, prop)
    b.close()

    b, pg, errs, sent = open_quote(p, '?s=mow', keep_pc='V9P 2M9')
    pg.click('[data-pre=mow][data-i="1"]')
    pg.click('[data-first=mow][data-v="0"]')
    ans(pg, ('lawnlook', 'open'), ('reach', 'stairs'))
    check('access: steps are their own answer, priced from a photo of the steps', 'Priced from photos' in pg.inner_text('#c-mow .price') and 'photo of the steps' in pg.inner_text('#c-mow'), pg.inner_text('#c-mow')[:400])
    ans(pg, ('reach', 'carry'))
    check('access: a long carry asks for the route', 'route from the street' in pg.inner_text('#c-mow'))
    b.close()

    b, pg, errs, sent = open_quote(p, '?s=irrcare', keep_pc='V9P 2M9')
    pg.click('[data-pre=irrcare][data-i="1"]')
    pg.wait_for_timeout(200)
    pg.click('[data-tier=irrcare][data-t=S]')
    pg.wait_for_timeout(200)
    cmp_ = pg.inner_text('.help.cmp') if pg.locator('.help.cmp').count() else ''
    check('plan: Signature lists included work without projected totals', 'Included in Signature' in cmp_ and '$' not in cmp_,cmp_)
    pg.click('[data-tier=irrcare][data-t=P]')
    pg.wait_for_timeout(200)
    check('plan: Premier counts two tune-ups', '2 × summer tune-up' in pg.inner_text('.help.cmp'), pg.inner_text('.help.cmp'))
    pg.click('[data-pre=irrcare][data-i="3"]')
    pg.wait_for_timeout(200)
    pg.click('[data-tier=irrcare][data-t=S]')
    pg.wait_for_timeout(200)
    cmp_ = pg.inner_text('.help.cmp') if pg.locator('.help.cmp').count() else ''
    check('plan: no annual projection after changing zones', 'Included in Signature' in cmp_ and '$' not in cmp_,cmp_)
    pg.click('[data-tier=irrcare][data-t=P]')
    pg.wait_for_timeout(200)
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    tl = pg.inner_text('.tl') if pg.locator('.tl').count() else ''
    check('schedule: Premier shows both summer tune-ups, by name and as bars', 'two summer tune-ups' in tl and pg.locator('.tl .tlr').first.locator('.tlb i').count() == 4, tl)
    check('no page errors (plan comparison)', not errs, '; '.join(errs))
    b.close()

    # standalone minimum: aeration on its own is $250 before GST, explained; with mowing it is the list price
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    check('aeration alone: the details screen explains its own minimum', 'A visit with core aeration has a $250.00 minimum' in pg.inner_text('#c-aerate') and '$262.50' in pg.inner_text('#bar'), [pg.inner_text('#c-aerate')[-500:], pg.inner_text('#bar')])
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    check('aeration alone: the estimate shows the top-up and how to avoid it', 'a visit with core aeration: $250.00' in pg.inner_text('table.sum') and 'with mowing, garden care or a yearly plan' in pg.inner_text('#app'), pg.inner_text('table.sum'))
    pg.click('[data-addmore]')
    pg.wait_for_timeout(300)
    check('tiles: aeration says its low price is with mowing', 'with mowing' in pg.inner_text('.tile[data-tog=aerate]'), pg.inner_text('.tile[data-tog=aerate]'))
    check('no page errors (standalone minimum)', not errs, '; '.join(errs))
    b.close()

    def to_contact(pg):
        for _ in range(4):
            if 'Your details' in h2(pg):
                return
            if pg.locator('#wh').count() and pg.locator('#wh').input_value() == '':
                pg.select_option('#wh', index=1)
            if pg.locator('.vbtn:not(.none)').count():
                pg.locator('.vbtn:not(.none)').first.click()
            pg.wait_for_timeout(200)
            nxt(pg)

    # the contact page shows the same total as the estimate, minimum included
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    to_contact(pg)
    snd = pg.inner_text('#sending') if pg.locator('#sending').count() else ''
    check('contact: aeration alone shows the total with its minimum', '$262.50' in snd and 'minimum' in snd, snd)
    check('no page errors (contact totals)', not errs, '; '.join(errs))
    b.close()

    # removing a service on the contact page says what the price is now
    b, pg, errs, sent = open_quote(p, '?s=mow,aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=mow][data-i="1"]')
    pg.click('[data-first=mow][data-v="0"]')
    ans(pg, ('lawnlook', 'open'), ('reach', 'yes'))
    nxt(pg)
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    to_contact(pg)
    pg.click('#sending [data-rm=mow]')
    pg.wait_for_timeout(300)
    note = pg.inner_text('.note.undo') if pg.locator('.note.undo').count() else ''
    check('contact: removing mowing shows the new price with the aeration minimum', 'Your price is now' in note and '$262.50' in note and '$262.50' in pg.inner_text('#sending'), [note, pg.inner_text('#sending')[-300:]])
    check('no page errors (contact removal)', not errs, '; '.join(errs))
    b.close()

    # photo review (Dec 17): aeration alone leads with its standalone price; follow-up only by choice; strata card on the landing page
    b, pg, errs, sent = open_quote(p, '', keep_pc='V9P 2M9')
    biz = pg.locator('a.biz')
    aud = pg.locator('nav.aud')
    check('landing: Homes / Strata & commercial selector above the banner', aud.count() == 1 and aud.is_visible() and pg.inner_text('nav.aud a[aria-current=page]') == 'Homes' and pg.get_attribute('nav.aud a:not([aria-current])', 'href') == 'commercial'
          and pg.evaluate("() => !!(document.querySelector('nav.aud').compareDocumentPosition(document.querySelector('.hero')) & Node.DOCUMENT_POSITION_FOLLOWING)"), aud.inner_text() if aud.count() else '')
    privacy = pg.locator('footer details.priv').first.text_content()
    check('privacy: opt-in required for a copy or reminder', 'may follow up once' not in pg.content() and
          'only if you request a copy or reminder' in privacy and 'if you ticked the box' in privacy)
    check('landing: strata card, above the reviews', biz.count() == 1 and 'Strata, commercial or property manager?' in biz.inner_text() and pg.evaluate("() => { const b = document.querySelector('a.biz'), r = document.querySelector('.proof, .rev, .reviews'); return !r || !!(b.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING); }"), biz.inner_text() if biz.count() else '')
    b.close()

    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    pr = pg.inner_text('#c-aerate .price')
    check('aeration alone: the price leads with $250 a visit and shows $150 with mowing', pr.startswith('$250.00') and 'a visit' in pr and '$150.00 with mowing or garden care' in pr, pr)
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    row = pg.inner_text('#p-aerate .pp')
    check('aeration alone: the estimate line matches the total ($250 on its own)', row.startswith('$250.00') and '$262.50' in pg.inner_text('table.sum'), [row, pg.inner_text('table.sum')])
    pg.click('[data-addmore]')
    pg.wait_for_timeout(300)
    check('tiles: aeration leads with $250 a visit', '$250 a visit' in pg.inner_text('.tile[data-tog=aerate]'), pg.inner_text('.tile[data-tog=aerate]'))
    b.close()

    # adding fertilizing never makes the visit cheaper: the $250 visit minimum covers both on a small lawn
    b, pg, errs, sent = open_quote(p, '?s=aerate,fert', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    for _ in range(6):
        if pg.locator('table.sum').count():
            break
        if pg.locator('[data-pre=fert][data-i="0"]').count() and pg.locator('[data-pre=fert][data-i="0"]').is_visible():
            pg.click('[data-pre=fert][data-i="0"]')
        nxt(pg)
    tbl = pg.inner_text('table.sum') if pg.locator('table.sum').count() else ''
    check('aeration + fertilizing on a small lawn: $262.50, the same as aeration alone, never less', '$262.50' in tbl and 'a visit with core aeration: $250.00' in tbl, tbl)
    check('aeration + fertilizing: each line shows its own price, not $250', not pg.inner_text('#p-aerate .pp').startswith('$250.00'), pg.inner_text('#p-aerate .pp'))
    check('no page errors (aeration + fertilizing)', not errs, '; '.join(errs))
    b.close()

    def partials(sent):
        return [x for x in sent if x.get('kind') == 'partial']
    def leave(pg):
        pg.evaluate("dispatchEvent(new Event('pagehide'))")
        pg.wait_for_timeout(300)
    # estimate screen: "Email it" sends a copy, no reminder unless ticked
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    pg.click('[data-emopen]')
    pg.wait_for_timeout(200)
    check('email it: the reminder box starts unticked', pg.locator('#rm').count() == 1 and not pg.locator('#rm').is_checked())
    pg.fill('#em0', 'copy@example.com')
    pg.click('[data-save]')
    pg.wait_for_timeout(400)
    pp = partials(sent)
    check('email it: a copy, no reminder', len(pp) == 1 and pp[0]['wantsCopy'] is True and pp[0]['reminder'] is False, pp)
    check('email it: the tick shows once the server confirms', '✓' in pg.inner_text('#emq') and 'copy@example.com' in pg.inner_text('#emq'), pg.inner_text('#emq'))
    b.close()
    # "Email it" never claims success when the save failed: server error, refusal, network failure, not stored
    def fail_with(kind):
        def h(route):
            if route.request.method == 'POST' and json.loads(route.request.post_data or '{}').get('kind') == 'partial':
                if kind == 'network':
                    return route.abort()
                if kind == '500':
                    return route.fulfill(status=500, body='oops')
                if kind == '429':
                    return route.fulfill(status=429, content_type='application/json', body=json.dumps({'ok': False, 'error': 'too many requests'}))
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'stored': False}))
            return route.fallback()
        return h
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    pg.click('[data-emopen]')
    pg.wait_for_timeout(200)
    for kind in ('500', 'network', '429', 'not stored'):
        pg.route('**/api/quote*', fail_with(kind))
        pg.fill('#em0', 'fail@example.com')
        pg.click('[data-save]')
        pg.wait_for_timeout(500)
        t = pg.inner_text('#emq')
        check(f'email it ({kind}): no tick, an error and the box stays open', '✓' not in t and 'couldn’t save' in t and pg.locator('#em0').count() == 1
              and pg.inner_text('[data-save]') == 'Email it' and pg.locator('[data-save]').is_enabled(), t)
        pg.unroute('**/api/quote*')
    pg.click('[data-save]')
    pg.wait_for_timeout(500)
    t = pg.inner_text('#emq')
    check('email it: trying again after a failure works', '✓' in t and 'couldn’t save' not in t and 'fail@example.com' in t, t)
    check('no page errors (email it failures)', not errs, '; '.join(errs))
    b.close()
    # a slow save shows it is working and can't be sent twice
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    pg.click('[data-pre=aerate][data-i="0"]')
    ans(pg, ('reach', 'yes'))
    nxt(pg)
    if 'About the yard' in h2(pg):
        nxt(pg)
    pg.click('[data-emopen]')
    pg.wait_for_timeout(200)
    held = []
    pg.route('**/api/quote*', lambda route: held.append(route) if route.request.method == 'POST' and json.loads(route.request.post_data or '{}').get('kind') == 'partial' else route.fallback())
    pg.fill('#em0', 'slow@example.com')
    pg.click('[data-save]')
    pg.wait_for_timeout(300)
    pg.click('[data-save]', force=True)
    pg.wait_for_timeout(200)
    check('email it: sending… while it saves', pg.inner_text('[data-save]') == 'Sending…' and not pg.locator('[data-save]').is_enabled() and '✓' not in pg.inner_text('#emq'), pg.inner_text('#emq'))
    check('email it: one save for two clicks', len(held) == 1, len(held))
    for r in held:
        r.fallback()
    pg.wait_for_selector('#emq .ok', timeout=6000)
    b.close()
    # The final contact form no longer offers abandoned-quote opt-in. Typing an email and leaving saves nothing.
    def to_estimate(pg):
        pg.click('[data-pre=aerate][data-i="0"]')
        ans(pg, ('reach', 'yes'))
        nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    to_estimate(pg); to_contact(pg)
    pg.fill('#em', 'leaver@example.com'); leave(pg)
    check('contact: abandoned-quote checkbox removed', pg.locator('#rm2').count() == 0 and 'If I leave before sending' not in pg.inner_text('#req'))
    check('contact: leaving with an email typed saves nothing', not partials(sent), partials(sent))
    check('no page errors (contact without opt-in)', not errs, '; '.join(errs))
    b.close()

    # The optional estimate-panel reminder remains a separate, explicit choice with withdrawal and retry.
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    to_estimate(pg); pg.click('[data-emopen]'); pg.fill('#em0', 'wd@example.com'); pg.check('#rm'); pg.wait_for_timeout(400)
    pp = partials(sent)
    check('panel reminder: ticking saves it for that address only', pp and pp[-1]['reminder'] is True and pp[-1]['reminderEmail'] == 'wd@example.com' and pp[-1]['wantsCopy'] is False, pp[-1:])
    seq1 = pp[-1]['seq'] if pp else 0
    pg.reload(); pg.wait_for_selector('#app h2'); pg.click('[data-emopen]'); pg.wait_for_selector('#rm')
    check('panel reminder: still ticked after reload', pg.locator('#rm').is_checked())
    pg.uncheck('#rm'); pg.wait_for_timeout(400); leave(pg)
    pp = partials(sent)
    check('panel withdrawal survives reload', pp and pp[-1]['reminder'] is False and pp[-1]['wantsCopy'] is False and pp[-1]['seq'] > seq1 and not pp[-1].get('email'), pp[-1:])
    check('no page errors (panel withdrawal)', not errs, '; '.join(errs)); b.close()

    # A deliberate copy remains directed to its original address when contact details change.
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    to_estimate(pg); pg.click('[data-emopen]'); pg.fill('#em0', 'first@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
    to_contact(pg); pg.fill('#em', 'second@example.com'); leave(pg)
    last = partials(sent)[-1]
    check('contact editing preserves explicit copy without adding reminder', last['copyEmail'] == 'first@example.com' and last['reminder'] is False and not last.get('reminderEmail'), last)
    pg.fill('#em', ''); leave(pg)
    check('blank contact email never creates a reminder', all(not x['reminder'] for x in partials(sent)))
    check('no page errors (independent copy)', not errs, '; '.join(errs)); b.close()

    # A resumed legacy contact opt-in is retired, not silently reinstated. The explicit copy stays.
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    to_estimate(pg); pg.click('[data-emopen]'); pg.fill('#em0', 'a@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok'); to_contact(pg)
    pg.evaluate("()=>{const k='ocq-draft-2'; const d=JSON.parse(sessionStorage.getItem(k)); d.remind=true; d.remindTo='legacy@example.com'; d.remindCopy=true; d.filed=true; d.pseq=7; d.sentChoice='a@example.com|legacy@example.com|'; sessionStorage.setItem(k,JSON.stringify(d));}")
    pg.reload(); pg.wait_for_selector('#req'); pg.wait_for_timeout(600)
    last = partials(sent)[-1]
    check('retired contact opt-in cleared on resume, deliberate copy kept', last['seq'] > 7 and not last['reminder'] and last['copyEmail'] == 'a@example.com' and not last.get('reminderEmail'), last)
    check('retired prompt remains absent after reload', pg.locator('#rm2').count()==0 and not pg.evaluate('S.remind'))
    check('no page errors (legacy draft)', not errs, '; '.join(errs)); b.close()

    # Choice changes must still save after the routine-update limit, and retry a temporary failure.
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
    to_estimate(pg); pg.click('[data-emopen]'); pg.fill('#em0', 'panel@example.com'); pg.wait_for_timeout(4200)
    pg.check('#rm'); pg.wait_for_timeout(400); pg.check('#mk'); pg.wait_for_timeout(400); pg.uncheck('#mk'); pg.wait_for_timeout(400)
    n_before = len(partials(sent)); pg.uncheck('#rm'); pg.wait_for_timeout(400)
    pp = partials(sent); last = pp[-1]
    check('withdrawal reaches storage after three saves', len(pp) > n_before and n_before >= 3 and last['reminder'] is False and not last.get('reminderEmail'), [n_before,last])
    pg.check('#rm'); pg.wait_for_timeout(400); last = partials(sent)[-1]
    check('explicit re-opt-in still works on price screen', last['reminder'] is True and last['reminderEmail'] == 'panel@example.com', last)
    def down(route):
        if route.request.method == 'POST' and json.loads(route.request.post_data or '{}').get('kind') == 'partial':
            return route.fulfill(status=503, body='down')
        return route.fallback()
    pg.route('**/api/quote*', down); pg.uncheck('#rm'); pg.wait_for_timeout(500)
    check('failed panel choice displays retry message', 'hasn’t saved yet' in pg.inner_text('#emerr'), pg.inner_text('#emerr'))
    pg.unroute('**/api/quote*'); pg.wait_for_timeout(4800); last=partials(sent)[-1]
    check('panel withdrawal retry succeeds and clears message', pg.inner_text('#emerr') == '' and last['reminder'] is False, last)
    check('no page errors (choice retries)', not errs, '; '.join(errs)); b.close()
    # Homes: an incomplete number is caught on the page; email only is fine
    b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9', text='sent')
    to_estimate(pg)
    to_contact(pg)
    pg.fill('#nm', 'Short Number')
    pg.fill('#ph', '250-555-012')
    pg.fill('#ad', '1 Test Rd')
    pg.wait_for_timeout(4200)
    pg.click('#go')
    pg.wait_for_timeout(300)
    check('homes: a nine-digit number is caught with a clear message', 'looks incomplete' in pg.inner_text('#err') and not [x for x in sent if x.get('kind') == 'quote'], pg.inner_text('#err'))
    pg.fill('#ph', '')
    pg.click('#go')
    pg.wait_for_timeout(300)
    check('homes: neither phone nor email asks for one', 'Enter your email or add a phone number' in pg.inner_text('#err')
          and not any(x.get('kind') == 'quote' for x in sent), pg.inner_text('#err'))
    pg.fill('#em', 'only@example.com')
    pg.click('#go')
    pg.wait_for_selector('#done', timeout=15000)
    check('homes: email only sends', len([x for x in sent if x.get('kind') == 'quote']) == 1)
    b.close()
    # Strata page: a usable phone or email, answers kept when the number is short
    bs = p.chromium.launch()
    cs = bs.new_context(viewport={'width': 390, 'height': 800}, service_workers='block')
    attach(cs)
    csent = []
    def capi(route):
        if route.request.method == 'POST':
            body = json.loads(route.request.post_data or '{}')
            csent.append(body)
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'ref': body.get('ref', '')}))
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': False}))
    cs.route('**/api/quote*', capi)
    pg = cs.new_page()
    cerrs = []
    pg.on('pageerror', lambda e: cerrs.append(str(e)[:300]))
    # Navigate both ways through the real links. The local harness serves files,
    # so map the two public Pages routes to their respective HTML documents.
    from pathlib import Path
    root = Path(__file__).resolve().parents[2] / 'quote'
    pg.route('**/quote/commercial?*', lambda route: route.fulfill(path=root / 'commercial.html', content_type='text/html'))
    pg.route('**/quote/?*', lambda route: route.fulfill(path=root / 'index.html', content_type='text/html'))
    tags = dict(utm_source='website', utm_medium='referral', utm_campaign='A & B + #1',
                utm_content='main button', src='website', gclid='a+b/c=')
    def campaign_link(selector, path):
        u = urlsplit(pg.locator(selector).evaluate('(a) => a.href'))
        return (u.netloc == urlsplit(ORIGIN).netloc and u.path == path and not u.fragment
                and sorted(parse_qsl(u.query, keep_blank_values=True)) == sorted(tags.items()))
    pg.goto(ORIGIN + 'quote/index.html?' + urlencode(dict(tags, pc='V9P 2M9', unrelated='ignored')))
    pg.wait_for_selector('a.biz')
    check('campaign: only tracking tags on residential links', campaign_link('nav.aud a:not([aria-current])', '/quote/commercial')
          and campaign_link('a.biz', '/quote/commercial') and campaign_link('nav.aud [aria-current]', '/quote/'))
    pg.click('a.biz')
    pg.wait_for_selector('#cf')
    check('campaign: both commercial return links keep tracking', campaign_link('nav.aud a:not([aria-current])', '/quote/')
          and campaign_link('p.back a', '/quote/'))
    pg.click('nav.aud a:not([aria-current])')
    pg.wait_for_selector('a.biz')
    check('campaign: tags survive a round trip', campaign_link('a.biz', '/quote/commercial'))
    pg.click('nav.aud a:not([aria-current])')
    pg.wait_for_selector('#cf')
    pg.fill('#nm', 'Pat Manager')
    pg.fill('#org', 'Strata Plan VIS9')
    pg.fill('#ad', '1 Beach Rd, Parksville')
    pg.click('[data-v="Regular grounds maintenance"]')
    pg.click('#go')
    pg.wait_for_timeout(200)
    check('strata: no phone or email asks for one', 'Enter a phone number or email' in pg.inner_text('#err'), pg.inner_text('#err'))
    pg.fill('#ph', '250-555-012')
    pg.click('#go')
    pg.wait_for_timeout(200)
    check('strata: a nine-digit number is caught, the other answers kept', 'looks incomplete' in pg.inner_text('#err') and pg.input_value('#nm') == 'Pat Manager' and pg.input_value('#ad') == '1 Beach Rd, Parksville' and not csent and pg.locator('#done').is_hidden(), pg.inner_text('#err'))
    pg.fill('#ph', '+1 (250) 555-0123')
    pg.click('#go')
    pg.wait_for_selector('#done:not([hidden])', timeout=15000)
    check('strata: a +1 number sends', len(csent) == 1 and csent[0]['contact']['ph'] == '+1 (250) 555-0123', csent)
    check('campaign: commercial filing keeps source without residential details', len(csent) == 1 and csent[0]['track'] == tags)
    check('no page errors (strata contact)', not cerrs, '; '.join(cerrs))
    bs.close()

print(f'quote page: {CHECKS[0]} checks, {len(FAILS)} failed')
sys.exit(1 if FAILS else 0)

