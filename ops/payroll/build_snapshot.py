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
"""
import argparse, html, json, re, sys
from datetime import datetime, timezone


def rows(path, key):
    data = json.load(open(path))
    out = []
    for resp in data if isinstance(data, list) else [data]:
        if isinstance(resp, dict) and "text" in resp and isinstance(resp["text"], str):  # tool-wrapped
            resp = json.loads(resp["text"])
        d = resp.get("data", resp)
        for v in d.values():
            if isinstance(v, list):
                out.extend(v)
    return out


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
    ap.add_argument("--estimates"); ap.add_argument("--as-of")
    a = ap.parse_args(argv)
    entries = rows(a.entries, "timeEntries")
    events = {}
    for e in rows(a.events, "events"):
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
    snap = {"asOf": a.as_of or datetime.now(timezone.utc).isoformat(), "timeEntries": entries, "events": events, "estimateLines": est}
    json.dump(snap, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
