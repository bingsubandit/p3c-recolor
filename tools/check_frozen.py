#!/usr/bin/env python3
"""Fails when an entry of a ledger has changed or gone. Adding is allowed.

Usage: check_frozen.py [ROOT]      (default: the repository root; exit code 1 on any problem)

Frozen (compared with its first appearance in the history of HEAD, so it needs a full clone): every entry of
calibration/stageLedger.json (a stage's output per version) and of calibration/cardDesigns.json (the sizes of a
printed card design). Reformatting a ledger is not a change.
"""

import json
import os
import subprocess
import sys

STAGES = "app/src/lib/calibration/stageLedger.json"
DESIGNS = "app/src/lib/calibration/cardDesigns.json"

LEDGERS = {
    STAGES: lambda j: {
        f"{stage} version {e['version']}": e for stage, es in j.items() for e in es
    },
    DESIGNS: lambda j: {f"design {name}": sizes for name, sizes in j.items()},
}


def git(root, *args):
    return subprocess.run(
        ["git", "-c", "core.quotePath=false", "-C", root, *args],
        check=True,
        capture_output=True,
    ).stdout


def ledger_problems(root, path, entries):
    commits = git(
        root,
        *("log", "--topo-order", "--reverse", "--format=%H", "HEAD", "--", path),
    ).decode()
    first = {}
    for commit in commits.split():
        if not git(root, "ls-tree", commit, "--", path):
            continue
        for key, value in entries(
            json.loads(git(root, "show", f"{commit}:{path}"))
        ).items():
            first.setdefault(key, value)
    try:
        with open(os.path.join(root, path), encoding="utf-8") as f:
            now = entries(json.load(f))
    except FileNotFoundError:
        now = {}
    return [
        f"{path}: {key} {'changed' if key in now else 'is gone'}"
        for key, value in first.items()
        if now.get(key) != value
    ]


def problems(root):
    if git(root, "rev-parse", "--is-shallow-repository").strip() == b"true":
        return ["a shallow clone has no history to compare with: git fetch --unshallow"]
    out = []
    for path, entries in LEDGERS.items():
        out += ledger_problems(root, path, entries)
    return out


def main(argv):
    root = argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(__file__), "..")
    found = problems(os.path.abspath(root))
    for p in found:
        print(p)
    if found:
        print(
            "A ledger is only added to (docs/standing-rules.md, 'Saved data')."
        )
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
