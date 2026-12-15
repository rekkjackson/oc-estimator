#!/usr/bin/env python3
"""Browser checks for the website quote page's service links (?s=...). Exit 1 on any failure.
   python3 ops/test/quote_ui.py        (no passcode needed: the page uses the public price list)"""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import attach, ORIGIN
from playwright.sync_api import sync_playwright

FAILS, CHECKS = [], [0]
import json
PLAN_FEE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../quote/prices.json'), encoding='utf8'))['online'].get('planFee')  # the plan fee shown to project customers
FREE_VISITS = bool(json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../quote/prices.json'), encoding='utf8'))['online'].get('assessFree'))  # the site-visit fee switch


def check(name, ok, detail=''):
    CHECKS[0] += 1
    if not ok:
        FAILS.append(f'{name}: {detail}')
        print('  FAIL', name, detail)


def open_quote(p, query, W=390, H=800, pc='V9P 2M9'):
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': W, 'height': H}, service_workers='block', has_touch=True, timezone_id='America/Vancouver')
    attach(c)
    pg = c.new_page()
    pg.set_default_timeout(8000)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.goto(ORIGIN + 'quote/index.html' + query)
    pg.wait_for_selector('#pc')
    before = pg.inner_text('#app')
    if pc:
        pg.fill('#pc', pc)
        pg.wait_for_timeout(500)
    return b, pg, errs, before


def h2(pg):
    return pg.locator('#app h2').nth(1).inner_text()


with sync_playwright() as p:
    # a page link naming two services opens straight on them
    b, pg, errs, before = open_quote(p, '?s=hedge,shrubs&src=web-shrubs')
    check('postal prompt names the linked services', 'continue with Hedge trimming and Shrub trimming' in before, before[-200:])
    check('linked: heading', 'Your services' in h2(pg), h2(pg))
    check('linked: full service list is tucked away', pg.locator('.tile').count() == 0 and pg.locator('.need').count() == 0)
    check('linked: both service cards shown', pg.locator('#c-hedge').count() == 1 and pg.locator('#c-shrubs').count() == 1)
    top = pg.evaluate("document.getElementById('c-hedge').getBoundingClientRect().top + scrollY")
    check('linked: first card within two phone screens of the top', top < 1600, str(top))
    check('linked: fits a phone', pg.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0)
    check('linked: source question not answered for them', pg.locator('#hr').input_value() == '')
    pg.click('text=+ Add another service')
    pg.wait_for_timeout(300)
    check('add another: full list back', pg.locator('.tile').count() > 10 and 'What do you need help with' in h2(pg))
    check('add another: linked services stay picked', pg.locator('.tile[data-tog=hedge]').get_attribute('aria-pressed') == 'true' and pg.locator('#c-shrubs').count() == 1)
    check('no page errors (two services)', not errs, '; '.join(errs))
    b.close()

    # one priced service
    b, pg, errs, _ = open_quote(p, '?s=mow&src=web-lawn')
    check('one service: heading', h2(pg).strip().endswith('Your service'), h2(pg))
    check('one service: price shown', re.search(r'\$(5[5-9]|[67]\d|80)\b', pg.inner_text('#c-mow')) is not None, pg.inner_text('#c-mow')[:120])  # $55 small lawn to $80 at 7,000 sq ft
    pg.click('[data-rm=mow]')
    pg.wait_for_timeout(300)
    check('removing the only service returns to choosing', 'What do you need help with' in h2(pg) and (pg.locator('.need').count() + pg.locator('.tile').count()) > 0)
    check('no page errors (one service)', not errs, '; '.join(errs))
    b.close()

    # a project link outside the instant-price area still opens on the project
    b, pg, errs, _ = open_quote(p, '?s=patio,walkway&src=web-patio', pc='V9K 1S7')
    check('project link: cards shown, list tucked away', pg.locator('#c-patio').count() == 1 and pg.locator('#c-walkway').count() == 1 and pg.locator('.tile').count() == 0)
    check('project link: no level or size questions (asked at the visit)', pg.locator('#c-patio .tier, #c-patio .sz, #c-walkway .tier, #c-walkway .sz').count() == 0)
    check('no page errors (project)', not errs, '; '.join(errs))
    b.close()

    # site visits are free everywhere projects are taken (online.assessFree): no fee wording outside the local area either
    b, pg, errs, _ = open_quote(p, '?s=patio&src=web-patios', pc='V9T 1A1')
    page = pg.inner_text('#app')
    if FREE_VISITS: check('far project: free site visit, no assessment fee anywhere', 'Book my free site visit' in page and 'The site visit is free.' in page and '$45' not in page and 'assessment' not in page.lower(), page[-1500:-900])
    else: check('far project: credited assessment fee shown (free-visit switch is off)', 'assessment' in page and 'credited' in page and 'Book my free site visit' not in page, page[-1500:-900])
    check('far project: plan fee explained as optional and credited', (('detailed plan and proposal, that is $300, credited in full' in page) and ('Most projects are priced from the visit at no charge' in page)) if PLAN_FEE else '$300' not in page, page[-1700:-900])
    check('no page errors (far project)', not errs, '; '.join(errs))
    b.close()
    b, pg, errs, _ = open_quote(p, '?s=patio&src=web-patios')
    page = pg.inner_text('#app')
    check('local project: still reads free in your area', 'Book my free site visit' in page and 'In your area the site visit is free.' in page and '$45' not in page, page[-1500:-900])
    b.close()

    # tree work is priced from photos: both cards open from the link, start at one tree, and never show a price
    b, pg, errs, _ = open_quote(p, '?s=treeprune,treeremove&src=web-tree-pruning')
    check('trees: both cards shown, list tucked away', pg.locator('#c-treeprune').count() == 1 and pg.locator('#c-treeremove').count() == 1 and pg.locator('.tile').count() == 0)
    cards = pg.inner_text('#c-treeprune') + pg.inner_text('#c-treeremove')
    check('trees: priced from photos, no dollar price on the cards', 'Priced from photos' in cards and '$' not in cards, cards[:200])
    check('trees: starts at one tree, worded in the singular', pg.locator('[data-q=treeprune]').input_value() == '1' and 'about 1 tree\t' in pg.inner_text('#app').replace('\n', '\t'), pg.inner_text('#app')[-900:-500])
    check('trees: size limit is in the visible text', '35 ft' in pg.inner_text('#c-treeremove'))
    check('no page errors (trees)', not errs, '; '.join(errs))
    b.close()

    # cleanups are priced at a site visit (Dec 2026): no price, the site visit, spring and fall kept for the office
    b, pg, errs, _ = open_quote(p, '?s=cleanup,leaves&src=web-cleanup')
    cards = pg.inner_text('#c-cleanup') + pg.inner_text('#c-leaves')
    check('cleanups: priced on site, no dollar price on the cards', 'Priced on site' in cards and '$' not in cards, cards[:300])
    check('cleanups: no level or size questions (asked at the visit)', pg.locator('#c-cleanup .tier, #c-cleanup .sz, #c-leaves .sz, #c-cleanup [data-q]').count() == 0 and 'Which level' not in cards)
    page = pg.inner_text('#app')
    if FREE_VISITS: check('cleanups: booked as a free site visit', 'Book my free site visit' in page, page[-1500:-900])
    check('cleanups: no project plan-fee wording', 'Most projects' not in page and '$300' not in page, page[-1700:-900])
    check('cleanups: no yard questions when nothing is priced', 'quick questions about your yard' not in page)
    pg.click('[data-times=cleanup][data-v="2"]')
    pg.wait_for_timeout(300)
    check('cleanups: spring and fall shown in the summary', 'spring and fall' in pg.inner_text('table.sum'), pg.inner_text('table.sum'))
    check('no page errors (cleanups)', not errs, '; '.join(errs))
    b.close()

    # size picker: a picture card per size, plain words first, the figure in small print, the exact size one tap away
    b, pg, errs, _ = open_quote(p, '?s=mow&src=web-lawn')
    check('sizes: one picture card per size', pg.locator('#c-mow .sz').count() == 4 and pg.locator('#c-mow .sz img').count() == 4)
    pg.locator('#c-mow .szs').scroll_into_view_if_needed()
    pg.wait_for_timeout(600)
    check('sizes: pictures load', pg.evaluate("[...document.querySelectorAll('#c-mow .sz img')].every(i => i.complete && i.naturalWidth > 0)"))
    check('sizes: plain words on the cards', 'Typical house lot' in pg.inner_text('#c-mow .szs') and 'about 5,000 sq ft' in pg.inner_text('#c-mow .szs'), pg.inner_text('#c-mow .szs'))
    before = pg.inner_text('#c-mow .price')
    pg.click('#c-mow .sz[data-i="2"]')
    pg.wait_for_timeout(300)
    check('sizes: a bigger card raises the price', pg.locator('#c-mow .sz[data-i="2"]').get_attribute('aria-pressed') == 'true' and pg.inner_text('#c-mow .price') != before, pg.inner_text('#c-mow .price'))
    check('sizes: exact box tucked away until asked', pg.locator('[data-q=mow]').count() == 0)
    pg.click('[data-exact=mow]')
    pg.wait_for_timeout(300)
    check('sizes: exact box opens with the figure focused', pg.evaluate("document.activeElement && document.activeElement.dataset.q === 'mow'") and pg.locator('[data-q=mow]').input_value() == '8000')
    pg.fill('[data-q=mow]', '6100')
    pg.keyboard.press('Tab')
    pg.wait_for_timeout(300)
    check('sizes: an exact figure clears the picked card and keeps the box open', pg.locator('#c-mow .sz[aria-pressed=true]').count() == 0 and pg.locator('[data-q=mow]').input_value() == '6100' and 'Your size' in pg.inner_text('#c-mow'))
    check('sizes: fits a phone', pg.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0)
    check('no page errors (sizes)', not errs, '; '.join(errs))
    b.close()

    # no link, or a code that isn't a service: the normal page
    for q in ('', '?s=bogus', '?src=web-parksville'):
        b, pg, errs, before = open_quote(p, q)
        check(f'plain page unchanged {q or "(no link)"}', 'What do you need help with' in h2(pg) and pg.locator('.linkedhd').count() == 0 and 'see the services and prices' in before)
        check(f'no page errors {q or "(no link)"}', not errs, '; '.join(errs))
        b.close()

print(f'quote page links: {CHECKS[0]} checks, {len(FAILS)} failed')
sys.exit(1 if FAILS else 0)
