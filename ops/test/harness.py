"""Serve the estimator from disk inside Playwright (no local server) and unlock it.
The passcode comes from the OC_PASS environment variable only; it is never written here."""
import mimetypes, os, pathlib, re

ROOT = str(pathlib.Path(__file__).resolve().parents[2])
ORIGIN = 'https://oc.test/'  # a secure origin: the unlock step needs WebCrypto

# Only the two internal reviews raised by the Present action may be acknowledged
# by synthetic UI tests. Other confirmations keep their own action-specific tests.
_SUPPLIER_REVIEW = 'Material costs are still estimates. Confirm supplier terms before making a firm offer. Continue to presentation?'
_CAD_AMOUNT = r'-?\$(?:0|[1-9]\d{0,2}(?:,\d{3})*)\.\d{2}'
_BASIS_REVIEW = re.compile(
    r'Review local estimate inputs\.\nThis estimate ' + _CAD_AMOUNT +
    r' including GST\.\nCurrent book for this scope ' + _CAD_AMOUNT +
    r' including GST\.\nContinue using this estimate\? No price release will be made\.'
)


def present(pg, touch=False):
    """Open a synthetic proposal, acknowledging only its known review prompts.

    The real application guards still run. Unexpected, repeated, out-of-order,
    alert, and input dialogs are dismissed and fail this action explicitly.
    """
    accepted, unexpected = [], []

    def review(dialog):
        kind = None
        if dialog.type == 'confirm':
            if dialog.message == _SUPPLIER_REVIEW:
                kind = 'supplier'
            elif _BASIS_REVIEW.fullmatch(dialog.message):
                kind = 'basis'
        sequence = tuple(accepted + [kind])
        if sequence not in (('basis',), ('supplier',), ('basis', 'supplier')):
            unexpected.append(f'{dialog.type}: {dialog.message}')
            dialog.dismiss()
            return
        accepted.append(kind)
        dialog.accept()

    pg.on('dialog', review)
    try:
        button = pg.locator('[data-act=go][data-v=present]').first
        button.tap() if touch else button.click()
        pg.wait_for_timeout(500)
    except Exception as exc:
        if unexpected:
            raise AssertionError('Unexpected Present dialog: ' + ' | '.join(unexpected)) from exc
        raise
    finally:
        pg.remove_listener('dialog', review)
    if unexpected:
        raise AssertionError('Unexpected Present dialog: ' + ' | '.join(unexpected))
    pg.wait_for_selector('.cv', timeout=10000)
    return accepted


def passcode():
    p = os.environ.get('OC_PASS')
    if not p:
        raise SystemExit('Set OC_PASS to the estimator passcode')
    return p


def exit_pin():
    """Default client-mode exit PIN, read from the app itself."""
    m = re.search(r"oce-exit-pin', '(\d+)'", open(os.path.join(ROOT, 'app.js'), encoding='utf8').read())
    return m.group(1)


def attach(ctx):
    def handle(route):
        u = route.request.url
        if u.startswith(ORIGIN):
            path = os.path.join(ROOT, u[len(ORIGIN):].split('?')[0] or 'index.html')
            if os.path.isfile(path):
                return route.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
            return route.fulfill(status=404, body='not found')
        route.abort()  # nothing leaves the machine
    ctx.route('**/*', handle)


def open_app(p, W=1280, H=800, touch=False, demo=True):
    """Returns (browser, page, errors). demo=True loads the built-in demo estimate; otherwise a new empty one."""
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': W, 'height': H}, service_workers='block', has_touch=touch, accept_downloads=True)
    attach(c)
    pg = c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append('page error: ' + str(e)[:300]))
    pg.on('console', lambda m: m.type == 'error' and 'ERR_FAILED' not in m.text and 'Failed to load' not in m.text and errs.append('console: ' + m.text[:300]))
    pg.goto(ORIGIN + 'index.html')
    pg.wait_for_selector('#passIn', timeout=15000)
    pg.fill('#passIn', passcode())
    pg.click('#unlock')
    pg.wait_for_selector('[data-act=demoJob], [data-act=newJob]', timeout=30000)
    pg.wait_for_timeout(600)
    pg.click('[data-act=demoJob]' if demo else '[data-act=newJob]')
    pg.wait_for_timeout(1500 if demo else 500)
    return b, pg, errs
