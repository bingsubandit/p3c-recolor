#!/usr/bin/env python3
"""The pilot's tables: found or refused per finder and view, corner error, and the made photos' numbers beside the
real ones' (metrics.py).

python report.py READ_DIR PHOTOS_DIR REAL_METRICS.json [OTHER_READ_DIR...]

Each OTHER_READ_DIR holds the same photos made another way (for instance from a render with more samples): the same accept or refuse, and how far
the corners moved from READ_DIR's, in mm on the card."""

import collections
import json
import os
import sys

import numpy as np

import metrics
import stage
import stats  # noqa: E402


def px_per_mm(photos, name):
    with open(os.path.join(photos, f"{name}.truth.json")) as f:
        c = np.array(json.load(f)["corners"])
    return (
        (np.linalg.norm(c[1] - c[0]) + np.linalg.norm(c[2] - c[3]))
        / 2
        / stage.card()["width"]
    )


def compare(rows, other, photos):
    with open(os.path.join(other, "pilot.json")) as f:
        by_name = {r["name"]: r for r in json.load(f)}
    print(f"against {os.path.basename(other)}")
    accepted = lambda g: g["found"] and g.get("refusal") is None
    for finder in ("present", "v2"):
        same, moved = 0, []
        for r in rows:
            a, b = r[finder], by_name[r["name"]][finder]
            same += accepted(a) == accepted(b)
            if accepted(a) and accepted(b):
                d = [
                    np.hypot(p["x"] - q["x"], p["y"] - q["y"])
                    for p, q in zip(a["corners"], b["corners"])
                ]
                moved.extend(np.array(d) / px_per_mm(photos, r["name"]))
        line = f"  {finder:8s} same accept or refuse {same} of {len(rows)}"
        if moved:
            line += f"; corners moved, mm: median {np.median(moved):.3f}, 90 % {np.quantile(moved, 0.9):.3f}"
        print(line)


def generator_statistics(rows, read, photos):
    """stats.py's figures, as real_stats.json holds them for the four Dec 13 photos; texture is left out, as it needs
    the photo's noise profile."""
    with open(os.path.join(os.path.dirname(__file__), "..", "real_stats.json")) as f:
        real = list(json.load(f)["photos"].values())
    made = []
    for r in rows:
        with open(os.path.join(read, f"{r['name']}.json")) as f:
            m = json.load(f)
        green = np.fromfile(os.path.join(read, f"{r['name']}.green"), "<f4").reshape(
            m["h"], m["w"], 1
        )
        with open(os.path.join(photos, f"{r['name']}.truth.json")) as f:
            corners = [(x, y) for x, y in json.load(f)["corners"]]
        photo = stats.Photo(np.repeat(green, 3, 2), corners, np.eye(3), (0, 0))
        made.append(stats.all_stats(photo))
    print(
        f"{'real_stats.json':20s} {'real 4: min, median, max':>30s} {'made: 10 %, median, 90 %':>30s}"
    )
    for key in real[0]:
        if key.startswith(("texture", "block", "perSample")):
            continue
        a = np.quantile([v[key] for v in real], [0, 0.5, 1])
        b = np.nanquantile([v[key] for v in made], [0.1, 0.5, 0.9])
        print(
            f"{key:20s} " + "   ".join(" ".join(f"{x:9.4g}" for x in v) for v in (a, b))
        )


def main():
    read, photos, real_path, *others = sys.argv[1:]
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
                mm = [
                    max(r[finder]["error"]) / px_per_mm(photos, r["name"])
                    for r in rows
                    if r[finder]["found"]
                    and (view == "all" or r["name"].startswith(view))
                ]
                line += f"; worst corner mm: median {np.median(mm):.2f}, max {max(mm):.2f}, over 0.9 mm: {sum(v > 0.9 for v in mm)}"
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

    generator_statistics(rows, read, photos)
    for other in others:
        compare(rows, other, photos)


if __name__ == "__main__":
    main()
