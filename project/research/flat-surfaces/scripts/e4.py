# E4: hiding power: filament slab of thickness d over a black vs white base (contrast ratio, dE) -> TD-like numbers
import sys, json, numpy as np

sys.path.insert(0, ".")
from mctop import *
from multiprocessing import Pool

TH = [0.04, 0.08, 0.12, 0.2, 0.3, 0.4, 0.6, 0.8, 1.0]
specs = [
    (f, d, b) for f in range(5) for d in TH for b in (K, W) if not (f == K and d > 0.3)
]


def job(s):
    f, d, b = s
    zb, pat = slab([(f, d)], fill=b)
    v, _ = run(zb, pat, N=12000, seed=3)
    return dict(f=f, d=d, base=b, rgb=v.tolist())


if __name__ == "__main__":
    with Pool(2) as p:
        res = p.map(job, specs)
    json.dump(res, open("e4.json", "w"))
    print("done")
