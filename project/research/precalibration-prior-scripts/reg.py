import json, numpy as np, math

D = list(json.load(open("oracle_PF.json")).values()) + list(
    json.load(open("oracle_PH.json")).values()
)
y = np.log([d["mu"] for d in D])
L = np.array([d["L"] for d in D])
C = np.array([d["C"] for d in D])
has = np.array([d["td"] is not None for d in D])
ltd = np.array([math.log(d["td"]) if d["td"] else 0 for d in D])
print(
    "corr logmu vs L %.2f, C %.2f, logTD(has) %.2f"
    % (
        np.corrcoef(y, L)[0, 1],
        np.corrcoef(y, C)[0, 1],
        np.corrcoef(y[has], ltd[has])[0, 1],
    )
)
print("median mu %.2f" % np.exp(np.median(y)))
for nm, X in (
    ("const", np.c_[np.ones_like(L)]),
    ("L", np.c_[np.ones_like(L), L]),
    ("L,C", np.c_[np.ones_like(L), L, C]),
    ("logTD (has)", np.c_[np.ones_like(L), ltd, ~has]),
    ("logTD,L,C", np.c_[np.ones_like(L), ltd, ~has, L, C]),
):
    w = np.linalg.lstsq(X, y, rcond=None)[0]
    r = y - X @ w
    loo = []
    for i in range(len(y)):
        m = np.arange(len(y)) != i
        wi = np.linalg.lstsq(X[m], y[m], rcond=None)[0]
        loo.append(abs(X[i] @ wi - y[i]))
    print(
        "%-12s coef %s  rms %.2f  LOO median|r| %.2f"
        % (nm, np.round(w, 3), np.sqrt(np.mean(r**2)), np.median(loo))
    )
for d in sorted(D, key=lambda d: d["L"]):
    print(
        "%-26s L %5.1f C %5.1f td %-4s mu %6.2f"
        % (d["name"], d["L"], d["C"], d["td"], d["mu"])
    )
