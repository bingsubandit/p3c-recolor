"""Candidate features, references and held-out targets."""

import json, numpy as np
from mdl import *

D22 = json.load(open("/home/claude/fs-app/app/scratch/designs.json"))["D22"]


def parse(k):
    s, r = k.split(":")
    return (tuple(int(x) for x in s.split(",")), tuple(float(x) for x in r.split(",")))


SOLO = [((f,), (1.0,)) for f in range(5)]
MIX_D22 = [parse(k) for k in D22 if "," in k.split(":")[0]]
KLAD = [
    ((c, K), (round(1 - k, 2), k)) for c in (C, M, Y) for k in (0.05, 0.1, 0.2, 0.4)
] + [((K, W), (k, round(1 - k, 2))) for k in (0.05, 0.1, 0.2, 0.4)]
EXTRA = [
    ((C, K, W), (0.4, 0.1, 0.5)),
    ((M, Y, K), (0.45, 0.45, 0.1)),
    ((M, W), (0.05, 0.95)),
    ((C, Y), (0.05, 0.95)),
]


def rk(r):
    return ",".join(map(str, r[0])) + ":" + ",".join(f"{x:.2f}" for x in r[1])


MIXES = []
for r in MIX_D22 + KLAD + EXTRA:
    if rk(r) not in [rk(x) for x in MIXES]:
        MIXES.append(r)
# geometry templates: name -> (P, theta, Dm, coreKind, Dc, photo, psi, trans, cls)
# coreKind: None (cavity mirror Rb) / 'K' / 'W'
FRONT_PSI = 15
GEOM = {
    "wall": (0.2, 90, 1.2, None, 0, "F", FRONT_PSI, 0, "wall"),
    "wall08": (0.08, 90, 1.2, None, 0, "F", FRONT_PSI, 0, "wall"),
    "roofF": (0.2, 45, 1.2, None, 0, "F", 30, 0, "roof"),
    "roofT": (0.2, 45, 1.2, None, 0, "T", 45, 0, "roofT"),
    "top": (0.2, 0, 1.0, None, 0, "T", 0, 0, "top"),
    "top08": (0.08, 0, 1.0, None, 0, "T", 0, 0, "top"),
}
for t in (0.2, 0.4, 0.8, 1.6):
    GEOM[f"slabK{t}"] = (0.2, 0, t, "K", 1.2, "T", 0, 0, "top")
    GEOM[f"slabW{t}"] = (0.2, 0, t, "W", 1.2, "T", 0, 0, "top")
for n in (1, 2, 3):
    d = round(0.42 * n, 2)
    GEOM[f"sideK{n}"] = (0.2, 90, d, "K", 2.0, "F", FRONT_PSI, 0, "wall")
    GEOM[f"sideW{n}"] = (0.2, 90, d, "W", 2.0, "F", FRONT_PSI, 0, "wall")
for n in (1, 2):
    GEOM[f"loops{n}"] = (
        0.2,
        90,
        round(0.42 * n, 2),
        None,
        0,
        "F",
        FRONT_PSI,
        0,
        "wall",
    )
for t in (0.4, 0.8, 1.6):
    GEOM[f"back{t}"] = (0.2, 0, t, None, 0, "B", 0, 1, "back")
GEOM["ang60"] = (0.2, 60, 1.2, None, 0, "F", 15, 0, "roof")
GEOM["ang30"] = (0.2, 30, 1.2, None, 0, "T", 30, 0, "roofT")
GEOM["ang15"] = (0.2, 15, 1.2, None, 0, "T", 15, 0, "top")


def spec_of(rec, gname):
    P, th, Dm, ck, Dc, ph, psi, tr, cls = GEOM[gname]
    core = -1 if ck is None else (K if ck == "K" else W)
    return (tuple(rec[0]), tuple(rec[1]), P, th, Dm, core, Dc, psi, tr)


SOLO_G = [
    g for g in GEOM if g not in ("wall08", "top08")
]  # layer height irrelevant for a solo filament
MIX_G = [
    "wall",
    "wall08",
    "roofF",
    "roofT",
    "top",
    "top08",
    "slabK0.4",
    "slabW0.4",
    "slabK0.8",
    "slabW0.8",
    "sideK1",
    "sideW1",
    "sideK2",
    "sideW2",
    "loops1",
    "back0.8",
    "ang60",
    "ang30",
]
FEATS = []
for r in SOLO:
    for g in SOLO_G:
        if r[0][0] in (K, W) and (g.startswith("slab") or g.startswith("side")):
            continue
        FEATS.append(dict(rec=r, geom=g))
for r in MIXES:
    for g in MIX_G:
        FEATS.append(dict(rec=r, geom=g))
for f in FEATS:
    f["spec"] = spec_of(f["rec"], f["geom"])
    P, th, Dm, ck, Dc, ph, psi, tr, cls = GEOM[f["geom"]]
    f["photo"] = ph
    f["cls"] = cls
    f["psi"] = psi
# references per (photo, cls): K and W solo with that class geometry
REFG = {
    ("F", "wall"): "wall",
    ("F", "roof"): "roofF",
    ("T", "roofT"): "roofT",
    ("T", "top"): "top",
}


def ref_specs(photo, cls):
    if cls == "back":
        return None
    g = REFG[(photo, cls)]
    return spec_of(SOLO[K], g), spec_of(SOLO[W], g)


# held-out targets (absolute prediction relative to the 90deg wall K/W, no camera)
def heldout(seed=4242):
    rng = np.random.default_rng(seed)
    out = []
    grid = []
    for a in range(5):
        for b in range(a + 1, 5):
            for p in range(1, 20):
                grid.append(((a, b), (p / 20, 1 - p / 20)))
    for a in range(5):
        for b in range(a + 1, 5):
            for c in range(b + 1, 5):
                for p in range(1, 19):
                    for q in range(1, 20 - p):
                        grid.append(((a, b, c), (p / 20, q / 20, (20 - p - q) / 20)))
    isKc = lambda r: K in r[0] and any(c not in (K, W) for c in r[0])
    nonK = [r for r in grid if not isKc(r)]
    kc = [r for r in grid if isKc(r) and r[1][r[0].index(K)] <= 0.2]
    pick = lambda pool, n: [pool[i] for i in rng.choice(len(pool), n, replace=False)]
    for r in pick(nonK, 50):
        out.append(
            dict(rec=r, kind="wall", spec=(r[0], r[1], 0.2, 90, 1.2, -1, 0, 0, 0))
        )
    for r in pick(kc, 20):
        out.append(
            dict(rec=r, kind="wallK", spec=(r[0], r[1], 0.2, 90, 1.2, -1, 0, 0, 0))
        )
    for r in pick(nonK + kc, 25):
        out.append(
            dict(rec=r, kind="roof", spec=(r[0], r[1], 0.2, 45, 1.2, -1, 0, 0, 0))
        )
    for r in pick(nonK + kc, 25):
        out.append(dict(rec=r, kind="top", spec=(r[0], r[1], 0.2, 0, 1.0, -1, 0, 0, 0)))
    for r in pick(nonK, 15):
        out.append(
            dict(rec=r, kind="wall12", spec=(r[0], r[1], 0.12, 90, 1.2, -1, 0, 0, 0))
        )
    for r in pick(nonK, 10):
        out.append(
            dict(rec=r, kind="thin", spec=(r[0], r[1], 0.2, 90, 0.84, -1, 0, 0, 0))
        )
    return out


HELD = heldout()
HREF = (
    (SOLO[K][0], SOLO[K][1], 0.2, 90, 1.2, -1, 0, 0, 0),
    (SOLO[W][0], SOLO[W][1], 0.2, 90, 1.2, -1, 0, 0, 0),
)


def all_specs():
    s = set(f["spec"] for f in FEATS) | set(h["spec"] for h in HELD) | set(HREF)
    for f in FEATS:
        r = ref_specs(f["photo"], f["cls"])
        if r:
            s |= set(r)
    return sorted(s, key=repr)


if __name__ == "__main__":
    print(
        len(MIXES),
        "mixes",
        len(FEATS),
        "features",
        len(HELD),
        "held",
        len(all_specs()),
        "specs",
    )
