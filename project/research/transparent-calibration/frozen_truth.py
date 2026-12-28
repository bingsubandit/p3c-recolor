"""Synthetic readings of the frozen see-through test's pure pieces at their real size (20 x 20 mm, open sides, 8 mm
reading window, mask window 12 mm at 0.8 mm), and of the same pieces without sides. Planted optics, no measured data.
The endless tile is also read at the window's centre only. Writes frozen-truth.json for app/sims/transcal_frozen.sim.ts, which fits and scores them with the registered code."""

import json
import re
from pathlib import Path

import numpy as np

import optics as o
from cell import reading

HERE = Path(__file__).resolve().parent
prov = json.load(
    open(HERE.parents[1] / "test-prints/s3c-job1/filament-provenance.json")
)
entries = next(x for x in prov["filaments"] if "openprinttag" in x)["openprinttag"][
    "entries"
]


def tint(suffix):  # transparentOptics: Beer-Lambert of the published colour over 5 mm, floored at 0.01
    h = re.sub("#", "", entries["SUNLU / PLA / PLA Transparent" + suffix])
    c = np.array([int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)])
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return -np.log(np.clip(c, 0.01, 1)) / 5


PIECES = [
    ("clear-1", "clear", 1),
    ("clear-3", "clear", 3),
    ("clear-6", "clear", 6),
    ("blue-1", "blue", 1),
    ("blue-2", "blue", 2),
    ("blue-4", "blue", 4),
    ("orange-2", "orange", 2),
]
ang = o.Angles()
N, RD = 300_000, 0.8
out = []
for mus in (1e-4, 0.03, 0.14, 0.5, 0.86):
    for size, read in ((2000.0, 0.5), (2000.0, 8.0), (20.0, 8.0)):
        for pid, mat, t in PIECES:
            a = dict(clear=np.zeros(3), blue=tint(" Blue"), orange=tint(" Orange"))[
                mat
            ] + (0.01 if mat == "clear" else 0)
            row = dict(mus=mus, size=size, read=read, id=pid)
            for bg, (floor, r, gap, hole) in dict(
                W=(1, o.BACK_W, 0.05, size),
                K=(1, o.BACK_K, 0.05, size),
                T=(2, RD, 0.8, 12.0),
            ).items():
                row[bg] = [
                    reading(
                        size,
                        size,
                        float(t),
                        a[c],
                        mus,
                        ang.n,
                        1,
                        0.0,
                        floor,
                        r,
                        gap,
                        hole,
                        read,
                        N,
                        5,
                    )[0]
                    for c in range(3)
                ]
            out.append(row)
json.dump(out, open(HERE / "frozen-truth.json", "w"))
