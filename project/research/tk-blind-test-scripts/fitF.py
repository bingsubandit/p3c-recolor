# diagnostic: angle-dependent Fresnel (n=1.5, TIR) at the top surface instead of constant Ri=0.6; TK wedge-only fit
import sys, json, numpy as np
import tkfit as F
from lib import *
from tkk import topstripF
from scipy.optimize import minimize
from multiprocessing import Pool


def tileF(mu, al, t, k, ch, N):
    c = k * SW + SW / 2
    return topstripF(
        K,
        t,
        STRIPS,
        SW,
        DB,
        np.ascontiguousarray(mu[:, ch]),
        np.ascontiguousarray(al[:, ch]),
        G0,
        RP,
        N,
        (31 + ch * 101 + k * 7 + int(t * 10) * 13),
        RI,
        c - HB,
        c + HB,
    )


pW = np.array([tileF(MU0, AL0, 0.0, 3, c, 20000) for c in range(3)])
GAIN = F.MEAS[(0.0, "W")] / pW


def loss(x, ch):
    mu = MU0.copy()
    al = AL0.copy()
    mu[K, ch] = float(np.exp(x[0]))
    al[K, ch] = float(1 / (1 + np.exp(-x[1])))
    r = [
        np.log(
            (tileF(mu, al, t, k, ch, F.NPH) * GAIN[ch] + F.EPS)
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
    print(
        "gain",
        GAIN,
        "bare",
        {
            s: [round(tileF(MU0, AL0, 0.0, k, c, 20000) * GAIN[c], 4) for c in range(3)]
            for k, s in enumerate("YMCW")
        },
        flush=True,
    )
    with Pool(3) as p:
        res = p.map(fit, [(c, [np.log(0.4), 0.0]) for c in range(3)])
    print(res)
    json.dump(dict(res=res, gain=GAIN.tolist()), open(sys.argv[1], "w"))
