import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

tag = sys.argv[1]
data = sys.argv[2]
patch = sys.argv[3] == "1"
lh = float(sys.argv[4])
usegam = sys.argv[5] == "1"
F, MX, k = subset("PF", BAD) if data == "PFclean" else SETS[data]
x0 = [2.223, -0.775, -0.049, 0.4, -0.4] + ([0.0] if usegam else [])


def mk(v):
    return {"b": list(v[:5]), "gam": (v[5] if usegam else 0)}


def obj(v):
    return np.mean(evaluate(P_lg(mk(v)), F, MX, k, patch=patch, lh=lh))


v, best = cd(obj, x0, [0.3, 0.2, 0.3, 0.3, 0.3] + ([0.2] if usegam else []), rounds=2)
print("FIT", tag, list(np.round(v, 3)), "train mean %.2f" % best)
o = score(P_lg, mk(v), sets=("PF", "PH"), patch=patch, lh=lh)
o.update(score(P_lg, mk(v), sets=("CK", "MT")))
print("SCORE", tag, fmt(o), flush=True)
