import numpy as np, json, sys
from multiprocessing import Pool
import sim, runsim
from fisher import Jac, SIG
from mdl import *
import feats as FT

sim.JB = Jac("jac_v1.pkl")
sim.POOL = Pool(3)
th0 = sim.JB.th0.copy()
tru = sim.draw_truth(1, th0)
feats = runsim.PHYS
# start the fit with the camera nuisance equal to truth and hold it fixed (= RAW / known tone curve)
th0g = th0.copy()
for n in ["gamF", "gamT", "gamB"]:
    th0g[IX[n]] = tru[IX[n]]
specs = sim.specs_for(feats)
Rt = sim.raws(tru, specs, sim.NTRUTH, seedoff=17)
rng = np.random.default_rng(1 + 99)
y = (
    sim.observe(Rt, feats, tru)
    + rng.standard_normal((len(feats), 3))
    * np.array([SIG[f["cls"]] for f in feats])[:, None]
)
hs = sorted(set(h["spec"] for h in FT.HELD) | set(FT.HREF), key=repr)
Ht = sim.held_pred(sim.raws(tru, hs, sim.NFIT))
free = [i for i in range(NP) if PN[i] not in ("gamF", "gamT", "gamB")]
th, rms = sim.fit(feats, y, th0g, free, log=print)
Hp = sim.held_pred(sim.raws(th, hs, sim.NFIT))
e = [sim.de00(a, b) for a, b in zip(Hp, Ht)]
print("gamma known: med", np.median(e), "p90", np.percentile(e, 90), "rms", rms)
print({PN[i]: round(th[i] - tru[i], 3) for i in range(30, NP)})
