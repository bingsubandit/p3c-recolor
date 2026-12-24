# E2 training/validation data: random top stacks (1-4 layers) over white, MC ground truth
import sys, json, random, numpy as np

sys.path.insert(0, ".")
from mctop import *
from multiprocessing import Pool

TH = [0.04, 0.08, 0.12, 0.2, 0.4]
random.seed(5)
stacks = []
for i in range(90):
    n = random.choice([1, 2, 2, 3, 3, 4])
    lay = []
    prev = -1
    for j in range(n):
        f = random.choice([x for x in range(5) if x != prev])
        prev = f
        lay.append((f, random.choice(TH)))
    base = random.choice([W, W, W, K, C])
    stacks.append((lay, base))


def job(s):
    lay, base = s
    zb, pat = slab(lay, fill=base)
    v, _ = run(zb, pat, N=12000, seed=7)
    return dict(lay=lay, base=base, rgb=v.tolist())


if __name__ == "__main__":
    with Pool(2) as p:
        res = p.map(job, stacks)
    json.dump(res, open("e2mc.json", "w"))
    print("done")
