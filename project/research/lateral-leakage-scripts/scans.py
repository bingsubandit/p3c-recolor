"""Scans: W/K pin reading versus pin width and inset; unit windows versus seam/edge inset and column."""

import sys, os, numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import analyze as A
from mc3d import dE

D = A.D
ref = lambda s, r: dict(np.load(f"{D}/slab_{s}_{r}.npz"))
print(
    "-- W pin (mid z6-8 | low z2-4 | top) dE00 and red % vs pin width, inset; normal set"
)
for r in ["C", "M", "Y", "K10W90", "W"]:
    R = ref("normal", r)
    for P in [1.1, 2.5, 3.0, 5.0, 8.0, 12.0]:
        dat = A.load("normal", r, P)
        if dat is None:
            continue
        xs = P + A.UW
        row = []
        for ins in [0.15, 0.5, 1.0, 2.0, 3.0]:
            if 2 * ins >= P - 0.2:
                continue
            m = A.win(dat, 1, xs + ins, xs + P - ins)
            l = A.win(dat, 0, xs + ins, xs + P - ins)
            t = A.win(dat, 2, xs + ins, xs + P - ins)
            row.append(
                f'in{ins}: {dE(m, R["pinW"]):4.1f}/{dE(l, R["pinW"]):4.1f}/{dE(t, R["pinTopWbase"]):4.1f}'
            )
        print(f"{r:7s} P={P:4.1f} " + "  ".join(row))
print(
    "-- unit windows (normal / TK / TT): raw dE00 of skinK, skinW for seam inset s, edge 0.5; wall & top for column c..10.5-c (P=3.0)"
)
for s in ["normal", "TK", "TT"]:
    for r in ["C", "M", "Y", "C80K20", "K10W90"]:
        R = ref(s, r)
        dat = A.load(s, r, 3.0)
        P = 3.0
        xa, xb = P, 2 * P + A.UW
        out = []
        for si in [0.5, 1.0, 2.0, 3.0]:
            sk = (
                A.win(dat, 0, xa + 0.5, xa + A.H - si)
                + A.win(dat, 0, xb + A.H + si, xb + A.UW - 0.5)
            ) / 2
            sw = (
                A.win(dat, 0, xa + A.H + si, xa + A.UW - 0.5)
                + A.win(dat, 0, xb + 0.5, xb + A.H - si)
            ) / 2
            out.append(f's{si}: {dE(sk, R["skinK"]):.1f}/{dE(sw, R["skinW"]):.1f}')
        for c in [1.5, 2.0, 3.0, 4.0]:
            w = (
                A.win(dat, 1, xa + c, xa + A.UW - c)
                + A.win(dat, 1, xb + c, xb + A.UW - c)
            ) / 2
            t = (
                A.win(dat, 2, xa + c, xa + A.UW - c)
                + A.win(dat, 2, xb + c, xb + A.UW - c)
            ) / 2
            out.append(f'c{c}: {dE(w, R["wall"]):.1f}/{dE(t, R["top"]):.1f}')
        print(f"{s:6s} {r:7s} " + "  ".join(out))
