import unittest
from unittest.mock import patch

import linear


class Sources(unittest.TestCase):
    def test_linear_comment_page(self):
        r = {
            "cursor": {"since": 10, "until": 20, "stage": "comments"},
            "now": 30,
            "limit": 5,
        }
        data = {
            "viewer": {"email": "Owner@Example.org"},
            "comments": {"nodes": [], "pageInfo": {"hasNextPage": False}},
        }
        with patch.object(linear, "query", return_value=data), patch.object(linear, "EMAIL", "owner@example.org"):
            self.assertEqual(
                linear.check(r), {"cursor": {"since": 20}, "events": [], "more": False, "remoteRead": True}
            )
