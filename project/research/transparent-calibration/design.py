"""Optimal design of a see-through calibration print: Fisher information of the photo readings of each design, with
the photo's own unknowns, over the prior range of filaments (physics.py). Writes design.json and prints the tables.

Criteria: expected colour error of the shown colours (prediction variance, the I-criterion; root mean square dE00 from
the posterior covariance) and the information about the filament in bits (the D-criterion)."""

import itertools
import json
import sys

import numpy as np

import optics as o
import physics as ph

T = list(ph.T)
# ---- inputs, with their sources --------------------------------------------------------------------------------------
NOISE = (
    1.12
)  # one reading, Lab units per axis: planning value of the frozen test (s3c-prereg-2026-12-24.md, Score)
GRADIENT = (
    0.26
)  # ln light per 100 mm: "up to 26 %" along a row (standing-rules.md, print design rules)
VEIL = 0.028 / np.sqrt(
    12
)  # even glare, share of white: uniform from 0 to the measured limit (camera-model, effect 6)
R_WHITE = (
    0.03
)  # relative, printed white (the lead's value; the real spread is not measured)
R_BLACK = 0.3  # relative, printed black (assumption; the frozen test measures it)
R_OTHER = 0.1  # relative and per channel, paper or screen (assumption)
INDEX = (
    0.02
)  # refractive index of an unknown plastic (assumption, about the span of PLA and PETG lists / sqrt 12)
FIRST_LAYER = (
    0.05
)  # mm, thickness error common to all steps (assumption: a quarter layer)
ROOM = (
    0.3
)  # front light on a white surface against the screen: 350 lux and 300 cd/m2 give 0.3 (assumption)
CLOUD_SLOPE = (
    0.3
)  # ln scattering, red against green and green against blue (assumption)
SD_S = np.log(ph.SCATTER[-1] / ph.SCATTER[0]) / np.sqrt(
    12
)  # log-uniform over the prior range
SD_A = np.log((ph.BASE + 2) / ph.BASE) / np.sqrt(12)
SHOWN_T = (1.2, 2.0, 4.0, 8.0)

FIL = 5
IDX = dict(n=5, t=6, W=7, K=8, P=9, D=12)
# two unknowns used by card_walls.py only: ln of what the side walls send back, and the roughness of the front
R_WALL, ROUGH = 0.1, 0.1
SHARED = 17  # unknowns that all photos share
BASE_SD = (
    [SD_A] * 3
    + [SD_S, CLOUD_SLOPE, INDEX, FIRST_LAYER, R_WHITE, R_BLACK]
    + [R_OTHER] * 6
    + [R_WALL, ROUGH]
)


def dlab(rgb):
    h = 1e-4
    return np.stack(
        [(o.lab(rgb + h * e) - o.lab(rgb - h * e)) / (2 * h) for e in np.eye(3)], -1
    )


def physical(tab, fi, kind, t, floor, npar):
    """Value (3) and Jacobian (3, npar) of one observable before the photo."""
    val, der = tab
    k, q = ph.KINDS.index(kind), T.index(t)
    v = val[k, fi, :, q]
    d = der[:, k, fi, :, q]
    j = np.zeros((3, npar))
    j[range(3), range(3)] = d[0]
    j[:, 3], j[:, 4] = d[1], d[1] * np.array([1, 0, -1])
    j[:, IDX["n"]], j[:, IDX["t"]] = d[2], d[3]
    if floor in ("P", "D"):
        j[range(3), [IDX[floor] + c for c in range(3)]] = d[4]
    elif floor:
        j[:, IDX[floor]] = d[4]
    for extra in range(len(d) - 5):
        j[:, 15 + extra] = d[5 + extra]
    return v, j


REF = dict(K=o.BACK_K, W=o.BACK_W, P=ph.R_PAPER, D=ph.R_SCREEN)


def plain(floor, npar):
    r = REF[floor]
    j = np.zeros((3, npar))
    for c in range(3):
        j[c, IDX[floor] + (c if floor in "PD" else 0)] = r
    return np.full(3, r), j


def jacobian(design, tab, fi):
    """Jacobian of all Lab readings; design = list of photos (light, room, repeats, readings (kind, t, x mm))."""
    npar = SHARED + 8 * len(design)
    rows, sd = [], list(BASE_SD)
    for p, (light, room, repeats, readings) in enumerate(design):
        b = SHARED + 8 * p
        lit = light == "front"
        sd += (
            [2, 2, 2, GRADIENT]
            + ([1e-6] * 3 if lit or room == 0 else [1, 1, 1])
            + [VEIL]
        )
        for kind, t, x in readings:
            if kind.startswith("ref"):
                f = kind[3]
                if lit:
                    v, j = plain(f, npar)
                    s, js = v, j
                else:
                    v, j = plain("D" if f == "O" else f, npar)
                    s, js = room * v + (f == "O"), room * j
                    js[range(3), [b + 4 + c for c in range(3)]] = room * v
            elif lit:
                floor = dict(K="K", W="W", P="P")[kind[0]]
                s, js = physical(
                    tab, fi, ("W" if floor == "P" else floor) + kind[1], t, floor, npar
                )
            else:
                s, js = physical(tab, fi, "T", t, "D", npar)
                if room:
                    v, j = physical(tab, fi, "Wg", t, "D", npar)
                    s, js = s + room * v, js + room * j
                    js[range(3), [b + 4 + c for c in range(3)]] = room * v
            js = js.copy()
            js[range(3), [b + c for c in range(3)]] = s
            js[:, b + 3], js[:, b + 7] = s * x / 100, 1
            rows.append(dlab(np.maximum(s, 1e-4)) @ js * np.sqrt(repeats) / NOISE)
    return np.concatenate(rows), np.array(sd)


SHOWN = (
    [("Wg", t) for t in SHOWN_T]
    + [("Kg", t) for t in SHOWN_T]
    + [("T", t) for t in SHOWN_T]
)
SHOWN += [("mixC", 2.0), ("mixW", 2.0), ("mixCk", 2.0), ("mixWk", 2.0)]
GROUP = dict(
    white=range(0, 4), black=range(4, 8), behind=range(8, 12), mixes=range(12, 16)
)


def shown_jac(flat, fi):
    out = []
    for kind, t in SHOWN:
        v, j = physical(flat, fi, kind, t, None, SHARED)
        out.append(
            (o.lab(np.maximum(v, 1e-5)), dlab(np.maximum(v, 1e-5)) @ j[:, : FIL + 1])
        )
    return out


def error(shown, cov):
    """Root mean square dE00 of every shown colour under the covariance of (filament, index)."""
    res = []
    for L, J in shown:
        w, u = np.linalg.eigh(J @ cov @ J.T)
        # a displacement beyond the validity of the linear form is cut at the span of the space
        dev = u * np.minimum(np.sqrt(np.maximum(w, 0)), 40)
        res.append(
            np.sqrt(
                sum(
                    ((o.de00(L, L + d) ** 2 + o.de00(L, L - d) ** 2) / 2) for d in dev.T
                )
            )
        )
    return np.array(res)


def score(design, tab, flat, only=None):
    errs, bits, sds = [], [], []
    for fi in only if only is not None else range(len(ph.FILAMENTS)):
        if design:
            j, sd = jacobian(design, tab, fi)
        else:
            j, sd = np.zeros((1, SHARED)), np.array(BASE_SD)
        cov = np.linalg.inv(j.T @ j + np.diag(1 / sd**2))
        errs.append(error(shown_jac(flat, fi), cov[: FIL + 1, : FIL + 1]))
        bits.append(
            0.5
            * np.linalg.slogdet(
                np.diag(sd[:FIL] ** 2) @ np.linalg.inv(cov[:FIL, :FIL])
            )[1]
            / np.log(2)
        )
        sds.append(np.sqrt(np.diag(cov))[: FIL + 1])
    return np.array(errs), np.array(bits), np.array(sds)


def row(n, count, length=100.0):
    return np.linspace(-length / 2, length / 2, count)[n]


def card(steps, front, behind, room=ROOM, photos=1, refs="KW"):
    """A row of steps read in one front photo (kinds in `front`) and one photo against the light."""
    k = len(steps)
    out = []
    xs = [row(i, k) if k > 1 else 0 for i in range(k)]
    ref = [(f"ref{f}", 0, x) for f in refs for x in (-55, 0, 55)]
    if front:
        extra = (
            [("refP", 0, x) for x in (-55, 55)]
            if any(f[0] == "P" for f in front)
            else []
        )
        out.append(
            (
                "front",
                0,
                photos,
                [(f, t, x) for t, x in zip(steps, xs) for f in front] + ref + extra,
            )
        )
    if behind:
        out.append(
            (
                "back",
                room,
                photos,
                [("T", t, x) for t, x in zip(steps, xs)]
                + ref
                + [("refO", 0, x) for x in (-55, 55)],
            )
        )
    return out


def summary(name, s, extra=""):
    e, b, sd = s
    g = {k: float(np.median(e[:, list(v)])) for k, v in GROUP.items()}
    cl = np.median(e, 1)
    r = dict(
        name=name,
        median=float(np.median(e)),
        p90=float(np.quantile(e, 0.9)),
        worst_filament=float(cl.max()),
        bits=float(b.mean()),
        **g,
    )
    r.update(sd_cloud=float(np.median(sd[:, 3])))
    print(
        f"{name:58s} {r['median']:5.2f} {r['p90']:5.2f} | {g['white']:5.2f} {g['black']:5.2f} {g['behind']:5.2f} {g['mixes']:5.2f} | {100 * r['sd_cloud']:5.0f} % | {r['bits']:5.1f} {extra}",
        flush=True,
    )
    return r


def best_steps(k, front, behind, tab, flat, grid=T[:-1], **kw):
    """Exhaustive search of k steps: smallest mean of the median and the 90th percentile of the shown error."""
    res = []
    for c in itertools.combinations(grid, k):
        e = score(card(c, front, behind, **kw), tab, flat, ONLY)[0]
        res.append((np.median(e) + np.quantile(e, 0.9), c))
    return min(res)[1]


ONLY = list(
    range(0, len(ph.FILAMENTS), 3)
)  # the search uses every third filament, the tables all of them

if __name__ == "__main__":
    flat = ph.table()
    c12, tile = ph.cell_table("cell 12"), ph.cell_table("tile 20")
    out = []
    head = f"{'design (steps in mm)':58s} {'med':>5s} {'p90':>5s} | {'white':>5s} {'black':>5s} {'behnd':>5s} {'mixes':>5s} | cloud sd | bits"
    print(
        "Expected error of the shown colours, dE00, over",
        len(ph.FILAMENTS),
        "filaments\n" + head,
    )
    add = lambda name, d, tab=c12: out.append(summary(name, score(d, tab, flat)))
    add("nothing measured (prior range only)", [])
    print("-- observables, steps 0.8 2 4, one photo of each kind")
    s = (0.8, 2.0, 4.0)
    for name, f, b in (
        ("white backing only", ["Pg"], 0),
        ("black backing only (gap)", ["Kg"], 0),
        ("black backing only (bonded)", ["Kb"], 0),
        ("light from behind only", [], 1),
        ("white and black, gap", ["Kg", "Pg"], 0),
        ("white and black, bonded", ["Kb", "Wb"], 0),
        ("white and behind", ["Pg"], 1),
        ("black and behind", ["Kg"], 1),
        ("white, black (gap), behind", ["Kg", "Pg"], 1),
        ("white paper, black bonded, behind", ["Kb", "Pg"], 1),
        ("white, black, both bonded, behind", ["Kb", "Wb"], 1),
    ):
        add(name, card(s, f, b))
    add("white, black (gap), behind, dark room", card(s, ["Kg", "Pg"], 1, room=0))
    add("the same, bright room (room = screen)", card(s, ["Kg", "Pg"], 1, room=1.0))
    add("the same as line 9, no white patch", card(s, ["Kg", "Pg"], 1, refs="K"))
    add("the same as line 9, two photos each", card(s, ["Kg", "Pg"], 1, photos=2))
    add("white and black, gap, two photos", card(s, ["Kg", "Pg"], 0, photos=2))
    add(
        "line 9 plus a strip seen through 30 mm (ideal)",
        card((*s, 30.0), ["Kg", "Pg"], 1),
    )
    print("-- best steps for K, white paper and behind; black bonded")
    for k in (1, 2, 3, 4, 5):
        st = best_steps(k, ["Kb", "Pg"], 1, c12, flat)
        add(f"{k} steps: {' '.join(map(str, st))}", card(st, ["Kb", "Pg"], 1))
    json.dump(out, open("design.json", "w"), indent=1)
    sys.stdout.flush()
