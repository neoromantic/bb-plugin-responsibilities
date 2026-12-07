"""Read one Linear team's issue changes and new comments with the operator's own API key."""

import json
import os
import sys
from pathlib import Path
from datetime import datetime, timezone
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from recovery import Failure, adapter_errors

TEAM = ""
EMAIL = ""


def query(text, variables):
    if not os.environ.get("LINEAR_API_KEY"):
        raise Failure("config")
    req = Request(
        "https://api.linear.app/graphql",
        data=json.dumps({"query": text, "variables": variables}).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": os.environ["LINEAR_API_KEY"],
        },
    )
    with urlopen(req, timeout=15) as response:
        payload = json.load(response)
    if payload.get("errors"):
        codes = {e.get("extensions", {}).get("code") for e in payload["errors"]}
        if codes & {"RATELIMITED", "RATE_LIMITED"}:
            raise Failure("rate_limit")
        if codes & {"UNAUTHENTICATED", "FORBIDDEN", "AUTHENTICATION_ERROR"}:
            raise Failure("auth")
        if "INTERNAL_SERVER_ERROR" in codes:
            raise Failure("upstream")
        if codes & {"GRAPHQL_VALIDATION_FAILED", "GRAPHQL_PARSE_FAILED"}:
            raise Failure("schema")
        raise Failure("unknown")
    return payload["data"]


def check(req):
    old = req["cursor"] or {}
    since, until = old.get("since", req["now"] - 30), old.get("until", req["now"])
    # The viewer check prevents accidentally reading the workspace as a bot.
    comments = old.get("stage") == "comments"
    field = "comments" if comments else "issues"
    common = "id identifier title url state{name} assignee{name}"
    selection = (
        "id body createdAt user{name} issue{" + common + "}"
        if comments
        else common + " updatedAt"
    )
    date = "createdAt" if comments else "updatedAt"
    team = f'team:{{key:{{eq:{json.dumps(TEAM)}}}}}'
    team = f"issue:{{{team}}}" if comments else team
    text = (
        "query($lo:DateTimeOrDuration!,$hi:DateTimeOrDuration!,$after:String,$n:Int!)"
        "{viewer{email} "
        + field
        + "(first:$n,after:$after,filter:{"
        + team
        + ","
        + date
        + ":{gte:$lo,lt:$hi}}){nodes{"
        + selection
        + "} pageInfo{endCursor hasNextPage}}}"
    )

    def iso(t):
        return datetime.fromtimestamp(t, timezone.utc).isoformat()

    data = query(
        text,
        {
            "lo": iso(since - 60),
            "hi": iso(until),
            "after": old.get("page"),
            "n": req["limit"],
        },
    )
    if data["viewer"]["email"].lower() != EMAIL.lower():
        raise Failure("auth")
    rows = data[field]
    events = []
    for r in rows["nodes"]:
        issue = r["issue"] if comments else r
        # The issue line comes first, so several updates of one issue show it once.
        detail = (
            f"{issue['identifier']} {issue['title']} · {issue['state']['name']} · "
            f"{(issue.get('assignee') or {}).get('name','без владельца')}\n"
        )
        if comments:
            detail += f"{(r.get('user') or {}).get('name','')}: {r['body'][:900]}"
        else:
            detail += "Задача обновлена"
        events.append(
            {
                "id": r["id"] + "/" + r[date],
                "ref": issue["url"],
                "object": issue["identifier"],
                "text": detail,
                "time": int(
                    datetime.fromisoformat(r[date].replace("Z", "+00:00")).timestamp()
                ),
            }
        )
    if rows["pageInfo"]["hasNextPage"]:
        cursor = {
            **old,
            "since": since,
            "until": until,
            "page": rows["pageInfo"]["endCursor"],
        }
    elif not comments and req["cursor"] is not None:
        cursor = {"since": since, "until": until, "stage": "comments"}
    else:
        cursor = {"since": until}
    return {
        "cursor": cursor,
        "remoteRead": True,
        "events": events if req["cursor"] is not None else [],
        "more": "until" in cursor,
    }


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: linear.py TEAM_KEY VIEWER_EMAIL")
    TEAM, EMAIL = sys.argv[1:]
    with adapter_errors():
        print(json.dumps(check(json.load(sys.stdin))))
