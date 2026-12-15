#!/usr/bin/env python3
"""Pages publish rules and catch-up (used by .github/workflows/pages.yml; tests in tools/tests/test_pages_guard.py).

  pages_guard.py guard   SHA EVENT   decide whether SHA may be published (guard job, and again in the deploy job
                                     right before deploy-pages: a pending run can wait a long time)
  pages_guard.py catchup             after a run: if main's head passed CI and is not live and nothing is queued,
                                     dispatch pages.yml for it (never from a run that was itself a catch-up)

Publish rules: SHA is reachable from main, a manual dispatch needs a successful CI run for it, and SHA is a strict
descendant of the live manifest's sourceSha (equal only for a manual redeploy). Failing closed: if the live manifest
cannot be fetched for a reason other than 404, nothing is published and the job fails. A 404 means no site yet or
no manifest: allowed, and logged.

Environment: GH_TOKEN (gh), GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY,
CHAINED ('true' when this run is a catch-up dispatch).
"""

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

CI_WORKFLOW = "ci.yml"
PAGES_WORKFLOW = "pages.yml"
PENDING_STATUSES = ("queued", "pending", "waiting", "requested")
# 5 s apart: a transient 5xx or a dropped connection is retried, anything else (403, 429 ...) fails closed at once
FETCH_TRIES = 3
FETCH_PAUSE = 5.0


class GuardError(Exception):
    """The decision cannot be made safely (fail closed)."""


def gh_api(path, method="GET", fields=None):
    cmd = ["gh", "api", path, "-X", method]
    for k, v in (fields or {}).items():
        cmd += ["-f", f"{k}={v}"]
    out = subprocess.run(cmd, capture_output=True, text=True)
    if out.returncode != 0:
        raise GuardError(f"gh api {path} failed: {out.stderr.strip()[:300]}")
    return json.loads(out.stdout) if out.stdout.strip() else {}


def fetch_manifest(url):
    """(status, body text); status 0 for a transport error."""
    try:
        with urllib.request.urlopen(url, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except (urllib.error.URLError, TimeoutError, OSError):
        return 0, ""


def live_sha(fetch, url, sleep=time.sleep, log=print):
    """sourceSha of the live manifest; None when there is none (404, or no sourceSha). Raises GuardError otherwise."""
    status, body = 0, ""
    for i in range(FETCH_TRIES):
        status, body = fetch(f"{url}?nocache={int(time.time())}{i}")
        if status == 200 or status == 404:
            break
        if status not in (0, 500, 502, 503, 504):
            break
        if i + 1 < FETCH_TRIES:
            sleep(FETCH_PAUSE)
    if status == 404:
        log(
            f"live manifest: 404 ({url}); first deploy or no manifest, nothing to be older than"
        )
        return None
    if status != 200:
        raise GuardError(
            f"cannot fetch the live manifest ({url}): HTTP {status or 'no response'}; not publishing"
        )
    try:
        m = json.loads(body)
    except ValueError:
        raise GuardError("the live manifest is not valid JSON; not publishing")
    sha = m.get("sourceSha") if isinstance(m, dict) else None
    return sha if isinstance(sha, str) and sha else None


def decide(sha, event, chained, api, live_fn, repo, log=print):
    """(publish, reason)."""
    if event == "workflow_dispatch":
        ok = api(
            f"repos/{repo}/actions/workflows/{CI_WORKFLOW}/runs?head_sha={sha}&status=success&per_page=1"
        )
        if not ok.get("total_count"):
            return (
                False,
                "manual deploy needs a successful CI run for this exact commit, and there is none",
            )
    rel = api(f"repos/{repo}/compare/{sha}...main")["status"]
    if rel not in ("identical", "ahead"):
        return False, f"it is not reachable from main (main is {rel} it)"
    live = live_fn()
    if live:
        rel = api(f"repos/{repo}/compare/{live}...{sha}")["status"]
        if rel == "identical":
            if event != "workflow_dispatch" or chained:
                return False, f"it is already the live build {live[:7]}" + (
                    "" if chained else " (a redeploy needs a manual dispatch)"
                )
        elif rel != "ahead":
            return False, f"it is {rel} the live build {live[:7]}"
    log(f"publishing {sha} (reachable from main; live {live or 'unknown'})")
    return True, ""


def catchup(chained, api, live_fn, dispatch, repo, log=print):
    """Dispatch pages.yml for main's head when it passed CI, is a descendant of the live build and nothing is queued.
    Returns the dispatched sha or None. A catch-up run never dispatches (no loop: one hop at most)."""
    if chained:
        log("catch-up: this run is itself a catch-up; no further dispatch")
        return None
    head = api(f"repos/{repo}/commits/main")["sha"]
    live = live_fn()
    if live == head:
        log(f"catch-up: main's head {head[:7]} is live")
        return None
    if live and api(f"repos/{repo}/compare/{live}...{head}")["status"] != "ahead":
        log(
            f"catch-up: main's head {head[:7]} is not ahead of the live build {live[:7]}"
        )
        return None
    ci = api(
        f"repos/{repo}/actions/workflows/{CI_WORKFLOW}/runs?head_sha={head}&status=success&per_page=1"
    )
    if not ci.get("total_count"):
        log(
            f"catch-up: CI has not succeeded for main's head {head[:7]} (its own CI run will deploy it)"
        )
        return None
    for st in PENDING_STATUSES:
        q = api(
            f"repos/{repo}/actions/workflows/{PAGES_WORKFLOW}/runs?status={st}&per_page=1"
        )
        if q.get("total_count"):
            log(f"catch-up: a Pages run is already {st}; it will deploy main's head")
            return None
    dispatch(head)
    log(
        f"catch-up: dispatched {PAGES_WORKFLOW} for main's head {head[:7]} (live {live[:7] if live else 'none'})"
    )
    return head


def _out(key, value):
    p = os.environ.get("GITHUB_OUTPUT")
    if p:
        with open(p, "a") as f:
            f.write(f"{key}={value}\n")


def _summary(text):
    p = os.environ.get("GITHUB_STEP_SUMMARY")
    if p:
        with open(p, "a") as f:
            f.write(text + "\n")


def main(argv):
    repo = os.environ["GITHUB_REPOSITORY"]
    owner = os.environ.get("GITHUB_REPOSITORY_OWNER", repo.split("/")[0])
    url = f"https://{owner}.github.io/{repo.split('/', 1)[1]}/manifest.json"
    chained = os.environ.get("CHAINED", "") == "true"
    live_fn = lambda: live_sha(fetch_manifest, url)
    try:
        if argv[1] == "guard":
            sha, event = argv[2], argv[3]
            ok, why = decide(sha, event, chained, gh_api, live_fn, repo)
            _out("publish", "true" if ok else "false")
            if not ok:
                print(f"SKIPPED publish of {sha}: {why}")
                _summary(f"Publish of `{sha[:7]}` skipped: {why}")
            return 0
        if argv[1] == "catchup":
            catchup(
                chained,
                gh_api,
                live_fn,
                lambda h: gh_api(
                    f"repos/{repo}/actions/workflows/{PAGES_WORKFLOW}/dispatches",
                    "POST",
                    {"ref": "main", "inputs[chained]": "true"},
                ),
                repo,
            )
            return 0
    except GuardError as e:
        print(f"ERROR: {e}")
        _out("publish", "false")
        _summary(f"Pages guard failed closed: {e}")
        return 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
