"""Run the row cases (3D) and the kernel-equivalent slab references. Writes results/*.npz.
Usage: python3 study.py [N_per_rect] [workers]"""

import sys, os, time, itertools, numpy as np
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mc3d import run
from plate import *

N = int(sys.argv[1]) if len(sys.argv) > 1 else 600000
NS = int(os.environ.get("NS", "200000"))
WK = int(sys.argv[2]) if len(sys.argv) > 2 else 4
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results")
os.makedirs(OUT, exist_ok=True)
SETS = ["normal", "TK", "TT"]
RECIPES = {
    "C": {"C": 1},
    "M": {"M": 1},
    "Y": {"Y": 1},
    "C80K20": {"C": 0.8, "K": 0.2},
    "K10W90": {"K": 0.1, "W": 0.9},
    "W": {"W": 1},
    "K": {"K": 1},
}
PINS = [1.1, 2.5, 3.0, 5.0]
BIN = 0.05


def row_job(a):
    s, r, P = a
    fn = f"{OUT}/row_{s}_{r}_{P}.npz"
    if os.path.exists(fn):
        return fn
    t = time.time()
    g, X = row(P)
    E, n, mat, per = g.build()
    mu, al = mats(s, RECIPES[r])
    rect = np.array(
        [
            [1, 1, 0, 0, 0, X["per"], 2, 2, 4],
            [1, 1, 0, 0, 0, X["per"], 2, 6, 8],
            [2, -1, 13, 0, 0, X["per"], 1, 4.8, 7.2],
        ]
    )
    nb = int(round(X["per"] / BIN))
    res = [
        run(E, n, mat, per, mu[c], al[c], 0.6, 0.9, rect, nb, N, 1000 + c)
        for c in range(3)
    ]
    np.savez(
        fn,
        esc=np.array([q[0] for q in res]),
        cnt=np.array([q[1] for q in res]),
        lost=[q[2] for q in res],
        P=P,
        per=X["per"],
    )
    print(fn, "%.0fs" % (time.time() - t), flush=True)
    return fn


def slab_job(a):
    s, r = a
    fn = f"{OUT}/slab_{s}_{r}.npz"
    if os.path.exists(fn):
        return fn
    mu, al = mats(s, RECIPES[r])
    cases = {
        "skinK": ([(SKIN, RM), (UD - SKIN, KM)], 1, 0.0),
        "skinW": ([(SKIN, RM), (UD - SKIN, WM)], 1, 0.0),
        "wall": ([(WALL, RM), (UD - 2 * WALL, GAP), (WALL, RM)], 1, 0.0),
        "pinK": ([(UD, KM)], 1, 0.0),
        "pinW": ([(UD, WM)], 1, 0.0),
        # kernel topGeom: 1.0 shell / gap 10 / 1.0 recipe / 1.0 K base / paper 0.9 (z axis, inward -z => build reversed)
        "top": ([(1.0, KM), (SHELL, RM), (10.0, GAP), (SHELL, RM)], 2, 0.9),
        # the true column under the top window centre over each core: shell / cavity 6 / bottom shell / core 4 / base / paper
        "topTrueK": (
            [(1.0, KM), (4.0, KM), (SHELL, RM), (6.0, GAP), (SHELL, RM)],
            2,
            0.9,
        ),
        "topTrueW": (
            [(1.0, KM), (4.0, WM), (SHELL, RM), (6.0, GAP), (SHELL, RM)],
            2,
            0.9,
        ),
        "pinTopK": ([(12.0, KM)], 2, 0.0),
        "pinTopW": ([(12.0, WM)], 2, 0.0),
        "pinTopKbase": ([(1.0, KM), (12.0, KM)], 2, 0.9),
        "pinTopWbase": ([(1.0, KM), (12.0, WM)], 2, 0.9),
    }
    out = {}
    for k, (layers, ax, rp) in cases.items():
        if ax == 2:  # z stacks are written bottom-up; inject at the top, inward -z
            g, tot = slab(layers, 2)
            geo = g.build()
            rect = np.array([[2, -1, tot, 0, 0, 1, 1, 0, 1]])
            # the paper sits at the domain bottom (z=-1 in slab coords); move the stack down to z=0
            g.lo = (0, 0, 0)
            g.hi = (1, 1, tot + 1)
            geo = g.build()
        else:
            g, tot = slab(layers, 1)
            geo = g.build()
            rect = np.array([[1, 1, 0, 0, 0, 1, 2, 0, 1]])
        v = []
        for c in range(3):
            esc, cnt, lost = run(*geo, mu[c], al[c], 0.6, rp, rect, 1, NS, 77 + c)
            v.append((esc.sum() - esc[..., 3].sum()) / cnt.sum())
        out[k] = np.array(v)
    np.savez(fn, **out)
    print(fn, flush=True)
    return fn


if __name__ == "__main__":
    with Pool(WK) as p:
        p.map(slab_job, list(itertools.product(SETS, RECIPES)), chunksize=1)
        jobs = list(itertools.product(SETS, RECIPES, [1.1, 3.0])) + list(
            itertools.product(SETS, ["C", "Y", "K10W90"], [2.5, 5.0])
        )
        p.map(row_job, jobs, chunksize=1)
