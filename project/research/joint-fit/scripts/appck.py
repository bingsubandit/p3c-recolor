import sys, json, numpy as np

sys.path.insert(0, ".")
from engine import *
from mc3c import reflect_slope_c

out = {}
for src in sys.argv[1:]:
    if src == "shipped":
        m = shipped()
    else:
        j = json.load(open(src))
        m = Model(j["mu"], j["Rb"], j.get("gvec"), alb=j["alb"])
    for seed in (7, 1007):
        for PATCH in (True, False):
            e = []
            for i, (c, r) in enumerate(CK_MIX):
                er = effective_ratios(list(c), list(r)) if PATCH else list(r)
                kp = [(cc, rr) for cc, rr in zip(c, er) if rr > 0]
                fil, z = stack([a for a, _ in kp], [b for _, b in kp])
                P = lab(
                    [
                        reflect_slope_c(
                            fil,
                            z,
                            LH,
                            1.2,
                            -1,
                            np.ascontiguousarray(m.mu[:, ch]),
                            np.ascontiguousarray(m.alb[:, ch]),
                            m.Rb,
                            400000,
                            seed + ch,
                            RI,
                            90.0,
                        )
                        for ch in range(3)
                    ]
                )
                e.append(de00(P, CK_LAB[i]))
            out[f"{src}|{seed}|{PATCH}"] = e
            print(
                src,
                "seed",
                seed,
                "patch",
                PATCH,
                "median",
                round(np.median(e), 2),
                " ".join(f"{n}:{x:.1f}" for n, x in zip(CK_NAMES, e)),
                flush=True,
            )
json.dump(out, open("runs/appck.json", "w"), indent=1)
