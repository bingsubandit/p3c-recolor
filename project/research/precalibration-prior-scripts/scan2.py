import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *


def r(name, P, th):
    print(name, th, fmt(score(P, th)), flush=True)


fs = [CK_FIL[h] for h in CK_FIL]
print("CK mu for eff c=3:", np.round(P_eff({"c": 3})(fs)[0][:, 0], 2))
for c in (1.5, 3, 6):
    for umin in (1e-3, 1e-2):
        r("eff", P_eff, {"c": c, "umin": umin})
r("eff", P_eff, {"c": 3, "q": 0.25})
r("eff", P_eff, {"c": 3, "dtd": 4})
