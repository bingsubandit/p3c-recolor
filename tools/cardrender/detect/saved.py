#!/usr/bin/env python3
"""The saved scenes of earlier workflow runs, for the jobs that read them or add samples to them.

python saved.py [--names JSON] < LISTING

LISTING: a line "RUN scene-NAME" per scene artifact, the runs in the order given; a later run's scene replaces an
earlier one's. Prints [{"scene": NAME, "run": RUN}]; with --names only those scenes, each of which must be saved."""

import argparse
import json
import sys


def scenes(listing, names=None):
    found = {}
    for line in listing.splitlines():
        run, artifact = line.split()
        found[artifact.removeprefix("scene-")] = run
    if names is None:
        names = sorted(found)
    missing = [n for n in names if n not in found]
    if missing:
        raise SystemExit(f"no saved scene of {missing}")
    return [dict(scene=n, run=found[n]) for n in names]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--names")
    a = ap.parse_args()
    names = a.names and json.loads(a.names)
    print(json.dumps(scenes(sys.stdin.read(), names)))


if __name__ == "__main__":
    main()
