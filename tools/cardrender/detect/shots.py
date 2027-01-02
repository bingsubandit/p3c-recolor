#!/usr/bin/env python3
"""The photos of a rendered scene of scene_list.py (render.py): EACH draws of light, exposure and white balance with
the camera chain of snap.py. A twin's photos (twin.py) have its fitted light instead, and none is left out. A photo whose render noise on the card's patches is over noise.MAX_RENDER_NOISE is left
out and counted. For card DETECTION only.

python shots.py SCENE_DIR OUT

OUT gets NAME.detect-only.dng and NAME.truth.json per photo kept, and shots.json (every photo's render noise)."""

import argparse
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../camera"))

import dng  # noqa: E402
import noise  # noqa: E402
import snap  # noqa: E402
import stage  # noqa: E402
import twin  # noqa: E402

EACH = 16
# A scene is judged only with at least this many clean photos, half of EACH: render.py gives the card's region samples
# until the EACH // 2nd least noisy photo passes (more_samples), summary.py reports a scene with fewer as not judged.
CLEAN = EACH // 2
# samples are added in steps of this many (half to each half of the region)
STEP = 64
TAGS = os.path.join(HERE, "../render/scenes/card_0056.tags.json")


def tags():
    with open(TAGS) as f:
        return dict(json.load(f), Orientation=1)


def rng_of(facts, i):
    return np.random.default_rng([77, i, facts["draw"]["seed"]])


def fixed_of(facts):
    """The fitted light of a twin; None for a listed scene."""
    name = facts["scene"].get("twin")
    return twin.fitted(name) if name else None


def tags_of(facts, i):
    """The camera's tags of photo i (a stream of their own)."""
    fixed = fixed_of(facts)
    if fixed:
        red, blue = fixed["neutral"]
        return dict(tags(), ISO=fixed["iso"], AsShotNeutral=[red, 1.0, blue])
    rng = np.random.default_rng([78, i, facts["draw"]["seed"]])
    return snap.camera_tags(tags(), rng)


def render_noise(halves, picture, facts, i):
    """The render's noise in photo i of a scene, from the two halves of the card's region; `picture`: the whole
    picture's light groups, which the exposure is metered on."""
    seen = snap.developed(picture, facts, rng_of(facts, i), fixed_of(facts))
    x0, y0 = facts["box"][:2]
    a, b = (snap.lit(half, seen["weights"]) for half in halves)
    cells = [(np.array(q) + 0.5) * 2 - [x0, y0] for q in facts["truth"]["cells"]]
    return noise.render_noise(a, b, cells, seen["gain"], tags_of(facts, i))


def levels(halves, picture, facts):
    """The render's noise of each of a scene's photos."""
    return [render_noise(halves, picture, facts, i) for i in range(EACH)]


def more_samples(samples, noise_levels):
    """How many samples the card's region still needs for CLEAN photos to pass noise.MAX_RENDER_NOISE; 0 if they do.

    A pixel is the mean of independent samples of finite variance, so the noise of each photo falls as 1 / sqrt(samples)
    (the exposure, metered on the picture, does not move with it). The CLEAN-th least noisy photo, at level m after
    `samples`, reaches the limit L after samples * (m / L) ** 2; rounded up to whole STEPs. Measured on one card crop of
    dev-ordinary002 (median of the photos): 1.705, 1.181, 0.829, 0.597, 0.426 at 128 to 2048 samples, that is
    samples ** -0.500."""
    m = sorted(noise_levels)[CLEAN - 1]
    if m <= noise.MAX_RENDER_NOISE:
        return 0
    short = samples * ((m / noise.MAX_RENDER_NOISE) ** 2 - 1)
    return STEP * math.ceil(short / STEP)


def run(source, out):
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(source, "facts.json")) as f:
        facts = json.load(f)
    stored = np.load(os.path.join(source, "groups.npz"))
    groups = {g: stored[g].astype("f4") for g in stage.GROUPS}
    part = np.load(os.path.join(source, "halves.npz"))
    halves = [{g: part[f"{g}{k}"].astype("f4") for g in stage.GROUPS} for k in (0, 1)]
    made, fixed = [], fixed_of(facts)
    for i in range(twin.PHOTOS if fixed else EACH):
        t = tags_of(facts, i)
        name = f"{facts['draw']['name']}-{i:02d}"
        level = render_noise(halves, groups, facts, i)
        left_out = not fixed and level > noise.MAX_RENDER_NOISE
        made.append(dict(name=name, render_noise=round(level, 3), left_out=left_out))
        seen = snap.developed(groups, facts, rng_of(facts, i), fixed)
        made[-1].update(
            white=seen["level"], light_redraws=seen["redraws"], in_range=seen["met"]
        )
        if not left_out:
            rng = rng_of(facts, i)
            raw, drawn = snap.make(groups, facts, t, rng, 5000 + i, fixed)
            dng.write(os.path.join(out, f"{name}.detect-only.dng"), raw, t)
            with open(os.path.join(out, f"{name}.truth.json"), "w") as f:
                json.dump(
                    dict(
                        facts["truth"],
                        drawn=drawn,
                        render_noise=level,
                        use=facts["use"],
                        source="rendered",
                    ),
                    f,
                )
        print(made[-1], flush=True)
    with open(os.path.join(out, "shots.json"), "w") as f:
        json.dump(made, f, indent=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("out")
    a = ap.parse_args()
    run(a.scene, a.out)


if __name__ == "__main__":
    main()
