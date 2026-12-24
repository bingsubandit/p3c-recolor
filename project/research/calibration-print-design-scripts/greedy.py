import numpy as np, json, sys
from disc import *
from analyze import CUR, WEDGE, KL, MIXD22, REC_SOLO, HJ, KINDS

SOLO_SET = lambda geoms: sel(REC_SOLO, geoms)


def crit(F):
    S = np.linalg.inv(F)
    q = np.einsum("hkp,pq,hkq->hk", HJ, S, HJ).sum(1).mean()
    return q


def greedy_recipes(geoms, base_ix, n=24, pool=None):
    pool = pool or FT.MIXES
    F = PRIOR.copy()
    for i in base_ix:
        F += FI[i]
    chosen = []
    infos = {
        FT.rk(r): sum((FI[i] for i in sel([r], geoms)), np.zeros((NP, NP)))
        for r in pool
    }
    while len(chosen) < n:
        best = None
        bv = 1e9
        for r in pool:
            k = FT.rk(r)
            if k in chosen:
                continue
            v = crit(F + infos[k])
            if v < bv:
                bv = v
                best = k
        chosen.append(best)
        F += infos[best]
    return chosen, np.sqrt(crit(F))


if __name__ == "__main__":
    WALLROOF = ["wall", "roofF"]
    NUB = ["wall", "roofF", "roofT", "top"]
    soloN = SOLO_SET(["wall", "roofF", "roofT", "top"])
    for nm, geoms, base in [
        ("wall+roofF", WALLROOF, SOLO_SET(WALLROOF)),
        ("nub4", NUB, soloN),
        ("nub4+wedge", NUB, soloN + WEDGE),
        ("nub4+wall08", NUB + ["wall08"], soloN),
        ("nub4+sideKW1", NUB + ["sideK1", "sideW1"], soloN),
        ("nub4+slab0.4", NUB + ["slabK0.4", "slabW0.4"], soloN),
    ]:
        ch, v = greedy_recipes(geoms, base)
        print(nm, round(v, 3), ch, flush=True)
