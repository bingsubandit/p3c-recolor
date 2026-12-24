import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

tag = sys.argv[1]
b = eval(sys.argv[2])
P = P_base if b is None else P_feat
th = {} if b is None else {"b": b}
R = {}
for sd in (7, 11):
    for s in ("PH", "PF", "CK", "MT"):
        F, MX, k = SETS[s]
        e = evaluate(P(th), F, MX, k, photons=20000, patch=(k == "p3c"), seed=sd)
        R.setdefault(s, []).append(e)
for s, v in R.items():
    print(
        "SEEDS",
        tag,
        s,
        "median %.2f / %.2f  p90 %.2f / %.2f  mean-of-seeds median %.2f"
        % (
            np.median(v[0]),
            np.median(v[1]),
            np.percentile(v[0], 90),
            np.percentile(v[1], 90),
            np.median((v[0] + v[1]) / 2),
        ),
        flush=True,
    )
