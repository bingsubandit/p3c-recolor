# diagnostic: TK with forward scattering g (HG), wedge-only per-channel fit of (mut, alb)
import sys, os, json, numpy as np
import tkfit as F
from lib import *
from scipy.optimize import minimize
from multiprocessing import Pool

GK = float(sys.argv[1])
out = sys.argv[2]
GG = np.zeros(5)
GG[K] = GK


def loss(x, ch):
    mut = float(np.exp(x[0]))
    alb = float(1 / (1 + np.exp(-x[1])))
    mu = MU0.copy()
    al = AL0.copy()
    mu[K, ch] = mut
    al[K, ch] = alb
    r = [
        np.log(
            (tile(mu, al, t, k, ch, N=F.NPH, g=GG) * F.GAINV[ch] + F.EPS)
            / (F.MEAS[(t, s)][ch] + F.EPS)
        )
        for t, k, s in F.cells()
    ]
    return float(np.sum(np.square(r)))


def fit(a):
    ch, x0 = a
    res = minimize(
        loss,
        x0,
        args=(ch,),
        method="Nelder-Mead",
        options=dict(
            xatol=0.01,
            fatol=1e-4,
            maxfev=100,
            initial_simplex=[x0, [x0[0] + 0.7, x0[1]], [x0[0], x0[1] + 1.0]],
        ),
    )
    return (
        ch,
        float(np.exp(res.x[0])),
        float(1 / (1 + np.exp(-res.x[1]))),
        float(res.fun),
        res.nfev,
    )


if __name__ == "__main__":
    x0 = [np.log(0.4 / (1 - GK)), 0.0]
    with Pool(3) as p:
        res = p.map(fit, [(c, x0) for c in range(3)])
    print(res)
    json.dump(dict(g=GK, res=res), open(out, "w"))
