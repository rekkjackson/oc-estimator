"""Tests for the P4P + payroll engine. Run: python3 -m unittest ops/payroll/test_engine.py -v"""
import unittest
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal as D
from zoneinfo import ZoneInfo

import importlib.util, pathlib
_spec = importlib.util.spec_from_file_location("engine", pathlib.Path(__file__).with_name("engine.py"))
engine = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(engine)

TZ = ZoneInfo("America/Vancouver")
SHAUN, RYAN, DEREK = 9001, 9002, 9003  # fictional people for tests
CFG = {"people": {str(SHAUN): {"name": "Alex", "role": "Lead", "rate": 28, "weight": 1.25, "startDate": "2025-04-01"},
                  str(RYAN): {"name": "Sam", "rate": 25, "weight": 1.0, "startDate": "2025-05-01"}},
       "excludedCustomers": [175616, 999], "cleanStart": "2026-12-03", "periodAnchorEnd": "2026-12-02",
       "statHolidays": ["2026-12-25"]}
P1 = (date(2026, 12, 3), date(2026, 12, 16))
P2 = (date(2026, 12, 17), date(2026, 12, 30))


class Snap:
    def __init__(self):
        self.entries, self.events, self.est, self.n = [], {}, {}, 1

    def visit(self, eid, budget, closed=None, tags=(), cust=1, est=None, start="2026-12-03", typ="VISIT", ticked=()):
        self.events[str(eid)] = {"id": eid, "type": typ, "status": "CLOSED" if closed else "OPEN", "customerId": cust,
                                 "closedAt": datetime(closed.year, closed.month, closed.day, 15, tzinfo=TZ).astimezone(timezone.utc).isoformat() if closed else None,
                                 "budgetedHours": str(budget), "estimateId": est, "tags": list(tags), "title": f"Job {eid}",
                                 "startDate": start, "timeEntries": [], "tickedItems": list(ticked)}

    def t(self, user, day, hours, typ="EVENT_TIMER", eid=None, start_hour=8, running=False, end_override=None):
        s = datetime(day.year, day.month, day.day, start_hour, tzinfo=TZ)
        e = end_override or (s + timedelta(hours=hours))
        rec = {"id": self.n, "userId": user, "type": typ, "totalSeconds": int(hours * 3600), "startedAt": s.astimezone(timezone.utc).isoformat(),
               "endedAt": None if running else e.astimezone(timezone.utc).isoformat(), "isRunning": running, "eventId": eid}
        self.n += 1
        self.entries.append(rec)
        if eid is not None and str(eid) in self.events:
            self.events[str(eid)]["timeEntries"].append({"userId": user, "type": typ, "totalSeconds": rec["totalSeconds"], "startedAt": rec["startedAt"]})

    def json(self, as_of="2026-12-31T12:00:00Z"):
        return {"asOf": as_of, "period": {"start": "2026-12-03", "end": "2026-12-16"}, "timeEntries": self.entries,
                "events": self.events, "estimateLines": self.est}


def doc_example(budget_each=40):
    """Plan doc example: Alex and Sam 54 h each on job days (9 days x 6 h: 4 h job + 2 h travel); 3 verified jobs."""
    s = Snap()
    for i, eid in enumerate((101, 102, 103)):
        s.visit(eid, budget_each, closed=date(2026, 12, 14), tags=["00. Hours Verified"])
    days = [P1[0] + timedelta(days=k) for k in range(9)]
    for k, day in enumerate(days):
        eid = (101, 102, 103)[k % 3]
        for u in (SHAUN, RYAN):
            s.t(u, day, 4, "EVENT_TIMER", eid, 8)
            s.t(u, day, 2, "GLOBAL_TIMER", None, 12)
    return s


class TestP4P(unittest.TestCase):
    def st(self, s, cfg=CFG):
        return engine.statement(s.json(), cfg, "2026-12-16")

    def person(self, r, name):
        return next(p for p in r["people"] if p["name"] == name)

    def test_doc_example_ahead_of_budget(self):
        r = self.st(doc_example(40))
        self.assertEqual(r["team"]["budgetCompleted"], "120.00")
        self.assertEqual(r["team"]["hoursCompared"], "108.00")
        self.assertEqual(r["team"]["pool"], "3200.00")
        self.assertEqual(self.person(r, "Alex")["p4pShare"], "1777.78")
        # each has 2 h of weekly overtime: the overtime premium (Alex $28, Sam $25) comes out of the share first
        self.assertEqual(self.person(r, "Alex")["hourlyPlusOvertime"], "1540.00")
        self.assertEqual(self.person(r, "Alex")["topUp"], "237.78")
        self.assertEqual(self.person(r, "Sam")["p4pShare"], "1422.22")
        self.assertEqual(self.person(r, "Sam")["topUp"], "47.22")
        self.assertEqual(r["team"]["points"], "12.0")

    def test_doc_example_on_budget_floor(self):
        r = self.st(doc_example(36))
        self.assertEqual(r["team"]["pool"], "2880.00")
        self.assertEqual(self.person(r, "Alex")["topUp"], "60.00")   # 1600 share - 1512 hourly - 28 overtime premium
        self.assertEqual(self.person(r, "Sam")["topUp"], "0.00")
        self.assertEqual(self.person(r, "Sam")["winner"], "Hourly")
        self.assertEqual(r["team"]["points"], "0.0")

    def test_overtime_never_adds_to_the_bonus(self):
        # with all hours on job days, total pay before vacation is exactly the P4P share: overtime is inside it, not on top
        q = self.person(self.st(doc_example(40)), "Alex")["payroll"]
        self.assertEqual(D(q["hourlyGross"]) + D(q["topUp"]), D("1777.78"))
        self.assertEqual(q["otPremiumOnTopUp"], "0.00")

    def test_overtime_can_use_up_the_whole_top_up(self):
        s = doc_example(36)                                           # Alex would have a $60 top-up
        s.t(SHAUN, date(2026, 12, 13), 14, "GLOBAL_TIMER", None, 6)  # one 14 h day: 4 h at 1.5x and 2 h at 2x = $112 more premium
        a = self.person(self.st(s), "Alex")
        self.assertEqual(a["p4pShare"], "1600.00")                    # shop hours on a non-job day don't change the share
        self.assertEqual(a["overtimePremium"], "140.00")
        self.assertEqual((a["topUp"], a["winner"]), ("0.00", "Hourly"))
        self.assertEqual(a["payroll"]["enter"]["bonus"], "0.00")
        self.assertEqual((a["payroll"]["ot15Hours"], a["payroll"]["ot2Hours"]), ("6.00", "2.00"))

    def test_owner_clocks_in_but_is_not_on_payroll(self):
        s = doc_example(40)
        s.t(DEREK, date(2026, 12, 4), 6, "EVENT_TIMER", 102)
        cfg = dict(CFG, people=dict(CFG["people"], **{str(DEREK): {"name": "Owner", "role": "Owner", "rate": 28, "weight": 1.0, "owner": True}}))
        r = self.st(s, cfg)
        o = self.person(r, "Owner")
        self.assertNotIn("payroll", o)                                # the owner's share stays in the company
        self.assertGreater(D(o["p4pShare"]), 0)                       # but the owner's hours are in the pool like anyone's
        self.assertEqual(r["team"]["hoursCompared"], "114.00")
        self.assertEqual(D(r["team"]["totalTopUps"]), D(self.person(r, "Alex")["topUp"]) + D(self.person(r, "Sam")["topUp"]))

    def test_callback_earns_nothing_but_hours_count(self):
        s = doc_example(40)
        s.visit(200, 5, closed=date(2026, 12, 15), tags=["Call Back", "Hours Verified"])
        s.t(SHAUN, date(2026, 12, 15), 5, "EVENT_TIMER", 200)
        r = self.st(s)
        self.assertEqual(r["team"]["budgetCompleted"], "120.00")
        self.assertEqual(r["team"]["hoursCompared"], "113.00")
        self.assertIn("Callback — no credit", [j["status"] for j in r["jobs"]])

    def test_unverified_not_credited_and_pending_on_tv(self):
        s = doc_example(40)
        s.events["103"]["tags"] = []
        r = self.st(s)
        self.assertEqual(r["team"]["budgetCompleted"], "80.00")
        tv = engine.tv(s.json(), CFG, "2026-12-16")
        self.assertEqual(tv["points"]["pending"], 40.0)

    def test_budget_above_estimate_blocked(self):
        s = doc_example(40)
        s.events["101"]["estimateId"] = 555
        s.est["555"] = [{"eventId": 101, "budgetedHours": "30", "isIncluded": True}]
        r = self.st(s)
        self.assertEqual(r["team"]["budgetCompleted"], "80.00")
        j = next(j for j in r["jobs"] if j["eventId"] == 101)
        self.assertEqual(j["status"], "Budget above estimate — not credited")
        self.assertEqual(j["estimateBudget"], "30.00")

    def test_budget_within_estimate_ok(self):
        s = doc_example(40)
        s.events["101"]["estimateId"] = 556
        s.est["556"] = [{"eventId": 101, "budgetedHours": "39.9", "isIncluded": True}, {"eventId": 101, "budgetedHours": "5", "isIncluded": False}]
        self.assertEqual(self.st(s)["team"]["budgetCompleted"], "120.00")

    def test_held_project_then_carried_in(self):
        s = Snap()
        s.visit(300, 20, closed=None)
        for k in range(2):
            s.t(SHAUN, P1[0] + timedelta(days=k), 5, "EVENT_TIMER", 300)
        r1 = engine.statement(s.json(), CFG, "2026-12-16")
        self.assertEqual(self.person(r1, "Alex")["heldHours"], "10.00")
        self.assertEqual(r1["team"]["hoursCompared"], "0.00")
        # project closes next period after 6 more hours
        s.events["300"].update({"status": "CLOSED", "closedAt": datetime(2026, 12, 18, 15, tzinfo=TZ).astimezone(timezone.utc).isoformat(), "tags": ["Hours Verified"]})
        s.t(SHAUN, date(2026, 12, 18), 6, "EVENT_TIMER", 300)
        r2 = engine.statement(s.json(), CFG, "2026-12-30")
        self.assertEqual(self.person(r2, "Alex")["carriedInHours"], "10.00")
        self.assertEqual(r2["team"]["hoursCompared"], "16.00")
        self.assertEqual(r2["team"]["budgetCompleted"], "20.00")
        self.assertEqual(r2["team"]["points"], "4.0")

    def test_cap_at_30_percent(self):
        r = self.st(doc_example(70))  # 210 budget vs 108 h
        self.assertTrue(r["team"]["capped"])
        self.assertEqual(r["team"]["budgetPaidOn"], "140.40")
        self.assertEqual(r["team"]["points"], "63.0")  # capped at 30% of 210

    def test_safety_tag_zeroes_pool(self):
        s = doc_example(40)
        s.visit(400, 0, closed=None, typ="TODO", tags=["Safety Incident"], start="2026-12-09")
        r = self.st(s)
        self.assertEqual(r["team"]["pool"], "0.00")
        self.assertEqual(self.person(r, "Alex")["topUp"], "0.00")
        self.assertEqual(r["team"]["safetyIncidents"], ["2026-12-09"])

    def test_near_miss_tick_never_changes_pay(self):
        base = self.st(doc_example(40))
        s = doc_example(40)
        s.events["102"]["tickedItems"] = ["Safety incident or near miss"]
        r = self.st(s)
        self.assertEqual(r["team"]["pool"], base["team"]["pool"])
        self.assertEqual(len(r["forReview"]), 1)

    def test_shop_day_and_excluded_customer_not_compared(self):
        s = doc_example(40)
        s.t(RYAN, date(2026, 12, 15), 8, "GLOBAL_TIMER")              # shop day, no job timer
        s.visit(500, 3, closed=date(2026, 12, 12), cust=999, tags=["Hours Verified"])
        s.t(SHAUN, date(2026, 12, 12), 2, "EVENT_TIMER", 500, start_hour=14)  # internal customer time on a work day
        r = self.st(s)
        self.assertEqual(r["team"]["hoursCompared"], "108.00")
        self.assertEqual(self.person(r, "Sam")["otherHours"], "8.00")
        self.assertEqual(self.person(r, "Alex")["otherHours"], "2.00")
        self.assertEqual(r["team"]["budgetCompleted"], "120.00")

    def test_pre_clean_start_job_excluded(self):
        s = doc_example(40)
        s.visit(600, 30, closed=date(2026, 12, 10), tags=["Hours Verified"])
        s.t(SHAUN, date(2026, 11, 28), 5, "EVENT_TIMER", 600)
        r = self.st(s)
        self.assertEqual(r["team"]["budgetCompleted"], "120.00")
        self.assertIn("Started before clean start — excluded", [j["status"] for j in r["jobs"]])

    def test_no_crew_timer_no_credit(self):
        s = doc_example(40)
        s.visit(700, 8, closed=date(2026, 12, 11), tags=["Hours Verified"])
        r = self.st(s)
        self.assertEqual(r["team"]["budgetCompleted"], "120.00")

    def test_auto_closed_flagged(self):
        s = doc_example(40)
        day = date(2026, 12, 15)
        start = datetime(day.year, day.month, day.day, 9, tzinfo=TZ)
        s.t(RYAN, day, 14.98, "GLOBAL_TIMER", None, 9, end_override=start.replace(hour=23, minute=59, second=59))
        r = self.st(s)
        self.assertEqual(r["checkTimers"], [{"name": "Sam", "date": "2026-12-15"}])

    def test_auto_closed_flagged_on_homeworks_winter_clock(self):
        # Homeworks' own clock is an hour behind BC in winter: it stops a forgotten timer at 07:59:59 UTC (00:59:59 in BC)
        s = doc_example(40)
        day = date(2026, 12, 15)
        s.t(RYAN, day, 15.98, "GLOBAL_TIMER", None, 9, end_override=datetime(2026, 12, 16, 7, 59, 59, tzinfo=timezone.utc))
        r = self.st(s)
        self.assertEqual(r["checkTimers"], [{"name": "Sam", "date": "2026-12-15"}])

    def test_normal_clock_out_not_flagged(self):
        s = doc_example(40)
        day = date(2026, 12, 15)
        s.t(RYAN, day, 1, "GLOBAL_TIMER", None, 16)
        self.assertEqual(self.st(s)["checkTimers"], [])

    def test_not_a_period_end(self):
        with self.assertRaises(SystemExit):
            engine.statement(doc_example().json(), CFG, "2026-12-15")

    def test_unknown_user_flagged_not_dropped(self):
        s = doc_example(40)
        s.t(4242, date(2026, 12, 5), 8, "GLOBAL_TIMER")
        s.t(4242, date(2026, 12, 6), 4, "GLOBAL_TIMER")
        r = engine.statement(s.json(), CFG, "2026-12-16")
        self.assertEqual(r["notInPayConfig"], [{"userId": 4242, "hours": "12.00", "days": 2}])
        self.assertEqual(r["team"]["pool"], "3200.00")  # pay for configured people unchanged
        r2 = engine.statement(s.json(), {**CFG, "ignoreUsers": [4242]}, "2026-12-16")
        self.assertEqual(r2["notInPayConfig"], [])

    def test_to_date_counts_only_through_date(self):
        s = doc_example(40)  # jobs close Dec 14; work Dec 3-11
        mid = engine.statement(s.json(), CFG, to_date="2026-12-09")
        self.assertFalse(mid["period"]["final"])
        self.assertEqual((mid["period"]["start"], mid["period"]["end"], mid["period"]["through"], mid["period"]["payday"]),
                         ("2026-12-03", "2026-12-16", "2026-12-09", "2026-12-24"))
        self.assertEqual(mid["team"]["budgetCompleted"], "0.00")  # nothing closed yet
        ryan = next(p for p in mid["people"] if p["name"] == "Sam")
        self.assertEqual((ryan["payroll"]["regularHours"], ryan["payroll"]["ot15Hours"]), ("40.00", "2.00"))  # 7 days x 6 h = 42 in week one
        end = engine.statement(s.json(), CFG, to_date="2026-12-16")
        self.assertTrue(end["period"]["final"])
        self.assertEqual(end["people"], engine.statement(s.json(), CFG, "2026-12-16")["people"])


class TestPayroll(unittest.TestCase):
    def test_daily_overtime(self):
        s = Snap()
        s.visit(1, 10, closed=date(2026, 12, 3), tags=["Hours Verified"])
        s.t(RYAN, date(2026, 12, 3), 13, "EVENT_TIMER", 1, start_hour=6)
        r = engine.statement(s.json(), CFG, "2026-12-16")
        q = next(p for p in r["people"] if p["name"] == "Sam")["payroll"]
        self.assertEqual((q["regularHours"], q["ot15Hours"], q["ot2Hours"]), ("8.00", "4.00", "1.00"))
        self.assertEqual(q["hourlyGross"], "400.00")  # 8 x 25 + 4 x 37.50 + 1 x 50

    def test_weekly_overtime_excludes_daily_ot(self):
        s = Snap()
        s.visit(1, 1, closed=date(2026, 12, 3), tags=["Hours Verified"])
        for k in range(5):  # Thu-Mon, 9 h each => 5 h daily OT, 40 reg
            s.t(RYAN, P1[0] + timedelta(days=k), 9, "GLOBAL_TIMER", None, 7)
        s.t(RYAN, P1[0] + timedelta(days=5), 4, "GLOBAL_TIMER", None, 7)  # Tue +4 => weekly 44 reg -> 4 weekly OT
        r = engine.statement(s.json(), CFG, "2026-12-16")
        q = next(p for p in r["people"] if p["name"] == "Sam")["payroll"]
        self.assertEqual((q["regularHours"], q["ot15Hours"]), ("40.00", "9.00"))

    def test_top_up_overtime_and_vacation(self):
        s = doc_example(40)
        r = engine.statement(s.json(), CFG, "2026-12-16")
        q = next(p for p in r["people"] if p["name"] == "Alex")["payroll"]
        # week 1 = Dec 3-9: 7 days x 6 h = 42 h -> 2 h weekly OT; week 2: 12 h
        self.assertEqual((q["regularHours"], q["ot15Hours"]), ("52.00", "2.00"))
        self.assertEqual(q["hourlyGross"], "1540.00")          # 52 x 28 + 2 x 42
        self.assertEqual(q["topUp"], "237.78")                 # 1777.78 share - 1540 (hourly incl. overtime)
        self.assertEqual(q["vacationPay4pct"], "71.11")        # 4% of 1540 + 237.78
        self.assertEqual(q["totalGross"], "1848.89")

    def test_stat_holiday_eligibility(self):
        s = Snap()
        s.visit(1, 1, closed=date(2026, 12, 18), tags=["Hours Verified"])
        for k in range(16):  # worked 16 of the 30 days before Dec 25, 8 h each
            s.t(SHAUN, date(2026, 11, 25) + timedelta(days=k), 8, "GLOBAL_TIMER", None, 7)
        for k in range(10):
            s.t(RYAN, date(2026, 12, 10) + timedelta(days=k), 8, "GLOBAL_TIMER", None, 7)
        r = engine.statement(s.json(), CFG, "2026-12-30")
        sh = next(p for p in r["people"] if p["name"] == "Alex")["payroll"]["statHolidays"][0]
        ry = next(p for p in r["people"] if p["name"] == "Sam")["payroll"]["statHolidays"][0]
        self.assertTrue(sh["eligible"]); self.assertEqual(sh["averageDayPay"], "224.00")
        self.assertFalse(ry["eligible"]); self.assertEqual(ry["averageDayPay"], "0")

    def test_running_timer_counts_to_as_of(self):
        s = Snap()
        s.visit(1, 10, closed=None)
        s.t(RYAN, date(2026, 12, 10), 0, "EVENT_TIMER", 1, start_hour=8, running=True)
        snap = s.json(as_of=datetime(2026, 12, 10, 11, tzinfo=TZ).astimezone(timezone.utc).isoformat())
        r = engine.statement(snap, CFG, "2026-12-16")
        self.assertEqual(next(p for p in r["people"] if p["name"] == "Sam")["heldHours"], "3.00")


class TestTV(unittest.TestCase):
    def test_tv_points_and_pace(self):
        s = doc_example(40)
        tv = engine.tv(s.json(), CFG, "2026-12-16")
        self.assertEqual(tv["points"]["earned"], 12.0)
        names = {l["name"]: l for l in tv["leaders"]}
        self.assertAlmostEqual(names["Alex"]["period"] + names["Sam"]["period"], 12.0, places=1)
        self.assertEqual(tv["pace"]["value"], 111.1)
        self.assertEqual(tv["record"]["name"], "Alex")

    def test_csv(self):
        import io
        r = engine.statement(doc_example(40).json(), CFG, "2026-12-16")
        buf = io.StringIO(); engine.to_csv(r, buf)
        rows = list(__import__("csv").reader(io.StringIO(buf.getvalue())))
        self.assertNotIn("Vacation", rows[0][6]); self.assertTrue(all("vacation" not in h.lower() or h.startswith("Check") for h in rows[0]))
        alex = next(x for x in rows if x[1] == "Alex")
        # Alex: 52 reg, 2 OT, 0 DT, no stat, bonus = top-up after overtime
        self.assertEqual(alex[2:7], ["52.00", "2.00", "0.00", "0.00", "237.78"])
        self.assertEqual(alex[9], "1848.89")


if __name__ == "__main__":
    unittest.main()
