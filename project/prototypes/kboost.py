import sys, json, numpy as np

sys.path.insert(0, ".")
import photofit as P
from common import lab_lin, de

r = json.load(open("res/mc_1_-1.json"))
mu = np.array(r["info"]["mu"])
Rb = r["info"]["Rb"]
alb = P.invert(mu, Rb)
C, M, Y, K, W = 0, 1, 2, 3, 4
meas = {
    ("Y", p): lab_lin(*it[5])
    for it in P.items
    for p in (2, 5, 10, 20, 33, 50)
    if it[0] == f"Y+K {p}%K"
}
meas.update(
    {
        ("W", p): lab_lin(*it[5])
        for it in P.items
        for p in (5, 10, 20, 33, 50)
        if it[0] == f"K+W {p}%K"
    }
)
u = {
    "C": [(5, (19.0, -3.0, -5.2)), (20, (18.6, -1.3, -2.7)), (50, (13.3, -1.0, -0.5))],
    "M": [(5, (23.5, 7.3, -4.1)), (20, (19.6, 3.1, -1.1)), (50, (8.8, -0.3, 1.1))],
}
for n, l in u.items():
    for p, v in l:
        meas[(n, p)] = v
idx = {"C": C, "M": M, "Y": Y, "W": W}


def pred(n, k):
    it = ("x", [idx[n], K], [1 - k, k], -1, 1.2, None)
    return lab_lin(*P.mc_pred(it, mu, alb, Rb))


cache = {}


def pk(n, k):
    k = round(min(k, 1.0), 3)
    if (n, k) not in cache:
        cache[(n, k)] = pred(n, k)
    return cache[(n, k)]


res = {}
for s in (1, 1.5, 2, 2.5, 3, 3.5, 4, 5):
    rows = []
    for (n, p), m in sorted(meas.items()):
        ss = 1 if n == "W" else s
        kk = min(1, max(p, 5) / 100 * ss)
        pr = pk(n, kk)
        rows.append((n, p, round(m[0], 1), round(pr[0], 1), round(de(pr, m), 1)))
    fit = [r for r in rows if r[1] > 10]
    print(
        "s",
        s,
        "median dE fit(>10%K)",
        np.median([r[4] for r in fit]),
        "low",
        np.median([r[4] for r in rows if r[1] <= 10]),
    )
    res[s] = rows
json.dump({str(k): v for k, v in res.items()}, open("kboost.json", "w"))
for s in (1, 3):
    print(s)
    [print(r) for r in res[s]]
