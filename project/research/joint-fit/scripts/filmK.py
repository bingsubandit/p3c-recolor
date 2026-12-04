# Test: the top (highest-slot) sub-layer of each layer smears over the bead's outer face as a skin of
# thickness tf = phi * ratio_top * 0.42 mm (a fraction phi of the outer perimeter's top-film volume).
import sys, json, numpy as np

sys.path.insert(0, ".")
from engine import *
from kern import wallfilm
import black_patch as BP

j = json.load(open(sys.argv[1]))
m = Model(j["mu"], j["Rb"], j.get("gvec"), alb=j["alb"])


def pred(c, r, phi):
    kp = [(a, b) for a, b in zip(c, r) if b > 0]
    fil, z = stack([a for a, _ in kp], [b for _, b in kp])
    top = K if K in c else max(c)
    tf = phi * dict(zip(c, r))[top] * 0.42 if K in c else 0.0
    return lab(
        [
            wallfilm(
                fil,
                z,
                LH,
                1.2,
                -1,
                np.ascontiguousarray(m.mu[:, ch]),
                np.ascontiguousarray(m.alb[:, ch]),
                m.g,
                m.Rb,
                NW,
                11 + ch,
                RI,
                1,
                top,
                tf,
            )
            for ch in range(3)
        ]
    )


sets = [(n, c, r, BLK_LAB[n]) for n, c, r in BLK] + [
    (CK_NAMES[i], c, r, CK_LAB[i]) for i, (c, r) in enumerate(CK_MIX)
]
sets += [
    (it[0], it[1], it[2], lab(it[5])) for it in WALL if it[3] < 0 and len(it[1]) > 1
]
for phi in (0.1, 0.25, 0.5):
    e = {n: de00(pred(c, r, phi), L) for n, c, r, L in sets}
    kk = [
        e[n]
        for n in e
        if (
            "K" in n
            and "%" in n
            and not n.endswith(" 5%")
            and not n.endswith("5%K")
            and not n.endswith("2%K")
            and not n.endswith("10%K")
            and not n.startswith("K+W")
        )
    ] + [e["Navy"], e["Forest"]]
    kw = [e[n] for n in e if n.startswith("K+W")]
    other = [e[n] for n in e if "K" not in n and n not in ("Navy", "Forest")]
    print(
        f'phi {phi}: K-in-colour median {np.median(kk):.1f} | K+W median {np.median(kw):.1f} | check median {np.median([e[n] for n in CK_NAMES]):.1f} | other mixes median {np.median(other):.1f} | Navy {e["Navy"]:.1f} Forest {e["Forest"]:.1f}',
        flush=True,
    )
