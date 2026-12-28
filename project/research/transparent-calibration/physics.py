"""Values and sensitivities of every observable for every filament of the prior range (cached in physics.npz)."""

import json
from pathlib import Path

import numpy as np

import optics as o

HERE = Path(__file__).resolve().parent
CACHE = HERE / "physics.npz"
# Prior range. Scattering 1/mm: 0.03 (assumed clear PETG, transparent-filaments.md section 3.2) to 1.5 (between the
# opaque-ish cyan, magenta and yellow fits, 0.86 to 1.62, docs/transparency-model.md). Tint: strength in the most
# absorbed channel 0 to 2 /mm, channel shares of the assumed transparent C, M, Y and smoke of the same section.
SCATTER = (0.03, 0.14, 0.5, 1.5)
STRENGTH = (0.1, 0.5, 2.0)
SHARES = dict(
    red=(1, 0.15, 0.03),
    green=(0.03, 1, 0.25),
    blue=(0.01, 0.06, 1),
    smoke=(0.75, 0.75, 0.75),
)
BASE = 0.01
TINTS = [("clear", (BASE,) * 3)] + [
    (f"{k} {s}", tuple(BASE + s * v for v in SHARES[k]))
    for s in STRENGTH
    for k in SHARES
]
FILAMENTS = [(name, a, s) for s in SCATTER for name, a in TINTS]
T = (
    0.4,
    0.8,
    1.2,
    1.6,
    2.0,
    3.0,
    4.0,
    6.0,
    8.0,
    30.0,
)  # 30: a strip seen through its length, sides ideal mirrors
R_PAPER = R_SCREEN = 0.85
WHITE_THIN = 0.4
# observables: K board with gap, white board or paper with gap, bonded black, bonded white, screen behind, light sent
# back to the camera by a piece on a dark-room-off screen (front light on the screen's own reflectance), thin white
# floor lit from the front (on paper) and from behind
KINDS = ("Kg", "Wg", "Kb", "Wb", "T", "Df", "Dt", "mixC", "mixW", "mixCk", "mixWk")
PAR = ("ln a", "ln s", "n", "t", "r")
STEP = dict(zip(PAR, (0.02, 0.02, 0.004, 0.01, 0.02)))


def opaque():
    """White and cyan as printed: (absorption, scattering) per channel, the fitted opaque filaments of the owner."""
    m = json.load(
        open(HERE.parents[2] / "app/tests/fixtures/historical/model_cone.json")
    )
    mut, alb = np.array(m["mut"]), np.array(m["albedo"])
    return [(mut[i] * (1 - alb[i]), mut[i] * alb[i]) for i in (4, 0)]


def evaluate(ang, a, s, t, ch, dr, white, cyan):
    """All observables for batches a, s, t; dr is a relative change of the floor's reflectance."""
    lay = o.layer(ang, a, s, t)
    one = np.ones(len(a))
    rk, rw = o.inside_of(ang, o.BACK_K * (1 + dr)), o.inside_of(
        ang, min(0.98, o.BACK_W * (1 + dr))
    )
    out = [
        o.front(ang, lay, o.air_board(ang, o.BACK_K * (1 + dr) * one)),
        o.front(ang, lay, o.air_board(ang, o.BACK_W * (1 + dr) * one)),
        o.front(ang, lay, o.lambert_inside(ang, rk * one)),
        o.front(ang, lay, o.lambert_inside(ang, rw * one)),
        o.back(ang, lay, R_SCREEN * (1 + dr) * one),
    ]
    wa, ws = white
    thin = o.layer(ang, wa[ch] * (1 + dr), ws[ch] * (1 + dr), WHITE_THIN * one)
    both = o.add(ang, lay, thin)
    out += [
        o.front(ang, both, o.air_board(ang, R_PAPER * one)),
        o.back(ang, both, R_SCREEN * one),
    ]
    # a mixture of 25 % colour in 0.2 mm layers, ten layers, as the shown colour of a part 2 mm thick
    for col in (cyan, white):
        pair = o.add(
            ang,
            o.layer(ang, a, s, 0.15 * one),
            o.layer(ang, col[0][ch], col[1][ch], 0.05 * one),
        )
        two = o.add(ang, pair, pair)
        stack = o.add(ang, two, o.add(ang, two, o.add(ang, two, o.add(ang, two, two))))
        out.append(o.front(ang, stack, o.air_board(ang, o.BACK_W * one)))
        out.append(o.front(ang, stack, o.air_board(ang, o.BACK_K * one)))
    k = np.array(out)
    return k[[0, 1, 2, 3, 4, 5, 6, 7, 9, 8, 10]]


def build(white, cyan):
    grid = [(a[c], s, t, c) for _, a, s in FILAMENTS for c in range(3) for t in T]
    a, s, t, c = (np.array(v) for v in zip(*grid))
    ang = o.Angles()

    def run(da=0.0, ds=0.0, dn=0.0, dt=0.0, dr=0.0):
        an = o.Angles(o.N_PLA + dn) if dn else ang
        res = np.empty((len(KINDS), len(a)))
        for ch in range(3):
            for part in np.array_split(np.nonzero(c == ch)[0], 4):
                res[:, part] = evaluate(
                    an,
                    a[part] * np.exp(da),
                    s[part] * np.exp(ds),
                    t[part] + dt,
                    ch,
                    dr,
                    white,
                    cyan,
                )
        return res

    val = run()
    d = [
        (run(**{k: h}) - run(**{k: -h})) / (2 * h)
        for k, h in zip(("da", "ds", "dn", "dt", "dr"), STEP.values())
    ]
    shape = (len(KINDS), len(FILAMENTS), 3, len(T))
    np.savez(
        CACHE, val=val.reshape(shape), der=np.array(d).reshape((len(PAR),) + shape)
    )


def table():
    if not CACHE.exists():
        build(*opaque())
    z = np.load(CACHE)
    return z["val"], z["der"]


# ---- cells of real size: values and the two filament sensitivities traced, the other sensitivities from the slab -----
CELL_KINDS = ("Kg", "Wg", "Kb", "Wb", "T")
GEOMETRY = {"cell 12": (12.0, 12.0, 0), "tile 20": (20.0, 20.0, 1)}
READ_MM = 4.0  # reading window inside the cell
PHOTONS = 64_000


def cell_table(name):
    from cell import trace

    val, der = (x.copy() for x in table())
    f = HERE / f"physics-{name.replace(' ', '')}.npz"
    ang = o.Angles()
    rk, rw = o.inside_of(ang, o.BACK_K), o.inside_of(ang, o.BACK_W)
    how = dict(
        Kg=(1, o.BACK_K), Wg=(1, o.BACK_W), Kb=(0, rk), Wb=(0, rw), T=(2, R_SCREEN)
    )
    keys = sorted({(round(a[c], 6), s) for _, a, s in FILAMENTS for c in range(3)})
    if not f.exists():
        w, h, side = GEOMETRY[name]
        res = np.zeros((len(CELL_KINDS), len(keys), len(T) - 1, 3))
        for i, k in enumerate(CELL_KINDS):
            for j, (a, s) in enumerate(keys):
                for q, t in enumerate(T[:-1]):
                    res[i, j, q] = trace(
                        w,
                        h,
                        t,
                        a,
                        s,
                        ang.n,
                        side,
                        rk,
                        how[k][0],
                        how[k][1],
                        0.05,
                        w,
                        READ_MM,
                        PHOTONS,
                        1 + i,
                    ).mean(1)
        np.savez(f, res=res)
    res = np.load(f)["res"]
    for i, k in enumerate(CELL_KINDS):
        for fi, (_, a, s) in enumerate(FILAMENTS):
            for c in range(3):
                j = keys.index((round(a[c], 6), s))
                val[i, fi, c, :-1] = res[i, j, :, 0]
                der[0, i, fi, c, :-1] = res[i, j, :, 1]
                der[1, i, fi, c, :-1] = res[i, j, :, 2]
    return val, der


if __name__ == "__main__":
    import time

    for g in (None, *GEOMETRY):
        t0 = time.time()
        table() if g is None else cell_table(g)
        print(g or "endless slab", f"{time.time() - t0:.0f} s", flush=True)
