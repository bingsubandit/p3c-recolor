"""Tests for tools/pages_guard.py (Pages publish rules, fail closed, catch-up dispatch). No network."""

import importlib.util
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "pg", os.path.join(HERE, "..", "pages_guard.py")
)
pg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pg)

REPO = "o/r"
quiet = lambda *_: None


class Api:
    """Fake gh api: `rel` maps 'A...B' to a compare status; `ci` is the set of shas with a successful CI run."""

    def __init__(self, rel=None, ci=(), head="H", pending=()):
        self.rel, self.ci, self.head, self.pending = (
            rel or {},
            set(ci),
            head,
            set(pending),
        )
        self.calls = []

    def __call__(self, path, *a, **k):
        self.calls.append(path)
        if "/compare/" in path:
            return {"status": self.rel[path.split("/compare/")[1]]}
        if "/commits/main" in path:
            return {"sha": self.head}
        if "workflows/ci.yml/runs" in path:
            sha = path.split("head_sha=")[1].split("&")[0]
            return {"total_count": int(sha in self.ci)}
        if "workflows/pages.yml/runs" in path:
            st = path.split("status=")[1].split("&")[0]
            return {"total_count": int(st in self.pending)}
        raise AssertionError(path)


class LiveSha(unittest.TestCase):
    def fetch(self, *responses):
        it = iter(responses)
        return lambda url: next(it)

    def test_404_allows_and_logs(self):
        logs = []
        self.assertIsNone(pg.live_sha(self.fetch((404, "")), "u", quiet, logs.append))
        self.assertTrue(any("404" in l for l in logs))

    def test_manifest_without_sha_is_allowed(self):
        self.assertIsNone(
            pg.live_sha(self.fetch((200, '{"buildId": "x"}')), "u", quiet, quiet)
        )

    def test_reads_the_sha(self):
        self.assertEqual(
            pg.live_sha(self.fetch((200, '{"sourceSha": "abc"}')), "u", quiet, quiet),
            "abc",
        )

    def test_other_errors_fail_closed(self):
        for bad in [(403, ""), (429, ""), (500, ""), (0, ""), (200, "<html>")]:
            with self.assertRaises(pg.GuardError, msg=str(bad)):
                pg.live_sha(lambda url, b=bad: b, "u", quiet, quiet)

    def test_transient_5xx_is_retried(self):
        n = []
        sha = pg.live_sha(
            self.fetch((503, ""), (0, ""), (200, '{"sourceSha": "abc"}')),
            "u",
            n.append,
            quiet,
        )
        self.assertEqual(sha, "abc")
        self.assertEqual(len(n), 2)


class Decide(unittest.TestCase):
    def go(self, api, live, event="workflow_run", chained=False):
        return pg.decide("S", event, chained, api, lambda: live, REPO, quiet)

    def test_descendant_of_live_publishes(self):
        ok, _ = self.go(Api({"S...main": "ahead", "L...S": "ahead"}), "L")
        self.assertTrue(ok)

    def test_older_than_live_is_skipped_at_recheck(self):
        # the pending-run replacement: the older sha's run reaches the deploy job after a newer one went live
        ok, why = self.go(Api({"S...main": "ahead", "L...S": "behind"}), "L")
        self.assertFalse(ok)
        self.assertIn("behind", why)

    def test_not_on_main(self):
        self.assertFalse(self.go(Api({"S...main": "diverged"}), "L")[0])

    def test_no_live_manifest_allows(self):
        self.assertTrue(self.go(Api({"S...main": "identical"}), None)[0])

    def test_identical_needs_a_manual_dispatch_and_not_a_catchup(self):
        rel = {"S...main": "identical", "L...S": "identical"}
        self.assertFalse(self.go(Api(rel), "L")[0])
        self.assertTrue(self.go(Api(rel, ci={"S"}), "L", "workflow_dispatch")[0])
        self.assertFalse(
            self.go(Api(rel, ci={"S"}), "L", "workflow_dispatch", chained=True)[0]
        )

    def test_dispatch_needs_ci(self):
        self.assertFalse(
            self.go(Api({"S...main": "ahead"}), None, "workflow_dispatch")[0]
        )


class Catchup(unittest.TestCase):
    def run_it(self, api, live, chained=False):
        sent = []
        got = pg.catchup(chained, api, lambda: live, sent.append, REPO, quiet)
        return got, sent

    def test_dispatches_the_newer_green_head(self):
        got, sent = self.run_it(Api({"L...H": "ahead"}, ci={"H"}), "L")
        self.assertEqual((got, sent), ("H", ["H"]))

    def test_first_deploy_dispatches(self):
        self.assertEqual(self.run_it(Api(ci={"H"}), None)[0], "H")

    def test_nothing_when_head_is_live_or_not_ahead_or_red_or_queued(self):
        self.assertIsNone(self.run_it(Api(ci={"H"}), "H")[0])
        self.assertIsNone(self.run_it(Api({"L...H": "behind"}, ci={"H"}), "L")[0])
        self.assertIsNone(self.run_it(Api({"L...H": "ahead"}), "L")[0])
        self.assertIsNone(
            self.run_it(Api({"L...H": "ahead"}, ci={"H"}, pending={"pending"}), "L")[0]
        )

    def test_a_catchup_run_never_dispatches(self):
        got, sent = self.run_it(Api({"L...H": "ahead"}, ci={"H"}), "L", chained=True)
        self.assertEqual((got, sent), (None, []))


if __name__ == "__main__":
    unittest.main()
