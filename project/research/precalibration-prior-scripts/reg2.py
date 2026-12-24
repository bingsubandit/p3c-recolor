import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from ev import *

D = list(json.load(open("oracle_PF.json")).values()) + list(
    json.load(open("oracle_PH.json")).values()
)
T = np.array([np.maximum(0.02, hexlin(d["hex"]) * WL) for d in D])
A = inv_alb(np.full(T.shape, 6.5), T)
umin = np.log(np.maximum(1 - A.max(1), 1e-5))
umax = np.log(1 - A.min(1))
umean = np.log(1 - A).mean(1)
y = np.log([d["mu"] for d in D])
has = np.array([d["td"] is not None for d in D])
ltd = np.array([math.log(d["td"]) if d["td"] else 0 for d in D])
lt = np.log(T)
tmin = lt.min(1)
tmax = lt.max(1)
tmean = lt.mean(1)
feats = dict(umin=umin, umax=umax, umean=umean, tmin=tmin, tmax=tmax, tmean=tmean)
for k, v in feats.items():
    print(
        k,
        "corr %.2f" % np.corrcoef(y, v)[0, 1],
        " partial (has td) corr with resid after logTD: %.2f"
        % np.corrcoef(
            y[has] - np.polyval(np.polyfit(ltd[has], y[has], 1), ltd[has]), v[has]
        )[0, 1],
    )


def loo(X):
    r = []
    for i in range(len(y)):
        m = np.arange(len(y)) != i
        w = np.linalg.lstsq(X[m], y[m], rcond=None)[0]
        r.append(abs(X[i] @ w - y[i]))
    return np.median(r), np.mean(r)


one = np.ones_like(y)
for nm, X in (
    ("const", np.c_[one]),
    ("td", np.c_[one, ltd, ~has]),
    ("td+tmin", np.c_[one, ltd, ~has, tmin]),
    ("td+tmin+tmax", np.c_[one, ltd, ~has, tmin, tmax]),
    ("tmin,tmax", np.c_[one, tmin, tmax]),
    ("td+umin", np.c_[one, ltd, ~has, umin]),
    ("td+umean", np.c_[one, ltd, ~has, umean]),
):
    w = np.linalg.lstsq(X, y, rcond=None)[0]
    print("%-14s LOO med %.2f mean %.2f coef %s" % (nm, *loo(X), np.round(w, 3)))
