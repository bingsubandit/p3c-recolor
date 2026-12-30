#!/usr/bin/env python3
"""Made-up photos for card DETECTION from the light-group renders of views.py: a drawn lighting, exposure and white
balance by arithmetic, then the camera chain (../camera) with its sensor noise, hand movement and glare. The ranges are
those of ../cycles/STEPS.md, "Detection pilot". Never read these for colour.

python photos.py OUT TAGS_DIR VIEW_DIR... [--each N] [--seed N]

TAGS_DIR: camera/tags.py output of real photos (numbers only). OUT gets NAME.detect-only.dng and NAME.truth.json."""

import argparse
import glob
import json
import os
import sys
import time

import numpy as np
from scipy.ndimage import zoom

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in ("..", "../camera", "../render", "../cycles"):
    sys.path.insert(0, os.path.join(HERE, folder))

import chain  # noqa: E402
import dng  # noqa: E402
import stage  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")
WHITE_LEVEL, RG, BG = (0.08, 0.6), (0.79, 1.12), (0.84, 1.34)
ROOM, TINT, ON, WINDOW_TIMES, SHARE = (0.3, 3.0), 0.05, 0.5, (5.0, 40.0), (0.3, 10.0)
MOVEMENT, GLARE = (0.5, 2.3), (None, 96, 384, "veil")
COARSE, BORDER = 8, 8


def lighting(rng):
    """{group: RGB weight} of the light-group pictures."""
    log = lambda lo, hi: float(np.exp(rng.uniform(np.log(lo), np.log(hi))))
    out = {}
    for g in stage.GROUPS:
        if g.startswith("small"):
            w = log(*SHARE) if rng.random() < ON else 0.0
        elif g == "window":
            w = float(rng.uniform(*WINDOW_TIMES)) if rng.random() < ON else 1.0
        else:
            w = log(*ROOM)
        tint = np.exp(rng.normal(0, TINT, 3))
        tint[1] = 1
        out[g] = w * tint
    return out


def inside(quad, n=24):
    """Sensor pixels (column, row) in the middle of a quad given in decoded app pixels."""
    q = (np.array(quad) + 0.5) * 2
    t = np.linspace(0.2, 0.8, n)
    top = q[0] + t[:, None] * (q[1] - q[0])
    bottom = q[3] + t[:, None] * (q[2] - q[3])
    p = (top[None] + t[:, None, None] * (bottom - top)[None]).reshape(-1, 2)
    return p[:, 0].astype(int), p[:, 1].astype(int)


def make(groups, facts, tags, rng, seed):
    weights = lighting(rng)
    light = sum(groups[g] * weights[g].astype("f4") for g in stage.GROUPS)
    plan = stage.card()
    white = []
    for s, quad in zip(plan["strips"], facts["truth"]["strips"]):
        if s["kind"] == "white":
            x, y = inside(quad)
            white.append(np.median(light[y, x], 0))
    white = np.median(white, 0)
    rg, bg = float(rng.uniform(*RG)), float(rng.uniform(*BG))
    gain = np.array([rg * white[1] / white[0], 1, bg * white[1] / white[2]], "f4")
    level = float(np.exp(rng.uniform(*np.log(WHITE_LEVEL))))
    gain *= level / float((white * gain) @ LUMA)
    light *= gain

    h, w = light.shape[:2]
    coarse = light[: h // COARSE * COARSE, : w // COARSE * COARSE]
    coarse = coarse.reshape(h // COARSE, COARSE, w // COARSE, COARSE, 3).mean((1, 3))
    coarse = np.pad(coarse, ((BORDER, BORDER), (BORDER, BORDER), (0, 0)), "edge")
    scene = dict(
        width=w,
        height=h,
        samples_per_px=1,
        region=dict(x0=0, y0=0, w=w, h=h),
        border=BORDER,
        detection_only=True,
        fine=light,
        coarse=coarse,
    )
    movement = None
    if rng.random() < ON:
        movement = (float(rng.uniform(*MOVEMENT)), float(rng.uniform(0, 180)))
    glare = GLARE[rng.integers(len(GLARE))]
    raw, _ = chain.run(scene, tags, glare=glare, movement=movement, seed=seed)
    drawn = dict(
        weights={g: np.round(v, 3).tolist() for g, v in weights.items()},
        white_level=level,
        white_rg=rg,
        white_bg=bg,
        iso=tags["ISO"],
        movement=movement,
        glare=glare,
    )
    return raw, drawn


def shrunk(picture, k):
    """A picture averaged over k x k pixels (what a render of that size holds, with k x k times the samples) and brought
    back to the sensor's pixels by linear interpolation, which the camera chain needs."""
    h, w = picture.shape[0] // k, picture.shape[1] // k
    small = picture[: h * k, : w * k].reshape(h, k, w, k, 3).mean((1, 3))
    return zoom(small, (k, k, 1), order=1, mode="nearest", grid_mode=True).astype("f4")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("tags")
    ap.add_argument("view", nargs="+")
    ap.add_argument("--each", type=int, default=10)
    ap.add_argument("--seed", type=int, default=30)
    ap.add_argument(
        "--shrink",
        type=int,
        default=1,
        help="as if rendered at 1/K of the sensor's width and height",
    )
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    every = []
    for path in sorted(glob.glob(os.path.join(a.tags, "*.json"))):
        with open(path) as f:
            every.append(json.load(f))
    # the sensor's noise and gain are measured from ISO 64 to 640 only
    every = [t for t in every if 64 <= t["ISO"] <= 640]
    for folder in a.view:
        with open(os.path.join(folder, "facts.json")) as f:
            facts = json.load(f)
        stored = np.load(os.path.join(folder, "groups.npz"))
        groups = {g: stored[g].astype("f4") for g in stage.GROUPS}
        if facts["scale"] != 2:
            raise ValueError("the chain needs the sensor's pixels: views.py --scale 2")
        if a.shrink > 1:
            groups = {g: shrunk(v, a.shrink) for g, v in groups.items()}
        for i in range(a.each):
            start = time.time()
            name = f"{facts['view']}-{i:02d}"
            rng = np.random.default_rng([a.seed, i, *facts["view"].encode()])
            # the sensor's orientation is the render's
            tags = dict(every[rng.integers(len(every))], Orientation=1)
            raw, drawn = make(groups, facts, tags, rng, int(rng.integers(2**31)))
            dng.write(os.path.join(a.out, f"{name}.detect-only.dng"), raw, tags)
            truth = dict(facts["truth"], drawn=drawn, use=facts["use"])
            with open(os.path.join(a.out, f"{name}.truth.json"), "w") as f:
                json.dump(truth, f)
            print(f"{name}: {time.time() - start:.1f} s", flush=True)


if __name__ == "__main__":
    main()
