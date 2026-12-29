"""CI's `quick` job runs tools/check.sh without its vitest step, which is safe only while the `unit` shards run
the same test files whenever the tests run (tools/ci_scope.py decides). These tests hold that. No network."""

import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import ci_scope  # noqa: E402


def job(name):
    """The text of one job of ci.yml."""
    text = (ROOT / ".github/workflows/ci.yml").read_text()
    jobs = re.split(r"^  (?=[\w-]+:\n)", text.split("\njobs:\n")[1], flags=re.M)
    return next(j for j in jobs if j.startswith(name + ":\n"))


class CiGate(unittest.TestCase):
    def test_unit_shards_run_the_files_of_the_left_out_step(self):
        scripts = json.loads((ROOT / "app/package.json").read_text())["scripts"]
        self.assertEqual(
            scripts["test:coverage"],
            scripts["test:fast"].replace("vitest run", "vitest run --coverage"),
        )

    def test_every_shard_runs_and_is_counted(self):
        unit = job("unit")
        self.assertIn("shard: [1, 2, 3, 4]\n", unit)
        self.assertIn("npm run test:coverage -- --shard=${{ matrix.shard }}/4 ", unit)
        self.assertIn("needs: unit\n", job("test"))
        self.assertIn('= 4 ] || { echo "expected 4 blob reports"', job("test"))

    def test_only_the_scope_decision_can_skip_a_job(self):
        # pages.yml deploys on a successful run: tools/ci_scope.py is the one place that may leave tests out
        text = (ROOT / ".github/workflows/ci.yml").read_text()
        self.assertEqual(re.findall(r"^    continue-on-error:", text, re.M), [])
        names = re.findall(r"^  ([\w-]+):\n", text.split("\njobs:\n")[1], re.M)
        gate = "    needs: scope\n    if: needs.scope.outputs.full != 'false'\n"
        gated = ["unit", "e2e", "wasm", "mc", "slow", "bench"]
        for name in names:
            conditions = re.findall(r"^    if: .*$", job(name), re.M)
            self.assertEqual(len(conditions), int(name in gated), name)
            self.assertEqual(gate in job(name), name in gated, name)
        # `test` is skipped with `unit`
        self.assertEqual(
            sorted(names), sorted(gated + ["scope", "quick", "test", "full"])
        )

    def test_the_full_mark_needs_every_test_job(self):
        text = (ROOT / ".github/workflows/ci.yml").read_text()
        names = re.findall(r"^  ([\w-]+):\n", text.split("\njobs:\n")[1], re.M)
        needs = re.search(r"^    needs: \[(.*)\]$", job("full"), re.M)[1].split(", ")
        self.assertEqual(sorted(needs), sorted(set(names) - {"scope", "full"}))
        self.assertIn(f"name: {ci_scope.FULL_JOB}\n", job("full"))

    def test_only_quick_leaves_the_step_out(self):
        self.assertIn("run: npm run check -- --without-vitest\n", job("quick"))
        hook = (ROOT / ".githooks/pre-push").read_text()
        self.assertNotIn("--without-vitest", hook)


if __name__ == "__main__":
    unittest.main()
