#!/usr/bin/env python3
"""Fit the printed-surface model to the BUILD photos (decoded with decode: PREFIX.f32 and .json); writes
texture.json (statistics only, no picture content). Run: python3 fit.py PREFIX:S:O PREFIX:S:O"""

import json
import os
import sys

import numpy as np

import real_stats
import stats
import texture

# set from draws against the build photos' statistics (the camera chain smooths what was measured after it once)
LINE_GAIN = {"cell": 4.2, "white": 2.6, "black": 3.9}
TEXTURE_GAIN = {"cell": 1.0, "white": 1.2, "black": 1.25}

if __name__ == "__main__":
    photos, ref = [], []
    for arg in sys.argv[1:]:
        prefix, s, o = arg.split(":")
        p, m = real_stats.load(prefix, (float(s), float(o)))
        photos.append(p)
        ref.append(stats.all_stats(p))
        white = np.median(
            [
                p.median(s["u0"] + 1.5, s["u1"] - 1.5, 5, 15)
                for s in stats.LAY["strips"]
                if s["kind"] == "white"
            ]
        )
        x, y = stats.project(
            p.hm, np.array([60.0, 0, 119, 60]), np.array([-12.0, 34, 34, 36])
        )
        for a, b in zip(x, y):
            a, b = int(np.clip(a, 20, p.a.shape[1] - 21)), int(
                np.clip(b, 20, p.a.shape[0] - 21)
            )
            print(
                prefix[-4:],
                "background at",
                a,
                b,
                np.round(
                    np.median(p.a[b - 20 : b + 20, a - 20 : a + 20], (0, 1)) / white, 3
                ),
                "white",
                round(float(white), 3),
            )
    model = dict(
        texture=texture.measure(photos),
        line={
            k: float(np.mean([r["line_" + k] for r in ref])) / 100
            for k in ("cell", "white", "black")
        },
        # what the camera chain takes off a 0.2 mm ripple: set from draws against the build photos (README.md)
        line_gain=LINE_GAIN,
    )
    with open(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "texture.json"), "w"
    ) as f:
        json.dump(model, f, separators=(",", ":"), default=float)
    for k, v in model["texture"].items():
        psd = np.array(v["psd"])
        print(
            k,
            "variance",
            float(psd.sum() * (texture.DF / texture.PPM) ** 2),
            "line",
            model["line"][k],
        )
