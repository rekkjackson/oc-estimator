"""Tests for build_snapshot data checks. Run: python3 -m unittest ops/payroll/test_snapshot.py"""
import io, json, pathlib, tempfile, unittest, contextlib
import importlib.util
_spec = importlib.util.spec_from_file_location("bs", pathlib.Path(__file__).with_name("build_snapshot.py"))
bs = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(bs)

E = lambda i, ev=None, s=3600: {"id": i, "userId": 9001, "type": "EVENT_TIMER" if ev else "GLOBAL_TIMER", "totalSeconds": s,
                                "startedAt": "2026-12-03T17:00:00Z", "endedAt": "2026-12-03T18:00:00Z", "eventId": ev}
V = lambda i, **k: {"id": i, "type": "VISIT", "status": "OPEN", "customerId": 1, "closedAt": None, "budgetedHours": "4", "estimateId": None,
                    "tags": [], "title": "J", "startDate": "2026-12-03", **k}


class T(unittest.TestCase):
    def run_bs(self, entries, events, check=None, wrap=False):
        d = pathlib.Path(tempfile.mkdtemp())
        def w(name, obj):
            p = d / name
            body = [{"type": "text", "text": json.dumps(obj)}] if wrap else obj
            p.write_text(json.dumps(body)); return str(p)
        args = ["--entries", w("e.json", entries), "--events", w("v.json", events)]
        if check is not None:
            args += ["--check", w("c.json", check)]
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                bs.main(args); code = 0
            except SystemExit as x:
                code = x.code
        return code, out.getvalue(), err.getvalue()

    def test_ok_with_check_and_manifest(self):
        ents = {"data": {"timeEntries": [E(1, 10), E(2)]}}
        code, out, err = self.run_bs(ents, [{"data": {"events": [V(10)]}}], {"data": {"timeEntries": [{"id": 1, "totalSeconds": 3600}, {"id": 2, "totalSeconds": 3600}]}}, wrap=True)
        self.assertEqual(code, 0, err)
        m = json.loads(out)["manifest"]
        self.assertEqual((m["entries"], m["entrySeconds"], m["checked"]), (2, 7200, True))

    def test_graphql_errors_fail(self):
        code, _, err = self.run_bs({"data": {"timeEntries": []}, "errors": [{"message": "boom"}]}, {"data": {"events": []}})
        self.assertEqual(code, 2); self.assertIn("errors", err)

    def test_take_limit_fails(self):
        code, _, err = self.run_bs({"data": {"timeEntries": [E(i) for i in range(5000)]}}, {"data": {"events": []}})
        self.assertEqual(code, 2); self.assertIn("take limit", err)

    def test_missing_event_fails_deleted_ok(self):
        code, _, err = self.run_bs({"data": {"timeEntries": [E(1, 10)]}}, {"data": {"events": []}})
        self.assertEqual(code, 2); self.assertIn("not in events", err)
        code, out, _ = self.run_bs({"data": {"timeEntries": [E(1, 10)]}}, {"data": {"events": [V(10, isDeleted=True)]}})
        self.assertEqual(code, 0); self.assertNotIn("10", json.loads(out)["events"])

    def test_check_mismatch_fails(self):
        code, _, err = self.run_bs({"data": {"timeEntries": [E(1, s=3600)]}}, {"data": {"events": []}}, {"data": {"timeEntries": [{"id": 1, "totalSeconds": 3700}]}})
        self.assertEqual(code, 2); self.assertIn("does not match", err)
        code, _, err = self.run_bs({"data": {"timeEntries": [E(1)]}}, {"data": {"events": []}}, {"data": {"timeEntries": [{"id": 1, "totalSeconds": 3600}, {"id": 2, "totalSeconds": 1}]}})
        self.assertEqual(code, 2); self.assertIn("missing [2]", err)


if __name__ == "__main__":
    unittest.main()
