# diagnostic: TK optics + an additive surface-reflection offset s (per channel, applied to TK-covered tiles only)
import sys, json, numpy as np
import tkfit as F
from lib import *
from scipy.optimize import minimize
from multiprocessing import Pool


def loss(x, ch):
    mu = MU0.copy()
    al = AL0.copy()
    mu[K, ch] = float(np.exp(x[0]))
    al[K, ch] = float(1 / (1 + np.exp(-x[1])))
    s = float(np.exp(x[2]))
    r = [
        np.log(
            (tile(mu, al, t, k, ch, N=F.NPH) * F.GAINV[ch] + s + F.EPS)
            / (F.MEAS[(t, s_)][ch] + F.EPS)
        )
        for t, k, s_ in F.cells()
    ]
    return float(np.sum(np.square(r)))


def fit(a):
    ch, x0 = a
    sim = [
        x0,
        [x0[0] + 0.7, x0[1], x0[2]],
        [x0[0], x0[1] + 1.0, x0[2]],
        [x0[0], x0[1], x0[2] + 1.0],
    ]
    res = minimize(
        loss,
        x0,
        args=(ch,),
        method="Nelder-Mead",
        options=dict(xatol=0.01, fatol=1e-4, maxfev=150, initial_simplex=sim),
    )
    return (
        ch,
        float(np.exp(res.x[0])),
        float(1 / (1 + np.exp(-res.x[1]))),
        float(np.exp(res.x[2])),
        float(res.fun),
        res.nfev,
    )


if __name__ == "__main__":
    with Pool(3) as p:
        res = p.map(
            fit, [(c, [np.log(0.3), np.log(0.3 / 0.7), np.log(0.01)]) for c in range(3)]
        )
    print(res)
    json.dump(dict(res=res), open(sys.argv[1], "w"))
