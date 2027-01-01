#!/usr/bin/env python3
"""The card finder's rendered test set, in the order to render it (project/research/rendered-photos-plan-2026-12-30.md,
"The list of scenes").

python scene_list.py OUT.json [--part dev|locked] [--freeze COMMIT]

Levels: a risk-weighted covering array of strength 2, built one scene at a time (each scene is the one of POOL random
candidates that covers the most weight still uncovered), so that every beginning of the list is the best covered one of
its length. Numbers inside a level (degrees, mm, lamp places) come from one scrambled Sobol sequence, whose every
beginning is spread evenly. Scenes without a readable card are their own short list, mixed in at every third place.
The locked part is salted with the commit that freezes the finder, so that nobody can see it before."""

import argparse
import hashlib
import itertools
import json
import re

import numpy as np
from scipy.stats import qmc

DEV_SALT = "finder-dev-1"
POOL = 400
SAMPLES, BACKGROUND = 256, 64
CARDS_DEV, ORDINARY_LOCKED, CARDS_LOCKED, NONE = 32, 48, 24, {"dev": 18, "locked": 24}
ORDINARY_DEV = 12
# level: weight of its risk. 3 = known to fail or to give a wrong reading, 2 = suspected from the finder's code,
# 1 = ordinary. They set the order only, never which pairs are covered in the end.
CARD = dict(
    behind=dict(touch=3, gap=1, none=1),  # cloth against the card's back / far enough back to be seen apart / open
    backing=dict(black=3, dark=2, light=1, pattern=2),  # of what is behind; with none: of the far background
    extent=dict(beyond=1, within=2),  # the cloth ends outside / inside the card's length
    face=dict(front=1, back=2),
    card=dict(cmykw=2, brown=2, even=1, odd=2, small=3),  # 2x8, 2x8, 2x6 or 2x4, 2x7 or 2x5, 2x3, 2x2 or 1x2
    size=dict(far=3, middle=2, near=1),  # 4 to 7, 7 to 10, 10 to 16 decoded px per mm
    elevation=dict(low=1, usual=2, upper=2),  # camera height: about 10, 20 to 28, 28 to 35 degrees
    azimuth=dict(straight=1, side=1, oblique=2),  # under 15, 15 to 35, 35 to 55 degrees
    ground=dict(paper=1, dark=3, wood=1, pattern=2),  # under and in front of the foot
    lens=dict(main=1, close=1, tele=1),  # 26 mm, 24 mm (also a cropped wide lens), 50 mm
    # as drawn / a lamp where the face mirrors it into the camera / a low lamp behind, mirrored by the top face
    lamp=dict(drawn=1, glare=2, behind=2),
    cover=dict(none=1, shadow=1, end=3, middle=2),  # shadow edge / something over an end / over the middle
)
RANGES = dict(
    size=dict(far=(4, 7), middle=(7, 10), near=(10, 16)),
    # the fitted poses of the ten development photos: 22 to 35. Two scenes in three are there (the levels of the
    # covering array come up about equally often); the third keeps the low camera, where the fault passes the
    # tolerance (assumption: 8 to 12)
    elevation=dict(low=(8, 12), usual=(20, 28), upper=(28, 35)),
    azimuth=dict(straight=(0, 15), side=(15, 35), oblique=(35, 55)),
    lens=dict(main=(0.70, 0.81), close=(0.64, 0.70), tele=(1.3, 1.5)),  # focal length over the picture's long side
)
# Shares of an ordinary photo, for the locked set's independent draws: the app's advice ("dark cloth behind, white paper
# beside, straight on, card fills the frame") and how people follow it. Judgement, except the share of backs and sizes
# (photos 0110 to 0125).
ORDINARY = dict(
    behind=dict(touch=6, gap=3, none=1),
    backing=dict(black=6, dark=2, light=1, pattern=1),
    extent=dict(beyond=6, within=4),
    face=dict(front=8, back=2),
    card=dict(cmykw=7, brown=7, even=2, odd=2, small=2),
    size=dict(far=2, middle=4, near=4),
    elevation=dict(low=2, usual=5, upper=3),
    azimuth=dict(straight=7, side=3),
    ground=dict(paper=6, dark=1, wood=2, pattern=1),
    lens=dict(main=5, close=4, tele=1),
    cover=dict(none=8, shadow=2),
    lamp=dict(drawn=8, glare=1, behind=1),
)
_BASE = dict(
    behind="touch",
    backing="black",
    extent="beyond",
    face="front",
    card="brown",
    size="middle",
    elevation="usual",
    azimuth="straight",
    ground="paper",
    lens="main",
    lamp="drawn",
    cover="none",
)
# The faults seen in real photos (0110, 0112, 0114, 0121, 0124, 0125), each beside the change that should lift it. They
# share one set of numbers and one seed: they show whether renders fail as reality does, before the rest is trusted.
FAULTS = [
    {},
    dict(behind="gap"),
    dict(face="back"),
    dict(size="far"),
    dict(size="far", behind="gap"),
    dict(card="cmykw", elevation="upper"),
]
NO_CARD = [  # scenes where any acceptance is wrong, the likeliest to be taken for a card first
    "stripes-dark-cloth",
    "two-cards",
    "card-lying",
    "swatch-print",
    "barcode-ruler",
    "card-end-hidden",
    "keyboard",
    "striped-cloth",
    "card-half-hidden",
    "foot-up",
    "checker-tiles",
    "empty-cloth-paper",
]
# (columns, rows) of each card level
WIDTHS = dict(
    cmykw=[(8, 2)],
    brown=[(8, 2)],
    even=[(6, 2), (4, 2)],
    odd=[(7, 2), (5, 2)],
    small=[(3, 2), (2, 2), (2, 1)],
)


def seed(salt, *what):
    return int.from_bytes(
        hashlib.sha256("/".join([salt, *map(str, what)]).encode()).digest()[:8], "big"
    )


def allowed(c):
    if c["behind"] == "none" and c["extent"] == "within":
        return False  # nothing to end
    # the face is then lit at a grazing angle only: not readable by eye either
    return not (
        c["elevation"] == "low" and c["cover"] == "shadow" and c["azimuth"] == "oblique"
    )


def choose(table, rng):
    return {
        f: str(rng.choice(list(v), p=np.array(list(v.values())) / sum(v.values())))
        for f, v in table.items()
    }


def pairs(c):
    return set(itertools.combinations(sorted(c.items()), 2))


def covering(n, rng):
    """n scenes, most risk first. Weight of a pair: the product of its levels' weights."""
    left = {}
    for a, b in itertools.combinations(CARD, 2):
        for i, j in itertools.product(CARD[a], CARD[b]):
            if (a, b) == ("behind", "extent") and (i, j) == ("none", "within"):
                continue
            left[tuple(sorted([(a, i), (b, j)]))] = CARD[a][i] * CARD[b][j]
    out = []
    while len(out) < n:
        candidates = [c for c in (choose(CARD, rng) for _ in range(POOL)) if allowed(c)]
        best = max(candidates, key=lambda c: sum(left.get(p, 0) for p in pairs(c)))
        for p in pairs(best):
            left.pop(p, None)
        out.append(best)
    return out


def independent(n, rng):
    """n independent ordinary scenes: only such draws allow an exact interval for a rate."""
    out = []
    while len(out) < n:
        c = choose(ORDINARY, rng)
        if allowed(c):
            out.append(c)
    return out


def fill(c, u, k, salt):
    """The numbers of one scene from its point u of the unit cube."""
    at = lambda lo_hi, x: float(lo_hi[0] + (lo_hi[1] - lo_hi[0]) * x)
    log = lambda lo, hi, x: float(lo * (hi / lo) ** x)
    widths = WIDTHS[c["card"]]
    cols, rows = widths[k % len(widths)]
    wide = 13 * cols + 3 + 3 * (cols // 2) + (3 if cols % 2 else 0)
    lo, hi = RANGES["size"][c["size"]]
    # the whole card stays in the picture, and is wide enough for the finder to search it (0.15 of the picture, check.py)
    # also when seen 55 degrees from the side: a narrow card is held closer
    lo = max(lo, 0.27 * 2016 / wide)
    hi = max(min(hi, 0.93 * 2016 / wide), lo * 1.25)
    side = 1 if seed(salt, "side", k) % 2 else -1
    elevation = round(at(RANGES["elevation"][c["elevation"]], u[1]), 1)
    # A gap the camera can see: from `elevation` up, the eye passes the card's top edge and reaches the table this far
    # behind it (the card's height and 1.5 of its foot over the tangent). Cloth nearer than that looks like touching.
    # Drawn up to twice that (assumption).
    sight = (10 * rows + 1.5) / np.tan(np.radians(elevation))
    return dict(
        cols=cols,
        rows=rows,
        px_per_mm=round(at((min(lo, hi * 0.8), hi), u[0]), 2),
        focal=round(at(RANGES["lens"][c["lens"]], u[3]), 3),
        elevation=elevation,
        azimuth=round(at(RANGES["azimuth"][c["azimuth"]], u[2]) * side, 1),
        roll=round(at((-12, 12), u[4]), 1),
        place=[round(at((-1, 1), u[5]), 2), round(at((-1, 1), u[6]), 2)],
        gap=0.0
        if c["behind"] == "touch"
        else round(log(sight, 2 * sight, u[7]) + 0.1, 1)
        if c["behind"] == "gap"
        else None,
        cloth_height=round(at((25, 120), u[8]), 0),
        alpha=round(at((0.1, 0.4), u[9]), 2),
        focus_error=round(at((-0.04, 0.04), u[10]), 3),
        window=dict(
            azimuth=round(at((-80, 80), u[11]), 0),
            elevation=round(at((10, 60), u[12]), 0),
        ),
    )


def build(part="dev", freeze=None):
    """The scene list. The locked part needs the hash of the commit that freezes the finder."""
    if part == "dev":
        salt = DEV_SALT
    elif part == "locked" and freeze and re.fullmatch("[0-9a-f]{40}", freeze):
        salt = freeze
    else:
        raise ValueError(
            "the locked part needs the full hash of the finder's freeze commit"
        )
    rng = np.random.default_rng(seed(salt, part, "cover"))
    combos = covering(CARDS_DEV if part == "dev" else CARDS_LOCKED, rng)
    lead = (
        [_BASE | f for f in FAULTS]
        if part == "dev"
        else independent(ORDINARY_LOCKED, rng)
    )
    points = qmc.Sobol(
        17, scramble=True, seed=seed(salt, part, "sobol") % 2**32
    ).random_base2(7)
    if part == "locked":  # independent numbers too
        points[: len(lead)] = rng.random((len(lead), 17))
    else:  # the faults share one set of numbers: each differs from the first in the named levels only
        points[: len(lead)] = points[0]

    def item(k, kind, number):
        return dict(
            scene=f"{part}-{kind}{k:03d}",
            samples=SAMPLES,
            background=BACKGROUND,
            seed=seed(salt, part, kind, number) % 2**31,
        )

    def card(k, c, kind):
        number = 0 if kind == "fault" else k
        return item(k, kind, number) | dict(
            levels=c, draw=fill(c, points[k], number, salt)
        )

    first = [
        card(k, c, "fault" if part == "dev" else "ordinary") for k, c in enumerate(lead)
    ]
    hard = [card(k + len(first), c, "hard") for k, c in enumerate(combos)]
    # a stream and points of their own, after those of the card scenes
    others = np.random.default_rng(seed(salt, part, "none"))
    used = len(first) + len(hard)
    none = []
    for k in range(NONE[part]):
        c = independent(1, others)[0] | dict(card="cmykw", cover="none")
        drawn = fill(c, points[used + k], k, salt)
        what = dict(what=NO_CARD[k % len(NO_CARD)], levels=c, draw=drawn)
        none.append(item(k, "none", k) | what)
    # dev: the faults, then two hard scenes to one without a card; locked: the three kinds in step
    out = first if part == "dev" else []
    lists = (
        [(hard, 2), (none, 1)] if part == "dev" else [(first, 2), (hard, 1), (none, 1)]
    )
    while any(x for x, _ in lists):
        for x, take in lists:
            out += x[:take]
            del x[:take]
    if part == "dev":
        # ordinary scenes, drawn by the locked ones' rule (independent levels and numbers) from the development salt; a
        # stream of their own and at the end, so that the scenes before them stay as they are
        own = np.random.default_rng(seed(salt, part, "ordinary"))
        levels = independent(ORDINARY_DEV, own)
        for k, (c, u) in enumerate(zip(levels, own.random((ORDINARY_DEV, 17)))):
            drawn = fill(c, u, k, salt)
            out.append(item(k, "ordinary", k) | dict(levels=c, draw=drawn))
    return dict(salt=salt, part=part, scenes=out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--part", choices=["dev", "locked"], default="dev")
    ap.add_argument(
        "--freeze", help="the finder's freeze commit; required for the locked part"
    )
    ap.add_argument(
        "--range",
        help="FIRST-LAST positions: print those scenes' names, as a JSON array",
    )
    a = ap.parse_args()
    made = build(a.part, a.freeze)
    with open(a.out, "w") as f:
        json.dump(made, f, indent=1)
    if not a.range:
        print(len(made["scenes"]), "scenes")
        return
    first, last = (int(x) for x in a.range.split("-"))
    chosen = [x["scene"] for x in made["scenes"][first : last + 1]]
    print(json.dumps(chosen))


if __name__ == "__main__":
    main()
