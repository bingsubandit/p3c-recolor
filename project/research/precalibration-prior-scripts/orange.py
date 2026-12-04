import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

exec(open("prusa_ck.py").read().split("for XN")[0].split("from ev import *")[1])
for s in ("PF", "PH"):
    F, MX, k = SETS[s]
    e, PR = evaluate(P_base({}), F, MX, k, ret_pred=True, photons=20000)
    for i, m in enumerate(MX):
        if any(F[h]["name"] == "Prusa Orange" for h in m["hex"]):
            pl = lab(PR[i] / WL)
            pp = prusa(list(zip(m["hex"], m["ratios"])))
            print(
                s,
                " + ".join(
                    "%s %.2f" % (F[h]["name"][:12], r)
                    for h, r in zip(m["hex"], m["ratios"])
                ).ljust(52),
                "meas %5.1f %5.1f %5.1f ours %5.1f %5.1f %5.1f (%.0f) prusa %5.1f %5.1f %5.1f (%.0f)"
                % (*m["lab"], *pl, e[i], *pp, de00(m["lab"], pp)),
            )
