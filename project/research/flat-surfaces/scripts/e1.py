# E1: what does a flat top look like when printed with the WALL recipe (Bambu mixed-colour sublayers)?
import sys, json, random, numpy as np, itertools

sys.path.insert(0, ".")
sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models",
)
from mctop import *
from mc3c import reflect_slope_c
from multiprocessing import Pool

R = json.load(open("/home/claude/fs-app/app/src/assets/recipes.json"))["recipes"]
random.seed(3)
two = [r for r in R if len(r["c"]) == 2]
sel = (
    [r for r in R if len(r["c"]) == 1]
    + two[::2]
    + random.sample([r for r in R if len(r["c"]) == 3], 40)
)
N = 15000


def wall(c, r, P=0.2):
    o = sorted(range(len(c)), key=lambda i: c[i])
    fil = np.array([c[i] - 1 for i in o])
    zend = []
    a = 0
    for i in o:
        a += r[i] * P
        zend.append(a)
    zend = np.array(zend)
    return np.array(
        [
            reflect_slope_c(
                fil,
                zend,
                P,
                1.2,
                -1,
                MUT[:, ch].copy(),
                ALB[:, ch].copy(),
                RBACK,
                N,
                11 + ch,
                RI,
                90.0,
            )
            for ch in range(3)
        ]
    )


def top(c, r, P=0.2, order=None):
    # sublayer stack seen from above: within each layer highest slot on top (app's stack order)
    o = order if order is not None else sorted(range(len(c)), key=lambda i: -c[i])
    lay = []
    z = 0
    while z < 1.2 - 1e-9:
        for i in o:
            t = r[i] * P
            if t > 1e-9:
                lay.append((c[i] - 1, t))
        z += P
    zb, pat = slab(lay)
    v, _ = run(zb, pat, N=N)
    return v


def job(rec):
    c, r = rec["c"], rec["r"]
    w = wall(c, r)
    out = {
        "c": c,
        "r": r,
        "wall": w.tolist(),
        "app90": rec["lin"][0],
        "app10": rec["lin"][3],
    }
    for P in (0.2, 0.08, 0.04):
        best = None
        perms = (
            list(itertools.permutations(range(len(c))))
            if P == 0.2
            else [tuple(sorted(range(len(c)), key=lambda i: -c[i]))]
        )
        for o in perms:
            t = top(c, r, P, list(o))
            d = de(t, w)
            if o == tuple(sorted(range(len(c)), key=lambda i: -c[i])):
                out["top_default_%g" % P] = t.tolist()
                out["de_default_%g" % P] = d
            if best is None or d < best[0]:
                best = (d, t.tolist(), o)
        out["de_best_%g" % P] = best[0]
        out["top_best_%g" % P] = best[1]
        out["best_order_%g" % P] = [c[i] for i in best[2]]
    out["de_app10_vs_wall"] = de(rec["lin"][3], w)
    return out


if __name__ == "__main__":
    with Pool(4) as p:
        res = p.map(job, sel, chunksize=4)
    json.dump(res, open("e1.json", "w"))
    for k in [
        "de_default_0.2",
        "de_best_0.2",
        "de_default_0.08",
        "de_default_0.04",
        "de_app10_vs_wall",
    ]:
        a = np.array([x[k] for x in res])
        print(
            k,
            "median %.1f  p90 %.1f  max %.1f"
            % (np.median(a), np.percentile(a, 90), a.max()),
        )
