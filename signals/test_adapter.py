import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import adapter

FOREVER = 2147483647


class Telegram(unittest.TestCase):
    def setUp(self):
        """A synthetic `tg sql` cache with the columns the adapter reads."""
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        self.file = Path(self.home.name) / "tg.db"
        self.db = sqlite3.connect(self.file)
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(
            """create table chats_cache(chat_id text primary key,title,type,raw_json default '{}');
            create table messages_cache(chat_id integer,message_id,date,is_outgoing,is_deleted,text,message_type,
              reply_to_id,raw_json,created_at,is_edited default 0,updated_at default 0);
            create table group_participation(chat_id integer primary key,last_own_date,initialized_at);"""
        )

        def fake_cli(program, verb, flag, account, query_flag, sql):
            self.assertEqual(
                (program, verb, flag, account, query_flag),
                ("tg", "sql", "--account", "1", "--query"),
            )
            # The real CLI prints JSON from JavaScript, which rounds integers above 2**53.
            return {"data": {"rows": [
                {k: int(float(v)) if isinstance(v, int) and abs(v) > 2**53 else v for k, v in dict(row).items()}
                for row in self.db.execute(sql)
            ]}}

        cli = patch.object(adapter, "cli", side_effect=fake_cli)
        cli.start()
        self.addCleanup(cli.stop)

    def chat(self, chat, title, kind="supergroup", mute=0):
        self.db.execute(
            "insert into chats_cache(chat_id,title,type,raw_json) values(?,?,?,?)",
            (str(chat), title, kind, json.dumps({"notifySettings": {"muteUntil": mute}})),
        )
        self.db.commit()

    def message(self, chat, message, date=120, text="hello", kind="text", out=0, deleted=0, reply=None,
                mentioned=False, album=None, cached=0, **flags):
        raw = {"_": "message", "mentioned": mentioned, **({"groupedId": album} if album else {}), **flags}
        self.db.execute(
            """insert into messages_cache(chat_id,message_id,date,is_outgoing,is_deleted,text,message_type,
               reply_to_id,raw_json,created_at) values(?,?,?,?,?,?,?,?,?,?)""",
            (chat, message, date, out, deleted, text, kind, reply, json.dumps(raw), cached * 1000),
        )
        self.db.commit()

    def edit(self, chat, message, text, at):
        """An edit changes the cached row in place: same row position, new text and update time."""
        self.db.execute(
            "update messages_cache set text=?,is_edited=1,updated_at=? where chat_id=? and message_id=?",
            (text, at * 1000, chat, message),
        )
        self.db.commit()

    def start(self, at=100, limit=64):
        return adapter.telegram("1", None, at, limit)["cursor"]

    def muted_chats(self):
        for chat, title, kind, mute in [
            (10, "dm", "private", FOREVER),
            (-1001, "followed group", "supergroup", 0),
            (-1002, "muted forum", "supergroup", FOREVER),
            (-1003, "muted channel", "channel", FOREVER),
            (-1004, "mute expired", "group", 150),
            (-1005, "muted until later", "group", 5000),
            (-1007, "muted, owner active", "supergroup", FOREVER),
        ]:
            self.chat(chat, title, kind, mute)
        self.db.executemany("insert into group_participation values(?,?,0)", [(-1002, None), (-1007, 150)])
        self.message(10, 1)
        self.message(-1001, 1)
        self.message(-1002, 1, out=1)  # the owner's own topic starter, older than the activity record
        self.message(-1002, 2, reply=1)  # forum message under that topic
        self.message(-1002, 3, mentioned=True)
        self.message(-1002, 4)
        self.message(-1003, 1)
        self.message(-1004, 1)
        self.message(-1005, 1)
        self.message(-1006, 1)  # chat not in the dialog cache
        self.message(-1007, 1)

    def ids(self, cursor, *chats, at=200, limit=64):
        return [e["id"] for e in adapter.telegram("1", cursor, at, limit, *chats)["events"]]

    def test_restart_and_backfill(self):
        cursor = self.start()
        self.message(1, 1, date=10)
        self.message(1, 2)
        page = adapter.telegram("1", cursor, 120, 10)
        self.assertEqual([e["id"] for e in page["events"]], ["1/2"])
        self.assertEqual(adapter.telegram("1", page["cursor"], 125, 10)["events"], [])

    def test_follows_telegram_mute(self):
        cursor = self.start()
        self.muted_chats()
        page = adapter.telegram("1", cursor, 200, 64)
        self.assertEqual(
            [e["id"] for e in page["events"]],
            ["10/1", "-1001/1", "-1002/3", "-1004/1", "-1006/1", "-1007/1"],
        )
        self.assertEqual(page["cursor"]["pos"], 11)
        self.assertFalse(page["more"])

    def test_chat_list_takes_only_skipped_chatter(self):
        cursor = self.start()
        self.muted_chats()
        self.assertEqual(self.ids(cursor, "-1002"), ["-1002/1", "-1002/2", "-1002/4"])
        self.assertEqual(self.ids(cursor, "-1002", "-1003"), ["-1002/1", "-1002/2", "-1002/4", "-1003/1"])
        # Chats the plain source already returns add nothing, so no message arrives twice.
        self.assertEqual(self.ids(cursor, "10", "-1001", "-1004", "-1006", "-1007"), [])
        every = self.ids(cursor, "10", "-1001", "-1002", "-1003", "-1004", "-1005", "-1006", "-1007")
        self.assertEqual(set(self.ids(cursor)) & set(every), set())
        self.assertEqual(len(self.ids(cursor)) + len(every), 11)
        for bad in ("news", "-01", "-１２"):
            with self.assertRaises(adapter.Failure):
                adapter.telegram("1", cursor, 200, 64, bad)

    def test_owner_activity_window(self):
        at = 3 * adapter.ACTIVE
        cursor = self.start(at - 100)
        self.chat(-1001, "recent", mute=FOREVER)
        self.chat(-1002, "stale", mute=FOREVER)
        self.db.executemany("insert into group_participation values(?,?,0)",
                            [(-1001, at - adapter.ACTIVE + 1), (-1002, at - adapter.ACTIVE)])
        self.message(-1001, 1, date=at - 50)
        self.message(-1002, 1, date=at - 50)
        self.assertEqual(self.ids(cursor, at=at), ["-1001/1"])
        self.assertEqual(self.ids(cursor, "-1001", "-1002", at=at), ["-1002/1"])

    def test_skipped_page_moves_cursor(self):
        cursor = self.start(limit=2)
        self.muted_chats()
        self.db.execute("delete from messages_cache where rowid<=4 or rowid in (8, 11)")
        self.db.commit()
        page = adapter.telegram("1", cursor, 200, 2)  # rows 5 (mentioned) and 6 (quiet)
        self.assertEqual([e["id"] for e in page["events"]], ["-1002/3"])
        page = adapter.telegram("1", page["cursor"], 200, 2)  # rows 7 and 9: both quiet
        self.assertEqual((page["events"], page["cursor"]["pos"], page["more"]), ([], 9, True))
        page = adapter.telegram("1", page["cursor"], 200, 2)
        self.assertEqual(([e["id"] for e in page["events"]], page["more"]), (["-1006/1"], False))

    def test_entrypoint_passes_chat_list(self):
        self.muted_chats()
        bin_dir = Path(self.home.name) / "bin"
        bin_dir.mkdir()
        fake = bin_dir / "tg"
        fake.write_text(
            f"#!{sys.executable}\n"
            "import json, os, sqlite3, sys\n"
            "db = sqlite3.connect(os.environ['FAKE_TG_DB']); db.row_factory = sqlite3.Row\n"
            "rows = [dict(r) for r in db.execute(sys.argv[sys.argv.index('--query') + 1])]\n"
            "print(json.dumps({'data': {'rows': rows}}))\n"
        )
        fake.chmod(0o700)
        env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "FAKE_TG_DB": str(self.file)}
        here = Path(adapter.__file__).resolve().parent

        def run(*argv):
            request = {"cursor": {"pos": 0, "start": 100}, "now": 200, "limit": 64}
            return subprocess.run(
                [sys.executable, "-B", str(here / "adapter.py"), "tg", "1", *argv],
                input=json.dumps(request), capture_output=True, text=True, env=env, cwd=here,
            )

        def ids(run):
            return [e["id"] for e in json.loads(run.stdout)["events"]]

        self.assertEqual(ids(run()), ["10/1", "-1001/1", "-1002/3", "-1004/1", "-1006/1", "-1007/1"])
        self.assertEqual(ids(run("-1003", "-1005")), ["-1003/1", "-1005/1"])
        bad = run("-1003", "news")
        self.assertNotEqual(bad.returncode, 0)
        self.assertEqual(bad.stderr.strip(), "bb-signal-error config")

    def test_own_messages_are_context_under_the_same_filter(self):
        cursor = self.start()
        self.chat(10, "Ann", "private")
        self.chat(-1002, "muted forum", mute=FOREVER)
        self.message(10, 1, text="Are you home?")
        self.message(10, 2, text="Yes", out=1, reply=1)
        self.message(-1002, 1, text="Mine", out=1)
        events = adapter.telegram("1", cursor, 200, 64)["events"]
        self.assertEqual([(e["id"], e.get("context")) for e in events], [("10/1", None), ("10/2", True)])
        self.assertEqual(
            events[1],
            {"id": "10/2", "ref": "10/2", "object": "10", "time": 120, "context": True, "privateOutgoing": True,
             "text": "Ann\nYes\nВ ответ на: Are you home?"},
        )
        listed = adapter.telegram("1", cursor, 200, 64, "-1002")["events"]
        self.assertEqual([(e["id"], e.get("context")) for e in listed], [("-1002/1", True)])
        self.assertNotIn("privateOutgoing", listed[0])

    def test_only_ordinary_private_sends_can_be_judged_even_in_an_album(self):
        cursor = self.start()
        self.chat(10, "DM", "private", FOREVER)
        for n, flags in enumerate([{"_": "updateShortSentMessage"}, {"_": "messageService"}, {"_": None},
                                   {"viaBotId": 5}, {"viaBusinessBotId": 6}, {"fromScheduled": True},
                                   {"offline": True}], 1):
            self.message(10, n, out=1, **flags)
        self.message(11, 8, out=1)  # Unknown chat type.
        self.message(10, 9, out=1, album=77, viaBotId=5)
        self.message(10, 10, out=1, album=77)
        self.message(10, 11, out=1, album=78)
        self.message(10, 12, out=1, album=78)
        page = adapter.telegram("1", cursor, 200, 64)
        self.assertEqual(len(page["events"]), 10)
        self.assertTrue(all(e["context"] for e in page["events"]))
        self.assertEqual([e["id"] for e in page["events"] if e.get("privateOutgoing")], ["10/album/78"])
        self.edit(10, 12, "new caption", 210)
        edited, = adapter.telegram("1", page["cursor"], 220, 64)["events"]
        self.assertEqual((edited["id"], edited["privateOutgoing"], edited["replace"]), ("10/album/78", True, True))

    def test_single_photo_and_short_reply_stay_one_item_each(self):
        cursor = self.start()
        self.chat(-1001, "Work chat")
        self.message(-1001, 1, text="Which one?")
        self.message(-1001, 2, text=None, kind="photo")
        self.message(-1001, 3, text="this", reply=1)
        self.assertEqual(
            [(e["id"], e["ref"], e["text"]) for e in adapter.telegram("1", cursor, 200, 64)["events"]],
            [
                ("-1001/1", "-1001/1", "Work chat\nWhich one?"),
                ("-1001/2", "-1001/2", "Work chat\n[photo]"),
                ("-1001/3", "-1001/3", "Work chat\nthis\nВ ответ на: Which one?"),
            ],
        )

    def test_album_is_one_item_with_its_caption(self):
        cursor = self.start()
        self.chat(-1001, "Flats")
        self.message(-1001, 5, text=None, kind="photo", album="77")
        self.message(-1001, 6, text="Two rooms by the pier", kind="photo", album="77")
        self.message(-1001, 7, text=None, kind="video", album="77")
        self.message(-1001, 8, text=None, kind="photo", album="78")
        self.message(-1001, 9, text=None, kind="photo", album="78")
        page = adapter.telegram("1", cursor, 200, 64)
        self.assertEqual(
            page["events"],
            [
                # The caption sits on a later message of the album; the link leads to it.
                {"id": "-1001/album/77", "ref": "-1001/6", "object": "-1001", "time": 120,
                 "text": "Flats\nTwo rooms by the pier\n[album: 2 photos, 1 video]", "replace": True},
                {"id": "-1001/album/78", "ref": "-1001/8", "object": "-1001", "time": 120,
                 "text": "Flats\n[album: 2 photos]", "replace": True},
            ],
        )
        self.assertEqual(page["cursor"]["pos"], 5)

    def test_album_split_over_two_pages_and_a_repeated_page(self):
        cursor = self.start(limit=2)
        self.chat(-1001, "Flats")
        self.message(-1001, 4, text="before")
        self.message(-1001, 5, text=None, kind="photo", album="77")
        self.message(-1001, 6, text=None, kind="photo", album="77")
        self.message(-1001, 7, text="By the pier", kind="photo", album="77")
        self.message(-1001, 8, text="after")
        first = adapter.telegram("1", cursor, 200, 2)
        self.assertEqual(([e["id"] for e in first["events"]], first["more"]), (["-1001/4"], True))
        second = adapter.telegram("1", first["cursor"], 200, 2)
        self.assertEqual(
            [(e["id"], e["text"]) for e in second["events"]],
            [("-1001/album/77", "Flats\nBy the pier\n[album: 3 photos]")],
        )
        # The collector ignores an event it already has, so a page read twice adds nothing.
        self.assertEqual(adapter.telegram("1", first["cursor"], 200, 2), second)
        self.assertEqual(self.ids(second["cursor"], limit=2), ["-1001/8"])
        # Any other page size meets the album once, at its newest row.
        for limit in (1, 3, 64):
            page, seen = {"cursor": cursor, "more": True}, []
            while page["more"]:
                page = adapter.telegram("1", page["cursor"], 200, limit)
                seen += [e["id"] for e in page["events"]]
            self.assertEqual(seen, ["-1001/4", "-1001/album/77", "-1001/8"])

    def test_unfinished_album_holds_the_cursor_until_the_late_caption(self):
        cursor = self.start(at=1000)
        self.chat(-1001, "Flats")
        self.message(-1001, 4, date=1000, text="before", cached=1000)
        self.message(-1001, 5, date=1001, text=None, kind="photo", album="77", cached=1001)
        self.message(-1001, 6, date=1001, text=None, kind="photo", album="77", cached=1002)
        self.message(-1001, 8, date=1003, text="after", cached=1003)
        early = adapter.telegram("1", cursor, 1002 + adapter.SETTLE - 1, 64)
        # The album may still be arriving: nothing of it is emitted and the cursor waits before its newest row.
        self.assertEqual(([e["id"] for e in early["events"]], early["cursor"]["pos"], early["more"]),
                         (["-1001/4"], 2, False))
        self.message(-1001, 7, date=1002, text="By the pier", kind="photo", album="77", cached=1020)
        # The wait moves to the new newest row; what came before it passes.
        waiting = adapter.telegram("1", early["cursor"], 1020 + adapter.SETTLE - 1, 64)
        self.assertEqual(([e["id"] for e in waiting["events"]], waiting["cursor"]["pos"], waiting["more"]),
                         (["-1001/8"], 4, False))
        # A restart has only the stored cursor: the album arrives once and complete.
        late = adapter.telegram("1", waiting["cursor"], 1020 + adapter.SETTLE, 64)
        self.assertEqual(
            [(e["id"], e["ref"], e["text"]) for e in late["events"]],
            [("-1001/album/77", "-1001/7", "Flats\nBy the pier\n[album: 3 photos]")],
        )
        self.assertEqual(self.ids(late["cursor"], at=2000), [])
        # Read again from the first stored cursor after everything settled: still one album.
        self.assertEqual(self.ids(early["cursor"], at=2000), ["-1001/8", "-1001/album/77"])

    def test_a_caption_cached_after_the_album_was_emitted_brings_it_again(self):
        cursor = self.start(at=1000)
        self.chat(-1001, "Flats")
        self.message(-1001, 5, date=1001, text=None, kind="photo", album="77", cached=1001)
        self.message(-1001, 6, date=1001, text=None, kind="photo", album="77", cached=1001)
        first = adapter.telegram("1", cursor, 1100, 64)
        self.assertEqual([(e["id"], e["text"]) for e in first["events"]],
                         [("-1001/album/77", "Flats\n[album: 2 photos]")])
        self.message(-1001, 7, date=1002, text="By the pier", kind="photo", album="77", cached=1200)
        late = adapter.telegram("1", first["cursor"], 1300, 64)
        self.assertEqual(
            [(e["id"], e["ref"], e["text"], e["replace"]) for e in late["events"]],
            [("-1001/album/77", "-1001/7", "Flats\nBy the pier\n[album: 3 photos]", True)],
        )
        # A repeated page and a restart give the same item; the collector takes the same text as nothing new.
        self.assertEqual(adapter.telegram("1", first["cursor"], 1300, 64), late)
        self.assertEqual(adapter.telegram("1", late["cursor"], 1400, 64)["events"], [])

    def test_a_late_thai_caption_on_another_page_joins_its_album_once(self):
        thai = "บ้านให้เช่า เกาะพะงัน 2 ห้องนอน 25,000 บาท/เดือน"
        cursor = self.start(at=1000, limit=2)
        self.chat(-1001, "Flats")
        self.message(-1001, 5, date=1001, text=None, kind="photo", album="77", cached=1001)
        self.message(-1001, 6, date=1001, text=None, kind="photo", album="77", cached=1001)
        first = adapter.telegram("1", cursor, 1100, 2)
        self.assertEqual([(e["id"], e["text"]) for e in first["events"]],
                         [("-1001/album/77", "Flats\n[album: 2 photos]")])
        # The caption reaches the cache later, behind another message, so it lies on a later page.
        self.message(-1001, 8, date=1150, text="after", cached=1150)
        self.message(-1001, 7, date=1002, text=thai, kind="photo", album="77", cached=1200)
        second = adapter.telegram("1", first["cursor"], 1300, 1)
        self.assertEqual(([e["id"] for e in second["events"]], second["more"]), (["-1001/8"], True))
        third = adapter.telegram("1", second["cursor"], 1300, 1)
        self.assertEqual(
            [(e["id"], e["ref"], e["text"], e["replace"]) for e in third["events"]],
            [("-1001/album/77", "-1001/7", f"Flats\n{thai}\n[album: 3 photos]", True)],
        )
        # The same page again, a restart from the first cursor with any page size, and the next read: one album.
        self.assertEqual(adapter.telegram("1", second["cursor"], 1300, 1), third)
        for limit in (1, 2, 64):
            page, seen = {"cursor": first["cursor"], "more": True}, []
            while page["more"]:
                page = adapter.telegram("1", page["cursor"], 1300, limit)
                seen += [(e["id"], e["text"]) for e in page["events"]]
            self.assertEqual(seen, [("-1001/8", "Flats\nafter"), ("-1001/album/77", f"Flats\n{thai}\n[album: 3 photos]")])
        self.assertEqual(adapter.telegram("1", third["cursor"], 1400, 64)["events"], [])

    def test_a_caption_written_by_an_edit_is_found_behind_the_cursor(self):
        cursor = self.start(at=1000)
        self.chat(-1001, "Flats")
        self.message(-1001, 4, date=1001, text="plain", cached=1001)
        self.message(-1001, 5, date=1001, text=None, kind="photo", album="77", cached=1001)
        self.message(-1001, 6, date=1001, text=None, kind="photo", album="77", cached=1001)
        first = adapter.telegram("1", cursor, 1100, 64)
        self.assertEqual([e["id"] for e in first["events"]], ["-1001/4", "-1001/album/77"])
        # The edits keep their rows: nothing new lies after the cursor.
        self.edit(-1001, 5, "By the pier", at=1200)
        self.edit(-1001, 4, "plain, edited", at=1200)
        late = adapter.telegram("1", first["cursor"], 1300, 64)
        self.assertEqual(
            [(e["id"], e["ref"], e["text"], e["replace"]) for e in late["events"]],
            [("-1001/album/77", "-1001/5", "Flats\nBy the pier\n[album: 2 photos]", True)],
        )
        self.assertEqual(late["cursor"]["pos"], first["cursor"]["pos"])
        # The next read has moved past the edit; a restart from the earlier cursor finds it once more.
        self.assertEqual(adapter.telegram("1", late["cursor"], 1400, 64)["events"], [])
        self.assertEqual(adapter.telegram("1", first["cursor"], 1300, 64), late)
        # An album the collector no longer keeps is not brought back by an edit.
        self.edit(-1001, 6, "Still free", at=1001 + adapter.KEPT + 50)
        self.assertEqual(adapter.telegram("1", late["cursor"], 1001 + adapter.KEPT + 60, 64)["events"], [])

    def test_album_follows_the_filter_as_a_whole(self):
        cursor = self.start()
        self.chat(-1003, "muted channel", "channel", FOREVER)
        self.chat(-1002, "muted forum", mute=FOREVER)
        self.chat(10, "Ann", "private")
        for message in (1, 2):
            self.message(-1003, message, text=None, kind="photo", album="31")
            self.message(-1002, message, text=None, kind="photo", album="32", mentioned=message == 2)
            self.message(10, message, text=None, kind="photo", album="33", out=1)
        self.message(-1003, 3, text=None, kind="photo", album="34", deleted=1)
        self.message(-1003, 4, text=None, kind="photo", album="34", deleted=1)
        self.message(-1003, 5, text="kept", kind="photo", album="35")
        self.message(-1003, 6, text="removed", kind="photo", album="35", deleted=1)
        plain = adapter.telegram("1", cursor, 200, 64)["events"]
        # A mention on any message brings the whole album; the owner's own album is context.
        self.assertEqual([(e["id"], e.get("context")) for e in plain],
                         [("-1002/album/32", None), ("10/album/33", True)])
        listed = adapter.telegram("1", cursor, 200, 64, "-1003", "-1002")["events"]
        self.assertEqual([(e["id"], e["text"]) for e in listed], [
            ("-1003/album/31", "muted channel\n[album: 2 photos]"),
            ("-1003/album/35", "muted channel\nkept\n[album: 1 photo]"),
        ])

    def test_album_identity_keeps_every_digit(self):
        cursor = self.start()
        self.chat(-1001, "Flats")
        # Two albums whose numbers differ only beyond the precision of a JSON number, stored as text or as a number.
        for message, album in ((1, "13700000000000000"), (2, "13700000000000001"), (3, "13700000000000000"),
                               (4, "13700000000000001"), (5, 13800000000000000), (6, 13800000000000001)):
            self.message(-1001, message, text=None, kind="photo", album=album)
        self.assertEqual(
            [(e["id"], e["text"]) for e in adapter.telegram("1", cursor, 200, 64)["events"]],
            [
                ("-1001/album/13700000000000000", "Flats\n[album: 2 photos]"),
                ("-1001/album/13700000000000001", "Flats\n[album: 2 photos]"),
                ("-1001/album/13800000000000000", "Flats\n[album: 1 photo]"),
                ("-1001/album/13800000000000001", "Flats\n[album: 1 photo]"),
            ],
        )


class WhatsApp(unittest.TestCase):
    def page(self, **message):
        change = {"operation": "upsert", "message_time": "2026-12-01T10:00:00Z", "chat_jid": "123@g.us", "msg_id": "b"}
        changes = {"data": {"changes": [change], "next_checkpoint": "c", "has_more": False}}
        with patch.object(adapter, "cli", side_effect=[changes, {"data": message}]):
            return adapter.whatsapp("unused", {"start": 10, "checkpoint": "b"}, 20, 64)

    def test_incoming_message(self):
        page = self.page(FromMe=False, ChatName="Family", DisplayText="Dinner at eight")
        self.assertEqual(page["cursor"], {"checkpoint": "c", "start": 10})
        self.assertEqual(page["events"], [{"id": "123@g.us/b", "ref": "123@g.us/b", "object": "123@g.us",
                                           "time": 1796119200, "text": "Family\nDinner at eight"}])

    def test_own_message_is_context(self):
        page = self.page(FromMe=True, ChatName="Family", DisplayText="I will be late")
        self.assertEqual(page["events"], [{"id": "123@g.us/b", "ref": "123@g.us/b", "object": "123@g.us",
                                           "time": 1796119200, "text": "Family\nI will be late", "context": True}])


class Gmail(unittest.TestCase):
    def events(self, **message):
        mail = {"id": "m1", "internalDateIso": "2026-12-01T10:00:00Z", "from": "Jo <jo@example.org>",
                "subject": "Parcel", "body": "On its way", "labels": ["INBOX"], **message}
        with patch.object(adapter, "cli", return_value={"messages": [mail]}):
            return adapter.gmail("account", {"since": 100}, 200, 64)["events"]

    def test_object_is_the_thread(self):
        self.assertEqual(self.events(threadId="t1"), [{
            "id": "m1", "ref": "m1", "object": "t1", "time": 1796119200,
            "text": "Jo <jo@example.org>\nParcel\nOn its way"}])
        self.assertNotIn("object", self.events()[0])


if __name__ == "__main__":
    unittest.main()
