import feats2 as F
from wm import C, M, Y, K, W
from fis2 import design

UNITS = F.SOLOS + F.MIX15
V0G = ["skK0.42", "skW0.42", "cav3", "roofF", "roofT", "top"]


def wedge(SET, thick=(0.2, 0.4, 0.8, 1.6), fils=None):
    fils = fils or ([C, M, Y, W] if SET == "S" else [C, M, Y, K, W])
    return [([F.SOLOS[f]], [f"wdg{b}{t}" for b in "KW" for t in thick]) for f in fils]


def main(SET, extra=()):
    rep = [g[4:] for g in extra if g.startswith("rep:")]
    extra = [g for g in extra if not g.startswith("rep:")]
    return lambda JB: design(JB, [(UNITS, V0G + list(extra))] + wedge(SET)) + design(
        JB, [(UNITS, rep)]
    )


VARS = {
    "V0 current": (),
    "control: repeat 0.42 skins": ("rep:skK0.42", "rep:skW0.42"),
    "control: repeat 3-loop wall": ("rep:cav3",),
    "+2-loop skins K/W": ("skK0.84", "skW0.84"),
    "+1-loop wall/cavity": ("cav1",),
    "+both (2-loop skins, 1-loop wall)": ("skK0.84", "skW0.84", "cav1"),
    "+3-loop skins": ("skK1.26", "skW1.26"),
    "+2.5 mm skins": ("skK2.52", "skW2.52"),
    "+4-loop wall/cavity": ("cav4",),
    "+6-loop wall/cavity": ("cav6",),
    "+solid section": ("solid",),
    "+2.5 mm skins +solid": ("skK2.52", "skW2.52", "solid"),
    "+1-loop wall +2.5 mm skins": ("cav1", "skK2.52", "skW2.52"),
    "+2-loop skins +6-loop wall": ("skK0.84", "skW0.84", "cav6"),
}
SERIES = [
    "skK0.84",
    "skW0.84",
    "skK1.26",
    "skW1.26",
    "skK2.52",
    "skW2.52",
    "solid",
    "cav1",
    "cav4",
    "cav6",
]


def addon(SET, kind):
    base = [(UNITS, V0G)] + wedge(SET)
    KS = [F.SOLOS[K]]
    if kind == "A thick clear wedge":
        return lambda JB: design(
            JB, base + [(KS, [f"wdg{b}{t}" for b in "KW" for t in (3.2, 6.4, 10.0)])]
        )
    if kind == "B clear solo series":
        return lambda JB: design(
            JB,
            base
            + [(KS, [f"wdg{b}{t}" for b in "KW" for t in (3.2, 6.4, 10.0)] + SERIES)],
        )
    if kind == "C clear mixes (V0 geometry)":
        return lambda JB: design(JB, base + [(F.ADDON_MIX, V0G)])
    if kind == "D full add-on":
        return lambda JB: design(
            JB,
            base
            + [
                (KS, [f"wdg{b}{t}" for b in "KW" for t in (3.2, 6.4, 10.0)] + SERIES),
                (F.ADDON_MIX, V0G + SERIES),
            ],
        )
    if kind == "E add-on, no mixes series":
        return lambda JB: design(
            JB,
            base
            + [
                (KS, [f"wdg{b}{t}" for b in "KW" for t in (3.2, 6.4, 10.0)] + SERIES),
                (F.ADDON_MIX, V0G + ["skK2.52", "skW2.52", "solid"]),
            ],
        )


ADDONS = [
    "A thick clear wedge",
    "B clear solo series",
    "C clear mixes (V0 geometry)",
    "E add-on, no mixes series",
    "D full add-on",
]
Q3 = {
    "solo-only series (solo units)": lambda SET: (
        lambda JB: design(JB, [(UNITS, V0G)] + wedge(SET) + [(F.SOLOS, SERIES)])
    ),
    "solo-only extended wedge (top-down to 10 mm)": lambda SET: (
        lambda JB: design(
            JB, [(UNITS, V0G)] + wedge(SET, (0.2, 0.4, 0.8, 1.6, 3.2, 6.4, 10.0))
        )
    ),
    "solo series + extended wedge": lambda SET: (
        lambda JB: design(
            JB,
            [(UNITS, V0G)]
            + wedge(SET, (0.2, 0.4, 0.8, 1.6, 3.2, 6.4, 10.0))
            + [(F.SOLOS, SERIES)],
        )
    ),
    "full series on every unit": lambda SET: (
        lambda JB: design(JB, [(UNITS, V0G + SERIES)] + wedge(SET))
    ),
}
