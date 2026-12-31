#!/usr/bin/env python3
"""Browser tests for the field estimator. Exit 1 on any failure.
   OC_PASS=<passcode> python3 ops/test/ui.py [section ...]
Sections: see SECTIONS below (default: all)."""
import json, re, sys, tempfile, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import open_app, exit_pin, present
from playwright.sync_api import sync_playwright

FAILS, CHECKS = [], [0]


def check(name, ok, detail=''):
    CHECKS[0] += 1
    if not ok:
        FAILS.append(f'{name}: {detail}')
        print('  FAIL', name, detail)


def overflow(pg):
    return pg.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")


def price(pg):
    return pg.locator('.pricebar .money').first.text_content() if pg.locator('.pricebar .money').count() else '?'


def dollars(s):
    return float(s.replace('$', '').replace(',', ''))


def close_sheet(pg):
    loc = pg.locator('[data-act=closeSheet]')
    if loc.count() and loc.first.is_visible():
        loc.first.click()
        pg.wait_for_timeout(350)


def go(pg, v):
    pg.locator(f'[data-act=go][data-v={v}]').first.click()
    pg.wait_for_timeout(500)


def new_area(pg):
    go(pg, 'site')
    pg.locator('[data-act=addArea]').first.click()
    pg.wait_for_timeout(500)


def add_work(pg, key, vals=None):
    pg.click('[data-act=addWork]')
    pg.wait_for_timeout(300)
    pg.locator(f'[data-act=addKey][data-k="{key}"]').first.click()
    pg.wait_for_timeout(450)
    for f, v in (vals or {}).items():
        loc = pg.locator(f'#main input[data-m={f}]').first
        loc.fill(v)
        loc.dispatch_event('change')
        pg.wait_for_timeout(200)


def back_to_area(pg):
    pg.evaluate("document.querySelector('#main button.s.o')?.click()")
    pg.wait_for_timeout(350)
    if not pg.locator('[data-act=addWork]').count():
        go(pg, 'site')
        pg.locator('[data-act=openArea]').first.click()
        pg.wait_for_timeout(300)


# ---- every add-work entry opens and prices on every level
def services(p):
    VALS = {'area': '200', 'len': '40', 'height': '2', 'count': '4', 'zones': '6', 'hours': '3'}
    b, pg, errs = open_app(p, 800, 1280, True, demo=False)
    new_area(pg)
    pg.click('[data-act=addWork]')
    pg.wait_for_timeout(400)
    keys = pg.evaluate("[...document.querySelectorAll('[data-act=addKey]')].map(b=>b.dataset.k)")
    pg.click('[data-act=closeSheet]')
    pg.wait_for_timeout(200)
    check('add-work list', len(keys) >= 60, f'{len(keys)} entries')
    check('shrub and perennial planting is offered through the plant picker only, not by count', 'planting' in keys and '474944' not in keys)
    for k in keys:
        n0 = len(errs)
        add_work(pg, k)
        if k != 'planting':
            for f in pg.evaluate("[...document.querySelectorAll('#main input[data-m]')].map(i=>i.dataset.m)"):
                if f in VALS:
                    loc = pg.locator(f'#main input[data-m={f}]').first
                    loc.fill(VALS[f])
                    loc.dispatch_event('change')
                    pg.wait_for_timeout(120)
        pg.wait_for_timeout(200)
        check(f'{k} opens', not pg.locator('text=Something went wrong').count())
        for t in (pg.evaluate("[...document.querySelectorAll('.tabs button')].map(b=>b.dataset.t)") or [None]):
            if t:
                pg.locator(f'.tabs button[data-t={t}]').first.click()
                pg.wait_for_timeout(200)
            pr = price(pg)
            check(f'{k} {t or ""} prices', pr.startswith('$') and 'NaN' not in pr, pr)
            if k != 'planting':
                flags = [x.strip()[:80] for x in pg.locator('#main .flag').all_text_contents() if 'Measurement missing' in x or 'No labour' in x]
                check(f'{k} {t or ""} complete with standard measurements', not flags, '; '.join(flags))
        check(f'{k} fits 800 px', overflow(pg) <= 0, f'overflow {overflow(pg)}')
        check(f'{k} no script errors', len(errs) == n0, '; '.join(errs[n0:]))
        back_to_area(pg)
    for v in ('send', 'present'):
        present(pg) if v == 'present' else go(pg, v)
        pg.wait_for_timeout(1500)
        check(f'{v} screen with every service', not pg.locator('text=Something went wrong').count() and overflow(pg) <= 0)
    b.close()


# ---- picture tiles select on touch and are never stuck
def tiles(p):
    b, pg, errs = open_app(p, 800, 1280, True)
    seen = 0
    for ai in range(2):
        go(pg, 'site')
        pg.locator('[data-act=openArea]').nth(ai).click()
        pg.wait_for_timeout(400)
        for ii in range(pg.locator('[data-act=openItem]').count()):
            go(pg, 'site')
            pg.locator('[data-act=openArea]').nth(ai).click()
            pg.wait_for_timeout(400)
            pg.locator('[data-act=openItem]').nth(ii).click()
            pg.wait_for_timeout(700)
            title = pg.locator('h1').first.text_content()
            for t in (pg.evaluate("[...document.querySelectorAll('.tabs button')].map(b=>b.dataset.t)") or [None]):
                if t:
                    pg.click(f'.tabs button[data-t={t}]')
                    pg.wait_for_timeout(400)
                for tl in pg.evaluate("[...document.querySelectorAll('#main .tile')].map(b=>b.dataset.g+'='+b.dataset.v)"):
                    g, v = tl.split('=')
                    pg.locator(f'#main .tile[data-g={g}][data-v="{v}"]').first.tap()
                    pg.wait_for_timeout(300)
                    seen += 1
                    check(f'tile {title} {t} {v}', pg.evaluate(f"!!document.querySelector('#main .tile.on[data-g={g}][data-v=\"{v}\"]')"), 'stuck')
    check('tiles found', seen >= 20, f'{seen} tiles')
    check('tiles no script errors', not errs, '; '.join(errs))
    b.close()


# ---- client presentation mode: picks work, PIN exits
def client(p):
    for W, H in ((800, 1280), (1280, 800)):
        b, pg, errs = open_app(p, W, H, True)
        pg.locator('[data-act=go][data-v=site]').first.tap()
        pg.wait_for_timeout(400)
        present(pg, touch=True)
        pg.wait_for_timeout(1500)
        check(f'client mode on at {W}', pg.evaluate("document.body.classList.contains('client')") and not pg.locator('[data-act=go][data-v=site]').first.is_visible())
        tot = lambda: pg.locator('.cv-total .money').first.text_content()
        t0 = tot()
        for g, v in (('style', 'rough'), ('tone', 'natural'), ('pattern', 'herring'), ('mulch', 'medium')):
            pg.locator(f'.tile[data-g={g}][data-v={v}]').first.tap()
            pg.wait_for_timeout(450)
            check(f'client pick {v} at {W}', pg.locator(f'.tile.on[data-g={g}][data-v={v}]').count() > 0, 'stuck')
        pg.locator('[data-act=cvPick][data-t=P]').first.tap()
        pg.wait_for_timeout(400)
        check(f'client level change moves the total at {W}', tot() != t0, f'{t0} -> {tot()}')
        check(f'client view fits {W}', overflow(pg) <= 0)
        pg.locator('[data-act=pinOpen]').first.tap()
        pg.wait_for_timeout(400)
        for k in exit_pin():
            pg.locator(f'[data-act=pinKey][data-k="{k}"]').first.tap()
            pg.wait_for_timeout(150)
        pg.wait_for_timeout(500)
        check(f'PIN exits client mode at {W}', not pg.evaluate("document.body.classList.contains('client')") and pg.locator('[data-act=go][data-v=site]').first.is_visible())
        check(f'client no script errors at {W}', not errs, '; '.join(errs))
        b.close()


# ---- nothing overflows from phone to desktop
def responsive(p):
    for W, H, t in ((390, 844, True), (800, 1280, True), (1280, 800, True), (1920, 1080, False)):
        b, pg, errs = open_app(p, W, H, t)

        def chk(name):
            pg.wait_for_timeout(500)
            ov = pg.evaluate("(()=>{const w=document.documentElement.clientWidth;const bad=[...document.querySelectorAll('#main *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>w+1)}).slice(0,3).map(e=>e.tagName+'.'+(e.className||'').toString().slice(0,30));return [document.documentElement.scrollWidth-w,bad]})()")
            check(f'{name} fits {W} px', ov[0] <= 0, f'overflow {ov[0]} {ov[1]}')
            tiny = pg.evaluate("[...document.querySelectorAll('#main button, #main .tile')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.height<40}).length")
            check(f'{name} tap targets at {W} px', tiny == 0, f'{tiny} buttons under 40 px')
        chk('proposal')
        for v in ('client', 'site', 'send'):
            go(pg, v)
            chk(v)
        go(pg, 'site')
        pg.locator('[data-act=openArea]').first.click()
        chk('area')
        pg.locator('[data-act=openItem]').first.click()
        chk('item')
        check(f'no script errors at {W}', not errs, '; '.join(errs))
        b.close()


# ---- digging by machine or by hand, and the excavator rental
def dig(p):
    b, pg, errs = open_app(p, 390, 844, True, demo=False)
    new_area(pg)
    add_work(pg, 'f:patio', {'area': '200', 'len': '60'})
    segs = lambda: pg.evaluate("[...document.querySelectorAll('[data-act=qa][data-k$=\".dig\"]')].map(b=>b.textContent+(b.classList.contains('on')?'*':''))")
    check('200 sq ft patio, direct access: Auto picks the excavator', segs()[:1] == ['Auto (excavator)*'], str(segs()))
    auto = dollars(price(pg))
    pg.locator('[data-act=qa][data-k="patio.dig"][data-v=hand]').first.click()
    pg.wait_for_timeout(400)
    hand = dollars(price(pg))
    check('digging by hand costs more labour', hand > auto + 300, f'{auto} -> {hand}')
    lg = lambda: pg.evaluate("[...document.querySelectorAll('input[data-lgon]')].filter(i=>i.checked).map(i=>i.dataset.lgon)")
    go(pg, 'site')
    check('no excavator rental when digging by hand', 'exc' not in lg(), str(lg()))
    pg.locator('[data-act=openArea]').first.click()
    pg.wait_for_timeout(300)
    pg.locator('[data-act=openItem]').first.click()
    pg.wait_for_timeout(500)
    pg.locator('[data-act=qa][data-k="patio.dig"][data-v=machine]').first.click()
    pg.wait_for_timeout(400)
    check('machine price returns', abs(dollars(price(pg)) - auto) < 0.01, price(pg))
    check('dig question fits a phone', overflow(pg) <= 0)
    go(pg, 'site')
    check('excavator rental added once when digging by machine', lg().count('exc') == 1, str(lg()))
    check('excavator delivery listed but not charged until ticked', pg.locator('input[data-lgon=excdel]').count() == 1 and 'excdel' not in lg())
    # restricted access: Auto goes to hand
    pg.locator('[data-act=openArea]').first.click()
    pg.wait_for_timeout(300)
    pg.locator('[data-act=factor][data-k=access][data-v=restricted]').first.click()
    pg.wait_for_timeout(400)
    pg.locator('[data-act=openItem]').first.click()
    pg.wait_for_timeout(500)
    pg.locator('[data-act=qa][data-k="patio.dig"][data-v=auto]').first.click()
    pg.wait_for_timeout(400)
    check('restricted access: Auto digs by hand', segs()[:1] == ['Auto (by hand)*'], str(segs()))
    check('dig no script errors', not errs, '; '.join(errs))
    b.close()


# ---- pricing rules the owner set
def rules(p):
    b, pg, errs = open_app(p, 390, 844, True, demo=False)
    new_area(pg)
    add_work(pg, '474987', {'len': '100'})
    check('lights 100 ft default is $8 a foot', price(pg) == '$801.00', price(pg))
    for v, want in (('easy', '$623.00'), ('hard', '$979.00')):
        pg.locator(f'[data-act=qa][data-v={v}]').first.click()
        pg.wait_for_timeout(350)
        check(f'lights 100 ft {v}', price(pg) == want, price(pg))
    check('lights fits a phone', overflow(pg) <= 0)
    back_to_area(pg)
    add_work(pg, '474981', {'area': '3000'})
    base = dollars(price(pg))
    check('overgrowth is not priced at leaf-cleanup speed', base >= 1000, price(pg))
    pg.locator('[data-act=qa][data-v=heavy]').first.click()
    pg.wait_for_timeout(350)
    check('heavy overgrowth doubles', abs(dollars(price(pg)) - 2 * base) < 0.01, price(pg))
    back_to_area(pg)
    add_work(pg, '474963', {'area': '400'})
    ph = pg.evaluate("Object.fromEntries([...document.querySelectorAll('#main input[data-qa]')].map(i=>[i.dataset.qa,i.placeholder]))")
    check('gravel build: 8 in dig, 6 in base, 2 in top', (ph.get('earth.exc'), ph.get('earth.base'), ph.get('earth.top')) == ('8', '6', '2'), str(ph))
    tasks = pg.evaluate("[...document.querySelectorAll('input[data-task]')].filter(i=>i.checked).map(i=>i.dataset.task.split('|')[1])")
    check('gravel charges base placement', 'PATIO-BASE' in tasks, str(tasks))
    back_to_area(pg)
    add_work(pg, '474916', {'area': '5000'})
    check('fertilizing includes the product', dollars(price(pg)) > 80, price(pg))
    check('rules no script errors', not errs, '; '.join(errs))
    b.close()


# ---- the job file sent to Homeworks adds up
def handoff(p):
    b, pg, errs = open_app(p, 800, 1280, True)
    go(pg, 'site')
    go(pg, 'send')
    pg.wait_for_timeout(1000)
    with pg.expect_download() as d:
        pg.locator('[data-act=download]').first.tap()
    path = os.path.join(tempfile.mkdtemp(), 'job.json')
    d.value.save_as(path)
    e = json.load(open(path))['estimate']
    s = sum(l['price'] * (l.get('quantity') or 1) for l in e['lines'] if l['include'])
    check('job file lines add up to the total before GST', abs(s - e['totals']['pre']) < 0.02, f"{round(s, 2)} vs {e['totals']['pre']}")
    check('every service line carries its Homeworks item', all(l.get('itemId') for l in e['lines'] if l['name'] != 'Delivery, disposal and travel'))
    check('every included line has a description', all(l.get('description') for l in e['lines'] if l['include']))
    check('handoff no script errors', not errs, '; '.join(errs))
    os.remove(path)
    b.close()


# ---- everyday functions
def functions(p):
    b, pg, errs = open_app(p, 800, 1280, True)
    T = lambda sel, i=0: (pg.locator(sel).nth(i).tap(), pg.wait_for_timeout(450))
    T('[data-act=go][data-v=site]'); T('[data-act=openArea]'); T('[data-act=openItem]')
    T('[data-act=measure]'); T('[data-act=shAdd]')
    ins = pg.locator('input[data-sh]')
    for i in range(ins.count()):
        ins.nth(i).fill('10'); ins.nth(i).dispatch_event('input'); ins.nth(i).dispatch_event('change')
    pg.wait_for_timeout(300)
    T('[data-act=shUse][data-k=area]')
    check('measure shapes fills the area', pg.locator('#main input[data-m=area]').first.input_value() == '100')
    x0, p0 = pg.locator('[data-act=delExtra]').count(), price(pg)
    T('[data-act=addExtra]'); T('[data-act=exAdd]')
    close_sheet(pg)
    check('add an extra material', pg.locator('[data-act=delExtra]').count() == x0 + 1 and price(pg) != p0, f"{x0} -> {pg.locator('[data-act=delExtra]').count()}, {p0} -> {price(pg)}")
    T('[data-act=addCustom]')
    check('custom material sheet opens', pg.locator('#sheet input').count() > 0)
    close_sheet(pg)
    p0 = price(pg); pg.locator('input[data-act=tm]').first.check(); pg.wait_for_timeout(400)
    held = pg.locator('input[data-act=tm]').first.is_checked()
    pg.locator('input[data-act=tm]').first.uncheck(); pg.wait_for_timeout(300)
    check('time and materials toggle holds and undoes', held and not pg.locator('input[data-act=tm]').first.is_checked() and price(pg) == p0, f'{held} {p0} {price(pg)}')
    T('[data-act=moveItem]')
    check('move item lists areas', pg.locator('[data-act=moveTo]').count() > 0)
    close_sheet(pg)
    T('#main button.s.o')
    if not pg.locator('[data-act=addPlanting]').count():
        T('[data-act=go][data-v=site]'); T('[data-act=openArea]')
    T('[data-act=addPlanting]')
    bed = pg.locator('input[data-pqs=bed]').first
    bed.fill('120'); bed.dispatch_event('change'); pg.wait_for_timeout(300)
    T('[data-act=planBuild]'); pg.wait_for_timeout(700)
    check('planting plan builds', pg.locator('[data-act=delPlant]').count() > 0)
    check('the plan comes with a bloom calendar: a row per plant and twelve months', pg.locator('.bcal tbody tr').count() >= 2 and pg.locator('.bcal thead th').count() == 13 and pg.locator('.bcal i.b').count() > 0)
    check('the schedule says how old the stock list is', 'Green Thumb stock list of' in pg.locator('#main').inner_text())
    check('plant sizes are saved by pot and size, not by row number', pg.evaluate("[...document.querySelectorAll('select[data-plpot]')].every(s => s.value.includes('|'))"))
    check('an automatic plan holds no unverified plant', pg.locator('.tbl .tag.w', has_text='unverified').count() == 0)
    check('an automatic plan holds no large stock', pg.locator('.tbl .tag.w', has_text='large stock').count() == 0 and pg.locator('input[data-plh]').count() == 0)
    p_kit = price(pg); pg.locator('input[data-act=plKit]').first.uncheck(); pg.wait_for_timeout(400)
    p_off = price(pg); pg.locator('input[data-act=plKit]').first.check(); pg.wait_for_timeout(400)
    check('the install kit is on by default, and switching it off and on moves the price and brings it back', p_off != p_kit and price(pg) == p_kit, f'{p_kit} {p_off} {price(pg)}')
    lv = []
    for t in ['F', 'S', 'P']:
        T(f'[data-act=tier][data-t={t}]'); lv.append(price(pg))
    T('[data-act=tier][data-t=S]')
    amt = [float(''.join(c for c in x if c.isdigit() or c == '.') or 0) for x in lv]
    check('a planned bed prices as a ladder: Foundation, Signature, Premier', amt[0] < amt[1] < amt[2], lv)
    check('Signature and Premier price the soil and mulch finish', 'soil, mulch' in pg.locator('.pricebar').first.inner_text())
    # keep and swap: a kept plant survives a new plan, and a swap changes that one line only
    NAME = "(i) => { const td = document.querySelectorAll('.tbl tbody tr')[i].querySelector('td'); return [...td.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); }"
    check('planned plants carry a palette name and Keep and Swap buttons', pg.locator('[data-act=plLock]').count() > 0 and pg.locator('[data-act=plSwap]').count() == pg.locator('[data-act=plLock]').count())
    kept = pg.evaluate(NAME, 0)
    T('[data-act=plLock][data-i="0"]'); T('[data-act=planShuffle]'); pg.wait_for_timeout(500)
    check('a kept plant stays when the rest of the plan is changed', pg.evaluate(NAME, 0) == kept and pg.locator('[data-act=plLock][aria-pressed=true]').count() == 1, kept)
    rows_n, second = pg.locator('.tbl tbody tr').count(), pg.evaluate(NAME, 1)
    T('[data-act=plSwap][data-i="1"]'); pg.wait_for_timeout(500)
    check('a swap changes that one plant and leaves the kept one', pg.evaluate(NAME, 1) != second and pg.evaluate(NAME, 0) == kept and pg.locator('.tbl tbody tr').count() >= rows_n, f'{second} -> {pg.evaluate(NAME, 1)}')
    T('[data-act=picker]'); pg.wait_for_timeout(500)
    check('plant picker lists plants', pg.locator('[data-act=pkAdd]').count() > 0)
    close_sheet(pg)
    # theme picture cards, this-or-that pairs and plant photos
    check('theme cards show with pictures', pg.locator('.thcard').count() == 7 and pg.locator('.thcard img').count() >= 7, f"{pg.locator('.thcard').count()} cards")
    check('client screens carry no photo labels or licence lists', pg.locator('.thcard .thnote').count() == 0 and pg.locator('#main .pcred').count() == 0, str(pg.locator('#main .pcred').count()))
    T('.thcard[data-v=formal]')
    check('tapping a theme selects it', pg.locator('.thcard.on[data-v=formal]').count() == 1)
    T('.thcard[data-v=formal]')
    check('tapping it again clears it', pg.locator('.thcard.on').count() == 0)
    check('this-or-that pairs show two photo cards each', pg.locator('.ttcard').count() >= 6 and pg.locator('.ttcard img').count() == pg.locator('.ttcard').count())
    check('hedges are not a this-or-that any more: the planting screen offers the hedge builder', pg.locator('.ttcard[data-g^=hedge]').count() == 0 and pg.locator('[data-act=addKey][data-k=hedge]').count() == 1)
    n_before = pg.locator('[data-act=delPlant]').count()
    T('.ttcard[data-g=flowering][data-o=rhodo]')
    rows = lambda rx: pg.evaluate("rx => [...document.querySelectorAll('.tbl tbody tr')].filter(x => new RegExp(rx, 'i').test(x.textContent)).length", rx)
    qty = lambda rx: pg.evaluate("rx => { const r = [...document.querySelectorAll('.tbl tbody tr')].find(x => new RegExp(rx, 'i').test(x.textContent)); return r ? +r.querySelector('input.qty').value : 0; }", rx)
    check('picking a this-or-that plant adds it with its count', pg.locator('.ttcard.on[data-o=rhodo]').count() == 1 and qty('Vulcan') == 3, f"qty {qty('Vulcan')}")
    check('the picked plant shows its photo in the schedule', pg.locator('.tbl img.pth').count() >= 1)
    T('.ttcard[data-g=flowering][data-o=choisya]')
    # the client's pick replaces the same plant if the automatic plan already had it, so count rows by name
    check('picking the other option swaps the plant', pg.locator('.ttcard.on[data-o=choisya]').count() == 1 and rows('Choisya ternata') == 1 and rows('Vulcan') == 0 and pg.locator('[data-act=delPlant]').count() <= n_before + 1)
    pg.once('dialog', lambda d: d.accept())
    T('[data-act=planBuild]'); pg.wait_for_timeout(700)
    check('rebuilding the plan keeps the this-or-that pick', rows('Choisya ternata') == 1 and pg.locator('.ttcard.on[data-o=choisya]').count() == 1)
    T('.ttcard[data-g=flowering][data-o=choisya]')
    check('tapping the pick again removes it', pg.locator('.ttcard.on').count() == 0 and rows('Choisya ternata') == 0)
    check('planting screen fits the tablet', overflow(pg) <= 0, str(overflow(pg)))
    # the hedge builder: its own item, counted from the length; the levels are plant sizes
    T('[data-act=addKey][data-k=hedge]'); pg.wait_for_timeout(500)
    check('a hedge opens its own screen with a length and photo cards', pg.locator('[data-act=hgKind]').count() >= 4 and pg.locator('input[data-hg=len]').count() == 1 and pg.locator('[data-act=planBuild]').count() == 0)
    hl = pg.locator('input[data-hg=len]').first
    hl.fill('40'); hl.dispatch_event('change'); pg.wait_for_timeout(300)
    T('[data-act=hgKind][data-k=excelsa]'); pg.wait_for_timeout(300)
    hq = lambda: pg.evaluate("(() => { const r = [...document.querySelectorAll('.tbl tbody tr')].find(x => x.querySelector('input.qty') && /Excelsa/.test(x.textContent)); return r ? +r.querySelector('input.qty').value : 0; })()")
    check('choosing the hedge plant adds it with a count from the length', pg.locator('.ttcard.on[data-k=excelsa]').count() == 1 and hq() == 15, f'qty {hq()}')
    hl = pg.locator('input[data-hg=len]').first
    hl.fill('80'); hl.dispatch_event('change'); pg.wait_for_timeout(300)
    check('changing the hedge length updates the count', hq() == 28, f'qty {hq()}')
    lv = pg.evaluate("(() => { const t = [...document.querySelectorAll('.tbl')].find(x => !x.querySelector('input.qty')); return t ? [...t.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent.trim())) : []; })()")
    lp = [float(re.sub(r'[^0-9.]', '', r[3]) or 0) for r in lv] if len(lv) == 3 else []
    check('the hedge shows three levels with a plant size, a time to height and a price', len(lv) == 3 and all(r[1] and (r[2] == 'day one' or 'year' in r[2]) for r in lv), lv)
    check('hedge levels step up in price', len(lp) == 3 and lp[0] > 0 and lp[0] <= lp[1] <= lp[2] and lp[0] < lp[2], lp)
    T('[data-act=tier][data-t=S]')
    bar = pg.locator('.pricebar').first.inner_text()
    check('the hedge price bar says what the level is and prices soil and mulch', 'Plants go in about' in bar and 'bark mulch finish along the hedge' in bar and 'soil, mulch' in bar and '28 plants' in bar, bar)
    T('[data-act=hgH][data-v="3"]'); pg.wait_for_timeout(300)
    check('a lower height keeps the count and re-reads the time to height', hq() == 28 and pg.locator('[data-act=hgH].on[data-v="3"]').count() == 1)
    check('hedge screen fits the tablet', overflow(pg) <= 0, str(overflow(pg)))
    pg.once('dialog', lambda d: d.accept())
    T('[data-act=delItem]'); pg.wait_for_timeout(400)
    pg.locator('.it:has(b:text-is("Planting")) [data-act=openItem]').first.tap(); pg.wait_for_timeout(500)
    check('back on the planting item after removing the hedge', pg.locator('[data-act=planBuild]').count() == 1)
    # a plant Green Thumb does not list, named by hand in the picker: an order-in line with a price box
    T('[data-act=picker]'); pg.wait_for_timeout(400)
    pg.locator('#pkOther').fill('Testus orderinus'); T('[data-act=pkOther]'); pg.wait_for_timeout(300)
    close_sheet(pg)
    oi = pg.evaluate("(() => { const r = [...document.querySelectorAll('.tbl tbody tr')].find(x => /Testus orderinus/.test(x.textContent)); return r ? { text: r.textContent, cost: !!r.querySelector('input[data-plmc]') } : null; })()")
    check('a plant named by hand lands as an order-in line with a price box', bool(oi) and oi['cost'] and 'order in' in oi['text'], oi)
    pg.evaluate("(() => { const r = [...document.querySelectorAll('.tbl tbody tr')].find(x => /Testus orderinus/.test(x.textContent)); r.querySelector('[data-act=delPlant]').click(); })()"); pg.wait_for_timeout(300)
    check('removing it clears the line', not pg.evaluate("[...document.querySelectorAll('.tbl tbody tr')].some(x => /Testus orderinus/.test(x.textContent))"))
    T('.ttcard[data-g=flowering][data-o=choisya]')
    T('.thcard[data-v=formal]'); T('[data-act=pq][data-k=deer][data-v=heavy]'); T('[data-act=pq][data-k=irr][data-v=no]')
    present(pg, touch=True); pg.wait_for_timeout(500)
    brief = pg.locator('.pbrief').first.inner_text() if pg.locator('.pbrief').count() else ''
    check('customer view shows the garden style and what the plants were chosen for', 'Garden style:' in brief and 'heavy deer pressure' in brief, brief)
    cvt = pg.locator('#main').inner_text()
    check('customer view carries the bloom calendar, the watering schedule and the substitution note', pg.locator('.cv-item .bcal').count() >= 1 and 'Watering schedule for the first season' in cvt and 'Weeks 1 and 2: water every day' in cvt and 'closest match in the same size' in cvt, cvt[:300])
    check('plant warranty wording follows the irrigation answer', 'as long as the watering schedule we leave with you is followed' in pg.locator('#main').inner_text())
    strip = pg.locator('.cv-item:has(.pstrip)').first.inner_html() if pg.locator('.pstrip').count() else ''
    check('customer view shows photos with plain names and the credit', 'plants/choisya.jpg' in strip and 'Mexican orange blossom' in strip and 'Green Thumb' in strip, strip[:200])
    check('customer view fits the tablet', overflow(pg) <= 0, str(overflow(pg)))
    pg.locator('[data-act=pinOpen]').first.tap(); pg.wait_for_timeout(400)
    for k in exit_pin():
        pg.locator(f'[data-act=pinKey][data-k="{k}"]').first.tap(); pg.wait_for_timeout(150)
    pg.wait_for_timeout(500)
    pg.locator('[data-act=go][data-v=jobs]').first.tap(); pg.wait_for_timeout(500)
    n0 = pg.locator('[data-act=openJob]').count()
    if pg.locator('[data-act=dupJob]').count():
        T('[data-act=dupJob]'); pg.locator('[data-act=go][data-v=jobs]').first.tap(); pg.wait_for_timeout(400)
        check('duplicate estimate', pg.locator('[data-act=openJob]').count() == n0 + 1)
    check('functions no script errors', not errs, '; '.join(errs))
    b.close()


def planfee(p):
    """The plan fee: charged on its own estimate, credited on the project estimate; the visit itself stays free."""
    def pay(pg):  # what goes to Homeworks, read from the saved job file
        with pg.expect_download() as d:
            pg.locator('[data-act=download]').first.click()
        path = os.path.join(tempfile.mkdtemp(), 'job.json')
        d.value.save_as(path)
        e = json.load(open(path))['estimate']
        os.remove(path)
        pg.wait_for_timeout(200)
        return {'title': e['title'], 'terms': e['terms'], 'totals': e['totals'], 'lines': [{'name': l['name'], 'price': l['price'], 'include': l['include'], 'itemId': l.get('itemId')} for l in e['lines']]}
    # 1 a new estimate with nothing but the fee can be sent
    b, pg, errs = open_app(p, demo=False)
    if pg.locator('[data-act=newJob]').count():
        pg.locator('[data-act=newJob]').first.click(); pg.wait_for_timeout(600)
    go(pg, 'send')
    check('plan fee: off by default', pay(pg)['totals']['total'] == 0 and 'Design and detailed proposal' not in pg.inner_text('#main').split('Plan fee')[0])
    pg.click('[data-act=plan][data-v=charge]'); pg.wait_for_timeout(400)
    x = pay(pg); txt = pg.inner_text('#main')
    check('plan fee: $300 + GST on its own estimate', x['totals']['sub'] == 300 and x['totals']['gst'] == 15 and x['totals']['total'] == 315 and x['totals']['top'] == 0, x['totals'])
    check('plan fee: one line, named, no catalogue item', len(x['lines']) == 1 and x['lines'][0] == {'name': 'Design and detailed proposal', 'price': 300, 'include': True, 'itemId': None}, x['lines'])
    check('plan fee: estimate title and credit term', x['title'] == 'Design and detailed proposal' and 'credited in full' in x['terms'], [x['title'], x['terms'][-160:]])
    check('plan fee: counts as the item on the checklist', re.search(r'At least one item\s*OK', txt) is not None, txt[:400])
    pg.click('[data-act=plan][data-v=""]'); pg.wait_for_timeout(300)
    check('plan fee: None removes it', pay(pg)['totals']['total'] == 0 and len(pay(pg)['lines']) == 0)
    check('plan fee (new estimate) no script errors', not errs, '; '.join(errs))
    b.close()
    # 2 credit on a project estimate
    b, pg, errs = open_app(p, demo=True)
    if pg.locator('[data-act=demoJob]').count():
        pg.locator('[data-act=demoJob]').first.click(); pg.wait_for_timeout(900)
    go(pg, 'send')
    before = pay(pg)
    pg.click('[data-act=plan][data-v=credit]'); pg.wait_for_timeout(400)
    after = pay(pg)
    check('plan credit: subtotal down $300, total down $315', abs(before['totals']['sub'] - after['totals']['sub'] - 300) < 0.011 and abs(before['totals']['total'] - after['totals']['total'] - 315) < 0.011, [before['totals'], after['totals']])
    cl = [l for l in after['lines'] if l['name'] == 'Plan fee credit']
    check('plan credit: one credit line at -300', len(cl) == 1 and cl[0]['price'] == -300 and cl[0]['include'] and len(after['lines']) == len(before['lines']) + 1, cl)
    check('plan credit: term on the estimate', 'already paid is credited' in after['terms'], after['terms'][-200:])
    check('plan credit: shown on the totals card', 'Plan fee credit' in pg.inner_text('#main'))
    present(pg); pg.wait_for_timeout(500)
    check('plan credit: client view says it is credited', 'design and proposal fee is credited in this price' in pg.inner_text('body'), pg.inner_text('body')[-900:])
    check('plan fee (project estimate) no script errors', not errs, '; '.join(errs))
    b.close()


RETEST_SVC = ('474987', {'len': '100'})  # garden lights by the foot; a local fixture run may swap it
# edits the price data stored on the tablet, as a price update would: o.f scales rates and prices; o.low marks one service's
# hours as unvalidated so a send needs a written reason (the under-95% screen). A local fixture run may swap it.
RETEST_EDIT = """o => new Promise((ok, no) => { const r = indexedDB.open('oce'); r.onerror = no; r.onsuccess = () => {
  const tx = r.result.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), g = st.get('master');
  g.onsuccess = () => { const m = g.result.v, f = o.f || 1;
    for (const k in m.rates) if (typeof m.rates[k] === 'number') m.rates[k] *= f;
    (m.tasks || []).forEach(t => { if (typeof t.rate === 'number') t.rate *= f; });
    (m.services || []).forEach(sv => ['base', 'inc_price', 'inc2_price', 'min'].forEach(k => { if (typeof sv[k] === 'number') sv[k] *= f; }));
    (m.materials || []).forEach(x => { if (typeof x.landed === 'number') x.landed *= f; });
    if (o.low) { const sv = (m.services || []).find(x => String(x.id) === String(o.low)); if (sv) { sv.conf = 0.5; const ids = new Set(sv.tasks || []); (m.tasks || []).forEach(t => { if (ids.has(t.id)) t.conf = 0.5; }); }
      m.calibrated_services = (m.calibrated_services || []).filter(x => String(x) !== String(o.low)); }
    st.put(g.result); }; tx.oncomplete = () => ok(true); tx.onerror = no; }; })"""


def retest120(p):
    """Independent retest of 2026.12.19b (items 2 and 3), with real clicks and reloads: a second draft keeps the saved
    pricing version on every surface; a deliberate revision moves them all; the unit is carried with a linked property."""
    mock = """window.HWSIM = window.HWSIM || { drafts: [] };
      OCHW.status = () => ({ connected: true });
      OCHW.findCustomers = async () => [{ id: 5001, fullName: 'QA Retest', email: 'qa@example.invalid', status: 'ACTIVE', address: { street1: '100 Sample Road', city: 'Parksville' }, properties: [{ id: 7001, deletedStatus: 'ACTIVE', address: { street1: '100 Sample Road', street2: '', city: 'Parksville' } }] }];
      OCHW.upload = async (jf, cust, prop, log, onP) => { const P = jf.progress || {}; jf.progress = P; P.draft = { id: HWSIM.drafts.length + 1, number: 900 + HWSIM.drafts.length };
        HWSIM.drafts.push({ pre: jf.estimate.totals.pre, total: jf.estimate.totals.total }); await onP(P);
        return { ok: true, created: true, verified: true, id: P.draft.id, number: P.draft.number, problems: [], customerId: typeof cust === 'number' ? cust : 5001, propertyId: typeof prop === 'number' ? prop : 7001 }; };
      true"""  # end on a value: Playwright calls an expression that ends in a function
    GATES = []  # sends that went through the under-95% reason screen

    def send(pg):
        pg.evaluate(mock)
        go(pg, 'send')
        pg.click('[data-act=sendHW]'); pg.wait_for_timeout(600)
        if pg.locator('[data-ovr]').count():
            pg.fill('[data-ovr]', 'retest of the second-draft rule'); pg.dispatch_event('[data-ovr]', 'input')
            pg.click('[data-act=sendOverride]'); pg.wait_for_timeout(600); GATES.append(1)
        pg.wait_for_selector('[data-act=hwGo]', timeout=8000); pg.wait_for_timeout(400)
        pg.click('[data-act=hwGo]'); pg.wait_for_timeout(900)
        close_sheet(pg)
        return pg.evaluate('window.HWSIM.drafts.slice(-1)[0]')
    def surfaces(pg):
        with pg.expect_download() as d:
            go(pg, 'send'); pg.locator('[data-act=download]').first.click()
        path = os.path.join(tempfile.mkdtemp(), 'job.json'); d.value.save_as(path); e = json.load(open(path))['estimate']; os.remove(path)
        present(pg); prop = dollars(pg.locator('.cv-total .money').first.text_content())
        if pg.evaluate("document.body.classList.contains('client')"):
            pg.locator('[data-act=pinOpen]').first.click(); pg.wait_for_timeout(300)
            for k in exit_pin():
                pg.locator(f'[data-act=pinKey][data-k="{k}"]').first.click(); pg.wait_for_timeout(100)
            pg.wait_for_timeout(400)
        return {'file': e['totals']['total'], 'proposal': prop}
    def edit_data(pg, o):  # the stored price data changes; the estimate itself is not touched
        pg.route('**/data/*.enc', lambda r: r.abort())  # keep the edited copy: no background refresh replaces it
        pg.evaluate(RETEST_EDIT, o); pg.reload(); pg.wait_for_timeout(1500)
    b, pg, errs = open_app(p, demo=False)
    edit_data(pg, {'low': RETEST_SVC[0]})  # sends go through the under-95% reason screen, the path that re-priced drafts
    if pg.locator('[data-act=newJob]').count():
        pg.locator('[data-act=newJob]').first.click(); pg.wait_for_timeout(600)
    go(pg, 'client')
    for f, v in [('client.name', 'QA Retest'), ('client.email', 'qa@example.invalid'), ('prop.street', '100 Sample Road')]:
        pg.fill(f'[data-bind="{f}"]', v); pg.dispatch_event(f'[data-bind="{f}"]', 'change')
    new_area(pg); add_work(pg, *RETEST_SVC)
    first = send(pg); s1 = surfaces(pg)
    check('retest 120: first draft matches the file and proposal', first and abs(first['total'] - s1['file']) < 0.005 and abs(s1['proposal'] - s1['file']) < 0.005, [first, s1])
    edit_data(pg, {'f': 1.125, 'low': RETEST_SVC[0]})
    s2 = surfaces(pg)
    check('retest 120: a price change without an edit leaves the held draft price on every surface', s2 == s1, [s1, s2])
    second = send(pg); s3 = surfaces(pg)
    check('retest 120: a second draft is made from the same saved version', second and abs(second['total'] - s1['file']) < 0.005 and s3 == s1, [second, s3, s1])
    pg.reload(); pg.wait_for_timeout(1500)
    check('retest 120: after a restart the proposal and file still agree with the drafts', surfaces(pg) == s1, surfaces(pg))
    go(pg, 'client'); pg.fill('[data-bind="client.phone"]', '250 555 0100'); pg.dispatch_event('[data-bind="client.phone"]', 'change')
    s4 = surfaces(pg)
    check('retest 120: the price change really moved live prices (so the checks above mean something)', abs(s4['file'] - s1['file']) > 0.5, [s1, s4])
    check('retest 120: an edit (revision) moves the proposal and file together', abs(s4['file'] - s4['proposal']) < 0.005, s4)
    third = send(pg); s5 = surfaces(pg)
    check('retest 120: the revision is sent at the price shown', third and abs(third['total'] - s4['file']) < 0.005 and s5 == s4, [third, s4, s5])
    # the unit (street2) typed on a linked estimate: the link to a property without that unit is dropped, the unit is kept and exported
    go(pg, 'client'); pg.fill('[data-bind="prop.unit"]', 'Unit B'); pg.dispatch_event('[data-bind="prop.unit"]', 'change'); pg.wait_for_timeout(300)
    with pg.expect_download() as d:
        go(pg, 'send'); pg.locator('[data-act=download]').first.click()
    path = os.path.join(tempfile.mkdtemp(), 'job.json'); d.value.save_as(path); jf = json.load(open(path)); os.remove(path); c = jf['customer']
    check('retest 120: the unit goes into the file as street2', c['address'].get('street2') == 'Unit B' and c['address']['street1'] == '100 Sample Road', c['address'])
    check('retest 120: a unit the linked Homeworks property lacks drops the property link', c.get('propertyId') is None, c.get('propertyId'))
    check('retest 120: the sends went through the under-95% reason screen', len(GATES) >= 2, f'{len(GATES)} of 3')
    check('retest 120: no script errors', not errs, '; '.join(errs))
    b.close()


def retest121(p):
    """Independent retest of 2026.12.19c: the unit shows wherever people read the address (Site, proposal, PDF, crew sheet,
    job list, search) and two units at one street are told apart; a full phone number shared by two Homeworks customers
    always waits for a choice. The send panel runs the real customer search and pick against a stand-in Homeworks."""
    import io
    def job_file(pg):
        with pg.expect_download() as d:
            go(pg, 'send'); pg.locator('[data-act=download]').first.click()
        path = os.path.join(tempfile.mkdtemp(), 'job.json'); d.value.save_as(path); jf = json.load(open(path)); os.remove(path)
        return jf
    def leave_client(pg):
        if pg.evaluate("document.body.classList.contains('client')"):
            pg.locator('[data-act=pinOpen]').first.click(); pg.wait_for_timeout(300)
            for k in exit_pin():
                pg.locator(f'[data-act=pinKey][data-k="{k}"]').first.click(); pg.wait_for_timeout(100)
            pg.wait_for_timeout(400)
    def fill_client(pg, name, street, unit, phone='', email=''):
        go(pg, 'client')
        for f, v in [('client.name', name), ('client.email', email), ('client.phone', phone), ('prop.street', street), ('prop.unit', unit)]:
            pg.fill(f'[data-bind="{f}"]', v); pg.dispatch_event(f'[data-bind="{f}"]', 'change'); pg.wait_for_timeout(120)
        if pg.locator('select[data-bind="prop.city"]').count():
            pg.select_option('select[data-bind="prop.city"]', 'Parksville'); pg.wait_for_timeout(200)
    def new_job(pg):
        go(pg, 'jobs'); pg.locator('[data-act=newJob]').first.click(); pg.wait_for_timeout(600)

    b, pg, errs = open_app(p, demo=False)
    if pg.locator('[data-act=newJob]').count():
        pg.locator('[data-act=newJob]').first.click(); pg.wait_for_timeout(600)
    fill_client(pg, 'QA Unit', '100 Sample Road', 'Unit B')
    new_area(pg); add_work(pg, *RETEST_SVC)
    want = '100 Sample Road, Unit B, Parksville'
    go(pg, 'site'); site = pg.inner_text('#main')
    check('121: Site shows the unit', want in site, site[:300])
    href = pg.locator('#main a[href*="google.com/maps"]').first.get_attribute('href') or ''
    check('121: directions are routed as before (street and town, no unit)', 'Unit' not in href and '100%20Sample%20Road' in href, href)
    check('121: header shows the unit', 'Unit B' in pg.inner_text('#hSub'), pg.inner_text('#hSub'))
    present(pg); lead = pg.locator('.lead').first.inner_text() if pg.locator('.lead').count() else ''
    check('121: proposal shows the unit', want in lead, lead)
    pdf = pg.pdf(format='Letter', print_background=True)
    try:
        from pypdf import PdfReader
        r = PdfReader(io.BytesIO(pdf)); txt = ' '.join(pg_.extract_text() or '' for pg_ in r.pages)
        check('121: the printed proposal (Letter PDF) shows the unit', 'Unit B' in txt, txt[:300])
    except ImportError:
        check('121: pypdf is installed for the PDF check', False)
    leave_client(pg)
    jf = job_file(pg)
    check('121: crew sheet shows the unit', 'Unit B' in jf['estimate'].get('crewText', ''), jf['estimate'].get('crewText', '')[:200])
    check('121: the job file keeps street1 and street2 separate', jf['customer']['address']['street1'] == '100 Sample Road' and jf['customer']['address']['street2'] == 'Unit B', jf['customer']['address'])
    # a second unit at the same street, and one with no unit; enough estimates for the job list search box
    new_job(pg); fill_client(pg, 'QA Unit A', '100 Sample Road', 'Unit A')
    new_job(pg); fill_client(pg, 'QA No Unit', '200 Sample Road', '')
    go(pg, 'site'); site2 = pg.inner_text('#main')
    check('121: a blank unit leaves no extra comma', '200 Sample Road, Parksville' in site2 and ', ,' not in site2, site2[:300])
    for i in range(5):
        new_job(pg); fill_client(pg, f'QA Filler {i}', f'{300 + i} Other Street', '')
    go(pg, 'jobs'); lst = pg.inner_text('#main')
    check('121: the job list tells the two units apart', '100 Sample Road, Unit B' in lst and '100 Sample Road, Unit A' in lst, lst[:500])
    check('121: the job list shows no stray comma for a blank unit', ', ,' not in lst and '200 Sample Road ·' in lst, lst[:500])
    if pg.locator('#jobFind').count():
        pg.fill('#jobFind', 'Unit B'); pg.dispatch_event('#jobFind', 'input'); pg.wait_for_timeout(400)
        hits = pg.inner_text('#main')
        check('121: search finds the estimate by unit', 'QA Unit' in hits and 'Unit B' in hits and 'QA Unit A' not in hits, hits[:400])
        pg.fill('#jobFind', '100 Sample Road Parksville'); pg.dispatch_event('#jobFind', 'input'); pg.wait_for_timeout(400)
        check('121: search by street and town still works', 'QA Unit A' in pg.inner_text('#main'), pg.inner_text('#main')[:300])
        pg.fill('#jobFind', ''); pg.dispatch_event('#jobFind', 'input'); pg.wait_for_timeout(300)
    else:
        check('121: the job list offers search', False, 'no search box')
    check('121 (addresses): no script errors', not errs, '; '.join(errs))
    b.close()

    # ---- a shared phone number: the real search and pick, against stand-in Homeworks records
    people = [
        {'id': 71, 'fullName': 'Jamie Example', 'email': 'jamie@example.invalid', 'phone': '(250) 555-0101', 'cell': '', 'status': 'ACTIVE', 'address': {'street1': '100 Sample Road', 'street2': '', 'city': 'Parksville', 'zip': ''}, 'properties': []},
        {'id': 72, 'fullName': 'Morgan Example', 'email': '', 'phone': '250.555.0101', 'cell': '', 'status': 'ACTIVE', 'address': {'street1': '100 Sample Road', 'street2': '', 'city': 'Parksville', 'zip': ''}, 'properties': []}]
    def hw(route):
        body = json.loads(route.request.post_data or '{}'); w = (body.get('variables') or {}).get('w') or {}
        def hit(m, o):
            for k, v in o.items():
                if k == 'address':
                    return str(v['street1']['contains']).lower() in m['address']['street1'].lower()
                if k == 'id':
                    return m['id'] == v.get('equals')
                c = v.get('contains', v.get('equals'))
                if c is not None and str(c).lower() in str(m.get(k) or '').lower():
                    return True
            return False
        out = [m for m in people if any(hit(m, o) for o in (w.get('OR') or []))]
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'data': {'customers': out}}))
    def panel(name, phone, email=''):
        b, pg, errs = open_app(p, demo=False)
        pg.route('https://hw.test/**', hw)
        pg.evaluate("""() => { localStorage.setItem('oce-hw', JSON.stringify({ access: 'test', exp: Date.now() + 3600e3 })); localStorage.setItem('oce-hw-gql', 'https://hw.test/graphql'); }""")
        if pg.locator('[data-act=newJob]').count():
            pg.locator('[data-act=newJob]').first.click(); pg.wait_for_timeout(600)
        fill_client(pg, name, '100 Sample Road', '', phone, email)
        new_area(pg); add_work(pg, *RETEST_SVC)
        go(pg, 'send'); pg.click('[data-act=sendHW]'); pg.wait_for_timeout(600)
        if pg.locator('[data-ovr]').count():
            pg.fill('[data-ovr]', 'retest of the shared phone rule'); pg.dispatch_event('[data-ovr]', 'input')
            pg.click('[data-act=sendOverride]'); pg.wait_for_timeout(600)
        pg.wait_for_selector('[data-act=hwPick]', timeout=8000); pg.wait_for_timeout(500)
        st = {'listed': pg.evaluate("[...document.querySelectorAll('[data-act=hwPick]')].map(x => x.dataset.v)"),
              'chosen': pg.evaluate("[...document.querySelectorAll('[data-act=hwPick].on')].map(x => x.dataset.v)"),
              'create': pg.locator('[data-act=hwGo]').first.is_enabled()}
        return b, pg, errs, st
    b, pg, errs, st = panel('Jamie Example', '2505550101')
    check('121: the search returns both customers on the shared number', {'71', '72'} <= set(st['listed']), st)
    check('121: an exact name on a shared number waits for a choice (nothing preselected, Create off)', st['chosen'] in ([], ['new']) and '71' not in st['chosen'] and not st['create'], st)
    pg.locator('[data-act=hwPick][data-v="71"]').first.click(); pg.wait_for_timeout(300)
    if pg.locator('[data-act=hwProp][data-v=new]').count():
        pg.locator('[data-act=hwProp][data-v=new]').first.click(); pg.wait_for_timeout(300)
    check('121: Derek can still choose the customer by hand', pg.evaluate("[...document.querySelectorAll('[data-act=hwPick].on')].map(x => x.dataset.v)") == ['71'] and pg.locator('[data-act=hwGo]').first.is_enabled())
    check('121 (shared phone): no script errors', not errs, '; '.join(errs)); b.close()
    b, pg, errs, st = panel('Someone New', '250-555-0101')
    check('121: an unrelated name on the shared number waits', '71' not in st['chosen'] and '72' not in st['chosen'] and not st['create'], st); b.close()
    people.pop()  # control: Morgan moves to another number, Jamie alone has it
    b, pg, errs, st = panel('Jamie Example', '2505550101', 'jamie@example.invalid')
    check('121: control: one customer on the number with the exact name and email is still preselected', st['chosen'] == ['71'], st); b.close()



# Reported landscape handoff: artwork-only attachment, approval, and compact print.
def design_proposal(p):
    import base64, io, struct, zlib
    from pypdf import PdfReader
    def chunk(k, d):
        return struct.pack('>I', len(d))+k+d+struct.pack('>I', zlib.crc32(k+d)&0xffffffff)
    png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',2,2,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\x00\x80\xb0\x80\x80\xb0\x80'*2))+chunk(b'IEND',b'')
    b,pg,errs=open_app(p,1280,800,False,demo=False)
    try:
        go(pg,'jobs')
        row={'objectId':'p','name':'New patio','type':'patio','unit':'sq ft','quantity':192,'assetId':None,'serviceCandidate':None,'reviewRequired':True}
        pkt={'format':'oc-design-estimate-handoff','schema':1,'status':'DRAFT_REVIEW_ONLY','source':{'conceptId':'qa-art','revision':1,'name':'QA garden'},'lines':[row]}
        def upload(sel, v):
            pg.locator(sel).set_input_files({'name':'qa-design.json','mimeType':'application/json','buffer':json.dumps(v).encode()})
        upload('#designIn',pkt)
        pg.wait_for_selector('#designReview',timeout=10000)
        opts=pg.locator('#designSvc0 option').evaluate_all('(xs)=>xs.map(x=>x.value)')
        sid=next((x for x in ['474968','474966','474973','474974'] if x in opts),None)
        check('design: compatible paver service in current Master',bool(sid),opts)
        if not sid: return
        pg.select_option('#designSvc0',value=sid)
        pg.click('[data-act=designMap]')
        pg.wait_for_selector('input[data-m=area]',timeout=10000)
        check('design: measured area imported',float(pg.locator('input[data-m=area]').first.input_value())==192)
        for key,val in [('len','56'),('exc','6'),('hours','4'),('depth','3')]:
            loc=pg.locator('input[data-m='+key+']')
            if loc.count() and loc.first.is_visible() and not loc.first.input_value():
                loc.first.fill(val);loc.first.dispatch_event('change')
        go(pg,'site')
        pkt['artwork']={'schema':1,'mode':'after','plan':{'kind':'measured-plan','data':'data:image/png;base64,'+base64.b64encode(png).decode(),'width':2,'height':2,'legend':[{'code':'01','name':'New patio','material':'','scope':'proposed','quantity':192,'unit':'ft²','type':'patio'}]}}
        before=pg.evaluate('JSON.stringify(window.__oc?.job?.areas||[])') if pg.evaluate('!!window.__oc') else None
        upload('#designArtIn',pkt)
        pg.wait_for_selector('[data-act=designArtApprove]',timeout=10000)
        pg.once('dialog',lambda d:d.accept())
        pg.click('[data-act=designArtApprove]')
        pg.wait_for_selector('[data-act=designArtOff]',timeout=10000)
        if before is not None: check('design: artwork attach preserves items',before==pg.evaluate('JSON.stringify(window.__oc.job.areas)'))
        present(pg)
        pg.wait_for_selector('.cv .design-art img',timeout=10000)
        check('design: plan present in proposal',pg.locator('.cv .design-art img').count()==1)
        check('design: measured scope shown','192 sq ft' in pg.locator('.cv').inner_text())
        check('design: reference key shown','Plan reference key' in pg.locator('.cv').inner_text())
        check('design: premium layout applied',pg.locator('.cv-premium').count()==1)
        pg.wait_for_timeout(500)
        pdf=PdfReader(io.BytesIO(pg.pdf(format='Letter',print_background=True,prefer_css_page_size=True)))
        pages=[(x.extract_text() or '').strip() for x in pdf.pages]
        check('design: plan caption prints',any('Rendered landscape plan' in x for x in pages))
        check('design: reference key prints',any('Plan reference key' in x for x in pages))
        check('design: no empty page',all(len(x)>0 for x in pages),[len(x) for x in pages])
        check('design: no cover-only first page', 'Rendered landscape plan' in pages[0] or 'Our recommendation' in pages[0],pages[0][:250])
        check('design: compact proposal',len(pages)<=5,len(pages))
        check('design: no script errors',not errs,'; '.join(errs))
    finally:
        b.close()

def presentation_dialogs(p):
    """Exercise strict review handling with synthetic dialogs and no private data."""
    supplier = 'Material costs are still estimates. Confirm supplier terms before making a firm offer. Continue to presentation?'
    basis = ('Review local estimate inputs.\nThis estimate $1,234.56 including GST.\n'
             'Current book for this scope $987.65 including GST.\n'
             'Continue using this estimate? No price release will be made.')
    allowed = [
        ('no reviews', [], []),
        ('supplier review', [('confirm', supplier)], ['supplier']),
        ('basis review', [('confirm', basis)], ['basis']),
        ('both reviews', [('confirm', basis), ('confirm', supplier)], ['basis', 'supplier']),
    ]
    rejected = [
        ('unknown confirmation', [('confirm', 'Approve an unrelated change?')]),
        ('alert', [('alert', supplier)]),
        ('input prompt', [('prompt', supplier)]),
        ('duplicate supplier review', [('confirm', supplier), ('confirm', supplier)]),
        ('duplicate basis review', [('confirm', basis), ('confirm', basis)]),
        ('reversed review order', [('confirm', supplier), ('confirm', basis)]),
        ('nonfinite amount', [('confirm', basis.replace('$1,234.56', '$NaN'))]),
        ('extra approval text', [('confirm', basis + '\nApprove another action too.')]),
    ]
    b = p.chromium.launch()
    pg = b.new_page()
    try:
        def fixture(dialogs):
            pg.set_content('<button data-act="go" data-v="present">Present</button><script>'
                           '(() => { const dialogs = ' + json.dumps(dialogs) + ';'
                           'document.querySelector("button").onclick = () => {'
                           'window.answers = dialogs.map(([kind, message]) => window[kind](message));'
                           'document.body.insertAdjacentHTML("beforeend", \'<div class="cv">Synthetic proposal</div>\');'
                           '}; })();</script>')

        for name, dialogs, expected in allowed:
            fixture(dialogs)
            actual = present(pg)
            check('Present handler accepts ' + name,
                  actual == expected and pg.evaluate('answers') == [True] * len(dialogs), actual)
        for name, dialogs in rejected:
            fixture(dialogs)
            failure = ''
            try:
                present(pg)
            except AssertionError as exc:
                failure = str(exc)
            check('Present handler rejects ' + name, failure.startswith('Unexpected Present dialog:'), failure)
        fixture([('confirm', supplier)])
        check('Present handler remains usable after rejection', present(pg) == ['supplier'])
    finally:
        b.close()


def design_extra_scope(p):
    # A synthetic additional-work handoff in the existing isolated browser harness.
    b, pg, errs = open_app(p, 800, 1100, True, demo=False)
    try:
        go(pg, 'jobs')
        base = dict(reviewRequired=True, source='QA tape')
        edge = dict(base, id='scope:edge', label='Old edging', kind='edge-removal',
                    unit='linear ft', qty=40, basis='measured', control=0, wasteLoads=[40, 75])
        cleanup = dict(base, id='scope:south', label='South side', kind='cleanup',
                       unit='sq ft', qty=None, basis='unresolved', control=None)
        pkt = dict(format='oc-design-estimate-handoff', schema=1, status='DRAFT_REVIEW_ONLY',
                   source=dict(conceptId='qa-extra', revision=1, name='QA review'),
                   lines=[], additionalScope=[edge, cleanup])

        def upload():
            pg.locator('#designIn').set_input_files(dict(name='qa-extra.json',
                mimeType='application/json', buffer=json.dumps(pkt).encode()))

        upload()
        review = pg.locator('#designReview')
        review.wait_for(state='visible', timeout=10000)
        detail = review.inner_text()
        check('extra scope: two manual rows required', '2 unresolved' in detail)
        check('extra scope: exact length and disposal loads', '40 linear ft' in detail and '40 / 75 kg' in detail)
        check('extra scope: missing area is unresolved', 'Quantity unresolved (sq ft)' in detail)
        check('extra scope: no automatic mapping', review.locator('[data-act=designMap]').count() == 0)
        before = pg.locator('#hTotal').inner_text()
        pg.locator('#designNote0').fill('Covered in preparation allowance')
        pg.locator('[data-act=designManual][data-i="0"]').click()
        check('extra scope: one left after manual decision', '1 unresolved' in review.inner_text())
        pg.once('dialog', lambda d: d.accept())
        pg.locator('[data-act=designRetain][data-i="1"]').click()
        check('extra scope: separate exclusion resolves second row', '0 unresolved' in review.inner_text())
        check('extra scope: no price added', pg.locator('#hTotal').inner_text() == before)
        go(pg, 'jobs')
        edge['qty'] = 42
        upload()
        pg.locator('#designImportStatus').filter(has_text='Nothing was replaced').wait_for(timeout=10000)
        check('extra scope: same-revision disagreement kept original', pg.locator('#designReview').count() == 0)
        check('extra scope: no script errors', not errs, str(errs))
    finally:
        b.close()


def material_editor(p):
    """Exercise the real staff form with the existing demo and no external writes."""
    b, pg, errs = open_app(p, 800, 1100, True)
    try:
        if pg.locator('body.client').count():
            exit_button = pg.locator('[data-act=pinOpen]')
            if exit_button.count():
                exit_button.click()
                for digit in exit_pin():
                    pg.locator(f'[data-act=pinKey][data-k="{digit}"]').click()
        go(pg, 'send')
        total = pg.locator('#hTotal').inner_text()
        row_btn = pg.locator('.it').filter(has=pg.locator('[data-act=orderEdit]').filter(has_text='Cost, pack and stock')).filter(has_not_text='Quote required').first.locator('[data-act=orderEdit]')
        group = row_btn.locator('xpath=ancestor::details[1]')
        if not row_btn.is_visible():
            group.locator('summary').click()
        seen = []
        def dialog(d):
            seen.append(d.message)
            d.dismiss()
        pg.on('dialog', dialog)
        row_btn.click()
        pg.locator('#orderEdit_stock').wait_for(state='visible')
        check('material editor opens without native dialogs', not seen)
        check('material editor fits tablet width', overflow(pg) <= 0)
        price_input = pg.locator('#orderEdit_price')
        check('material editor preloads a positive current cost', float(price_input.input_value()) > 0)
        pg.locator('#orderEdit_stock').fill('9999')
        pg.get_by_role('button', name='Save purchase check').click()
        pg.locator('#sheet').wait_for(state='hidden', timeout=10000)
        check('material input saved without dialogs', not seen and 'Purchase check saved' in pg.inner_text('#main'))
        check('customer total unchanged by purchase stock', pg.locator('#hTotal').inner_text() == total)
        check('on-hand material removes purchase cost', 'Buy 0' in row_btn.locator('xpath=ancestor::div[contains(@class,"it")][1]').inner_text() and '$0.00 purchase cost' in row_btn.locator('xpath=ancestor::div[contains(@class,"it")][1]').inner_text())
        check('purchase confirmation still required', 'Check material costs before a firm quote' in pg.inner_text('#main'))
        row_btn.click()
        check('saved stock is prefilled', pg.locator('#orderEdit_stock').input_value() == '9999')
        pg.locator('#orderEdit_stock').fill('3')
        pg.locator('#sheet [data-act=closeSheet]').click()
        if not row_btn.is_visible():
            group.locator('summary').click()
        row_btn.click()
        check('cancel did not save changed stock', pg.locator('#orderEdit_stock').input_value() == '9999')
        pg.locator('#sheet [data-act=closeSheet]').click()
        pg.reload()
        pg.wait_for_selector('[data-act=go][data-v=send]', timeout=30000)
        go(pg,'send')
        if not row_btn.is_visible():
            group.locator('summary').click()
        row_btn.click()
        check('persisted stock survives browser reload', pg.locator('#orderEdit_stock').input_value() == '9999')
        check('reloaded total unchanged', pg.locator('#hTotal').inner_text() == total)
        pg.locator('#sheet [data-act=closeSheet]').click()
        check('material editor no script errors', not errs, '; '.join(errs))
    finally:
        b.close()

SECTIONS = {'design_extra_scope': design_extra_scope, 'material_editor': material_editor, 'presentation_dialogs': presentation_dialogs, 'design_proposal': design_proposal, 'services': services, 'tiles': tiles, 'client': client, 'responsive': responsive, 'dig': dig, 'rules': rules, 'handoff': handoff, 'functions': functions, 'planfee': planfee, 'retest120': retest120, 'retest121': retest121}
if __name__ == '__main__':
    want = sys.argv[1:] or list(SECTIONS)
    with sync_playwright() as p:
        for name in want:
            n0, f0 = CHECKS[0], len(FAILS)
            try:
                SECTIONS[name](p)
            except Exception as e:  # a crashed section is a failure, not a skipped one
                check(name + ' ran to the end', False, str(e).split('\n')[0][:300])
            print(f'{name}: {CHECKS[0] - n0} checks, {len(FAILS) - f0} failed', flush=True)
    print(json.dumps({'checked': CHECKS[0], 'failed': len(FAILS)}))
    sys.exit(1 if FAILS else 0)
