#!/usr/bin/env python3
"""Outside Concepts — P4P + payroll engine (greater of P4P share or hourly pay including overtime, crew-day method).

Pure calculation: a Homeworks snapshot (JSON) and a config (JSON, holds wage rates — never commit it)
go in; exact results come out. No network access. Python 3.9+, standard library only.

  python3 engine.py statement --snapshot snap.json --config config.json [--period-end 2026-12-16] > result.json
  python3 engine.py statement --snapshot snap.json --config config.json --to-date 2026-12-09     > current.json
  python3 engine.py tv        --snapshot snap.json --config config.json --today 2026-12-10      > tv.json
  python3 engine.py csv       --result result.json                                              > quickbooks.csv

Rules are the "Crew Performance Bonus Plan" (version 3+). Money is Decimal, rounded half-up to cents only at output.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo

ENGINE_VERSION = "2026.12.08-1"
D = Decimal
CENT = D("0.01")
TENTH = D("0.1")


# ---------------------------------------------------------------- helpers
def money(x: Decimal) -> Decimal:
    return x.quantize(CENT, rounding=ROUND_HALF_UP)


def hrs(x: Decimal) -> Decimal:
    return x.quantize(D("0.01"), rounding=ROUND_HALF_UP)


def d(v) -> Decimal:
    return D(str(v)) if v is not None else D(0)


def parse_ts(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def norm_tag(t: str) -> str:
    t = (t or "").lower().strip()
    t = re.sub(r"^\d+\s*[.)]\s*", "", t)
    return re.sub(r"[\s_\-]", "", t)


def tagset(ev: dict) -> set:
    return {norm_tag(t) for t in ev.get("tags") or []}


def daterange(a: date, b: date):
    x = a
    while x <= b:
        yield x
        x += timedelta(days=1)


class Ctx:
    """Config + snapshot, with derived lookups."""

    def __init__(self, snap: dict, cfg: dict):
        self.cfg = cfg
        self.tz = ZoneInfo(cfg.get("tz", "America/Vancouver"))
        self.people = {int(k): v for k, v in cfg["people"].items()}
        self.excluded = {int(x) for x in cfg.get("excludedCustomers", [])}
        self.clean_start = date.fromisoformat(cfg.get("cleanStart", "2026-12-03"))
        self.anchor_end = date.fromisoformat(cfg.get("periodAnchorEnd", "2026-12-02"))
        self.rate = d(cfg.get("laborRate", 80))
        self.share = D(1) / D(3) if str(cfg.get("share", "1/3")) == "1/3" else d(cfg["share"])
        self.cap = d(cfg.get("cap", "0.30"))
        self.pm_threshold = d(cfg.get("pmThreshold", 49))
        self.pm_rate = d(cfg.get("pmRate", "1.50"))
        self.vac = d(cfg.get("vacationPct", "0.04"))
        self.stats = {date.fromisoformat(x) for x in cfg.get("statHolidays", [])}
        self.as_of = parse_ts(snap["asOf"]) if snap.get("asOf") else datetime.now(timezone.utc)
        self.events = {int(k): v for k, v in (snap.get("events") or {}).items()}
        self.est_lines = {int(k): v for k, v in (snap.get("estimateLines") or {}).items()}
        self.entries = []
        self.unknown = []  # time from users who are not in the pay config (new hire not set up yet?) — flagged, never dropped silently
        ignore = {int(x) for x in cfg.get("ignoreUsers", [])}
        for t in snap.get("timeEntries") or []:
            if int(t["userId"]) not in self.people:
                if int(t["userId"]) not in ignore:
                    st = parse_ts(t["startedAt"])
                    self.unknown.append({"userId": int(t["userId"]), "day": st.astimezone(self.tz).date(), "hours": d(t.get("totalSeconds") or 0) / D(3600)})
                continue
            start = parse_ts(t["startedAt"])
            running = bool(t.get("isRunning")) or not t.get("endedAt")
            secs = d(t.get("totalSeconds") or 0)
            if running:
                secs = d(max(0, int((self.as_of - start).total_seconds())))
            end = parse_ts(t["endedAt"]) if t.get("endedAt") else None
            self.entries.append({
                "user": int(t["userId"]), "type": t["type"], "hours": secs / D(3600),
                "day": start.astimezone(self.tz).date(), "start": start, "end": end, "running": running,
                "eventId": int(t["eventId"]) if t.get("eventId") else None,
            })

    # --- event classification
    def ev(self, eid):
        return self.events.get(eid) if eid is not None else None

    def is_client_visit(self, e) -> bool:
        return bool(e) and e.get("type") == "VISIT" and int(e.get("customerId") or 0) not in self.excluded

    def closed_on(self, e):
        if not e or e.get("status") != "CLOSED" or not e.get("closedAt"):
            return None
        return parse_ts(e["closedAt"]).astimezone(self.tz).date()

    def auto_closed(self, ent) -> bool:
        """Homeworks stops a forgotten timer at 23:59:59 on ITS clock, which still falls back an hour in winter
        (07:59:59 UTC from November to March, 06:59:59 UTC the rest of the year) although BC stays on UTC-7."""
        if not ent["end"]:
            return False
        u = ent["end"].astimezone(timezone.utc)
        return u.minute == 59 and u.second == 59 and u.hour in (6, 7)

    def period_of(self, day: date):
        k = (day - self.anchor_end - timedelta(days=1)).days // 14
        s = self.anchor_end + timedelta(days=1 + 14 * k)
        return s, s + timedelta(days=13)

    def pre_clean(self, eid) -> bool:
        return any(x["eventId"] == eid and x["day"] < self.clean_start for x in self.entries) or \
            any(day < self.clean_start for day in self._event_entry_days(eid))

    def _event_entry_days(self, eid):
        e = self.ev(eid) or {}
        return [parse_ts(t["startedAt"]).astimezone(self.tz).date() for t in e.get("timeEntries") or [] if t.get("startedAt")]

    def budget_check(self, eid, e):
        """Returns (ok, estimate_budget)."""
        est = e.get("estimateId")
        if not est:
            return True, None
        lines = [l for l in self.est_lines.get(int(est), []) if l.get("isIncluded", True)]
        if not lines:
            return True, None
        mine = [l for l in lines if l.get("eventId") and int(l["eventId"]) == eid]
        use = mine or lines
        eb = sum((d(l.get("budgetedHours")) for l in use), D(0))
        return d(e.get("budgetedHours")) <= eb + D("0.25"), eb


# ---------------------------------------------------------------- core P4P for one period
def p4p_period(cx: Ctx, pstart: date, pend: date, require_verified: bool = True, window_start: date | None = None):
    """Crew-day P4P for [pstart, pend] (or a pace window). Returns dict with team + per-person figures."""
    lo = max(window_start or pstart, cx.clean_start)
    # work days
    work_days = set()
    for x in cx.entries:
        if x["type"] == "EVENT_TIMER" and cx.is_client_visit(cx.ev(x["eventId"])) and lo <= x["day"] <= pend:
            work_days.add((x["user"], x["day"]))
    paid = defaultdict(D)          # comparison hours on work days
    other = defaultdict(D)         # paid at base outside the comparison
    for x in cx.entries:
        if not (lo <= x["day"] <= pend):
            continue
        e = cx.ev(x["eventId"])
        nonjob = x["type"] == "EVENT_TIMER" and not cx.is_client_visit(e)
        if (x["user"], x["day"]) in work_days and not nonjob:
            paid[x["user"]] += x["hours"]
        else:
            other[x["user"]] += x["hours"]
    # visits
    jobs, credited, held = [], [], defaultdict(D)
    carried = defaultdict(D)
    held_jobs = defaultdict(D)
    B = D(0)
    for eid, e in cx.events.items():
        if not cx.is_client_visit(e):
            continue
        tags = tagset(e)
        cdate = cx.closed_on(e)
        ents = [x for x in cx.entries if x["eventId"] == eid and x["type"] == "EVENT_TIMER"]
        # held: open at end of window, with time in window
        if cdate is None or cdate > pend:
            for x in ents:
                if lo <= x["day"] <= pend and (x["user"], x["day"]) in work_days:
                    held[x["user"]] += x["hours"]
                    held_jobs[eid] += x["hours"]
            continue
        if not (lo <= cdate <= pend):
            continue
        budget = d(e.get("budgetedHours"))
        eligible_timer = any(x["user"] in cx.people for x in ents)
        running = any(x["running"] for x in ents)
        pre = cx.pre_clean(eid)
        ok_budget, est_budget = cx.budget_check(eid, e)
        status = "Credited"
        if "callback" in tags:
            status = "Callback — no credit"
        elif budget <= 0:
            status = "No budget"
        elif pre:
            status = "Started before clean start — excluded"
        elif not eligible_timer:
            status = "No crew job timer — not credited"
        elif running:
            status = "Timer still running"
        elif not ok_budget:
            status = "Budget above estimate — not credited"
        elif require_verified and "hoursverified" not in tags:
            status = "Not verified — not credited"
        auto = any(cx.auto_closed(x) for x in ents)
        job_h = sum((x["hours"] for x in ents), D(0))
        jobs.append({"eventId": eid, "title": e.get("title", ""), "customer": e.get("customerName", ""),
                     "closed": cdate.isoformat(), "budget": str(hrs(budget)), "estimateBudget": str(hrs(est_budget)) if est_budget is not None else None,
                     "laborRevenue": str(money(budget * cx.rate)), "jobTimerHours": str(hrs(job_h)), "status": status, "checkTimers": auto})
        if status == "Credited":
            B += budget
            credited.append(eid)
            for x in ents:
                if cx.clean_start <= x["day"] < lo and x["user"] in cx.people:
                    carried[x["user"]] += x["hours"]
        # pre-clean excluded jobs: their hours inside the window are not charged either
        if pre:
            for x in ents:
                if lo <= x["day"] <= pend and (x["user"], x["day"]) in work_days:
                    held[x["user"]] += x["hours"]
    h = {u: max(D(0), paid[u] - held[u] + carried[u]) for u in cx.people}
    H = sum(h.values(), D(0))
    safety = sorted({e.get("startDate") for e in cx.events.values()
                     if "safetyincident" in tagset(e) and e.get("startDate") and lo.isoformat() <= e["startDate"] <= pend.isoformat()})
    capped = B > (D(1) + cx.cap) * H and H > 0
    B_pay = (D(1) + cx.cap) * H if capped else B
    pool = D(0) if safety else B_pay * cx.rate * cx.share
    points = D(0) if safety else max(D(0), min(B - H, cx.cap * B))
    wsum = sum((h[u] * d(cx.people[u].get("weight", 1)) for u in cx.people), D(0))
    people = {}
    for u, p in cx.people.items():
        w = h[u] * d(p.get("weight", 1))
        share = pool * w / wsum if wsum else D(0)
        pts = points * w / wsum if wsum else D(0)
        hourly = h[u] * d(p.get("rate", 0))
        people[u] = {"name": p["name"], "role": p.get("role", ""), "owner": bool(p.get("owner")),
                     "workDays": len({dd for (uu, dd) in work_days if uu == u}),
                     "workDayHours": paid[u], "heldHours": held[u], "carriedInHours": carried[u],
                     "comparisonHours": h[u], "otherHours": other[u], "weighted": w,
                     "share": share, "hourlyOnWorkDays": hourly, "points": pts}
    return {"window": [lo.isoformat(), pend.isoformat()], "B": B, "H": H, "capped": capped, "B_paid": B_pay,
            "pool": pool, "points": points, "safety": safety, "people": people, "jobs": jobs,
            "heldJobs": {k: v for k, v in held_jobs.items()}, "workDays": work_days}


# ---------------------------------------------------------------- payroll (hours, OT, stat, vacation)
def day_hours(cx: Ctx, user: int, day: date) -> Decimal:
    return sum((x["hours"] for x in cx.entries if x["user"] == user and x["day"] == day), D(0))


def overtime(cx: Ctx, user: int, pstart: date, pend: date):
    """BC: daily >8 at 1.5x, >12 at 2x; weekly >40 (excluding daily OT hours) at 1.5x. Weeks = the two 7-day halves of the pay period."""
    reg = ot15 = ot2 = D(0)
    for wk in (0, 1):
        ws = pstart + timedelta(days=7 * wk)
        wreg = D(0)
        for day in daterange(ws, min(ws + timedelta(days=6), pend)):
            h = day_hours(cx, user, day)
            r = min(h, D(8)); o15 = min(max(h - D(8), D(0)), D(4)); o2 = max(h - D(12), D(0))
            wreg += r; ot15 += o15; ot2 += o2
        if wreg > 40:
            ot15 += wreg - 40
            wreg = D(40)
        reg += wreg
    return reg, ot15, ot2


def stat_pay(cx: Ctx, user: int, stat: date):
    p = cx.people[user]
    rate = d(p.get("rate", 0))
    start = p.get("startDate")
    window = list(daterange(stat - timedelta(days=30), stat - timedelta(days=1)))
    days_worked = [dd for dd in window if day_hours(cx, user, dd) > 0]
    note = []
    employed_30 = None
    if start:
        employed_30 = (stat - date.fromisoformat(start)).days >= 30
    else:
        note.append("start date missing — confirm 30-day employment")
    eligible = (employed_30 is not False) and len(days_worked) >= 15
    wages = D(0)
    for dd in days_worked:
        h = day_hours(cx, user, dd)
        wages += rate * (min(h, D(8)) + D("1.5") * min(max(h - D(8), D(0)), D(4)) + D(2) * max(h - D(12), D(0)))
    avg = wages / len(days_worked) if days_worked else D(0)
    worked_on = day_hours(cx, user, stat)
    note.append("average day's pay excludes any P4P top-ups paid in the 30 days — add them if any")
    return {"date": stat.isoformat(), "eligible": eligible, "daysWorkedIn30": len(days_worked),
            "averageDayPay": money(avg) if eligible else D(0), "hoursWorkedOnStat": hrs(worked_on),
            "premiumIfWorked": money(rate * D("1.5") * min(worked_on, D(12)) + rate * D(2) * max(worked_on - D(12), D(0))) if (eligible and worked_on > 0) else D(0),
            "notes": note}


def near_miss_ticks(cx: Ctx, pstart: date, pend: date):
    out = []
    for eid, e in cx.events.items():
        for lbl in e.get("tickedItems") or []:
            if re.search(r"safety incident|near miss", lbl, re.I):
                c = cx.closed_on(e)
                if c and pstart <= c <= pend:
                    out.append({"eventId": eid, "title": e.get("title", ""), "closed": c.isoformat(), "item": lbl})
    return out


def not_in_config(cx: Ctx, pstart: date, pend: date):
    agg = defaultdict(lambda: {"hours": D(0), "days": set()})
    for u in cx.unknown:
        if pstart <= u["day"] <= pend:
            agg[u["userId"]]["hours"] += u["hours"]; agg[u["userId"]]["days"].add(u["day"])
    return [{"userId": k, "hours": str(hrs(v["hours"])), "days": len(v["days"])} for k, v in sorted(agg.items())]


# ---------------------------------------------------------------- commands
def statement(snap: dict, cfg: dict, period_end: str | None = None, to_date: str | None = None) -> dict:
    """Final statement for a period end, or (to_date) the period containing that date, counted through it."""
    cx = Ctx(snap, cfg)
    if to_date:
        thru = date.fromisoformat(to_date)
        pstart, pe = cx.period_of(thru)
        pend = thru
    else:
        pend = date.fromisoformat(period_end or snap["period"]["end"])
        pstart, pe = cx.period_of(pend)
        if pe != pend:
            raise SystemExit(f"{pend} is not a period end (period would end {pe})")
    r = p4p_period(cx, pstart, pend, True)
    people = []
    for u, p in r["people"].items():
        # The P4P share is compared with hourly pay INCLUDING overtime: overtime pay comes out of the share first,
        # so the top-up is only what is left. Working overtime never adds to the bonus (the plan is to avoid overtime).
        rate = d(cx.people[u].get("rate", 0))
        reg, o15, o2 = overtime(cx, u, pstart, pend)
        ot_prem = rate * (D("0.5") * o15 + D(1) * o2)          # what overtime adds on top of straight time
        hourly_ot = p["hourlyOnWorkDays"] + ot_prem
        top = max(D(0), p["share"] - hourly_ot)
        row = {"userId": u, "name": p["name"], "role": p["role"], "owner": p["owner"], "rate": str(money(rate)),
               "workDays": p["workDays"], "comparisonHours": str(hrs(p["comparisonHours"])), "heldHours": str(hrs(p["heldHours"])),
               "carriedInHours": str(hrs(p["carriedInHours"])), "otherHours": str(hrs(p["otherHours"])),
               "hourlyOnWorkDays": str(money(p["hourlyOnWorkDays"])), "overtimePremium": str(money(ot_prem)),
               "hourlyPlusOvertime": str(money(hourly_ot)), "p4pShare": str(money(p["share"])),
               "topUp": str(money(top)), "winner": "P4P" if top > 0 else "Hourly", "points": str(p["points"].quantize(TENTH, ROUND_HALF_UP))}
        if not p["owner"]:  # the owner clocks in like everyone else, but the owner's share stays in the company: no payroll lines
            gross = rate * reg + rate * D("1.5") * o15 + rate * D(2) * o2
            stats = [stat_pay(cx, u, s) for s in sorted(cx.stats) if pstart <= s <= pend]
            stat_total = sum((s["averageDayPay"] + s["premiumIfWorked"] for s in stats), D(0))
            vac = (gross + top + stat_total) * cx.vac
            row.update({"payroll": {"regularHours": str(hrs(reg)), "ot15Hours": str(hrs(o15)), "ot2Hours": str(hrs(o2)),
                                    "hourlyGross": str(money(gross)), "topUp": str(money(top)), "otPremiumOnTopUp": "0.00",  # no overtime on the top-up (kept for older app versions)
                                    "statHolidays": [{**s, "averageDayPay": str(s["averageDayPay"]), "premiumIfWorked": str(s["premiumIfWorked"]), "hoursWorkedOnStat": str(s["hoursWorkedOnStat"])} for s in stats],
                                    "statPay": str(money(stat_total)), "vacationPay4pct": str(money(vac)),
                                    "totalGross": str(money(gross + top + stat_total + vac)),
                                    # what to type into QuickBooks: hours at the employee's rate, stat pay, one bonus amount.
                                    # QuickBooks adds the 4% vacation itself (the Bonus pay type must count toward vacation).
                                    "enter": {"regularHours": str(hrs(reg)), "overtimeHours": str(hrs(o15)), "doubleTimeHours": str(hrs(o2)),
                                              "statPay": str(money(stat_total)), "bonus": str(money(top))}}})
        people.append(row)
    pm = [{"eventId": j["eventId"], "title": j["title"], "customer": j["customer"], "budget": j["budget"],
           "bonus": str(money(d(j["budget"]) * cx.pm_rate))}
          for j in r["jobs"] if j["status"] == "Credited" and d(j["budget"]) >= cx.pm_threshold]
    auto = sorted({(cx.people[x["user"]]["name"], x["day"].isoformat()) for x in cx.entries
                   if cx.auto_closed(x) and pstart <= x["day"] <= pend})
    held = [{"eventId": k, "title": (cx.ev(k) or {}).get("title", ""), "heldHours": str(hrs(v))} for k, v in r["heldJobs"].items()]
    return {"engine": ENGINE_VERSION, "period": {"start": pstart.isoformat(), "end": pe.isoformat(), "through": pend.isoformat(), "final": pend == pe,
                       "payday": (pe + timedelta(days=8)).isoformat()},
            "team": {"budgetCompleted": str(hrs(r["B"])), "hoursCompared": str(hrs(r["H"])), "capped": r["capped"],
                     "budgetPaidOn": str(hrs(r["B_paid"])), "pool": str(money(r["pool"])), "points": str(r["points"].quantize(TENTH, ROUND_HALF_UP)),
                     "safetyIncidents": r["safety"], "totalTopUps": str(money(sum((d(p["topUp"]) for p in people if not p["owner"]), D(0))))},
            "people": people, "jobs": sorted(r["jobs"], key=lambda j: -d(j["budget"])), "pmBonus": pm,
            "pmBonusTotal": str(money(sum((d(x["bonus"]) for x in pm), D(0)))),
            "checkTimers": [{"name": n, "date": dd} for n, dd in auto], "heldJobs": held,
            "forReview": near_miss_ticks(cx, pstart, pend),
            "notInPayConfig": not_in_config(cx, pstart, pend)}


def tv(snap: dict, cfg: dict, today: str) -> dict:
    cx = Ctx(snap, cfg)
    t = date.fromisoformat(today)
    cs, ce = cx.period_of(t)
    cur = p4p_period(cx, cs, min(ce, t), True)
    unverified = p4p_period(cx, cs, min(ce, t), False)
    pending = max(D(0), unverified["B"] - cur["B"])
    prev = None
    ps, pe = cx.period_of(cs - timedelta(days=1))
    if ps >= cx.clean_start:
        prev = p4p_period(cx, ps, pe, True)["points"]
    # season: every period this calendar year that has started
    season = defaultdict(D)
    best = None
    s = cx.period_of(max(cx.clean_start, date(t.year, 1, 1)))[0]
    while s <= t:
        e = s + timedelta(days=13)
        r = cur if s == cs else p4p_period(cx, s, e, True)
        for u, p in r["people"].items():
            season[u] += p["points"]
            if p["points"] > 0 and (best is None or p["points"] > best[1]):
                best = (u, p["points"], s, e)
        s += timedelta(days=14)
    ws = max(cx.clean_start, t - timedelta(days=29))
    pace = p4p_period(cx, ws, t, False, window_start=ws)
    pace_val = (pace["B"] / pace["H"] * 100).quantize(TENTH, ROUND_HALF_UP) if pace["B"] > 0 and pace["H"] > 0 else None

    def fmt(s, e):
        m = lambda x: x.strftime("%b") + " " + str(x.day)
        return m(s) + "–" + (str(e.day) if s.month == e.month else m(e))
    return {"engine": ENGINE_VERSION,
            "points": {"periodStart": cs.isoformat(), "periodEnd": ce.isoformat(), "earned": float(cur["points"].quantize(TENTH, ROUND_HALF_UP)),
                       "pending": float(pending.quantize(TENTH, ROUND_HALF_UP)), "lastEarned": float(prev.quantize(TENTH, ROUND_HALF_UP)) if prev is not None else None},
            "leaders": [{"name": p["name"], "role": p["role"], "period": float(p["points"].quantize(TENTH, ROUND_HALF_UP)),
                         "season": float(season[u].quantize(TENTH, ROUND_HALF_UP))} for u, p in cur["people"].items()],
            "record": {"name": cx.people[best[0]]["name"], "points": float(best[1].quantize(TENTH, ROUND_HALF_UP)), "period": fmt(best[2], best[3]),
                       "periodStart": best[2].isoformat()} if best else None,
            "pace": {"value": float(pace_val) if pace_val is not None else None, "budget": float(hrs(pace["B"])), "actual": float(hrs(pace["H"])),
                     "jobs": sum(1 for j in pace["jobs"] if j["status"] in ("Credited", "Not verified — not credited")),
                     "windowStart": ws.isoformat(), "windowEnd": t.isoformat()}}


def to_csv(result: dict, out):
    """QuickBooks entry sheet: hours, stat pay and one bonus amount per person. Vacation is NOT a column — QuickBooks adds 4%."""
    w = csv.writer(out)
    w.writerow(["Period", "Person", "Regular hours", "Overtime hours (1.5x)", "Double-time hours (2x)", "Stat holiday pay $", "Bonus $ (P4P top-up)",
                "Check: hourly gross $", "Check: est. vacation 4% $ (QuickBooks adds)", "Check: est. total gross $"])
    per = result["period"]["start"] + " to " + result["period"]["end"]
    for p in result["people"]:
        q = p.get("payroll")
        if not q:
            continue
        e = q["enter"]
        w.writerow([per, p["name"], e["regularHours"], e["overtimeHours"], e["doubleTimeHours"], e["statPay"], e["bonus"], q["hourlyGross"], q["vacationPay4pct"], q["totalGross"]])


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["statement", "tv", "csv"])
    ap.add_argument("--snapshot"); ap.add_argument("--config"); ap.add_argument("--result")
    ap.add_argument("--period-end"); ap.add_argument("--today")
    ap.add_argument("--to-date", help="statement only: the period containing this date, counted through it (not final)")
    a = ap.parse_args(argv)
    if a.cmd == "csv":
        to_csv(json.load(open(a.result)), sys.stdout); return
    snap, cfg = json.load(open(a.snapshot)), json.load(open(a.config))
    res = statement(snap, cfg, a.period_end, a.to_date) if a.cmd == "statement" else tv(snap, cfg, a.today or date.today().isoformat())
    json.dump(res, sys.stdout, indent=1, default=str)


if __name__ == "__main__":
    main()
