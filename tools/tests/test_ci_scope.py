"""tools/ci_scope.py on a real git history with a fake GitHub API. No network."""

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import ci_scope  # noqa: E402

REPO = "o/r"


class Scope(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        old = os.getcwd()
        self.addCleanup(os.chdir, old)
        os.chdir(tmp.name)
        self.runs, self.jobs = [], {}
        self.git("init", "-q", "-b", "main")
        self.base = self.commit({"app/a.ts": "1", "docs/n.md": "1"})

    def git(self, *args):
        cfg = ["-c", "user.name=t", "-c", "user.email=t@example.org"]
        return subprocess.run(
            ["git", *cfg, *args], check=True, capture_output=True, text=True
        ).stdout.strip()

    def commit(self, files):
        for path, text in files.items():
            Path(path).parent.mkdir(parents=True, exist_ok=True)
            Path(path).write_text(text)
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", "c")
        return self.git("rev-parse", "HEAD")

    def run_for(self, sha, tests="success", conclusion="success", repo=REPO):
        n = len(self.runs) + 1
        self.runs.insert(
            0,
            {
                "id": n,
                "event": "push",
                "conclusion": conclusion,
                "head_sha": sha,
                "head_commit": {"tree_id": self.git("rev-parse", f"{sha}^{{tree}}")},
                "head_repository": {"full_name": repo},
            },
        )
        self.jobs[n] = [{"name": ci_scope.FULL_JOB, "conclusion": tests}]

    def api(self, path):
        if "/workflows/ci.yml/runs" in path:
            return {"workflow_runs": self.runs}
        return {"jobs": self.jobs[int(path.split("/runs/")[1].split("/")[0])]}

    def full(self, sha, before=None, event="push", attempt="1", api=None):
        before = before or self.git("rev-parse", f"{sha}~1")
        return ci_scope.decide(sha, before, event, attempt, api or self.api, REPO)[0]

    def test_notes_on_a_tested_ancestor(self):
        self.run_for(self.base)
        sha = self.commit({"docs/n.md": "2", "project/tracker.md": "x"})
        self.assertFalse(self.full(sha))

    def test_notes_on_an_untested_code_commit(self):
        self.run_for(self.base)
        code = self.commit({"app/a.ts": "2"})
        sha = self.commit({"docs/n.md": "2"})
        # no run at all, a cancelled or red one, and a green one that skipped the tests
        self.assertTrue(self.full(sha, before=code))
        for how in ({"conclusion": "cancelled"}, {"conclusion": "failure"}):
            self.run_for(code, **how)
            self.assertTrue(self.full(sha, before=code))
        self.run_for(code, tests="skipped")
        self.assertTrue(self.full(sha, before=code))
        self.run_for(code)
        self.assertFalse(self.full(sha, before=code))

    def test_notes_only_runs_do_not_count_as_tested(self):
        self.run_for(self.base, tests="skipped")
        sha = self.commit({"docs/n.md": "2"})
        self.assertTrue(self.full(sha))

    def test_runs_on_code_that_differs_are_not_asked_about(self):
        for n in range(3):
            self.run_for(self.commit({"app/a.ts": f"v{n}"}))
        sha = self.commit({"app/a.ts": "new"})
        asked = []
        self.assertTrue(self.full(sha, api=lambda p: asked.append(p) or self.api(p)))
        self.assertEqual(len(asked), 1, asked)

    def test_code_change(self):
        self.run_for(self.base)
        for files in (
            {"app/a.ts": "2"},
            {"docs/n.md": "2", "data/x.json": "{}"},
            {".github/workflows/ci.yml": "x"},
            {"something/new.md": "x"},
        ):
            self.assertTrue(self.full(self.commit(files)), files)

    def test_a_note_that_tests_read(self):
        self.run_for(self.base)
        for path in (
            "project/test-prints/s3b-tops/READOUT-FREEZE.md",
            "project/research/s3c-prereg-2026.md",
            "data/benchmark/production/targets/HASHES.md",
        ):
            self.git("reset", "-q", "--hard", self.base)
            self.assertTrue(self.full(self.commit({path: "x"})), path)

    def test_every_hashed_note_of_the_repository_is_code(self):
        listed = [
            sums.parent.relative_to(ROOT).as_posix() + "/" + line.split()[-1]
            for sums in ROOT.glob("**/SHA256SUMS")
            if "node_modules" not in sums.parts
            for line in sums.read_text().splitlines()
            if line.endswith(".md") and not line.startswith("#")
        ]
        self.assertTrue(listed)
        self.assertEqual([p for p in listed if ci_scope.is_note(p)], [])

    def test_renaming_code_to_a_note(self):
        self.run_for(self.base)
        Path("docs/a.md").write_text(Path("app/a.ts").read_text())
        Path("app/a.ts").unlink()
        self.assertTrue(self.full(self.commit({})))

    def test_a_note_turned_into_a_link(self):
        self.run_for(self.base)
        Path("docs/n.md").unlink()
        os.symlink("../app/a.ts", "docs/n.md")
        self.assertTrue(self.full(self.commit({})))

    def test_same_commit_or_same_tree_already_passed(self):
        sha = self.commit({"app/a.ts": "2"})
        self.run_for(sha)
        self.assertFalse(self.full(sha))
        again = self.commit({})
        self.assertFalse(self.full(again))

    def test_merge_of_notes_with_tested_main(self):
        self.run_for(self.base)
        self.git("checkout", "-q", "-b", "side")
        self.commit({"docs/side.md": "x"})
        self.git("checkout", "-q", "main")
        code = self.commit({"app/a.ts": "2"})
        self.run_for(code)
        self.git("merge", "-q", "--no-ff", "-m", "m", "side")
        self.assertFalse(self.full(self.git("rev-parse", "HEAD"), before=code))

    def test_runs_of_other_repositories_do_not_count(self):
        self.run_for(self.base, repo="fork/r")
        self.assertTrue(self.full(self.commit({"docs/n.md": "2"})))

    def test_design_debt_differs_from_the_commit_before(self):
        sha = self.commit({ci_scope.DESIGN_DEBT: "[1]"})
        self.run_for(sha)
        self.assertTrue(self.full(sha, before=self.base))

    def test_pull_requests_and_reruns_are_full(self):
        self.run_for(self.base)
        sha = self.commit({"docs/n.md": "2"})
        self.assertTrue(self.full(sha, event="pull_request"))
        self.assertTrue(self.full(sha, attempt="2"))

    def output(self, sha, before, api):
        env = {
            "GITHUB_SHA": sha,
            "BEFORE": before,
            "GITHUB_EVENT_NAME": "push",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_REPOSITORY": REPO,
            "GITHUB_OUTPUT": "out",
        }
        self.assertEqual(ci_scope.main(env, api), 0)
        return Path("out").read_text().splitlines()[-1]

    def test_output_and_errors(self):
        self.run_for(self.base)
        sha = self.commit({"docs/n.md": "2"})

        def broken(path):
            raise subprocess.CalledProcessError(1, "gh")

        self.assertEqual(self.output(sha, self.base, self.api), "full=false")
        self.assertEqual(self.output(sha, self.base, broken), "full=true")
        self.assertEqual(self.output(sha, "1" * 40, self.api), "full=true")


if __name__ == "__main__":
    unittest.main()
