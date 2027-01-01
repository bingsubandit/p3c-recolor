"""The values of expected.json that are measured (on Linux's processor, with seeds the check does not use). Run by the
workflow "Card render detection scene" (task: expected), one part a job, then joined into expected.json.

python expected.py part OUT.json SCENE FIRST_SEED     16 renders of one scene (bpy)
python expected.py join PART.json ...                 writes value, se and seeds into expected.json"""

import json
import os
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def part(out, name, first):
    import bpy

    import run

    run.FIRST = first
    with tempfile.TemporaryDirectory() as tmp:
        regions, values = run.measure("CPU", name, tmp, False)
    with open(out, "w") as f:
        json.dump(
            dict(
                scene=name,
                regions=regions,
                values=values,
                first=first,
                blender=bpy.app.version_string,
            ),
            f,
        )


def join(paths):
    with open(os.path.join(HERE, "expected.json")) as f:
        expected = json.load(f)
    parts = []
    for path in paths:
        with open(path) as f:
            parts.append(json.load(f))
    for name in sorted({p["scene"] for p in parts}):
        mine = sorted(
            (p for p in parts if p["scene"] == name), key=lambda p: p["first"]
        )
        values = np.concatenate([p["values"] for p in mine])
        mean = values.mean(0)
        se = values.std(0, ddof=1) / np.sqrt(len(values)) / mean
        for i, region in enumerate(mine[0]["regions"]):
            old = expected[name][region]
            print(
                f"{name} {region}: {mean[i]:.7f} (was {old['value']:.7f}, {100 * (mean[i] / old['value'] - 1):+.3f} %),"
                f" se {100 * se[i]:.3f} %, {len(values)} seeds, Blender {mine[0]['blender']}"
            )
            expected[name][region] = dict(
                value=float(mean[i]), se=float(se[i]), seeds=len(values)
            )
    with open(os.path.join(HERE, "expected.json"), "w") as f:
        json.dump(expected, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    if sys.argv[1] == "part":
        part(sys.argv[2], sys.argv[3], int(sys.argv[4]))
    else:
        join(sys.argv[2:])
