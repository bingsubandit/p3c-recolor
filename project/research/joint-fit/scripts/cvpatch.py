# Patch on/off chosen by CV on the wall training set only: score each fold's held-out wall items with and without the patch.
import sys, json, random, numpy as np

sys.path.insert(0, ".")
from engine import *

idx = list(range(len(WALL)))
random.seed(3)
random.shuffle(idx)
for kind in sys.argv[1:]:
    allp = []
    alln = []
    kp = []
    kn = []
    for k in range(4):
        j = json.load(open(f"runs/{kind}_{k}.json"))
        m = Model(j["mu"], j["Rb"], j.get("gvec"), alb=j["alb"])
        for i in idx[k::4]:
            it = WALL[i]
            name, comps, rat, core, D, meas = it
            if core >= 0:
                e0 = e1 = de76(lab(pred_item(m, it)), lab(meas))
            else:
                e0 = de76(lab(pred_mix(m, comps, rat, False)), lab(meas))
                e1 = de76(lab(pred_mix(m, comps, rat, True)), lab(meas))
            alln.append(e0)
            allp.append(e1)
            if K in comps and core < 0 and any(c not in (K, W) for c in comps):
                kn.append(e0)
                kp.append(e1)
    print(
        kind,
        "held-out walls median no-patch/patch",
        round(np.median(alln), 2),
        round(np.median(allp), 2),
        "mean",
        round(np.mean(alln), 2),
        round(np.mean(allp), 2),
        "| held-out K-in-colour (Y+K) n=",
        len(kn),
        "median",
        round(np.median(kn), 2),
        round(np.median(kp), 2),
        "mean",
        round(np.mean(kn), 2),
        round(np.mean(kp), 2),
        flush=True,
    )
