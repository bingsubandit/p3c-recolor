"""Feature catalogue (plate candidates, references) and held-out targets for the wall-thickness study."""

import numpy as np
from wm import C, M, Y, K, W

UD = 8.0
L = 0.42
PSI = 15


def rec(d):
    return (tuple(sorted(d)), tuple(round(d[k], 2) for k in sorted(d)))


SOLOS = [rec({f: 1.0}) for f in (C, M, Y, K, W)]
MIX15 = [
    rec(d)
    for d in [
        {C: 0.95, K: 0.05},
        {C: 0.8, K: 0.2},
        {M: 0.95, K: 0.05},
        {M: 0.8, K: 0.2},
        {Y: 0.95, K: 0.05},
        {Y: 0.8, K: 0.2},
        {K: 0.1, W: 0.9},
        {K: 0.4, W: 0.6},
        {C: 0.4, K: 0.1, W: 0.5},
        {M: 0.4, Y: 0.1, W: 0.5},
        {C: 0.25, Y: 0.25, W: 0.5},
        {M: 0.05, W: 0.95},
        {C: 0.25, M: 0.25, Y: 0.5},
        {C: 0.2, M: 0.6, Y: 0.2},
        {C: 0.25, M: 0.75},
    ]
]
# add-on candidate mixes with the clear filament (K slot)
ADDON_MIX = [
    rec(d)
    for d in [
        {K: 0.5, W: 0.5},
        {C: 0.5, K: 0.5},
        {M: 0.5, K: 0.5},
        {Y: 0.5, K: 0.5},
        {K: 0.7, W: 0.3},
        {C: 0.6, K: 0.4},
    ]
]


def face(r, D, back, theta=90, psi=PSI):
    return (r[0], r[1], 0.2, "face", theta, psi, D, back)


def top(r, D, back, psi=0):
    return (r[0], r[1], 0.2, "top", 0, psi, D, back)


# plate geometry candidates: name -> (spec builder, photo, cls)
SKIN_T = [0.42, 0.84, 1.26, 2.52]
CAV_N = [1, 3, 4, 6]
G = {}
for t in SKIN_T:
    G[f"skK{t}"] = (lambda r, t=t: face(r, t, ("core", K, UD - t)), "F", "wall")
    G[f"skW{t}"] = (lambda r, t=t: face(r, t, ("core", W, UD - t)), "F", "wall")
for n in CAV_N:
    G[f"cav{n}"] = (
        lambda r, n=n: face(r, n * L, ("cav", UD - 2 * n * L, n * L)),
        "F",
        "wall",
    )
G["solid"] = (lambda r: face(r, UD, ("esc",)), "F", "wall")
G["roofF"] = (lambda r: face(r, 1.2, ("cav", 4.0, 1.26), 45, 30), "F", "roof")
G["roofT"] = (lambda r: face(r, 1.2, ("cav", 4.0, 1.26), 45, 45), "T", "roofT")
G["top"] = (lambda r: top(r, 1.0, ("cavL", 6.0, 1.0, 0.45)), "T", "top")
for t in (0.2, 0.4, 0.8, 1.6, 3.2, 6.4, 10.0):
    for b in (K, W):
        G[f'wdg{"KW"[b==W]}{t}'] = (
            lambda r, t=t, b=b: top(r, t, ("slab", b, 1.2, 0.9)),
            "T",
            "top",
        )


def feat(r, g):
    fn, ph, cls = G[g]
    return dict(rec=r, geom=g, spec=fn(r), photo=ph, cls=cls)


# references: pins with the unit's full profile, solid K / W
REFSPEC = {
    ("F", "wall"): lambda r: face(r, UD, ("esc",)),
    ("F", "roof"): lambda r: face(r, UD, ("esc",), 45, 30),
    ("T", "roofT"): lambda r: face(r, UD, ("esc",), 45, 45),
    ("T", "top"): lambda r: top(r, 12.0, ("slab", K, 1.0, 0.9)),
}


def ref_specs(ph, cls):
    f = REFSPEC[(ph, cls)]
    return f(SOLOS[3]), f(SOLOS[4])


# ---------------- held-out targets (real prints: 10 mm thick parts)
PT = 10.0
TG = {}
for n in (1, 2, 3, 4, 6):
    TG[f"cav{n}"] = lambda r, n=n: face(r, n * L, ("cav", PT - 2 * n * L, n * L), 90, 0)
for n in (2, 3):
    TG[f"inf{n}"] = lambda r, n=n: face(
        r, n * L, ("inf", 0.15, PT - 2 * n * L, n * L), 90, 0
    )
TG["solid"] = lambda r: face(r, PT, ("esc",), 90, 0)
TG["thin0.84"] = lambda r: face(r, 0.84, ("esc",), 90, 0)
TG["thin1.26"] = lambda r: face(r, 1.26, ("esc",), 90, 0)
TG["top"] = lambda r: top(r, 1.0, ("cavL", PT - 1.6, 0.6, 0.9))


def held(seed=7):
    rng = np.random.default_rng(seed)
    grid = []
    for a in range(5):
        for b in range(a + 1, 5):
            for p in range(1, 20):
                grid.append({a: p / 20, b: 1 - p / 20})
    for a in range(5):
        for b in range(a + 1, 5):
            for c in range(b + 1, 5):
                for p in range(1, 19):
                    for q in range(1, 20 - p):
                        grid.append({a: p / 20, b: q / 20, c: (20 - p - q) / 20})
    isKc = lambda d: K in d and any(c not in (K, W) for c in d) and d[K] <= 0.2
    isKW = lambda d: set(d) == {K, W}
    plain = [d for d in grid if K not in d]
    pick = lambda pool, n: [pool[i] for i in rng.choice(len(pool), n, replace=False)]
    out = [("kc", rec(d)) for d in pick([d for d in grid if isKc(d)], 8)] + [
        ("kw", rec(d)) for d in pick([d for d in grid if isKW(d)], 3)
    ]
    out += [("mix", rec(d)) for d in pick(plain, 11)] + [("solo", r) for r in SOLOS]
    out += [
        ("kmix", rec(d))
        for d in pick([d for d in grid if K in d and d[K] >= 0.3 and not isKW(d)], 3)
    ]
    return out


HELDREC = held()
import os

TGUSE = [
    g
    for g in TG
    if not (os.environ.get("WT_LIGHT") and g in ("top", "thin1.26", "inf3"))
]
HELD = [dict(kind=k, rec=r, geom=g, spec=TG[g](r)) for k, r in HELDREC for g in TGUSE]
HREF = face(
    SOLOS[4], PT, ("esc",), 90, 0
)  # W solid wall: one-point (white) normalisation of targets
