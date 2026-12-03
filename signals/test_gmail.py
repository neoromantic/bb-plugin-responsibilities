import unittest

from gmail_context import describe


class GmailExceptions(unittest.TestCase):
    def setUp(self):
        self.bank = dict(case="Bank", threads=["b"], sent=True, new_trash=False,
                         contacts=["bank.example"], terms=[])
        self.pilot = dict(case="Pilot", threads=["p"], sent=False, new_trash=True,
                          contacts=["pilot@example.org"], terms=["pilot.example"])

    def classify(self, rule, *labels, threadId="other", **fields):
        return describe(dict(labels=labels, threadId=threadId, **fields), [rule])

    def test_sent_partner_but_no_unrelated_sent_mail(self):
        self.assertIn("известная ветка", self.classify(self.bank, "SENT", threadId="b"))
        self.assertIn("контакт проекта", self.classify(self.bank, "SENT", cc="Jo <jo@bank.example>"))
        self.assertIsNone(self.classify(self.bank, "SENT", to="x@notbank.example"))
        self.assertIsNone(self.classify(self.pilot, "SENT", threadId="p"))
        self.assertIsNone(self.classify(self.bank, "DRAFT", threadId="b"))

    def test_spam_trash_and_delivery_failure(self):
        for label in ("SPAM", "TRASH"):
            self.assertIn("известная ветка", self.classify(self.pilot, label, threadId="p"))
            self.assertIn("упоминание проекта", self.classify(self.pilot, label, subject="Re: pilot.example"))
            self.assertIn("возврат", self.classify(self.pilot, label, subject="Undeliverable",
                                                   body="Failed to reach pilot@example.org"))
            self.assertIsNone(self.classify(self.pilot, label, subject="Newsletter"))
        self.assertIsNone(self.classify(self.bank, "TRASH", to="x@bank.example"))
        self.assertIn("известная ветка", self.classify(self.bank, "TRASH", threadId="b"))
        self.assertEqual(self.classify(self.pilot, "INBOX", subject="A new topic"), "")
