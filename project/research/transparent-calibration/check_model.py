"""Checks of optics.py: known answers, tools/cardrender/cycles/exact.py, and the app's own adding-doubling model
(values.json written by app/sims/transcal_check.sim.ts). Prints the largest differences."""

import json
import sys
from pathlib import Path

import numpy as np

import optics as o

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parents[2] / "tools/cardrender/cycles"))
import exact  # noqa: E402

fine, use = o.Angles(streams=32), o.Angles()
clear = o.layer(use, 0, 0, 1.0)
R = use.r0
print(
    f"clear slab on a screen, no return: {o.back(use, clear, 0)[0]:.6f}  known (1-R)/(1+R) = {(1 - R) / (1 + R):.6f}"
)
print(
    f"perfect white floor under clear:   {o.front(use, clear, o.lambert_inside(use, 1.0))[0]:.6f}  known 1-R = {1 - R:.6f}"
)
grid = [(a, s, t) for a in (0.005, 0.1, 1) for s in (0.03, 0.5, 2) for t in (0.4, 2, 8)]
a, s, t = np.array(grid).T
# exact.py includes the gloss at the normal (r0) and black below: an air gap with nothing under it
mine = R + o.front(use, o.layer(use, a, s, t), o.air_board(use, np.zeros(len(a))))
theirs = np.array(
    [exact.radiance(x + y, y / (x + y), z, 48, 28, o.N_PLA) for x, y, z in grid]
)
print(f"exact.py, 27 slabs: largest difference {np.abs(mine - theirs).max():.1e}")
conv = [
    np.abs(
        o.front(use, o.layer(use, a, s, t), o.air_board(use, np.full(27, 0.85)))
        - o.front(fine, o.layer(fine, a, s, t), o.air_board(fine, np.full(27, 0.85)))
    ).max(),
    np.abs(
        o.back(use, o.layer(use, a, s, t), 0.8)
        - o.back(fine, o.layer(fine, a, s, t), 0.8)
    ).max(),
]
print(f"12 against 32 angles per range: {conv[0]:.1e} front, {conv[1]:.1e} from behind")
f = here / "app-values.json"
if f.exists():
    rows = json.load(open(f))
    a, s, t = (np.array([r[k] for r in rows]) for k in ("mua", "mus", "t"))
    lay = o.layer(fine, a, s, t)
    for name, mine in (
        ("W", o.front(fine, lay, o.air_board(fine, np.full(len(a), o.BACK_W)))),
        ("K", o.front(fine, lay, o.air_board(fine, np.full(len(a), o.BACK_K)))),
        ("Ts", o.back(fine, lay, 0.0)),
        ("T80", o.back(fine, lay, 0.8)),
    ):
        theirs = np.array([r[name] for r in rows])
        i = np.abs(mine - theirs).argmax()
        print(
            f"app model {name:4s}: largest difference {np.abs(mine - theirs).max():.4f} (at mua {a[i]}, mus {s[i]}, t {t[i]}: {mine[i]:.4f} / {theirs[i]:.4f})"
        )
