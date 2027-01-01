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
# Of the ten development photos (0110 to 0114, 0121 to 0125), decoded, in shares of full level: the card's white (0.40
# to 0.72) and its cast there (red and blue over green: 0.92 to 1.03 and 0.85 to 0.97); the ISO (100 to 200) and the
# camera's white balance (AsShotNeutral red and blue over green) from their tags.
WHITE_LEVEL, RG, BG = (0.35, 0.75), (0.92, 1.03), (0.85, 0.97)
# The exposure, as a phone meters the whole picture: its log-average luminance is brought to a key (Reinhard et al.
# 2002, "Photographic tone reproduction", eq. 1 and 2), unless that puts the 99th percentile of the brightest channel
# above a highlight limit. Both ranges are what the ten photos have (0.115 to 0.181; 0.60 to 0.72).
KEY, HIGHLIGHT = (0.115, 0.181), (0.60, 0.72)
# lights drawn for a photo whose card white falls outside WHITE_LEVEL, before the nearest is kept
TRIES = 40
# the picture is metered on every STEP-th pixel
STEP = 8
# light beyond this multiple of full level fills the sensor's well in every raw channel: nothing above it differs
FULL = 4.0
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


def inside(quad, scale=2.0, n=24):
    """Pixels (column, row) in the middle of a quad given in decoded app pixels, in a picture `scale` times that size."""
    q = (np.array(quad) + 0.5) * scale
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


def white_of(light, facts):
    """The light of the card's white strips the camera sees (the middle of them); None without one."""
    scale = light.shape[1] / stage.WIDTH
    plan = stage.card_of(facts["draw"])
    truth = facts["truth"]
    found = []
    if "white" in truth:  # listed scenes: points on the strips that are seen (check.white_strips)
        spots = [(np.array(q) + 0.5) * scale for q in truth["white"]]
        spots = [q.astype(int).T for q in spots]
    else:
        spots = [
            inside(q, scale)
            for s, q in zip(plan["strips"], truth["strips"])
            if s["kind"] == "white"
        ]
    for x, y in spots:
        keep = (x >= 0) & (y >= 0) & (x < light.shape[1]) & (y < light.shape[0])
        if keep.any():
            found.append(np.median(light[y[keep], x[keep]], 0))
    return np.median(found, 0) if found else None


def surfaces(groups):
    """Which pixels show a thing of the scene: the room seen behind it is lit by no lamp."""
    return sum(groups[g] for g in stage.GROUPS if g != "world").max(-1) > 0


def exposure(light, facts, rng, fixed=None, shown=None):
    """(gain per channel, white level or None, cast red, blue) of a photo of this light (the whole picture, at any
    size); `shown`: its pixels that show a thing (surfaces), all without. The white strips the camera sees get a drawn cast (without one, the picture's mean: grey world). Then the
    picture is metered (KEY, HIGHLIGHT); `fixed` (a twin's) gives the cast and the white level itself."""
    white = white_of(light, facts)
    seen = white is not None
    white = white if seen else light.reshape(-1, 3).mean(0)
    white = np.maximum(white, 1e-9)
    if fixed:
        (rg, bg), level = fixed["cast"], fixed["white"]
    else:
        rg, bg = float(rng.uniform(*RG)), float(rng.uniform(*BG))
    gain = np.array([rg * white[1] / white[0], 1, bg * white[1] / white[2]], "f4")
    if fixed:
        gain *= level / float((white * gain) @ LUMA)
    else:
        balanced = light * gain
        key, limit = log_uniform(rng, *KEY), float(rng.uniform(*HIGHLIGHT))
        average = float(np.exp(np.log(balanced @ LUMA + 1e-4).mean()))
        # the highlight limit holds for the things of the scene: a window or lamp of the room behind may clip
        things = balanced if shown is None else balanced[shown]
        top = float(np.percentile(things.max(-1), 99))
        gain *= min(key / average, limit / max(top, 1e-9))
        level = float((white * gain) @ LUMA) if seen else None
    return gain, level, rg, bg


def off_range(level):
    """How far a white level is outside the real photos' range; 0 inside it or without a white."""
    if level is None:
        return 0.0
    return max(WHITE_LEVEL[0] - level, level - WHITE_LEVEL[1], 0.0)


def developed(groups, facts, rng, fixed=None):
    """The light drawn for one photo and its exposure, from every STEP-th pixel of the light-group pictures: drawn again
    while the card's white is outside WHITE_LEVEL, at most TRIES times (then the nearest)."""
    # a twin's white is read as its light was fitted, on every pixel
    width = next(iter(groups.values())).shape[1]
    step = 1 if fixed else max(1, round(STEP * width / (2 * stage.WIDTH)))
    small = {g: v[::step, ::step].astype("f4") for g, v in groups.items()}
    shown = surfaces(small)
    best = None
    for k in range(1 if fixed else TRIES):
        weights = weights_of(facts, rng, fixed)
        gain, level, rg, bg = exposure(lit(small, weights), facts, rng, fixed, shown)
        made = dict(weights=weights, gain=gain, level=level, rg=rg, bg=bg, redraws=k)
        off = 0.0 if fixed else off_range(level)
        if best is None or off < best[0]:
            best = off, made
        if off == 0:
            break
    return dict(best[1], met=best[0] == 0)


def weights_of(facts, rng, fixed=None):
    if fixed:
        return {g: np.full(3, w) for g, w in fixed["weights"].items()}
    return lighting(rng, facts["draw"]["stratum"])


def make(groups, facts, tags, rng, seed, fixed=None):
    """One photo's mosaic and what was drawn for it. With `fixed` (twins.json) the light is the fitted one and there is
    no glare; movement, lens spread and noise are drawn as for any photo."""
    stratum = facts["draw"]["stratum"]
    if facts["scale"] != views.SCALE:
        raise ValueError("a render that is not at the sensor's size")
    seen = developed(groups, facts, rng, fixed)
    light = np.minimum(lit(groups, seen["weights"]) * seen["gain"], FULL)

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
        weights={g: np.round(v, 3).tolist() for g, v in seen["weights"].items()},
        white_level=seen["level"],
        white_rg=seen["rg"],
        white_bg=seen["bg"],
        light_redraws=seen["redraws"],
        white_in_range=seen["met"],
        iso=tags["ISO"],
        movement=movement,
        glare=glare,
        spread_scale=scene["spread_scale"],
    )
    return raw, drawn
