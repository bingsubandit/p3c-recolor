import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from mlib import *
import json

r1 = [
    "C",
    "M",
    "Y",
    "K",
    "W",
    "C wall/white core",
    "C wall/black core",
    "M wall/white core",
    "M wall/black core",
    "Y wall/white core",
    "Y wall/black core",
    "W wall/black core",
    "Y 2 walls/black core",
]
r3 = [
    "C+Y 25/75",
    "C+Y 50/50",
    "C+Y 75/25",
    "C+M 25/75",
    "C+M 50/50",
    "C+M 75/25",
    "M+Y 25/75",
    "M+Y 50/50",
    "M+Y 75/25",
    "C+W 50/50",
    "M+W 50/50",
    "Y+W 50/50",
    "W ref",
]
P = {
    "d69d1a23": (
        "IMG_2743",
        "row 3",
        r3[::-1],
        [200, 375, 544, 700, 850, 1000, 1138, 1275, 1406, 1531, 1650, 1775, 1888],
        [558, 567, 575, 567, 592, 600, 608, 613, 625, 630, 642, 642, 650],
        0,
    ),
    "a57b1564": (
        "IMG_2747",
        "row 3",
        r3[::-1],
        [206, 348, 481, 621, 754, 890, 1019, 1148, 1275, 1398, 1519, 1648, 1769],
        [625, 625, 633, 617, 617, 608, 600, 608, 608, 600, 592, 583, 583],
        0,
    ),
    "1e8c8429": (
        "IMG_2745",
        "row 1",
        r1,
        [231, 398, 556, 712, 854, 1000, 1131, 1266, 1391, 1516, 1638, 1756, 1856],
        [481, 506, 525, 538, 550, 562, 572, 588, 600, 619, 637, 644, 650],
        4,
    ),
}
out = {}
for p, (img, row, nm, xs, ys, wi) in P.items():
    im = load(p)
    A = np.asarray(im)
    bx = [(x - 22, y - 18, x + 22, y + 18) for x, y in zip(xs, ys)]
    raw = [sample(A, b, "p") for b in bx]
    v = [lin3(r) for r in raw]
    W = v[wi]
    L = [lab_lin(t / W * 0.85) for t in v]
    overlay(im, bx, f"modeltest_{img}_{p}_overlay.png", labels=nm, scale=0.6)
    out[p] = dict(
        img=img,
        row=row,
        nubs={
            n: dict(raw=list(map(float, r)), lab=list(map(float, l)))
            for n, r, l in zip(nm, raw, L)
        },
    )
    print(p, img, row)
    for n, r, l in zip(nm, raw, L):
        print(
            f"  {n:22s} {[round(float(t)) for t in r]} L{l[0]:5.1f} a{l[1]:6.1f} b{l[2]:6.1f}"
        )
json.dump(out, open("modeltest_results.json", "w"))
