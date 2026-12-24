# E3: side-by-side lines / XY dither in the top N layers, white base below. Lateral light transport (optical dot gain)
import sys, json, numpy as np

sys.path.insert(0, ".")
from mctop import *
from multiprocessing import Pool

N = 30000
LH = 0.2


def case(spec):
    kind, A, B, w, Np, frac = spec
    depthP = Np * LH
    if kind == "solid":
        zb, pat = slab([(A, depthP)])
        v, _ = run(zb, pat, N=N)
        return dict(spec=spec, mean=v.tolist())
    if kind == "stripe":
        # period = w/frac... A occupies frac of period, cells of width w (one line), nA lines of A then nB of B
        nA = int(round(frac * 3)) if frac not in (0.5,) else 1
        nB = (3 - nA) if frac not in (0.5,) else 1
        row = [A] * nA + [B] * nB
        nbx = 12 * len(row)
        pat = np.zeros((2, len(row), 1), np.int64)
        pat[0, :, 0] = row
        pat[1, :, 0] = W
        zb = [0, depthP, 1.2]
        v, H = run(zb, pat, cx=w, cy=1.0, N=N, nbx=nbx, nby=1)
        return dict(
            spec=spec, mean=v.tolist(), prof=H[:, :, 0].tolist(), period=w * len(row)
        )
    if kind == "checker":
        pat = np.zeros((2, 2, 2), np.int64)
        pat[0] = [[A, B], [B, A]]
        pat[1] = W
        v, H = run([0, depthP, 1.2], pat, cx=w, cy=w, N=N, nbx=16, nby=16)
        return dict(spec=spec, mean=v.tolist(), prof2=H.tolist(), period=2 * w)


pairs = [(C, Y), (C, Mg), (Mg, Y), (K, W), (C, W), (Mg, W), (Y, W), (K, Y)]
specs = []
for f in range(5):
    for Np in (1, 2, 5):
        specs.append(("solid", f, f, 0, Np, 1))
for A, B in pairs:
    for w in (0.42, 0.84, 1.68):
        for Np in (1, 2, 5):
            specs.append(("stripe", A, B, w, Np, 0.5))
    for Np in (1, 5):
        specs.append(("stripe", A, B, 0.42, Np, 1 / 3))
for A, B in [(C, Y), (K, W)]:
    for w in (0.42, 0.84):
        for Np in (1, 5):
            specs.append(("checker", A, B, w, Np, 0.5))
if __name__ == "__main__":
    with Pool(4) as p:
        res = p.map(case, specs, chunksize=1)
    json.dump(res, open("e3.json", "w"))
    print("done", len(res))
