import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

mode = sys.argv[1]  # PF, PFclean, PH
if mode == "PF":
    F, MX, k = SETS["PF"]
elif mode == "PFclean":
    F, MX, k = subset("PF", BAD)
else:
    F, MX, k = SETS[mode]
mask = [int(c) for c in sys.argv[2]] if len(sys.argv) > 2 else [1, 1, 1, 1, 1]
print(mode, len(F), len(MX), "mask", mask, flush=True)
b0 = np.array([math.log(14 / 2.5), -1.0, math.log(2.5 / 2.15), 0, 0])


def obj(v):
    b = b0.copy()
    b[np.array(mask, bool)] = v
    e = evaluate(P_lin({"b": b}), F, MX, k)
    return np.mean(e)  # mean is smoother than median


v, best = cd(
    obj,
    b0[np.array(mask, bool)],
    [0.4, 0.3, 0.4, 0.4, 0.4][: sum(mask)]
    if False
    else [s for s, m in zip([0.4, 0.3, 0.4, 0.4, 0.4], mask) if m],
)
b = b0.copy()
b[np.array(mask, bool)] = v
print("FIT", mode, mask, list(np.round(b, 3)), "train mean %.2f" % best)
print("SCORE", mode, mask, fmt(score(P_lin, {"b": b})), flush=True)
