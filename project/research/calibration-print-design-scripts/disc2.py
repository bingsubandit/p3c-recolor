import numpy as np
from disc import *
from analyze import FJ, FI
from fisher import SIG


def aniso_col(i):
    f = FT.FEATS[i]
    th = f["spec"][3]
    if th < 45:
        return np.zeros(3)
    J = FJ[i]
    return (
        sum(J[:, IX[f"lmu_{c}{ch}"]] for c in FN for ch in "rgb") * 0.2 / SIG[f["cls"]]
    )


def lam_aniso(ix):
    F = PRIOR.copy()
    b = np.zeros(NP)
    a = 0.0
    for i in ix:
        F += FI[i]
        e = aniso_col(i)
        Jw = FJ[i] / SIG[FT.FEATS[i]["cls"]]
        b += Jw.T @ e
        a += e @ e
    return float(a - b @ np.linalg.solve(F, b))


def full(ix):
    d = disc_table(ix)
    d["anisotropy 20% side-on"] = round(lam_aniso(ix), 1)
    S = post(ix)
    sd = np.sqrt(np.diag(S))
    d["sd_gamF"] = round(float(sd[IX["gamF"]]), 3)
    d["sd_gamT"] = round(float(sd[IX["gamT"]]), 3)
    d["predRMS"] = round(predrms(S), 2)
    return d
