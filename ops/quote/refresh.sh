#!/usr/bin/env bash
# Rebuild the website instant-quote prices from the estimator's encrypted master (data/master.enc).
# Usage (from the repo root):  OC_PASS=<estimator passcode> bash ops/quote/refresh.sh
# The passcode is read from the environment only; the decrypted master stays in a temp folder and is deleted.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -n "${OC_PASS:-}" ] || { echo "Set OC_PASS to the estimator passcode"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
python3 - "$T/master.json" <<'PY'
import json, base64, gzip, hashlib, os, sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
env = json.load(open('data/master.enc'))
key = hashlib.pbkdf2_hmac('sha256', os.environ['OC_PASS'].encode(), base64.b64decode(env['salt']), env['it'], 32)
pt = AESGCM(key).decrypt(base64.b64decode(env['iv']), base64.b64decode(env['ct']), None)
open(sys.argv[1], 'wb').write(gzip.decompress(pt))
PY
node ops/quote/build_prices.js "$T/master.json" > quote/prices.json
node ops/quote/verify.js "$T/master.json" quote/prices.json
node ops/quote/parity.js "$T/master.json" quote/prices.json
echo "Expected Homeworks catalogue (paste into the Hourly Lead Intake prompt if it changed):"; python3 ops/quote/catalogue_line.py "$T/master.json"
echo "quote/prices.json rebuilt — commit and push it."
