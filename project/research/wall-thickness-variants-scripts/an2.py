import sys, json, numpy as np
from fis2 import *
from designs import *

SET = sys.argv[1]
JB = Jac(f"jac_{SET}.pkl")
cols = [
    "all",
    "cav1",
    "cav2",
    "cav3",
    "cav4",
    "cav6",
    "inf2",
    "inf3",
    "solid",
    "thin0.84",
    "top",
    "k:kc",
    "k:kw",
    "k:kmix",
    "k:mix",
    "k:solo",
    "solo K solid",
    "K-containing",
]
res = {}


def go(name, dz):
    feats = dz(JB)
    S = postcov(JB, feats)
    sd = predsd(JB, S)
    r = summarize(sd)
    r["nobs"] = len(feats)
    sdp = np.sqrt(np.diag(S))
    r["sd"] = {
        PN[i]: round(float(sdp[i]), 4)
        for i in [
            IX[n]
            for n in (
                "lmu_Kr",
                "lalb_Kr",
                "lmu_Cr",
                "lmu_Mg",
                "lmu_Wg",
                "g_K",
                "g_C",
                "Ri",
                "Rb",
                "dK",
                "hW",
                "hC",
            )
        ]
    }
    lam = lambda n, d: d * d * max(1 / S[IX[n], IX[n]] - 1 / PRIOR_SD[IX[n]] ** 2, 0)
    r["lam"] = {
        "cavT-0.05": lam("Rb", 0.05),
        "gK+0.3": lam("g_K", 0.3),
        "hC0.3": lam("hC", 0.3),
        "dK.004": lam("dK", 0.004),
    }
    res[name] = r
    print(
        f"{name:36s} n{len(feats):4d} "
        + " ".join(f"{r[c]:5.2f}" for c in cols)
        + "  lam "
        + " ".join(f"{v:.0f}" for v in r["lam"].values()),
        flush=True,
    )


print(" " * 42 + " ".join(f"{c[:5]:>5s}" for c in cols))
go("prior only", lambda JB: [])
for v, ex in VARS.items():
    go(v, main(SET, ex))
for q, fn in Q3.items():
    go("Q3 " + q, fn(SET))
if SET != "S":
    for a in ADDONS:
        go("ADD-ON " + a, addon(SET, a))
json.dump(res, open(f"an2_{SET}.json", "w"), indent=1)
