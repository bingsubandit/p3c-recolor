"""The owner's two questions about the card (2026-12-28): what the walls between the cells should be, and which printed
surface may face the camera. python card_walls.py check | walls WALL WIDTH | faces | report DIR. Synthetic optics only.

Card: steps 0.8, 2, 4, 6 mm, each over bonded black, over bonded white and open; rows of different floors alternate
(the worst neighbour: white beside black). Uses card_cell.py, and design.py for the expected error."""

import json
import sys
import time
from pathlib import Path

import numpy as np

import design as d
import optics as o
import physics as ph
from card_cell import reading, rough, trace
from synth import CARD, fit, photos, shown_error

ang = o.Angles()
N = ang.n
RK, RW = float(o.inside_of(ang, o.BACK_K)), float(o.inside_of(ang, o.BACK_W))
LAM = 2 * ang.w * ang.mu
T = d.T
Q = [T.index(t) for t in CARD]
KINDS = ("Kb", "Wb", "T")
WIDTHS = (8.0, 12.0, 16.0, 24.0)
# relative standard uncertainty of what a wall sends back (assumptions): black as its own patch (design.R_BLACK), white
# 0.05 (the patch, plus thickness of a thin wall)
WALL_SD = {"black": 0.3, "white": 0.05, "white, black core": 0.05, "none": 1e-6}
PHOTONS = 64_000
SOME = [
    ("clear", 0.01, 0.03),
    ("app's haze", 0.01, 0.14),
    ("half cloudy", 0.01, 0.5),
    ("cloudy", 0.01, 1.5),
    ("tinted, app's haze", 0.2, 0.14),
]


def wall(kind):
    """(share sent back, share let through) of a wall per channel, for diffuse light inside the plastic."""
    if kind == "none":
        return [(0.0, -1.0)] * 3
    if kind == "black":
        return [(RK, 0.0)] * 3
    a, s = ph.opaque()[0]
    out = []
    for c in range(3):
        one = np.ones(ang.m)
        if kind == "white":  # 1.2 mm, three lines
            r, t, _, _ = (x[0] for x in o.layer(ang, a[c], s[c], 1.2))
            out.append((float(LAM @ r @ one), float(LAM @ t @ one)))
        else:  # 0.4 white, 0.4 black, 0.4 white
            r, t, rb, tb = (x[0] for x in o.layer(ang, a[c], s[c], 0.4))
            k = o.lambert_inside(ang, RK)[0]
            back = r + tb @ k @ np.linalg.inv(np.eye(ang.m) - rb @ k) @ t
            out.append((float(LAM @ back @ one), 0.0))
    return out


def case(
    kind, a, s, t, w, wl, read, same=False, top=0.0, low=0.0, photons=PHOTONS, seed=1
):
    """Arguments of card_cell.trace for one reading."""
    fa = dict(Kb=RK, Wb=RW, T=-1.0)[kind]
    fb = fa if same else dict(Kb=RW, Wb=RK, T=RW)[kind]
    return (
        w,
        t,
        a,
        s,
        N,
        wl[0],
        wl[1],
        fa,
        fb,
        kind == "T",
        ph.R_SCREEN,
        0.05,
        top,
        low,
        read,
        photons,
        seed,
    )


def slab(kind, a, s, t):
    lay = o.layer(ang, a, s, t)
    if kind == "T":
        return float(o.back(ang, lay, ph.R_SCREEN)[0])
    return float(
        o.front(ang, lay, o.lambert_inside(ang, RK if kind == "Kb" else RW))[0]
    )


grey = lambda p, q: float(o.de00(o.lab([p] * 3), o.lab([q] * 3)))


def table(w, walls, read, top=0.0, low=0.0, dtop=0.0):
    """The slab table with the card's readings traced: values and sensitivities to absorption, scattering, wall, front."""
    val, der = (x.copy() for x in ph.table())
    der = np.concatenate([der, np.zeros((2,) + der.shape[1:])])
    for k, kind in enumerate(KINDS):
        i = ph.KINDS.index(kind)
        for fi, (_, a, s) in enumerate(ph.FILAMENTS):
            for c in range(3):
                for q in Q:
                    arg = lambda al, lo, sd: case(
                        kind,
                        a[c],
                        s,
                        T[q],
                        w,
                        walls[c],
                        read,
                        walls[c][1] < 0 and w > 1000,
                        al,
                        lo,
                        PHOTONS,
                        sd,
                    )
                    v = trace(*arg(top, low, 1 + k)).mean(1)
                    val[i, fi, c, q] = v[0]
                    der[0, i, fi, c, q], der[1, i, fi, c, q], der[5, i, fi, c, q] = v[
                        1:
                    ]
                    if dtop:
                        hi = trace(*arg(top + dtop, low, 11 + k))[0].mean()
                        lo_ = trace(*arg(top - dtop, low, 21 + k))[0].mean()
                        der[6, i, fi, c, q] = (hi - lo_) / (2 * dtop)
    return val, der


def bias(val, behind=0):
    """rms dE00 of the shown colours when the real card is read with the endless smooth model, no noise; 12 filaments."""
    out = []
    for fi in [13 * i + j for i in range(4) for j in (0, 5, 11)]:
        _, a, s = ph.FILAMENTS[fi]
        p0 = np.concatenate([np.log(a), [np.log(s)], np.zeros(17)])
        v = [val[ph.KINDS.index(k), fi][:, Q].T for k in ("Kb", "Wb", "T", "Wg")]
        from synth import MID

        y = photos((v, o.BACK_K, o.BACK_W), p0, behind)
        out.append(float(np.sqrt(np.mean(shown_error(fi, fit(y, behind, MID)) ** 2))))
    return out


def expected(tab, wall_sd, rough_sd=1e-6):
    d.BASE_SD[15], d.BASE_SD[16] = wall_sd, rough_sd
    r = {}
    for name, behind in (("front", 0), ("front and behind", 1)):
        e = d.score(d.card(CARD, ["Kb", "Wb"], behind), tab, ph.table())[0]
        r[name] = [float(np.median(e)), float(np.quantile(e, 0.9))]
    return r


def save(name, res):
    Path(sys.argv[-1]).mkdir(parents=True, exist_ok=True)
    (Path(sys.argv[-1]) / f"{name}.json").write_text(json.dumps(res, indent=1) + "\n")


def run_walls(kind, w):
    walls = wall(kind)
    res = dict(
        wall=kind,
        width=w,
        sent_back=[round(x[0], 3) for x in walls],
        let_through=[round(x[1], 3) for x in walls],
        cells=[],
    )
    for name, a, s in SOME:
        for t in CARD:
            for k in KINDS:
                for read in (4.0, w - 2):
                    v, e = reading(
                        *case(k, a, s, t, w, walls[1], read, photons=400_000)
                    )
                    u, _ = reading(
                        *case(
                            k,
                            a,
                            s,
                            t,
                            w,
                            walls[1],
                            read,
                            same=True,
                            photons=400_000,
                            seed=2,
                        )
                    )
                    res["cells"].append(
                        dict(
                            filament=name,
                            t=t,
                            floor=k,
                            read=read,
                            value=round(v, 4),
                            se=round(e, 5),
                            endless=round(grey(v, slab(k, a, s, t)), 2),
                            crosstalk=round(grey(v, u), 2),
                        )
                    )
    for read in (4.0, w - 2):
        tab = table(w, walls, read)
        sd = WALL_SD[kind]
        res[f"read {read:g}"] = dict(
            known=expected(tab, 1e-6),
            uncertain=expected(tab, sd),
            doubled=expected(tab, 2 * sd),
            flat_model=bias(tab[0]),
        )
    save(f"walls-{kind.replace(', ', '-').replace(' ', '-')}-{w:g}", res)


def run_faces():
    """One endless cell (no wall effects): how the front's roughness moves the readings and what it does to a fit."""
    wide = [(0.0, -1.0)] * 3
    res = dict(shift=[], fit=[])
    for alpha in (0.05, 0.1, 0.2, 0.35, 0.5, 0.8):
        for name, a, s in SOME:
            for t in (2.0, 6.0):
                for k in KINDS:
                    v, _ = reading(
                        *case(k, a, s, t, 1e4, wide[0], 4.0, True, alpha, 0.0, 400_000)
                    )
                    row = dict(
                        alpha=alpha,
                        filament=name,
                        t=t,
                        floor=k,
                        smooth=round(slab(k, a, s, t), 4),
                        rough=round(v, 4),
                        de=round(grey(v, slab(k, a, s, t)), 2),
                    )
                    if k == "T":
                        u, _ = reading(
                            *case(
                                k,
                                a,
                                s,
                                t,
                                1e4,
                                wide[0],
                                4.0,
                                True,
                                alpha,
                                alpha,
                                400_000,
                            )
                        )
                        row.update(
                            both=round(u, 4),
                            de_both=round(grey(u, slab(k, a, s, t)), 2),
                        )
                    res["shift"].append(row)
    for name, alpha, sd in (
        ("ironed top, up", 0.08, 0.05),
        ("top lines, up", 0.15, 0.05),
        ("down on an unknown plate", 0.25, 0.12),
        ("standing", 0.5, 0.12),
    ):
        tab = table(1e4, wide, 4.0, alpha, 0.0, min(0.05, alpha / 2))
        res["fit"].append(
            dict(
                face=name,
                alpha=alpha,
                sd=sd,
                smooth_model=bias(tab[0]),
                known=expected(tab, 1e-6),
                uncertain=expected(tab, 1e-6, sd),
            )
        )
    save("faces", res)


def check():
    from cell import reading as old

    worst = 0
    z = lambda p, q: (p[0] - q[0]) / np.hypot(p[1], q[1])
    n = 400_000
    print(
        "walls, share sent back / let through:",
        {k: [(round(a, 3), round(b, 3)) for a, b in wall(k)] for k in WALL_SD},
    )
    for _, a, s in SOME:
        for t in (0.8, 4.0):
            for k in KINDS:
                p = reading(*case(k, a, s, t, 12.0, (RK, 0.0), 4.0, photons=n))
                f = dict(Kb=(0, RK), Wb=(0, RW), T=(2, ph.R_SCREEN))[k]
                q = old(12.0, 12.0, t, a, s, N, 0, RK, *f, 0.05, 12.0, 4.0, n, 5)
                e = reading(
                    *case(k, a, s, t, 1e4, (0.0, -1.0), 4.0, True, photons=n, seed=6)
                )
                worst = max(worst, abs(z(p, q)), abs(z(e, (slab(k, a, s, t), 0))))
    print(
        f"black walls against cell.py, endless against optics.py, 60 comparisons: largest {worst:.1f} standard errors"
    )
    import numba as nb

    from cell import lam

    @nb.njit
    def through(alpha, m, inside):
        c = 0
        for _ in range(m):
            a, b, u = lam()
            c += rough(u if inside else -u, a, b, inside, alpha, N)[3] != inside
        return c / m

    for alpha in (0.05, 0.2, 0.5, 0.8):
        print(
            f"rough {alpha}: light in {through(alpha, 2_000_000, False):.4f}, n^2 x light out {N * N * through(alpha, 2_000_000, True):.4f} (equal by reciprocity)"
        )


def report(folder):
    files = {
        f.stem: json.loads(f.read_text()) for f in sorted(Path(folder).glob("*.json"))
    }
    walls = [r for k, r in files.items() if k.startswith("walls")]
    order = {k: i for i, k in enumerate(WALL_SD)}
    walls.sort(key=lambda r: (order[r["wall"]], r["width"]))
    for what in ("endless", "crosstalk"):
        print(
            f"\n{'colour difference to an endless piece' if what == 'endless' else 'part of it caused by the neighbour row'} (dE00), 12 mm cells, centre 4 mm; steps 0.8 2 4 6"
        )
        for r in walls:
            if r["width"] != 12:
                continue
            for k in KINDS:
                print(
                    f"{r['wall']:18s} {k:2s} | "
                    + " | ".join(
                        f"{n}: "
                        + " ".join(
                            f"{next(c[what] for c in r['cells'] if (c['filament'], c['t'], c['floor'], c['read']) == (n, t, k, 4)):4.1f}"
                            for t in CARD
                        )
                        for n, _, _ in SOME
                    )
                )
    print(
        "\nwall, width, reading | median and worst difference to endless | crosstalk worst | expected error: wall known, uncertain, doubled (median 90 %, front photo) | front and behind | endless model used instead: median, worst"
    )
    for r in walls:
        for read in (4.0, r["width"] - 2):
            c = [x for x in r["cells"] if x["read"] == read]
            f = r[f"read {read:g}"]
            e = [x["endless"] for x in c]
            two = lambda v: f"{v[0]:.2f} {v[1]:.2f}"
            print(
                f"{r['wall']:18s} {r['width']:3.0f} {read:4.0f} | {np.median(e):4.1f} {max(e):5.1f} | {max(x['crosstalk'] for x in c):5.1f} | {two(f['known']['front'])}  {two(f['uncertain']['front'])}  {two(f['doubled']['front'])} | {two(f['uncertain']['front and behind'])} | {np.median(f['flat_model']):5.2f} {max(f['flat_model']):5.2f}"
            )
    r = files["faces"]
    print(
        "\nrough front face, endless cell: dE00 to a smooth one (open cell: front rough / both faces rough)"
    )
    for alpha in sorted({x["alpha"] for x in r["shift"]}):
        for t in (2, 6):
            print(
                f"roughness {alpha:4.2f} t {t} | "
                + " | ".join(
                    f"{n}: "
                    + " ".join(
                        (
                            lambda x: f"{x['de']:4.1f}"
                            + (f"/{x['de_both']:4.1f}" if k == "T" else "")
                        )(
                            next(
                                x
                                for x in r["shift"]
                                if (x["alpha"], x["filament"], x["t"], x["floor"])
                                == (alpha, n, t, k)
                            )
                        )
                        for k in KINDS
                    )
                    for n, _, _ in SOME
                )
            )
    for x in r["fit"]:
        print(
            f"{x['face']:26s} roughness {x['alpha']} +- {x['sd']} | read as smooth: median {np.median(x['smooth_model']):.2f} worst {max(x['smooth_model']):.2f} | expected error, roughness known {x['known']['front'][0]:.2f} {x['known']['front'][1]:.2f}, uncertain {x['uncertain']['front'][0]:.2f} {x['uncertain']['front'][1]:.2f}"
        )


if __name__ == "__main__":
    t0 = time.time()
    how = sys.argv[1]
    if how == "check":
        check()
    elif how == "walls":
        run_walls(sys.argv[2].replace("_", " "), float(sys.argv[3]))
    elif how == "faces":
        run_faces()
    else:
        report(sys.argv[2])
    print(f"{time.time() - t0:.0f} s", file=sys.stderr)
