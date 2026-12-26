"""Files sources: one FSEvents recorder for every watched folder and the page each folder source reads."""

from collections import Counter, defaultdict
from contextlib import closing
import ctypes
from difflib import SequenceMatcher
import errno
import fcntl
import hashlib
from itertools import islice
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
import stat
import sys
import threading
import time
import traceback
import unicodedata

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from recovery import Failure, adapter_errors
import build

HOME = Path(os.environ["MGR_HOME"])
STATE = HOME / "state/signals"
CHANGES = ("created", "modified", "deleted", "moved")
CONTEXTS = ("none", "path", "excerpt")
SOURCE = re.compile(r"vault|files:(?!vault$)[a-z][a-z0-9-]{0,31}")
QUIET = 90
REPLAY_TIMEOUT = 300
LOSS_PACE = 3600
SPAN = 600
CHUNK = 200
BUDGET = 20
GROUP = 5
MAX_ITEMS = 20000
FULL_NOTE = 256 * 1024
MAX_FRAGMENTS = 4096
FRAGMENT_CHARS = 96
BRIEF_CHARS = 400
TEMP = (".sync-conflict", ".tmp.", ".bak.", ".swp.", ".temp.", "~.")
IDS_WRAPPED, HISTORY_DONE, ROOT_CHANGED = 0x08, 0x10, 0x20
CREATED, REMOVED, RENAMED, IS_DIR = 0x100, 0x200, 0x800, 0x20000
INCOMPLETE = "FSEvents reported incomplete history"
REPLAYING = INCOMPLETE + " (replay in progress)"
REFUSED = INCOMPLETE + " (replay refused, "
SPENT = REFUSED + "automatic replay already used)"
CHANGED = "folder identity or FSEvents journal changed"
DONE = {"created": "создан", "modified": "изменён", "deleted": "удалён", "moved": "перемещён"}
COUNTED = {"created": "создано", "modified": "изменено", "deleted": "удалено", "moved": "перемещено"}
SCHEMA = """
    pragma journal_mode=wal;
    create table if not exists checkpoint(identity text primary key, native integer, gap text, seen real,
        replayed real, lost_from real, lost_to real, untold integer, told real);
    create table if not exists pending(path text primary key, seen real);
    create table if not exists changes(path text primary key, seen real not null, flags integer not null,
        inode integer);
    create index if not exists changes_by_seen on changes(seen);
    create table if not exists versions(path text primary key, version text, fragments blob);
    create table if not exists outbox(id integer primary key autoincrement, ts integer, path text, brief text);
    create table if not exists staged(path text primary key, kind text not null, flags integer not null,
        inode integer, seen real not null, present integer not null, known integer not null, text text);
"""


class Folder:
    def __init__(self, config):
        self.source = config["source"]
        if not SOURCE.fullmatch(self.source):
            raise ValueError("invalid folder source")
        self.name = config.get("name") or self.source
        self.root = Path(unicodedata.normalize("NFC", config["root"])).expanduser().resolve()
        self.enabled = config["enabled"] is True
        self.types = {t.lower().lstrip(".") for t in config.get("types", [])}
        self.changes = set(config.get("changes", CHANGES))
        self.context = config.get("jevContext", "path")
        if not self.changes or not self.changes <= set(CHANGES) or self.context not in CONTEXTS:
            raise ValueError("invalid folder settings")
        slug = self.source.removeprefix("files:")
        self.state = STATE / ("vault" if self.source == "vault" else f"files/{slug}")
        rules = HOME / "rules/files" / f"{slug}.json"
        rules = json.loads(rules.read_text()) if rules.exists() else {}
        self.skip_names = {n.lower() for n in rules.get("skipNames", [])}
        self.skip_files = {n.lower() for n in rules.get("skipFiles", [])}
        self.skip_prefixes = [PurePosixPath(p).parts for p in rules.get("skipPrefixes", [])]

    def wanted(self, parts, directory):
        if not parts or any(p.startswith((".", "~", "#")) or p.lower() in self.skip_names for p in parts):
            return False
        if any(parts[: len(prefix)] == prefix for prefix in self.skip_prefixes):
            return False
        if directory:
            return True
        name = parts[-1].lower()
        if name in self.skip_files or any(t in name for t in TEMP):
            return False
        return not self.types or PurePosixPath(name).suffix.lstrip(".") in self.types


def load():
    config = STATE / "files.json"
    if not config.exists():
        return []
    return [Folder(c) for c in json.loads(config.read_text())["instances"]]


def database(folder):
    db = sqlite3.connect(folder.state / "spool.sqlite", timeout=30, check_same_thread=False)
    db.row_factory = sqlite3.Row
    return db


def prepare(db):
    db.executescript(SCHEMA)
    with db:
        known = {r["name"] for r in db.execute("pragma table_info(checkpoint)")}
        for column in ("seen real", "replayed real", "lost_from real", "lost_to real", "untold integer",
                       "told real"):
            if column.split()[0] not in known:
                db.execute(f"alter table checkpoint add column {column}")
        if "items" not in {r["name"] for r in db.execute("pragma table_info(outbox)")}:
            db.execute("alter table outbox add column items text")
            db.execute("alter table outbox add column detail text")
        # Paths recorded before change flags existed settle by existence and content.
        db.execute("insert or ignore into changes select path,seen,0,null from pending")
        db.execute("delete from pending")


def replayable(gap):
    """History was lost and can be read again. A position that 0.17.5 refused as unusable stays stopped."""
    return gap.startswith(INCOMPLETE) and (gap == SPENT or not gap.startswith(REFUSED))


def orphaned():
    # The parent holds the other end of stdin; when it exits, even killed, the recorder exits too.
    while os.read(0, 4096):
        pass
    os._exit(0)


class Stream:
    def __init__(self, folder, native):
        self.folder = folder
        self.native = native
        self.owner = (folder.state / "owner.lock").open("a")
        try:
            fcntl.flock(self.owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.owner.close()
            sys.exit(f"{folder.source}: another recorder holds this folder")
        self.db = database(folder)
        prepare(self.db)
        self.ready = (folder.state / "ready.lock").open("a")
        self.replaying = False

    def close(self):
        self.ready.close()
        self.db.close()
        self.owner.close()

    def identity(self):
        root = self.folder.root
        journal = (ctypes.c_ubyte * 16)()
        if self.native.files_journal(os.fsencode(root), journal):
            return f"{root}:{root.stat().st_ino}:{bytes(journal).hex()}"

    def position(self):
        identity = self.identity()
        # Event IDs grow system-wide. Once this ID or a later one arrives, the record is complete up to the
        # time read before it: a change between the two reads then falls after the boundary, never before.
        at = time.time()
        current = self.native.files_current_id()
        self.mark = (at, current)
        with self.db as db:
            db.execute("begin immediate")
            row = db.execute("select * from checkpoint").fetchone()
            if row and row["gap"] is None and row["identity"].rsplit(":", 2)[0] != str(self.folder.root):
                # A folder pointed elsewhere starts from now. The outbox keeps its ID sequence, and a loss
                # not yet reported goes into it first.
                report_loss(db, 0)
                for table in ("checkpoint", "changes", "versions", "staged"):
                    db.execute(f"delete from {table}")
                row = None
            if row is None:
                if not identity or not current:
                    raise RuntimeError("cannot identify FSEvents journal or current position")
                db.execute("insert into checkpoint(identity,native) values(?,?)", (identity, current))
                return current

            since, gap = row["native"], row["gap"]
            if gap is not None and not replayable(gap):
                return None
            if not identity:
                reason = "cannot identify FSEvents journal"
            elif row["identity"] != identity:
                reason = CHANGED
            elif not isinstance(since, int) or not 0 < since <= current:
                reason = "invalid or out-of-range FSEvents checkpoint"
            elif gap is None:
                return since
            elif gap == REPLAYING:
                # The replay did not finish. Go on from now and report what may be missing.
                ended = time.time()
                self.lose(ended)
                db.execute("update checkpoint set native=?,gap=null,replayed=?", (current, ended))
                return current
            else:
                # Every loss gets one replay. Spend it durably, before starting the stream.
                db.execute("update checkpoint set gap=?", (REPLAYING,))
                self.replaying = True
                return since
            db.execute("update checkpoint set gap=?", (reason,))
            return None

    def lose(self, at):
        # Changes after the record was last known complete may be missing. Until an event carries the period,
        # a loss only widens it; an unknown start (null) stays unknown. A time before one this recorder wrote
        # means the clock was set back: the start is then unknown. The end, which is the event time, is never
        # earlier than any time written. The collector's `told` only bounds the end: its clock is read in
        # another process and can be a moment ahead of this one.
        own = "coalesce(seen,0),coalesce(replayed,0),coalesce(lost_to,0)"
        self.db.execute(
            f"""update checkpoint set lost_from=case when :at<max({own}) then null
                  else min(case when untold then lost_from else seen end,seen) end,
                lost_to=max(:at,{own},coalesce(told,0)),untold=1""",
            {"at": at},
        )

    def stop(self, reason):
        self.ready.close()
        self.db.rollback()
        with self.db as db:
            db.execute("update checkpoint set gap=?", (reason,))
        raise RuntimeError(reason)

    def expire(self):
        if self.replaying:
            # Leave rollback to SQLite. The next start goes on from the current position.
            print(f"{self.folder.source}: FSEvents replay timed out before commit", file=sys.stderr)
            os._exit(1)

    def receive(self, cursor, raw, signals):
        db = self.db
        stamp = time.time()
        lost = signals & ~HISTORY_DONE
        if lost & IDS_WRAPPED:
            self.stop("FSEvents event IDs wrapped")
        if lost & ROOT_CHANGED:
            self.stop("FSEvents reported a changed root")
        if lost:
            replayed = db.execute("select replayed from checkpoint").fetchone()[0]
            if not self.replaying and (replayed is None or abs(stamp - replayed) >= LOSS_PACE):
                # The next start replays from the saved position.
                self.stop(INCOMPLETE)
            # A replay is running or ended within the hour. Go on from the current position, so that no later
            # start reads this loss again, and report what may be missing up to now.
            cursor, raw = self.native.files_current_id(), "[]"
            self.lose(time.time())
        if raw is None:
            self.stop("FSEvents callback could not be encoded")
        caught_up = signals & HISTORY_DONE
        complete = None
        if caught_up or cursor >= self.mark[1]:
            # A callback can come long after its changes, so its own time says nothing about them.
            complete, self.mark = self.mark[0], (stamp, self.native.files_current_id())
        root = unicodedata.normalize("NFC", str(self.folder.root))
        rows = []
        events = json.loads(raw)
        if events and not cursor:
            self.stop("FSEvents callback has no usable position")
        for path, flags, inode in events:
            path = unicodedata.normalize("NFC", path)
            if not path.startswith(root + "/"):
                continue
            parts = PurePosixPath(path[len(root) + 1 :]).parts
            if self.folder.wanted(parts, flags & IS_DIR):
                rows.append(("/".join(parts), stamp, flags, inode))
        db.executemany(
            """insert into changes values(?,?,?,?) on conflict(path) do update set seen=excluded.seen,
               flags=changes.flags|excluded.flags,inode=coalesce(excluded.inode,changes.inode)""",
            rows,
        )
        db.execute("update checkpoint set native=max(native,?),seen=coalesce(?,seen)", (cursor, complete))
        if self.replaying:
            # HistoryDone can arrive alone. Keep every earlier batch in this transaction.
            if not caught_up:
                return
            identity = self.identity()
            if not identity:
                self.stop("cannot identify FSEvents journal")
            finished = db.execute("update checkpoint set gap=null,replayed=? where identity=? and gap=?",
                                  (stamp, identity, REPLAYING))
            if finished.rowcount != 1:
                self.stop(CHANGED)
        db.commit()
        self.replaying = False
        if caught_up:
            fcntl.flock(self.ready, fcntl.LOCK_EX | fcntl.LOCK_NB)


def watch():
    if sys.platform != "darwin":
        sys.exit("Files need macOS")
    threading.Thread(target=orphaned, daemon=True).start()
    shared = STATE / "files"
    shared.mkdir(parents=True, mode=0o700, exist_ok=True)
    owner = (shared / "owner.lock").open("a")
    try:
        fcntl.flock(owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit("another Files recorder is running")
    native = ctypes.CDLL(str(build.ensure(shared)))
    native.files_current_id.restype = ctypes.c_uint64
    callback = ctypes.CFUNCTYPE(None, ctypes.c_int, ctypes.c_uint64, ctypes.c_char_p, ctypes.c_uint32)
    native.files_watch.argtypes = [ctypes.c_char_p, ctypes.c_uint64, callback, ctypes.c_int]
    watched = []

    @callback
    def receive(index, cursor, raw, signals):
        # Exceptions must never unwind into the native callback or advance its cursor.
        try:
            watched[index].receive(cursor, raw, signals)
        except BaseException:
            traceback.print_exc()
            os._exit(1)

    for folder in load():
        state = STATE.resolve()
        if not folder.enabled or not folder.root.is_dir() or state.is_relative_to(folder.root):
            continue
        folder.state.mkdir(parents=True, mode=0o700, exist_ok=True)
        stream = Stream(folder, native)
        since = stream.position()
        if since is None:
            stream.close()
            continue
        watched.append(stream)
        if stream.replaying:
            timer = threading.Timer(REPLAY_TIMEOUT, stream.expire)
            timer.daemon = True
            timer.start()
        if not native.files_watch(os.fsencode(folder.root), since, receive, len(watched) - 1):
            raise RuntimeError(f"{folder.source}: FSEvents stream did not start")
    native.files_run()


def recording(folder):
    # Held only after history replay; released by the OS even on SIGKILL.
    try:
        ready = (folder.state / "ready.lock").open("rb")
    except FileNotFoundError:
        return False
    with ready:
        try:
            fcntl.flock(ready, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
    return False


def fragments(text):
    # Anchor at line breaks so inserting a line does not shift the rest of the note.
    matches = re.finditer(r"[^\n]{1,%d}\n?|\n" % FRAGMENT_CHARS, text)
    chunks = [m.group() for m in islice(matches, MAX_FRAGMENTS + 1)]
    if len(chunks) > MAX_FRAGMENTS:
        chunks = [text[i : i + FRAGMENT_CHARS] for i in range(0, len(text), FRAGMENT_CHARS)]
    return chunks


def excerpt(parts):
    return " ".join("".join(parts).split())


def content_revision(reader, size, old, markdown):
    if size <= FULL_NOTE:
        data = reader.read(size)
        digest = hashlib.sha256(data).hexdigest()
    else:
        samples = []
        for offset in (0, (size - 1024) // 2, size - 1024):
            reader.seek(offset)
            samples.append(reader.read(1024))
        data = b"\n".join(samples)
        digest = f"sample:{size}:" + hashlib.sha256(data).hexdigest()
    if old and old["version"] == digest:
        return None
    if not markdown:
        return digest, None, None

    text = data.decode("utf-8", "replace")
    chunks = fragments(text)
    marks = [hashlib.blake2b(c.encode(), digest_size=8).digest() for c in chunks]
    saved = b"".join(marks)
    if old and old["fragments"] is not None:
        previous = old["fragments"]
        old_marks = [previous[i : i + 8] for i in range(0, len(previous), 8)]
        changes = []
        for tag, _, _, start, end in SequenceMatcher(None, old_marks, marks).get_opcodes():
            if tag != "equal":
                # Pure deletions have no new bytes. Show the surviving neighbours.
                region = chunks[start : min(end, start + BRIEF_CHARS)]
                if not region:
                    region = chunks[max(0, start - 1) : start + 1]
                changes.append(excerpt(region))
                if len(changes) == 3:
                    break
        if changes:
            width = (BRIEF_CHARS - 3 * (len(changes) - 1)) // len(changes)
            brief = " … ".join(c[:width] for c in changes)
            return digest, saved, "Область правки в текущем тексте. " + brief

    # Without a comparable baseline, keep the short first-observation context.
    if text.startswith("---\n") and "\n---\n" in text:
        text = text.partition("\n---\n")[2]
    summary = " ".join(text.split())
    if len(summary) > BRIEF_CHARS:
        middle = len(summary) // 2
        summary = " … ".join((summary[:130], summary[middle - 65 : middle + 65], summary[-130:]))
    return digest, saved, "Текущий фрагмент заметки. " + summary


class Stabilizing(Exception):
    """Retry this path after the quiet interval."""


def preview(folder, path, cutoff, old):
    # Never traverse a symlink outside the watched folder, even during atomic replacement.
    directory = os.open(folder.root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        for part in PurePosixPath(path).parts[:-1]:
            try:
                child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
            except NotADirectoryError:
                if stat.S_ISLNK(os.stat(part, dir_fd=directory, follow_symlinks=False).st_mode):
                    return None
                raise
            os.close(directory)
            directory = child
        name = PurePosixPath(path).name
        fd = os.open(name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=directory)
        with os.fdopen(fd, "rb") as reader:
            before = os.fstat(fd)
            if not stat.S_ISREG(before.st_mode):
                return None
            if cutoff < before.st_mtime <= time.time():
                raise Stabilizing(before.st_mtime)
            result = content_revision(reader, before.st_size, old, name.lower().endswith(".md"))
            after = os.stat(name, dir_fd=directory, follow_symlinks=False)
            if (before.st_ino, before.st_mtime_ns, before.st_size, before.st_ctime_ns) != (
                after.st_ino, after.st_mtime_ns, after.st_size, after.st_ctime_ns,
            ):
                raise Stabilizing(time.time())
            return result
    except (FileNotFoundError, NotADirectoryError):
        return "absent"
    except OSError as exc:
        # A symlink loop or an entry this user may not read is skipped; the rest of the folder goes on.
        if exc.errno in (errno.ELOOP, errno.EACCES, errno.EPERM):
            return None
        raise
    finally:
        os.close(directory)


def node_cards():
    registry = HOME / "registry.json"
    if not registry.exists():
        return set()
    managers = json.loads(registry.read_text())["managers"]
    return {unicodedata.normalize("NFC", c["note"]) for c in managers if c.get("note")}


def settle(folder, db, row, cutoff, paths, cards):
    path, seen, flags, inode = row["path"], row["seen"], row["flags"], row["inode"]
    stage = "insert or replace into staged values(?,?,?,?,?,?,?,?)"
    if path in cards or (paths is not None and path not in paths):
        db.execute("delete from changes where path=?", (path,))
        return
    if flags & IS_DIR:
        try:
            present = stat.S_ISDIR(os.lstat(folder.root / path).st_mode)
        except (FileNotFoundError, NotADirectoryError):
            present = False
        if flags & (RENAMED | (CREATED if present else REMOVED)):
            db.execute(stage, (path, "dir", flags, inode, seen, present, 0, None))
        db.execute("delete from changes where path=?", (path,))
        return
    old = db.execute("select version,fragments from versions where path=?", (path,)).fetchone()
    try:
        result = preview(folder, path, cutoff, old)
    except Stabilizing as retry:
        db.execute("update changes set seen=? where path=?", (retry.args[0], path))
        return
    db.execute("delete from changes where path=?", (path,))
    known = old is not None and old["version"] != "absent"
    if result == "absent":
        # Already reported as gone, or created and gone within one quiet interval.
        if known or (old is None and not flags & CREATED):
            db.execute("insert or replace into versions values(?,'absent',null)", (path,))
            db.execute(stage, (path, "file", flags, inode, seen, 0, known, None))
    elif result:
        version, marks, context = result
        db.execute("insert or replace into versions values(?,?,?)", (path, version, marks))
        db.execute(stage, (path, "file", flags, inode, seen, 1, known, context))


def decide(row, partner):
    if row["present"]:
        if row["known"]:
            return "modified"
        if partner:
            return "moved"
        if row["kind"] == "dir":
            return "moved" if row["flags"] & RENAMED else "created" if row["flags"] & CREATED else None
        return "created" if row["flags"] & (CREATED | RENAMED) else "modified"
    if partner:
        return None
    return "moved" if row["flags"] & RENAMED else "deleted"


def parent(path):
    return path.rpartition("/")[0]


def counted(changes):
    return ", ".join(f"{COUNTED[c]} {n}" if n is not None else f"{COUNTED[c]}: число неизвестно"
                     for c, n in changes.items())


def file_event(folder, entry):
    origin = f" Прежний путь: {entry['origin']}." if entry["origin"] else ""
    text = entry["text"] if entry["text"] and entry["change"] in ("created", "modified") else None
    detail = {"folder": parent(entry["path"]), "changes": {entry["change"]: 1}, "count": 1, "gaps": [],
              "jev": folder.context}
    item = {"path": entry["path"], "change": entry["change"], "text": text or (origin.strip() or None)}
    brief = f"{entry['path']}\n" + (text or f"Файл {DONE[entry['change']]}.{origin}")
    return entry["seen"], entry["path"], brief, [item], detail


def tree_event(folder, top, head, members):
    members.sort(key=lambda m: m["path"])
    counts = Counter(m["change"] for m in members)
    changes = {c: counts[c] for c in CHANGES if counts[c]}
    gaps = []
    if head and head["change"] == "moved":
        changes["moved"] = None
        origin = f" из {head['origin']}" if head["origin"] else ""
        gaps.append(f"папка перемещена{origin}; ОС не перечисляет файлы внутри перемещённой папки")
    if len(members) > MAX_ITEMS:
        gaps.append(f"список путей ограничен {MAX_ITEMS} из {len(members)}")
    types = Counter(PurePosixPath(m["path"]).suffix.lstrip(".").lower() or "—" for m in members)
    detail = {"folder": top, "changes": changes, "count": None if gaps else len(members), "gaps": gaps,
              "jev": folder.context}
    lines = [f"{top or '.'}/ — пакет изменений: {counted(changes)}"]
    if types:
        lines.append("Типы: " + ", ".join(f"{t} {n}" for t, n in types.most_common(8)))
    if gaps:
        lines.append("Неполно: " + "; ".join(gaps))
    items = [
        {"path": m["path"], "change": m["change"],
         "text": m["text"] or (f"Прежний путь: {m['origin']}." if m["origin"] else None)}
        for m in members[:MAX_ITEMS]
    ]
    seen = max([m["seen"] for m in members] + ([head["seen"]] if head else []))
    return seen, top, "\n".join(lines), items, detail


def publish(folder, db):
    rows = [dict(r) for r in db.execute("select * from staged order by path")]
    db.execute("delete from staged")
    renamed = defaultdict(list)
    for r in rows:
        if r["flags"] & RENAMED and r["inode"] is not None:
            renamed[(r["kind"], r["inode"])].append(r)
    entries = []
    for r in rows:
        partner = next((p for p in renamed[(r["kind"], r["inode"])] if p["present"] != r["present"]), None)
        change = decide(r, partner)
        if change in folder.changes:
            entries.append({**r, "change": change, "origin": partner["path"] if partner else None})
    dirs = {e["path"]: e for e in entries if e["kind"] == "dir"}

    def top(path):
        parts = path.split("/")
        return next(("/".join(parts[:i]) for i in range(1, len(parts)) if "/".join(parts[:i]) in dirs), None)

    trees, loose = defaultdict(list), defaultdict(list)
    for e in entries:
        if e["kind"] == "file":
            root = top(e["path"])
            (trees[root] if root else loose[parent(e["path"])]).append(e)
    for path, e in dirs.items():
        if top(path) is None and path not in trees and e["change"] == "moved":
            trees[path] = []
    events = [tree_event(folder, root, dirs[root], members) for root, members in trees.items()]
    for place, members in loose.items():
        if len(members) >= GROUP:
            events.append(tree_event(folder, place, None, members))
        else:
            events.extend(file_event(folder, e) for e in members)
    db.executemany(
        "insert into outbox(ts,path,brief,items,detail) values(?,?,?,?,?)",
        [(int(seen), ref, brief, json.dumps(items, ensure_ascii=False), json.dumps(detail, ensure_ascii=False))
         for seen, ref, brief, items, detail in sorted(events, key=lambda e: (e[0], e[1]))],
    )


def moment(at):
    return time.strftime("%d.%m %H:%M", time.localtime(at))


def report_loss(db, pace=LOSS_PACE):
    """Queue one event naming the period whose changes may be missing; the next waits `pace` seconds."""
    at = time.time()
    row = db.execute(
        "select lost_from,lost_to from checkpoint where untold and (told is null or abs(?-told)>=?)", (at, pace)
    ).fetchone()
    if not row:
        return
    start, end = row
    period = f"с {moment(start)} по {moment(end)}" if start else f"до {moment(end)}"
    gap = f"macOS потеряла часть событий. Изменения {period} могли остаться незамеченными."
    if not start:
        gap += " Когда начался пропуск, неизвестно."
    detail = {"folder": "", "changes": {}, "count": None, "gaps": [gap], "jev": "none",
              "lost": {"from": start, "to": end}}
    db.execute(
        "insert into outbox(ts,path,brief,items,detail) values(?,'',?,'[]',?)",
        (int(end), f"История изменений папки неполна\n{gap} Запись продолжается.",
         json.dumps(detail, ensure_ascii=False)),
    )
    db.execute("update checkpoint set untold=0,told=?", (at,))


def stage(folder, db, paths):
    """Settle one quiet burst into staged rows, then publish it as whole events. True: work remains."""
    cutoff = time.time() - QUIET
    newest, oldest = db.execute("select max(seen),min(seen) from changes").fetchone()
    if newest is not None and newest > cutoff and oldest > cutoff - SPAN:
        return False
    cards = node_cards() if folder.source == "vault" else set()
    deadline = time.monotonic() + BUDGET
    while True:
        with db:
            db.execute("begin immediate")
            rows = db.execute(
                "select * from changes where seen<=? order by seen limit ?", (cutoff, CHUNK)
            ).fetchall()
            for row in rows:
                settle(folder, db, row, cutoff, paths, cards)
        if len(rows) < CHUNK:
            break
        if time.monotonic() > deadline:
            return True
    with db:
        db.execute("begin immediate")
        if db.execute("select 1 from staged limit 1").fetchone():
            publish(folder, db)
    return False


def page(source, req):
    folder = next((f for f in load() if f.source == source), None)
    if folder is None or not folder.enabled:
        raise Failure("config")
    if not recording(folder):
        raise Failure("upstream")
    cursor = req["cursor"] or 0
    with closing(database(folder)) as db:
        with db:
            db.execute("begin immediate")
            if not db.execute("select 1 from checkpoint where gap is null").fetchone() or not recording(folder):
                raise Failure("upstream")
            db.execute("delete from outbox where id<=?", (cursor,))
            report_loss(db)
        more = stage(folder, db, req["paths"])
        rows = db.execute("select * from outbox order by id limit ?", (req["limit"],)).fetchall()
        if not recording(folder):
            raise Failure("upstream")
    return {
        "cursor": rows[-1]["id"] if rows else cursor,
        "more": more or len(rows) == req["limit"],
        "events": [
            {"id": str(r["id"]), "time": r["ts"], "text": r["brief"], "ref": r["path"],
             "items": json.loads(r["items"] or "[]"), "detail": json.loads(r["detail"] or "null")}
            for r in rows
        ],
    }


def status():
    folders = []
    for folder in load():
        spool = folder.state / "spool.sqlite"
        gap = None
        lost = None
        if spool.exists():
            with closing(sqlite3.connect(spool.as_uri() + "?mode=ro", uri=True)) as db:
                db.row_factory = sqlite3.Row
                row = db.execute("select * from checkpoint").fetchone()
                gap = row and row["gap"]
                # A spool the recorder has not opened since the update has no loss columns yet.
                if row and "lost_to" in row.keys() and row["lost_to"] is not None:
                    lost = {"from": row["lost_from"], "to": row["lost_to"]}
        if not folder.enabled:
            state = "off"
        elif not folder.root.is_dir():
            state = "folder-not-found"
        elif STATE.resolve().is_relative_to(folder.root):
            state = "contains-data-folder"
        elif gap and replayable(gap):
            state = "waiting"
        elif gap:
            state = "stopped"
        else:
            state = "watching" if recording(folder) else "waiting"
        folders.append({"source": folder.source, "name": folder.name, "root": str(folder.root),
                        "enabled": folder.enabled, "state": state, "reason": gap})
        if lost:
            folders[-1]["historyGap"] = lost
    return {"watcher": "built" if build.target(STATE / "files").exists() else "not-built", "folders": folders}


if __name__ == "__main__":
    os.umask(0o077)
    if sys.argv[1:] == ["watch"]:
        watch()
    elif sys.argv[1:2] == ["page"] and len(sys.argv) == 3:
        with adapter_errors():
            print(json.dumps(page(sys.argv[2], json.load(sys.stdin)), ensure_ascii=False))
    else:
        sys.exit("expected watch or page SOURCE")
