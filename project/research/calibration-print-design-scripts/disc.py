"""structure-discrimination: noncentrality of each effect if the fit omits it (Schur complement)."""

import numpy as np
from mdl import *
from analyze import FI, PRIOR, post, predrms, sel, FT, report

EFFECTS = {
    "fwd-scatter g=+0.3 all": {f"g_{c}": 0.3 for c in FN},
    "black dispersed in colour hC=0.3": {"hC": 0.3},
    "black dispersed in white hW=0.3": {"hW": 0.3},
    "extra K dose 0.004mm/layer": {"dK": 0.004},
    "chromatic dose 0.004mm/layer": {"dC": 0.004},
    "surface Ri +0.1": {"Ri": 0.1},
    "interior Rb -0.05": {"Rb": -0.05},
}


def lam(ix, eff):
    F = PRIOR.copy()
    for i in ix:
        F += FI[i]
    F = (
        F - PRIOR
    )  # data information only for the effect direction; prior kept on the others
    F2 = F + PRIOR
    s = [IX[k] for k in eff]
    d = np.array([eff[k] for k in eff])
    o = [i for i in range(NP) if i not in s]
    Fss = F[np.ix_(s, s)]
    Fso = F[np.ix_(s, o)]
    Foo = F2[np.ix_(o, o)]
    Sc = Fss - Fso @ np.linalg.solve(Foo, Fso.T)
    return float(d @ Sc @ d)


def disc_table(ix):
    return {k: round(lam(ix, e), 1) for k, e in EFFECTS.items()}
