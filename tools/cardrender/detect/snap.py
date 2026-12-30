#!/usr/bin/env python3
"""Made-up photos for card DETECTION from the light-group renders of views.py: a drawn lighting, exposure and white
balance by arithmetic, then the camera chain (../camera) with its spread, sensor noise, hand movement and glare. The
ranges are those of ../cycles/STEPS.md, "Detection scenes". Never read these for colour.

python snap.py OUT TAGS_DIR VIEW... [--each N] [--seed N]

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
import denoise  # noqa: E402
import dng  # noqa: E402
import draw  # noqa: E402
import params as p  # noqa: E402
import stage  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")
# white of the card as a share of the sensor's white, and its raw balance
WHITE_LEVEL, RG, BG = (0.04, 1.2), (0.79, 1.12), (0.84, 1.34)
ROOM, TINT, WINDOW_ON = (0.3, 3.0), 0.05, 0.5
MOVEMENT = dict(ordinary=(0.3, 1.5), hard=(0.5, 4.0))  # sensor px
GLARE = (None, 96, 384, "veil")
COARSE, BORDER = 8, 8


def log_uniform(rng, lo, hi):
    return float(np.exp(rng.uniform(np.log(lo), np.log(hi))))


def lighting(rng, stratum):
    """{group: RGB weight} of the light-group pictures."""
    r = draw.STRATA[stratum]
    out = {"world": log_uniform(rng, *ROOM)}
    out["window"] = log_uniform(rng, *ROOM) if rng.random() < WINDOW_ON else 0.0
    for g in ("lamp0", "lamp1"):
        w = log_uniform(rng, *r["lamp_share"])
        out[g] = w if rng.random() < r["lamp_on"] else 0.0
    for g, w in out.items():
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


# a kept (raw) render is denoised here, with: the render's own guides or the opaque pass's (new), OIDN told the guides
# are noise-free (clean), and the lit sum denoised instead of each light group (sum)
VARIANTS = {
    "raw": None,
    "old": dict(new=False, clean=False, total=False),
    "old-sum": dict(new=False, clean=False, total=True),
    "new": dict(new=True, clean=False, total=False),
    "new-clean": dict(new=True, clean=True, total=False),
    "new-clean-sum": dict(new=True, clean=True, total=True),
}


def denoiser_of(folder, name):
    """(one picture -> denoised, whether it is the lit sum that gets denoised) of a variant; None for raw."""
    v = VARIANTS[name]
    if v is None:
        return None
    stored = np.load(os.path.join(folder, "guides.npz"))
    keys = ("albedo", "normal") if v["new"] else ("albedo_shell", "normal_shell")
    albedo, normal = (stored[k].astype("f4") for k in keys)
    engine = denoise.Denoiser()
    return (lambda a: engine(a, albedo, normal, v["clean"])), v["total"]


def make(groups, facts, tags, rng, seed, noise=True, denoised=None):
    stratum = facts["draw"]["stratum"]
    weights = lighting(rng, stratum)
    light = sum(groups[g] * weights[g].astype("f4") for g in stage.GROUPS)
    if denoised:
        light = denoised(light)
    if facts["scale"] == 1:
        light = doubled(light)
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
    if rng.random() < 0.5:
        movement = (float(rng.uniform(*MOVEMENT[stratum])), float(rng.uniform(0, 180)))
    glare = GLARE[rng.integers(len(GLARE))]
    # the chain's spread is an upper limit fitted to print edges (camera/params.py); the real one lies down to its least
    scene["spread_scale"] = log_uniform(
        rng, p.SPREAD_SIGMA_MIN / min(p.SPREAD_SIGMA), 1.0
    )
    raw, _ = chain.run(
        scene, tags, glare=glare, movement=movement, noise=noise, seed=seed
    )
    drawn = dict(
        weights={g: np.round(v, 3).tolist() for g, v in weights.items()},
        white_level=level,
        white_rg=rg,
        white_bg=bg,
        iso=tags["ISO"],
        movement=movement,
        glare=glare,
        spread_scale=scene["spread_scale"],
    )
    return raw, drawn


def doubled(picture):
    """A render at half the sensor's width and height brought to its pixels by linear interpolation."""
    return zoom(picture, (2, 2, 1), order=1, mode="nearest", grid_mode=True).astype(
        "f4"
    )


def load(folders):
    """(groups, facts) of one scene's render; several renders of it (other seeds) are averaged."""
    total, facts = None, None
    for folder in folders:
        with open(os.path.join(folder, "facts.json")) as f:
            here = json.load(f)
        facts = facts or here
        if here["draw"] != facts["draw"]:
            raise ValueError(f"{folder}: a render of another scene")
        stored = np.load(os.path.join(folder, "groups.npz"))
        part = {g: stored[g].astype("f4") / len(folders) for g in stage.GROUPS}
        total = part if total is None else {g: total[g] + part[g] for g in part}
    return total, facts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("tags")
    ap.add_argument("view", nargs="+", help="a render's folder, or several joined by +")
    ap.add_argument("--each", type=int, default=1)
    ap.add_argument("--seed", type=int, default=30)
    ap.add_argument(
        "--denoise",
        choices=list(VARIANTS),
        help="for a render kept raw (views.py --keep); default none",
    )
    ap.add_argument("--no-noise", action="store_true", help="no sensor noise")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    every = []
    for path in sorted(glob.glob(os.path.join(a.tags, "*.json"))):
        with open(path) as f:
            every.append(json.load(f))
    # the sensor's noise and gain are measured from ISO 64 to 640 only
    every = [t for t in every if 64 <= t["ISO"] <= 640]
    for view in a.view:
        groups, facts = load(view.split("+"))
        scene = facts["draw"]["name"]
        summed = None
        if a.denoise and VARIANTS[a.denoise]:
            if facts["denoised"]:
                raise ValueError(f"{view}: already denoised")
            clean, total = denoiser_of(view, a.denoise)
            if total:
                summed = clean
            else:
                groups = {g: clean(v) for g, v in groups.items()}
        for i in range(a.each):
            start = time.time()
            name = f"{scene}-{i:02d}"
            rng = np.random.default_rng([a.seed, i, facts["draw"]["seed"]])
            # the sensor's orientation is the render's
            tags = dict(every[rng.integers(len(every))], Orientation=1)
            seed = int(rng.integers(2**31))
            raw, drawn = make(groups, facts, tags, rng, seed, not a.no_noise, summed)
            dng.write(os.path.join(a.out, f"{name}.detect-only.dng"), raw, tags)
            truth = dict(
                facts["truth"], drawn=drawn, use=facts["use"], source="rendered"
            )
            with open(os.path.join(a.out, f"{name}.truth.json"), "w") as f:
                json.dump(truth, f)
            print(f"{name}: {time.time() - start:.1f} s", flush=True)


if __name__ == "__main__":
    main()
