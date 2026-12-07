"""Built-in adapters. stdin {cursor,now,limit}; stdout {cursor,events,more?}."""

import json
import re
from web import Text
from recovery import Failure, adapter_errors, process_reason
import subprocess
import sys
from datetime import datetime
from pathlib import Path


def cli(*args):
    p = subprocess.run(args, capture_output=True, text=True, timeout=40)
    if p.returncode:
        raise Failure(process_reason(args, p.returncode, p.stderr))
    return json.loads(p.stdout)


def telegram(account, cursor, at, limit):
    def rows_for(query):
        return cli("tg", "sql", "--account", account, "--query", query)["data"]["rows"]

    head = rows_for("select coalesce(max(rowid),0) as head from messages_cache")[0][
        "head"
    ]
    if cursor is None:
        return {"cursor": {"pos": head, "start": at}, "events": []}
    pos = int(cursor["pos"])
    if head < pos:
        raise ValueError("Telegram cache position reset")
    if pos == head:
        return {"cursor": cursor, "more": False, "events": []}
    rows = rows_for(f"""select m.rowid as pos,m.chat_id,m.message_id,m.date,m.is_outgoing,m.is_deleted,
          m.text,m.message_type,c.title,p.text as parent from messages_cache m left join chats_cache c on c.chat_id=m.chat_id
          left join messages_cache p on p.chat_id=m.chat_id and p.message_id=m.reply_to_id
          where m.rowid>{pos} order by m.rowid limit {int(limit)}""")
    events = []
    for r in rows:
        if r["is_deleted"] or r["is_outgoing"] or r["date"] < cursor["start"]:
            continue
        key = f"{r['chat_id']}/{r['message_id']}"
        body = r["text"] or "[" + r["message_type"] + "]"
        if r["parent"]:
            body += "\nВ ответ на: " + r["parent"][:240]
        events.append(
            {
                "id": key,
                "ref": key,
                "object": str(r["chat_id"]),
                "time": r["date"],
                "text": (r["title"] or "") + "\n" + body,
            }
        )
    return {
        "cursor": {**cursor, "pos": rows[-1]["pos"] if rows else cursor["pos"]},
        "more": len(rows) == limit,
        "events": events,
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
    # Only new incoming messages. Multiple upserts of one message share its native identity.
    latest = {(c["chat_jid"], c["msg_id"]): c for c in changes["changes"]}
    for (chat, mid), c in latest.items():
        ts = int(
            datetime.fromisoformat(c["message_time"].replace("Z", "+00:00")).timestamp()
        )
        if c["operation"] != "upsert" or ts < start:
            continue
        m = cli(*cmd, "show", "--chat", chat, "--id", mid)["data"]
        if m["FromMe"]:
            continue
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
        kind, target, *cases = sys.argv[1:]
        fn = {"gmail": gmail, "tg": telegram, "wa": whatsapp}[kind]
        print(
            json.dumps(
                fn(target, req["cursor"], req["now"], req["limit"], *cases), ensure_ascii=False
            )
        )
