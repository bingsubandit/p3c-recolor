import time, sys

sys.path.insert(0, ".")
from mctop import *
import json

R = json.load(open("/home/claude/fs-app/app/src/assets/recipes.json"))["recipes"]
for f in range(5):
    t = time.time()
    zb, pat = slab([(f, 1.2)])
    v, _ = run(zb, pat, N=40000)
    print(
        NAMES[f],
        np.round(v, 4),
        "wall90",
        R[f]["lin"][0],
        "app10",
        R[f]["lin"][3],
        "%.1fs" % (time.time() - t),
    )
