#!/usr/bin/env python3
"""Make photos: transport + texture + scene settings -> DNG (RAW form) and truth JSON.
Run: python3 run.py TRANSPORT.npz OUTDIR SEED[:FAMILY] ... (family: scenes.FAMILIES or series-FACTOR-STEP)"""

import json
import os
import sys

import numpy as np

import camera
import compose
import scenes


def load(paths):
    """The mean of the transport files (comma-separated): independent blocks of paths."""
    files = [dict(np.load(p)) for p in paths.split(",")]
    t = {
        k: sum(f[k].astype("f4") for f in files) / len(files)
        for k in ("face", "top", "wide")
    }
    t["material"] = files[0]["material"]
    with open(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "texture.json")
    ) as f:
        return t, json.load(f)


def settings(arg):
    seed, _, family = arg.partition(":")
    if family.startswith("series-"):
        _, factor, step = family.split("-")
        return scenes.series(factor, int(step), seed=int(seed))
    return scenes.draw(int(seed), family or "normal")


def make(transport, tex, s, stem):
    scene = compose.Scene(transport, tex, s)
    camera.write_dng(stem + ".dng", scene.raw())
    with open(stem + ".truth.json", "w") as f:
        corners = [
            (scene.project(p) / 2).tolist()
            for p in (
                (0, 0, compose.H),
                (compose.W, 0, compose.H),
                (compose.W, 0, 0),
                (0, 0, 0),
            )
        ]
        json.dump(
            dict(settings=s, truth=scene.truth(), corners=corners), f, default=float
        )


if __name__ == "__main__":
    t, tex = load(sys.argv[1])
    os.makedirs(sys.argv[2], exist_ok=True)
    for arg in sys.argv[3:]:
        stem = os.path.join(sys.argv[2], arg.replace(":", "_"))
        make(t, tex, settings(arg), stem)
        print(stem)
