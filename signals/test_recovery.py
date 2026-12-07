import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError, URLError

os.environ["MGR_HOME"] = "/nonexistent/signals-test"
import recovery  # noqa: E402
import watch  # noqa: E402


class Recovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.enterContext(patch.object(watch, "STATE", Path(temp.name)))
        self.enterContext(patch.object(watch, "HOME", Path(temp.name)))
        self.enterContext(patch.dict(os.environ, {"JEV_CLI": "/bin/false"}))
        self.enterContext(patch.object(watch, "mac_offline", return_value=False))
        self.wall = 50_000
        self.elapsed = 0
        self.enterContext(patch.object(watch, "now", side_effect=lambda: self.wall))
        self.enterContext(patch.object(watch.time, "monotonic", side_effect=lambda: self.elapsed))
        self.db = watch.connect()
        self.addCleanup(self.db.close)
        self.add_source("a")
        self.db.execute("""insert into subs(thread,name,scope,sources,tier,exact,since)
                           values('thr_test','test','test','[]','pull',0,1)""")
        self.db.execute("insert into metrics values('lifecycle_checked',?)", (self.wall,))
        self.db.commit()

    def add_source(self, name):
        self.db.execute("""insert into sources(name,argv,interval,cursor,healthy,due)
                           values(?,?,14400,'41',100,14500)""", (name, json.dumps([name])))

    def state(self, name="a"):
        return dict(self.db.execute("select * from source_status where name=?", (name,)).fetchone())

    def poll(self, action):
        # No calls outside the fixture are allowed, including BB or Jev.
        with (
            patch.object(watch, "call", side_effect=action) as calls,
            patch.object(watch, "ask_jev", side_effect=lambda questions, state: action(["jev"], questions)),
        ):
            watch.tick(self.db)
        return calls

    def test_sleep_failure_resume_duplicate_page(self):
        observed = []
        def read(cmd, request, *args):
            if cmd[0] == "jev":
                observed.append("model")
                return {"q0": {"noul": 0}}
            self.assertEqual(cmd, ["a"])
            observed.append(request["cursor"])
            self.wall += 9
            if len(observed) == 1:
                raise TimeoutError("private URL")
            return {"cursor": 42, "events": [{"id": "same", "time": self.wall, "text": "test"}]}

        self.poll(read)
        state = self.state()
        self.assertEqual((state["status"], state["reason"], state["error"]), ("retrying", "timeout", None))
        self.assertEqual((state["lastAttempt"], state["healthy"], state["nextRetry"]), (50009, 100, 50039))
        self.assertEqual(self.poll(read).call_count, 0)
        self.wall = state["nextRetry"]
        self.poll(read)
        self.assertEqual(self.state()["nextDue"], self.wall + 14400)
        self.assertIsNone(self.state()["nextRetry"])
        # Another multi-hour gap, and an adapter replaying the same native event.
        self.wall += 3 * 14400
        self.db.execute("update metrics set value=? where name='lifecycle_checked'", (self.wall,))
        self.poll(read)
        self.assertEqual(observed, [41, 41, "model", 42])
        self.assertEqual(self.db.execute("select count(*) from events").fetchone()[0], 1)
        self.assertEqual(self.db.execute("select value from metrics where name='jev_calls'").fetchone()[0], 1)

    def fail(self, reason, offline=False):
        self.wall = max(self.wall, self.state()["nextDue"])
        src = self.db.execute("select * from sources where name='a'").fetchone()
        watch.record_failure(self.db, src, reason, lambda: offline)
        return self.state()

    def test_disconnected_for_hours_and_fast_retry(self):
        self.db.execute("update sources set interval=60")
        for reason in ["network", "unknown", "timeout"] * 4:
            self.wall += 3600
            s = self.fail(reason, offline=True)
            self.assertEqual((s["status"], s["reason"], s["healthy"]), ("retrying", "offline", 100))
            self.assertLessEqual(s["nextRetry"] - s["lastAttempt"], 60)
        # Reconnection must not inherit evidence against the source from sleep.
        self.assertEqual(self.fail("unknown")["status"], "retrying")
        for _ in range(5):
            self.assertEqual(self.fail("network")["status"], "retrying")
        self.assertEqual(self.fail("unknown")["status"], "retrying")
        self.assertEqual(self.fail("unknown")["status"], "error")
        self.assertEqual(self.fail("auth", offline=True)["error"], "auth")

    def test_persistent_endpoint_timeouts_with_live_network(self):
        for i in range(4):
            self.db.execute("insert or replace into metrics values('network_read',?)", (self.wall+1,))
            s = self.fail("timeout")
        self.assertEqual(s["status"], "error")
        self.assertEqual(s["error"], "timeout")
        for _ in range(10):
            s = self.fail("upstream")
            self.assertLessEqual(s["nextRetry"] - self.wall, 900)

    def test_opaque_adapters_on_wifi_without_uplink(self):
        self.add_source("other")
        self.add_source("local")
        self.db.commit()
        calls = []
        def disconnected(cmd, request):
            if cmd == ["local"]:
                return {"cursor": 42, "events": []}  # local cache is available
            calls.append(cmd[0])
            raise RuntimeError("PRIVATE")
        for _ in range(6):
            self.poll(disconnected)
            self.assertEqual(self.state()["status"], "retrying")
            self.assertEqual(self.state("other")["status"], "retrying")
            self.wall = self.state()["nextRetry"]
        self.assertEqual(len(calls), 12)
        # Internet restored. The opaque source alone continues to fail.
        def reconnected(cmd, request):
            if cmd == ["other"]:
                return {"cursor": 42, "events": [], "remoteRead": True}
            return disconnected(cmd, request)
        for _ in range(4):
            self.db.execute("update metrics set value=? where name='lifecycle_checked'", (self.wall,))
            self.poll(reconnected)
            self.wall = self.state()["nextRetry"]
        self.assertEqual(self.state("other")["status"], "ok")
        self.assertEqual(self.state()["status"], "error")

    def test_slow_sources_do_not_starve_older_work(self):
        for name in "bcd":
            self.add_source(name)
        visits = []
        def stall(cmd, request):
            visits.append(cmd[0])
            self.elapsed += 60
            self.wall += 60
            raise TimeoutError
        self.poll(stall)
        self.assertEqual(len(visits), 2)
        self.wall += 60
        self.poll(stall)
        self.assertCountEqual(visits, "abcd")

    def test_unclassified_exit_redacts_and_retries_and_bad_page_is_critical(self):
        script = "import sys; print('PRIVATE'); sys.exit('PRIVATE 401 Unauthorized')"
        self.db.execute("update sources set argv=?", (json.dumps([sys.executable, "-c", script]),))
        watch.tick(self.db)
        self.assertEqual(self.state()["reason"], "unknown")
        self.assertNotIn("PRIVATE", str(self.state()))
        self.wall = self.state()["nextRetry"]
        self.db.execute("update sources set argv=?", (json.dumps([sys.executable, "-c", "print('null')"]),))
        watch.tick(self.db)
        self.assertEqual(self.state()["error"], "schema")
        for reason, command in [("executable", ["/no/such/executable"]),
                                ("config", [sys.executable, "-c", "import sys; sys.exit('bb-signal-error config')"])]:
            self.wall = self.state()["nextRetry"]
            self.db.execute("update sources set argv=?", (json.dumps(command),))
            watch.tick(self.db)
            self.assertEqual(self.state()["error"], reason)

    def test_http_and_timeout_adapter_protocol(self):
        for exc, reason in [(HTTPError("private", i, "", {}, None), r)
                            for i, r in [(401,"auth"),(404,"config"),(429,"rate_limit"),(503,"upstream")]] + [
                (URLError(TimeoutError("private")), "timeout"),
                (subprocess.TimeoutExpired(["private"], 40), "timeout")]:
            with self.subTest(reason=reason), self.assertRaises(SystemExit) as caught:
                with recovery.adapter_errors():
                    raise exc
            diagnostic = str(caught.exception)
            self.assertEqual(recovery.process_reason(["adapter"], 1, diagnostic), reason)
            self.assertNotIn("private", diagnostic)
            if isinstance(exc, HTTPError):
                exc.close()
        self.assertEqual(recovery.process_reason(["gog"], 4, "private"), "auth")
        self.assertEqual(recovery.process_reason(["gog"], 7, "private"), "rate_limit")

    def test_ambiguous_bb_ack_is_not_sent_a_second_time(self):
        self.db.execute("update subs set tier='immediate',exact=1")
        self.db.commit()
        with patch.object(watch, "call", return_value={
            "cursor": 42, "events": [{"id": "a", "time": self.wall, "text": "test"}]
        }):
            watch.snapshot(self.db, self.db.execute("select * from sources").fetchone(), self.wall)
        with patch.object(watch, "call", return_value=[{"id": "thr_test"}]), patch.object(
            watch.subprocess, "run", side_effect=subprocess.TimeoutExpired(["bb"], 30)
        ) as send:
            with self.assertRaises(subprocess.TimeoutExpired):
                watch.deliver(self.db, self.wall)
            watch.deliver(self.db, self.wall + 3600)
            send.assert_called_once()
        self.assertEqual(self.db.execute("select state from jobs").fetchone()[0], "sending")
        self.assertEqual(self.db.execute("select count(*) from wake_receipts").fetchone()[0], 1)

    def test_local_reachability(self):
        with patch.object(sys, "platform", "darwin"), patch.object(recovery.subprocess, "run") as scutil:
            scutil.return_value = subprocess.CompletedProcess([], 0, "Not Reachable\n", "")
            self.assertTrue(recovery.mac_offline())
            self.assertEqual(scutil.call_count, 2)
            scutil.return_value = subprocess.CompletedProcess([], 0, "Reachable\n", "")
            self.assertFalse(recovery.mac_offline())

    def test_upgrade_v3_retries_without_touching_healthy_cadence_or_cursor(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(watch, "STATE", Path(temp)):
            with sqlite3.connect(Path(temp) / "events.sqlite") as db:
                db.executescript("""pragma user_version=3;
                    create table sources(name text,argv text,interval integer,cursor text,due integer,
                      healthy integer,error text,failures integer,owner text,explicit_only integer);
                    create table sub_versions(sub integer,revision integer,at integer,scope text,sources text,
                      tier text,exact integer);
                    insert into sources values('a','[]',14400,'41',64000,40000,'PRIVATE',1,'bb',1);
                    insert into sources values('b','[]',14400,'42',64001,49601,null,0,'bb',1);""")
            db.close()
            db = watch.connect()
            self.addCleanup(db.close)
            self.assertEqual(tuple(db.execute("select cursor,due,error,healthy from sources where name='a'").fetchone()),
                             ("41", self.wall, None, 40000))
            self.assertEqual(tuple(db.execute("select nextRetry,lastAttempt,status from source_status where name='a'").fetchone()),
                             (self.wall, None, "retrying"))
            self.assertEqual(tuple(db.execute("select cursor,due,healthy from sources where name='b'").fetchone()),
                             ("42", 64001, 49601))
            db.execute("update sources set due=60000 where name='a'")
            db.commit()
            restarted = watch.connect()
            self.addCleanup(restarted.close)
            self.assertEqual(restarted.execute("select due from sources where name='a'").fetchone()[0], 60000)


if __name__ == "__main__":
    unittest.main()
