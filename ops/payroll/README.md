# Outside Concepts — P4P + payroll engine

Pure calculation for the crew Pay-for-Performance plan (version 4: greater of P4P share or hourly pay INCLUDING overtime, crew-day method)
plus BC payroll lines (daily/weekly overtime, stat holiday average day's pay, 4% vacation). Overtime pay comes out of the P4P share first,
so overtime never adds to the bonus. The owner clocks in like the crew; the owner's share stays in the company (no payroll lines).

- `engine.py` — the math. Snapshot + config in, JSON out. Standard library only.
- `build_snapshot.py` — turns raw Homeworks GraphQL responses into a snapshot (also reads checklist ticks).
- `test_engine.py` — `python3 -m unittest ops/payroll/test_engine.py -v` (plan-doc examples, callbacks, held projects, cap, safety, OT, stat pay).

**No wages or personal data in this repo.** Wage rates live in the config the scheduled task passes at run time.

```
python3 build_snapshot.py --entries entries.json --events events.json --estimates estimates.json > snap.json
python3 engine.py statement --snapshot snap.json --config config.json --period-end 2026-12-16 > result.json
python3 engine.py csv --result result.json > quickbooks.csv
python3 engine.py tv --snapshot snap.json --config config.json --today 2026-12-10 > tv.json
```
Rules: "Crew Performance Bonus Plan" doc. Change the rules there first, then here, then add a test.

## Period to date + Payroll Manager app

- `engine.py statement --to-date YYYY-MM-DD` — the period containing that date, counted through it (`period.final` is false until the period end).
- `publish.py --data-dir <clone of the PRIVATE oc-office-data repo>` — writes `payroll/current.json`, `payroll/statements/<end>.json|.csv`, `payroll/index.json` and `status.json`. It refuses to write into this public repo.
- The app at `/payroll/` (GitHub Pages) reads those files with the owner's token. Token and data are stored on the device encrypted with a PIN (PBKDF2 + AES-GCM). No payroll data is ever committed here.

## Data checks (build_snapshot.py)

Every run stops (exit 2, no snapshot) if Homeworks returned errors, a list hit its take limit, a time entry points at a job that wasn't fetched,
or `--check` (an independent `timeEntries { id totalSeconds }` query) disagrees with entries.json. The run's counts and file hashes go into
`snapshot.manifest`, and `publish.py --snapshot` records them in status.json (shown in the app under Settings → Automation).
Tests: `python3 -m unittest ops/payroll/test_engine.py ops/payroll/test_snapshot.py`
