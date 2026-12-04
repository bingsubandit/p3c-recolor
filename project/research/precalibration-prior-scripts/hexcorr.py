import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from lib import *
from scipy.optimize import minimize

P = json.load(open("pubhex.json"))
pairs = [(hexlin(p), lab(hexlin(m)), m) for m, p in P.items()]


def corr(l, k, g, cs):
    x = k * np.maximum(l, 1e-5) ** g
    L = lab(x)
    return np.array([L[0], L[1] * cs, L[2] * cs])


def loss(v, ps):
    return np.median([de00(m, corr(p, *v)) for p, m, _ in ps])


print("identity median %.2f" % loss([1, 1, 1], pairs))
for x0 in ([1, 1, 1],):
    r = minimize(
        lambda v: np.mean([de00(m, corr(p, *v)) for p, m, _ in pairs]),
        x0,
        method="Nelder-Mead",
    )
    print("fit k,g,cs", np.round(r.x, 3), "median %.2f" % loss(r.x, pairs))
# LOO by filament name not available here; leave-one-pair-out
e = []
for i in range(len(pairs)):
    ps = pairs[:i] + pairs[i + 1 :]
    r = minimize(
        lambda v: np.mean([de00(m, corr(p, *v)) for p, m, _ in ps]),
        [1, 1, 1],
        method="Nelder-Mead",
    )
    e.append(de00(pairs[i][1], corr(pairs[i][0], *r.x)))
print("LOO median %.2f" % np.median(e))
for k, g in ((0.85, 1), (0.9, 1), (1, 1.1)):
    print(k, g, "%.2f" % loss([k, g, 1], pairs))
