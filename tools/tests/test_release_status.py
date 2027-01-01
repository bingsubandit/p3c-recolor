"""Tests for the bullet parser of tools/release_status.py. Run: python3 -m unittest tools/tests/test_release_status.py"""

import importlib.util
import json
import os
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "release_status",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "release_status.py"),
)
rs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rs)


class Bullets(unittest.TestCase):
    def test_continuation_lines_are_joined(self):
        body = "- first line\n  continues here\n  and here\n- second\n"
        self.assertEqual(
            rs.bullets(body), ["first line continues here and here", "second"]
        )

    def test_nested_bullets_and_their_continuations_are_skipped(self):
        body = "- top\n  - nested\n    nested more\n  back to top?\n- next\n"
        self.assertEqual(rs.bullets(body), ["top", "next"])

    def test_after_marker_reads_the_following_list(self):
        body = "Intro\nIn progress:\n\n- a\n  b\n- c\n\nRemaining:\n\n- other\n"
        self.assertEqual(rs.bullets(body, "In progress:"), ["a b", "c"])

    def test_inline_value_does_not_collect_the_next_sections_bullets(self):
        body = "In progress: none.\n\nRemaining in stage 0:\n\n- the rehearsal\n"
        self.assertEqual(rs.bullets(body, "In progress:"), ["none."])

    def test_heading_line_marker_without_colon_skips_the_line(self):
        body = "Open technical items (none has a fix yet):\n\n- one\n- two\n"
        self.assertEqual(rs.bullets(body, "Open technical items"), ["one", "two"])

    def test_paragraph_after_the_list_ends_it(self):
        self.assertEqual(rs.bullets("- a\n\nNext paragraph\n- b\n"), ["a"])


class HandoffPath(unittest.TestCase):
    def test_the_index_names_the_dated_handoff(self):
        text = "# Current handoff\n\n- Current state: [`handoff-2026-12-21.md`](handoff-2026-12-21.md)\n"
        self.assertEqual(rs.handoff_path(text), "project/handoff-2026-12-21.md")

    def test_an_index_without_the_line_stops(self):
        with self.assertRaises(SystemExit):
            rs.handoff_path("# Current handoff\n\n- Last updated: Dec 21 2026.\n")

    def test_a_link_to_something_else_stops(self):
        with self.assertRaises(SystemExit):
            rs.handoff_path("- Current state: [plan](release-plan-v2.md)\n")


MANIFEST = {
    "mode": "quick",
    "commit": "abc1234",
    "fitSearch": "coord",
    "status": {
        "cardRole": "The Dec 13 card is opened development data, not a held-out score",
        "arms": [
            {
                "arm": "estimate",
                "family": "estimate",
                "all": {"n": 16, "median": 10.0, "p90": 18.0, "worst": 25.0},
                "dark": {"n": 6, "median": 15.0, "p90": 22.0, "worst": 25.0},
                "assignment": {
                    "targets": 125,
                    "outsideGamut": 100,
                    "assignmentMedian": 2.5,
                    "totalMedian": 10.5,
                },
            },
            {
                "arm": "x",
                "family": "comparator",
                "all": None,
                "dark": None,
                "assignment": None,
            },
        ],
        "unknowns": [
            {"slot": "target-to-print-error", "reason": "nothing was printed"}
        ],
        "counts": {"arms": 2, "slots": 25, "values": 24, "unknown": 1},
        "calibratedRunMerged": "data/benchmark/production/calibrated/run-b",
    },
}


class Scorecard(unittest.TestCase):
    def test_state_and_table_come_from_the_manifest(self):
        state, lines = rs.scorecard(MANIFEST)
        self.assertIn("24 of 25 metric slots have a value, 1 unknown", state)
        self.assertIn("calibrated run run-b", state)
        text = "\n".join(lines)
        self.assertRegex(text, r"\| estimate +\| estimate +\| 16 +\| 10\.00")
        self.assertIn("unknown", text)  # an arm without a score reads unknown
        self.assertIn("`target-to-print-error`: nothing was printed", text)
        self.assertIn("development data, never a validation result", text)

    def test_a_manifest_without_status_stops(self):
        with self.assertRaises(SystemExit):
            rs.scorecard({"mode": "quick"})


class StepRows(unittest.TestCase):
    """Every stage 2 and stage 3 row reads its artefact; a missing one gives the unknown or pending wording."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, rel, text):
        p = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            f.write(text)

    def s2(self):
        return dict(rs.stage2_steps(self.root))

    def s3(self):
        return dict(rs.stage3_items(self.root))

    def test_empty_repository_gives_unknown_or_pending_never_done(self):
        for step, state in rs.stage2_steps(self.root) + rs.stage3_items(self.root):
            self.assertTrue(
                state == rs.UNKNOWN or state.startswith("pending"), (step, state)
            )

    def test_s0_reads_the_config_manifest(self):
        self.put("config/prediction-config-v0.json", json.dumps({"sha256": "ab" * 32}))
        self.assertEqual(
            self.s2()["S0"],
            "done: config/prediction-config-v0.json (sha256 abababababab)",
        )

    def test_decisions_entries_are_read_and_quoted(self):
        self.put(
            "project/decisions.md",
            "# L\n\n## S1 done: x (Dec 16)\n\n## S3 closed without adoption (Dec 16)\n\n"
            "## S4a done: a\n\n## S4b done: b\n\n## S5 v2 / S6 close-out (Dec 16)\n\n"
            "## S6 result: fails (Dec 16)\n",
        )
        self.put("project/research/s6-results-2026-12-16.md", "r")
        s = self.s2()
        self.assertEqual(s["S1"], 'done: decisions entry "S1 done: x (Dec 16)"')
        self.assertIn("S3 closed without adoption", s["S3"])
        self.assertIn("S4a done: a", s["S4a"])
        self.assertIn("S4b done: b", s["S4b"])
        self.assertTrue(s["S5"].startswith("closed, not adopted"))
        self.assertEqual(
            s["S6"], "result committed: project/research/s6-results-2026-12-16.md"
        )

    def test_s2_needs_recipe_sliced_in_pieces(self):
        self.put(rs.PIECES, json.dumps({"pieces": [{"recipeSliced": 1}]}))
        self.assertTrue(self.s2()["S2"].startswith("done"))
        self.put(rs.PIECES, json.dumps({"pieces": []}))
        self.assertEqual(self.s2()["S2"], rs.UNKNOWN)

    def test_s7_s8_s10_pending_until_their_file_exists(self):
        s = self.s2()
        for k in ("S7", "S8", "S10"):
            self.assertTrue(s[k].startswith("pending"), k)
        self.put(rs.S7_REL, json.dumps({"schema": rs.S7_REL_SCHEMA}))
        self.put(rs.PREDICTION_CONFIG, "{}")
        self.put(rs.JOB1_MANIFEST, json.dumps({"schema": rs.JOB1_MANIFEST_SCHEMA}))
        s = self.s2()
        self.assertTrue(s["S7"].startswith("intake committed"))
        self.assertTrue(s["S8"].startswith("frozen"))
        self.assertTrue(s["S10"].startswith("frozen"))

    def test_wrong_manifest_schema_stops(self):
        self.put(rs.JOB1_MANIFEST, json.dumps({"schema": "job1-freeze-manifest-v1"}))
        with self.assertRaises(SystemExit):
            rs.stage2_steps(self.root)
        os.remove(os.path.join(self.root, rs.JOB1_MANIFEST))
        self.put(rs.S7_REL, json.dumps({"schema": "other"}))
        with self.assertRaises(SystemExit):
            rs.stage2_steps(self.root)

    def test_s9_names_the_frozen_list_and_print_file(self):
        self.put("data/benchmark/production/eval-2b/recipes-v1.json", "{}")
        self.assertIn("no print file", self.s2()["S9"])
        self.put("project/test-prints/eval-2b-job1/final/a.3mf", "x")
        self.assertIn("print file a.3mf", self.s2()["S9"])

    def test_3b_rows_read_their_files(self):
        d = rs.S3B_DIR
        self.put(d + "/predictions.json", "{}")
        self.assertTrue(self.s3()["3B predictions"].startswith("pending"))
        self.put(d + "/PREDICTIONS-FROZEN-2026-12-18.md", "x")
        self.put(d + "/READOUT-FREEZE.md", "x")
        self.put(d + "/SLICE-CHECK-2026-12-18.md", "x")
        s = self.s3()
        self.assertTrue(s["3B predictions"].startswith("frozen"))
        self.assertTrue(s["3B readout"].startswith("frozen"))
        self.assertEqual(s["3B slice check"], "done: SLICE-CHECK-2026-12-18.md")
        self.assertTrue(s["3B photos"].startswith("pending"))
        self.put(rs.S3B_SCORES, "{}")
        self.assertTrue(self.s3()["3B photos"].startswith("scored"))

    def test_3c_rows(self):
        self.put(
            "project/decisions.md",
            "## 3C gap G1: x\n\n## Stage 3C G3 and G7: y\n",
        )
        self.put(
            "project/research/s3c-prereg-draft-2026-12-18.md",
            "# T\n\n**Status: DRAFT, NOT FROZEN.** more\n",
        )
        s = self.s3()
        self.assertTrue(s["3C G1"].startswith("landed"))
        self.assertTrue(s["3C G3 and G7"].startswith("landed"))
        self.assertTrue(s["3C prereg"].startswith("DRAFT, NOT FROZEN"))
        self.assertTrue(s["3C Job 1 numbers"].startswith("pending"))
        self.assertEqual(s["3C owner answers"], rs.UNKNOWN)
        self.put(rs.S3C_JOB1_NUMBERS, "{}")
        self.put(
            "project/decisions.md", "## Owner approvals and the 3C filament revision\n"
        )
        self.assertTrue(self.s3()["3C owner answers"].startswith("recorded"))
        self.assertTrue(self.s3()["3C Job 1 numbers"].startswith("in:"))

    def test_summary_counts(self):
        rows = [("a", "done"), ("b", "pending: x"), ("c", rs.UNKNOWN)]
        self.assertEqual(
            rs.summary(rows), "1 of 3 recorded, 1 pending, 1 unknown (no artefact)"
        )

    def test_committed_repository_reads_its_artefacts(self):
        s2, s3 = dict(rs.stage2_steps()), dict(rs.stage3_items())
        self.assertTrue(s2["S0"].startswith("done"))
        self.assertTrue(s2["S10"].startswith("frozen"))  # job 1 freeze, Dec 24
        self.assertTrue(s3["3C prereg"].startswith("FROZEN"))


class QueueAndHeadingTest(unittest.TestCase):
    def test_queue_state_counts_jobs_by_state(self):
        jobs = [{"state": s} for s in ("printed", "sliced", "sliced", "closed")]
        self.assertIn(
            "1 prints done, 2 sliced and not printed, 0 not designed",
            rs.queue_state({"jobs": jobs}),
        )
        with self.assertRaises(SystemExit):
            rs.queue_state({"jobs": [{"id": "x"}]})

    def test_heading_says_the_record_may_be_old(self):
        self.assertIn("\n## Last recorded build (the site may be newer)\n", rs.build())


if __name__ == "__main__":
    unittest.main()
