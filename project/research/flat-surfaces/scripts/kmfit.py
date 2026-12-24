import json, numpy as np, sys

sys.path.insert(0, ".")
from mctop import de
import km
from scipy.optimize import minimize

D = json.load(open("e2mc.json")) + [
    dict(lay=[(x["f"], x["d"])], base=x["base"], rgb=x["rgb"])
    for x in json.load(open("e4.json"))
]


def loss(p, ret=False):
    P = dict(
        kK=np.exp(p[0]), kS=np.exp(p[1]), s=np.exp(p[2]), ri=1 / (1 + np.exp(-p[3]))
    )
    e = [de(km.refl([tuple(l) for l in x["lay"]], x["base"], p=P), x["rgb"]) for x in D]
    return (P, np.array(e)) if ret else float(np.mean(np.square(e)))


r = minimize(
    loss,
    [np.log(2), np.log(0.75), 0, 0.4],
    method="Nelder-Mead",
    options=dict(maxiter=600),
)
P, e = loss(r.x, True)
print(P)
print(
    "KM vs MC dE: mean %.2f median %.2f p90 %.2f max %.2f n=%d"
    % (e.mean(), np.median(e), np.percentile(e, 90), e.max(), len(e))
)
json.dump(P, open("kmpar.json", "w"))
