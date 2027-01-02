# Callback verification

The residential phone form loads ALTCHA on request. Its official external widget and worker are hosted on the same origin. Only a short-lived callback challenge and its solution travel between the browser and this site. No data goes to an ALTCHA service. The callback details go to the quote API after the automatic check runs. There is no public testing switch. Existing card, regular quote and commercial verification are separate.

The server issues a reference-bound challenge with a three-minute validity window. D1 holds the original challenge and its independent, single-use signing material. Successful consumption deletes it. Expired entries are ignored and cleared on the next issuance. The existing limits, hidden field, date validation, provider identity checks, callback reservation and Homeworks readback still apply. A successful automated spam check does not prove ownership of a phone number. Do not infer payment or service authorization.

Run `python3 ops/test/callback_widget.py` with Playwright Chromium and Node 22.13 or newer. The test intercepts every request locally. The callback handler and quote UI suites also cover the downstream provider and office fallback.

## Updating the vendored code

The MIT licenses are under `quote/verification/LICENSES.txt`. Use a clean temporary directory with an environment variable ROOT pointing at the repository. The package files below come from the official npm distributions.

```sh
npm install --ignore-scripts --no-audit --no-fund altcha@3.9.2 altcha-lib@2.10.0 esbuild@0.25.12
cp node_modules/altcha/dist/external/altcha.min.js "$ROOT/quote/verification/widget-3.9.2.js"
cp node_modules/altcha/dist/workers/pbkdf2.js "$ROOT/quote/verification/worker-3.9.2.js"
cat >entry.js <<'EOF'
export {createChallenge,verifySolution,randomInt} from 'altcha-lib';
export {deriveKey} from 'altcha-lib/algorithms/web/pbkdf2';
EOF
node_modules/.bin/esbuild entry.js --bundle --format=esm --platform=browser --target=es2022 --outfile="$ROOT/functions/_altcha-v2.mjs" --banner:js='// ALTCHA Library 2.10.0, MIT. See quote/verification/LICENSES.txt.'
```
