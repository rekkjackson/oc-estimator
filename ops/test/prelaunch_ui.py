#!/usr/bin/env python3
"""Browser checks for the prelaunch repair brief (Dec 18, 2026): one section per ticket (OC-..).
   python3 ops/test/prelaunch_ui.py [OC-03,OC-04]   (no passcode; /api/quote is answered here, nothing leaves the machine)
   Each section records a missing control as a failed check rather than stopping, so the same file run against the
   audited build gives the 'before' result."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import attach, ORIGIN
from playwright.sync_api import sync_playwright

FAILS, CHECKS = [], [0]
ONLY = [x for x in (sys.argv[1] if len(sys.argv) > 1 else '').split(',') if x]


def check(name, ok, detail=''):
    CHECKS[0] += 1
    if ok:
        print('ok  ', name)
    else:
        FAILS.append(name)
        print('FAIL', name, '' if detail in ('', None) else str(detail)[:600])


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


_FILER = []
def filer_bundle():
    """the filer bundled once (FILER=path to use another build)"""
    if not _FILER:
        import subprocess, tempfile
        out = os.environ.get('FILER') or os.path.join(tempfile.mkdtemp(), 'filer.mjs')
        if not os.environ.get('FILER'):
            root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')
            subprocess.run(['npx', '-y', 'esbuild', 'functions/api/quote.js', '--bundle', '--format=esm', '--outfile=' + out, '--log-level=warning'], cwd=root, check=True)
        _FILER.append(out)
    return _FILER[0]


def follow_link(partial):
    """the link Lead Intake would put in the email for this saved quote, from the filer's own code"""
    import subprocess
    js = "const f = await import(process.argv[1]); let q = ''; for await (const c of process.stdin) q += c; q = JSON.parse(q); const r = f.savedLines(q, { postal: q.postal }); process.stdout.write(JSON.stringify({ link: r.resume, ok: f.RESUME_RE.test(r.resume) }));"
    r = subprocess.run(['node', '--input-type=module', '-e', js, 'file://' + filer_bundle()], input=json.dumps(partial), capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def h2(pg):
    return pg.locator('#app h2').first.inner_text()


def nxt(pg, wait=350):
    pg.click('#nextb', force=True)
    pg.wait_for_timeout(wait)


def ans(pg, *pairs):
    for q, v in pairs:
        pg.click(f'[data-ask={q}][data-v="{v}"]')
        pg.wait_for_timeout(120)


def partials(sent):
    return [x for x in sent if x.get('kind') == 'partial']


def leave(pg):
    pg.evaluate("dispatchEvent(new Event('pagehide'))")
    pg.wait_for_timeout(300)


with sync_playwright() as p:
    # ---- prelaunch brief
    # each ticket runs on its own: an element missing on an older build is a failed check, not a crash
    def section(name, fn):
        if ONLY and name not in ONLY:
            return
        try:
            fn()
        except Exception as e:
            import traceback; tb = [f for f in traceback.extract_tb(e.__traceback__) if f.filename == __file__][-1]
            check(name + ' (ran to the end)', False, str(e).split('\n')[0][:200] + f' (line {tb.lineno})')
    def oc03():
        # OC-03: a saved quote follows every change (frequency, first cut, size); the tick clears and "Email updated quote" resaves
        def mow_estimate(pg):
            pg.click('.sz[data-pre=mow][data-i="2"]')
            pg.wait_for_timeout(300)
            pg.click('[data-first=mow][data-v="1"]')
            pg.wait_for_timeout(200)
            ans(pg, ('lawnlook', 'some'), ('reach', 'yes'))
            nxt(pg)
            if 'About the yard' in h2(pg):
                nxt(pg)
        b, pg, errs, sent = open_quote(p, '?s=mow', keep_pc='V9P 2M9')
        mow_estimate(pg)
        pg.click('[data-emopen]')
        pg.wait_for_timeout(200)
        pg.fill('#em0', 'oc03@example.com')
        pg.click('[data-save]')
        pg.wait_for_selector('#emq .ok')
        first = partials(sent)[-1]
        pg.click('.pline [data-edit="0"]')
        pg.wait_for_timeout(300)
        pg.click('[data-freq=mow][data-v="2w"]')
        pg.wait_for_timeout(200)
        nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
        t = pg.inner_text('#emq')
        check('OC-03: after a change the tick is gone and "Email updated quote" is offered', '✓' not in t and pg.locator('[data-resave]').count() == 1 and 'Email updated quote' in pg.inner_text('[data-resave]'), t)
        n0 = len(partials(sent))
        leave(pg)
        pp = partials(sent)
        check('OC-03: a frequency change alone is saved for the copy on leaving', len(pp) == n0 + 1 and pp[-1]['copyEmail'] == 'oc03@example.com' and pp[-1]['lines'][0]['freq'] == '2w' and first['lines'][0]['freq'] == '1w', [x['lines'][0].get('freq') for x in pp])
        pg.click('.pline [data-edit="0"]')
        pg.wait_for_timeout(300)
        pg.click('[data-freq=mow][data-v="1w"]')
        pg.wait_for_timeout(200)
        pg.click('[data-first=mow][data-v="0"]')
        pg.wait_for_timeout(200)
        nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
        n0 = len(partials(sent))
        leave(pg)
        pp = partials(sent)
        check('OC-03: weekly again with no first cut is saved too', len(pp) == n0 + 1 and pp[-1]['lines'][0]['first'] is False and pp[-1]['lines'][0]['freq'] == '1w', pp[-1]['lines'][0] if pp else pp)
        pg.click('.pline [data-edit="0"]')
        pg.wait_for_timeout(300)
        pg.click('.sz[data-pre=mow][data-i="1"]')
        pg.wait_for_timeout(300)
        nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
        def down2(route):
            if route.request.method == 'POST' and json.loads(route.request.post_data or '{}').get('kind') == 'partial':
                return route.fulfill(status=503, body='down')
            return route.fallback()
        pg.route('**/api/quote*', down2)
        pg.click('[data-resave]')
        pg.wait_for_timeout(500)
        t = pg.inner_text('#emq')
        check('OC-03: a failed resave says so, keeps the button and shows no tick', 'couldn’t save the update' in t and '✓' not in t and pg.locator('[data-resave]').is_enabled(), t)
        pg.unroute('**/api/quote*')
        pg.click('[data-resave]')
        pg.wait_for_selector('#emq .ok')
        t = pg.inner_text('#emq')
        last = partials(sent)[-1]
        check('OC-03: the retry saves the current quote and confirms the update', 'Updated' in t and 'oc03@example.com' in t and last['lines'][0]['q'] != first['lines'][0]['q'] and last['lines'][0]['first'] is False, [t, last['lines'][0]])
        check('OC-16: the copy is promised within one business day, not an hour or two', 'one business day' in t and 'hour or two' not in pg.inner_text('#app'), t)
        n0 = len(partials(sent))
        leave(pg)
        check('OC-03: nothing changed, nothing resent', len(partials(sent)) == n0)
        check('no page errors (OC-03)', not errs, '; '.join(errs))
        b.close()
    section('OC-03', oc03)

    # open the page with a seeded selection (as the audit did), then answer whatever is still asked until the price screen
    def seeded(sel, extra=None, advance=True):
        b = p.chromium.launch()
        c = b.new_context(viewport={'width': 390, 'height': 800}, service_workers='block', timezone_id='America/Vancouver')
        attach(c)
        sent = []
        def api(route):
            if route.request.method == 'POST':
                body = json.loads(route.request.post_data or '{}'); sent.append(body)
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'ref': body.get('ref', '')}))
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': False}))
        c.route('**/api/quote*', api)
        d = dict({'at': 0, 'sel': [dict({'todo': {}, 'unsure': False, 'first': False}, **x) for x in sel], 'pc': 'V9P 2M9', 'step': 'price', 'ref': 'OCQ-261218-TST1'}, **(extra or {}))
        c.add_init_script("(() => { const d = " + json.dumps(d) + "; d.at = Date.now(); sessionStorage.setItem('ocq-draft-2', JSON.stringify(d)); })()")
        pg = c.new_page(); pg.set_default_timeout(8000)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
        pg.goto(ORIGIN + 'quote/index.html'); pg.wait_for_selector('#app h2')
        for _ in range(8 if advance else 0):
            if h2(pg).startswith(('Your price', 'Your estimate')) or pg.locator('table.sum').count():
                break
            # only the service's own questions still unanswered (never a level, a count or a size the seed already set)
            keys = pg.evaluate("[...new Set([...document.querySelectorAll('[data-ask]')].map(b => b.dataset.ask))].filter(k => !document.querySelector(`[data-ask='${k}'][aria-pressed=true]`))")
            for k in keys:
                bt = pg.locator(f'[data-ask="{k}"]').first
                if bt.is_visible():
                    bt.click(); pg.wait_for_timeout(120)
            nxt(pg)
        return b, pg, errs, sent
    def ovl(pg):
        return pg.inner_text('#app .ovl') if pg.locator('#app .ovl').count() else ''
    def oc04():
        # cleanup + mulch, both orders; one cleanup and two
        for order in (['cleanup', 'mulch'], ['mulch', 'cleanup']):
            for times in (1, 2):
                sel = [{'id': i, 'tier': 'S', 'q': 400 if i == 'mulch' else 5000, 'times': times if i == 'cleanup' else 1} for i in order]
                b, pg, errs, sent = seeded(sel)
                t = ovl(pg)
                check(f'OC-04 cleanup + mulch ({"→".join(order)}, {times} cleanup): both kept, the agreed wording, no second Remove button',
                      'Fresh mulch is separate from your cleanup' in t and 'count shared preparation only once' in t and pg.locator('.ovl [data-rm]').count() == 0
                      and pg.locator('#p-mulch').count() == 1 and pg.locator('#p-cleanup').count() == 1 and 'don’t charge twice' not in pg.inner_text('#app'), t)
                check(f'OC-04 cleanup + mulch ({times} cleanup): asks which visit only for two cleanups', (pg.locator('[data-pair=mulchvisit]').count() == 3) == (times == 2), t)
                if times == 2 and order[0] == 'cleanup':
                    pg.click('[data-pair=mulchvisit][data-v=fall]'); pg.wait_for_timeout(150)
                    pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'pair@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
                    last = [x for x in sent if x.get('kind') == 'partial'][-1]
                    pr = [x for x in last.get('pairs', []) if x['k'] == 'mulchvisit']
                    check('OC-04 the answer and the office rule travel with the saved quote', pr and pr[0]['v'] == 'fall' and 'PAIRED: Seasonal cleanup' in last['text'] and 'The fall cleanup' in last['text'] and 'only once' in last['text'], [pr, last['text'][-400:]])
                    # removing mulch with its own line control: Undo works, and it is not offered straight back
                    pg.click('#p-mulch [data-rm]'); pg.wait_for_timeout(250)
                    check('OC-04 a removed mulch is not recommended again', pg.locator('[data-recadd=mulch]').count() == 0 and pg.locator('[data-undo]').count() == 1, pg.inner_text('#app')[:600])
                    pg.click('[data-undo]'); pg.wait_for_timeout(250)
                    check('OC-04 Undo puts mulch back with the pairing', pg.locator('#p-mulch').count() == 1 and 'Fresh mulch is separate' in ovl(pg))
                check('no page errors (OC-04 cleanup + mulch)', not errs, '; '.join(errs))
                b.close()
        # cleanup + edging: the cleanup's actual level decides the wording; the edge type is the edging preference
        for pref, want in (('F', 'A Foundation cleanup doesn’t recut'), ('S', 'Your Signature cleanup recuts natural bed edges'), ('P', 'Your Premier cleanup recuts'), ('', 'Signature and Premier cleanups recut natural bed edges; Foundation doesn’t')):
            b, pg, errs, sent = seeded([{'id': 'cleanup', 'tier': 'S', 'q': 5000, 'pref': pref}, {'id': 'edging', 'tier': 'S', 'q': 100}])
            t = ovl(pg)
            check(f'OC-04 cleanup ({pref or "no preference"}) + edging: says what that level includes, asks the edge type', want in t and pg.locator('[data-pair=edgetype]').count() == 4 and pg.locator('.ovl [data-rm]').count() == 0, t)
            if pref == 'F':
                pg.click('[data-pair=edgetype][data-v=P]'); pg.wait_for_timeout(150)
                check('OC-04 choosing a brick border sets the edging preference to Premier', 'Premier' in pg.inner_text('#p-edging') and 'Signature' not in pg.inner_text('#p-edging'), pg.inner_text('#p-edging'))
            b.close()
        for pref, want in (('F', 'Foundation garden care doesn’t include shrub shaping'), ('S', 'Your Signature garden care includes light shaping'), ('', 'Signature and Premier garden care include light shaping')):
            b, pg, errs, sent = seeded([{'id': 'gardencare', 'tier': 'S', 'q': 400, 'pref': pref}, {'id': 'shrubs', 'tier': 'X', 'q': 5}])
            t = ovl(pg)
            check(f'OC-04 garden care ({pref or "no preference"}) + shrubs: scope asked, shrub pruning kept', want in t and pg.locator('[data-pair=shrubscope]').count() == 3 and pg.locator('#p-shrubs').count() == 1, t)
            b.close()
        for order in (['lawnreno', 'aerate'], ['aerate', 'lawnreno']):
            b, pg, errs, sent = seeded([{'id': i, 'tier': 'S' if i == 'lawnreno' else 'X', 'q': 5000} for i in order])
            t = ovl(pg)
            check(f'OC-04 renovation + aeration ({"→".join(order)}): asks which lawn, aeration stays priced', 'Every lawn renovation includes aeration' in t and pg.locator('[data-pair=aeratelawn]').count() == 3 and re.search(r'\$\d', pg.inner_text('#p-aerate')), t)
            b.close()
        for order in (['cleanup', 'leaves'], ['leaves', 'cleanup']):
            b, pg, errs, sent = seeded([{'id': i, 'tier': 'S' if i == 'cleanup' else 'X', 'q': 5000} for i in order])
            t = ovl(pg)
            check(f'OC-04 cleanup + leaves ({"→".join(order)}): asks about timing, both kept', 'separate visit after the leaves fall' in t and pg.locator('[data-pair=leaftiming]').count() == 3 and pg.locator('#p-leaves').count() == 1, t)
            b.close()
    section('OC-04', oc04)

    def oc05():
        # the preferred level (or "no preference") everywhere: estimate, contact summary, saved text and structured lines
        cases = [('mulch', 'F', 'Foundation'), ('mulch', 'S', 'Signature'), ('mulch', '', None), ('edging', 'F', 'Foundation'), ('edging', 'S', 'Signature'), ('edging', 'P', 'Premier'), ('edging', '', None)]
        for sid, pref, name in cases:
            b, pg, errs, sent = seeded([{'id': sid, 'tier': 'S', 'q': 800 if sid == 'mulch' else 100, 'pref': pref}])
            est = pg.inner_text(f'#p-{sid}')
            pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'lvl@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
            last = partials(sent)[-1]; ln = last['lines'][0]
            others = [n for n in ('Foundation', 'Signature', 'Premier') if n != name]
            row = [x for x in last['text'].split('\n') if x.startswith('- ')][0]
            if name:
                good = ln['tier'] == name and ln['pref'] == name and ('(' + name + ')') in row and not any(n in row for n in others) and not any(n in est for n in others)
            else:
                good = ln['tier'] == '' and ln['pref'] == 'no preference' and '(no level preference)' in row and not any(n in row for n in ('Foundation', 'Signature', 'Premier'))
            check(f'OC-05 {sid} with {name or "no preference"}: one level on the estimate, the saved text and the structured line', good and 'price' not in ln, [est, row, ln])
            b.close()
    section('OC-05', oc05)

    def oc06():
        # save a quote, build its link the way the office email does, open it in a fresh browser, save again, compare every line
        KEYS = ('id', 'kind', 'q', 'unit', 'tier', 'pref', 'freq', 'times', 'first', 'ans', 'needsMeasurement')
        def lines_of(partial):
            return [{k: l.get(k) for k in KEYS} for l in partial['lines']]
        def save(pg, sent, em):
            pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', em); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
            return partials(sent)[-1]
        def roundtrip(name, pg, sent):
            first = save(pg, sent, 'rt@example.com')
            fl = follow_link(first)
            check(f'OC-06 {name}: a link is made and passes the shared pattern', fl['link'] and fl['ok'], fl)
            if not fl['link']:
                return
            b2, pg2, errs2, sent2 = open_quote(p, fl['link'][len('/quote/'):].replace('?', '?', 1))
            for _ in range(6):
                if h2(pg2).startswith(('Your price', 'Your estimate')):
                    break
                if pg2.locator('#pc').count():   # a fresh browser: the postal code is never in the link
                    pg2.fill('#pc', 'V9P 2M9'); pg2.press('#pc', 'Enter'); pg2.wait_for_timeout(350); continue
                nxt(pg2)
            again = save(pg2, sent2, 'rt@example.com')
            if first.get('pairs'):
                check(f'OC-06 {name}: pairing answers survive the email link', first['pairs'] == again.get('pairs'), again.get('pairs'))
            a, z = lines_of(first), lines_of(again)
            check(f'OC-06 {name}: every line is the same after reopening on a fresh browser', a == z and h2(pg2).startswith(('Your price', 'Your estimate')), {'before': a, 'after': z, 'screen': h2(pg2)})
            check(f'OC-06 {name}: no personal details in the link', 'rt@example.com' not in fl['link'] and 'V9P' not in fl['link'], fl['link'])
            check(f'no page errors (OC-06 {name})', not errs2, '; '.join(errs2))
            b2.close()
        # answered mowing quote, through the controls
        b, pg, errs, sent = open_quote(p, '?s=mow', keep_pc='V9P 2M9')
        pg.click('.sz[data-pre=mow][data-i="2"]'); pg.wait_for_timeout(300)
        pg.click('[data-first=mow][data-v="1"]'); pg.wait_for_timeout(200)
        ans(pg, ('lawnlook', 'some'), ('reach', 'yes'))
        nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
        roundtrip('answered mowing', pg, sent); b.close()
        b, pg, errs, sent = seeded([{'id': 'mulch', 'tier': 'S', 'q': 800, 'pref': 'F'}])
        roundtrip('Foundation refresh', pg, sent); b.close()
        b, pg, errs, sent = seeded([{'id': 'cleanup', 'tier': 'S', 'q': 5000, 'times': 2, 'unsure': True, 'pref': 'S'}])
        roundtrip('two-visit cleanup, size not known', pg, sent); b.close()
        b, pg, errs, sent = seeded([{'id': 'hedge', 'tier': 'X', 'q': 60, 'unsure': True}, {'id': 'mow', 'tier': 'X', 'q': 5000, 'first': False, 'freq': '2w'}])
        roundtrip('unsure mixed job', pg, sent); b.close()
        b, pg, errs, sent = seeded([{'id': 'cleanup', 'tier': 'S', 'q': 5000, 'times': 2, 'pref': 'S'},
                                     {'id': 'mulch', 'tier': 'S', 'q': 800, 'pref': 'F'}])
        pg.click('[data-pair=mulchvisit][data-v=fall]')
        roundtrip('fall mulch with two cleanups', pg, sent)
        b.close()
        # a damaged or foreign link restores nothing and says so
        b, pg, errs, sent = open_quote(p, '?r=mow.X.5000.1w.1.1~<x>&src=followup', keep_pc='V9P 2M9')
        check('OC-06 a malformed link starts a new quote and says so', 'couldn’t reopen a saved quote' in pg.inner_text('#app') and pg.locator('.pline').count() == 0, pg.inner_text('#app')[:300])
        b.close()
    section('OC-06', oc06)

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
    def aer(pg):
        pg.click('[data-pre=aerate][data-i="0"]')
        ans(pg, ('reach', 'yes'))
        nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
    def oc07():
        # the no-click case: typing an address and leaving saves nothing
        b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9'); aer(pg)
        pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'typed@example.com'); leave(pg)
        check('OC-07 typing an address without a choice saves nothing', not partials(sent), partials(sent))
        # reminder alone on the estimate panel: no copy
        pg.check('#rm'); pg.wait_for_timeout(400)
        last = partials(sent)[-1] if partials(sent) else {}
        check('OC-07 the estimate panel reminder alone asks for no copy', last.get('reminder') is True and last.get('reminderEmail') == 'typed@example.com' and last.get('wantsCopy') is False and not last.get('copyEmail') and 'email' not in last, last)
        # offers ticked beside that address go to it; a changed address ends them
        pg.check('#mk'); pg.wait_for_timeout(400)
        last = partials(sent)[-1]
        check('OC-07 offers are bound to the address beside the box', last.get('marketing') is True and last.get('marketingEmail') == 'typed@example.com', last)
        pg.fill('#em0', 'other@example.com'); pg.wait_for_timeout(500)
        last = partials(sent)[-1]
        check('OC-07 a changed address ends the reminder and the offers for the old one', not pg.locator('#mk').is_checked() and not pg.locator('#rm').is_checked() and not last.get('marketing') and last.get('reminder') is False and 'typed@example.com' not in json.dumps(last), last)
        check('no page errors (OC-07 panel)', not errs, '; '.join(errs))
        b.close()
        # copy alone
        b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9'); aer(pg)
        pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'copy@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
        last = partials(sent)[-1]
        check('OC-07 Email it alone: a copy, no reminder, no offers', last['wantsCopy'] is True and last['copyEmail'] == 'copy@example.com' and last['reminder'] is False and last['marketing'] is False and 'email' not in last, last)
        # the contact screen box asks for both, to the form address
        to_contact(pg); pg.fill('#em', 'both@example.com'); pg.check('#rm2'); pg.wait_for_timeout(400)
        last = partials(sent)[-1]
        check('OC-07 the contact screen box: estimate and reminder, copy kept for the first address', last['reminder'] is True and last['reminderEmail'] == 'both@example.com' and last['copyEmail'] == 'copy@example.com', last)
        b.close()
        b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9'); aer(pg); to_contact(pg)
        pg.fill('#em', 'only@example.com'); pg.check('#rm2'); pg.wait_for_timeout(400)
        last = partials(sent)[-1]
        check('OC-07 the contact screen box alone: the copy and the reminder both go to the form address it names', last['wantsCopy'] is True and last['copyEmail'] == 'only@example.com' and last['reminderEmail'] == 'only@example.com', last)
        # offers on the final form go with the address on the form
        pg.check('#mk2'); pg.fill('#nm', 'Pat Test'); pg.fill('#ph', '250 555 0100'); pg.fill('#ad', '1 Test Rd'); pg.wait_for_timeout(4200)
        pg.click('#go'); pg.wait_for_selector('#done', timeout=15000)
        q = [x for x in sent if x.get('kind') == 'quote'][-1]
        check('OC-07 a sent request carries offers with the form address', q['marketing'] is True and q['marketingEmail'] == 'only@example.com', [q.get('marketing'), q.get('marketingEmail')])
        check('no page errors (OC-07 contact)', not errs, '; '.join(errs))
        b.close()
    section('OC-07', oc07)

    def oc08():
        def row(pg, sid):
            return pg.inner_text(f'#p-{sid}') if pg.locator(f'#p-{sid}').count() else ''
        def to_price(pg):
            for _ in range(5):
                if h2(pg).startswith(('Your price', 'Your estimate')):
                    return
                nxt(pg)
        # Signature plan absorbs a requested tune-up; Foundation gives it back with its zones; removing the plan restores the rest
        b, pg, errs, sent = seeded([{'id': 'tuneup', 'tier': 'X', 'q': 8}, {'id': 'startup', 'tier': 'X', 'q': 8}, {'id': 'irrcare', 'tier': 'S', 'q': 8}])
        check('OC-08 Signature plan: the tune-up and start-up stay listed as included', 'Included' in row(pg, 'tuneup') and 'Included' in row(pg, 'startup') and '8 zones' in row(pg, 'tuneup'), [row(pg, 'tuneup'), row(pg, 'startup')])
        sig_total = pg.inner_text('table.sum')
        pg.click('#p-irrcare [data-edit]'); pg.wait_for_timeout(300)
        pg.click('[data-tier=irrcare][data-t=F]'); pg.wait_for_timeout(200)
        to_price(pg)
        check('OC-08 down to Foundation: the tune-up comes back as its own line with 8 zones; start-up still included', 'Included' not in row(pg, 'tuneup') and re.search(r'\$\d', row(pg, 'tuneup')) and '8 zones' in row(pg, 'tuneup') and 'Included' in row(pg, 'startup'), [row(pg, 'tuneup'), row(pg, 'startup')])
        pg.click('#p-irrcare [data-edit]'); pg.wait_for_timeout(300)
        pg.click('[data-tier=irrcare][data-t=S]'); pg.wait_for_timeout(200)
        to_price(pg)
        check('OC-08 back up to Signature: included again, same total as before', 'Included' in row(pg, 'tuneup') and pg.inner_text('table.sum') == sig_total, [row(pg, 'tuneup'), pg.inner_text('table.sum'), sig_total])
        pg.click('#p-irrcare [data-rm]'); pg.wait_for_timeout(300)
        check('OC-08 plan removed: both visits remain, priced, with their zones', pg.locator('.pline').count() == 2 and all(re.search(r'\$\d', row(pg, x)) and '8 zones' in row(pg, x) for x in ('tuneup', 'startup')), pg.inner_text('#app')[:500])
        pg.click('[data-undo]'); pg.wait_for_timeout(300)
        check('OC-08 Undo: the plan is back and the visits are included again', pg.locator('.pline').count() == 3 and 'Included' in row(pg, 'tuneup'), [row(pg, 'tuneup')])
        pg.reload(); pg.wait_for_selector('#app h2'); to_price(pg)
        check('OC-08 after a reload: each visit appears exactly once', pg.locator('#p-tuneup').count() == 1 and pg.locator('#p-startup').count() == 1 and pg.locator('#p-irrcare').count() == 1 and 'Included' in row(pg, 'startup'), pg.inner_text('#app')[:400])
        pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'irr@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
        last = partials(sent)[-1]
        kinds = {l['id']: l['kind'] for l in last['lines']}
        check('OC-08 saved: the plan priced, the visits filed as included (not dropped, not charged)', kinds == {'tuneup': 'included', 'startup': 'included', 'irrcare': 'priced'} and all('price' not in l for l in last['lines'] if l['kind'] == 'included'), last['lines'])
        check('no page errors (OC-08)', not errs, '; '.join(errs))
        b.close()
        # start-up + winterizing, accept the plan from the suggestion, then remove it: the order is never empty
        b, pg, errs, sent = seeded([{'id': 'startup', 'tier': 'X', 'q': 6}, {'id': 'winterize', 'tier': 'X', 'q': 6}])
        if pg.locator('[data-recadd=irrcare]').count():
            pg.click('[data-recadd=irrcare]'); pg.wait_for_timeout(300)
            to_price(pg)
            check('OC-08 plan added from the suggestion: the visits are included, not deleted', 'Included' in row(pg, 'startup') and 'Included' in row(pg, 'winterize'), [row(pg, 'startup'), row(pg, 'winterize')])
            pg.click('#p-irrcare [data-rm]'); pg.wait_for_timeout(300)
            check('OC-08 plan removed again: start-up and winterizing are still there with 6 zones', pg.locator('.pline').count() == 2 and '6 zones' in row(pg, 'startup') and '6 zones' in row(pg, 'winterize'), pg.inner_text('#app')[:400])
        else:
            check('OC-08 the plan is suggested for start-up + winterizing', False, pg.inner_text('#app')[:400])
        b.close()
        # a plan alone never gains visits
        b, pg, errs, sent = seeded([{'id': 'irrcare', 'tier': 'S', 'q': 6}])
        check('OC-08 a plan on its own: no visits added', pg.locator('.pline').count() == 1, pg.inner_text('#app')[:300])
        b.close()
    section('OC-08', oc08)

    def to_book(pg):
        for _ in range(5):
            if pg.locator('#wh').count():
                return
            nxt(pg)
    def send_form(pg, sent, em='t@example.com'):
        if 'Your details' not in h2(pg):
            nxt(pg)
        pg.fill('#nm', 'Pat Test'); pg.fill('#ph', '250 555 0100'); pg.fill('#em', em); pg.fill('#ad', '1 Test Rd'); pg.wait_for_timeout(4200)
        pg.click('#go'); pg.wait_for_selector('#done', timeout=15000)
        return [x for x in sent if x.get('kind') == 'quote'][-1]
    def oc09():
        # timing left blank stays "not given"; "just getting prices" is its own intent; with a visit picked it asks which
        b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9'); aer(pg); to_book(pg)
        check('OC-09 the timing starts unanswered (no default)', pg.locator('#wh').input_value() == '', pg.locator('#wh').input_value())
        q = send_form(pg, sent)
        check('OC-09 an unanswered timing is sent as not given', not q['contact'].get('wh') and 'Timing: not given' in q['text'] and 'As soon as possible' not in q['text'], [q['contact'].get('wh'), [x for x in q['text'].split('\n') if x.startswith('Timing')]])
        b.close()
        b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9'); aer(pg); to_book(pg)
        pg.select_option('#wh', 'Just getting prices for now'); pg.wait_for_timeout(200); nxt(pg)
        check('OC-09 pricing only: the button says what happens', pg.inner_text('#go') == 'Send my pricing request', pg.inner_text('#go'))
        q = send_form(pg, sent)
        check('OC-09 pricing only is filed as that intent', q['contact'].get('wh') == 'Just getting prices for now' and 'pricing' in [x for x in q['text'].split('\n') if x.startswith('Timing')][0].lower(), q['text'][:400])
        b.close()
        b, pg, errs, sent = seeded([{'id': 'patio', 'tier': 'X', 'q': 200}]); to_book(pg)
        if pg.locator('.vbtn:not(.none)').count():
            pg.locator('.vbtn:not(.none)').first.click(); pg.wait_for_timeout(200)
        pg.select_option('#wh', 'Just getting prices for now'); pg.wait_for_timeout(250)
        check('OC-09 a visit plus "just getting prices" asks which they mean', pg.locator('#pronly').count() == 1 and pg.locator('[data-pronly]').count() == 2, pg.inner_text('#app')[:500])
        pg.click('[data-pronly=drop]'); pg.wait_for_timeout(250); nxt(pg)
        check('OC-09 "just prices": the visit is dropped and the button matches', pg.inner_text('#go') == 'Send my pricing request' and 'Requested site visit' not in pg.inner_text('#app'), pg.inner_text('#go'))
        check('no page errors (OC-09)', not errs, '; '.join(errs))
        b.close()
    section('OC-09', oc09)

    def oc10():
        # a sent quote, then "Start a new quote": nothing from the first carries over
        b, pg, errs, sent = open_quote(p, '?s=mow', keep_pc='V9P 2M9')
        pg.click('.sz[data-pre=mow][data-i="2"]'); pg.wait_for_timeout(300)
        pg.click('[data-first=mow][data-v="1"]'); pg.wait_for_timeout(200)
        ans(pg, ('lawnlook', 'some'), ('reach', 'yes')); nxt(pg)
        if 'About the yard' in h2(pg):
            pg.locator('[data-f]').last.click() if pg.locator('[data-f]').count() else None; nxt(pg)
        pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'first@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
        to_contact(pg); q1 = send_form(pg, sent, 'first@example.com')
        pg.click('#again'); pg.wait_for_timeout(400)
        check('OC-10 a new quote starts empty', pg.locator('.tile[aria-pressed=true]').count() == 0 and 'couldn’t reopen' not in pg.inner_text('#app'), pg.inner_text('#app')[:300])
        pg.click('[data-need=all]'); pg.wait_for_timeout(250)
        pg.click('[data-tog=mow]'); pg.wait_for_timeout(200); nxt(pg)
        check('OC-10 the old answers are not filled in', pg.locator('[data-ask=lawnlook][aria-pressed=true]').count() == 0 and pg.locator('.sz[data-pre=mow][aria-pressed=true]').count() == 0, pg.inner_text('#app')[:400])
        check('OC-10 the old first-cut answer is not filled in', pg.locator('[data-first=mow][aria-pressed=true]').count() == 0)
        pg.click('.sz[data-pre=mow][data-i="0"]'); pg.wait_for_timeout(250)
        pg.click('[data-first=mow][data-v="0"]'); pg.wait_for_timeout(200)
        ans(pg, ('lawnlook', 'open'), ('reach', 'yes')); nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
        t = pg.inner_text('#app')
        check('OC-10 no saved-copy tick or address from the first quote', 'first@example.com' not in t and pg.locator('#emq .ok').count() == 0, t[:500])
        pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'second@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
        p2 = partials(sent)[-1]
        check('OC-10 the new quote has its own reference and only its own answers', p2['ref'] != q1['ref'] and p2['lines'][0]['ans'].get('lawnlook') == 'open' and 'first@example.com' not in json.dumps(p2), [q1['ref'], p2['ref'], p2['lines'][0].get('ans')])
        check('no page errors (OC-10)', not errs, '; '.join(errs))
        b.close()
    section('OC-10', oc10)

    def oc11():
        # a typed size: plain numbers (with or without commas) are taken; anything ambiguous is explained and changes nothing
        b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9')
        pg.click('[data-exact=aerate]'); pg.wait_for_timeout(200)
        def typed(v):
            pg.fill('#q-aerate', v); pg.press('#q-aerate', 'Tab'); pg.wait_for_timeout(250)
            inv = pg.get_attribute('#q-aerate', 'aria-invalid') == 'true'
            return inv, pg.inner_text('#qerr-aerate') if pg.locator('#qerr-aerate').count() else ''
        for v in ('25 x 40', '5k', '-500', 'abc', '', '99999999'):
            inv, msg = typed(v)
            check(f'OC-11 "{v}" is refused with a reason, the typing kept', inv and msg.strip() and pg.input_value('#q-aerate') == v, [inv, msg, pg.input_value('#q-aerate')])
        nxt(pg)
        check('OC-11 an unconfirmed size holds Next', 'Your price' not in h2(pg) and 'Your estimate' not in h2(pg), h2(pg))
        inv, msg = typed('5,000')
        check('OC-11 "5,000" is taken as 5000', not inv and not msg.strip(), [inv, msg])
        ans(pg, ('reach', 'yes')); nxt(pg)
        if 'About the yard' in h2(pg):
            nxt(pg)
        pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'size@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
        check('OC-11 the saved size is the confirmed one', partials(sent)[-1]['lines'][0]['q'] == 5000, partials(sent)[-1]['lines'][0])
        check('no page errors (OC-11)', not errs, '; '.join(errs))
        b.close()
    section('OC-11', oc11)

    def oc12():
        # equal units don't make the same area: only mowing/aeration (one lawn) is filled in; other pairs are offered
        for a, b_, qa, same in (('rock', 'gravel', 400, False), ('treeprune', 'treeremove', 2, False), ('leaves', 'cleanup', 5000, False), ('mulch', 'soil', 400, False), ('mow', 'aerate', 5000, True)):
            sel = [{'id': a, 'tier': 'X' if a in ('rock', 'treeprune', 'leaves', 'mow') else 'S', 'q': qa}, {'id': b_, 'tier': 'X' if b_ in ('gravel', 'treeremove', 'aerate') else 'S', 'q': qa, 'todo': {'size': True}}]
            if a == 'mow':
                sel[0].update(freq='1w', first=True)
            b, pg, errs, sent = seeded(sel, {'step': 'details'}, advance=False)
            for _ in range(4):
                if pg.locator(f'[data-q={b_}], [data-unshare={b_}], [data-share={b_}]').count():
                    break
                keys = pg.evaluate("[...new Set([...document.querySelectorAll('[data-ask]')].map(b => b.dataset.ask))].filter(k => !document.querySelector(`[data-ask='${k}'][aria-pressed=true]`))")
                for k in keys:
                    if pg.locator(f'[data-ask="{k}"]').first.is_visible():
                        pg.locator(f'[data-ask="{k}"]').first.click(); pg.wait_for_timeout(120)
                nxt(pg)
            t = pg.inner_text('#app')
            if same:
                check(f'OC-12 {a} + {b_}: the same lawn is filled in, with a visible Different area', pg.locator(f'[data-unshare={b_}]').count() == 1 and 'Using the same' in t, t[:500])
                pg.click(f'[data-unshare={b_}]'); pg.wait_for_timeout(200)
                check(f'OC-12 {a} + {b_}: Different area brings back the normal size controls', pg.locator(f'[data-pre={b_}]').count() > 0 and pg.locator(f'[data-unshare={b_}]').count() == 0)
            else:
                check(f'OC-12 {a} + {b_}: not filled in; the size is offered and the normal controls stay', pg.locator(f'[data-share={b_}]').count() == 1 and pg.locator(f'[data-pre={b_}]').count() > 0 and pg.locator(f'[data-pre={b_}][aria-pressed=true]').count() == 0 and 'Using the same' not in t, t[:500])
                pg.click(f'[data-share={b_}]'); pg.wait_for_timeout(200)
                check(f'OC-12 {a} + {b_}: one tap uses the same size, with Different area', pg.locator(f'[data-unshare={b_}]').count() == 1)
                if a == 'rock':
                    pg.click(f'[data-unshare={b_}]'); pg.wait_for_timeout(200)
                    pg.click(f'[data-pre={b_}][data-i="0"]'); pg.wait_for_timeout(200)
                    st = pg.evaluate("JSON.parse(sessionStorage.getItem('ocq-draft-2')).sel")
                    qs = {x['id']: x['q'] for x in st}
                    check('OC-12 rock + gravel: sizes are independent after a change', qs['rock'] == 400 and qs['gravel'] != 400, qs)
                    pg.click('[data-back]'); pg.wait_for_timeout(250)
                    pg.click('[data-rm=rock]'); pg.wait_for_timeout(300)
                    st = pg.evaluate("JSON.parse(sessionStorage.getItem('ocq-draft-2')).sel")
                    check('OC-12 removing the source leaves gravel with its own size', len(st) == 1 and st[0]['id'] == 'gravel' and st[0]['q'] == qs['gravel'] and not st[0].get('shared'), st)
            check(f'no page errors (OC-12 {a} + {b_})', not errs, '; '.join(errs))
            b.close()
    section('OC-12', oc12)

    def oc14():
        def sel(pg):
            return {x['id']: x.get('times', 1) for x in pg.evaluate("JSON.parse(sessionStorage.getItem('ocq-draft-2') || '{\"sel\":[]}').sel")}
        def pkg(pg):
            return pg.locator('[data-pkg]').first
        b, pg, errs, sent = open_quote(p, '', keep_pc='V9P 2M9')
        pg.click('[data-need=cleanup]'); pg.wait_for_timeout(200); pg.click('[data-tog=cleanup]'); pg.wait_for_timeout(200)
        pg.click('[data-need=""]'); pg.wait_for_timeout(200); pg.click('[data-need=season]'); pg.wait_for_timeout(200)
        pg.click('[data-tog=mow]'); pg.wait_for_timeout(150); pg.click('[data-tog=gardencare]'); pg.wait_for_timeout(200)
        t = pkg(pg).inner_text()
        check('OC-14 mowing + garden care + one cleanup: not ticked; offers to complete it with the second cleanup', pkg(pg).get_attribute('aria-pressed') == 'false' and '✓' not in t and 'Complete my package' in t and 'second cleanup' in t, t)
        pkg(pg).click(); pg.wait_for_timeout(250)
        check('OC-14 completing it ticks the package and makes two cleanups, nothing else removed', pkg(pg).get_attribute('aria-pressed') == 'true' and sel(pg) == {'cleanup': 2, 'mow': 1, 'gardencare': 1}, sel(pg))
        pkg(pg).click(); pg.wait_for_timeout(250)
        check('OC-14 taking it off removes only what it added: back to one cleanup, mowing and garden care kept', sel(pg) == {'cleanup': 1, 'mow': 1, 'gardencare': 1} and pg.locator('[data-pkundo]').count() == 1, [sel(pg), pg.inner_text('#app')[-500:]])
        pg.click('[data-pkundo]'); pg.wait_for_timeout(250)
        check('OC-14 Undo puts the completed package back', sel(pg) == {'cleanup': 2, 'mow': 1, 'gardencare': 1} and pkg(pg).get_attribute('aria-pressed') == 'true', sel(pg))
        check('no page errors (OC-14 partial)', not errs, '; '.join(errs))
        b.close()
        b, pg, errs, sent = open_quote(p, '', keep_pc='V9P 2M9')
        pg.click('[data-need=season]'); pg.wait_for_timeout(200)
        pkg(pg).click(); pg.wait_for_timeout(250)
        check('OC-14 the package from nothing: all three, two cleanups', sel(pg) == {'mow': 1, 'gardencare': 1, 'cleanup': 2}, sel(pg))
        pkg(pg).click(); pg.wait_for_timeout(250)
        check('OC-14 taking that package off empties the list it filled', sel(pg) == {}, sel(pg))
        b.close()
        # all picked one by one (both cleanups chosen by the customer): taking the package off asks first
        b, pg, errs, sent = seeded([{'id': 'mow', 'tier': 'X', 'q': 5000, 'first': True}, {'id': 'gardencare', 'tier': 'S', 'q': 400}, {'id': 'cleanup', 'tier': 'S', 'q': 5000, 'times': 2}], {'step': 'need', 'view': 'season'}, advance=False)
        if not pg.locator('[data-pkg]').count():
            pg.goto(ORIGIN + 'quote/index.html'); pg.wait_for_selector('#app h2')
            if pg.locator('[data-need=season]').count():
                pg.click('[data-need=season]'); pg.wait_for_timeout(200)
        if pg.locator('[data-pkg]').count():
            pkg(pg).click(); pg.wait_for_timeout(250)
            check('OC-14 own picks: taking the package off asks first and changes nothing yet', pg.locator('#pkask').count() == 1 and sel(pg) == {'mow': 1, 'gardencare': 1, 'cleanup': 2}, sel(pg))
            pg.click('[data-pkrm=keep]'); pg.wait_for_timeout(200)
            check('OC-14 Keep them: the list is unchanged', sel(pg) == {'mow': 1, 'gardencare': 1, 'cleanup': 2} and pg.locator('#pkask').count() == 0, sel(pg))
        else:
            check('OC-14 the package button is reachable with own picks', False, h2(pg))
        b.close()
    section('OC-14', oc14)

    def oc13():
        # one photo explanation, with its reason; optional when a site visit is already planned
        b, pg, errs, sent = seeded([{'id': 'hedge', 'tier': 'X', 'q': 60}])
        t = pg.inner_text('#app')
        check('OC-13 photo-priced work: one request, with what to photograph and why', t.count('3–4 photos') == 1 and 'work area and access' in t and 'within one business day' in t, t[:900])
        b.close()
        b, pg, errs, sent = seeded([{'id': 'hedge', 'tier': 'X', 'q': 60}, {'id': 'patio', 'tier': 'X', 'q': 200}])
        t = pg.inner_text('#app')
        check('OC-13 with a site visit: photos are optional', 'photos are optional' in t and t.count('3–4 photos') == 1, t[:900])
        b.close()
    section('OC-13', oc13)

    def oc15():
        def total(pg):
            m = re.findall(r'\$([\d,]+\.\d\d)', pg.inner_text('table.sum'))
            return float(m[-1].replace(',', '')) if m else None
        for z in (4, 6, 8, 12):
            b, pg, errs, sent = seeded([{'id': 'irrcare', 'tier': 'F', 'q': z}])
            plan_total = total(pg)
            pg.click('#p-irrcare [data-edit]'); pg.wait_for_timeout(300)
            cmp_ = pg.inner_text('.help.cmp') if pg.locator('.help.cmp').count() else ''
            b.close()
            b, pg, errs2, sent = seeded([{'id': 'startup', 'tier': 'X', 'q': z}, {'id': 'winterize', 'tier': 'X', 'q': z}])
            same_cart = total(pg)
            b.close()
            ok = 'On this request' in cmp_ and 'saves' not in cmp_ and 'separate orders' in cmp_
            if plan_total is not None and same_cart is not None:
                ok = ok and (('same price' in cmp_) == (abs(plan_total - same_cart) < 0.01)) and (('costs' in cmp_ and 'less' in cmp_) == (same_cart - plan_total > 0.01))
            check(f'OC-15 Foundation plan, {z} zones: the change on this request matches the two carts ({plan_total} vs {same_cart}); separate orders labelled, no "saves"', ok, cmp_)
        # aeration with garden care still waiting for its site visit: one minimum, and why it applies
        b, pg, errs, sent = seeded([{'id': 'aerate', 'tier': 'X', 'q': 2000}, {'id': 'gardencare', 'tier': 'S', 'q': 400, 'unsure': True}])
        t = pg.inner_text('#app')
        check('OC-15 aeration + garden care to be priced: the minimum applies until garden care is confirmed (no "with garden care" price promised)', 'once your garden care is confirmed' in t and 'with mowing or garden care' not in t and t.count('minimum') >= 1 and '$250.00' in t, t[:1200])
        b.close()
        b, pg, errs, sent = seeded([{'id': 'aerate', 'tier': 'X', 'q': 2000}, {'id': 'mow', 'tier': 'X', 'q': 5000, 'first': True}])
        t = pg.inner_text('#app')
        check('OC-15 aeration + confirmed mowing: no visit minimum on the aeration', 'minimum, so' not in t and 'Minimum' not in pg.inner_text('table.sum'), t[:900])
        b.close()
    section('OC-15', oc15)

    def oc16():
        # one-business-day wording; no "Book it"
        b, pg, errs, sent = open_quote(p, '?s=aerate', keep_pc='V9P 2M9'); aer(pg)
        check('OC-16 no "Book it" on the estimate', 'Book it' not in pg.inner_text('#app') and 'Book it' not in pg.inner_text('body'), '')
        pg.click('[data-emopen]'); pg.wait_for_timeout(150); pg.fill('#em0', 'conf@example.com'); pg.click('[data-save]'); pg.wait_for_selector('#emq .ok')
        t = pg.inner_text('#emq')
        check('OC-16 the saved-copy note promises one business day, not "an hour or two"', 'within one business day' in t and 'hour' not in t, t)
        to_contact(pg); send_form(pg, sent, 'conf@example.com')
        t = pg.inner_text('#done')
        check('OC-16 the confirmation promises an email within one business day, no instant promise', 'within one business day' in t and 'conf@example.com' in t and 'hour' not in t and 'on its way' not in t and not re.search(r'\b(now|right away|instantly|in a few minutes)\b', t), t)
        b.close()
    section('OC-16', oc16)

    def oc17():
        def strata(resp):
            b = p.chromium.launch(); c = b.new_context(viewport={'width': 390, 'height': 800}, service_workers='block'); attach(c)
            sent = []
            def api(route):
                if route.request.method == 'POST':
                    body = json.loads(route.request.post_data or '{}'); sent.append(body)
                    return route.fulfill(status=200, content_type='application/json', body=json.dumps(dict({'ok': True, 'ref': body.get('ref', '')}, **resp)))
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': False}))
            c.route('**/api/quote*', api)
            pg = c.new_page(); pg.set_default_timeout(8000); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
            pg.goto(ORIGIN + 'quote/commercial.html'); pg.wait_for_selector('#cf')
            pg.fill('#nm', 'Pat Manager'); pg.fill('#org', 'Strata Plan VIS9'); pg.fill('#ph', '250 555 0100')
            return b, pg, errs, sent
        b, pg, errs, sent = strata({'inArea': True}); pg.fill('#ad', '1 Beach Rd, Parksville'); pg.fill('#pc', 'V9P 2M9')
        pg.click('#go'); pg.wait_for_timeout(400)
        check('OC-17 no service and no description: asked for one, nothing sent', not sent and 'Not sure yet' in pg.inner_text('#err'), pg.inner_text('#err'))
        pg.click('[data-v="Not sure yet"]'); pg.wait_for_timeout(150); pg.click('#go'); pg.wait_for_selector('#done:not([hidden])', timeout=15000)
        check('OC-17 "Not sure yet" sends', sent and sent[-1]['wants'] == ['Not sure yet'], sent[-1:] )
        b.close()
        b, pg, errs, sent = strata({'inArea': False}); pg.fill('#ad', 'Vancouver'); pg.fill('#pc', 'V6B 1A1')
        pg.click('[data-v="Not sure yet"]'); pg.click('#go'); pg.wait_for_selector('#done:not([hidden])', timeout=15000)
        t = pg.inner_text('#done')
        check('OC-17 outside the area: no site walk promised, we check first', 'check whether we can help' in t and 'site walk' not in t.lower(), t)
        check('no page errors (OC-17)', not errs, '; '.join(errs))
        b.close()
    section('OC-17', oc17)

    def oc18():
        b, pg, errs, sent = seeded([{'id': 'cleanup', 'tier': 'S', 'q': 5000}, {'id': 'mulch', 'tier': 'S', 'q': 400}])
        names = pg.evaluate("[...document.querySelectorAll('[data-edit]')].map(b => b.getAttribute('aria-label'))")
        check('OC-18 each Change button names its service', names and all(n and n.startswith('Change ') and len(n) > 7 for n in names) and len(set(names)) == len(names), names)
        to_contact(pg)
        lab = pg.evaluate("[...document.querySelectorAll('[data-gobook],[data-gopc]')].map(b => b.getAttribute('aria-label'))")
        check('OC-18 the contact screen Change links say what they change', 'Change the postal code' in lab, lab)
        b.close()
        b, pg, errs, sent = open_quote(p, '', keep_pc='V9P 2M9')
        cards = pg.evaluate("[...document.querySelectorAll('.need img')].map(i => i.getAttribute('src'))")
        pg.click('[data-need=all]'); pg.wait_for_timeout(250)
        imgs = pg.evaluate("[...document.querySelectorAll('.tile img')].map(i => i.getAttribute('src'))")
        dup = sorted({x for x in cards + imgs if (cards + imgs).count(x) > 1})
        check('OC-18 no two service cards or tiles share a photo', not dup, dup)
        b.close()
    section('OC-18', oc18)

print(f'prelaunch: {CHECKS[0]} checks, {len(FAILS)} failed')
sys.exit(1 if FAILS else 0)
