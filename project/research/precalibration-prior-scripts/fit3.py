import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

tag = sys.argv[1]
data = sys.argv[2]
x0 = eval(sys.argv[3])
steps = eval(sys.argv[4])
ph = int(sys.argv[5]) if len(sys.argv) > 5 else 8000
F, MX, k = subset("PF", BAD) if data == "PFclean" else SETS[data]


def obj(v):
    return np.mean(evaluate(P_feat({"b": list(v)}), F, MX, k, photons=ph, patch=False))


v, best = cd(obj, x0, steps, rounds=2)
print("FIT", tag, data, list(np.round(v, 3)), "train mean %.2f" % best, flush=True)
o = score(P_feat, {"b": list(v)}, sets=("PF", "PH"), patch=False, photons=20000)
o.update(score(P_feat, {"b": list(v)}, sets=("CK", "MT"), photons=20000))
print("SCORE", tag, fmt(o), flush=True)
