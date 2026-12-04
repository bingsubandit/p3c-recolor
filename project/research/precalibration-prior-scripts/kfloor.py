import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

th = {"b": [1.12, -0.4, 0.0, -0.375]}
for sd in (7, 11):
    for s in ("MT", "CK", "PF", "PH"):
        F, MX, k = SETS[s]
        e = evaluate(P_featk(th), F, MX, k, photons=20000, patch=(k == "p3c"), seed=sd)
        extra = ""
        if s == "MT":
            for g in ("Y+K", "K+W"):
                I = [i for i, m in enumerate(MX) if m["name"].startswith(g)]
                extra += " %s %.1f" % (g, np.median(e[I]))
        print(
            "KFLOOR seed",
            sd,
            s,
            "median %.2f p90 %.2f" % (np.median(e), np.percentile(e, 90)),
            extra,
            flush=True,
        )
