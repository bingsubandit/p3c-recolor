import numpy as np, json, sys
from multiprocessing import Pool
import sim, runsim
from fisher import Jac, SIG, PRIOR
from mdl import *
import feats as FT

sim.JB = Jac("jac_v1.pkl")
sim.POOL = Pool(3)
th0 = sim.JB.th0.copy()
tru = sim.draw_truth(1, th0)
feats = runsim.PHYS
specs = sim.specs_for(feats)
sig = np.array([SIG[f["cls"]] for f in feats])
Rt = sim.raws(tru, specs, sim.NTRUTH, seedoff=17)
rng = np.random.default_rng(1 + 99)
y = sim.observe(Rt, feats, tru) + rng.standard_normal((len(feats), 3)) * sig[:, None]


def obj(t):
    r = (
        (y - sim.observe(sim.raws(t, specs, sim.NFIT), feats, t)) / sig[:, None]
    ).ravel()
    d = (t - th0) / PRIOR_SD
    return r @ r, d @ d


print("obj at truth (data, prior)", obj(tru))
th, rms = sim.fit(feats, y, th0, list(range(NP)), iters=7, log=print)
print("obj at fit", obj(th))
np.save("dbg4_th.npy", th)
# restart from truth: does it stay?
th2, rms2 = sim.fit(feats, y, tru, list(range(NP)), iters=3, log=print)
print("obj after fit started at truth", obj(th2))
