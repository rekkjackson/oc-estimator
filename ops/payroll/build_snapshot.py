#!/usr/bin/env python3
"""Turn raw Homeworks GraphQL responses into an engine snapshot.

  python3 build_snapshot.py --entries entries.json --events events.json [--estimates estimates.json] [--as-of 2026-12-17T14:00:00Z] > snapshot.json

entries.json   = response of  timeEntries(where:{startedAt:{gte:"<clean start or 35 days before the period, whichever is earlier>"}}, take:5000)
                 { id userId type totalSeconds startedAt endedAt eventId }
events.json    = one or more responses (a JSON list of responses is fine) of
                 events(where:{isDeleted:false, id:{in:[...every eventId in entries...]}}) and
                 events(where:{isDeleted:false, startDate:{gte:"<period start − 120 days>"}}, take:3000) (to catch closures and Safety Incident tags)
                 { id type status customerId closedAt budgetedHours estimateId tags title startDate
                   customer { firstName lastName } timeEntries { userId type totalSeconds startedAt } forms { formName submittedContent } }
                 (forms may be requested only for the events in the period — content is large)
estimates.json = estimates(where:{id:{in:[...estimateIds of closed visits...]}}) { id lineItems { eventId budgetedHours isIncluded } }
check.json     = an independent second query with the same filter as entries.json:  timeEntries(where:{...same...}, take:5000) { id totalSeconds }

Data checks (exit code 2 with a reason; never produce a snapshot from bad input):
  * any response carrying GraphQL "errors"
  * a list that hit its take limit (5000 entries / 3000 events) — results would be cut off
  * an entry whose eventId is in no events response (fetch it — include isDeleted so deleted jobs are recognised)
  * --check given and its entry ids or total seconds differ from entries.json (catches a mis-copied file)
A "manifest" (counts, total seconds, SHA-256 of each input) is added to the snapshot for the audit trail.
"""
import argparse, hashlib, html, json, re, sys
from datetime import datetime, timezone


LIMITS = {"timeEntries": 5000, "events": 3000}


class BadInput(SystemExit):
    def __init__(self, msg):
        print("DATA CHECK FAILED: " + msg, file=sys.stderr)
        super().__init__(2)


def responses(path):
    try:
        with open(path) as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        raise BadInput(f"{path}: not readable JSON ({e})")
    return unpack(data, path)


def unpack(data, path):
    out = []
    for resp in data if isinstance(data, list) else [data]:
        if isinstance(resp, list):  # tool-wrapped list of content blocks
            out.extend(unpack(resp, path)); continue
        if isinstance(resp, dict) and "text" in resp and isinstance(resp["text"], str):  # tool-wrapped block
            resp = json.loads(resp["text"])
            if isinstance(resp, list):
                out.extend(unpack(resp, path)); continue
        if not isinstance(resp, dict):
            raise BadInput(f"{path}: unexpected content")
        if resp.get("errors"):
            raise BadInput(f"{path}: Homeworks returned errors: {str(resp['errors'])[:300]}")
        out.append(resp)
    return out


def rows(path, key):
    out = []
    for resp in responses(path):
        d = resp.get("data", resp)
        for k, v in d.items():
            if isinstance(v, list):
                if len(v) >= LIMITS.get(key, 10 ** 9):
                    raise BadInput(f"{path}: '{k}' returned {len(v)} rows = the take limit; results may be cut off — narrow the date range or raise take")
                out.extend(v)
    return out


def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def ticked(submitted):
    """Labels of ticked checkboxes in a submitted Homeworks form."""
    if not submitted:
        return []
    labels = {m.group(1): html.unescape(re.sub(r"<.*?>", "", m.group(2))).strip()
              for m in re.finditer(r'<label class="custom-control-label"[^>]*for="([^"]+)"[^>]*>(.*?)</label>', submitted, re.S)}
    out = []
    for m in re.finditer(r"<input[^>]*>", submitted):
        tag = m.group(0)
        if 'type="checkbox"' in tag and re.search(r"\bchecked\b", tag):
            idm = re.search(r'id="([^"]+)"', tag)
            if idm and idm.group(1) in labels:
                out.append(labels[idm.group(1)])
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--entries", required=True); ap.add_argument("--events", required=True)
    ap.add_argument("--estimates"); ap.add_argument("--as-of"); ap.add_argument("--check")
    a = ap.parse_args(argv)
    entries = rows(a.entries, "timeEntries")
    if not all(isinstance(x, dict) and {"id", "userId", "type", "totalSeconds", "startedAt"} <= x.keys() for x in entries):
        raise BadInput("entries.json: rows are missing required fields")
    secs = sum(int(x.get("totalSeconds") or 0) for x in entries)
    if a.check:
        chk = rows(a.check, "timeEntries")
        ids_a, ids_b = {x["id"] for x in entries}, {x["id"] for x in chk}
        secs_b = sum(int(x.get("totalSeconds") or 0) for x in chk)
        if ids_a != ids_b or secs != secs_b:
            raise BadInput(f"entries.json does not match the check query (entries {len(ids_a)} vs {len(ids_b)}, seconds {secs} vs {secs_b}, "
                           f"missing {sorted(ids_b - ids_a)[:5]}, extra {sorted(ids_a - ids_b)[:5]}) — re-save entries.json exactly as returned")
    events, deleted = {}, set()
    for e in rows(a.events, "events"):
        if e.get("isDeleted"):
            deleted.add(str(e["id"])); continue
        cur = events.get(str(e["id"]), {})
        cust = e.get("customer") or {}
        rec = {**cur, **{k: v for k, v in e.items() if k not in ("forms", "customer")}}
        rec["customerName"] = (cust.get("firstName", "") + " " + cust.get("lastName", "")).strip() or cur.get("customerName", "")
        forms = e.get("forms")
        if forms is not None:
            rec["checklistSubmitted"] = any(f.get("submittedContent") for f in forms)
            rec["hasChecklist"] = bool(forms)
            rec["tickedItems"] = [t for f in forms for t in ticked(f.get("submittedContent"))]
        events[str(e["id"])] = rec
    est = {}
    if a.estimates:
        for x in rows(a.estimates, "estimates"):
            est[str(x["id"])] = x.get("lineItems") or []
    missing = sorted({str(x["eventId"]) for x in entries if x.get("eventId") is not None} - set(events) - deleted)
    if missing:
        raise BadInput(f"{len(missing)} time entries point at jobs not in events.json (e.g. {', '.join(missing[:8])}) — fetch them by id without the isDeleted filter")
    files = {"entries": a.entries, "events": a.events, **({"estimates": a.estimates} if a.estimates else {}), **({"check": a.check} if a.check else {})}
    manifest = {"entries": len(entries), "entrySeconds": secs, "events": len(events), "deletedEvents": len(deleted), "estimates": len(est),
                "checked": bool(a.check), "sha256": {k: sha(v) for k, v in files.items()}}
    print("data check OK: " + json.dumps({k: manifest[k] for k in ("entries", "entrySeconds", "events", "checked")}), file=sys.stderr)
    snap = {"asOf": a.as_of or datetime.now(timezone.utc).isoformat(), "timeEntries": entries, "events": events, "estimateLines": est, "manifest": manifest}
    json.dump(snap, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
