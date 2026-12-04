#!/usr/bin/env python3
"""Write engine results into a clone of the PRIVATE data repo (rekkjackson/oc-office-data) for the Payroll Manager app.

  python3 publish.py --data-dir /tmp/office --mode PREVIEW --current current.json [--final result.json --csv quickbooks.csv]
  python3 publish.py --data-dir /tmp/office --status-only --error "short reason"

Layout written (then commit + push the clone):
  payroll/current.json                 period to date (engine statement --to-date)
  payroll/statements/<end>.json, .csv  final statements (engine statement --period-end)
  payroll/index.json                   one-request summary for the app
  status.json                          last run of each automation
Never point --data-dir at the public repo: these files hold wages and pay.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import shutil
from datetime import datetime, timezone


def load(p):
    try:
        return json.loads(pathlib.Path(p).read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def summary(r: dict, mode: str) -> dict:
    t = r["team"]
    return {"start": r["period"]["start"], "end": r["period"]["end"], "through": r["period"].get("through", r["period"]["end"]),
            "payday": r["period"]["payday"], "final": r["period"].get("final", True), "mode": mode, "engine": r["engine"],
            "totalTopUps": t["totalTopUps"], "points": t["points"], "pool": t["pool"], "budgetCompleted": t["budgetCompleted"],
            "hoursCompared": t["hoursCompared"], "flags": len(r.get("checkTimers", [])) + len(r.get("forReview", [])) + len(t.get("safetyIncidents") or []) + len(r.get("notInPayConfig", [])),
            "totalGross": f'{sum(float(p["payroll"]["totalGross"]) for p in r["people"] if p.get("payroll")):.2f}'}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", required=True)
    ap.add_argument("--mode", default="PREVIEW", choices=["PREVIEW", "LIVE"])
    ap.add_argument("--current"); ap.add_argument("--final"); ap.add_argument("--csv")
    ap.add_argument("--status-only", action="store_true"); ap.add_argument("--error")
    ap.add_argument("--task", default="payroll")
    ap.add_argument("--snapshot", help="snapshot used for this run; its data-check manifest is recorded in status.json")
    a = ap.parse_args(argv)
    root = pathlib.Path(a.data_dir)
    if (root / "ops" / "payroll" / "engine.py").exists():
        raise SystemExit("refusing: --data-dir looks like the public code repo")
    pay = root / "payroll"; (pay / "statements").mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    engine = None
    idx = load(pay / "index.json") or {"statements": []}
    if not a.status_only:
        if a.current:
            cur = json.loads(pathlib.Path(a.current).read_text()); engine = cur["engine"]
            cur["publishedAt"] = now; cur["mode"] = a.mode
            (pay / "current.json").write_text(json.dumps(cur, indent=1))
            idx["current"] = summary(cur, a.mode)
        if a.final:
            fin = json.loads(pathlib.Path(a.final).read_text()); engine = fin["engine"]
            if not fin["period"].get("final", True):
                raise SystemExit("--final must be a final statement (engine statement --period-end)")
            fin["publishedAt"] = now; fin["mode"] = a.mode
            end = fin["period"]["end"]
            (pay / "statements" / f"{end}.json").write_text(json.dumps(fin, indent=1))
            if a.csv:
                shutil.copyfile(a.csv, pay / "statements" / f"{end}.csv")
            s = summary(fin, a.mode); s["publishedAt"] = now
            idx["statements"] = sorted([x for x in idx["statements"] if x["end"] != end] + [s], key=lambda x: x["end"], reverse=True)
        idx["updated"] = now
        (pay / "index.json").write_text(json.dumps(idx, indent=1))
    st = load(root / "status.json") or {"tasks": {}}
    st["tasks"][a.task] = {"at": now, "result": ("Error: " + a.error) if a.error else "OK", "engine": engine, "mode": a.mode}
    if a.snapshot:
        m = (load(a.snapshot) or {}).get("manifest")
        if m:
            st["tasks"][a.task]["dataCheck"] = {k: m.get(k) for k in ("entries", "entrySeconds", "events", "checked")}
    (root / "status.json").write_text(json.dumps(st, indent=1))
    readme = root / "README.md"
    if not readme.exists():
        readme.write_text("# Outside Concepts — office data (PRIVATE)\n\nWritten by the scheduled payroll task; read by the Payroll Manager app.\nHolds wages and pay. Keep this repository private. Do not copy to the crew laptop.\n")
    print(json.dumps({"ok": True, "at": now, "current": bool(a.current), "final": bool(a.final)}))


if __name__ == "__main__":
    main()
