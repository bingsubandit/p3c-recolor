#!/usr/bin/env python3
"""A render of cycles/scene.py as the camera chain's SCENE folder (../camera/README.md).

python to_chain.py RENDER_DIR [PART_DIR...] TAGS.json OUT_DIR

The scene files hold the camera of the photo as the app shows it; the chain wants the sensor's own orientation, so a
turned photo (EXIF 6 or 8, 3) is turned back. A decoded pixel is 2 sensor pixels."""

import argparse
import json
import os

import sys

import numpy as np
from scipy.ndimage import uniform_filter

sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../camera")
)

import colour  # noqa: E402
import params as p  # noqa: E402
import sensor  # noqa: E402

# quarter turns (np.rot90, anticlockwise) from the shown picture back to the sensor, by EXIF orientation
TURNS = {1: 0, 3: 2, 6: 1, 8: 3}


def turned_region(x, y, w, h, width, height, turns):
    """A box of a width x height picture after np.rot90(picture, turns)."""
    for _ in range(turns):
        x, y, w, h, width, height = y, width - x - w, h, w, height, width
    return x, y, w, h


# sensor px: the box over which the noise ratio is estimated, one difference per pixel being all there is
NOISE_BOX = 25


def noise_ratio(full, half, samples, half_samples, tags):
    """The render's variance per sensor pixel over the sensor's photon and read variance, per camera colour, from the
    render and the mean of its first `half_samples`: their difference has the variance of the render's times
    samples / half_samples - 1. A map (rows, columns, 3), averaged over NOISE_BOX."""
    s = 4  # samples per sensor px along an axis
    to_codes = np.linalg.inv(colour.camera_to_srgb(tags)).T.astype("f4") * p.SPAN
    h, w = full.shape[0] // s, full.shape[1] // s

    def per_pixel(a):
        a = a[: s * h, : s * w] @ to_codes
        return a.reshape(h, s, w, s, 3).mean((1, 3))

    mean = per_pixel(full)
    var = (per_pixel(half) - mean) ** 2 / (samples / half_samples - 1)
    b, read = sensor.noise_terms(tags["ISO"])
    sensors = b * np.maximum(mean, 0) + read**2
    return uniform_filter(var / sensors, (NOISE_BOX, NOISE_BOX, 1)).astype("f4")


def load(render_dirs):
    """(facts, region, frame, mean of half the samples or None, its samples) of one render, or of several parts of one
    scene with their own seeds (scene.py --first); an even number of parts gives the half."""
    facts = []
    for d in render_dirs:
        with open(os.path.join(d, "facts.json")) as f:
            facts.append(json.load(f))
    array = lambda name: [np.load(os.path.join(d, name)) for d in render_dirs]
    weight = [f["samples_per_pixel"] if len(facts) > 1 else 1 for f in facts]
    mean = lambda arrays, w: np.average(arrays, axis=0, weights=w).astype("f4")
    fine = array("linear.npy")
    one, n = dict(facts[0]), len(facts)
    half = half_samples = None
    if n > 1:
        keys = [(f["alpha"], f["camera"], f["region_decoded"]) for f in facts]
        assert all(k == keys[0] for k in keys), "parts of different renders"
        seeds = [s for f in facts for s in f["seeds"]]
        assert len(set(seeds)) == len(seeds), "parts with the same seeds"
        one["samples_per_pixel"] = sum(weight)
        if n % 2 == 0:
            half, half_samples = (
                mean(fine[: n // 2], weight[: n // 2]),
                sum(weight[: n // 2]),
            )
    elif os.path.exists(os.path.join(render_dirs[0], "half.npy")):
        half = np.load(os.path.join(render_dirs[0], "half.npy"))
        half_samples = one["half_samples"]
    return one, mean(fine, weight), mean(array("frame.npy"), weight), half, half_samples


def convert(render_dirs, tags, out):
    facts, fine, frame, half, half_samples = load(render_dirs)
    cam, scale = facts["camera"], facts["scale"]
    orientation = tags.get("Orientation", 1)
    turns = TURNS[orientation]
    box = [2 * round(v * scale) / scale for v in facts["region_decoded"]]
    x, y, w, h = turned_region(*box, 2 * cam["width"], 2 * cam["height"], turns)
    os.makedirs(out, exist_ok=True)
    for name, array in (("region", fine), ("frame", frame)):
        turned = np.rot90(array, turns)
        np.save(os.path.join(out, f"{name}.npy"), np.ascontiguousarray(turned, "f4"))
    sensor = (2 * cam["width"], 2 * cam["height"])
    scene = dict(
        width=sensor[turns % 2],
        height=sensor[1 - turns % 2],
        samples_per_px=scale // 2,
        region=dict(x0=int(x), y0=int(y), w=int(w), h=int(h)),
        border=8,
        lights=[dict(region="region.npy", frame="frame.npy", scale=[1, 1, 1])],
    )
    if half is not None:
        ratio = noise_ratio(
            np.load(os.path.join(out, "region.npy")),
            np.rot90(half, turns),
            facts["samples_per_pixel"],
            half_samples,
            tags,
        )
        over = (ratio > 1).mean((0, 1))
        # the render's noise may be up to the sensor's own; where an estimate is above, nothing is added
        if ratio.mean((0, 1)).max() > 1 or over.max() > 0.05:
            raise ValueError(f"render noise above the sensor's, more samples: {over}")
        np.save(os.path.join(out, "noise.npy"), np.minimum(ratio, 1))
        scene["render_noise"] = "noise.npy"
        print(
            "render noise over sensor noise, mean and share above 1:",
            ratio.mean((0, 1)).round(3).tolist(),
            over.round(4).tolist(),
        )
    with open(os.path.join(out, "scene.json"), "w") as f:
        json.dump(scene, f, indent=1)
    return scene


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("render", nargs="+")
    ap.add_argument("tags")
    ap.add_argument("out")
    a = ap.parse_args()
    with open(a.tags) as f:
        tags = json.load(f)
    print(convert(a.render, tags, a.out))


if __name__ == "__main__":
    main()
