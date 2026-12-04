# E5: "recipe swap" - choose, for a flat face, a DIFFERENT palette recipe whose top-down (sublayer-stack) appearance matches the wall colour
import json, numpy as np, sys

sys.path.insert(0, ".")
from mctop import lab, de
import km
from scipy.spatial import cKDTree

P = json.load(open("kmpar.json"))
R = json.load(open("/home/claude/fs-app/app/src/assets/recipes.json"))["recipes"]
wall = np.load("wall_lab.npy")


def topstack(c, r, Pd=0.2, depth=1.2, below=None):
    o = sorted(range(len(c)), key=lambda i: -c[i])
    lay = []
    z = 0
    while z < depth - 1e-9:
        for i in o:
            if r[i] > 0:
                lay.append((c[i] - 1, r[i] * Pd))
        z += Pd
    return lay


# sanity vs MC E1
E1 = json.load(open("e1.json"))
e = [de(km.refl(topstack(x["c"], x["r"]), 4, p=P), x["top_default_0.2"]) for x in E1]
print(
    "KM vs MC on E1 tops: median %.1f p90 %.1f" % (np.median(e), np.percentile(e, 90))
)
for Pd in (0.2, 0.08):
    T = np.array([lab(km.refl(topstack(r["c"], r["r"], Pd), 4, p=P)) for r in R])
    same = np.linalg.norm(T - wall, axis=1)
    d, idx = cKDTree(T).query(wall)
    print(
        "period %.2f: same recipe on top: median dE %.1f, <5: %.0f%% | best swapped recipe: median %.1f, <3: %.0f%%, <5: %.0f%%, <10: %.0f%%"
        % (
            Pd,
            np.median(same),
            100 * (same < 5).mean(),
            np.median(d),
            100 * (d < 3).mean(),
            100 * (d < 5).mean(),
            100 * (d < 10).mean(),
        )
    )
    if Pd == 0.2:
        np.save("e5_toplab.npy", T)
