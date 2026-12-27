"""CI's `quick` job runs tools/check.sh without its vitest step, which is safe only while the `unit` shards run
the same test files on every push. These tests hold that. No network."""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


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

    def test_no_job_can_be_skipped_in_a_green_run(self):
        # pages.yml deploys on a successful run: a job-level condition could skip a job and leave it successful
        text = (ROOT / ".github/workflows/ci.yml").read_text()
        self.assertEqual(re.findall(r"^    (if|continue-on-error):", text, re.M), [])

    def test_only_quick_leaves_the_step_out(self):
        self.assertIn("run: npm run check -- --without-vitest\n", job("quick"))
        hook = (ROOT / ".githooks/pre-push").read_text()
        self.assertNotIn("--without-vitest", hook)


if __name__ == "__main__":
    unittest.main()
