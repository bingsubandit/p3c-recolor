#!/usr/bin/env python3
"""Tells .githooks/pre-push whether it may skip tools/check.sh for one commit pushed to main.

Usage: prepush_ci.py SHA REMOTE_SHA

Exit 0 (and one line on stdout) only when all of this is positively confirmed; every other outcome exits 1:
  * app/design-debt.json is the same in REMOTE_SHA (main on the remote) and SHA. The design guard's "the list only
    shrinks" test compares with the commit before the push in CI, which on a branch need not be main;
  * for CI and for sudsy, the most recently started GitHub Actions run of that workflow for exactly SHA is a
    push run that completed with success.
"""

import json
import subprocess
import sys

REPO = "bingsubandit/p3c-recolor"
WORKFLOWS = (".github/workflows/ci.yml", ".github/workflows/sudsy.yml")
DEBT = "app/design-debt.json"


def debt_unchanged(sha, remote_sha):
    if not remote_sha.strip("0"):
        return False
    diff = ["git", "diff", "--quiet", "--no-ext-diff", "--no-textconv"]
    return subprocess.run([*diff, remote_sha, sha, "--", DEBT]).returncode == 0


def passed(runs, path, sha):
    mine = [r for r in runs if r["path"] == path and r["head_sha"] == sha]
    if not mine:
        return False
    # a re-run moves run_started_at, so it counts as newer than a later-created run
    latest = max(r["run_started_at"] for r in mine)
    return all(
        r["event"] == "push"
        and r["status"] == "completed"
        and r["conclusion"] == "success"
        for r in mine
        if r["run_started_at"] == latest
    )


def confirmed(sha, remote_sha):
    if not debt_unchanged(sha, remote_sha):
        return False
    out = subprocess.run(
        ["gh", "api", f"repos/{REPO}/actions/runs?head_sha={sha}&per_page=100"],
        capture_output=True,
        check=True,
        timeout=30,
    ).stdout
    answer = json.loads(out)
    runs = answer["workflow_runs"]
    # a run on a further page could be the newer, failed one
    if answer["total_count"] != len(runs):
        return False
    return all(passed(runs, path, sha) for path in WORKFLOWS)


def main(argv):
    try:
        sha, remote_sha = argv
        ok = confirmed(sha, remote_sha)
    except Exception:  # fail closed: whatever went wrong, the local check runs
        return 1
    if not ok:
        return 1
    print(f"pre-push: CI and sudsy passed on GitHub for {sha}, skipping tools/check.sh")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
