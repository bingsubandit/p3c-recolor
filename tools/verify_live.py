#!/usr/bin/env python3
"""Compare the live site with the candidate build (post-deploy step of .github/workflows/pages.yml).

    python3 tools/verify_live.py --url URL --manifest app/dist/manifest.json [--tries 5 --interval 30] [--out summary.json] [--artifact-json candidate/artifact.json]

Fetches URL/manifest.json and every asset it lists, and checks the served build id, source sha, assets digest
and the sha256 of every served asset against the candidate manifest. A mismatch is retried (CDN lag); the exit
code is 1 when the last try still differs. The JSON summary is written either way.
"""

import argparse
import hashlib
import json
import sys
import time
import urllib.error
import urllib.request


def fetch(url):
    # a query string defeats an intermediate cache that ignores no-cache; the origin ignores it
    req = urllib.request.Request(
        url + ("&" if "?" in url else "?") + f"nocache={int(time.time())}",
        headers={"Cache-Control": "no-cache"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def compare(base, cand):
    """Return (problems, observed) for one try."""
    problems, observed = [], {}
    try:
        live = json.loads(fetch(base + "manifest.json"))
    except (urllib.error.URLError, ValueError, OSError) as e:
        return [f"cannot read live manifest.json: {e}"], observed
    for k in ("buildId", "sourceSha", "assetsDigest"):
        observed[k] = live.get(k)
        if live.get(k) != cand[k]:
            problems.append(f"{k}: live {live.get(k)!r} != candidate {cand[k]!r}")
    for path, want in cand["assets"].items():
        if live.get("assets", {}).get(path) != want:
            problems.append(f"manifest hash differs: {path}")
            continue
        try:
            got = hashlib.sha256(fetch(base + path)).hexdigest()
        except (urllib.error.URLError, OSError) as e:
            problems.append(f"cannot fetch {path}: {e}")
            continue
        if got != want:
            problems.append(f"served bytes differ: {path}")
    for path in live.get("assets", {}):
        if path not in cand["assets"]:
            problems.append(f"live has an extra asset: {path}")
    return problems, observed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--tries", type=int, default=5)
    ap.add_argument("--interval", type=float, default=30)
    ap.add_argument("--out")
    ap.add_argument(
        "--artifact-json",
        help="JSON with artifact_digest and run_id, copied into the summary",
    )
    a = ap.parse_args()
    base = a.url if a.url.endswith("/") else a.url + "/"
    cand = json.load(open(a.manifest, encoding="utf-8"))
    attempts = []
    for i in range(1, a.tries + 1):
        problems, observed = compare(base, cand)
        attempts.append(
            {"try": i, "problems": problems[:20], "n_problems": len(problems)}
        )
        print(
            f"try {i}/{a.tries}: {'match' if not problems else str(len(problems)) + ' problem(s)'}"
        )
        for p in problems[:5]:
            print("  " + p)
        if not problems:
            break
        if i < a.tries:
            time.sleep(a.interval)
    ok = not problems
    summary = {
        "ok": ok,
        "url": base,
        "candidate": {k: cand[k] for k in ("buildId", "sourceSha", "assetsDigest")},
        "observed": observed,
        "assets_checked": len(cand["assets"]),
        "tries": len(attempts),
        "attempts": attempts,
        "artifact": json.load(open(a.artifact_json, encoding="utf-8"))
        if a.artifact_json
        else None,
        "checked_at": time.strftime("%Y-%m-%d", time.gmtime()),
    }
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            json.dump(summary, f, indent=2)
            f.write("\n")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
