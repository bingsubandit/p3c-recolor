#!/usr/bin/env python3
"""Fails when something a released build wrote, or an entry of a ledger, has changed or gone. Adding is allowed.

Usage: check_frozen.py [ROOT]      (default: the repository root; exit code 1 on any problem)

Frozen (compared with its first appearance in the history of HEAD, so it needs a full clone):
  * every file under app/tests/fixtures/released/ (saved states and files of released builds);
  * every entry of calibration/stageLedger.json (a stage's output per version) and of calibration/cardDesigns.json
    (the sizes of a printed card design). Reformatting a ledger is not a change.

A file committed once stays as it is: correct a new one before its first commit, or squash before pushing.
"""

import hashlib
import json
import os
import subprocess
import sys

RELEASED = "app/tests/fixtures/released"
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


def first_blobs(root):
    """path under RELEASED -> blob id of its first version."""
    log = git(
        root,
        *("log", "--topo-order", "--reverse", "-m", "--no-renames", "--diff-filter=A"),
        *("--format=", "--raw", "--no-abbrev", "HEAD", "--", RELEASED),
    ).decode()
    out = {}
    for line in log.splitlines():
        if line.startswith(":"):
            meta, path = line.split("\t", 1)
            out.setdefault(path, meta.split()[3])
    return out


def same(root, path, blob):
    with open(os.path.join(root, path), "rb") as f:
        have = f.read()
    want = git(root, "cat-file", "blob", blob)
    if have == want:
        return True
    # a git-lfs file: the history holds its pointer, the working tree its content
    oid = b"oid sha256:" + hashlib.sha256(have).hexdigest().encode()
    return want.startswith(b"version https://git-lfs") and oid in want.split(b"\n")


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
    for path, blob in sorted(first_blobs(root).items()):
        if not os.path.isfile(os.path.join(root, path)):
            out.append(f"{path}: is gone")
        elif not same(root, path, blob):
            out.append(f"{path}: changed")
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
            "Saved data of released builds is only added to (docs/standing-rules.md, 'Saved data')."
        )
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
