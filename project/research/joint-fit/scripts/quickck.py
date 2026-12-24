import sys, json, glob, numpy as np

sys.path.insert(0, ".")
from engine import *

for f in sys.argv[1:]:
    j = json.load(open(f))
    m = Model(j["mu"], j["Rb"], j.get("gvec"), alb=j["alb"])
    ck = ck_errs(m)
    bl = blk_errs(m, False)
    bp = blk_errs(m, True)
    print(
        f,
        "check med",
        round(np.median([x for _, x in ck]), 2),
        " ".join(f"{n}:{x:.1f}" for n, x in ck),
        flush=True,
    )
    print(
        "   blk raw",
        " ".join(f"{n}:{d:.1f}" for n, d, _, _ in bl),
        "| patched",
        " ".join(f"{n}:{d:.1f}" for n, d, _, _ in bp),
        flush=True,
    )
