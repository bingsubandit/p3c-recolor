#!/usr/bin/env python3
"""Ridge and line contrast of a rendered photo against the real one, on the same patches of the same faces. Numbers
only; the decoded photos stay local.

python ridges.py SCENE.json PREFIX...     each PREFIX.f32 (linear sRGB) with PREFIX.json {w, h}, on the camera's grid

A patch is a parallelogram on a face of the object. Its picture is averaged along the lines and the profile across them
is fitted with a quadratic (the shading) plus one period (the lines); the number is that period's amplitude over the
patch's mean. Averaging along the lines takes out the noise; `floor` is the same amplitude at periods that are not there."""

import json
import os
import sys

import numpy as np
from scipy.ndimage import map_coordinates

LAYER, LINE = (
    0.2,
    0.42 - 0.2 * (1 - np.pi / 4),
)  # mm: geometry.py's layer height and line spacing


def patch(origin, along, across, period):
    return dict(
        origin=np.array(origin, float),
        along=np.array(along, float),
        across=np.array(across, float),
        period=period,
    )


def lines(angle, z_from, origin, length, width):
    """A patch of a top face whose lines run at `angle` degrees from x."""
    a = np.radians(angle)
    return patch(
        [*origin, z_from],
        [length * np.cos(a), length * np.sin(a), 0],
        [-width * np.sin(a), width * np.cos(a), 0],
        LINE,
    )


PATCHES = {
    "card-right-end": {
        "black strip": patch([116.3, 0, 2], [2.4, 0, 0], [0, 0, 6], LAYER),
        "colour cell": patch([111.5, 0, 2], [4, 0, 0], [0, 0, 6], LAYER),
        "base top": lines(135, -0.001, (118.5, -3.3), 2.5, 2.5),
    },
    "t1-cap-magenta": {
        "cap top": lines(45, 12.6, (86.5, 107.0), 4.5, 4.5),
    },
}


def project(cam, points):
    """Scene points to the picture (pixel i covers [i, i + 1)), as make_scene.project."""
    q = (points - np.array(cam["eye"])) @ np.array(cam["rows"]).T
    return (
        cam["f"] * q[..., :2] / q[..., 2:] + np.array([cam["width"], cam["height"]]) / 2
    )


def amplitude(t, profile, period):
    """Amplitude of `period` in a profile over t (mm), fitted together with a quadratic."""
    w = 2 * np.pi * t / period
    u = (t - t.mean()) / np.ptp(t)
    basis = np.stack([np.ones_like(t), u, u**2, np.cos(w), np.sin(w)], 1)
    c = np.linalg.lstsq(basis, profile, rcond=None)[0]
    return float(np.hypot(c[3], c[4]))


def measure(image, cam, p):
    """(mean green, amplitude / mean of the period, the same at absent periods)."""
    across = np.linalg.norm(p["across"])
    s, t = np.meshgrid((np.arange(80) + 0.5) / 80, (np.arange(400) + 0.5) / 400)
    points = p["origin"] + s[..., None] * p["along"] + t[..., None] * p["across"]
    at = project(cam, points)
    values = map_coordinates(
        image[..., 1], [at[..., 1] - 0.5, at[..., 0] - 0.5], order=3
    )
    profile, t = values.mean(1), t[:, 0] * across
    mean = float(profile.mean())
    # the camera's pose is a fit: the period may be off by a few percent
    found = max(
        amplitude(t, profile, p["period"] * k) for k in np.linspace(0.95, 1.05, 21)
    )
    floor = max(amplitude(t, profile, p["period"] * k) for k in (0.7, 0.8, 1.35, 1.5))
    return mean, found / mean, floor / mean


def load(prefix):
    with open(prefix + ".json") as f:
        j = json.load(f)
    return np.fromfile(prefix + ".f32", "f4").reshape(j["h"], j["w"], 3)


def main():
    with open(sys.argv[1]) as f:
        spec = json.load(f)
    rows = {}
    for prefix in sys.argv[2:]:
        image = load(prefix)
        rows[os.path.basename(prefix)] = {
            name: measure(image, spec["camera"], p)
            for name, p in PATCHES[spec["name"]].items()
        }
    for name in PATCHES[spec["name"]]:
        print(f"{spec['name']}, {name}: mean green, amplitude of the lines, floor")
        for prefix, r in rows.items():
            mean, found, floor = r[name]
            print(
                f"   {prefix:24s} {mean:.4f} {100 * found:6.2f} % {100 * floor:6.2f} %"
            )


if __name__ == "__main__":
    main()
