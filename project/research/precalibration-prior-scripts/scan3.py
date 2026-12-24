import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

F, MX, k = SETS["PH"]
for sd in (7, 11, 23):
    e = evaluate(P_base({}), F, MX, k, seed=sd)
    print("seed", sd, "PH median %.2f" % np.median(e), flush=True)
e = evaluate(P_base({}), F, MX, k, photons=12000)
print("12000 photons PH median %.2f" % np.median(e), flush=True)
for mu in (4, 6.5, 10, 15):
    b = [math.log(mu), 0, 0, 0, 0]
    print(
        "const mu",
        mu,
        fmt(score(P_lin, {"b": b}, sets=("PF", "PH", "CK", "MT"))),
        flush=True,
    )
for p in (0.3, 0.5):
    b = [math.log(6.5), -p, math.log(2.5 / 2.15) * 0 + 0, 0, 0]
    print(
        "TD^-%.1f" % p,
        fmt(score(P_lin, {"b": b}, sets=("PF", "PH", "CK", "MT"))),
        flush=True,
    )
