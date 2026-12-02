"""Example source: watch visible text on one URL with conditional HTTP requests."""

import hashlib
import json
import sys
from recovery import adapter_errors
from html.parser import HTMLParser
from urllib.error import HTTPError
from urllib.request import Request, urlopen


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, data):
        if not self.hidden and data.strip():
            self.parts.append(" ".join(data.split()))


def check(url, req):
    old = req["cursor"] or {}
    headers = {
        k: old[v]
        for k, v in (("If-None-Match", "etag"), ("If-Modified-Since", "modified"))
        if old.get(v)
    }
    try:
        response = urlopen(Request(url, headers=headers), timeout=15)
    except HTTPError as exc:
        if exc.code == 304 and old:
            return {"cursor": old, "events": [], "remoteRead": True}
        raise
    with response:
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("page larger than 2 MB")
        text = raw.decode(
            response.headers.get_content_charset() or "utf-8", errors="replace"
        )
        parser = Text()
        parser.feed(text)
        parts = parser.parts
        tag = hashlib.sha256("\n".join(parts).encode()).hexdigest()
        recent = old.get("revision", 0) + int(tag != old.get("hash"))
        cursor = {
            "etag": response.headers.get("ETag"),
            "modified": response.headers.get("Last-Modified"),
            "hash": tag,
            "revision": recent,
        }
    # Conditional requests usually stop at 304. Comparing blocks takes linear time.
    previous = old.get("parts", [])
    before, after = set(previous), set(parts)
    delta = [part for part in parts if part not in before]
    delta.extend("− " + part for part in previous if part not in after)
    cursor["parts"] = parts[:2000]
    events = (
        []
        if not old or old["hash"] == tag
        else [
            {
                "id": str(recent),
                "ref": url,
                "time": req["now"],
                "text": url + "\n" + "\n".join(delta)[:1600],
            }
        ]
    )
    return {"cursor": cursor, "events": events, "remoteRead": True}


if __name__ == "__main__":
    with adapter_errors():
        print(json.dumps(check(sys.argv[1], json.load(sys.stdin))))
