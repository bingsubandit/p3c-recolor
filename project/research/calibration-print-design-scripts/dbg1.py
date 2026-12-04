import numpy as np, json
from multiprocessing import Pool
import sim, runsim
from fisher import Jac, SIG
from mdl import *

sim.JB = Jac("jac_v1.pkl")
sim.POOL = Pool(3)
feats = runsim.PHYS
th0 = sim.JB.th0
tru = sim.draw_truth(1, th0)
specs = sim.specs_for(feats)
sig = np.array([SIG[f["cls"]] for f in feats])
Rt = sim.raws(tru, specs, sim.NTRUTH, seedoff=17)
yt = sim.observe(Rt, feats, tru)
Rf = sim.raws(tru, specs, sim.NFIT)
yf = sim.observe(Rf, feats, tru)
d = (yt - yf) / sig[:, None]
print("MC-only resid rms at truth", np.sqrt(np.mean(d**2)))
print("truth struct", {PN[i]: round(tru[i], 3) for i in range(30, NP)})
# worst features
w = np.sqrt((d**2).sum(1))
o = np.argsort(-w)[:8]
for i in o:
    print(
        feats[i]["geom"],
        FT.rk(feats[i]["rec"]),
        w[i].round(2),
        yt[i].round(1),
        yf[i].round(1),
    )
