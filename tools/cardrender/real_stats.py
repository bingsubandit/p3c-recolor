#!/usr/bin/env python3
"""Statistics of real card photos decoded by decode.ts (PREFIX.f32 + PREFIX.json). NOISE = DNG NoiseProfile S,O."""

import json
import sys

import numpy as np

import stats


def load(prefix, noise):
    with open(prefix + ".json") as f:
        m = json.load(f)
    rgb = np.fromfile(prefix + ".f32", "<f4").reshape(m["h"], m["w"], 3)
    return stats.Photo(rgb, m["corners"], m["cm"], noise), m


if __name__ == "__main__":
    out = {}
    for arg in sys.argv[1:]:
        prefix, s, o = arg.split(":")
        out[prefix.split("/")[-1]] = {
            k: round(v, 4)
            for k, v in stats.all_stats(load(prefix, (float(s), float(o)))[0]).items()
        }
    print(json.dumps(out, indent=1))
