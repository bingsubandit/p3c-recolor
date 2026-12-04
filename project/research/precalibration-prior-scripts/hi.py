import sys, time

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

C = {
    "base": (P_base, {}),
    "tdm05": (P_lin, {"b": [math.log(6.5), -0.5, 0, 0, 0]}),
    "tdm03": (P_lin, {"b": [math.log(6.5), -0.3, 0, 0, 0]}),
    "c4": (P_lin, {"b": [math.log(4), 0, 0, 0, 0]}),
    "c65": (P_lin, {"b": [math.log(6.5), 0, 0, 0, 0]}),
    "c10": (P_lin, {"b": [math.log(10), 0, 0, 0, 0]}),
    "pfclean": (P_lin, {"b": [2.223, -0.775, -0.049, 0.4, -0.4]}),
    "eff6": (P_eff, {"c": 6, "umin": 1e-2}),
    "eff3": (P_eff, {"c": 3, "umin": 1e-3}),
}
for n in sys.argv[1].split(","):
    t = time.time()
    P, th = C[n]
    print(
        "HI",
        n,
        fmt(score(P, th, sets=("PH", "CK", "MT", "PF"), photons=20000)),
        "%.0fs" % (time.time() - t),
        flush=True,
    )
