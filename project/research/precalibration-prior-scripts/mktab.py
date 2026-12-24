import sys, time

sys.path.insert(0, ".")
from lib import *

MU = np.exp(np.linspace(np.log(0.3), np.log(300), 35))
U = np.exp(np.linspace(np.log(1e-5), 0, 44))
jobs = []
mm = []
aa = []
for m in MU:
    for u in U:
        jobs.append(([0], [LAYER], LAYER, 5))
        mm.append([m])
        aa.append([1 - u])
t = time.time()
R = run(jobs, np.array(mm), np.array(aa), 8000).reshape(len(MU), len(U))
print(time.time() - t)
np.savez("soltab.npz", MU=MU, U=U, R=R)
