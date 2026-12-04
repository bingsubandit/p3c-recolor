import sys, numpy as np, pickle, time
from multiprocessing import Pool
from mdl import *
import feats as FT

VAR = int(sys.argv[1]) if len(sys.argv) > 1 else 1
N = int(sys.argv[2]) if len(sys.argv) > 2 else 8000
TH0 = base_theta(VAR)
SPECS = FT.all_specs()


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
    print(len(tasks), "tasks", flush=True)
    # cheap ones first is irrelevant; shuffle for load balance
    rng = np.random.default_rng(0)
    order = rng.permutation(len(tasks))
    tasks = [tasks[i] for i in order]
    out = {}
    t0 = time.time()
    with Pool(4) as p:
        for k, (t, v) in enumerate(p.imap_unordered(task, tasks, chunksize=16)):
            out[t] = v
            if k % 2000 == 0:
                print(k, round(time.time() - t0), flush=True)
    pickle.dump(dict(specs=SPECS, th0=TH0, N=N, out=out), open(f"jac_v{VAR}.pkl", "wb"))
    print("done", time.time() - t0)
