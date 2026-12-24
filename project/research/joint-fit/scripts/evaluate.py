"""Full evaluation of a model: walls (train, all items), wedge p1/p2/p3, check print (engine + app kernel), black mixes.
usage: evaluate.py model.json|shipped|shipped_reinv out.json [appN]"""

import sys, json, numpy as np

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint",
)
from engine import *
from mc3c import reflect_slope_c

src, out = sys.argv[1], sys.argv[2]
APPN = int(sys.argv[3]) if len(sys.argv) > 3 else 100000
if src == "shipped":
    m = shipped()
elif src == "shipped_reinv":
    m = invert(Model(shipped().mu, shipped().Rb))
else:
    j = json.load(open(src))
    m = Model(j["mu"], j["Rb"], j.get("gvec"), alb=j["alb"])
R = {
    "src": src,
    "mu": m.mu.tolist(),
    "alb": m.alb.tolist(),
    "Rb": m.Rb,
    "g": m.g.tolist(),
}
we = wall_errs(m)
R["walls"] = we
R["walls_median"] = float(np.median([x for _, x in we]))
R["walls_mean"] = float(np.mean([x for _, x in we]))
for ph in ("p1", "p2", "p3"):
    WMx = wedge_meas(ph)
    e76 = wedge_errs(m, WMx)
    e00 = wedge_errs(m, WMx, de00)
    R[f"wedge_{ph}"] = dict(
        median76=float(np.median([x for _, x in e76])),
        mean76=float(np.mean([x for _, x in e76])),
        median00=float(np.median([x for _, x in e00])),
        contrast={
            k: [[round(a, 1), round(b, 1)] for a, b in v]
            for k, v in wedge_contrast(m, WMx).items()
        },
        tiles=[[list(k), round(x, 2)] for k, x in e00],
    )
ck = ck_errs(m)
R["check_engine"] = ck
R["check_engine_median"] = float(np.median([x for _, x in ck]))
ck0 = ck_errs(m, False)
R["check_engine_nopatch"] = ck0
R["check_engine_nopatch_median"] = float(np.median([x for _, x in ck0]))
R["blk_raw"] = [(n, d, list(p), list(q)) for n, d, p, q in blk_errs(m, False)]
R["blk_patch"] = [(n, d, list(p), list(q)) for n, d, p, q in blk_errs(m, True)]
# app kernel (mc3c reflect_slope_c at 90 deg, forward cone estimator) for the check print; g must be 0 there
for PATCH in (True, False):
    if np.any(m.g):
        break
    if True:
        P = []
        for i, (c, r) in enumerate(CK_MIX):
            er = effective_ratios(list(c), list(r)) if PATCH else list(r)
            kp = [(cc, rr) for cc, rr in zip(c, er) if rr > 0]
            fil, z = stack([a for a, _ in kp], [b for _, b in kp])
            P.append(
                lab(
                    [
                        reflect_slope_c(
                            fil,
                            z,
                            LH,
                            1.2,
                            -1,
                            np.ascontiguousarray(m.mu[:, ch]),
                            np.ascontiguousarray(m.alb[:, ch]),
                            m.Rb,
                            APPN,
                            7 + ch,
                            RI,
                            90.0,
                        )
                        for ch in range(3)
                    ]
                )
            )
        e = [de00(P[i], CK_LAB[i]) for i in range(11)]
        sfx = "" if PATCH else "_nopatch"
        R["check_app" + sfx] = list(zip(CK_NAMES, e))
        R["check_app" + sfx + "_median"] = float(np.median(e))
        R["check_app" + sfx + "_lab"] = [list(p) for p in P]
json.dump(R, open(out, "w"), indent=1)
print(
    src,
    "walls med/mean",
    round(R["walls_median"], 2),
    round(R["walls_mean"], 2),
    "| wedge p1 med76",
    round(R["wedge_p1"]["median76"], 2),
    "med00",
    round(R["wedge_p1"]["median00"], 2),
    "| check engine patch/nopatch",
    round(R["check_engine_median"], 2),
    round(R["check_engine_nopatch_median"], 2),
    "app",
    round(R.get("check_app_median", -1), 2),
    round(R.get("check_app_nopatch_median", -1), 2),
)
