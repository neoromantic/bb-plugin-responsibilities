"""Built-in adapters. stdin {cursor,now,limit}; stdout {cursor,events,more?}.

An event with "context": true is the owner's own message. Only a private Telegram message
marked "privateOutgoing" can also be judged for an interest that explicitly asks for it."""

import json
import re
from web import Text
from recovery import Failure, adapter_errors, process_reason
import subprocess
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path


def cli(*args):
    p = subprocess.run(args, capture_output=True, text=True, timeout=40)
    if p.returncode:
        raise Failure(process_reason(args, p.returncode, p.stderr))
    return json.loads(p.stdout)


# A muted group stays in view while the owner takes part in it.
ACTIVE = 14 * 86400
# An album is finished once the cache has received no message of it for this long.
SETTLE = 30
# Messages of one album are dated within seconds of each other. The window only bounds the lookup.
SPAN = 600
# An edited album is looked for among this many cache rows behind the cursor...
EDITED = 20000
# ...and only while the collector still keeps its event, so an old album is never delivered anew.
KEPT = 6 * 86400


def telegram(account, cursor, at, limit, *chats):
    """Private chats, unmuted groups and channels, mentions of the owner, and groups where the owner
    wrote within ACTIVE. Other chatter of muted groups and channels is skipped. Chat IDs select exactly
    that skipped chatter of those chats, so a plain source and a chat-list source never share a message.
    The owner's own messages pass the same filter as context.

    An album, the messages of one chat with one groupedId, is one event with every caption. It is
    emitted at its newest cached row once the cache has received no message of it for SETTLE seconds;
    until then the cursor waits before that row. An album comes again under the same ID, marked
    "replace", when a message of it is cached later or edited in place: an edit keeps its cache row,
    behind the cursor, so albums edited since the last read are looked up there by their update time."""
    if not all(re.fullmatch(r"-?[1-9][0-9]*", c) for c in chats):
        raise Failure("config")

    def rows_for(query):
        return cli("tg", "sql", "--account", account, "--query", query)["data"]["rows"]

    def private_outgoing(row):
        raw = f"{row}.raw_json"
        return f"""case when {row}.is_outgoing and c.type='private' then
            json_extract({raw},'$._')='message'
            and json_extract({raw},'$.viaBotId') is null
            and json_extract({raw},'$.viaBusinessBotId') is null
            and not coalesce(json_extract({raw},'$.fromScheduled'),0)
            and not coalesce(json_extract({raw},'$.offline'),0) end"""

    head = rows_for("select coalesce(max(rowid),0) as head from messages_cache")[0][
        "head"
    ]
    if cursor is None:
        return {"cursor": {"pos": head, "start": at, "seen": at * 1000}, "events": []}
    start = int(cursor["pos"])
    if head < start:
        raise ValueError("Telegram cache position reset")
    # groupedId exceeds what a JSON number keeps exactly: compare it inside SQLite, return it as text.
    select = f"""select m.rowid as pos,m.chat_id,m.message_id,m.date,m.is_outgoing,m.is_deleted,
          m.text,m.message_type,c.title,c.type,p.text as parent,{private_outgoing('m')} as eligible,
          coalesce(json_extract(c.raw_json,'$.notifySettings.muteUntil'),0) as mute_until,
          coalesce(json_extract(m.raw_json,'$.mentioned'),0) as mentioned,
          g.last_own_date as own_at,
          cast(json_extract(m.raw_json,'$.groupedId') as text) as album,
          case when json_extract(m.raw_json,'$.groupedId') is not null then (
            select json_group_array(json_object('pos',a.rowid,'message_id',a.message_id,
              'is_deleted',a.is_deleted,'text',a.text,'message_type',a.message_type,'cached',a.created_at/1000,
              'mentioned',coalesce(json_extract(a.raw_json,'$.mentioned'),0),'eligible',{private_outgoing('a')}))
            from messages_cache a where a.chat_id=m.chat_id and a.date between m.date-{SPAN} and m.date+{SPAN}
              and json_extract(a.raw_json,'$.groupedId')=json_extract(m.raw_json,'$.groupedId')) end as parts
          from messages_cache m left join chats_cache c on c.chat_id=m.chat_id
          left join group_participation g on g.chat_id=m.chat_id
          left join messages_cache p on p.chat_id=m.chat_id and p.message_id=m.reply_to_id"""

    def event(r, parts):
        parts = [p for p in parts if not p["is_deleted"]]
        if not parts or r["date"] < cursor["start"]:
            return None
        active = r["own_at"] is not None and r["own_at"] > at - ACTIVE
        quiet = (
            r["type"] not in (None, "private")
            and r["mute_until"] > at
            and not any(p["mentioned"] for p in parts)
            and not active
        )
        if not (quiet and str(r["chat_id"]) in chats if chats else not quiet):
            return None
        texts = [p["text"] for p in parts if p["text"]]
        ref = f"{r['chat_id']}/{next((p for p in parts if p['text']), parts[0])['message_id']}"
        if r["album"]:
            kinds = Counter(p["message_type"] for p in parts)
            holds = ", ".join(f"{n} {kind}{'s' if n > 1 else ''}" for kind, n in kinds.items())
            body = "\n".join([*texts, f"[album: {holds}]"])
        else:
            body = r["text"] or "[" + r["message_type"] + "]"
        if r["parent"]:
            body += "\nВ ответ на: " + r["parent"][:240]
        return {
            "id": f"{r['chat_id']}/album/{r['album']}" if r["album"] else ref,
            "ref": ref,
            "object": str(r["chat_id"]),
            "time": r["date"],
            "text": (r["title"] or "") + "\n" + body,
            **({"context": True} if r["is_outgoing"] else {}),
            **({"privateOutgoing": True} if r["is_outgoing"] and all(p["eligible"] for p in parts) else {}),
            **({"replace": True} if r["album"] else {}),
        }

    def album(r):
        return sorted(json.loads(r["parts"]), key=lambda p: p["message_id"])

    rows = rows_for(f"{select} where m.rowid>{start} order by m.rowid limit {int(limit)}") if start < head else []
    events, pos, held = [], start, False
    for r in rows:
        parts = [r]
        if r["album"]:
            parts = album(r)
            if r["pos"] < max(p["pos"] for p in parts):
                pos = r["pos"]  # A newer row of the album carries all of it.
                continue
            if max(p["cached"] for p in parts) > at - SETTLE:
                held = True  # The album may still be arriving: read this row again next time.
                break
        pos = r["pos"]
        events.append(event(r, parts))
    edited = rows_for(f"""{select} where m.rowid<={start} and m.rowid in (
          select (select max(b.rowid) from messages_cache b where b.chat_id=a.chat_id
                    and b.date between a.date-{SPAN} and a.date+{SPAN}
                    and json_extract(b.raw_json,'$.groupedId')=json_extract(a.raw_json,'$.groupedId'))
          from messages_cache a where a.rowid<={start} and a.rowid>{start - EDITED} and a.is_edited=1
            and a.updated_at>{int(cursor.get("seen", at * 1000))} and a.date>{at - KEPT}
            and json_extract(a.raw_json,'$.groupedId') is not null)
        order by m.rowid desc""")
    # After a long pause many albums may have been edited; the newest that pass the filter go first.
    events += [e for e in (event(r, album(r)) for r in edited) if e][:64]
    return {
        # Edits of the last seconds are read twice; the collector takes a repeated text as nothing new.
        "cursor": {**cursor, "pos": pos, "seen": at * 1000 - 5000},
        "more": not held and len(rows) == limit,
        "events": [e for e in events if e],
    }


def mail_excerpt(body):
    if re.search(r"<(?:html|div|table|p|body|br|style|span)\b", body, re.I):
        parser = Text()
        parser.feed(body)
        body = " ".join(parser.parts)
    return " ".join(body.split())[:1600]


def gmail(account, cursor, at, limit, cases=None):
    if cursor is None:
        return {"cursor": {"since": at}, "events": []}
    # A stable bounded time window survives sleep and pagination. A short overlap covers indexing delay.
    end = cursor.get("until", at)
    if end <= cursor["since"]:
        return {"cursor": cursor, "events": []}
    from gmail_context import rules_for, search_filter, describe

    try:
        rules = rules_for(account, cases)
    except (OSError, KeyError, ValueError):
        raise Failure("config") from None
    window = cursor["since"] - (121 if rules else 90)
    query = f"in:anywhere {search_filter(rules)} after:{window} before:{end}"
    args = [
        "gog",
        "--account",
        account,
        "--readonly",
        "--no-input",
        "--json",
        "gmail",
        "messages",
        "search",
        query,
        *(["--include-recipients"] if rules else []),
        "--include-body",
        "--max",
        str(min(32, limit)),
    ]
    if cursor.get("page"):
        args += ["--page", cursor["page"]]
    result = cli(*args)
    events = []
    for m in result["messages"] or []:
        ts = int(
            datetime.fromisoformat(
                m["internalDateIso"].replace("Z", "+00:00")
            ).timestamp()
        )
        description = describe(m, rules)
        if description is None:
            continue
        events.append(
            {
                "id": m["id"],
                "time": ts,
                "ref": m["id"],
                **({"object": m["threadId"]} if m.get("threadId") else {}),
                "text": "\n".join(
                    filter(None, [description, m.get("from"), m.get("subject"), mail_excerpt(m.get("body") or "")])
                ),
            }
        )
    page = result.get("nextPageToken")
    return {
        "cursor": {"since": cursor["since"], "until": end, "page": page}
        if page
        else {"since": end},
        "remoteRead": True,
        "more": bool(page),
        "events": events,
    }


def whatsapp(store, cursor, at, limit):
    cmd = [
        "wacli",
        "--store",
        str(Path(store).expanduser()),
        "--read-only",
        "--json",
        "messages",
    ]
    args = (
        ["--since", cursor["checkpoint"], "--limit", str(limit)]
        if cursor
        else ["--checkpoint"]
    )
    changes = cli(*cmd, "changes", *args)["data"]
    start = cursor["start"] if cursor else at
    events = []
    # Only new messages; the owner's own are context. Multiple upserts of one message share its native identity.
    latest = {(c["chat_jid"], c["msg_id"]): c for c in changes["changes"]}
    for (chat, mid), c in latest.items():
        ts = int(
            datetime.fromisoformat(c["message_time"].replace("Z", "+00:00")).timestamp()
        )
        if c["operation"] != "upsert" or ts < start:
            continue
        m = cli(*cmd, "show", "--chat", chat, "--id", mid)["data"]
        key = f"{chat}/{mid}"
        events.append(
            {
                "id": key,
                "time": ts,
                "ref": key,
                "object": chat,
                "text": (m.get("ChatName") or chat)
                + "\n"
                + (
                    m.get("DisplayText")
                    or m.get("Text")
                    or m.get("MediaType")
                    or "[сообщение]"
                ),
                **({"context": True} if m["FromMe"] else {}),
            }
        )
    return {
        "cursor": {"checkpoint": changes["next_checkpoint"], "start": start},
        "more": changes["has_more"],
        "events": events,
    }


if __name__ == "__main__":
    with adapter_errors():
        req = json.load(sys.stdin)
        kind, target, *rest = sys.argv[1:]
        fn = {"gmail": gmail, "tg": telegram, "wa": whatsapp}[kind]
        print(
            json.dumps(
                fn(target, req["cursor"], req["now"], req["limit"], *rest), ensure_ascii=False
            )
        )
