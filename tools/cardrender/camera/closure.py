#!/usr/bin/env python3
"""Line A0 (the closure value is noshade's): known flat colours through the chain with noise and glare off, to be read back by the app's decoder
(app/sims/camera_closure.sim.ts). Writes OUT/full.dng (every effect) and OUT/noshade.dng (without the colour shading
left after the tag, effect 8, which no decoder can undo) with the value each patch must read in expected.json.

python closure.py OUT"""

import json
import os
import sys
import time

import numpy as np

import chain
import colour
import dng
import optics
import params as p
import testscene

COLUMNS, ROWS = 6, 4
PW, PH = p.WIDTH // COLUMNS, p.HEIGHT // ROWS
MARGIN = 64
# linear sRGB of the patches: black to near white, greys and saturated hues
LEVELS = [
    (0.01, 0.01, 0.01),
    (0.03, 0.03, 0.03),
    (0.2, 0.2, 0.2),
    (0.9, 0.9, 0.9),
    (0.6, 0.05, 0.05),
    (0.05, 0.5, 0.05),
    (0.05, 0.05, 0.6),
    (0.05, 0.4, 0.5),
    (0.5, 0.05, 0.4),
    (0.7, 0.6, 0.02),
    (0.5, 0.5, 0.5),
    (0.1, 0.1, 0.1),
]


def colour_at(x, y):
    i = np.clip((x // PW).astype(int), 0, COLUMNS - 1) + COLUMNS * np.clip(
        (y // PH).astype(int), 0, ROWS - 1
    )
    return np.array(LEVELS, "f4")[i % len(LEVELS)]


def expected(shaded):
    """Per patch: the rectangle read and the mean value there."""
    tags = testscene.TAGS
    frame = optics.Frame(tags)
    mat = colour.camera_to_srgb(tags)
    inv = np.linalg.inv(mat)
    out = []
    for row in range(ROWS):
        for col in range(COLUMNS):
            box = [
                col * PW + MARGIN,
                row * PH + MARGIN,
                (col + 1) * PW - MARGIN,
                (row + 1) * PH - MARGIN,
            ]
            rgb = colour_at(np.array(col * PW + 1.0), np.array(row * PH + 1.0)).astype(
                float
            )
            value = rgb
            if shaded:
                y, x = np.mgrid[box[1] : box[3] : 4, box[0] : box[2] : 4] + 1.0
                gain = np.array(
                    [
                        np.exp(p.SHADE[c] * frame.radius(x, y) ** 2).mean()
                        for c in range(3)
                    ]
                )
                value = mat @ (gain * (inv @ rgb))
            out.append({"box": box, "rgb": [float(v) for v in value]})
    return out


def main(folder):
    os.makedirs(folder, exist_ok=True)
    # the fine region crosses patch borders and the frame's centre; the rest comes from the coarse frame
    scene = testscene.scene(colour_at, (900, 500, 2200, 1100))
    result = {}
    for label, shade in (("full", p.SHADE), ("noshade", (0.0, 0.0, 0.0))):
        start = time.time()
        kept, p.SHADE = p.SHADE, shade
        raw, _ = chain.run(scene, testscene.TAGS, noise=False)
        dng.write(os.path.join(folder, f"{label}.dng"), raw, testscene.TAGS)
        result[label] = expected(shade != (0.0, 0.0, 0.0))
        p.SHADE = kept
        print(f"{label}: {time.time() - start:.1f} s")
    with open(os.path.join(folder, "expected.json"), "w") as f:
        json.dump(result, f)


if __name__ == "__main__":
    main(sys.argv[1])
