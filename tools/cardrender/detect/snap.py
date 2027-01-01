#!/usr/bin/env python3
"""Made-up photos for card DETECTION from the light-group renders (shots.py): a drawn lighting, exposure and white
balance by arithmetic, then the camera chain (../camera) with its spread, sensor noise, hand movement and glare. Never
read these for colour."""

import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in ("..", "../camera", "../render", "../cycles"):
    sys.path.insert(0, os.path.join(HERE, folder))

import chain  # noqa: E402
import draw  # noqa: E402
import params as p  # noqa: E402
import stage  # noqa: E402
import views  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")
# Of the ten development photos (0110 to 0114, 0121 to 0125): the card's white as a share of full level in the decoded
# picture (0.40 to 0.72) and its cast there (red and blue over green: 0.92 to 1.03 and 0.85 to 0.97); the ISO (100 to
# 200) and the camera's white balance (AsShotNeutral red and blue over green) from their tags.
WHITE_LEVEL, RG, BG = (0.35, 0.75), (0.92, 1.03), (0.85, 0.97)
ISO = (100, 200)
NEUTRALS = [
    (0.398, 0.620),
    (0.403, 0.609),
    (0.404, 0.602),
    (0.406, 0.604),
    (0.418, 0.601),
    (0.557, 0.441),
    (0.565, 0.436),
    (0.568, 0.431),
]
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


def camera_tags(tags, rng):
    """`tags` with the ISO and white balance of one photo."""
    red, blue = NEUTRALS[rng.integers(len(NEUTRALS))]
    iso = round(log_uniform(rng, *ISO))
    return dict(tags, ISO=iso, AsShotNeutral=[red, 1.0, blue], Orientation=1)


def lit(groups, weights):
    return sum(groups[g] * weights[g].astype("f4") for g in stage.GROUPS)


def exposure(light, facts, rng, fixed=None):
    """(gain per channel, white level, cast red, blue) of a photo of this light: the card's white strips come out at a
    drawn share of the sensor's white and with a drawn cast; `fixed` (a twin's) gives both."""
    plan = stage.card_of(facts["draw"])
    quads = facts["truth"].get("white") or [
        q
        for s, q in zip(plan["strips"], facts["truth"]["strips"])
        if s["kind"] == "white"
    ]
    white = []
    for quad in quads:
        x, y = inside(quad)
        keep = (x >= 0) & (y >= 0) & (x < light.shape[1]) & (y < light.shape[0])
        white.append(np.median(light[y[keep], x[keep]], 0))
    white = np.median(white, 0)
    if fixed:
        (rg, bg), level = fixed["cast"], fixed["white"]
    else:
        rg, bg = float(rng.uniform(*RG)), float(rng.uniform(*BG))
        level = float(np.exp(rng.uniform(*np.log(WHITE_LEVEL))))
    gain = np.array([rg * white[1] / white[0], 1, bg * white[1] / white[2]], "f4")
    gain *= level / float((white * gain) @ LUMA)
    return gain, level, rg, bg


def weights_of(facts, rng, fixed=None):
    if fixed:
        return {g: np.full(3, w) for g, w in fixed["weights"].items()}
    return lighting(rng, facts["draw"]["stratum"])


def make(groups, facts, tags, rng, seed, fixed=None):
    """One photo's mosaic and what was drawn for it. With `fixed` (twins.json) the light is the fitted one and there is
    no glare; movement, lens spread and noise are drawn as for any photo."""
    stratum = facts["draw"]["stratum"]
    weights = weights_of(facts, rng, fixed)
    light = lit(groups, weights)
    if facts["scale"] != views.SCALE:
        raise ValueError("a render that is not at the sensor's size")
    gain, level, rg, bg = exposure(light, facts, rng, fixed)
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
    glare = None if fixed else GLARE[rng.integers(len(GLARE))]
    # the chain's spread is an upper limit fitted to print edges (camera/params.py); the real one lies down to its least
    scene["spread_scale"] = log_uniform(
        rng, p.SPREAD_SIGMA_MIN / min(p.SPREAD_SIGMA), 1.0
    )
    raw, _ = chain.run(scene, tags, glare=glare, movement=movement, seed=seed)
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
