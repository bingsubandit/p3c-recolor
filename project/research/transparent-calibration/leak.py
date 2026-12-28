"""How far the flat-layer model is off in cells of real size: colour difference between the traced cell and the endless
slab. Writes leak.json. Reading window 4 x 4 mm. First block: the tracer against optics.py on an endless cell."""

import json

import numpy as np

import optics as o
from cell import reading

ang = o.Angles()
rk, rw = o.inside_of(ang, o.BACK_K), o.inside_of(ang, o.BACK_W)
N, READ, PAPER = 400_000, 4.0, 0.85


def flat(floor, a, s, t):
    lay = o.layer(ang, a, s, t)
    if floor == "bonded black":
        return o.front(ang, lay, o.lambert_inside(ang, rk))[0]
    if floor == "bonded white":
        return o.front(ang, lay, o.lambert_inside(ang, rw))[0]
    if floor == "white, air gap":
        return o.front(ang, lay, o.air_board(ang, PAPER))[0]
    if floor == "black, air gap":
        return o.front(ang, lay, o.air_board(ang, o.BACK_K))[0]
    return o.back(ang, lay, PAPER)[0]


KIND = {
    "bonded black": (0, rk),
    "bonded white": (0, rw),
    "white, air gap": (1, PAPER),
    "black, air gap": (1, o.BACK_K),
    "from behind": (2, PAPER),
}


def cell(floor, a, s, t, w, side, seed=1, gap=0.05, n=N):
    k, r = KIND[floor]
    return reading(w, w, t, a, s, ang.n, side, rk, k, r, gap, w, READ, n, seed)


if __name__ == "__main__":
    worst = 0
    for floor in KIND:
        for a, s, t in ((0.01, 0.14, 2), (0.1, 0.5, 4), (0.3, 1.5, 2)):
            v, e = cell(floor, a, s, t, 2000, 0, seed=7)
            worst = max(worst, abs(v - flat(floor, a, s, t)) / e)
    print(
        f"tracer against adding-doubling, endless cell, 15 cases: largest difference {worst:.1f} standard errors"
    )
    rows = []
    for name, a, s in (
        ("clear", 0.01, 0.03),
        ("hazy", 0.01, 0.14),
        ("half cloudy", 0.01, 0.5),
        ("cloudy", 0.01, 1.5),
        ("hazy, tinted", 0.2, 0.14),
    ):
        for side in (0, 1):
            for w in (8, 12, 16, 24):
                for t in (1, 2, 4, 8):
                    for floor in KIND:
                        v, e = cell(floor, a, s, t, w, side)
                        f = flat(floor, a, s, t)
                        d = float(o.de00(o.lab([v] * 3), o.lab([f] * 3)))
                        rows.append(
                            dict(
                                filament=name,
                                side=["black", "open"][side],
                                width=w,
                                t=t,
                                floor=floor,
                                cell=round(v, 4),
                                se=round(e, 5),
                                flat=round(float(f), 4),
                                de=round(d, 2),
                            )
                        )
    json.dump(rows, open("leak.json", "w"), indent=0)
    for side in ("black", "open"):
        print(
            f"\ncolour difference cell - flat model, {side} sides; columns: width 8 12 16 24 mm"
        )
        for floor in KIND:
            for t in (1, 2, 4, 8):
                txt = []
                for name in ("clear", "hazy", "half cloudy", "cloudy", "hazy, tinted"):
                    txt.append(
                        " ".join(
                            f"{next(r['de'] for r in rows if (r['filament'], r['side'], r['width'], r['t'], r['floor']) == (name, side, w, t, floor)):4.1f}"
                            for w in (8, 12, 16, 24)
                        )
                    )
                print(f"{floor:15s} t {t} | " + " | ".join(txt))
