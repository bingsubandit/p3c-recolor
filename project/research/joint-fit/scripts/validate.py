import sys, json, numpy as np

sys.path.insert(0, ".")
from engine import *

m = shipped()
# (a) legend-based check-print score (pre-registered face predictions vs photo)
leg = [
    l.split("|")
    for l in open("project/test-prints/P3C calibration check - legend.md")
    .read()
    .split("\n")
    if l.startswith("| ") and l.split("|")[1].strip().isdigit()
]
pf = {
    int(c[1]) - 1: [float(x) for x in c[4].split(",")] for c in leg if int(c[1]) <= 11
}
print(
    "legend-pred check median dE00",
    np.median([de00(CK_LAB[i], pf[i]) for i in range(11)]),
)
print(
    "reflect2c (PC.mc_pred) check median",
    np.median(
        [
            de00(
                CK_LAB[i],
                lab(
                    PC.mc_pred(
                        (
                            "x",
                            list(c),
                            effective_ratios(list(c), list(r)),
                            -1,
                            1.2,
                            None,
                        ),
                        m.mu,
                        m.alb,
                        m.Rb,
                    )
                ),
            )
            for i, (c, r) in enumerate(CK_MIX)
        ]
    ),
)
for N in (20000, 60000):
    for seed in (0, 100):
        e = []
        for i, (c, r) in enumerate(CK_MIX):
            er = effective_ratios(list(c), list(r))
            kp = [(cc, rr) for cc, rr in zip(c, er) if rr > 0]
            fil, z = stack([a for a, _ in kp], [b for _, b in kp])
            v = [
                wall(
                    fil,
                    z,
                    LH,
                    1.2,
                    -1,
                    np.ascontiguousarray(m.mu[:, ch]),
                    np.ascontiguousarray(m.alb[:, ch]),
                    m.g,
                    m.Rb,
                    N,
                    11 + ch + seed,
                    RI,
                )
                for ch in range(3)
            ]
            e.append(de00(lab(v), CK_LAB[i]))
        print("wall kernel N", N, "seed+", seed, "check median", round(np.median(e), 2))
# (b) e4 geometry: slab d over base to total 1.2 mm, mirror Rb, no lateral effects
for metric, nm in ((de76, "dE76"), (de00, "dE00")):
    for f, lab_ in ((C, "C"), (M, "M"), (Y, "Y"), (W, "W")):
        r = []
        for d in (0.2, 0.4, 0.6, 1.0):
            v = {
                b: [
                    top(
                        f,
                        d,
                        b,
                        b,
                        1.2 - d,
                        np.ascontiguousarray(m.mu[:, ch]),
                        np.ascontiguousarray(m.alb[:, ch]),
                        m.g,
                        m.Rb,
                        30000,
                        3 + ch,
                        RI,
                        -1e3,
                        1e3,
                        1e9,
                    )
                    for ch in range(3)
                ]
                for b in (K, W)
            }
            r.append(round(metric(lab(v[K]), lab(v[W]))))
        print(nm, lab_, r)
