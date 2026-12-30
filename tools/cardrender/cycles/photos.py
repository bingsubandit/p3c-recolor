#!/usr/bin/env python3
"""Step 2: do readings move between made-up photos as they do between real ones? (STEPS.md)

python photos.py render SCENE.json OUT --view I --alpha A      one picture per lamp of view I (0..4)
python photos.py read DIR...                                   each DIR of `render`

Everything a photo is drawn from is fixed here, from stated ranges and seeds, before any picture was seen."""

import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (HERE, os.path.join(HERE, "..", "render"), os.path.join(HERE, "..")):
    sys.path.insert(0, folder)

import compare  # noqa: E402
import lightfit  # noqa: E402
import reader  # noqa: E402

TARGET = np.array([59.5, 0.0, 10.0])  # the middle of the card's face, mm
# views: azimuth and elevation in degrees from the face's normal, and the share of the picture's width the card fills
VIEW_RANGES = dict(azimuth=(-35.0, 35.0), elevation=(5.0, 45.0), share=(0.6, 0.85))
# the two small lamps, in front of the card: side (mm, square), distance (mm), azimuth and elevation (degrees)
LAMP_RANGES = dict(
    side=(50.0, 300.0),
    distance=(500.0, 2000.0),
    azimuth=(-70.0, 70.0),
    elevation=(20.0, 70.0),
)
# a photo's lighting: the room's 48 lamps at 1; with probability WINDOW a window (1 to 3 neighbouring room lamps,
# WINDOW_TIMES as bright); each small lamp with probability ON, giving the face LAMP_SHARE times the room's light
# (uniform in the logarithm)
WINDOW, WINDOW_TIMES, ON, LAMP_SHARE = 0.5, (5.0, 40.0), 0.5, (0.3, 10.0)
SEED_VIEWS, SEED_LAMPS, SEED_PHOTOS = 2, 3, 4
SETS, IN_A_SET = 400, 5  # as the real cards: 5 photos, each against the other 4


def direction(azimuth, elevation):
    a, e = np.radians(azimuth), np.radians(elevation)
    return np.array([np.sin(a) * np.cos(e), -np.cos(a) * np.cos(e), np.sin(e)])


def draw(rng, ranges):
    return {k: float(rng.uniform(*v)) for k, v in ranges.items()}


def views():
    """View 0 is the fitted pose of the photo the scene comes from (None); 1 to 4 are drawn."""
    rng = np.random.default_rng(SEED_VIEWS)
    return [None] + [draw(rng, VIEW_RANGES) for _ in range(4)]


def small_lamps():
    rng = np.random.default_rng(SEED_LAMPS)
    out = []
    for _ in range(2):
        d = draw(rng, LAMP_RANGES)
        ahead = direction(d["azimuth"], d["elevation"])
        centre = TARGET + d["distance"] * ahead
        a = np.cross([0, 0, 1], ahead)
        a *= d["side"] / 2 / np.linalg.norm(a)
        # a x b into the room, as the room's lamps
        b = np.cross(-ahead, a)
        b *= d["side"] / 2 / np.linalg.norm(b)
        out.append(dict(d, centre=centre, a=a, b=b))
    return out


def scene_of(spec, view):
    """The scene seen from `view`, lit by the room's lamps and the two small ones."""
    import make_scene

    spec = dict(spec)
    if view is not None:
        cam = dict(spec["camera"])
        away = cam["width"] * view["share"]
        distance = 119.0 * cam["f"] / away
        eye = TARGET + distance * direction(view["azimuth"], view["elevation"])
        ahead = (TARGET - eye) / distance
        right = np.cross(ahead, [0, 0, 1])
        right /= np.linalg.norm(right)
        down = np.cross(ahead, right)
        cam.update(
            eye=eye.tolist(),
            rows=np.stack([right, down, ahead]).tolist(),
            focus=float(distance),
        )
        spec["camera"] = cam
        spec["sheets"] = spec["sheets"][:-1] + [make_scene.phone(cam)]
    extra = [
        dict(
            centre=q["centre"].tolist(),
            a=q["a"].tolist(),
            b=q["b"].tolist(),
            radiance=[1, 1, 1],
        )
        for q in small_lamps()
    ]
    spec["lights"] = spec["lights"] + extra
    return spec


def on_face(lamps):
    """Light on the middle of the face per unit radiance of each of the 50 lamps."""
    shapes = [
        {k: np.array(q[k], float) for k in ("centre", "a", "b")} for q in lamps[:48]
    ] + small_lamps()
    return lightfit.transfer(TARGET[None], shapes, [], (0, -1, 0), 1.0)[0]


def render_radiance(lamps):
    """Each small lamp is rendered as bright on the face as the whole room, the room's lamps at 1."""
    light = on_face(lamps)
    return np.r_[np.ones(48), light[:48].sum() / light[48:]]


def weights(spec, rng):
    """One lighting: the brightness of each of the 50 lamps."""
    lamps = spec["lights"]
    centres = np.array([q["centre"] for q in lamps[:48]])
    out = np.zeros(50)
    out[:48] = 1
    if rng.random() < WINDOW:
        i = rng.integers(16, 48)  # a wall lamp
        near = np.argsort(((centres - centres[i]) ** 2).sum(1))[: rng.integers(1, 4)]
        out[near] *= rng.uniform(*WINDOW_TIMES)
    light = on_face(lamps)
    room = light[:48].sum()
    for j in (48, 49):
        if rng.random() < ON:
            share = np.exp(rng.uniform(*np.log(LAMP_SHARE)))
            out[j] = share * room / light[j]
    return out


def moved_in_a_set(one, two=None):
    """dE00 of each photo of a set (photos, cells, 3) against the mean of the others. With `two`, the same photos from
    independent samples: the squared distance with the render's noise taken out, as the inner product of the two
    differences in the metric of dE00 at the set's mean (it can come out below zero)."""
    out = []
    for i in range(len(one)):
        d1 = one[i] - np.delete(one, i, 0).mean(0)
        if two is None:
            out.append(compare.de00(one[i], np.delete(one, i, 0).mean(0)))
            continue
        d2 = two[i] - np.delete(two, i, 0).mean(0)
        at = (one.mean(0) + two.mean(0)) / 2
        out.append(
            (
                compare.de00(at, at + (d1 + d2)) ** 2
                - compare.de00(at, at + (d1 - d2)) ** 2
            )
            / 4
        )
    return np.array(out)


def spread_of(squares):
    """The distance of the median squared distance, signed."""
    m = float(np.median(squares))
    return float(np.sign(m) * np.sqrt(abs(m)))


def black_cells():
    import card

    return np.array([card.BLACK_SLOT in c["slots"] for c in card.layout()["cells"]])


def read(folders):
    """For each roughness: the median dE00 of one photo against the mean of the others of its set, cells with and
    without black."""
    by_alpha = {}
    for folder in folders:
        with open(os.path.join(folder, "facts.json")) as f:
            facts = json.load(f)
        halves = []
        for name in ("frame.npy", "frame2.npy"):
            stack = np.load(os.path.join(folder, name))
            each = [
                reader.parts(image, facts["camera"], facts["step"]) for image in stack
            ]
            halves.append([np.stack([p[i] for p in each]) for i in range(3)])
        parts = halves
        by_alpha.setdefault(facts["alpha"], {})[facts["view"]] = (parts, facts)
    black = black_cells()
    for alpha, seen in sorted(by_alpha.items()):
        assert sorted(seen) == list(range(5)), (alpha, sorted(seen))
        spec = seen[0][1]["scene"]
        rng = np.random.default_rng(SEED_PHOTOS)
        moved, noise, squares = [], [], []
        for _ in range(SETS):
            photos, first, second = [], [], []
            for _ in range(IN_A_SET):
                halves = seen[int(rng.integers(5))][0]
                w = weights(spec, rng)
                lit = [
                    [np.einsum("l...c,l->...c", p, w) for p in half] for half in halves
                ]
                one, two = (reader.readings(*half) for half in lit)
                # half the difference of two renders of one photo is the noise left in their mean
                noise.append(compare.de00(one, two) / 2)
                photos.append(reader.readings(*[(x + y) / 2 for x, y in zip(*lit)]))
                first.append(one)
                second.append(two)
            moved.extend(moved_in_a_set(np.array(photos)))
            squares.extend(moved_in_a_set(np.array(first), np.array(second)))
        moved, noise = np.array(moved), np.array(noise)
        print(
            f"alpha {alpha}: render noise, cells with black {np.median(noise[:, black]):.2f},"
            f" without {np.median(noise[:, ~black]):.2f}"
        )
        print(
            f"alpha {alpha}: cells with black {np.median(moved[:, black]):.2f}, without {np.median(moved[:, ~black]):.2f},"
            f" all {np.median(moved):.2f}"
        )
        print("   per cell", np.median(moved, 0).round(2).tolist())
        squares = np.array(squares)
        print(
            f"   noise taken out: with black {spread_of(squares[:, black]):.2f}, without {spread_of(squares[:, ~black]):.2f},"
            f" all {spread_of(squares):.2f}"
        )


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="what", required=True)
    r = sub.add_parser("render")
    r.add_argument("scene")
    r.add_argument("out")
    r.add_argument("--view", type=int, required=True)
    r.add_argument("--alpha", type=float, required=True)
    r.add_argument("--frame-samples", type=int, default=192)
    r.add_argument("--light-tree", action="store_true")
    r.add_argument("--guiding", action="store_true")
    r.add_argument("--seed", type=int, default=2, help="the first of the two renders")
    sub.add_parser("read").add_argument("dirs", nargs="+")
    a = ap.parse_args()
    if a.what == "read":
        read(a.dirs)
        return
    import basis

    with open(a.scene) as f:
        spec = scene_of(json.load(f), views()[a.view])
    lights = [dict(q) for q in spec["lights"]]
    basis.run(
        spec,
        a.out,
        a.alpha,
        samples=0,
        frame_samples=a.frame_samples,
        unit=render_radiance(spec["lights"]),
        halves=True,
        tree=a.light_tree,
        guiding=a.guiding,
        seed=a.seed,
    )
    path = os.path.join(a.out, "facts.json")
    with open(path) as f:
        facts = json.load(f)
    facts.update(view=a.view, scene=dict(lights=lights))
    with open(path, "w") as f:
        json.dump(facts, f)


if __name__ == "__main__":
    main()
