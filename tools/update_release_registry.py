#!/usr/bin/env python3
"""Update release/registry.json from the latest Pages deploy (needs `gh`, logged in).

    python3 tools/update_release_registry.py            # write release/registry.json
    python3 tools/update_release_registry.py --run ID   # use one run instead of the latest successful one

The newest run whose `deploy` job succeeded gives `latest_deploy_sha`. When its live comparison
(tools/verify_live.py, artifact `live-verification`) matched, that run is also the verified record; when not, the
older verified record is kept, so the status page shows unverified (newer deploy). The registry is a committed
file: commit it after running this. It never records a run whose comparison did not match as verified.
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REGISTRY = os.path.join(ROOT, "release", "registry.json")
REPO = "bingsubandit/p3c-recolor"


def registry_from_summary(s, run_id, latest_deploy_sha):
    """The registry record for one live-verification summary (raises ValueError when it is not a match)."""
    if not s.get("ok"):
        raise ValueError("the live comparison of this run did not match")
    art = s.get("artifact") or {}
    if not art.get("artifact_digest"):
        raise ValueError("the run recorded no artifact digest")
    c = s["candidate"]
    return {
        "url": s["url"],
        "last_verified_sha": c["sourceSha"],
        "latest_deploy_sha": latest_deploy_sha,
        "build_id": c["buildId"],
        "artifact_digest": art["artifact_digest"],
        "smoke_date": s["checked_at"],
        "run_id": int(run_id),
    }


def gh(*args):
    return subprocess.run(
        ["gh", *args], check=True, capture_output=True, text=True
    ).stdout


def download(run, name, d):
    """Download one artifact of a run; None when the run has no such artifact."""
    try:
        gh("run", "download", str(run), "-R", REPO, "-n", name, "-D", d)
    except subprocess.CalledProcessError:
        return None
    return d


def latest_deploy_run():
    """Newest Pages run whose `deploy` job succeeded (a run whose live comparison failed still deployed)."""
    ids = gh(
        "api",
        f"repos/{REPO}/actions/workflows/pages.yml/runs?per_page=20",
        "--jq",
        ".workflow_runs[].id",
    ).split()
    for rid in ids:
        c = gh(
            "api",
            f"repos/{REPO}/actions/runs/{rid}/jobs",
            "--jq",
            '.jobs[] | select(.name=="deploy") | .conclusion',
        ).strip()
        if c == "success":
            return int(rid)
    sys.exit(
        "update_release_registry: no Pages run with a successful deploy among the last 20"
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", type=int, help="treat this run as the latest deploy")
    a = ap.parse_args()
    run = a.run or latest_deploy_run()
    with tempfile.TemporaryDirectory() as d:
        if not download(run, "candidate-record", os.path.join(d, "c")):
            sys.exit(
                f"update_release_registry: run {run} has no candidate-record artifact"
            )
        latest = json.load(
            open(os.path.join(d, "c", "manifest.json"), encoding="utf-8")
        )["sourceSha"]
        if download(run, "live-verification", os.path.join(d, "v")):
            summary = json.load(
                open(os.path.join(d, "v", "live-verification.json"), encoding="utf-8")
            )
        else:
            summary = {"ok": False}
    try:
        rec = registry_from_summary(summary, run, latest)
    except ValueError as e:
        # the newest deploy is not verified: keep the older verified record, record that a newer deploy exists
        if not os.path.isfile(REGISTRY):
            sys.exit(
                f"update_release_registry: run {run}: {e}, and there is no earlier record"
            )
        rec = json.load(open(REGISTRY, encoding="utf-8"))
        rec["latest_deploy_sha"] = latest
        print(f"run {run}: {e}; keeping the earlier verified record")
    os.makedirs(os.path.dirname(REGISTRY), exist_ok=True)
    with open(REGISTRY, "w", encoding="utf-8") as f:
        json.dump(rec, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(
        f"wrote release/registry.json: verified {rec['last_verified_sha'][:7]}, latest deploy {latest[:7]} (run {run})"
    )


if __name__ == "__main__":
    main()
