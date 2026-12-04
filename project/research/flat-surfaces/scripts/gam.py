import json, numpy as np, sys

sys.path.insert(0, ".")
from mctop import lab
from scipy.spatial import ConvexHull, cKDTree

R = json.load(open("/home/claude/fs-app/app/src/assets/recipes.json"))["recipes"]
wall = np.array([lab(r["lin"][0]) for r in R])
app10 = np.array([lab(r["lin"][3]) for r in R])
rgb = np.load("e2_rgb.npy")
st = json.load(open("e2_stacks.json"))
S = np.array([lab(c) for c in rgb])


def vol(X):
    return ConvexHull(X).volume


def cover(T, X, name):
    d, _ = cKDTree(X).query(T)
    print(
        "%-34s hullVol %8.0f  wall colours within dE<3: %3.0f%%  <5: %3.0f%%  <10: %3.0f%%  median %.1f"
        % (
            name,
            vol(X),
            100 * (d < 3).mean(),
            100 * (d < 5).mean(),
            100 * (d < 10).mean(),
            np.median(d),
        )
    )
    return d


print("wall hull %.0f" % vol(wall), " app10 hull %.0f" % vol(app10))
n = np.array([len(s) for s in st])
tot = np.array([sum(t for _, t in s) for s in st])
cover(wall, S[n == 1], "stack: 1 layer over white")
cover(wall, S[n <= 2], "stack: <=2 layers over white")
cover(wall, S, "stack: <=3 layers over white")
cover(wall, S[tot <= 0.41], "stack: <=3 layers, total<=0.4mm")
d = cover(wall, S, "x")
# which wall colours are hard?
bad = np.argsort(-d)[:10]
for i in bad:
    print(R[i]["c"], R[i]["r"], np.round(wall[i]), "%.1f" % d[i])
# chroma/lightness extremes
for nm, X in (("wall", wall), ("stack3", S)):
    C = np.hypot(X[:, 1], X[:, 2])
    print(
        nm,
        "L range %.0f-%.0f  max chroma %.0f" % (X[:, 0].min(), X[:, 0].max(), C.max()),
    )
np.save("wall_lab.npy", wall)
