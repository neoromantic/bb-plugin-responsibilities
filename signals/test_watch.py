from contextlib import closing, redirect_stderr, redirect_stdout
from io import StringIO
import json
import os
import shutil
import subprocess
import sqlite3
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
from pathlib import Path

os.environ["MGR_HOME"] = "/nonexistent/signals-test"
import adapter  # noqa: E402
import watch  # noqa: E402


class Update(unittest.TestCase):
    def test_a_bundled_adapter_keeps_its_source_across_a_plugin_update(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        page = tmp / "page.html"
        page.write_text("<p>first</p>")
        bb = tmp / "bb"
        bb.write_text("#!/bin/sh\necho '[{\"id\": \"thr_reader\"}]'\n")
        bb.chmod(0o755)
        env = {**os.environ, "MGR_HOME": str(tmp / "home"), "BB_CLI": str(bb)}
        env.pop("JEV_CLI", None)
        installs = []
        for name in ("one", "two"):
            installs.append(tmp / name / "signals")
            shutil.copytree(Path(watch.__file__).parent, installs[-1],
                            ignore=shutil.ignore_patterns("__pycache__"))

        def run(install, *args):
            return subprocess.run([sys.executable, "-B", str(install / "watch.py"), *args], env=env,
                                  capture_output=True, text=True, check=True).stdout

        register = ("source", "site", "web.py", page.as_uri())
        run(installs[0], *register)
        run(installs[0], "add", "page", "--scope", "page", "--source", "site", "--exact", "--tier", "pull",
            "--thread", "thr_reader")
        run(installs[0], "tick")
        shutil.rmtree(installs[0].parent)
        page.write_text("<p>second</p>")
        run(installs[1], *register)
        with closing(sqlite3.connect(tmp / "home/state/signals/events.sqlite")) as db, db:
            db.execute("update sources set due=0")
        run(installs[1], "tick")
        status = json.loads(run(installs[1], "status"))["sources"][0]
        self.assertEqual((status["name"], status["status"]), ("site", "ok"))
        signals = json.loads(run(installs[1], "read", "--thread", "thr_reader"))
        self.assertEqual([(s["name"], s["revision"]) for s in signals], [("page", 1)])
        self.assertIn("second", signals[0]["brief"])


class Routing(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        for key, value in (("STATE", Path(self.home.name)), ("HOME", Path(self.home.name))):
            self.enterContext(patch.object(watch, key, value))
        self.enterContext(patch.dict(os.environ, {"JEV_CLI": "/bin/false"}))
        self.db = watch.connect()
        self.addCleanup(self.db.close)
        self.db.execute(
            """insert into sources(name,argv,interval) values('site','["site"]',60)"""
        )
        self.db.commit()
        self.src = self.db.execute("select * from sources").fetchone()
        self.page = {
            "cursor": 17,
            "events": [{"id": "a", "text": "new item", "time": 100}],
        }

    def subscribe(self, thread, tier, exact=0):
        self.db.execute(
            "insert into subs(thread,name,scope,sources,tier,exact,since) values(?,'topic','topic','[]',?,?,50)",
            (thread, tier, exact),
        )

        self.db.commit()

    def ingest(self):
        with patch.object(watch, "call", return_value=self.page):
            watch.snapshot(self.db, self.src, 100)

    def test_repeat_and_fanout(self):
        self.subscribe("thr_a", "pull")
        self.subscribe("thr_b", "digest", 1)
        self.ingest()
        self.ingest()
        with patch.object(
            watch, "ask_jev", return_value={"q0": {"noul": 0.59}}
        ) as jev:
            self.assertTrue(watch.classify(self.db, 100))
            self.assertFalse(watch.classify(self.db, 100))
            self.assertEqual(jev.call_count, 1)
        with patch.object(watch, "call", side_effect=AssertionError):
            watch.deliver(self.db, 101)
        self.assertEqual(watch.queue_rows(self.db, "thr_a"), [])
        self.assertEqual(watch.queue_rows(self.db, "thr_b")[0]["state"], "ready")

    def test_bad_page_rolls_back(self):
        self.page["events"].append({"id": 33})
        with self.assertRaises(ValueError):
            self.ingest()
        self.assertEqual(
            self.db.execute("select cursor from sources").fetchone()[0], "null"
        )
        self.assertEqual(
            self.db.execute("select count(*) from events").fetchone()[0], 0
        )

    def test_no_model_in_silence(self):
        self.subscribe("thr_a", "digest")
        self.page["events"] = []
        self.ingest()
        (Path(self.home.name) / "registry.json").write_text("unreadable")
        with (
            patch.object(watch, "call", side_effect=AssertionError),
            patch.object(watch, "ask_jev", side_effect=AssertionError),
        ):
            self.assertFalse(watch.classify(self.db, 100))
            watch.deliver(self.db, 2000)

    def test_gog_pages_keep_upper_bound_and_read_the_cases_file(self):
        cases = Path(self.home.name) / "cases.json"
        cases.write_text(json.dumps({"account": [{"case": "Bank", "threads": [], "sent": True,
                                                  "new_trash": False, "contacts": ["bank.example"], "terms": []}]}))
        with patch.object(
            adapter,
            "cli",
            side_effect=[{"messages": [], "nextPageToken": "two"}, {"messages": []}],
        ) as gog:
            first = adapter.gmail("account", {"since": 100}, 200, 64, str(cases))
            last = adapter.gmail("account", first["cursor"], 300, 64, str(cases))
        self.assertEqual(last["cursor"], {"since": 200})
        self.assertIn("before:200", str(gog.call_args))
        self.assertIn("--include-recipients", gog.call_args.args)

    def test_digest_sends_once_and_pull_does_not_wake(self):
        self.subscribe("thr_a", "digest", 1)
        self.subscribe("thr_b", "pull", 1)
        quote = '"Первая строка"\n' + "я" * 1700 + " — конец"
        self.page["events"][0]["text"] = quote
        self.ingest()

        def dispatch(args, **kw):
            self.assertEqual(args[:3], [watch.BB, "signals", "dispatch"])
            self.assertEqual(len(args), 4)
            self.assertNotIn("input", kw)
            with closing(watch.connect()) as peer:
                self.assertEqual(watch.redeem(peer, args[3]), {
                    "thread": "thr_a", "signals": [{
                        "ids": [1], "source": "site", "ref": "a", "quote": quote,
                        "time": watch.span([100]), "interests": ["topic"],
                    }],
                })
                with self.assertRaises(ValueError):
                    watch.redeem(peer, args[3])
            return subprocess.CompletedProcess(args, 0, '{"ok":true,"senderThreadId":"thr_signals","originPluginId":"responsibilities","delivery":"queued","queuedMessage":{"id":"q1"}}')

        with (
            patch.object(watch, "call", return_value=[{"id": "thr_a"}]),
            patch.object(watch.subprocess, "run", side_effect=dispatch) as send,
        ):
            watch.deliver(self.db, 2001)
            watch.deliver(self.db, 4000)
        self.assertEqual(send.call_count, 1)
        row = watch.read_signals(self.db, "thr_a", [1])[0]
        self.assertEqual((row["state"], row["brief"]), ("delivered", quote))
        self.assertEqual(watch.report(self.db, "thr_a")[0]["waiting"], 1)
        self.assertEqual(watch.read_signals(self.db, "thr_other", [1]), [])
        self.assertEqual(watch.queue_rows(self.db, "thr_b")[0]["state"], "ready")
        receipt = self.db.execute("select receipt from bb_wake_receipts").fetchone()[0]
        self.assertEqual(json.loads(receipt), {"delivery": "queued", "queuedMessage": {"id": "q1"},
                        "senderThreadId": "thr_signals", "originPluginId": "responsibilities"})

    def test_rejected_dispatch(self):
        self.subscribe("thr_a", "immediate", 1)
        self.ingest()
        with patch.object(watch, "call", return_value=[{"id": "thr_a"}]):
            nope = subprocess.CompletedProcess([], 0, '{"ok":false,"dispatched":false}')
            with patch.object(watch.subprocess, "run", return_value=nope), self.assertRaises(RuntimeError):
                watch.deliver(self.db, 200)
            self.assertEqual(watch.queue_rows(self.db, "thr_a")[0]["state"], "ready")

            def setup_failed(args, **kw):
                watch.redeem(self.db, args[3])
                return subprocess.CompletedProcess(args, 1, '{"ok":false,"dispatched":false,"redeemed":true}')

            with patch.object(watch.subprocess, "run", side_effect=setup_failed), self.assertRaises(RuntimeError):
                watch.deliver(self.db, 201)
            self.assertEqual(watch.queue_rows(self.db, "thr_a")[0]["state"], "ready")

            def lost_reply(args, **kw):
                watch.redeem(self.db, args[3])
                raise subprocess.TimeoutExpired(cmd="bb", timeout=30)

            with patch.object(watch.subprocess, "run", side_effect=lost_reply) as send:
                with self.assertRaises(subprocess.TimeoutExpired):
                    watch.deliver(self.db, 201)
                watch.deliver(self.db, 4000)
                self.assertEqual(send.call_count, 1)
            self.assertEqual(watch.queue_rows(self.db, "thr_a")[0]["state"], "sending")
            self.assertEqual(self.db.execute("select count(*) from bb_wake_receipts").fetchone()[0], 0)

    def test_late_receipt_preserves_ack_and_expired_ticket_fails_closed(self):
        self.subscribe("thr_a", "immediate", 1)
        self.ingest()

        def dispatch(args, **kw):
            with patch.object(watch, "now", return_value=watch.now()+61):
                with self.assertRaises(ValueError):
                    watch.redeem(self.db, args[3])
            watch.redeem(self.db, args[3])
            with patch.object(watch.sys, "argv", ["watch", "ack", "1", "--thread", "thr_a"]):
                watch.main()
            return subprocess.CompletedProcess(args, 0, '{"ok":true,"senderThreadId":"thr_signals","originPluginId":"responsibilities","delivery":"sent","messageSequence":82}')

        # deliver_thread is the inner operation; allow the ack to win before the send result.
        with patch.object(watch.subprocess, "run", side_effect=dispatch):
            watch.deliver_thread(self.db, 200, "thr_a", (110,-1600,-1600))
        self.assertEqual(watch.read_signals(self.db, "thr_a", []), [])
        with (
            patch.object(watch.sys, "argv", ["watch", "read", "1", "--thread", "thr_a"]),
            redirect_stdout(StringIO()) as out,
        ):
            watch.main()
        row = json.loads(out.getvalue())[0]
        self.assertEqual((row["brief"], row["state"]), ("new item", "read"))

    def test_long_mail_template_keeps_visible_itinerary(self):
        html = (
            "<html><style>"
            + ".loader{}" * 8000
            + "</style><body>Parcel to <b>Lisbon</b></body></html>"
        )
        self.assertEqual(adapter.mail_excerpt(html), "Parcel to Lisbon")

    def test_revision_and_pending(self):
        from types import SimpleNamespace

        cfg = SimpleNamespace(
            action="add",
            thread="thr_a",
            name="storage",
            scope="rent",
            source=["site"],
            all_sources=False,
            tier="pull",
            exact=None,
            include_outgoing=None,
            if_revision=None,
            object=None,
            all_objects=False,
        )
        with self.db:
            watch.save_subscription(self.db, cfg)
        self.page["events"][0]["time"] = watch.now()
        self.ingest()
        with self.db:
            self.db.execute("update jobs set state='ready'")
        cfg.action = "update"
        cfg.if_revision = 1
        cfg.scope = "short term rent"
        cfg.tier = None
        cfg.source = None
        with self.db:
            watch.save_subscription(self.db, cfg)
        row = self.db.execute("select * from subs").fetchone()
        self.assertEqual(
            (row["revision"], row["tier"], row["sources"]), (2, "pull", '["site"]')
        )
        self.assertEqual(self.db.execute("select state from jobs").fetchone()[0], "new")
        with self.assertRaises(ValueError), self.db:
            watch.save_subscription(self.db, cfg)
        cfg.if_revision = 2
        with self.db:
            watch.save_subscription(self.db, cfg)
        self.assertEqual(
            self.db.execute("select count(*) from sub_versions").fetchone()[0], 2
        )

    def test_concurrent_revision_discards_old_answer(self):
        self.subscribe("thr_a", "pull")
        self.ingest()

        def reconfigure(*args):
            with self.db:
                self.db.execute("update subs set revision=revision+1,scope='different'")
            return {"q0": {"noul": 1}}

        with patch.object(watch, "ask_jev", side_effect=reconfigure):
            watch.classify(self.db, 200)
        self.assertEqual(self.db.execute("select state from jobs").fetchone()[0], "new")

    def test_one_chat_arrives_as_one_signal_with_its_title_once(self):
        self.subscribe("thr_a", "immediate", 1)
        self.page["events"] = [
            {"id": "c/1", "object": "c", "text": "Чат дома\nВ 10 отключат воду", "time": 100},
            {"id": "c/2", "object": "c", "text": "Чат дома\n[photo]", "time": 160},
            {"id": "d/1", "object": "d", "text": "Другой чат\nпривет", "time": 130},
        ]
        self.ingest()
        claims = []

        def dispatch(args, **kw):
            claims.append(watch.redeem(self.db, args[3]))
            return subprocess.CompletedProcess(args, 0, '{"ok":true,"senderThreadId":"thr_signals",'
                                               '"originPluginId":"responsibilities","delivery":"sent","messageSequence":5}')

        with patch.object(watch, "call", return_value=[{"id": "thr_a"}]), \
                patch.object(watch.subprocess, "run", side_effect=dispatch):
            watch.deliver(self.db, 200)
        [claim] = claims
        house, other = claim["signals"]
        self.assertEqual((house["ids"], house["ref"]), ([1, 2], "c/1 c/2"))
        self.assertEqual(house["quote"], "Чат дома\n— В 10 отключат воду\n— [photo]")
        self.assertEqual(house["time"], watch.span([100, 160]))
        self.assertEqual((other["ids"], other["quote"]), ([3], "Другой чат\nпривет"))

    def test_an_item_is_judged_with_what_its_chat_said_before(self):
        self.subscribe("thr_a", "pull")
        self.page["events"] = [{"id": "c/1", "object": "c", "text": "Чат дома\nКто дома утром?", "time": 100},
                               {"id": "d/1", "object": "d", "text": "Другой чат\nпривет", "time": 100}]
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 0}, "q1": {"noul": 0}}):
            watch.classify(self.db, 100)
        self.page = {"cursor": 18, "events": [
            {"id": "c/2", "object": "c", "text": "Чат дома\nВ 10 отключат воду", "time": 150},
            {"id": "c/3", "object": "c", "text": "Чат дома\n[photo]", "time": 151}]}
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 0.6}, "q1": {"noul": 0.59}}) as jev:
            watch.classify(self.db, 200)
        questions, state = jev.call_args.args
        self.assertEqual(state, {"conversations": {"c0": {
            "source": "site", "earlier": ["Чат дома\nКто дома утром?"],
            "messages": {"3": "Чат дома\nВ 10 отключат воду", "4": "Чат дома\n[photo]"}}}})
        self.assertIn("message 4 in `conversations.c0.messages`", questions["q1"]["instructions"]["question"])
        self.assertEqual([tuple(r) for r in self.db.execute("select event,state from jobs order by event")],
                         [(1, "miss"), (2, "miss"), (3, "ready"), (4, "miss")])

    def drop_outgoing_columns(self):
        for table in ("subs", "sub_versions", "archived_sub_versions"):
            self.db.execute(f"alter table {table} drop column outgoing_since")

    def test_the_uncertain_queue_is_judged_again_for_a_day_and_closed_beyond(self):
        self.subscribe("thr_a", "pull")
        day = watch.now()
        with self.db:
            self.db.executemany("insert into events(id,source,native,ts,brief,ref) values(?,?,?,?,?,?)",
                                [(1, "tg", "42/7", day - 3600, "new", "42/7"),
                                 (2, "linear", "c9/t", day - 90000, "old", "https://issue/1")])
            self.db.executemany("insert into jobs(event,sub,state,changed) values(?,1,'review',1)", [(1,), (2,)])
            self.drop_outgoing_columns()
            for undo in ("drop index event_object", "alter table events drop column object",
                         "alter table events drop column own", "alter table subs drop column objects",
                         "alter table sub_versions drop column objects", "drop table reviews",
                         "alter table jobs drop column score", "drop table verdicts", "drop table expirations"):
                self.db.execute(undo)
            self.db.execute("pragma user_version=5")
        with closing(watch.connect()) as db:
            self.assertEqual([tuple(r) for r in db.execute(
                "select e.object,j.state from events e join jobs j on j.event=e.id order by e.id")],
                [("42", "new"), ("https://issue/1", "miss")])

    def test_an_interest_limited_to_objects_is_never_asked_about_others(self):
        self.command("add", "chat", "--scope", "Chat", "--object", "42", thread="thr_chat")
        self.command("add", "repo", "--scope", "Issues", "--source", "site", "--source", "files:reports",
                     "--object", "acme/tool/*", thread="thr_repo")
        self.subscribe("thr_any", "pull")
        self.page["events"] = [
            {"id": "42/1", "object": "42", "text": "Чат дома\nвода", "time": 100},
            {"id": "420/1", "object": "420", "text": "Другой чат\nвода", "time": 100},
            {"id": "n1", "object": "acme/tool/7", "text": "acme/tool · PR · fix", "time": 100},
            {"id": "n2", "object": "acme/toolbox/7", "text": "acme/toolbox · PR · fix", "time": 100},
        ]
        self.ingest()
        jobs = [tuple(r) for r in self.db.execute(
            "select s.thread,e.native from jobs j join subs s on s.id=j.sub join events e on e.id=j.event order by 1,2")]
        self.assertEqual(jobs, [("thr_any", "42/1"), ("thr_any", "420/1"), ("thr_any", "n1"), ("thr_any", "n2"),
                                ("thr_chat", "42/1"), ("thr_repo", "n1")])

    def test_narrowing_an_interest_to_an_object_drops_what_waits_from_others(self):
        from types import SimpleNamespace
        self.subscribe("thr_a", "pull", 1)
        with self.db:
            self.db.execute("""update subs set sources='["site"]'""")
        self.page["events"] = [{"id": "42/1", "object": "42", "text": "a", "time": 100},
                               {"id": "43/1", "object": "43", "text": "b", "time": 100}]
        self.ingest()
        cfg = SimpleNamespace(action="update", thread="thr_a", name="topic", scope=None, source=None, all_sources=False,
                              tier=None, exact=None, include_outgoing=None, if_revision=None, object=["42"], all_objects=False)
        with self.db:
            watch.save_subscription(self.db, cfg)
        self.assertEqual([tuple(r) for r in self.db.execute(
            "select e.object,j.state from jobs j join events e on e.id=j.event order by 1")],
            [("42", "ready"), ("43", "retired")])
        self.assertEqual(self.db.execute("select objects from sub_versions order by revision desc").fetchone()[0], '["42"]')

    def test_the_owners_own_message_is_context_by_default(self):
        self.subscribe("thr_a", "pull")
        self.page["events"] = [
            {"id": "c/1", "object": "c", "text": "Анна\nКогда приедешь?", "time": 100, "context": True},
            {"id": "c/2", "object": "c", "text": "Анна\nВ пятницу", "time": 101},
        ]
        self.ingest()
        self.assertEqual([tuple(r) for r in self.db.execute("select event from jobs")], [(2,)])
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 1}}) as jev:
            watch.classify(self.db, 200)
        self.assertEqual(jev.call_args.args[1]["conversations"]["c0"], {
            "source": "site", "earlier": ["The owner's own message: Анна\nКогда приедешь?"],
            "messages": {"2": "Анна\nВ пятницу"}})

    def command(self, *args, thread="thr_reader", at=80):
        with (patch.dict(os.environ, {"BB_THREAD_ID": thread}), patch.object(sys, "argv", ["watch.py", *args]),
              patch.object(watch, "now", return_value=at), redirect_stdout(StringIO()) as out):
            watch.main()
        if out.getvalue():
            return json.loads(out.getvalue())

    def test_file_only_interests_reject_objects_without_changing_history_or_pending_jobs(self):
        self.command("add", "news", "--scope", "News", "--source", "site", "--object", "a", "--exact")
        self.command("add", "notes", "--scope", "Notes", "--source", "vault")
        self.ingest()
        self.assertEqual(len(self.command("read")), 1)
        before = list(self.db.iterdump())
        for args in (
            ("add", "new", "--scope", "Notes", "--source", "vault", "--object", "a.md"),
            ("add", "new", "--scope", "Notes", "--source", "files:reports", "--object", "drafts/*"),
            ("add", "new", "--scope", "Notes\nPaths: [[a.md]]", "--source", "files:*", "--object", "a.md"),
            ("add", "news", "--scope", "Notes", "--source", "vault", "--source", "files:*", "--object", "a"),
            ("update", "news", "--source", "files:reports", "--if-revision", "1"),
            ("update", "notes", "--object", "a.md", "--if-revision", "1"),
        ):
            with self.subTest(args=args):
                with redirect_stderr(StringIO()) as error, self.assertRaises(SystemExit) as refused:
                    self.command(*args)
                self.assertEqual(refused.exception.code, 2)
                for hint in ("--object", "Paths: [[folder/file.md]]", "--scope", "--all-objects"):
                    self.assertIn(hint, error.getvalue().splitlines()[-1])
                self.assertEqual(list(self.db.iterdump()), before)

    def test_one_update_replaces_a_legacy_file_object_with_paths_before_classification(self):
        self.command("add", "notes", "--scope", "Notes", "--source", "vault", "--tier", "immediate", "--exact")
        with self.db:
            for table in ("subs", "sub_versions"):
                self.db.execute(f"""update {table} set objects='["folder/file.md"]'""")
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
            self.command("update", "notes", "--tier", "pull")
        scope = "Notes\nPaths: [[folder/file.md]]"
        self.command("update", "notes", "--if-revision", "1", "--all-objects", "--scope", scope)
        self.assertEqual([(v["revision"], v["objects"], v["scope"]) for v in self.command("history", "notes")],
                         [(2, "[]", scope), (1, '["folder/file.md"]', "Notes")])
        with self.db:
            self.db.execute("""insert into sources(name,argv,interval) values('vault','["files","vault"]',60)""")
        self.src = self.db.execute("select * from sources where name='vault'").fetchone()
        batch = {"time": 100, "text": "Notes", "detail": {"folder": "folder", "changes": {"created": 2},
                                                          "gaps": [], "jev": "path"}}
        wanted = {"path": "folder/file.md", "change": "created"}
        other = {"path": "folder/other.md", "change": "created"}
        self.page["events"] = [{**batch, "id": "other", "items": [other, {**other, "path": "folder/more.md"}]},
                               {**batch, "id": "both", "items": [other, wanted]}]
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 1}}) as judge:
            self.assertTrue(watch.classify(self.db, 101))
        conversation, = judge.call_args.args[1]["conversations"].values()
        text, = conversation["messages"].values()
        self.assertIn(wanted["path"], text)
        self.assertNotIn(other["path"], text)
        row, = self.command("read")
        self.assertEqual((row["native"], row["tier"]), ("both", "pull"))

    def test_one_interest_can_judge_a_private_send_and_wake_once_without_a_reply(self):
        self.command("source", "direct", "adapter.py", "tg", "1")
        self.src = self.db.execute("select * from sources where name='direct'").fetchone()
        for thread in ("thr_reader", "thr_other"):
            self.command("add", "plans", "--scope", "Plans", "--source", "direct", "--object", "42", thread=thread, at=50)
        own = {"id": "42/1", "object": "42", "text": "Chat\nOld", "time": 70, "context": True, "privateOutgoing": True}
        self.page["events"] = [own]
        self.ingest()
        self.command("update", "plans", "--include-outgoing", "--if-revision", "1")
        self.command("update", "plans", "--include-outgoing", at=90)
        self.assertEqual([(v["revision"], v["outgoing_since"]) for v in self.command("history", "plans")],
                         [(2, 80), (1, None)])
        self.page["events"] = [
            own, {**own, "id": "42/2", "time": 80},  # Late arrival at the activation boundary.
            {**own, "id": "420/1", "object": "420", "time": 85},
            {**own, "id": "42/3", "text": "Chat\nMeeting", "time": 86},
        ]
        self.ingest()
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 0.6}}) as jev:
            self.assertTrue(watch.classify(self.db, 100))
            self.assertFalse(watch.classify(self.db, 101))
        questions, state = jev.call_args.args
        self.assertEqual(list(questions), ["q0"])
        chat = state["conversations"]["c0"]
        self.assertEqual(list(chat["messages"].values()), ["The owner's own message: Chat\nMeeting"])
        self.assertEqual(chat["earlier"], ["The owner's own message: Chat\nOld"] * 2)
        self.assertEqual(self.command("read", thread="thr_other"), [])
        row, = self.command("read")
        self.assertEqual((row["native"], row["tier"], row["outgoing"]), ("42/3", "digest", True))

        def dispatch(args, **kw):
            with closing(watch.connect()) as peer:
                claim = watch.redeem(peer, args[3])
            self.assertEqual(claim["thread"], "thr_reader")
            signal, = claim["signals"]
            self.assertEqual((signal["ids"], signal["outgoing"], signal["quote"]),
                             ([row["id"]], [row["id"]], "Chat\n[Исходящее] Meeting"))
            return subprocess.CompletedProcess(args, 0, json.dumps({
                "ok": True, "senderThreadId": "thr_signals", "originPluginId": "responsibilities",
                "delivery": "queued", "queuedMessage": {"id": "q1"}}))

        with (patch.object(watch, "call", return_value=[{"id": "thr_reader"}]),
              patch.object(watch.subprocess, "run", side_effect=dispatch) as send):
            watch.deliver(self.db, 1899)
            send.assert_not_called()
            watch.deliver(self.db, 1900)
            with closing(watch.connect()) as reopened:
                watch.deliver(reopened, 3800)
            send.assert_called_once()

    def test_outgoing_requires_a_single_direct_telegram_target_and_a_semantic_interest(self):
        self.command("source", "direct", "adapter.py", "tg", "1")
        self.command("source", "tg:other", "adapter.py", "wa", "store")
        self.command("source", "quiet", "adapter.py", "tg", "1", "42")
        self.command("add", "plans", "--scope", "Plans", "--source", "direct", "--object", "42")
        for args in (["--all-sources"], ["--source", "unknown"], ["--source", "tg:other"], ["--source", "quiet"],
                     ["--source", "direct", "--source", "site"], ["--exact"], ["--object", "42*"],
                     ["--object", "42", "--object", "43"], ["--object", "-42"], ["--all-objects"]):
            with self.subTest(args=args), redirect_stderr(StringIO()) as error, self.assertRaises(SystemExit):
                self.command("update", "plans", "--include-outgoing", *args)
            self.assertIn("--include-outgoing requires", error.getvalue())
        self.command("update", "plans", "--include-outgoing", "--if-revision", "1")
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
            self.command("update", "plans", "--object", "43")
        self.command("update", "plans", "--object", "43", "--include-outgoing", at=120)
        self.assertEqual(self.command("list")[0]["outgoing_since"], 120)

    def test_disabling_outgoing_stops_pending_sends_and_album_revisions_but_keeps_incoming(self):
        self.command("source", "direct", "adapter.py", "tg", "1")
        self.src = self.db.execute("select * from sources where name='direct'").fetchone()
        self.command("add", "plans", "--scope", "Plans", "--source", "direct", "--object", "42", "--include-outgoing")
        album = {"id": "42/album/1", "object": "42", "text": "Chat\nPhotos", "time": 90,
                 "replace": True, "context": True, "privateOutgoing": True}
        self.page["events"] = [album, {**album, "id": "42/2", "replace": False},
                               {"id": "42/3", "object": "42", "text": "Chat\nIncoming", "time": 94}]
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 0.59}, "q1": {"noul": 0.9},
                                                         "q2": {"noul": 0.9}}):
            watch.classify(self.db, 100)
        self.assertEqual([r["native"] for r in self.command("read")], ["42/2", "42/3"])
        self.page["events"] = [{**album, "id": "42/album/4"}]
        self.ingest()
        self.page["events"][0].pop("privateOutgoing")  # A late part identifies an automated send.
        self.ingest()
        self.assertFalse(watch.classify(self.db, 110))
        self.command("update", "plans", "--no-include-outgoing", at=120)
        self.assertEqual([r["native"] for r in self.command("read")], ["42/3"])
        self.page["events"] = [{**album, "text": "Chat\nCaption"}]
        self.ingest()
        self.command("update", "plans", "--include-outgoing", at=150)
        self.page["events"][0]["text"] = "Chat\nLater"
        self.ingest()
        self.assertFalse(watch.classify(self.db, 160))
        self.assertEqual(self.db.execute("select brief from events where id=1").fetchone()[0], "Chat\nLater")

    def test_a_thread_says_what_was_noise_and_reads_it_in_its_report(self):
        self.subscribe("thr_a", "pull", 1)
        with self.db:
            self.db.execute("""update subs set sources='["site"]'""")
        self.page["events"] = [{"id": f"c/{n}", "object": "c", "text": f"Чат\nтекст {n}", "time": 100} for n in (1, 2, 3)]
        self.ingest()
        with self.db:
            self.db.execute("update jobs set changed=?", (watch.now(),))
        said = StringIO()
        for action, ids in (("ack", ["1"]), ("noise", ["2"]), ("noise", ["1"])):
            with patch.object(sys, "argv", ["watch", action, "--thread", "thr_a", *ids]), redirect_stdout(said):
                watch.main()
        # Marking noise answers with the way to tune the interest at once.
        self.assertIn("Отмечено шумом у подписки topic: 2.", said.getvalue())
        self.assertIn('bb signals update topic --if-revision 1 --scope', said.getvalue())
        self.assertEqual([tuple(r) for r in self.db.execute("select event,kind,score from verdicts order by event")],
                         [(1, "noise", None), (2, "noise", None)])
        [row] = watch.report(self.db, "thr_a")
        self.assertEqual({k: row[k] for k in ("judged", "matched", "acked", "noise", "waiting")},
                         {"judged": 3, "matched": 3, "acked": 0, "noise": 2, "waiting": 1})
        self.assertEqual(row["topObjects"], [{"source": "site", "object": "c", "matched": 3, "title": "Чат"}])
        self.assertEqual([e["id"] for e in row["noiseExamples"]], [2, 1])

    def test_the_weekly_review_goes_once_a_week_with_numbers_and_no_source_text(self):
        self.subscribe("thr_a", "digest")
        self.page["events"] = [{"id": f"{n}/1", "object": str(n if n > 2 else 1), "text": f"Секрет {n}\nтекст", "time": 100}
                               for n in range(12)]
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={f"q{n}": {"noul": int(n < 3)} for n in range(12)}):
            watch.classify(self.db, watch.now())
        sent = []

        def dispatch(args, **kw):
            sent.append(watch.redeem(self.db, args[3]))
            return subprocess.CompletedProcess(args, 0, '{"ok":true,"senderThreadId":"thr_signals",'
                                               '"originPluginId":"responsibilities","delivery":"sent","messageSequence":5}')

        monday = watch.week_slot(watch.now())
        with patch.object(watch, "call", return_value=[{"id": "thr_a"}]), \
                patch.object(watch.subprocess, "run", side_effect=dispatch):
            watch.review(self.db, monday - 60)
            self.assertEqual(sent, [])
            watch.review(self.db, monday + 60)
            watch.review(self.db, monday + 120)
            watch.review(self.db, monday + watch.WEEK - 60)
        [claim] = sent
        self.assertEqual(claim["thread"], "thr_a")
        self.assertIn("topic · раз в 30 минут · общие источники\n  проверено 12 (объектов: 10), "
                      "совпало 3 (объектов: 1), сейчас ждут 3", claim["review"])
        self.assertIn("все совпадения из 1 объектов при 10 проверенных: 1\n  ограничивай интерес таким объектом, "
                      "только если это постоянное место вроде чата", claim["review"])
        self.assertNotIn("--object 1", claim["review"])
        self.assertNotIn("Секрет", claim["review"])
        self.assertEqual(time.localtime(monday)[3:5] + (time.localtime(monday).tm_wday,), (10, 0, 0))

    def test_the_review_shows_where_matches_came_from_and_never_offers_a_seen_item_as_the_limit(self):
        def review(*objects):
            return watch.review_text([{
                "name": "topic", "tier": "digest", "sources": ["site"], "objects": [], "exact": 0, "bar": watch.MATCH,
                "judged": 52, "matched": 4, "acked": 4, "noise": 0, "waiting": 0, "expired": 0,
                "judgedObjects": 36, "matchedObjects": len(objects),
                "topObjects": [{"source": "site", "object": o, "matched": 2} for o in objects]}])

        link, item, chat = "https://example.org/acme/tool/pull/12#comment-1", "acme/tool/12", "-1001"
        limited = lambda *limits: {"objects": json.dumps(limits)}
        # An item of a repository: what was seen is shown, the offered limit is the repository, so a new PR arrives.
        text = review(item)
        self.assertIn(f"все совпадения из 1 объектов при 36 проверенных: {item}", text)
        self.assertIn("ограничь интерес им: --object 'acme/tool/*'", text)
        self.assertNotIn(f"--object {item}", text)
        self.assertTrue(watch.within(limited("acme/tool/*"), "acme/tool/13"))
        # A link stored by an earlier adapter is only shown: as a limit it would take nothing that comes now.
        text = review(link)
        self.assertIn(f"проверенных: {link}", text)
        self.assertNotIn(f"--object {link}", text)
        self.assertNotIn("--object '", text)
        self.assertFalse(watch.within(limited(link), "acme/tool/12"))
        # A chat keeps its useful summary; whether it is a lasting place is left to the thread that knows.
        text = review(chat)
        self.assertIn(f"все совпадения из 1 объектов при 36 проверенных: {chat}", text)
        self.assertIn("только если это постоянное место вроде чата", text)
        self.assertNotIn(f"--object {chat}", text)
        self.assertEqual([watch.container_of(o) for o in (chat, "JUP-12", item, link)], [None, None, "'acme/tool/*'", None])

    def test_upgrade_counts_beyond_one_page_without_guessing_past_closure_times(self):
        self.subscribe("thr_a", "pull", 1)
        self.page["events"] = [{"id": str(i), "text": "item", "time": 100} for i in range(61)]
        self.ingest()
        with self.db:
            self.db.execute("""insert into subs(thread,name,scope,sources,tier,exact,since)
                               values('thr_a','older','topic','[]','pull',1,50)""")
            self.db.execute("insert into jobs(event,sub,state,changed) values(1,2,'expired',100)")
            self.drop_outgoing_columns()
            self.db.execute("drop table expirations")
            self.db.execute("pragma user_version=8")
        with closing(watch.connect()) as db:
            self.assertIsNone(db.execute("select outgoing_since from subs").fetchone()[0])
            self.assertEqual(len(watch.read_signals(db, "thr_a", [])), 60)
            self.assertEqual([(row["name"], row["waiting"], row["expired"]) for row in watch.report(db, "thr_a")],
                             [("older", 0, 0), ("topic", 61, 0)])

    def test_reports_keep_the_whole_queue_and_count_closures_once_after_event_cleanup(self):
        self.subscribe("thr_a", "pull")
        self.subscribe("thr_b", "digest")
        at = watch.now()
        with self.db:
            self.db.execute("update sources set due=?", (at + 1,))
            self.db.execute("insert into metrics values('lifecycle_checked',?)", (at,))
            for event, source, age, subs in (
                (1, "site", watch.UNREAD + 1, [1]),
                (2, "site", watch.UNREAD + 1, [1, 2]),
                (3, "vault", watch.UNREAD + 1, [2]),
                (4, "site", watch.UNREAD, [1]),
                (5, "site", watch.WEEK + 1, [1]),
                (6, "site", watch.WEEK, [1]),
            ):
                self.db.execute("""insert into events(id,source,native,ts,brief,ref,object)
                                   values(?,?,?,?,'private','ref',?)""", (event, source, event, at - age, event))
                self.db.executemany("insert into jobs(event,sub,state,changed) values(?,?,'ready',?)",
                                    [(event, sub, at - age) for sub in subs])

        def report(*args):
            with patch.object(sys, "argv", ["watch", "report", *args]), redirect_stdout(StringIO()) as out:
                watch.main()
            return json.loads(out.getvalue())

        with patch.object(watch, "now", return_value=at):
            for _ in range(2):
                watch.collect(self.db, at, time.monotonic(), time.monotonic() + 20)
            [mine] = report("--thread", "thr_a")
            all_threads = report("--all")
        self.assertEqual([tuple(r) for r in self.db.execute("select event,sub,state from jobs order by 1,2")],
                         [(2, 1, "expired"), (2, 2, "ready"), (4, 1, "ready"), (5, 1, "ready"), (6, 1, "ready")])
        self.assertEqual([r[0] for r in self.db.execute("select id from events order by id")], [2, 4, 5, 6])
        [a], [b] = (all_threads["threads"][thread] for thread in ("thr_a", "thr_b"))
        fields = ("waiting", "expired", "judged", "matched", "judgedObjects", "matchedObjects")
        for row in (mine, a):
            self.assertEqual(tuple(row[k] for k in fields), (3, 2, 1, 1, 1, 1))
            self.assertEqual([top["object"] for top in row["topObjects"]], ["6"])
        self.assertEqual(tuple(b[k] for k in fields), (1, 1, 0, 0, 0, 0))
        self.assertEqual(all_threads["jobs"], {"ready": 4, "expired": 3})
        self.assertNotIn("private", json.dumps(all_threads))
        self.assertIn("сейчас ждут 3, за неделю закрыто непрочитанными 2", watch.review_text([a]))
        self.assertIsNone(watch.review_text([b]))
        with patch.object(watch, "now", return_value=at + watch.WEEK):
            [row] = report("--thread", "thr_a")
            self.assertEqual(tuple(row[k] for k in fields), (3, 2, 0, 0, 0, 0))
        later = at + watch.WEEK + 1
        with patch.object(watch, "now", return_value=later):
            self.assertEqual(report("--thread", "thr_a")[0]["expired"], 0)
        watch.suspend_thread(self.db, "thr_a")
        self.subscribe("thr_a", "pull")
        self.assertEqual(report("--thread", "thr_a")[0]["expired"], 0)
        self.assertEqual(report("--thread", "thr_b")[0]["expired"], 1)
        with self.db:
            self.db.execute("update metrics set value=? where name='lifecycle_checked'", (later,))
            self.db.execute("update sources set due=?", (later + 1,))
        with patch.object(watch, "now", return_value=later):
            watch.collect(self.db, later, time.monotonic(), time.monotonic() + 20)
        self.assertEqual(self.db.execute("select count(*) from expirations").fetchone()[0], 0)

    def test_a_wrapped_command_reaches_the_built_in_adapter_of_this_install(self):
        wrapped = {"argv": json.dumps(["/bin/zsh", "-c", 'exec "$@"', "x", "python3", "-B",
                                       "project_sources/linear.py", "JUP"])}
        self.assertEqual(watch.adapter(wrapped)[6], str(watch.HERE / "project_sources/linear.py"))
        self.assertEqual(watch.adapter({"argv": '["adapter.py","tg","1"]'})[1:],
                         ["-B", str(watch.HERE / "adapter.py"), "tg", "1"])

    def test_delivery_and_review_reach_a_hidden_thread_past_200_waiting_recipients(self):
        threads = [f"thr_{n:03}" for n in range(201)]
        for thread in threads:
            self.subscribe(thread, "immediate", 1)
        self.ingest()
        with self.db:
            self.db.execute("update jobs set changed=?+sub", (watch.now() - len(threads),))
            self.db.execute("insert into reviews select thread,0 from subs")
        batches, sent = [], []

        def lookup(args, **kw):
            self.assertIn("--include-hidden", args)
            ids = [args[i + 1] for i, flag in enumerate(args) if flag == "--thread"]
            batches.append(ids)
            return [{"id": t, "hasPendingInteraction": t != threads[-1]} for t in ids]

        def dispatch(args, **kw):
            sent.append(watch.redeem(self.db, args[3]))
            return subprocess.CompletedProcess(args, 0, '{"ok":true,"senderThreadId":"thr_signals",'
                                               '"originPluginId":"responsibilities","delivery":"sent","messageSequence":5}')

        with patch.object(watch, "call", side_effect=lookup), patch.object(watch.subprocess, "run", side_effect=dispatch):
            watch.deliver(self.db, watch.now())
            watch.review(self.db, watch.now())
        self.assertEqual(batches, [threads[:200], threads[200:]] * 2)
        self.assertEqual([s["thread"] for s in sent], [threads[-1]] * 2)
        self.assertIn("signals", sent[0])
        self.assertIn("review", sent[1])

    def test_a_missing_recipient_loses_subscriptions_only_on_confirmed_archive_or_deletion(self):
        threads = {"thr_old": {"archivedAt": 1}, "thr_gone": {"deletedAt": 1}, "thr_live": {}}
        for thread in threads:
            self.subscribe(thread, "immediate", 1)
        self.ingest()

        def lookup(args, **kw):
            return [] if args[2] == "list" else {"thread": threads[args[3]]}

        with patch.object(watch, "call", side_effect=lookup):
            watch.deliver(self.db, 2000)
        self.assertEqual([row[0] for row in self.db.execute("select thread from subs")], ["thr_live"])
        self.assertEqual(watch.queue_rows(self.db, "thr_live")[0]["state"], "ready")

    def test_a_sleeping_owner_waits_without_bb_calls(self):
        registry = Path(self.home.name) / "registry.json"
        registry.write_text(json.dumps({"managers": [{"key": "home", "level": "спит", "threadId": "thr_a"}]}))
        self.subscribe("thr_a", "immediate", 1)
        self.ingest()
        with patch.object(watch, "call", side_effect=AssertionError):
            watch.deliver(self.db, 2000)
        self.assertEqual(watch.queue_rows(self.db, "thr_a")[0]["state"], "ready")
        registry.write_text(json.dumps({"managers": [{"key": "home", "level": "сам", "threadId": "thr_a"}]}))
        with (
            patch.object(watch, "call", return_value=[{"id": "thr_a"}]),
            patch.object(watch, "deliver_thread") as sent,
        ):
            watch.deliver(self.db, 2001)
        self.assertEqual(sent.call_args.args[2], "thr_a")

    def test_a_later_version_is_asked_again_only_where_it_missed_and_never_wakes_twice(self):
        for thread in ("thr_missed", "thr_got", "thr_two"):
            self.subscribe(thread, "immediate")
        with self.db:
            self.db.execute(
                "insert into subs(thread,name,scope,sources,tier,exact,since) values('thr_two','second','s','[]','immediate',0,50)")
        album = {"id": "c/album/7", "object": "c", "text": "Flats\n[album: 2 photos]", "time": 100, "replace": True}
        self.page["events"] = [album]
        self.ingest()
        with self.db:
            self.db.execute("update jobs set state='miss'")
            self.db.execute("""update jobs set state='delivered' where sub in
                               (select id from subs where thread='thr_got' or name='second')""")
            self.db.executemany("insert into wake_receipts values(?,1)", [("thr_got",), ("thr_two",)])
        states = lambda: [tuple(r) for r in self.db.execute(
            "select s.thread,s.name,j.state from jobs j join subs s on s.id=j.sub order by s.id")]
        self.ingest()
        self.assertEqual({state for _, _, state in states()}, {"miss", "delivered"})
        self.page = {"cursor": 18, "events": [{**album, "text": "Flats\nBy the pier\n[album: 2 photos]", "ref": "c/5"}]}
        self.ingest()
        self.assertEqual(states(), [("thr_missed", "topic", "new"), ("thr_got", "topic", "delivered"),
                                    ("thr_two", "topic", "miss"), ("thr_two", "second", "delivered")])
        self.assertEqual(tuple(self.db.execute("select brief,ref from events").fetchone()),
                         ("Flats\nBy the pier\n[album: 2 photos]", "c/5"))
        self.assertEqual(self.db.execute("select count(*) from wake_receipts").fetchone()[0], 2)
        with self.db:
            self.db.execute("update jobs set state='miss' where state='new'")
        self.ingest()
        self.assertEqual(states()[0], ("thr_missed", "topic", "miss"))
        # An item without the mark stays as it first came.
        self.page = {"cursor": 19, "events": [{"id": "c/album/7", "object": "c", "text": "other", "time": 100}]}
        self.ingest()
        self.assertEqual(self.db.execute("select brief from events").fetchone()[0], "Flats\nBy the pier\n[album: 2 photos]")

    def test_a_threads_verdicts_raise_the_bar_of_its_interest_only_when_that_separates(self):
        self.subscribe("thr_a", "pull")
        sub = self.db.execute("select id from subs").fetchone()[0]

        def verdicts(noise, acked):
            with self.db:
                self.db.execute("delete from verdicts")
                self.db.executemany("insert into verdicts values(?,?,?,?,?)",
                                    [(sub, n, kind, score, watch.now())
                                     for n, (kind, score) in enumerate([("noise", s) for s in noise] + [("ack", s) for s in acked])])

        wanted = [0.9, 0.95, 0.88, 0.92, 0.91, 0.97, 0.9, 0.93, 0.89, 0.96]
        verdicts([0.62, 0.64, 0.66, 0.7], wanted)
        self.assertEqual(watch.bar(self.db, sub), watch.MATCH)  # four marks are not yet a pattern
        verdicts([0.62, 0.64, 0.66, 0.7, 0.71], wanted[:9])
        self.assertEqual(watch.bar(self.db, sub), watch.MATCH)  # nine acked items do not yet show what is wanted
        verdicts([0.62, 0.64, 0.66, 0.7, 0.71], wanted)
        self.assertEqual(watch.bar(self.db, sub), 0.75)
        verdicts([0.62, 0.64, 0.66, 0.7, 0.96], wanted)
        self.assertEqual(watch.bar(self.db, sub), 0.75)  # one loud miss in five is tolerated
        verdicts([0.95, 0.96, 0.97, 0.94, 0.93], wanted)
        self.assertEqual(watch.bar(self.db, sub), watch.MATCH)  # noise scored as high as the wanted: no bar helps
        verdicts([0.62, 0.64, 0.66, 0.7, 0.71], [0.61, 0.6, *wanted[2:]])
        self.assertEqual(watch.bar(self.db, sub), watch.MATCH)  # a higher bar would lose two of ten wanted
        verdicts([0.62, 0.64, 0.66, 0.7, 0.71], wanted)
        self.page["events"] = [{"id": "a", "text": "x", "time": 100}, {"id": "b", "text": "y", "time": 100}]
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 0.7}, "q1": {"noul": 0.8}}):
            watch.classify(self.db, 200)
        self.assertEqual([tuple(r) for r in self.db.execute("select event,state,score from jobs order by event")],
                         [(1, "miss", 0.7), (2, "ready", 0.8)])
        self.assertEqual(watch.report(self.db, "thr_a")[0]["bar"], 0.75)
        with patch.object(sys, "argv", ["watch", "ack", "--thread", "thr_a", "2"]):
            watch.main()
        self.assertEqual(tuple(self.db.execute("select kind,score from verdicts where event=2").fetchone()), ("ack", 0.8))

    def test_a_late_caption_in_another_script_is_kept_whole_and_asked_once(self):
        thai = "Flats\nบ้านให้เช่า เกาะพะงัน 2 ห้องนอน 25,000 บาท/เดือน\n[album: 3 photos]"
        self.subscribe("thr_a", "immediate")
        album = {"id": "c/album/7", "object": "c", "text": "Flats\n[album: 2 photos]", "time": 100, "replace": True}
        self.page["events"] = [album]
        self.ingest()
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 0.05}}):
            watch.classify(self.db, 200)
        self.page = {"cursor": 18, "events": [{**album, "text": thai}]}
        self.ingest()
        self.ingest()
        self.assertEqual(tuple(self.db.execute("select e.brief,j.state from events e join jobs j on j.event=e.id").fetchone()),
                         (thai, "new"))
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 0.9}}) as jev:
            watch.classify(self.db, 300)
            self.assertFalse(watch.classify(self.db, 300))
        self.assertEqual(jev.call_args.args[1]["conversations"]["c0"]["messages"], {"1": thai})
        self.assertEqual(self.db.execute("select state from jobs").fetchone()[0], "ready")

    def test_addressed_source_skips_general_listener(self):
        self.subscribe("thr_general", "pull")
        self.subscribe("thr_target", "pull")
        with self.db:
            self.db.execute("update sources set explicit_only=1 where name='site'")
            self.db.execute(
                """update subs set sources='["site"]' where thread='thr_target'"""
            )
        self.ingest()
        self.assertEqual(
            list(
                map(
                    tuple,
                    self.db.execute(
                        "select s.thread from jobs j join subs s on s.id=j.sub"
                    ),
                )
            ),
            [("thr_target",)],
        )
