import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

exec(open("prusa_ck.py").read().split("for XN")[0].split("from ev import *")[1])
F, MX, k = SETS["PH"]
e, PR = evaluate(P_base({}), F, MX, k, ret_pred=True)
ep = np.array([de00(m["lab"], prusa(list(zip(m["hex"], m["ratios"])))) for m in MX])
for h in F:
    I = [i for i, m in enumerate(MX) if h in m["hex"]]
    print(
        "%-26s %s n=%2d ours %.1f prusa %.1f"
        % (F[h]["name"], h, len(I), np.median(e[I]), np.median(ep[I]))
    )
# signed components: ours vs meas
PL = np.array([lab(p / WL) for p in PR])
ML = np.array([m["lab"] for m in MX])
print(
    "ours dL mean %.1f, |dL| med %.1f; chroma ratio med %.2f"
    % (
        (PL - ML)[:, 0].mean(),
        np.median(abs((PL - ML)[:, 0])),
        np.median(np.hypot(PL[:, 1], PL[:, 2]) / np.hypot(ML[:, 1], ML[:, 2])),
    )
)
