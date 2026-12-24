import sys, pickle, time, numpy as np
from multiprocessing import Pool
import wm
from wm import *
import feats2 as F

SET = sys.argv[1]
N = int(sys.argv[2]) if len(sys.argv) > 2 else 4000
if SET != "S":
    N = 2500
if SET == "TT":
    N = 2000
wm.MUMAX = 20.0
TH0 = base(SET)


def all_specs():
    s = set()
    recs = F.SOLOS + F.MIX15 + F.ADDON_MIX
    for r in recs:
        for g in F.G:
            if g.startswith("wdg") and len(r[0]) > 1:
                continue
            if (g.startswith("sk")) and r in (F.SOLOS[3], F.SOLOS[4]) and SET == "S":
                continue
            s.add(F.feat(r, g)["spec"])
    for k in F.REFSPEC:
        s |= set(F.ref_specs(*k))
    s |= set(h["spec"] for h in F.HELD)
    s.add(F.HREF)
    return sorted(s, key=repr)


SPECS = all_specs()


def task(t):
    si, ch, pi, sg = t
    th = TH0.copy()
    if pi >= 0:
        th[pi] += sg * FD[pi]
    return t, raw(th, SPECS[si], ch, N)


if __name__ == "__main__":
    tasks = [(si, ch, -1, 0) for si in range(len(SPECS)) for ch in range(3)]
    for si, s in enumerate(SPECS):
        for pi in range(NP):
            if FD[pi] == 0:
                continue
            for ch in affects(s, pi):
                tasks += [(si, ch, pi, 1), (si, ch, pi, -1)]
    print(SET, len(SPECS), "specs", len(tasks), "tasks", flush=True)
    rng = np.random.default_rng(0)
    tasks = [tasks[i] for i in rng.permutation(len(tasks))]
    out = {}
    t0 = time.time()
    with Pool(4) as p:
        for k, (t, v) in enumerate(p.imap_unordered(task, tasks, chunksize=8)):
            out[t] = v
            if k % 5000 == 0:
                print(k, round(time.time() - t0), flush=True)
    pickle.dump(dict(specs=SPECS, th0=TH0, N=N, out=out), open(f"jac_{SET}.pkl", "wb"))
    print("done", round(time.time() - t0), flush=True)
