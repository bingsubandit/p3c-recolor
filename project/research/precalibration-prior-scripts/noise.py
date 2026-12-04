import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

F, MX, k = SETS["PH"]
hx = list(F)
idx = {h: i for i, h in enumerate(hx)}
mut, alb = P_base({})([F[h] for h in hx])
mixes = [
    ([idx[h] for h in m["hex"]], m["ratios"], geom_prusa(m["ratios"], 0.15)) for m in MX
]
ref = predict(mixes, mut, alb, 60000, patch=False, seed=101)
for ph in (3000, 8000, 20000):
    p = predict(mixes, mut, alb, ph, patch=False, seed=7)
    d = [de00(lab(a / WL), lab(b / WL)) for a, b in zip(p, ref)]
    print(
        ph,
        "MC noise dE median %.2f p90 %.2f" % (np.median(d), np.percentile(d, 90)),
        flush=True,
    )
e = [de00(m["lab"], lab(r / WL)) for m, r in zip(MX, ref)]
print(
    "baseline PH at 60000 photons median %.2f p90 %.2f"
    % (np.median(e), np.percentile(e, 90))
)
