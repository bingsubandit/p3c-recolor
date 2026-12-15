#!/usr/bin/env python3
"""Update release/registry.json from the latest successful Pages run (needs `gh`, logged in).

    python3 tools/update_release_registry.py            # write release/registry.json
    python3 tools/update_release_registry.py --run ID   # use one run instead of the latest successful one

A Pages run is successful only when its smoke check passed, the site was deployed and the live comparison
(tools/verify_live.py, artifact `live-verification`) matched. The registry records that run's facts; it is a
committed file, so commit it after running this. It never records a run whose comparison did not match.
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


def registry_from_summary(s, run_id):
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
        "build_id": c["buildId"],
        "artifact_digest": art["artifact_digest"],
        "smoke_date": s["checked_at"],
        "run_id": int(run_id),
    }


def gh(*args):
    return subprocess.run(
        ["gh", *args], check=True, capture_output=True, text=True
    ).stdout


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", type=int)
    a = ap.parse_args()
    run = a.run
    if run is None:
        out = gh(
            "api",
            f"repos/{REPO}/actions/workflows/pages.yml/runs?status=success&per_page=1",
            "--jq",
            ".workflow_runs[0].id",
        )
        run = int(out.strip() or 0)
        if not run:
            sys.exit("update_release_registry: no successful Pages run found")
    with tempfile.TemporaryDirectory() as d:
        gh("run", "download", str(run), "-R", REPO, "-n", "live-verification", "-D", d)
        summary = json.load(
            open(os.path.join(d, "live-verification.json"), encoding="utf-8")
        )
    try:
        rec = registry_from_summary(summary, run)
    except ValueError as e:
        sys.exit(f"update_release_registry: run {run}: {e}")
    os.makedirs(os.path.dirname(REGISTRY), exist_ok=True)
    with open(REGISTRY, "w", encoding="utf-8") as f:
        json.dump(rec, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"wrote release/registry.json from run {run}: {rec['build_id']}")


if __name__ == "__main__":
    main()
