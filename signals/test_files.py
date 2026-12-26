"""Files sources: explicit pull routing, one batch per operation, evidence per interest, recorder replay."""

from contextlib import closing, redirect_stderr
import fcntl
import hashlib
from io import StringIO
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

os.environ["MGR_HOME"] = "/nonexistent/signals-test"
import watch  # noqa: E402
import files as folders  # noqa: E402

DROPPED, HISTORY_DONE = 0x03, 0x10
CREATED, REMOVED, RENAMED, MODIFIED = 0x100, 0x200, 0x800, 0x1000
FILE, DIR = 0x10000, 0x20000
FAKE_JEV = """import json, os, sys
request = json.load(sys.stdin)
with open(os.environ["JEV_LOG"], "a") as log:
    log.write(json.dumps(request, ensure_ascii=False) + "\\n")
answers = {}
for q, spec in request["questions"].items():
    asked = spec["instructions"]["question"].split()
    text = request["state"]["conversations"][asked[4].split(".")[1]]["messages"][asked[2]].casefold()
    words = [w for w in spec["instructions"]["interest"].casefold().split() if len(w) > 4]
    answers[q] = {"noul": int(any(w in text for w in words))}
print(json.dumps({"answers": answers}))
"""


class Home(unittest.TestCase):
    """A private data folder; every path the code touches lives in it."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        state = self.home / "state/signals"
        state.mkdir(parents=True)
        for module in (watch, folders):
            self.enterContext(patch.object(module, "HOME", self.home))
            self.enterContext(patch.object(module, "STATE", state))
        self.enterContext(patch.dict(os.environ, {"MGR_HOME": str(self.home), "JEV_CLI": "/bin/false"}))
        self.db = watch.connect()
        self.addCleanup(self.db.close)

    def folder(self, source, **settings):
        root = self.home / "watched" / source.replace(":", "-")
        root.mkdir(parents=True, exist_ok=True)
        return {"source": source, "name": source, "root": str(root), "enabled": True, **settings}

    def configure(self, *instances):
        (self.home / "state/signals/files.json").write_text(json.dumps({"instances": list(instances)}))

    def source(self, name):
        self.db.execute(
            "insert into sources(name,argv,interval,explicit_only) values(?,?,60,1)",
            (name, json.dumps(["files", name])),
        )
        self.db.commit()
        return self.db.execute("select * from sources where name=?", (name,)).fetchone()

    def sub(self, thread, name, sources, scope="склад", tier="pull", exact=0):
        sub = self.db.execute(
            """insert into subs(thread,name,tier,sources,since,scope,exact)
               values(?,?,?,?,0,?,?) returning id""",
            (thread, name, tier, json.dumps(sources), scope, exact),
        ).fetchone()[0]
        self.db.commit()
        return sub

    def jobs(self):
        return sorted(
            tuple(r) for r in self.db.execute(
                "select s.thread,e.source,j.state from jobs j join subs s on s.id=j.sub join events e on e.id=j.event"
            )
        )


def event(native, ref, items, jev="path", folder=""):
    return {"id": native, "time": 100, "text": f"{ref}\nпакет", "ref": ref, "items": items,
            "detail": {"folder": folder, "changes": {"created": len(items)}, "count": len(items),
                       "gaps": [], "jev": jev}}


class Routing(Home):
    def test_paths_mask_and_forced_pull_before_model(self):
        src = self.source("vault")
        self.sub("thr_general", "general", [], tier="immediate")
        self.sub("thr_case", "case", ["vault"], "Отчёт о поставке\nPaths: [[Склад.md]]", "immediate", 1)
        self.sub("thr_legacy", "legacy", ["vault"], "Поставки\nПути Vault: [[Журнал.md]]", "digest", 1)
        page = {"cursor": 2, "events": [
            event(n, n, [{"path": n, "change": "modified", "text": "текст"}]) for n in ("Склад.md", "Иное.md")
        ]}
        with patch.object(watch, "call", return_value=page) as reader:
            watch.snapshot(self.db, src, 100)
        self.assertEqual(reader.call_args.args[1]["paths"], ["Журнал.md", "Склад.md"])
        self.assertEqual(reader.call_args.args[0][-2:], ["page", "vault"])
        self.assertEqual(self.jobs(), [("thr_case", "vault", "new")])
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 1}}):
            watch.classify(self.db, 101)
        with patch.object(watch, "call", side_effect=AssertionError):
            watch.deliver(self.db, 3000)
        [row] = watch.queue_rows(self.db, "thr_case")
        self.assertEqual((row["state"], row["tier"]), ("ready", "pull"))
        self.assertEqual(watch.queue_rows(self.db, "thr_general"), [])

    def test_folders_reach_only_explicit_interests(self):
        sources = {name: self.source(name) for name in ("vault", "files:reports", "files:photos")}
        self.sub("thr_any", "any", [])
        self.sub("thr_reports", "reports", ["files:reports"])
        self.sub("thr_all", "all", ["files:*"])
        self.sub("thr_photos", "photos", ["files:photos"])
        for name, src in sources.items():
            page = {"cursor": 1, "events": [event("1", "a.md", [{"path": "a.md", "change": "created"}])]}
            with patch.object(watch, "call", return_value=page):
                watch.snapshot(self.db, src, 100)
        self.assertEqual(self.jobs(), [
            ("thr_all", "files:photos", "new"), ("thr_all", "files:reports", "new"),
            ("thr_photos", "files:photos", "new"), ("thr_reports", "files:reports", "new"),
        ])
        args = type("Args", (), dict(action="update", thread="thr_all", name="all", scope=None, source=["files:*", "mail"],
                                     all_sources=False, tier=None, exact=None, include_outgoing=None, if_revision=None,
                                     object=None, all_objects=False))
        with self.db:
            watch.save_subscription(self.db, args)
        self.assertNotIn("retired", {state for thread, _, state in self.jobs() if thread == "thr_all"})

    def test_evidence_keeps_matches_first_and_samples_only_when_the_rest_will_not_fit(self):
        items = [{"path": f"batch/{n:02}.md"} for n in range(12)]
        items[3]["path"] = "batch/invoice.md"
        for size, order, omitted in (
            (2, [0, 1], 0),
            (5, [3, 0, 1, 2, 4], 0),
            (12, [3, 0, 1, 4, 5, 7, 8, 10], 4),
        ):
            with self.subTest(size=size):
                picked, rest = watch.evidence(items[:size], "Invoice", False)
                self.assertEqual(picked, [items[n] for n in order])
                self.assertEqual(rest, omitted)

    def test_batch_evidence_is_chosen_per_interest_before_the_cap(self):
        src = self.source("files:reports")
        a = self.sub("thr_a", "invoices", ["files:reports"], "Счета от поставщика Квазар")
        b = self.sub("thr_b", "lease", ["files:reports"], "Договор аренды склада")
        items = [{"path": f"tree/batch/{n:04}.txt", "change": "created"} for n in range(1000)]
        items.insert(900, {"path": "tree/z/квазар-счёт-917.pdf", "change": "created"})
        items.insert(950, {"path": "tree/z/договор-аренды.pdf", "change": "created"})
        page = {"cursor": 1, "events": [event("1", "tree", items), event("2", "tree", items[:2])]}
        with patch.object(watch, "call", return_value=page):
            watch.snapshot(self.db, src, 100)
        requests = []

        def jev(questions, state):
            requests.append({k: t for c in state["conversations"].values() for k, t in c["messages"].items()})
            return {q: {"noul": 1} for q in questions}

        with patch.object(watch, "ask_jev", side_effect=jev):
            self.assertTrue(watch.classify(self.db, 200))
            self.assertFalse(watch.classify(self.db, 200))
        [texts] = requests
        first, second = texts[f"1.{a}"], texts[f"1.{b}"]
        self.assertIn("квазар-счёт-917.pdf", first)
        self.assertNotIn("договор", first)
        self.assertIn("договор-аренды.pdf", second)
        self.assertNotIn("квазар", second)
        self.assertLessEqual(max(len(first), len(second)), watch.MODEL_TEXT)
        self.assertEqual(self.db.execute("select value from metrics where name='jev_calls'").fetchone()[0], 1)
        mine, small = watch.read_signals(self.db, "thr_a", [])
        for item in items[:2]:
            self.assertEqual(texts[f"2.{a}"].count(item["path"]), 1)
            self.assertEqual(small["brief"].count(item["path"]), 1)
        self.assertIn("квазар-счёт-917.pdf", mine["brief"])
        self.assertNotIn("договор", mine["brief"])
        self.assertIn("Ещё файлов: 994", mine["brief"])

    def test_folder_context_setting_holds_to_the_model_request(self):
        src = self.source("files:reports")
        self.sub("thr_a", "notes", ["files:reports"], "Склад")
        item = {"path": "склад/опись.md", "change": "modified", "text": "Опись склада обновлена"}
        page = {"cursor": 3, "events": [event(m, "склад/опись.md", [item], m, "склад") for m in ("none", "path", "excerpt")]}
        with patch.object(watch, "call", return_value=page):
            watch.snapshot(self.db, src, 100)
        with patch.object(watch, "ask_jev", return_value={f"q{i}": {"noul": 0}
                                                          for i in range(3)}) as jev:
            watch.classify(self.db, 200)
        texts = [t for c in jev.call_args.args[1]["conversations"].values() for t in c["messages"].values()]
        self.assertTrue(all(t.startswith("Папка: склад\n") for t in texts))
        self.assertNotIn("опись.md", texts[0])
        self.assertIn("опись.md", texts[1])
        self.assertNotIn("обновлена", texts[1])
        self.assertIn("Опись склада обновлена", texts[2])

    def test_excerpts_reach_the_model_closest_first_within_its_cap(self):
        src = self.source("files:notes")
        self.sub("thr_a", "invoice", ["files:notes"], "Счёт от поставщика Квазар")
        filler = ("Заметка о погоде и прогулках в парке. " * 12)[:380]
        items = [{"path": f"inbox/{n:02}.md", "change": "created", "text": "Текущий фрагмент заметки. " + filler}
                 for n in range(11)]
        items.append({"path": "inbox/11.md", "change": "created",
                      "text": "Текущий фрагмент заметки. Пришёл счёт от Квазар на 917 евро. " + filler[:320]})
        page = {"cursor": 1, "events": [event("1", "inbox", items, "excerpt", "inbox")]}
        with patch.object(watch, "call", return_value=page):
            watch.snapshot(self.db, src, 100)
        with patch.object(watch, "ask_jev", return_value={"q0": {"noul": 1}}) as jev:
            watch.classify(self.db, 200)
        [text] = [t for c in jev.call_args.args[1]["conversations"].values() for t in c["messages"].values()]
        self.assertLessEqual(len(text), watch.MODEL_TEXT)
        self.assertIn("Пришёл счёт от Квазар на 917 евро", text)
        self.assertEqual([line for line in text.splitlines() if line.startswith("создан: ")][0], "создан: inbox/11.md")
        self.assertEqual(sum(line.startswith("создан: inbox/") for line in text.splitlines()), watch.EVIDENCE)
        self.assertTrue(text.endswith("\nЕщё файлов: 4"))

    def test_a_folder_batch_of_one_file_names_it_once(self):
        src = self.source("vault")
        self.sub("thr_a", "notes", ["vault"], "Счёт Квазар")
        new = {"path": "Склад/Квазар.md", "change": "created", "text": "Текущий фрагмент заметки. Счёт Квазар"}
        edit = {"path": "Опись.md", "change": "modified", "text": "Область правки в текущем тексте. Счёт Квазар"}
        page = {"cursor": 1, "events": [event("1", "Склад", [new], "excerpt", "Склад"),
                                        event("2", "Опись.md", [edit], "excerpt")]}
        page["events"][1]["text"] = "Опись.md\nОбласть правки в текущем тексте. Счёт Квазар"
        with patch.object(watch, "call", return_value=page):
            watch.snapshot(self.db, src, 100)
        with patch.object(watch, "ask_jev", return_value={f"q{i}": {"noul": 1}
                                                          for i in range(2)}):
            watch.classify(self.db, 200)
        folder, single = watch.read_signals(self.db, "thr_a", [])
        self.assertIn("создан: Склад/Квазар.md\nТекущий фрагмент заметки. Счёт Квазар", folder["brief"])
        self.assertEqual(single["brief"].count("Опись.md"), 1)
        self.assertEqual(single["brief"].count("Счёт Квазар"), 1)

    def test_no_jev_route_waits_without_model_calls(self):
        src = self.source("files:reports")
        self.sub("thr_a", "notes", ["files:reports"])
        with patch.object(watch, "call", return_value={"cursor": 1, "events": [
            event("1", "a.md", [{"path": "a.md", "change": "created"}])]}):
            watch.snapshot(self.db, src, 100)
        with patch.dict(os.environ, {"JEV_CLI": ""}), patch.object(watch, "ask_jev", side_effect=AssertionError):
            self.assertFalse(watch.classify(self.db, 200))
            self.assertEqual(self.status()["jev"], "jev-not-set")
        self.assertEqual(self.jobs(), [("thr_a", "files:reports", "new")])

    def test_jev_client_boundary_logs_each_call(self):
        script = self.home / "jev"
        script.write_text(f"#!{sys.executable}\n" + FAKE_JEV)
        script.chmod(0o700)
        log = self.home / "requests.jsonl"
        with patch.dict(os.environ, {"JEV_CLI": str(script), "JEV_LOG": str(log)}):
            answers = watch.ask_jev({"q0": watch.question("c0", "1", "склад")},
                                    {"conversations": {"c0": {"messages": {"1": "склад"}}}})
        self.assertEqual(answers, {"q0": {"noul": 1}})
        self.assertEqual(len(log.read_text().splitlines()), 1)
        [entry] = (self.home / "logs/jev.jsonl").read_text().splitlines()
        self.assertEqual(json.loads(entry)["answers"], {"q0": {"noul": 1}})

    def test_settings_update_folders_in_place_and_names_stay_retired(self):
        legacy = json.dumps(["/legacy/python3", "-B", "/legacy/vault.py", "page"])
        self.db.execute("""insert into sources(name,argv,interval,cursor,due,healthy,explicit_only)
                           values('vault',?,60,'17',123,100,1)""", (legacy,))
        self.db.execute("insert into archived_sources values('files:old',1,'{}')")
        self.db.execute("insert into archived_sources values('web:old',1,'{}')")
        self.db.commit()
        self.configure(self.folder("vault", types=["md"]), self.folder("files:old"),
                       self.folder("files:new", enabled=False))
        self.assertEqual(watch.sync_files(self.db), {"vault"})
        vault = self.db.execute("select * from sources where name='vault'").fetchone()
        self.assertEqual((json.loads(vault["argv"]), vault["cursor"], vault["due"], vault["healthy"]),
                         (["files", "vault"], "17", 123, 100))
        names = {r[0] for r in self.db.execute("select name from sources")}
        self.assertEqual(names, {"vault", "files:new"})
        for argv, message in ((["source", "vault", "/bin/echo"], "managed by the Files settings"),
                              (["source", "web:old", "/bin/echo"], "belonged to a removed source")):
            with patch.object(sys, "argv", ["watch", *argv]), redirect_stderr(StringIO()) as err:
                with self.assertRaises(SystemExit):
                    watch.main()
            self.assertIn(message, err.getvalue())
        with patch.object(sys, "argv", ["watch", "files-remove", "files:new"]):
            watch.main()
        self.assertEqual(watch.sync_files(self.db), {"vault"})
        self.assertEqual(self.status()["retired"], ["files:new", "files:old"])
        self.assertEqual([r[0] for r in self.db.execute("select name from sources")], ["vault"])

    def test_mixed_delivery_and_dedup(self):
        a = self.sub("thr_mix", "important", [], tier="immediate")
        b = self.sub("thr_mix", "digest", [], tier="digest")
        c = self.sub("thr_mix", "vault", ["vault"], tier="immediate")
        d = self.sub("thr_mix", "also important", [], tier="immediate")
        other = self.sub("thr_other", "other thread only", [], tier="immediate")
        for i, source in enumerate(("mail", "mail", "vault", "mail"), 1):
            self.db.execute("insert into events(id,source,native,ts,brief,ref,object) values(?,?,?,?,?,?,?)",
                            (i, source, str(i), 1, str(i), "ref", str(i)))
        self.db.executemany("insert into jobs(event,sub,state,changed) values(?,?,'ready',?)",
                            [(1, a, 1900), (1, b, 1900), (1, d, 1900), (2, b, 1900), (3, c, 1), (4, b, 1)])
        self.db.execute("insert into wake_receipts values('thr_other',1)")
        self.db.execute("insert into jobs(event,sub,state,changed) values(1,?,'sending',1900)", (other,))
        self.db.commit()
        batches = []

        def dispatch(args, **kw):
            claim = watch.redeem(self.db, args[3])
            self.assertEqual(claim["thread"], "thr_mix")
            batches.append([(s["ids"], s["interests"]) for s in claim["signals"]])
            return subprocess.CompletedProcess(args, 0, '{"ok":true,"senderThreadId":"thr_signals",'
                                               '"originPluginId":"responsibilities","delivery":"sent","messageSequence":123}')

        with (
            patch.object(watch, "call", return_value=[{"id": "thr_mix"}]),
            patch.object(watch.subprocess, "run", side_effect=dispatch),
        ):
            watch.deliver(self.db, 2000)
            sent = watch.read_signals(self.db, "thr_mix", [1])
            self.assertEqual([r["name"] for r in sent if r["state"] == "delivered"], ["important", "also important"])
            watch.deliver(self.db, 4000)
            watch.deliver(self.db, 6000)
        self.assertEqual(batches, [[([1], ["important", "also important"]), ([4], ["digest"])], [([2], ["digest"])]])
        self.assertEqual(self.db.execute("select count(*) from bb_wake_receipts").fetchone()[0], 3)

    def status(self):
        with patch.object(sys, "argv", ["watch", "status"]), patch("sys.stdout", new_callable=StringIO) as out:
            watch.main()
        return json.loads(out.getvalue())


class Pages(Home):
    """The page logic against a folder whose recorder finished history replay."""

    def setUp(self):
        super().setUp()
        self.settings = self.folder("files:reports")
        self.root = Path(self.settings["root"])
        self.reconfigure()
        self.cursor = None

    def reconfigure(self, **settings):
        self.configure({**self.settings, **settings})
        folder = folders.load()[0]
        folder.state.mkdir(parents=True, exist_ok=True)
        with closing(folders.database(folder)) as db:
            folders.prepare(db)
            with db:
                db.execute("insert or ignore into checkpoint(identity,native) values('fixture',1)")
        if not hasattr(self, "ready"):
            self.ready = (folder.state / "ready.lock").open("a")
            self.addCleanup(self.ready.close)
            fcntl.flock(self.ready, fcntl.LOCK_EX)
        self.state = folder.state

    def write(self, path, data, ago=300):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        (file.write_bytes if isinstance(data, bytes) else file.write_text)(data)
        os.utime(file, (time.time() - ago, time.time() - ago))
        return file

    def record(self, path, flags, inode=None, ago=200):
        with closing(sqlite3.connect(self.state / "spool.sqlite")) as db, db:
            db.execute("""insert into changes values(?,?,?,?) on conflict(path) do update set
                          seen=excluded.seen,flags=changes.flags|excluded.flags,inode=excluded.inode""",
                       (path, time.time() - ago, flags, inode))

    def page(self, paths=None):
        result = folders.page("files:reports", {"cursor": self.cursor, "now": 0, "limit": 64, "paths": paths})
        self.cursor = result["cursor"]
        return result["events"]

    def test_tree_copy_and_delete_are_one_batch_each(self):
        names = [f"tree/{d}/{n:03}.txt" for d in ("a", "b") for n in range(500)] + ["tree/b/zz/квазар.md"]
        for name in names:
            self.write(name, f"строка {name}")
            self.record(name, CREATED | FILE)
        for directory in ("tree", "tree/a", "tree/b", "tree/b/zz"):
            self.record(directory, CREATED | DIR)
        [copied] = self.page()
        self.assertEqual(copied["ref"], "tree")
        self.assertEqual(copied["detail"]["changes"], {"created": 1001})
        self.assertEqual((copied["detail"]["count"], len(copied["items"])), (1001, 1001))
        self.assertIn("tree/ — пакет изменений: создано 1001", copied["text"])
        self.assertEqual(self.page(), [])
        shutil.rmtree(self.root / "tree")
        for name in names + ["tree", "tree/a", "tree/b", "tree/b/zz"]:
            self.record(name, REMOVED | (FILE if "." in name else DIR))
        [deleted] = self.page()
        self.assertEqual((deleted["ref"], deleted["detail"]["changes"], deleted["detail"]["count"]),
                         ("tree", {"deleted": 1001}, 1001))

    def test_moved_folder_is_one_directory_level_event(self):
        for name in ("inbox/a.txt", "inbox/b.txt"):
            self.write(name, name)
        os.rename(self.root / "inbox", self.root / "done")
        inode = (self.root / "done").stat().st_ino
        self.record("inbox", RENAMED | DIR, inode)
        self.record("done", RENAMED | DIR, inode)
        [moved] = self.page()
        self.assertEqual((moved["ref"], moved["detail"]["changes"], moved["detail"]["count"]),
                         ("done", {"moved": None}, None))
        self.assertIn("из inbox", moved["detail"]["gaps"][0])
        shutil.move(self.root / "done", self.home / "elsewhere")
        self.record("done", RENAMED | DIR, inode)
        [away] = self.page()
        self.assertEqual((away["ref"], away["items"]), ("done", []))

    def test_separate_edits_stay_separate_and_a_crowd_is_grouped(self):
        for n in range(3):
            self.write(f"notes/{n}.txt", "x")
            self.record(f"notes/{n}.txt", MODIFIED | FILE)
        self.assertEqual([e["ref"] for e in self.page()], ["notes/0.txt", "notes/1.txt", "notes/2.txt"])
        for n in range(folders.GROUP):
            self.write(f"scans/{n}.txt", "y")
            self.record(f"scans/{n}.txt", MODIFIED | FILE)
        [crowd] = self.page()
        self.assertEqual((crowd["ref"], crowd["detail"]["count"]), ("scans", folders.GROUP))

    def test_moved_file_keeps_its_previous_path(self):
        self.write("a/plan.txt", "plan")
        self.record("a/plan.txt", CREATED | FILE)
        self.page()
        os.rename(self.root / "a/plan.txt", self.root / "plan.txt")
        inode = (self.root / "plan.txt").stat().st_ino
        self.record("a/plan.txt", RENAMED | FILE, inode)
        self.record("plan.txt", RENAMED | FILE, inode)
        [moved] = self.page()
        self.assertEqual((moved["ref"], moved["items"][0]["change"]), ("plan.txt", "moved"))
        self.assertIn("Прежний путь: a/plan.txt", moved["text"])

    def test_middle_edit_and_identical_atomic_save(self):
        lines = [f"Строка {i}. Журнал наблюдений за погодой.\n" for i in range(1200)]
        self.write("Лист 17.md", "".join(lines))
        self.record("Лист 17.md", CREATED | FILE)
        [first] = self.page()
        self.assertIn("Текущий фрагмент заметки", first["text"])
        lines.insert(600, "Склад принял поставку номер 17 и подписал акт.\n")
        self.write("Лист 17.md", "".join(lines))
        self.record("Лист 17.md", MODIFIED | FILE)
        [second] = self.page()
        self.assertIn("Область правки в текущем тексте. Склад принял поставку номер 17", second["text"])
        replacement = self.write("Лист 17.md.tmp", (self.root / "Лист 17.md").read_bytes())
        replacement.replace(self.root / "Лист 17.md")
        self.record("Лист 17.md", RENAMED | FILE)
        self.assertEqual(self.page(), [])

    def test_large_files_compare_three_windows(self):
        size = folders.FULL_NOTE + 64 * 1024
        data = bytearray(b"a" * size)
        self.write("big.md", bytes(data))
        self.record("big.md", CREATED | FILE)
        self.assertEqual(len(self.page()), 1)
        data[size // 2] = ord("b")
        self.write("big.md", bytes(data))
        self.record("big.md", MODIFIED | FILE)
        self.assertEqual(len(self.page()), 1)
        data[5000] = ord("c")
        self.write("big.md", bytes(data))
        self.record("big.md", MODIFIED | FILE)
        self.assertEqual(self.page(), [], "an edit between the windows is a documented blind spot")
        self.write("big.md", bytes(data))
        self.record("big.md", MODIFIED | FILE)
        self.assertEqual(self.page(), [])

    def test_symlinks_are_never_followed(self):
        outside = self.home / "outside"
        outside.mkdir()
        (outside / "secret.md").write_text("закрытый текст")
        (self.root / "link").symlink_to(outside)
        (self.root / "alias.md").symlink_to(outside / "secret.md")
        self.record("link/secret.md", MODIFIED | FILE)
        self.record("alias.md", MODIFIED | FILE)
        self.assertEqual(self.page(), [])

    @unittest.skipIf(os.geteuid() == 0, "root reads every file")
    def test_an_unreadable_file_does_not_hold_up_its_folder(self):
        for name in ("a.txt", "b.txt", "c.txt"):
            self.write(name, f"строка {name}")
            self.record(name, CREATED | FILE)
        (self.root / "b.txt").chmod(0)
        self.addCleanup((self.root / "b.txt").chmod, 0o600)
        self.assertEqual(sorted(e["ref"] for e in self.page()), ["a.txt", "c.txt"])
        self.assertEqual(self.page(), [])

    def test_quiet_interval_and_change_types(self):
        self.write("new.txt", "x")
        self.record("new.txt", CREATED | FILE, ago=10)
        self.assertEqual(self.page(), [])
        self.reconfigure(changes=["created"])
        self.write("old.txt", "x")
        self.record("old.txt", CREATED | FILE)
        self.record("new.txt", CREATED | FILE)
        self.assertEqual(sorted(e["ref"] for e in self.page()), ["new.txt", "old.txt"])
        self.write("old.txt", "changed")
        self.record("old.txt", MODIFIED | FILE)
        self.assertEqual(self.page(), [])

    def test_vault_skips_node_cards_and_local_rules(self):
        (self.home / "registry.json").write_text(json.dumps({"managers": [{"note": "Узлы/Склад.md"}]}))
        (self.home / "rules/files").mkdir(parents=True)
        (self.home / "rules/files/vault.json").write_text(json.dumps(
            {"skipNames": ["generated"], "skipFiles": ["agents.md"], "skipPrefixes": ["Архив/Старое"]}))
        self.configure(self.folder("vault", types=["md"]))
        folder = folders.load()[0]
        for path, wanted in (("Узлы/Склад.md", True), ("generated/x.md", False), ("AGENTS.md", False),
                             ("Архив/Старое/x.md", False), ("Архив/x.md", True), (".obsidian/x.md", False),
                             ("a.tmp.md", False), ("a.txt", False)):
            self.assertEqual(folder.wanted(tuple(path.split("/")), False), wanted, path)
        self.assertEqual(folders.node_cards(), {"Узлы/Склад.md"})

    def test_status_names_each_folder_state(self):
        missing = {**self.folder("files:gone"), "root": str(self.home / "nowhere")}
        self.configure({**self.settings}, self.folder("files:paused", enabled=False), missing)
        self.assertEqual([f["state"] for f in folders.status()["folders"]], ["watching", "off", "folder-not-found"])
        with closing(sqlite3.connect(self.state / "spool.sqlite")) as db, db:
            db.execute("update checkpoint set gap='lost'")
        self.assertEqual(folders.status()["folders"][0]["state"], "stopped")
        self.assertEqual(folders.status()["watcher"], "not-built")
        with self.assertRaisesRegex(watch.Failure, "upstream"):
            self.page()

    def test_a_lost_period_reaches_every_interest_in_the_folder_once(self):
        with closing(sqlite3.connect(self.state / "spool.sqlite")) as db, db:
            db.execute("update checkpoint set lost_from=1000,lost_to=5000,untold=1")
        info = folders.status()["folders"][0]
        self.assertEqual((info["state"], info["historyGap"]), ("watching", {"from": 1000, "to": 5000}))
        request = {"cursor": None, "now": 0, "limit": 64, "paths": ["Склад.md"]}
        page = folders.page("files:reports", request)
        [notice] = page["events"]
        self.assertEqual((notice["time"], notice["ref"], notice["items"]), (5000, "", []))
        self.assertEqual(
            notice["text"],
            "История изменений папки неполна\nmacOS потеряла часть событий. Изменения "
            f"с {folders.moment(1000)} по {folders.moment(5000)} могли остаться незамеченными. Запись продолжается.",
        )
        self.assertEqual(folders.page("files:reports", request), page)
        src = self.source("files:reports")
        self.sub("thr_case", "case", ["files:reports"], "Отчёт о поставке\nPaths: [[Склад.md]]")
        self.sub("thr_all", "all", ["files:*"], "поставки")
        self.sub("thr_notes", "notes", ["vault"])
        expected = [("thr_all", "files:reports", "ready"), ("thr_case", "files:reports", "ready")]
        with patch.object(watch, "call", return_value=page):
            watch.snapshot(self.db, src, 6000)
            watch.snapshot(self.db, src, 6001)
        self.assertEqual(self.jobs(), expected)
        with patch.object(watch, "ask_jev", side_effect=AssertionError):
            self.assertFalse(watch.classify(self.db, 6002))
        [row] = watch.read_signals(self.db, "thr_case", [])
        self.assertEqual((row["brief"], row["tier"]), (notice["text"], "pull"))
        args = type("Args", (), dict(action="update", thread="thr_case", name="case", source=None, all_sources=False,
                                     scope="Счета\nPaths: [[Счёт.md]]", tier=None, exact=None, include_outgoing=None,
                                     if_revision=None, object=None, all_objects=False))
        with self.db:
            watch.save_subscription(self.db, args)
        self.assertEqual(self.jobs(), expected)
        request["cursor"] = page["cursor"]
        self.assertFalse(folders.page("files:reports", request)["events"])


class Replay(Home):
    """Drive whole callbacks, including drops that would be unsafe to provoke on a Mac."""

    def setUp(self):
        super().setUp()
        self.configure(self.folder("vault", types=["md"]))
        self.notes = folders.load()[0]
        self.notes.state.mkdir(parents=True)
        self.journal = b"j" * 16
        self.identity = f"{self.notes.root}:{self.notes.root.stat().st_ino}:{self.journal.hex()}"
        self.spool = self.enterContext(closing(folders.database(self.notes)))
        self.spool.execute("create table checkpoint(identity text primary key, native integer, gap text)")
        self.spool.executescript(folders.SCHEMA)
        with self.spool as db:
            db.execute("alter table outbox add column items text")
            db.execute("alter table outbox add column detail text")
            db.execute("insert into checkpoint(identity,native,gap) values(?,30,?)",
                       (self.identity, "FSEvents reported incomplete history"))
            db.execute("insert into changes values('before.md',1,?,7)", (FILE | CREATED,))
            db.execute("insert into versions values('queued.md',?,null)", (hashlib.sha256(b"revision").hexdigest(),))
            db.execute("insert into outbox(ts,path,brief,items,detail) values(1,'queued.md','queued','[]','{}')")
        self.req = {"cursor": 0, "limit": 64, "paths": ["before.md", "tail.md", "queued.md", "saved.md"]}
        self.batch = json.dumps([[str(self.notes.root / p), FILE | MODIFIED, None]
                                 for p in ("before.md", "tail.md", "queued.md", "outside.md")]).encode()
        for name in self.req["paths"]:
            (self.notes.root / name).write_text("revision")

    current = 100

    def files_current_id(self):
        return self.current

    def files_journal(self, root, journal):
        if self.journal is None:
            return False
        journal[:] = self.journal
        return True

    def checkpoint(self):
        return self.spool.execute("select * from checkpoint").fetchone()

    def start(self, since=30):
        stream = self.enterContext(closing(folders.Stream(self.notes, self)))
        self.assertEqual(stream.position(), since)
        return stream

    def later(self, seconds):
        at = time.time() + seconds
        self.enterContext(patch.object(folders.time, "time", return_value=at))
        return at

    def blocked(self):
        self.assertFalse(folders.recording(self.notes))
        with self.assertRaisesRegex(watch.Failure, "upstream"):
            folders.page("vault", {**self.req, "cursor": 1})
        self.assertEqual(self.spool.execute("select id from outbox").fetchone()[0], 1)
        self.assertEqual([r[0] for r in self.spool.execute("select path from changes")], ["before.md"])

    def read(self):
        self.enterContext(patch.object(folders, "QUIET", 0))
        page = folders.page("vault", self.req)
        self.assertEqual(folders.page("vault", self.req), page)
        self.req["cursor"] = page["cursor"]
        return [(e["id"], e["ref"]) for e in page["events"]], [e for e in page["events"] if "lost" in e["detail"]]

    def gap(self):
        return folders.status()["folders"][0].get("historyGap")

    def test_saved_gap_commits_all_batches_before_ready_and_preserves_queued_work(self):
        self.assertEqual(folders.status()["folders"][0]["state"], "waiting")
        stream = self.start()
        with self.assertRaisesRegex(SystemExit, "another recorder"):
            folders.Stream(self.notes, self)
        self.assertTrue(stream.replaying)
        with self.spool as db:
            db.execute("insert into staged values('saved.md','file',?,8,1,1,0,null)", (FILE | CREATED,))
        stream.receive(36, self.batch, 0)
        stream.receive(37, self.batch, 0)
        self.blocked()
        self.assertEqual(self.checkpoint()["native"], 30)
        self.assertIn("in progress", self.checkpoint()["gap"])
        commits = []
        stream.db.set_trace_callback(lambda sql: commits.append(folders.recording(self.notes))
                                     if sql == "COMMIT" else None)
        stream.receive(0, b"[]", HISTORY_DONE)
        self.assertEqual(commits, [False])
        self.assertEqual(self.checkpoint()["native"], 37)
        self.assertIsNone(self.checkpoint()["gap"])
        self.assertEqual(folders.status()["folders"][0]["state"], "watching")
        self.assertIsNone(self.gap())
        self.assertEqual(tuple(self.spool.execute("select flags,inode from changes where path='before.md'").fetchone()),
                         (FILE | CREATED | MODIFIED, 7))
        self.assertEqual(self.read(), ([("1", "queued.md"), ("2", "saved.md"), ("3", "before.md"), ("4", "tail.md")], []))
        stream.close()
        other = self.start(37)
        self.assertFalse(other.replaying)
        other.receive(38, self.batch, HISTORY_DONE)
        self.assertEqual(folders.page("vault", self.req), {"cursor": 4, "events": [], "more": False})
        self.assertEqual(self.spool.execute("select seq from sqlite_sequence where name='outbox'").fetchone()[0], 4)

    def test_a_loss_after_a_recovered_one_gets_its_own_replay(self):
        first = self.start()
        first.receive(34, b"[]", HISTORY_DONE)
        self.assertTrue(folders.recording(self.notes))
        self.later(3600)
        with self.assertRaisesRegex(RuntimeError, "incomplete history"):
            first.receive(0, None, DROPPED)
        first.close()
        second = self.start(34)
        self.assertTrue(second.replaying)
        self.blocked()
        second.receive(41, self.batch, HISTORY_DONE)
        self.assertEqual(tuple(self.checkpoint())[:3], (self.identity, 41, None))
        self.assertTrue(folders.recording(self.notes))
        self.assertEqual(folders.status()["folders"][0]["state"], "watching")
        self.assertEqual(self.read()[0], [("1", "queued.md"), ("2", "before.md"), ("3", "tail.md")])

    def test_a_folder_stopped_by_0_17_5_replays_on_its_own(self):
        with self.spool as db:
            db.execute("alter table checkpoint add column replay_from integer")
        for reason in (" again after replay (flags 0x3)", " again during replay (flags 0x3)",
                       " (replay interrupted before commit)", " (could not commit replay)",
                       " (replay stream did not start)", " (replay refused, automatic replay already used)"):
            with self.subTest(reason=reason):
                with self.spool as db:
                    db.execute("update checkpoint set gap=?,replay_from=12", (folders.INCOMPLETE + reason,))
                self.assertEqual(folders.status()["folders"][0]["state"], "waiting")
                stream = self.start()
                self.assertTrue(stream.replaying)
                self.blocked()
                stream.close()
        with self.spool as db:
            db.execute("update checkpoint set gap=?", (folders.INCOMPLETE + reason,))
        stream = self.start()
        stream.receive(40, self.batch, HISTORY_DONE)
        self.assertTrue(folders.recording(self.notes))
        self.assertEqual((self.checkpoint()["native"], self.checkpoint()["gap"], self.gap()), (40, None, None))
        self.assertEqual(self.read(), ([("1", "queued.md"), ("2", "before.md"), ("3", "tail.md")], []))

    def resumed(self, stream, started=None):
        """The start after a replay that did not finish: the current position and everything stored before."""
        stream.close()
        at = self.later(60)
        resumed = self.start(100)
        self.assertFalse(resumed.replaying)
        self.assertEqual(tuple(self.checkpoint())[:3], (self.identity, 100, None))
        self.blocked()
        self.assertEqual([r[0] for r in self.spool.execute("select path from versions")], ["queued.md"])
        resumed.receive(0, b"[]", HISTORY_DONE)
        self.assertTrue(folders.recording(self.notes))
        self.assertEqual(self.gap(), {"from": started, "to": at})
        refs, [notice] = self.read()
        self.assertEqual(refs, [("1", "queued.md"), ("2", ""), ("3", "before.md")])
        self.assertEqual((notice["time"], notice["detail"]["lost"]), (int(at), {"from": started, "to": at}))
        self.assertIn(f"Изменения с {folders.moment(started)} по {folders.moment(at)} могли" if started else
                      f"Изменения до {folders.moment(at)} могли остаться незамеченными. Когда начался пропуск, "
                      "неизвестно.", notice["text"])
        resumed.close()
        self.later(3600)
        restarted = self.start(100)
        restarted.receive(0, b"[]", HISTORY_DONE)
        self.assertEqual(self.read(), ([], []))
        self.assertEqual(self.spool.execute("select seq from sqlite_sequence where name='outbox'").fetchone()[0], 3)

    def test_an_interrupted_replay_goes_on_from_now_with_stored_work(self):
        stream = self.start()
        stream.receive(47, self.batch, 0)
        self.resumed(stream)

    def test_a_timed_out_replay_names_the_period_since_the_last_complete_record(self):
        seen = self.later(0)
        live = self.start()
        live.receive(0, b"[]", HISTORY_DONE)
        self.later(3600)
        with self.assertRaisesRegex(RuntimeError, "incomplete history"):
            live.receive(0, None, DROPPED)
        live.close()
        stream = self.start()
        stream.receive(47, self.batch, 0)
        with patch.object(folders.os, "_exit", side_effect=SystemExit) as leave, redirect_stderr(StringIO()):
            with self.assertRaises(SystemExit):
                stream.expire()
        leave.assert_called_once_with(1)
        self.resumed(stream, seen)

    def test_a_replay_that_cannot_commit_goes_on_from_now_with_stored_work(self):
        stream = self.start()
        stream.db.executescript("""
            pragma foreign_keys=on;
            create table absent(id integer primary key);
            create table faults(id integer references absent(id) deferrable initially deferred);
            create trigger fail_commit after update of gap on checkpoint when new.gap is null
            begin insert into faults values(1); end;
        """)
        stream.receive(52, self.batch, 0)
        with self.assertRaises(sqlite3.IntegrityError):
            stream.receive(53, self.batch, HISTORY_DONE)
        self.assertFalse(folders.recording(self.notes))
        stream.close()
        self.spool.executescript("drop trigger fail_commit")
        self.resumed(stream)

    def test_a_loss_during_replay_keeps_what_came_before_and_after_it(self):
        stream = self.start()
        stream.receive(36, self.batch, 0)
        stream.receive(0, None, DROPPED)
        self.blocked()
        self.assertIn("in progress", self.checkpoint()["gap"])
        at = self.later(5)
        stream.receive(0, None, HISTORY_DONE | DROPPED)
        self.assertEqual(tuple(self.checkpoint())[:3], (self.identity, 100, None))
        self.assertTrue(folders.recording(self.notes))
        self.assertEqual(self.gap(), {"from": None, "to": at})
        refs, [notice] = self.read()
        self.assertEqual(refs, [("1", "queued.md"), ("2", ""), ("3", "before.md"), ("4", "tail.md")])
        self.assertIn("Когда начался пропуск, неизвестно.", notice["text"])

    def test_losses_in_a_row_go_on_in_place_and_share_one_notice(self):
        replayed = self.later(0)
        stream = self.start()
        stream.receive(34, b"[]", HISTORY_DONE)
        with patch.object(stream, "stop", side_effect=AssertionError):
            for _ in range(20):
                last = self.later(30)
                stream.receive(0, None, DROPPED)
                stream.receive(35, self.batch, 0)
        self.assertTrue(folders.recording(self.notes))
        self.assertEqual((self.checkpoint()["native"], self.checkpoint()["gap"]), (100, None))
        self.assertEqual(self.gap(), {"from": replayed, "to": last})
        refs, [notice] = self.read()
        self.assertEqual(refs, [("1", "queued.md"), ("2", ""), ("3", "before.md"), ("4", "tail.md")])
        self.assertIn(f"Изменения с {folders.moment(replayed)} по {folders.moment(last)} могли", notice["text"])
        with patch.object(stream, "stop", side_effect=AssertionError):
            for _ in range(20):
                again = self.later(30)
                stream.receive(0, None, DROPPED)
        # The first period went out; the next starts where the record was last known complete.
        self.assertEqual(self.gap(), {"from": last - 30, "to": again})
        self.assertEqual(self.read(), ([], []))
        self.later(3600)
        with self.assertRaisesRegex(RuntimeError, "incomplete history"):
            stream.receive(0, None, DROPPED)
        stream.close()
        replay = self.start(100)
        self.assertTrue(replay.replaying)
        replay.receive(0, b"[]", HISTORY_DONE)
        refs, [notice] = self.read()
        self.assertEqual(refs, [("5", "")])
        self.assertEqual(notice["detail"]["lost"], {"from": last - 30, "to": again})
        self.assertEqual(self.read(), ([], []))

    def test_a_period_starts_when_the_record_was_last_known_complete(self):
        started = self.later(0)
        stream = self.start()
        stream.receive(34, b"[]", HISTORY_DONE)
        self.current = 200
        self.later(10)
        stream.receive(100, self.batch, 0)
        self.later(10)
        # A recorder that fell behind handles old changes late: their callback time proves nothing.
        stream.receive(150, self.batch, 0)
        lost = self.later(10)
        stream.receive(0, None, DROPPED)
        self.assertEqual(self.gap(), {"from": started, "to": lost})
        self.assertEqual(len(self.read()[1]), 1)
        self.later(10)
        stream.receive(200, self.batch, 0)
        again = self.later(10)
        stream.receive(0, None, DROPPED)
        self.assertEqual(self.gap(), {"from": lost, "to": again})

    def test_a_period_start_is_read_before_the_position_it_belongs_to(self):
        asked = self.later(0)

        def held_up():
            # The recorder reads the ID and is held up; a change made meanwhile gets a later ID.
            self.later(90)
            return 100

        with patch.object(self, "files_current_id", held_up):
            stream = self.start()
        stream.receive(100, self.batch, 0)
        lost = self.later(15)
        stream.receive(0, None, HISTORY_DONE | DROPPED)
        self.assertEqual(self.gap(), {"from": asked, "to": lost})

    def test_a_loss_recorded_while_the_previous_one_is_published_gets_its_own_event(self):
        stream = self.start()
        stream.receive(34, b"[]", HISTORY_DONE)
        stream.receive(0, None, DROPPED)
        between = time.time()
        # The collector holds its page transaction; the recorder reads its clock, then waits to write.
        collector = self.enterContext(closing(folders.database(self.notes)))
        collector.execute("begin immediate")
        waiting = threading.Event()
        stream.db.set_trace_callback(lambda sql: waiting.set() if sql.startswith("update checkpoint") else None)
        recorder = threading.Thread(target=stream.receive, args=(0, None, DROPPED))
        recorder.start()
        self.assertTrue(waiting.wait(5))
        folders.report_loss(collector)
        collector.commit()
        recorder.join(5)
        self.assertFalse(recorder.is_alive())
        stream.db.set_trace_callback(None)
        [first] = self.read()[1]
        self.assertLess(first["detail"]["lost"]["to"], between)
        self.later(3600)
        events = self.read()[1]
        self.assertEqual(len(events), 1)
        self.assertGreater(events[0]["detail"]["lost"]["to"], between)
        self.assertEqual(self.gap(), events[0]["detail"]["lost"])

    def test_a_clock_set_back_leaves_the_start_unknown_and_the_end_in_place(self):
        started = self.later(0)
        stream = self.start()
        stream.receive(34, b"[]", HISTORY_DONE)
        first = self.later(1)
        stream.receive(0, None, DROPPED)
        self.assertEqual(self.gap(), {"from": started, "to": first})
        self.later(-11)
        stream.receive(0, None, DROPPED)
        self.assertEqual(self.gap(), {"from": None, "to": first})
        [event] = self.read()[1]
        self.assertEqual(event["detail"]["lost"], {"from": None, "to": first})
        # The next loss carries an earlier time than the published one and is still reported.
        self.later(-5)
        stream.receive(0, None, DROPPED)
        self.assertEqual(self.gap(), {"from": None, "to": first})
        self.assertEqual(self.read(), ([], []))
        self.later(3605)
        [event] = self.read()[1]
        self.assertEqual(event["detail"]["lost"], {"from": None, "to": first})

    def test_a_loss_after_the_clock_is_set_back_reaches_an_interest_that_began_later_by_that_clock(self):
        src = self.source("vault")
        sub = self.sub("thr_case", "case", ["vault"], "Заметки\nPaths: [[saved.md]]", exact=1)
        self.db.execute("update subs set since=? where id=?", (int(self.later(0)), sub))
        self.db.commit()

        def collect():
            row = self.db.execute("select * from sources where name=?", (src["name"],)).fetchone()
            with patch.object(watch, "call", lambda cmd, request: folders.page("vault", request)):
                watch.snapshot(self.db, row, watch.now())

        self.later(5)
        stream = self.start()
        stream.receive(34, b"[]", HISTORY_DONE)
        first = self.later(1)
        self.current = 110
        stream.receive(0, None, DROPPED)
        collect()
        self.assertEqual(self.jobs(), [("thr_case", "vault", "ready")])
        # The clock goes back to before the interest began; the recorder restarts after the next loss.
        self.later(-11)
        self.current = 120
        stream.receive(0, None, DROPPED)
        stream.close()
        self.start(120).receive(0, b"[]", HISTORY_DONE)
        self.later(3612)
        collect()
        collect()
        self.assertEqual(self.jobs(), [("thr_case", "vault", "ready")] * 2)
        self.assertEqual(self.gap(), {"from": None, "to": first})
        notice = watch.read_signals(self.db, "thr_case", [])[-1]["brief"]
        self.assertIn(f"Изменения до {folders.moment(first)} могли остаться незамеченными. Когда начался", notice)

    def test_a_loss_during_a_replay_is_accepted_in_place_however_long_it_runs(self):
        stream = self.start()
        stream.receive(42, self.batch, 0)
        # The clock jumped, or the replay really took that long.
        at = self.later(3601)
        with patch.object(stream, "stop", side_effect=AssertionError):
            stream.receive(0, None, HISTORY_DONE | DROPPED)
            self.assertEqual(tuple(self.checkpoint())[:3], (self.identity, 100, None))
            self.assertTrue(folders.recording(self.notes))
            self.assertEqual(self.gap(), {"from": None, "to": at})
            self.assertEqual(len(self.read()[1]), 1)
            # The hour counts from the end of that replay, so the jump buys no second one.
            stream.receive(0, None, DROPPED)
        # An hour later, as after the machine slept, the next loss gets one replay and no more.
        self.later(3600)
        with self.assertRaisesRegex(RuntimeError, "incomplete history"):
            stream.receive(0, None, DROPPED)
        stream.close()
        replay = self.start(100)
        self.assertTrue(replay.replaying)
        with patch.object(replay, "stop", side_effect=AssertionError):
            replay.receive(0, None, HISTORY_DONE | DROPPED)
            replay.receive(0, None, DROPPED)
        self.assertIsNone(self.checkpoint()["gap"])

    def test_a_loss_accepted_in_place_is_not_read_again_after_a_restart(self):
        stream = self.start()
        stream.receive(34, b"[]", HISTORY_DONE)
        self.current = 120
        stream.receive(0, None, DROPPED)
        stream.close()
        # The saved position is past the loss, so macOS has no reason to hand the same batch over again.
        self.start(120).receive(0, b"[]", HISTORY_DONE)
        self.assertEqual(len(self.read()[1]), 1)
        self.later(3600)
        self.assertEqual(self.read(), ([], []))

    def test_a_changed_root_reports_an_unreported_loss_before_starting_from_now(self):
        stream = self.start()
        stream.receive(34, b"[]", HISTORY_DONE)
        stream.receive(0, None, DROPPED)
        lost = self.gap()
        stream.close()
        moved = self.folder("vault", types=["md"])
        moved["root"] = str(self.home / "moved")
        Path(moved["root"]).mkdir()
        self.configure(moved)
        self.notes = folders.load()[0]
        self.start(100).receive(0, b"[]", HISTORY_DONE)
        info = folders.status()["folders"][0]
        self.assertEqual((info["state"], info["reason"]), ("watching", None))
        self.assertNotIn("historyGap", info)
        self.assertEqual(tuple(self.checkpoint())[:2], (f"{moved['root']}:{Path(moved['root']).stat().st_ino}:"
                                                        f"{self.journal.hex()}", 100))
        refs, events = self.read()
        self.assertEqual(refs, [("1", "queued.md"), ("2", "")])
        self.assertEqual(events[0]["detail"]["lost"], lost)

    def test_a_position_0_17_5_refused_as_unusable_stays_stopped(self):
        for reason in ("cannot identify FSEvents journal", folders.CHANGED,
                       "invalid or out-of-range FSEvents checkpoint"):
            gap = f"{folders.INCOMPLETE} (replay refused, {reason})"
            with self.subTest(reason=reason):
                with self.spool as db:
                    db.execute("update checkpoint set gap=?", (gap,))
                self.start(None).close()
                self.blocked()
                info = folders.status()["folders"][0]
                self.assertEqual((info["state"], info["reason"]), ("stopped", gap))
                self.assertEqual(self.checkpoint()["native"], 30)

    def test_only_the_same_folder_journal_and_usable_position_can_replay(self):
        for identity, since, gap, reason in [
            (self.identity.replace(str(self.notes.root), "elsewhere"), 30, folders.INCOMPLETE, "identity"),
            (f"{self.notes.root}:0:{self.journal.hex()}", 30, folders.INCOMPLETE, "identity"),
            (self.identity[:-2] + "ff", 30, folders.INCOMPLETE, "journal"),
            (self.identity, 30, "other gap", "other gap"),
            *((self.identity, n, folders.REPLAYING, "checkpoint") for n in (0, -1, 101, None, "invalid")),
        ]:
            with self.subTest(since=since, reason=reason):
                with self.spool as db:
                    db.execute("update checkpoint set identity=?,native=?,gap=?", (identity, since, gap))
                self.start(None).close()
                self.blocked()
                self.assertEqual(self.checkpoint()["native"], since)
                info = folders.status()["folders"][0]
                self.assertEqual(info["state"], "stopped")
                self.assertIn(reason, info["reason"])
                self.assertNotIn("historyGap", info)
        self.journal = None
        with self.spool as db:
            db.execute("update checkpoint set gap=?,native=30", (folders.INCOMPLETE,))
        self.start(None)
        self.assertIn("cannot identify", self.checkpoint()["gap"])

    def test_journal_change_during_replay_discards_the_tail(self):
        stream = self.start()
        stream.receive(55, self.batch, 0)
        self.journal = b"k" * 16
        with self.assertRaisesRegex(RuntimeError, "journal changed"):
            stream.receive(57, self.batch, HISTORY_DONE)
        self.assertEqual(self.checkpoint()["native"], 30)
        self.blocked()

    def test_wrap_or_root_change_is_terminal_even_with_history_done(self):
        for flag, reason in ((0x08, "wrapped"), (0x20, "changed root")):
            with self.spool as db:
                db.execute("update checkpoint set gap=null")
            stream = self.start()
            with self.assertRaisesRegex(RuntimeError, reason):
                stream.receive(0, None, HISTORY_DONE | DROPPED | flag)
            stream.close()
            self.start(None).close()
            self.blocked()
            self.assertIn(reason, self.checkpoint()["gap"])


@unittest.skipUnless(sys.platform == "darwin", "requires macOS FSEvents")
class Native(Home):
    """The real recorder process and real FSEvents, with a short quiet interval for the page."""

    def setUp(self):
        super().setUp()
        self.enterContext(patch.object(folders, "QUIET", 2))
        self.notes = self.folder("vault", types=["md"], jevContext="excerpt")
        self.reports = self.folder("files:reports", jevContext="path")
        self.configure(self.notes, self.reports)
        (self.home / "rules/files").mkdir(parents=True)
        (self.home / "rules/files/vault.json").write_text(json.dumps({"skipNames": ["generated", "bookkeeping"]}))

    def start(self):
        proc = subprocess.Popen([sys.executable, "-B", folders.__file__, "watch"], env=os.environ.copy(),
                                stdin=subprocess.PIPE)

        def stop():
            if proc.poll() is None:
                proc.kill()
                proc.wait(5)
            proc.stdin.close()

        self.addCleanup(stop)
        self.until(lambda: all(folders.recording(f) for f in folders.load()))
        return proc

    def until(self, condition, seconds=20):
        limit = time.monotonic() + seconds
        while time.monotonic() < limit:
            value = condition()
            if value:
                return value
            time.sleep(0.1)
        self.fail(f"timeout waiting for {condition}")

    def recorded(self, source):
        folder = next(f for f in folders.load() if f.source == source)
        with closing(sqlite3.connect(folder.state / "spool.sqlite")) as db:
            return dict(db.execute("select path,seen from changes"))

    def settled(self, source, req, expect=True):
        if expect:
            self.until(lambda: self.recorded(source))
        self.until(lambda: not self.recorded(source) or max(self.recorded(source).values()) < time.time() - 1)
        time.sleep(folders.QUIET + 0.3)
        return folders.page(source, req)

    def test_agent_series_and_offline_edit_across_a_saved_gap(self):
        proc = self.start()
        root = Path(self.notes["root"])
        note = root / "Сорок семь.md"
        subprocess.run([sys.executable, "-c", """import os,time
from pathlib import Path
p=Path(os.environ["NOTE"])
for i in range(5):
    q=p.with_suffix(".tmp")
    q.write_text(f"На склад поступила партия номер 47, редакция {i}.")
    q.replace(p)
    time.sleep(.15)
"""], check=True, env={**os.environ, "NOTE": str(note)})
        for path in (".git/x.md", ".obsidian/y.md", "generated/z.md", "bookkeeping/b.md", "a.tmp.md"):
            (root / path).parent.mkdir(exist_ok=True)
            (root / path).write_text("служебное")
        self.until(lambda: note.name in self.recorded("vault"))
        req = {"cursor": None, "limit": 64, "paths": None}
        self.assertFalse(folders.page("vault", req)["events"])
        proc.stdin.close()
        self.assertEqual(proc.wait(5), 0, "the recorder exits with the process that started it")
        folder = folders.load()[0]
        with closing(folders.database(folder)) as db, db:
            since = db.execute("select native from checkpoint").fetchone()[0]
            db.execute("update checkpoint set gap=?", (folders.INCOMPLETE,))
        with self.assertRaisesRegex(watch.Failure, "upstream"):
            watch.call(watch.adapter(self.source("vault")), req)
        offline = root / "Другая.md"
        offline.write_text("запись, пока процесс остановлен")
        self.start()
        self.until(lambda: offline.name in self.recorded("vault"))
        self.assertNotIn("historyGap", folders.status()["folders"][0])
        with closing(folders.database(folder)) as db:
            checkpoint = db.execute("select native,gap from checkpoint").fetchone()
            self.assertIsNone(checkpoint["gap"])
            self.assertGreater(checkpoint["native"], since)
        result = self.settled("vault", req)
        self.assertEqual({e["ref"] for e in result["events"]}, {offline.name, note.name})
        item = next(e for e in result["events"] if e["ref"] == note.name)
        self.assertIn("редакция 4", item["text"])
        self.assertEqual(folders.page("vault", req), result)
        req["cursor"] = result["cursor"]
        self.assertFalse(folders.page("vault", req)["events"])

    def test_recording_goes_on_after_a_lost_period_and_names_it(self):
        proc = self.start()
        root = Path(self.notes["root"])
        (root / "До.md").write_text("запись до потери")
        req = {"cursor": None, "limit": 64, "paths": None}
        first = self.settled("vault", req)
        self.assertEqual([e["ref"] for e in first["events"]], ["До.md"])
        req["cursor"] = first["cursor"]
        proc.stdin.close()
        self.assertEqual(proc.wait(5), 0)
        folder = folders.load()[0]
        with closing(folders.database(folder)) as db, db:
            seen = db.execute("select seen from checkpoint").fetchone()[0]
            # A replay that never finished stands in for history macOS could not give back.
            db.execute("update checkpoint set gap=?", (folders.REPLAYING,))
        (root / "Пропущено.md").write_text("запись, пока история потеряна")
        stopped = time.time()
        self.start()
        info = folders.status()["folders"][0]
        self.assertEqual((info["state"], info["historyGap"]["from"]), ("watching", seen))
        self.assertGreaterEqual(info["historyGap"]["to"], stopped)
        (root / "После.md").write_text("запись после потери")
        notice, after = self.settled("vault", req)["events"]
        self.assertEqual((notice["id"], notice["detail"]["lost"]), ("2", info["historyGap"]))
        self.assertEqual((after["id"], after["ref"]), ("3", "После.md"))

    def test_middle_edit_and_byte_identical_atomic_save(self):
        self.start()
        note = Path(self.notes["root"]) / "Лист 17.md"
        lines = [f"Строка {i}. Журнал наблюдений за погодой.\n" for i in range(1200)]
        note.write_text("".join(lines))
        req = {"cursor": None, "limit": 64, "paths": None}
        first = self.settled("vault", req)
        self.assertEqual(len(first["events"]), 1)
        req["cursor"] = first["cursor"]
        lines.insert(600, "Склад принял поставку номер 17 и подписал акт.\n")
        note.write_text("".join(lines))
        second = self.settled("vault", req)
        self.assertEqual(len(second["events"]), 1)
        self.assertIn("Склад принял поставку номер 17", second["events"][0]["text"])
        req["cursor"] = second["cursor"]
        replacement = note.with_suffix(".tmp")
        replacement.write_bytes(note.read_bytes())
        replacement.replace(note)
        self.assertEqual(self.settled("vault", req), {"cursor": req["cursor"], "more": False, "events": []})

    def test_bulk_copy_delete_and_move_through_the_collector(self):
        script = self.home / "jev"
        script.write_text(f"#!{sys.executable}\n" + FAKE_JEV)
        script.chmod(0o700)
        log = self.home / "requests.jsonl"
        self.enterContext(patch.dict(os.environ, {"JEV_CLI": str(script), "JEV_LOG": str(log)}))
        incoming = self.home / "incoming/tree"
        for n in range(1000):
            (incoming / f"{n // 100:02}").mkdir(parents=True, exist_ok=True)
            (incoming / f"{n // 100:02}/{n:04}.txt").write_text(f"строка {n}")
        (incoming / "zz").mkdir()
        (incoming / "zz/квазар-счёт-917.pdf").write_bytes(b"%PDF-1.4 fixture")
        reports = Path(self.reports["root"])
        self.sub("thr_a", "invoices", ["files:reports"], "Счета поставщика Квазар")
        self.sub("thr_b", "lease", ["files:reports"], "Договор аренды склада")
        self.sub("thr_any", "any", [], "Счета поставщика Квазар", "immediate")
        self.sub("thr_all", "all", ["files:*"], "Изменения папок", "digest")
        self.sub("thr_notes", "notes", ["vault"], "Счета поставщика Квазар", "immediate", 1)
        recorder = self.start()
        self.assertEqual(watch.sync_files(self.db), {"vault", "files:reports"})
        calls = []

        def adapter(cmd, data=None, timeout=60):
            calls.append(cmd[-1])
            return folders.page(cmd[-1], data)

        def collect():
            with patch.object(watch, "call", side_effect=adapter):
                for src in self.db.execute("select * from sources order by name").fetchall():
                    watch.snapshot(self.db, src, watch.now())
            jev_before = len(log.read_text().splitlines()) if log.exists() else 0
            while watch.classify(self.db, watch.now()):
                pass
            with patch.object(watch, "call", side_effect=AssertionError):
                watch.deliver(self.db, watch.now() + 7200)
            return len(log.read_text().splitlines()) - jev_before

        def operation(change):
            change()
            folder = next(f for f in folders.load() if f.source == "files:reports")
            self.until(lambda: self.recorded("files:reports"))
            self.until(lambda: max(self.recorded("files:reports").values(), default=0) < time.time() - 1)
            time.sleep(folders.QUIET + 0.3)
            before = self.db.execute("select count(*) from events").fetchone()[0]
            jev = collect()
            self.assertTrue(folders.recording(folder))
            return self.db.execute("select count(*) from events").fetchone()[0] - before, jev

        self.assertEqual(operation(lambda: shutil.copytree(incoming, reports / "tree")), (1, 1))
        [copied] = self.db.execute("select * from events").fetchall()
        self.assertEqual(json.loads(copied["detail"])["count"], 1001)
        self.assertEqual(self.jobs(), [("thr_a", "files:reports", "ready"), ("thr_all", "files:reports", "ready"),
                                       ("thr_b", "files:reports", "miss")])
        [found] = watch.read_signals(self.db, "thr_a", [])
        self.assertIn("tree/zz/квазар-счёт-917.pdf", found["brief"])
        self.assertNotIn("Договор", found["brief"])
        for thread in ("thr_b", "thr_any", "thr_notes"):
            self.assertEqual(watch.read_signals(self.db, thread, []), [], thread)

        with patch.object(sys, "argv", ["watch", "ack", str(copied["id"]), "--thread", "thr_a"]):
            watch.main()
        self.assertEqual(operation(lambda: shutil.rmtree(reports / "tree")), (1, 1))
        deleted = watch.read_signals(self.db, "thr_a", [])
        self.assertEqual([json.loads(self.db.execute("select detail from events where id=?", (r["id"],))
                                     .fetchone()[0])["changes"] for r in deleted], [{"deleted": 1001}])

        self.assertEqual(operation(lambda: shutil.copytree(incoming, reports / "stage")), (1, 1))
        self.assertEqual(operation(lambda: os.rename(reports / "stage", reports / "moved")), (1, 1))
        moved = self.db.execute("select * from events order by id desc limit 1").fetchone()
        self.assertEqual((moved["ref"], json.loads(moved["detail"])["changes"]), ("moved", {"moved": None}))

        self.assertIsNone(self.db.execute("select value from metrics where name='wakes'").fetchone())
        recorder.kill()
        recorder.wait(5)
        self.start()
        cursor = self.db.execute("select cursor from sources where name='files:reports'").fetchone()[0]
        self.assertEqual(folders.page("files:reports", {"cursor": json.loads(cursor), "limit": 64, "paths": None})
                         ["events"], [])
        replay = folders.page("files:reports", {"cursor": None, "limit": 64, "paths": None})
        jobs = self.jobs()
        with patch.object(watch, "call", return_value=replay):
            watch.snapshot(self.db, self.db.execute("select * from sources where name='files:reports'").fetchone(), 1)
        self.assertEqual(self.jobs(), jobs)
        self.assertEqual(watch.read_signals(self.db, "thr_a", [copied["id"]])[0]["state"], "read")
        self.assertEqual(self.db.execute("select count(*) from events where source='vault'").fetchone()[0], 0)
        self.assertEqual(set(calls), {"files:reports", "vault"})


if __name__ == "__main__":
    unittest.main()
