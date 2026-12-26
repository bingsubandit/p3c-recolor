"""Tests for .githooks/pre-push with tools/prepush_ci.py, in a temporary repository with a fake gh, git-lfs and
tools/check.sh. No network."""

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ZERO = "0" * 40
CI = ".github/workflows/ci.yml"
SUDSY = ".github/workflows/sudsy.yml"


def run_of(path, sha, conclusion="success", status="completed", at=1, event="push"):
    return {
        "path": path,
        "head_sha": sha,
        "status": status,
        "conclusion": conclusion,
        "event": event,
        "run_started_at": f"2026-01-01T00:00:{at:02d}Z",
    }


class PrePush(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.repo = self.tmp / "repo"
        for d in (".githooks", "tools", "app/node_modules"):
            (self.repo / d).mkdir(parents=True)
        shutil.copy(ROOT / ".githooks/pre-push", self.repo / ".githooks/pre-push")
        shutil.copy(ROOT / "tools/prepush_ci.py", self.repo / "tools/prepush_ci.py")
        self.ran = self.tmp / "check-ran"
        self.script(self.repo / "tools/check.sh", f'touch "{self.ran}"')
        bin_dir = self.tmp / "bin"
        bin_dir.mkdir()
        self.answer = self.tmp / "answer"
        self.script(bin_dir / "gh", f'cat "{self.answer}"')
        self.script(bin_dir / "git-lfs", "exit 0")
        self.env = {
            **{k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
            "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_AUTHOR_NAME": "t",
            "GIT_AUTHOR_EMAIL": "t@example.invalid",
            "GIT_COMMITTER_NAME": "t",
            "GIT_COMMITTER_EMAIL": "t@example.invalid",
        }
        self.git("init", "-q")
        self.base = self.commit("app/design-debt.json", "{}")
        self.sha = self.commit("a.txt", "a")

    def script(self, path, body):
        path.write_text(f"#!/usr/bin/env bash\n{body}\n")
        path.chmod(0o755)

    def git(self, *args):
        return subprocess.run(
            ["git", *args],
            cwd=self.repo,
            env=self.env,
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()

    def commit(self, name, text):
        (self.repo / name).write_text(text)
        self.git("add", "-A")
        self.git("commit", "-qm", name)
        return self.git("rev-parse", "HEAD")

    def answer_runs(self, *runs, total=None):
        total = len(runs) if total is None else total
        self.answer.write_text(
            json.dumps({"total_count": total, "workflow_runs": list(runs)})
        )

    def green(self, sha=None):
        sha = sha or self.sha
        return [run_of(CI, sha), run_of(SUDSY, sha)]

    def push(self, *lines):
        lines = lines or [self.line()]
        self.ran.unlink(missing_ok=True)
        done = subprocess.run(
            [str(self.repo / ".githooks/pre-push"), "origin", "url"],
            cwd=self.repo,
            env=self.env,
            input="".join(f"{line}\n" for line in lines),
            capture_output=True,
            text=True,
        )
        self.assertEqual(done.returncode, 0, done.stderr)
        self.out = done.stdout
        return self.ran.exists()

    def line(self, sha=None, ref="refs/heads/main", remote=None):
        return f"HEAD {sha or self.sha} {ref} {remote or self.base}"

    def test_passed_skips_with_one_line(self):
        self.answer_runs(*self.green())
        self.assertFalse(self.push())
        self.assertEqual(len(self.out.splitlines()), 1)
        self.assertIn(self.sha, self.out)

    def test_newer_success_after_a_failure_skips(self):
        self.answer_runs(
            run_of(CI, self.sha, "failure"),
            run_of(CI, self.sha, at=2),
            *self.green()[1:],
        )
        self.assertFalse(self.push())

    def test_not_confirmed_runs_the_check(self):
        s = self.sha
        ci, sudsy = self.green()
        cases = {
            "no run": [],
            "no sudsy run": [ci],
            "no CI run": [sudsy],
            "failed": [run_of(CI, s, "failure"), sudsy],
            "sudsy failed": [ci, run_of(SUDSY, s, "failure")],
            "running": [run_of(CI, s, None, "in_progress"), sudsy],
            "cancelled": [run_of(CI, s, "cancelled"), sudsy],
            "newer run failed": [ci, run_of(CI, s, "failure", at=2), sudsy],
            "newer run running": [ci, run_of(CI, s, None, "queued", at=2), sudsy],
            "pull request run": [run_of(CI, s, event="pull_request"), sudsy],
            "other workflow path": [run_of(".github/workflows/x.yml", s), sudsy],
            "pass for a different sha": self.green(self.base),
        }
        for name, runs in cases.items():
            with self.subTest(name):
                self.answer_runs(*runs)
                self.assertTrue(self.push())

    def test_more_runs_than_listed_runs_the_check(self):
        self.answer_runs(*self.green(), total=101)
        self.assertTrue(self.push())

    def test_gh_error_runs_the_check(self):
        self.answer_runs(*self.green())
        self.script(self.tmp / "bin/gh", f'cat "{self.answer}"; exit 1')
        self.assertTrue(self.push())

    def test_garbage_output_runs_the_check(self):
        for text in ("<html>", "", "[]", '{"message": "Not Found"}'):
            with self.subTest(text):
                self.answer.write_text(text)
                self.assertTrue(self.push())

    def test_design_debt_changed_runs_the_check(self):
        sha = self.commit("app/design-debt.json", '{"a": 1}')
        self.answer_runs(*self.green(sha))
        self.assertTrue(self.push(self.line(sha)))

    def test_remote_sha_all_zeros_runs_the_check(self):
        self.answer_runs(*self.green())
        self.assertTrue(self.push(self.line(remote=ZERO)))

    def test_remote_sha_not_present_locally_runs_the_check(self):
        self.answer_runs(*self.green())
        self.assertTrue(self.push(self.line(remote="1" * 40)))

    def test_other_branch_runs_no_check(self):
        self.answer_runs()
        self.assertFalse(self.push(self.line(ref="refs/heads/sim")))
        self.assertEqual(self.out, "")

    def test_several_refs(self):
        other = self.line(self.base, "refs/heads/sim", ZERO)
        self.answer_runs(*self.green())
        self.assertFalse(self.push(other, self.line()))
        self.answer_runs()
        self.assertTrue(self.push(other, self.line()))
        self.assertTrue(self.push(self.line(), other))


if __name__ == "__main__":
    unittest.main()
