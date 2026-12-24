"""Wedge strip: 6 mm tiles (bare/0.2/0.4/0.8/1.6 mm) per filament group over a 1.2 mm base, K half front (y 0-8),
W half back (y 8-16), paper 0.9 below. 3D strip versus each tile made infinite in x (periodic), which keeps the
K|W edge in y that the kernel already models. Usage: python3 wedge.py [N_per_rect] [workers]"""

import sys, os, time, itertools, numpy as np
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mc3d import Geo, run
from plate import filset, IDX

N = int(sys.argv[1]) if len(sys.argv) > 1 else 100000
WK = int(sys.argv[2]) if len(sys.argv) > 2 else 4
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results")
os.makedirs(OUT, exist_ok=True)
STEPS = [0, 0.2, 0.4, 0.8, 1.6]
TILE, SB = 6.0, 1.2
KW = (4.0, 6.3), (9.7, 12.0)  # sampled y strips: 1.7-4.0 mm from the K|W edge at y 8


def groups(s):
    return ["C", "M", "Y", "W"] + (["K"] if s != "normal" else [])


def materials(s, c):
    mut, alb = filset(s)
    # 0 air, 1 gap, 2 K base, 3 W base, 4+ tile filament (C M Y K W order)
    mu = np.array([0, 0, mut[3, c], mut[4, c]] + [mut[i, c] for i in range(5)])
    al = np.array([0, 0, alb[3, c], alb[4, c]] + [alb[i, c] for i in range(5)])
    return mu, al


def strip_geo(gs, periodic_tile=None):
    if periodic_tile is not None:
        f, t = periodic_tile
        g = Geo((0, -1, 0), (TILE, 17, 3.5), (True, False, False))
        g.box(0, TILE, 0, 8, 0, SB, 2)
        g.box(0, TILE, 8, 16, 0, SB, 3)
        g.box(0, TILE, 0, 16, SB, SB + t, 4 + IDX[f])
        return g
    L = len(gs) * 5 * TILE
    g = Geo((-2, -1, 0), (L + 2, 17, 3.5))
    g.box(0, L, 0, 8, 0, SB, 2)
    g.box(0, L, 8, 16, 0, SB, 3)
    for gi, f in enumerate(gs):
        for ti, t in enumerate(STEPS):
            x0 = (gi * 5 + ti) * TILE
            g.box(x0, x0 + TILE, 0, 16, SB, SB + t, 4 + IDX[f])
    return g


def job(a):
    s, kind = a
    fn = f"{OUT}/wedge_{s}_{kind}.npz"
    if os.path.exists(fn):
        return fn
    t0 = time.time()
    gs = groups(s)
    if kind == "strip":
        geo = strip_geo(gs).build()
        rect = np.array(
            [
                [
                    2,
                    -1,
                    SB + t,
                    0,
                    (gi * 5 + ti) * TILE,
                    (gi * 5 + ti + 1) * TILE,
                    1,
                    y0,
                    y1,
                ]
                for gi in range(len(gs))
                for ti, t in enumerate(STEPS)
                for (y0, y1) in KW
            ]
        )
        res = [
            run(*geo, *materials(s, c), 0.6, 0.9, rect, 60, N, 500 + c)
            for c in range(3)
        ]
        np.savez(
            fn, esc=np.array([r[0] for r in res]), cnt=np.array([r[1] for r in res])
        )
    else:
        out = []
        for f in gs:
            for t in STEPS:
                geo = strip_geo(gs, (f, t)).build()
                rect = np.array(
                    [[2, -1, SB + t, 0, 0, TILE, 1, y0, y1] for (y0, y1) in KW]
                )
                res = [
                    run(*geo, *materials(s, c), 0.6, 0.9, rect, 1, N, 600 + c)
                    for c in range(3)
                ]
                out.append([r[0].sum(axis=(1, 2)) / r[1].sum(1) for r in res])
        np.savez(fn, ref=np.array(out))
    print(fn, "%.0fs" % (time.time() - t0), flush=True)
    return fn


if __name__ == "__main__":
    with Pool(WK) as p:
        p.map(
            job,
            list(itertools.product(["normal", "TK", "TT"], ["strip", "ref"])),
            chunksize=1,
        )
