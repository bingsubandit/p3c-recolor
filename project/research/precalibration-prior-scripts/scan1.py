import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *


def r(name, P, th):
    print(name, th, fmt(score(P, th)), flush=True)


for K in (7, 14, 28):
    r("base", P_base, {"K": K})
for dtd in (1.0, 4.0):
    r("base", P_base, {"dtd": dtd})
r("base", P_base, {"tdhex": 1})
for Ks in (4, 8, 14, 28):
    r("sa", P_sa, {"Ks": Ks})
r("sa", P_sa, {"Ks": 14, "tdhex": 1})
for gam in (0.25, 0.5, 1.0):
    r("gam", P_gam, {"gam": gam})
for s in (0.8, 0.9):
    r("base", P_base, {"s": s})
for g in (1.1, 1.25):
    r("base", P_base, {"g": g})
