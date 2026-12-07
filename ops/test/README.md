# Checks

One command runs everything:

    OC_PASS=<estimator passcode> bash ops/test/run.sh

| Check | What it proves |
|---|---|
| scripts parse | no syntax error ships |
| website prices current | `quote/prices.json` was rebuilt from the current master |
| verify, parity | website quote = estimator for every offering, level, size and factor; no hidden charges in V9P |
| quote filer | website requests file correctly |
| price sanity sweep | bigger jobs never cost less, higher levels never cost less, no labour under $60/h, no task switched on with nothing to do |
| reference jobs | 139 reference jobs keep their price, hours and job-level charges (`golden.enc`, encrypted) |
| payroll engine | P4P and pay maths |
| browser tests | every service opens and prices on every level; picture tiles; client presentation mode and PIN; phone to desktop layout; dig method and excavator rental; owner pricing rules; Homeworks job file adds up; everyday functions |

After a deliberate price change, record the new reference prices and commit `ops/test/golden.enc`:

    OC_PASS=... bash ops/test/run.sh --accept

GitHub runs the same command on every push (`.github/workflows/test.yml`). It needs one repository secret, `OC_PASS`.
Never write the passcode into a file in this repo: the repo is public.
