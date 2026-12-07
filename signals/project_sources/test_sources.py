import unittest
from unittest.mock import patch

import linear

ISSUE = {
    "id": "i1",
    "identifier": "ENG-12",
    "title": "Login fails",
    "url": "https://linear.app/example/issue/ENG-12/login-fails",
    "state": {"name": "In Progress"},
    "assignee": {"name": "Ann"},
}


class Sources(unittest.TestCase):
    def check(self, request, **data):
        data = {"viewer": {"email": "Owner@Example.org"}, **data}
        with patch.object(linear, "query", return_value=data), patch.object(linear, "EMAIL", "owner@example.org"):
            return linear.check({"now": 30, "limit": 5, **request})

    def test_linear_comment_page(self):
        self.assertEqual(
            self.check(
                {"cursor": {"since": 10, "until": 20, "stage": "comments"}},
                comments={"nodes": [], "pageInfo": {"hasNextPage": False}},
            ),
            {"cursor": {"since": 20}, "events": [], "more": False, "remoteRead": True},
        )

    def test_linear_updates_of_one_issue_share_its_line_and_object(self):
        changed = self.check(
            {"cursor": {"since": 10}},
            issues={"nodes": [{**ISSUE, "updatedAt": "2026-12-01T10:00:00.000Z"}], "pageInfo": {"hasNextPage": False}},
        )
        comment = {"id": "c1", "body": "Reproduced on staging", "createdAt": "2026-12-01T10:05:00.000Z",
                   "user": {"name": "Bob"}, "issue": ISSUE}
        commented = self.check(
            {"cursor": changed["cursor"]},
            comments={"nodes": [comment], "pageInfo": {"hasNextPage": False}},
        )
        self.assertEqual(changed["cursor"], {"since": 10, "until": 30, "stage": "comments"})
        self.assertEqual(
            changed["events"] + commented["events"],
            [
                {"id": "i1/2026-12-01T10:00:00.000Z", "ref": ISSUE["url"], "object": "ENG-12", "time": 1796119200,
                 "text": "ENG-12 Login fails · In Progress · Ann\nЗадача обновлена"},
                {"id": "c1/2026-12-01T10:05:00.000Z", "ref": ISSUE["url"], "object": "ENG-12", "time": 1796119500,
                 "text": "ENG-12 Login fails · In Progress · Ann\nBob: Reproduced on staging"},
            ],
        )
