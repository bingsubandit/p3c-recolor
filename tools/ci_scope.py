#!/usr/bin/env python3
"""Decides whether a CI run needs the app tests (job `scope` of .github/workflows/ci.yml; tests in
tools/tests/test_ci_scope.py). The `quick` job and the sudsy workflow run whatever the answer.

The tests are skipped only when this commit's code is already tested: a push run of this repository succeeded
with the job FULL_JOB (which runs only after every test job succeeded) for this very tree, or for an ancestor from
which the commit differs in notes alone. A run that skipped the tests has FULL_JOB skipped, so it never counts.
The base is never `github.event.before`: that commit may be red, cancelled or never tested.

Writes `full=true|false` to GITHUB_OUTPUT. Whatever goes wrong or is unknown gives `true`.

Environment: GH_TOKEN (gh), GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_EVENT_NAME, GITHUB_RUN_ATTEMPT, BEFORE
(github.event.before), GITHUB_OUTPUT, GITHUB_STEP_SUMMARY. Needs the full history (no blobs).
"""

import json
import os
import re
import subprocess
import sys

CI_WORKFLOW = "ci.yml"
FULL_JOB = "full tests passed"
# Places whose .md files are notes. Everything elsewhere (data/, app/tests/, tools/ ...) counts as code.
NOTE_DIRS = ("docs/", "project/", ".claude/")
NOTE_FILES = (
    "AGENTS.md",
    "CLAUDE.md",
    "README.md",
    "RELEASE_STATUS.md",
    "app/README.md",
    "app/sims/README.md",
    "release/README.md",
)
# Frozen and registered notes: the tests hash and read them (SHA256SUMS, READOUT-FREEZE.md ...)
CODE_DIRS = ("project/test-prints/",)
CODE_NAME = re.compile(r"freeze|frozen|prereg|amendment|hashes", re.I)
# The unit job compares this list with the commit before the push, so a run on another base does not vouch for it
DESIGN_DEBT = "app/design-debt.json"
# tested ancestors tried, nearest first (merges can put a side branch's tested commit before main's)
ANCESTORS_TRIED = 5


def is_note(path):
    if not path.endswith(".md"):
        return False
    if path.startswith(CODE_DIRS) or CODE_NAME.search(path.rsplit("/", 1)[-1]):
        return False
    return path in NOTE_FILES or path.startswith(NOTE_DIRS)


def git(*args):
    return subprocess.run(
        ["git", *args], check=True, capture_output=True, text=True
    ).stdout


def changed(old, new):
    """[(path, modes)] of the files that differ; a rename is its two paths."""
    out = git("diff", "--raw", "--no-renames", "--no-abbrev", "-z", old, new)
    fields = out.split("\0")
    return [
        (path, (meta.split()[0].lstrip(":"), meta.split()[1]))
        for meta, path in zip(fields[::2], fields[1::2])
    ]


def notes_only(old, new):
    """True when every difference is a note that is (or was) an ordinary file."""
    return all(
        is_note(path) and set(modes) <= {"000000", "100644"}
        for path, modes in changed(old, new)
    )


def gh_api(path):
    out = subprocess.run(
        ["gh", "api", path], check=True, capture_output=True, text=True, timeout=30
    )
    return json.loads(out.stdout)


def successful_runs(api, repo):
    """The newest successful push runs of CI from this repository (no pull request runs, so no forks)."""
    answer = api(
        f"repos/{repo}/actions/workflows/{CI_WORKFLOW}/runs?event=push&status=success&per_page=100"
    )
    return [
        r
        for r in answer["workflow_runs"]
        if r["event"] == "push"
        and r["conclusion"] == "success"
        and r["head_repository"]["full_name"] == repo
    ]


def ran_all_tests(api, repo, run):
    jobs = api(f"repos/{repo}/actions/runs/{run['id']}/jobs?filter=latest&per_page=100")
    return any(
        j["name"] == FULL_JOB and j["conclusion"] == "success" for j in jobs["jobs"]
    )


def decide(sha, before, event, attempt, api, repo):
    """(full, reason). May raise; main() turns that into a full run."""
    if event != "push":
        return True, f"a {event} run is always full"
    if attempt != "1":
        return True, "a re-run is always full"
    base = before if before.strip("0") else "origin/main"
    if any(path == DESIGN_DEBT for path, _ in changed(base, sha)):
        return True, f"{DESIGN_DEBT} differs from the commit before this push"
    runs = successful_runs(api, repo)
    tree = git("rev-parse", f"{sha}^{{tree}}").strip()
    for run in runs:
        if run["head_sha"] == sha or run["head_commit"]["tree_id"] == tree:
            if ran_all_tests(api, repo, run):
                return False, f"these files already passed every test: run {run['id']}"
    by_sha = {}
    for run in runs:
        by_sha.setdefault(run["head_sha"], []).append(run)
    tried = 0
    for commit in git("rev-list", "--topo-order", sha).split():
        if commit == sha or commit not in by_sha:
            continue
        run = next((r for r in by_sha[commit] if ran_all_tests(api, repo, r)), None)
        if run is None:
            continue
        if notes_only(commit, sha):
            return False, (
                f"only notes changed since {commit[:8]}, which passed every test: run {run['id']}"
            )
        tried += 1
        if tried == ANCESTORS_TRIED:
            break
    if tried:
        return True, "code changed since the last commits that passed every test"
    return True, "no ancestor with a successful full run"


def main(env, api=gh_api):
    try:
        full, why = decide(
            env["GITHUB_SHA"],
            env["BEFORE"],
            env["GITHUB_EVENT_NAME"],
            env["GITHUB_RUN_ATTEMPT"],
            api,
            env["GITHUB_REPOSITORY"],
        )
    except Exception as e:  # fail closed: any doubt runs everything
        full, why = True, f"could not decide ({type(e).__name__}: {e})"
    text = f"{'all tests' if full else 'notes only, app tests skipped'}: {why}"
    print(text)
    for key, line in (
        ("GITHUB_OUTPUT", f"full={'true' if full else 'false'}"),
        ("GITHUB_STEP_SUMMARY", text),
    ):
        if env.get(key):
            with open(env[key], "a") as f:
                f.write(line + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(os.environ))
