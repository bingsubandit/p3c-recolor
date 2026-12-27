#!/usr/bin/env python3
"""The one-time light transport of a layout: face, top faces and one wide patch per material -> transport.npz.
All three are linear in the sky weights, so any light is a weighted sum of the 60 bins (compose.py).
Run: python3 transport.py OUT.npz [--paths 8000]"""

import argparse
import os
import sys
import tempfile

import numpy as np

import card

TU_FACE, TV_FACE, TU_TOP, TV_TOP = 0.1, 0.25, 0.2, 0.25
PITCH_FACE, PITCH_TOP = 10, 15
# the mirrored share of light at a seam between two materials, chosen on the build photos (the white level beside an
# edge); about the internal diffuse reflectance of an n = 1.459 surface behind an air gap
SEAM = 0.7


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument(
        "--paths", type=int, default=8000, help="paths per face texel and channel"
    )
    ap.add_argument(
        "--seed",
        type=int,
        default=0,
        help="independent blocks of paths, averaged by run.py",
    )
    a = ap.parse_args()
    mats, boxes = card.materials()
    lay = card.layout()
    with tempfile.TemporaryDirectory() as tmp:
        exe = card.build_tracer(os.path.join(tmp, "cardtrace"))
        scene, raw = os.path.join(tmp, "card.txt"), os.path.join(tmp, "t.bin")
        card.write_scene(scene, boxes, mats, lay["width"], lay["height"], lay["depth"])
        out = {}
        card.trace(
            exe,
            scene,
            raw,
            TU_FACE,
            TV_FACE,
            a.paths,
            PITCH_FACE,
            100 * a.seed + 1,
            seam=SEAM,
        )
        out["face"] = card.read_transport(raw)[0].astype("f2")
        card.trace(
            exe,
            scene,
            raw,
            TU_TOP,
            TV_TOP,
            max(a.paths // 4, 1),
            PITCH_TOP,
            100 * a.seed + 2,
            mode="top",
            seam=SEAM,
        )
        out["top"] = card.read_transport(raw)[0].astype("f2")
        wide = []
        for m in range(len(mats)):
            card.write_scene(
                scene, [[0, 4000, 0, 4000, m]], mats, 4000, 4000, lay["depth"]
            )
            card.trace(
                exe,
                scene,
                raw,
                4000,
                4000,
                max(a.paths * 250, 1),
                PITCH_FACE,
                100 * a.seed + 10 + m,
            )
            wide.append(card.read_transport(raw)[0][0, 0])
        out["wide"] = np.array(
            wide, "f4"
        )  # [material, channel, bin], first reflection not included
    out["material"] = np.array([b[4] for b in boxes])
    np.savez(a.out, **out)
    print("written", a.out, {k: v.shape for k, v in out.items()})
    return 0


if __name__ == "__main__":
    sys.exit(main())
