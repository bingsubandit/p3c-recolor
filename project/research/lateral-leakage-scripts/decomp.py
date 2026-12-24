"""Decomposition: is skinW / pinW-low loss from the K base below (vertical) or the K half beside it (seam)?
Variants of the P=3.0 normal-C row: base W instead of K; base W and the K core replaced by W (no K at all)."""

import sys, os, numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mc3d import run, dE
import plate as PL, analyze as A

P = 3.0
for variant in ["baseW", "noK"]:
    g, X = PL.row(P)
    g.boxes = [
        (b[:6] + (PL.WM,)) if (b[6] == PL.KM and (variant == "noK" or b[4] == 0)) else b
        for b in g.boxes
    ]
    E, n, mat, per = g.build()
    mu, al = PL.mats("normal", {"C": 1})
    rect = np.array(
        [
            [1, 1, 0, 0, 0, X["per"], 2, 2, 4],
            [1, 1, 0, 0, 0, X["per"], 2, 6, 8],
            [2, -1, 13, 0, 0, X["per"], 1, 4.8, 7.2],
        ]
    )
    res = [
        run(
            E,
            n,
            mat,
            per,
            mu[c],
            al[c],
            0.6,
            0.9,
            rect,
            int(round(X["per"] / 0.05)),
            400000,
            1000 + c,
        )
        for c in range(3)
    ]
    esc = np.array([q[0] for q in res])
    esc = esc.sum(-1) - esc[..., 3]
    dat = (esc, np.array([q[1] for q in res]), X["per"])
    w = A.windows(dat, P)
    R = dict(np.load(f"{A.D}/slab_normal_C.npz"))
    print(
        variant,
        " ".join(
            f"{k} {dE(w[k], R[r]):.2f} ({A.rel(w[k], R[r])})"
            for k, r in [
                ("skinW", "skinW"),
                ("pinWLow", "pinW"),
                ("wall", "wall"),
                ("pinWMid", "pinW"),
            ]
        ),
    )
