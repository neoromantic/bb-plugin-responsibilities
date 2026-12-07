from pathlib import Path
import tempfile
import unittest
import unittest.mock
from unittest.mock import Mock
import github_account as gh


def note(i, t, title="Input broken", kind="Issue"):
    return {
        "id": str(i),
        "updated_at": gh.iso(t),
        "reason": "mention",
        "subject": {
            "type": kind,
            "title": title,
            "url": f"https://api.github.com/repos/example/private/issues/{i}",
        },
        "repository": {"full_name": "example/private"},
    }


class AccountTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(unittest.mock.patch.object(gh, "LOGIN", "octo-owner"))
        self.cursor = {
            "since": 100,
            "etag": "tag",
            "next_head": 120,
            "seen": {},
            "audit": {"since": 100},
            "boundary": [],
        }

    def tick(self, reply, now=200, limit=64):
        fetch = Mock(side_effect=reply)
        result = gh.check({"now": now, "limit": limit, "cursor": self.cursor}, fetch)
        self.cursor = result["cursor"]
        return result, fetch

    def test_quiet_account_one_conditional_get_and_poll_interval(self):
        r, fetch = self.tick([(304, {"x-poll-interval": "900"}, None)])
        fetch.assert_called_once_with(gh.INBOX, "-H", "If-None-Match: tag")
        self.assertEqual(r["events"], [])
        r, fetch = self.tick([], now=201)
        fetch.assert_not_called()

    def test_equal_timestamp_and_normal_ci(self):
        a = note(20, 120)
        b = note(21, 120, "ci workflow run succeeded for main branch", "CheckSuite")
        r, _ = self.tick([(200, {"etag": "v2"}, [a, b])])
        self.assertEqual(len(r["events"]), 1)
        r, _ = self.tick([(200, {"etag": "v3"}, [a, b, note(22, 120)])], now=300)
        self.assertEqual([e["id"].split("/")[1] for e in r["events"]], ["22"])

    def test_overflow_restarts_in_bounded_window(self):
        r, _ = self.tick([(200, {"link": '<x>; rel="next"'}, [note(8, 150)])])
        self.assertTrue(r["more"])
        self.assertFalse(r["events"])
        r, fetch = self.tick([(200, {"link": '<x>; rel="next"'}, [note(8, 150)])])
        self.assertIn("before=", fetch.call_args.args[0])
        r, _ = self.tick([(200, {}, [note(7, 101)])])
        self.assertEqual(self.cursor["since"], 150)
        self.assertFalse(r["more"])

    def test_comments_budget_and_readable_private_ref(self):
        items = [note(i, 150 + i) for i in range(5)]
        for row in items:
            row["subject"][
                "latest_comment_url"
            ] = "https://api.github.com/repos/example/private/issues/comments/1234"
        detail = (
            200,
            {},
            {
                "user": {"login": "writer"},
                "body": "Please review",
                "html_url": "https://github.com/example/private/issues/2#issuecomment-1234",
            },
        )
        r, f = self.tick([(200, {}, items), detail, detail, detail])
        self.assertEqual(f.call_count, 4)
        self.assertEqual(len(r["events"]), 3)
        r, f = self.tick([detail, detail])
        self.assertEqual(f.call_count, 2)
        self.assertFalse(r["more"])
        self.assertIn("Please review", r["events"][0]["text"])

    def test_object_is_the_issue_or_the_kind_within_the_repository(self):
        pull = note(31, 150, "Add export", "PullRequest")
        pull["subject"]["url"] = "https://api.github.com/repos/example/private/pulls/31"
        release = note(32, 151, "v2.0", "Release")
        release["subject"]["url"] = "https://api.github.com/repos/example/private/releases/900"
        r, _ = self.tick([(200, {}, [note(30, 149), pull, release])])
        self.assertEqual(
            [(e["object"], e["ref"]) for e in r["events"]],
            [
                ("example/private/30", "https://github.com/example/private/issues/30"),
                ("example/private/31", "https://github.com/example/private/pull/31"),
                ("example/private/Release", "https://github.com/notifications?query=repo%3Aexample/private"),
            ],
        )
        self.assertEqual(r["events"][1]["text"].split("\n")[0], "example/private · PullRequest · Add export")

    def test_item_queued_before_objects_still_drains(self):
        self.cursor["pending"] = [{"id": "notification/1/x", "time": 150, "ref": "https://github.com/example/private",
                                   "text": "example/private · Release · v1", "comment": None, "issue": None}]
        r, fetch = self.tick([])
        fetch.assert_not_called()
        self.assertEqual(r["events"], [{"id": "notification/1/x", "time": 150, "text": "example/private · Release · v1",
                                        "ref": "https://github.com/example/private"}])

    def test_weekly_item_shares_the_line_and_object_of_its_notifications(self):
        repos = tempfile.NamedTemporaryFile("w", suffix=".txt")
        self.addCleanup(repos.close)
        repos.write("example/private")
        repos.flush()
        patcher = unittest.mock.patch.object(gh, "REPOS", Path(repos.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        pull = note(31, 150, "Add export", "PullRequest")
        pull["subject"]["url"] = "https://api.github.com/repos/example/private/pulls/31"
        seen, _ = self.tick([(200, {}, [pull])])
        node = {
            "number": 31, "title": "Add export", "url": "https://github.com/example/private/pull/31",
            "createdAt": gh.iso(90), "bodyText": "", "author": {"login": "octo-owner"},
            "repository": {"nameWithOwner": "example/private"},
            "comments": {"nodes": [{"createdAt": gh.iso(gh.WEEK), "bodyText": "Any news?", "author": {"login": "writer"}}]},
            "reviews": {"nodes": []},
            "commits": {"nodes": [{"commit": {"oid": "abc", "statusCheckRollup": {"state": "FAILURE"}}}]},
        }
        search = {"data": {"viewer": {"login": "octo-owner"},
                           "search": {"issueCount": 1, "pageInfo": {"hasNextPage": False}, "nodes": [node]}}}
        weekly, _ = self.tick([(200, {}, search)], now=gh.WEEK + 150)
        self.assertEqual(
            weekly["events"],
            [{"id": f"weekly/example/private/31/{gh.WEEK}/abc", "ref": node["url"], "object": "example/private/31",
              "time": gh.WEEK + 150,
              "text": "example/private · PullRequest · Add export\n"
              "Недельная сверка #31: последнее обращение @writer: Any news? · проверки текущего коммита: FAILURE"}],
        )
        self.assertEqual(
            {(e["object"], e["text"].split("\n")[0]) for e in seen["events"] + weekly["events"]},
            {("example/private/31", "example/private · PullRequest · Add export")},
        )

    def test_weekly_search_is_single_query_and_recovers_after_outage(self):
        repos = tempfile.NamedTemporaryFile("w", suffix=".txt")
        self.addCleanup(repos.close)
        repos.write("example/one example/two")
        repos.flush()
        self.enterContext(unittest.mock.patch.object(gh, "REPOS", Path(repos.name)))
        r, f = self.tick([RuntimeError("unavailable")], now=gh.WEEK + 150)
        self.assertEqual(f.call_count, 1)
        self.assertEqual(r["events"], [])
        self.assertEqual(r["cursor"]["audit_error"], "unknown")
        r, f = self.tick([(304, {}, None)], now=gh.WEEK + 151)
        self.assertEqual(f.call_args.args[0], gh.INBOX)

    def test_no_historical_storm_on_bootstrap(self):
        self.cursor = None
        r, f = self.tick(
            [(200, {}, {"login": "octo-owner"}), (200, {"etag": "v"}, [note(1, 110)])]
        )
        self.assertEqual(f.call_count, 2)
        self.assertFalse(r["events"])
        self.assertEqual(self.cursor["since"], 200)
