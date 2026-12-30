#!/usr/bin/env python3
"""The pilot's tables: found or refused per finder and view, corner error, and the made photos' numbers beside the
real ones' (metrics.py).

python report.py READ_DIR PHOTOS_DIR REAL_METRICS.json"""

import collections
import json
import os
import sys

import numpy as np

import metrics
import stage


def main():
    read, photos, real_path = sys.argv[1:4]
    with open(os.path.join(read, "pilot.json")) as f:
        rows = json.load(f)
    for finder in ("present", "v2"):
        print(f"finder {finder}")
        views = collections.defaultdict(list)
        for r in rows:
            views[r["name"].split("-")[0]].append(r[finder])
        views["all"] = [r[finder] for r in rows]
        for view, got in views.items():
            found = [g for g in got if g["found"]]
            errors = np.array([g["error"] for g in found]).reshape(-1, 4)
            line = f"  {view:7s} found {len(found):2d} of {len(got):2d}"
            if found:
                worst = errors.max(1)
                line += f"; corner error px: median {np.median(errors):.2f}, worst corner median {np.median(worst):.2f},"
                line += f" max {worst.max():.1f}; over 10 px: {(worst > 10).sum()}"
                refused = sum(g.get("refusal") is not None for g in found)
                line += f"; guards refuse {refused} of those found"
            print(line)
        counts = collections.Counter(
            r[finder]["reasons"][0] for r in rows if not r[finder]["found"]
        )
        for reason, n in counts.most_common():
            print(f"    not found, {n}: {reason}")
        counts = collections.Counter(
            str(r[finder].get("refusal")) for r in rows if r[finder]["found"]
        )
        for reason, n in counts.most_common():
            print(f"    guard verdict, {n}: {reason}")
    plan = stage.card()
    made = []
    for r in rows:
        with open(os.path.join(photos, f"{r['name']}.truth.json")) as f:
            corners = [dict(x=x, y=y) for x, y in json.load(f)["corners"]]
        made.append(
            metrics.measure(metrics.load(os.path.join(read, r["name"])), plan, corners)
        )
    with open(real_path) as f:
        real = list(json.load(f).values())
    print(f"{'measure':20s} {'real: 10 %, median, 90 %':>30s} {'made':>30s}")
    for key in real[0]:
        q = [
            np.quantile([m[key] for m in group], [0.1, 0.5, 0.9])
            for group in (real, made)
        ]
        print(f"{key:20s} " + "   ".join(" ".join(f"{x:9.4g}" for x in v) for v in q))


if __name__ == "__main__":
    main()
