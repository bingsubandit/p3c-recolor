import sys, json, numpy as np
from lib import *
from scipy.optimize import minimize
from multiprocessing import Pool

EPS = 0.005
NPH = 4000
MEAS = wedge_meas()
GAIN = np.array([1.0, 1.0, 1.0])  # set below from bare W


def nub_meas():
    out = {}
    for r in R:
        if (
            r["print"] == "P3C translucent black test v2"
            and r.get("region") == "wall"
            and r["swatch"].startswith("Row A K")
        ):
            out.setdefault(r["swatch"], []).append(np.array(r["measured"]["lin"]))
    return {k: np.mean(v, 0) for k, v in out.items()}


import os

STRIPSEL = os.environ.get("STRIPS", "YMCW")


def cells():
    return [
        (t, k, s) for t in TH for k, s in enumerate("YMCW") if t > 0 and s in STRIPSEL
    ]


def pred_ch(mut, alb, ch, N=NPH):
    mu = MU0.copy()
    al = AL0.copy()
    mu[K, ch] = mut
    al[K, ch] = alb
    return {(t, s): tile(mu, al, t, k, ch, N=N) for t, k, s in cells()}, mu, al


def loss_ch(x, ch, wnub, nubs, gain):
    mut = float(np.exp(x[0]))
    alb = float(1 / (1 + np.exp(-x[1])))
    P, mu, al = pred_ch(mut, alb, ch)
    r = [
        np.log((P[(t, s)] * gain + EPS) / (MEAS[(t, s)][ch] + EPS))
        for t, k, s in cells()
    ]
    L = float(np.sum(np.square(r)))
    if wnub > 0:
        ps = wall1(mu, al, [K], [0.2], 9.0, ch, N=6000, rb=0.0)
        p3 = wall1(mu, al, [K], [0.2], 1.2, ch, N=6000)
        L += wnub * (
            np.log((ps + EPS) / (nubs["solid"][ch] + EPS)) ** 2
            + np.log((p3 + EPS) / (nubs["3w"][ch] + EPS)) ** 2
        )
    return L


def fit_ch(args):
    ch, wnub, x0 = args
    nubs = NUBS
    res = minimize(
        loss_ch,
        x0,
        args=(ch, wnub, nubs, GAINV[ch]),
        method="Nelder-Mead",
        options=dict(
            xatol=0.01,
            fatol=1e-4,
            maxfev=120,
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


N0 = nub_meas()
NUBS = (
    {"solid": N0["Row A K solid (12 walls)"], "3w": N0["Row A K (3 walls)"]}
    if N0
    else None
)
pW = np.array([tile(MU0, AL0, 0.0, 3, c, N=20000) for c in range(3)])
GAINV = MEAS[(0.0, "W")] / pW
if __name__ == "__main__":
    wnub = float(sys.argv[1])
    out = sys.argv[2]
    print("nubs", NUBS, "gain", GAINV, flush=True)
    with Pool(3) as p:
        X0 = json.loads(os.environ.get("X0", "[[1.5,0.5],[1.5,0.5],[1.5,0.5]]"))
        res = p.map(
            fit_ch,
            [
                (c, wnub, [np.log(X0[c][0]), np.log(X0[c][1] / (1 - X0[c][1]))])
                for c in range(3)
            ],
        )
    print(res)
    json.dump(dict(wnub=wnub, gain=GAINV.tolist(), res=res), open(out, "w"))
