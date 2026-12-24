import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *
import time

mu = np.array([[6.5] * 3, [20] * 3, [2.8] * 3])
tg = np.array([[0.05, 0.3, 0.75], [0.02, 0.02, 0.03], [0.85, 0.85, 0.85]])
a = inv_alb(mu, tg)
print("table alb", a)
print(
    "MC check",
    predict([([0], [1.0]), ([1], [1.0]), ([2], [1.0])], mu, a, 8000, patch=False),
)
print(
    "max R at alb->1 for mu 1,3,6.5,14:",
    solo(np.array([1, 3, 6.5, 14.0]), np.full(4, 0.99999)),
)
t = time.time()
for lh in (0.1, 0.15, 0.2):
    print(
        "base lh",
        lh,
        fmt(score(P_base, {}, lh=lh)),
        "%.0fs" % (time.time() - t),
        flush=True,
    )
print("base nopatch", fmt(score(P_base, {}, patch=False, sets=("PF", "PH"))))
print(
    "base TD missing everywhere",
    fmt(score(P_base, {"tdmax": 0} if False else {}, sets=())),
)
