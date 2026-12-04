import sys, numpy as np, json
from mdl import *
import feats as FT
from fisher import Jac, info_of, PRIOR, SIG

JB = Jac(sys.argv[1] if len(sys.argv) > 1 else "jac_v1.pkl")
FJ = [JB.feat_J(f)[0] for f in FT.FEATS]
FI = [info_of(J, f["cls"]) for J, f in zip(FJ, FT.FEATS)]
HJ = np.array([JB.held_J(h)[0] for h in FT.HELD])  # nH x 3 x NP
KINDS = np.array([h["kind"] for h in FT.HELD])
STRUCT = [
    IX[n]
    for n in ["g_C", "g_M", "g_Y", "g_K", "g_W", "Ri", "Rb", "dK", "hW", "hC", "dC"]
]


def rk(r):
    return FT.rk(r)


IDX = {(rk(f["rec"]), f["geom"]): i for i, f in enumerate(FT.FEATS)}


def sel(recs, geoms):
    out = []
    for r in recs:
        for g in geoms:
            k = (rk(r), g)
            if k in IDX:
                out.append(IDX[k])
    return out


def post(ix):
    F = PRIOR.copy()
    for i in ix:
        F += FI[i]
    return np.linalg.inv(F)


def predrms(S, kinds=None):
    m = np.ones(len(KINDS), bool) if kinds is None else np.isin(KINDS, kinds)
    q = np.einsum("hkp,pq,hkq->hk", HJ[m], S, HJ[m])
    return float(
        np.sqrt(q.sum(1).mean())
    )  # RMS Lab distance (sqrt of summed L,a,b variance)


def report(name, ix):
    S = post(ix)
    sd = np.sqrt(np.diag(S))
    r = dict(
        name=name,
        n=len(ix),
        all=predrms(S),
        **{
            k: predrms(S, [k])
            for k in ["wall", "wallK", "roof", "top", "wall12", "thin"]
        },
    )
    r["sd"] = {PN[i]: round(float(sd[i]), 4) for i in STRUCT}
    r["sd_lmu_med"] = float(np.median(sd[0:15]))
    r["sd_lmu"] = {PN[i]: round(float(sd[i]), 2) for i in range(15)}
    # isolation: posterior sd with others free vs only-this-param free (VIF^0.5)
    F = PRIOR.copy()
    for i in ix:
        F += FI[i]
    r["vif"] = {PN[i]: round(float(sd[i] * np.sqrt(F[i, i])), 2) for i in STRUCT}
    return r


REC_SOLO = FT.SOLO
MIXD22 = FT.MIX_D22
KL = FT.KLAD
CUR = sel(REC_SOLO, ["wall", "roofF"]) + sel(MIXD22, ["wall", "roofF"])
WEDGE = sel(
    [REC_SOLO[i] for i in (0, 1, 2, 4)],
    [f"slab{s}{t}" for s in "KW" for t in (0.2, 0.4, 0.8, 1.6)],
)
if __name__ == "__main__":
    res = []
    res.append(report("prior", []))
    res.append(report("CUR (22 walls+roofs)", CUR))
    res.append(report("CUR+wedge", CUR + WEDGE))
    res.append(report("CUR+wedge+Kladders(wall)", CUR + WEDGE + sel(KL, ["wall"])))
    # value of each geometry class added to CUR+WEDGE, applied to D22 mixes (and K ladders)
    basev = report("b", CUR + WEDGE + sel(KL, ["wall"]))["all"]
    print("base CUR+WEDGE+KL", round(basev, 3))
    for g in FT.MIX_G:
        ix = CUR + WEDGE + sel(KL, ["wall"]) + sel(MIXD22 + KL, [g])
        r = report("+" + g, ix)
        print(
            f"{g:10s} all {r['all']:.2f} wall {r['wall']:.2f} wallK {r['wallK']:.2f} roof {r['roof']:.2f} top {r['top']:.2f} thin {r['thin']:.2f} w12 {r['wall12']:.2f}",
            {k: r["sd"][k] for k in ["dK", "hC", "hW", "g_Y", "Ri", "Rb"]},
        )
    for g in FT.SOLO_G:
        ix = CUR + WEDGE + sel(KL, ["wall"]) + sel(REC_SOLO, [g])
        r = report("+solo " + g, ix)
        print(
            f"solo {g:10s} all {r['all']:.2f} top {r['top']:.2f} roof {r['roof']:.2f}",
            {k: r["sd"][k] for k in ["g_C", "g_Y", "g_W", "Ri", "Rb"]},
        )
    for r in res:
        print(json.dumps(r))
