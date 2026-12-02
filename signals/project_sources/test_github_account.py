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
