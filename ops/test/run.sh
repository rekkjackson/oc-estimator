#!/usr/bin/env bash
# Every check for the estimator and the website quote, in one run. Exit 1 on any failure.
#   OC_PASS=<estimator passcode> bash ops/test/run.sh            everything
#   OC_PASS=... bash ops/test/run.sh --no-ui                     skip the browser tests (about 8 minutes)
#   OC_PASS=... bash ops/test/run.sh --accept                    record current prices as the reference after a deliberate price change
# The passcode is read from the environment only. The decrypted master stays in a temp folder and is deleted.
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -n "${OC_PASS:-}" ] || { echo "Set OC_PASS to the estimator passcode"; exit 1; }
UI=1; ACCEPT=0
for a in "$@"; do case "$a" in --no-ui) UI=0;; --accept) ACCEPT=1;; esac; done
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
FAIL=0
step() { local name="$1"; shift; echo "== $name"; if "$@"; then echo "   ok"; else echo "   FAILED: $name"; FAIL=1; fi; }

python3 - "$T/master.json" <<'PY' || { echo "Could not open the master: wrong passcode?"; exit 1; }
import json, base64, gzip, hashlib, os, sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
env = json.load(open('data/master.enc'))
key = hashlib.pbkdf2_hmac('sha256', os.environ['OC_PASS'].encode(), base64.b64decode(env['salt']), env['it'], 32)
open(sys.argv[1], 'wb').write(gzip.decompress(AESGCM(key).decrypt(base64.b64decode(env['iv']), base64.b64decode(env['ct']), None)))
PY

step "owner Master catalogue and modifier coverage" node ops/master/coverage.cjs "$T/master.json"
step "private estimator and published price projection" node ops/master/projection.cjs "$T/master.json"
step "Master outage capture context" node ops/master/capture-guard.test.mjs
step "ATLAS versioned recovery assets" node ops/master/recovery.test.cjs
step "signed baseline receiver" node ops/master/receiver.test.mjs
step "scripts parse" bash -c 'for f in app.js engine.js questions.js choices.js atlas.js hw.js sw.js quote/quote.js ops/test/planting.js ops/test/prices.js ops/test/transfer.js ops/test/settle.js ops/test/sw.js; do node --check "$f" || exit 1; done'
stale() { node ops/quote/build_prices.js "$T/master.json" > "$T/prices.json" && node -e '
  // customer wording that changed after the price file was signed is applied to both sides (quote/quote.js wording): words
  // and menu entries only, so a changed rate, size, minimum or factor still fails here
  const {wording}=require(process.argv[3]), a=wording(require(process.argv[1])), b=wording(require(process.argv[2])); delete a.published; delete b.published;
  if (JSON.stringify(a)!==JSON.stringify(b)) { console.error("quote/prices.json is out of date with the master: run ops/quote/refresh.sh"); process.exit(1); }' "$T/prices.json" "$PWD/quote/prices.json" "$PWD/quote/quote.js"; }
step "website prices are built from the current master" stale
step "website quote = estimator (every offering, level, size, factor)" node ops/quote/verify.js "$T/master.json" quote/prices.json
step "website totals = estimator job totals in V9P, no hidden charges" node ops/quote/parity.js "$T/master.json" quote/prices.json
filer() { npx -y esbuild functions/api/quote.js --bundle --format=esm --outfile="$T/filer.mjs" --log-level=warning && node ops/quote/test_filer.mjs "$T/filer.mjs" | tail -1; }
step "quote filer" filer
card_flow() { npx -y esbuild functions/api/quote.js --bundle --format=esm --outfile="$T/card-filer.mjs" --log-level=warning && npx -y esbuild functions/api/card-setup.js --bundle --format=esm --outfile="$T/card-setup.mjs" --log-level=warning && node ops/quote/test_card_flow.mjs "$T/card-filer.mjs" "$T/card-setup.mjs"; }
step "v68 card onboarding (isolated native handler tests)" card_flow
step "v67 OAuth state, encrypted token storage and refresh" node ops/quote/test_card_oauth.mjs
step "quote security headers and landing images" node ops/quote/test_headers.mjs
step "planting logic (made-up stock list, no passcode needed)" node ops/test/planting.js
step "Homeworks transfer: read-back, retries, property match (no passcode needed)" node ops/test/transfer.js
step "Design Studio handoff (no passcode needed)" node ops/test/design-import.js
step "Estimate labour rate review and overrides (no passcode needed)" node ops/test/rate-review.js
step "settlement in whole cents (no passcode needed)" node ops/test/settle.js
step "engine half-cent rounding and exact reference impact" node ops/test/rounding-parity.cjs "$T/master.json"
step "offline cache keeps the last good price data (no passcode needed)" node ops/test/sw.js
step "price sanity sweep" node ops/test/prices.js "$T/master.json"
node ops/test/prices.js "$T/master.json" --scenarios > "$T/scenarios.json"
if [ "$ACCEPT" = 1 ]; then step "record reference prices" python3 ops/test/golden.py accept "$T/scenarios.json"
else step "reference jobs keep their prices" python3 ops/test/golden.py check "$T/scenarios.json"; fi
step "payroll engine" python3 -m unittest -q ops/payroll/test_engine.py ops/payroll/test_snapshot.py
[ "$UI" = 1 ] && step "browser tests (phone, tablet, desktop)" python3 ops/test/ui.py
[ "$UI" = 1 ] && step "lockup and payroll apps (browser)" python3 ops/test/apps.py
[ "$UI" = 1 ] && step "website quote service links (browser)" python3 ops/test/quote_ui.py
[ "$UI" = 1 ] && step "prelaunch brief tickets (browser)" python3 ops/test/prelaunch_ui.py
[ "$UI" = 1 ] && step "instant quote redesigned mowing flow (browser)" python3 ops/test/quote_refresh_ui.py
[ "$UI" = 1 ] && step "v66 payment disclosure browser regression" python3 ops/test/payment_ui_local.py
[ "$UI" = 1 ] && step "quote and commercial retry without an email draft" python3 ops/test/quote_retry_ui.py
[ "$UI" = 1 ] && step "v68 card review and return browser checks" python3 ops/test/card_ui_local.py
echo "Expected Homeworks catalogue: $(python3 ops/quote/catalogue_line.py "$T/master.json" | md5sum | cut -c1-12) (full line: ops/quote/refresh.sh)"
[ "$FAIL" = 0 ] && echo "ALL CHECKS PASSED" || echo "SOME CHECKS FAILED"
exit $FAIL
