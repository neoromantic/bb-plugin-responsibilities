"""One authenticated GitHub inbox. A weekly search reconciles assigned repositories."""

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from recovery import Failure, PERMANENT, adapter_errors, http_reason, reason_for

LOGIN = ""
WEEK = 7 * 86400
INBOX = "notifications?all=true&per_page=50"
COMMENT = re.compile(
    r"https://api\.github\.com/(repos/[\w.-]+/[\w.-]+/(?:issues/comments|pulls/comments|pulls/\d+/reviews)/\d+)$"
)


def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def stamp(s):
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())


def github_env():
    # Keep gh on its locally selected account even if an automation inherited a CI token.
    return {
        k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GITHUB_TOKEN")
    }


def verify_account():
    selected = subprocess.run(
        ["gh", "config", "get", "user", "--host", "github.com"],
        env=github_env(),
        capture_output=True,
        text=True,
        timeout=5,
    )
    if selected.returncode or selected.stdout.strip() != LOGIN:
        raise Failure("auth")


class GitHubHTTP(Failure):
    def __init__(self, status):
        super().__init__(http_reason(status))
        self.status = status


def api(path, *args):
    run = subprocess.run(
        ["gh", "api", "--hostname", "github.com", "--include", path, *args],
        env=github_env(),
        capture_output=True,
        text=True,
        timeout=16,
    )
    head, _, body = run.stdout.partition("\n\n")
    lines = head.splitlines()
    if not lines or not re.match(r"HTTP/\S+ \d{3}\b", lines[0]):
        if "gh auth login" in run.stderr:
            raise Failure("auth")
        raise Failure("network")
    status = int(lines[0].split()[1])
    headers = dict(
        (k.lower(), v.strip())
        for k, v in (line.split(":", 1) for line in lines[1:] if ":" in line)
    )
    if status == 304:
        return status, headers, None  # gh exits 1 on a valid conditional GET.
    if run.returncode or status != 200:
        if status == 403 and (headers.get("x-ratelimit-remaining") == "0" or "retry-after" in headers):
            raise Failure("rate_limit")
        raise GitHubHTTP(status)
    return status, headers, json.loads(body)


def human(login):
    return login and login != LOGIN and not login.endswith("[bot]")


def notification(row):
    subject = row["subject"]
    title = subject["title"]
    if subject["type"] == "CheckSuite" and re.search(
        r"workflow run (?:succeeded|skipped|cancelled)\b", title, re.I
    ):
        return None
    repo = row["repository"]["full_name"]
    url = subject.get("url") or ""
    comment = COMMENT.fullmatch(subject.get("latest_comment_url") or "")
    item = re.fullmatch(
        r"https://api\.github\.com/repos/[\w.-]+/[\w.-]+/(issues|pulls)/(\d+)", url
    )
    ref = f"https://github.com/notifications?query=repo%3A{repo}"
    if item:
        ref = f"https://github.com/{repo}/{'pull' if item[1]=='pulls' else 'issues'}/{item[2]}"
    return {
        "id": f"notification/{row['id']}/{row['updated_at']}",
        "time": stamp(row["updated_at"]),
        "ref": ref,
        # An issue or pull request by its number, anything else by its kind: `owner/repo/*` is one repository.
        "object": f"{repo}/{item[2] if item else subject['type']}",
        "text": f"{repo} · {subject['type']} · {title}\nПричина уведомления GitHub: {row['reason']}.",
        "comment": comment[1] if comment else None,
        "issue": ref if item else None,
    }


def drain(c, limit, fetch):
    events = []
    remaining = c.pop("pending", [])
    lookups = 0
    while remaining and len(events) < limit:
        item = remaining[0]
        if item["comment"] and lookups >= 3:
            break
        remaining.pop(0)
        # An item queued by an earlier version has no object.
        e = {k: item[k] for k in ("id", "time", "ref", "object", "text") if k in item}
        if item["comment"]:
            lookups += 1
            try:
                _, _, comment = fetch(item["comment"])
            except GitHubHTTP as err:
                if err.status not in (403, 404, 410):
                    raise
                e["text"] += " Текст комментария недоступен."
            else:
                login = (comment.get("user") or {}).get("login")
                e["text"] += (
                    f"\nПоследний комментарий @{login}: "
                    + (comment.get("body") or "")[:900]
                )
                e["ref"] = comment.get("html_url") or e["ref"]
        if item["issue"]:
            c["seen"][item["issue"]] = max(c["seen"].get(item["issue"], 0), e["time"])
        events.append(e)
    if remaining:
        c["pending"] = remaining
    return events


def inbox(c, req, fetch):
    window = c.get("window")
    path = INBOX
    headers = []
    if window:
        path += "&" + urlencode(
            {
                "since": iso(window["min"] - 1),
                "before": iso(window["max"] + 1),
                "page": window["page"],
            }
        )
    elif c.get("etag"):
        headers = ["-H", "If-None-Match: " + c["etag"]]
    status, h, rows = fetch(path, *headers)
    now = req["now"]
    if not window:
        c["next_head"] = now + max(60, int(h.get("x-poll-interval", 60)))
    if status == 304:
        return []
    if not window:
        c["etag"] = h.get("etag")
    lo = window["min"] if window else c["since"]
    hi = window["max"] if window else max([lo] + [stamp(r["updated_at"]) for r in rows])
    # At equal timestamps, a second thread can become visible in the next response.
    boundary = set(c.get("boundary", []))
    c["pending"] = []
    newest = set(c.get("new_boundary", [])) if window else set()
    for row in rows:
        t = stamp(row["updated_at"])
        if t == hi:
            newest.add(row["id"])
        if lo <= t <= hi and not (t == lo and row["id"] in boundary):
            item = notification(row)
            if item:
                c["pending"].append(item)
    has_next = 'rel="next"' in h.get("link", "")
    overflow = has_next and rows and min(stamp(r["updated_at"]) for r in rows) >= lo
    if not window and overflow:
        # Restart pagination on a bounded result set. Do not emit this provisional head twice.
        c["pending"] = []
        c["window"] = {"min": lo, "max": hi, "page": 1}
        c["new_boundary"] = []
    elif window and has_next:
        c["window"] = {**window, "page": window["page"] + 1}
        c["new_boundary"] = sorted(newest)
    else:
        c.pop("window", None)
        c.pop("new_boundary", None)
        c["since"] = hi
        c["boundary"] = sorted(newest | (boundary if hi == lo else set()))
    return drain(c, req["limit"], fetch)


QUERY = Path(__file__).with_name("github_open_work.graphql")
REPOS = None


def open_work(c, req, fetch):
    now = req["now"]
    audit = c["audit"]
    lo, hi = audit["since"], audit.get("until", min(now, audit["since"] + WEEK))
    repos = REPOS.read_text().split()
    search = (
        " ".join("repo:" + r for r in repos)
        + f" is:open updated:{iso(lo)}..{iso(hi)} sort:updated-asc"
    )
    args = [
        "-f",
        "query=" + QUERY.read_text(),
        "-f",
        "q=" + search,
        "-F",
        f"n={min(32,req['limit'])}",
    ]
    if audit.get("page"):
        args += ["-f", "page=" + audit["page"]]
    _, _, response = fetch("graphql", *args)
    if response.get("errors"):
        raise Failure("unknown")
    if response["data"]["viewer"]["login"] != LOGIN:
        raise Failure("auth")
    result = response["data"]["search"]
    if result["issueCount"] > 1000:
        if hi - lo <= 1:
            raise RuntimeError("GitHub search limit exceeded in one second")
        c["audit"] = {"since": lo, "until": (lo + hi) // 2}
        return []
    events = []
    for r in result["nodes"]:
        comment = (r["comments"]["nodes"] or [{}])[-1]
        review = (r.get("reviews", {}).get("nodes") or [{}])[-1]
        activity = max(
            (r, comment, review),
            key=lambda x: x.get("submittedAt") or x.get("createdAt") or "",
        )
        when = stamp(activity.get("submittedAt") or activity["createdAt"])
        actor = (activity.get("author") or {}).get("login")
        commit = (r.get("commits", {}).get("nodes") or [{}])[-1].get("commit") or {}
        checks = (commit.get("statusCheckRollup") or {}).get("state")
        failed = checks in ("ERROR", "FAILURE")
        unseen = human(actor) and lo <= when <= hi and c["seen"].get(r["url"], 0) < when
        if not (unseen or failed):
            continue
        repo = r["repository"]["nameWithOwner"]
        detail = []
        if unseen:
            detail.append(f"последнее обращение @{actor}: " + (activity.get("bodyText") or "")[:750])
        if failed:
            detail.append("проверки текущего коммита: " + checks)
        key = f"{repo}/{r['number']}/{when if unseen else ''}/{commit.get('oid','') if failed else ''}"
        events.append(
            {
                "id": "weekly/" + key,
                "ref": r["url"],
                "object": f"{repo}/{r['number']}",
                "time": now,
                # The first line matches the notifications of the same issue or pull request.
                "text": f"{repo} · {'PullRequest' if 'reviews' in r else 'Issue'} · {r['title']}\n"
                f"Недельная сверка #{r['number']}: " + " · ".join(detail),
            }
        )
    if result["pageInfo"]["hasNextPage"]:
        c["audit"] = {"since": lo, "until": hi, "page": result["pageInfo"]["endCursor"]}
    else:
        c["audit"] = {"since": hi}
        c["seen"] = {k: v for k, v in c["seen"].items() if v >= hi - 86400}
    return events


def check(req, fetch=api):
    now = req["now"]
    c = req["cursor"]
    if c is None:
        if fetch("user")[2]["login"] != LOGIN:
            raise Failure("auth")
        _, h, rows = fetch(INBOX)
        c = {
            "since": now,
            "boundary": [r["id"] for r in rows if stamp(r["updated_at"]) == now],
            "etag": h.get("etag"),
            "next_head": now + max(60, int(h.get("x-poll-interval", 60))),
            "seen": {},
            "audit": {"since": now},
        }
        return {"cursor": c, "events": []}
    if c.get("pending"):
        events = drain(c, req["limit"], fetch)
    elif c.get("window"):
        events = inbox(c, req, fetch)
    elif REPOS and now >= c["audit"]["since"] + WEEK and c.get("next_audit_try", 0) <= now:
        # A failed reconciliation must not starve notifications.
        try:
            events = open_work(c, req, fetch)
        except (RuntimeError, subprocess.TimeoutExpired) as exc:
            reason = reason_for(exc)
            if reason in PERMANENT:
                raise
            c["audit_error"] = reason
            c["next_audit_try"] = now + 900
            events = []
        else:
            c.pop("audit_error", None)
            c.pop("next_audit_try", None)
    elif now >= c["next_head"]:
        events = inbox(c, req, fetch)
    else:
        events = []
    return {
        "cursor": c,
        "events": events,
        "more": bool(
            c.get("pending")
            or c.get("window")
            or (c["audit"].get("until") and not c.get("next_audit_try"))
        ),
    }


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit("usage: github_account.py LOGIN [REPOSITORY_LIST]")
    LOGIN = sys.argv[1]
    REPOS = Path(sys.argv[2]) if len(sys.argv) == 3 else None
    with adapter_errors():
        verify_account()
        print(json.dumps(check(json.load(sys.stdin))))
