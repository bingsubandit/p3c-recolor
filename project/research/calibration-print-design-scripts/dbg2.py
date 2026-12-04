import numpy as np, json
from multiprocessing import Pool
import sim, runsim
from fisher import Jac, SIG
from mdl import *
import feats as FT

sim.JB = Jac("jac_v1.pkl")
sim.POOL = Pool(3)
th0 = sim.JB.th0
tru = sim.draw_truth(1, th0)
hs = sorted(set(h["spec"] for h in FT.HELD) | set(FT.HREF), key=repr)
A = sim.held_pred(sim.raws(tru, hs, 8000))
B = sim.held_pred(sim.raws(tru, hs, 8000, seedoff=5))
C = sim.held_pred(sim.raws(tru, hs, 32000, seedoff=9))
e = lambda X, Y: np.median([sim.de00(a, b) for a, b in zip(X, Y)])
print("held MC floor: 8k vs 8k other seeds", e(A, B), " 8k vs 32k", e(A, C))
