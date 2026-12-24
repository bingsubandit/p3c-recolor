"""usage: fit.py walls|joint g0|g1 fold(-1..3) cold|ship out.json [lambda]"""

import sys, json, time, random, numpy as np

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint",
)
from engine import *

mode, gopt, fold, start, out = (
    sys.argv[1],
    sys.argv[2],
    int(sys.argv[3]),
    sys.argv[4],
    sys.argv[5],
)
LAM = float(sys.argv[6]) if len(sys.argv) > 6 else 1.0
idx = list(range(len(WALL)))
random.seed(3)
random.shuffle(idx)  # same folds as photofit_cone
if fold < 0:
    test = []
    train = list(WALL)
else:
    tidx = idx[fold::4]
    test = [WALL[i] for i in tidx]
    train = [WALL[i] for i in idx if i not in tidx]
if start == "cold":
    m = Model(np.full((5, 3), 10.0), 0.5)
else:
    s = shipped()
    m = Model(s.mu, s.Rb)
    if start.endswith(".json"):
        j = json.load(open(start))
        m = Model(j["mu"], j["Rb"], j["gv"])
invert(m)


def obj(m):
    invert(m)
    J = np.mean([de76(lab(pred_item(m, it)), lab(it[5])) for it in train])
    if mode == "joint":
        J += LAM * np.mean([x for _, x in wedge_errs(m)])
    return J


best = obj(m)
t0 = time.time()
log = open(out + ".log", "w")
print("start", best, file=log, flush=True)
keys = (
    [(f, ch) for f in range(5) for ch in range(3)]
    + ["Rb"]
    + ([("g", f) for f in range(5)] if gopt == "g1" else [])
)
SCHED = [(0.3, 0.6, 1.6, 3.0)] * 3 + [(0.75, 1.33)] * 2 + [(0.87, 1.15)] * 2
for itn, fcts in enumerate(SCHED):
    improved = False
    for kk in keys:
        for fct in fcts:
            m2 = m.copy()
            if kk == "Rb":
                m2.Rb = min(
                    0.98, max(0.02, m.Rb * fct if fct < 1 else 1 - (1 - m.Rb) / fct)
                )
            elif kk[0] == "g":
                d = (
                    (fct - 1) * 0.25 if fct > 1 else -(1 / fct - 1) * 0.25
                )  # ~ +-0.05..0.5
                m2.g[kk[1]] = min(0.9, max(0.0, m.g[kk[1]] + d))
                if m2.g[kk[1]] == m.g[kk[1]]:
                    continue
            else:
                m2.mu[kk] *= fct
            v = obj(m2)
            if v < best - 1e-4:
                best, m = v, m2
                improved = True
        print(itn, kk, round(best, 3), round(time.time() - t0), file=log, flush=True)
    print(
        "iter",
        itn,
        best,
        m.mu.round(2).tolist(),
        m.Rb,
        m.g.tolist(),
        file=log,
        flush=True,
    )
invert(m)
res = {
    "mode": mode,
    "g": gopt,
    "fold": fold,
    "start": start,
    "lam": LAM,
    "obj": best,
    "mu": m.mu.tolist(),
    "Rb": m.Rb,
    "gvec": m.g.tolist(),
    "alb": m.alb.tolist(),
    "train": wall_errs(m, train),
    "test": wall_errs(m, test),
    "wedge": [
        [list(map(float, k)) if False else [k[0], k[1], k[2]], x]
        for k, x in wedge_errs(m)
    ],
    "time": time.time() - t0,
}
res["g"] = gopt
res["gv"] = m.g.tolist()
json.dump(res, open(out, "w"))
print("done", time.time() - t0, file=log, flush=True)
