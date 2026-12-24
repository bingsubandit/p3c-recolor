import json, numpy as np, sys, itertools

sys.path.insert(0, ".")
from mctop import lab
import km

P = json.load(open("kmpar.json"))
TH = [0.04, 0.08, 0.12, 0.2, 0.3, 0.4]
stacks = []
for n in (1, 2, 3):
    for fs in itertools.product(range(5), repeat=n):
        if any(fs[i] == fs[i + 1] for i in range(n - 1)):
            continue
        for ts in itertools.product(TH, repeat=n):
            if sum(ts) > 1.0:
                continue
            stacks.append(list(zip(fs, ts)))
rgb = np.array([km.refl(s, 4, p=P) for s in stacks])
L = np.array([lab(c) for c in rgb])
np.save("e2_rgb.npy", rgb)
json.dump(stacks, open("e2_stacks.json", "w"))
print(len(stacks))
