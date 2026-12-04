"""(1) K-vs-W hiding contrast vs thickness for solo filaments and mixes, each set, opaque-black and white cores.
(2) Extinction-vs-albedo information per thickness (single and pairs) for representative channels."""

import numpy as np, pickle, itertools, sys
from multiprocessing import Pool
import wm
from wm import *

wm.MUMAX = 20.0
TS = [0.42, 0.84, 1.26, 1.68, 2.52, 3.36, 5.0, 7.0, 10.0]
OPK = (22.0, 0.28)  # opaque black core (shipped K-like)
WC = (10.0, 0.9993)  # white core (shipped W green)
CORE = 8.0


def run1(mats, fil, zend, t, core, N, seed, psi=15):
    """mats: list of (mu,alb,g); core: (mu,alb) appended; face 90deg, D=t, solid core 8 mm, escape"""
    mut = np.array([m[0] for m in mats] + [core[0]])
    alb = np.array([m[1] for m in mats] + [core[1]])
    g = np.array([m[2] for m in mats] + [0.0])
    ci = len(mats)
    nreg, rs, re, rt, rm, sc, term, termr = layout(t, ("core", ci, CORE))
    return run(
        0,
        90.0,
        float(psi),
        0.2,
        float(t),
        0.6,
        -1e60,
        0.0,
        1.0,
        0.0,
        0.0,
        0,
        fil,
        zend,
        fil,
        zend,
        mut,
        alb,
        g,
        max(20.0, mut.max()),
        nreg,
        rs,
        re,
        rt,
        rm,
        sc,
        term,
        termr,
        N,
        seed,
        1.0,
    )


def task_rec(a):
    st, recc, t, ci, ch = a
    th = base(st)
    comps, ratios = recc
    fil, z, mut, alb, gg = materials(th, comps, ratios, 0.2, ch)
    z = z.copy()
    z[-1] = 0.2
    mats = list(zip(mut, alb, gg))
    core = OPK if ci == 0 else WC
    return a, run1(mats, fil.astype(np.int64), z, t, core, 8000, 1234 + ch)


CASES = {
    "S K (opaque) R": (21.3, 0.271),
    "S C red": (1.88, 0.46),
    "S C blue": (2.16, 0.994),
    "S M green": (3.13 * 1.6, 0.554),
    "S Y blue": (18.7 * 0.7, 0.562),
    "S W": (10.0, 0.9994),
    "TK": (0.434, 0.591),
    "TT C red": (0.376, 0.46),
    "TT C blue": (0.43, 0.994),
    "TT M green": (1.0, 0.554),
}


def task_fil(a):
    name, t, ci, dl, da = a
    mu, al = CASES[name]
    mu = mu * np.exp(dl)
    la = np.log(al / (1 - al)) + da
    al = 1 / (1 + np.exp(-la))
    core = OPK if ci == 0 else WC
    return a, run1(
        [(mu, al, 0.0)], np.array([0], np.int64), np.array([0.2]), t, core, 12000, 777
    )


if __name__ == "__main__":
    from feats2 import rec

    RECS = {
        "C": rec({C: 1}),
        "M": rec({M: 1}),
        "Y": rec({Y: 1}),
        "K": rec({K: 1}),
        "W": rec({W: 1}),
        "K10W90": rec({K: 0.1, W: 0.9}),
        "K50W50": rec({K: 0.5, W: 0.5}),
        "C80K20": rec({C: 0.8, K: 0.2}),
        "C50K50": rec({C: 0.5, K: 0.5}),
        "C25M25Y50": rec({C: 0.25, M: 0.25, Y: 0.5}),
        "M40Y10W50": rec({M: 0.4, Y: 0.1, W: 0.5}),
    }
    tasks = [
        (st, RECS[n], t, ci, ch)
        for st in ("S", "TK", "TT")
        for n in RECS
        for t in TS
        for ci in (0, 1)
        for ch in range(3)
    ]
    ftasks = [
        (n, t, ci, dl, da)
        for n in CASES
        for t in TS
        for ci in (0, 1)
        for dl, da in ((0, 0), (0.05, 0), (-0.05, 0), (0, 0.05), (0, -0.05))
    ]
    with Pool(4) as p:
        R = dict(p.map(task_rec, tasks, chunksize=4))
        Fv = dict(p.map(task_fil, ftasks, chunksize=4))
    pickle.dump(dict(R=R, F=Fv, RECS=RECS, TS=TS, CASES=CASES), open("sat.pkl", "wb"))
    print("done")
