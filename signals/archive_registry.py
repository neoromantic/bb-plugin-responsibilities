"""Retire named registry entries under the same Mac runner lock as watch.tick."""

import contextlib
import fcntl
import json
import sqlite3
import time
from pathlib import Path


@contextlib.contextmanager
def migration(db_path):
    path = Path(db_path)
    with path.with_name("runner.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        with contextlib.closing(sqlite3.connect(path.resolve().as_uri() + "?mode=rw", uri=True, timeout=30)) as db:
            db.row_factory = sqlite3.Row
            db.execute("pragma foreign_keys=on")
            with db:
                db.execute("begin immediate")
                yield db


def archive_tables(db):
    # executescript would commit the caller's transaction.
    for schema in (
        "archived_sources(name text primary key, at integer, config text)",
        "archived_subs(id integer primary key, thread text, name text, at integer, config text)",
        "archived_sub_versions(sub integer, revision integer, at integer, scope text, sources text, tier text, exact integer, primary key(sub,revision))",
        "archived_routes(source text, sub integer, revision integer, thread text, name text, primary key(source,sub,revision))",
        "archived_receipts(event integer, sub integer, source text, native text, ts integer, thread text, name text, state text, changed integer, primary key(event,sub))",
    ):
        db.execute("create table if not exists " + schema)


def source_config(row):
    config = dict(row)
    cursor = json.loads(config["cursor"])
    # A paged adapter can stash undelivered excerpts in its cursor. Archive IDs
    # and continuation positions only. Private tick backups retain the original.
    if isinstance(cursor, dict) and isinstance(cursor.get("pending"), list):
        cursor["pending"] = [
            {k: item[k] for k in ("id", "time") if k in item}
            if isinstance(item, dict) else item
            for item in cursor["pending"]
        ]
        config["cursor"] = json.dumps(cursor, ensure_ascii=False)
    return json.dumps(config, ensure_ascii=False)


def retire(db, *, sources=(), subscriptions=()):
    """Call inside migration(). Move surviving subscriptions to their new sources first."""
    if not db.in_transaction or not db.execute("pragma foreign_keys").fetchone()[0]:
        raise ValueError("use migration(db_path)")
    archive_tables(db)
    at = int(time.time())
    source_list = json.dumps(list(dict.fromkeys(sources)))
    sub_ids = []
    for thread, name in dict.fromkeys(subscriptions):
        row = db.execute("select * from subs where thread=? and name=?", (thread, name)).fetchone()
        if row is None:
            if not db.execute("select 1 from archived_subs where thread=? and name=?", (thread, name)).fetchone():
                raise ValueError(f"unknown subscription: {thread}/{name}")
            continue
        sub_ids.append(row["id"])
        db.execute("insert into archived_subs values(?,?,?,?,?)",
                   (row["id"], thread, name, at, json.dumps(dict(row), ensure_ascii=False)))

    params = {"names": source_list, "ids": json.dumps(sub_ids)}
    if db.execute("""select 1 from subs s, json_each(s.sources) j
        where j.value in (select value from json_each(:names))
        and s.id not in (select value from json_each(:ids)) limit 1""", params).fetchone():
        raise ValueError("live subscription still bound to retired source")
    if db.execute("""select 1 from jobs j join events e on e.id=j.event
        where e.source in (select value from json_each(:names))
        and j.sub not in (select value from json_each(:ids))
        and j.state in ('ready','new','sending') limit 1""", params).fetchone():
        raise ValueError("resolve pending delivery on surviving subscription first")

    for name in json.loads(source_list):
        row = db.execute("select * from sources where name=?", (name,)).fetchone()
        if row is None:
            if not db.execute("select 1 from archived_sources where name=?", (name,)).fetchone():
                raise ValueError(f"unknown source: {name}")
            continue
        db.execute("insert into archived_sources values(?,?,?)", (name, at, source_config(row)))

    db.execute("""insert or ignore into archived_sub_versions
        select v.sub,v.revision,v.at,v.scope,v.sources,v.tier,v.exact,v.outgoing_since from sub_versions v
        where v.sub in (select value from json_each(:ids)) or exists (
          select 1 from json_each(v.sources) j where j.value in (select value from json_each(:names)))""", params)
    db.execute("""insert or ignore into archived_routes
        select j.value,s.id,v.revision,s.thread,s.name from sub_versions v join subs s on s.id=v.sub,
        json_each(v.sources) j where j.value in (select value from json_each(:names))
        or s.id in (select value from json_each(:ids))""", params)
    db.execute("""insert or replace into archived_receipts
        select j.event,j.sub,e.source,e.native,e.ts,s.thread,s.name,j.state,j.changed
        from jobs j join events e on e.id=j.event join subs s on s.id=j.sub
        where e.source in (select value from json_each(:names))
        or j.sub in (select value from json_each(:ids))""", params)
    db.execute("delete from subs where id in (select value from json_each(:ids))", params)
    db.execute("delete from sources where name in (select value from json_each(:names))", params)
