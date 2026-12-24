import sys, json, numpy as np

sys.path.insert(0, ".")
from engine import *
import black_patch as BP

out = {}
for src in sys.argv[1:]:
    if src == "shipped":
        m = shipped()
    else:
        j = json.load(open(src))
        m = Model(j["mu"], j["Rb"], j.get("gvec"), alb=j["alb"])
    res = {}
    for b in (1.0, 1.5, 2.0, 2.5, 3.0):
        BP.BOOST = b
        bl = {n: d for n, d, _, _ in blk_errs(m, b > 1)}
        ck = {n: x for n, x in ck_errs(m, b > 1)}
        kset = [bl[k] for k in bl if not k.endswith(" 5%")] + [ck["Navy"], ck["Forest"]]
        res[b] = dict(
            kmix_median=float(np.median(kset)),
            k5=[bl["C+K 5%"], bl["M+K 5%"]],
            navy=ck["Navy"],
            forest=ck["Forest"],
            check_median=float(np.median(list(ck.values()))),
        )
        print(
            src,
            "boost",
            b,
            {
                k: (round(v, 1) if isinstance(v, float) else [round(x, 1) for x in v])
                for k, v in res[b].items()
            },
            flush=True,
        )
    out[src] = res
json.dump(out, open("runs/boost.json", "w"), indent=1)
