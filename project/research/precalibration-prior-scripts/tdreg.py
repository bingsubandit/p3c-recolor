import sys

sys.path.insert(0, ".")
from lib import *

E = json.load(
    open(
        "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/prusa/src/data/filament-library-hueforge.json"
    )
)["entries"]
rows = []
for e in E:
    s = (e["material"] + " " + e["name"]).lower()
    if (
        not e.get("td")
        or e["td"] >= 20
        or any(
            k in s
            for k in (
                "trans",
                "clear",
                "silk",
                "glow",
                "marble",
                "galaxy",
                "sparkle",
                "glitter",
                "natural",
                "metal",
                "wood",
                "carbon",
                "cf",
            )
        )
    ):
        continue
    if "PLA" not in e["material"].upper():
        continue
    L = lab(hexlin(e["hex"]))
    rows.append(
        (L[0], math.hypot(L[1], L[2]), e["td"], e["brand"], e["name"], e["hex"])
    )
A = np.array([r[:3] for r in rows])
print(len(rows), "median TD", np.median(A[:, 2]))
L, C, td = A.T
y = np.log(td)
for name, X in (
    ("const", np.ones((len(y), 1))),
    ("L", np.c_[np.ones_like(L), L]),
    ("L,C", np.c_[np.ones_like(L), L, C]),
    ("L,L2,C", np.c_[np.ones_like(L), L, L**2 / 100, C]),
):
    # 10-fold CV by brand
    br = np.array([r[3] for r in rows])
    ub = sorted(set(br))
    err = []
    for i, b in enumerate(ub):
        te = br == b
        w = np.linalg.lstsq(X[~te], y[~te], rcond=None)[0]
        err += list(np.abs(X[te] @ w - y[te]))
    w = np.linalg.lstsq(X, y, rcond=None)[0]
    print(name, "LOBO median |dlogTD| %.3f" % np.median(err), "coef", np.round(w, 4))
for Lb in (20, 40, 60, 80, 95):
    m = (L > Lb - 10) & (L <= Lb + 10)
    print("L~", Lb, "n", m.sum(), "median TD %.2f" % np.median(td[m]))
