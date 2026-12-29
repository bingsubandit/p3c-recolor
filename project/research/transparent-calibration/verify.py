"""Second part of the calculation: the candidate prints against the frozen test, sensitivity to the assumed inputs, what
each optical property does to the shown colour, and a real (nonlinear) fit of synthetic photos of the card."""

import json

import numpy as np

import design as d
import optics as o
import physics as ph
from synth import MID, fit, photos, physics, shown_error

T = d.T
flat, c12, tile = ph.table(), ph.cell_table("cell 12"), ph.cell_table("tile 20")
CARD = (0.8, 2.0, 4.0, 6.0)
out = []


def add(name, des, tab=c12, only=None):
    out.append(d.summary(name, d.score(des, tab, flat, only)))


def frozen(steps):
    """The frozen test for one filament: three loose tiles, two readings on each board, two in the dark room."""
    front = [
        (
            "front",
            0,
            2,
            [(k, t, x) for t, x in zip(steps, (-34, 0, 34))]
            + [("refK", 0, x) for x in (-17, 17)]
            + [("refW", 0, x) for x in (-17, 17)],
        )
        for k in ("Kg", "Wg")
    ]
    return front + [
        (
            "back",
            0,
            2,
            [("T", t, x) for t, x in zip(steps, (-39, 0, 39))]
            + [("refO", 0, 0), ("refK", 0, 13)],
        )
    ]


print(
    "candidate prints"
    + " " * 42
    + "  med   p90 | white black behnd mixes | cloud sd | bits"
)
B = ["Kb", "Wb"]
add(
    "frozen test, clear pieces 1 3 6 (no scattering slope read)",
    frozen((1.2, 3.0, 6.0)),
    tile,
)
add("card 0.8 2 4 6, front photo only", d.card(CARD, B, 0))
add("card, two front photos", d.card(CARD, B, 0, photos=2))
add("card, front photo and one against the light", d.card(CARD, B, 1))
add("card, two photos of each", d.card(CARD, B, 1, photos=2))
add("card with 3 steps 0.8 2 6, front only", d.card((0.8, 2.0, 6.0), B, 0))
add("card with 3 steps 0.8 2 6, front and behind", d.card((0.8, 2.0, 6.0), B, 1))
add("holder and strip, paper behind, front only", d.card(CARD, ["Kg", "Pg"], 0))
add("holder and strip, front and behind", d.card(CARD, ["Kg", "Pg"], 1))
add("upright (smooth walls assumed), front only", d.card(CARD, ["Kg", "Wg"], 0))
print("-- card, front and front + behind, with one assumed input doubled")
for name in (
    "NOISE",
    "GRADIENT",
    "VEIL",
    "R_WHITE",
    "R_BLACK",
    "INDEX",
    "FIRST_LAYER",
    "CLOUD_SLOPE",
):
    keep, sds = getattr(d, name), list(d.BASE_SD)
    setattr(d, name, 2 * keep)
    slot = dict(CLOUD_SLOPE=4, INDEX=5, FIRST_LAYER=6, R_WHITE=7, R_BLACK=8).get(name)
    if slot:
        d.BASE_SD[slot] *= 2
    add(f"{name} x 2, front only", d.card(CARD, B, 0))
    add(f"{name} x 2, front and behind", d.card(CARD, B, 1))
    setattr(d, name, keep)
    d.BASE_SD[:] = sds

print(
    "\nWhat a change of one property does to the shown colour, dE00 (over white, over black, from behind)"
)
ang, alt = o.Angles(), o.Angles(1.57)
for name, a, s in (
    ("clear, little haze", (0.01,) * 3, 0.03),
    ("clear, the app's haze", (0.01,) * 3, 0.14),
    ("tinted", (0.5, 0.08, 0.025), 0.14),
    ("cloudy", (0.01,) * 3, 1.0),
):
    for t in (2.0, 6.0):

        def shown(an=ang, fa=1.0, fs=1.0):
            lay = o.layer(an, np.array(a) * fa, s * fs, t)
            return o.lab(
                np.array(
                    [
                        o.front(an, lay, o.air_board(an, np.full(3, 0.85))),
                        o.front(an, lay, o.air_board(an, np.full(3, 0.022))),
                        o.back(an, lay, np.full(3, 0.85)),
                    ]
                )
            )

        base = shown()
        row = [
            ("absorption x 1.5", shown(fa=1.5)),
            ("scattering x 1.5", shown(fs=1.5)),
            ("index 1.57", shown(alt)),
        ]
        print(
            f"{name:22s} {t:.0f} mm | "
            + " | ".join(
                f"{n} " + " ".join(f"{v:4.1f}" for v in o.de00(base, x)) for n, x in row
            )
        )

# ---- nonlinear check ----
rng = np.random.default_rng(1)
names = [
    (13 * i + j) for i in range(4) for j in (0, 5, 11)
]  # each scattering; clear, middle red, strong blue
print(
    "\nfit of synthetic photos of the card (4 scatterings x clear, middle red, strong blue), rms dE00 of the shown pure colours"
)
rows = []
for behind in (0, 1):
    for fi in names:
        _, a, s = ph.FILAMENTS[fi]
        p0 = np.concatenate([np.log(a), [np.log(s)], np.zeros(17)])
        y0 = photos(physics(p0), p0, behind)
        real = [
            shown_error(fi, fit(y0 + rng.normal(0, d.NOISE, len(y0)), behind, MID))
            for _ in range(6)
        ]
        want = d.score(d.card(CARD, B, behind), flat, flat, [fi])[0][0][:12]
        # the same photos of cells of real size, read with the endless-slab model, no noise
        q = [T.index(t) for t in CARD]
        val = [c12[0][ph.KINDS.index(k), fi][:, q].T for k in ("Kb", "Wb", "T", "Wg")]
        y1 = photos((val, o.BACK_K, o.BACK_W), p0, behind)
        bias = shown_error(fi, fit(y1, behind, MID))
        rows.append(
            (
                behind,
                np.sqrt(np.mean(np.square(real))),
                np.sqrt(np.mean(want**2)),
                np.sqrt(np.mean(bias**2)),
            )
        )
        print(
            f"{'front + behind' if behind else 'front only':15s} {ph.FILAMENTS[fi][0]:10s} scattering {s:4.2f} | fitted {rows[-1][1]:5.2f} | calculated {rows[-1][2]:5.2f} | flat model on real cells {rows[-1][3]:5.2f}",
            flush=True,
        )
json.dump(
    dict(designs=out, fits=[list(map(float, r)) for r in rows]),
    open("verify.json", "w"),
    indent=1,
)
