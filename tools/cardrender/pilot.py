#!/usr/bin/env python3
"""Draw photos, read them with the app's decoder, detector and card measurement, take their statistics.
Run: python3 pilot.py TRANSPORT.npz[,MORE.npz] OUT.json FIRST LAST [--family F] [--keep DIR] [--jpeg]; DECODE = command 'CMD IN.dng PREFIX'
that writes PREFIX.json and PREFIX.f32 (default: vite-node on app/scripts/cardrender_read.ts)."""

import argparse
import json
import os
import subprocess
import tempfile

import numpy as np
from PIL import Image

import compose
import real_stats
import run
import scenes
import stats

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../app")


def decode(dng, prefix, max_dim=2400):
    cmd = os.environ.get("DECODE")
    if cmd:
        subprocess.run([*cmd.split(), dng, prefix, str(max_dim)], check=True)
        return
    subprocess.run(
        [
            "npx",
            "vite-node",
            "scripts/cardrender_read.ts",
            "--",
            dng,
            prefix,
            str(max_dim),
        ],
        cwd=APP,
        check=True,
    )


def one(transport, tex, s, tmp, name, jpeg=False):
    stem = os.path.join(tmp, name)
    run.make(transport, tex, s, stem)
    decode(stem + ".dng", stem)
    if s["family"] == "normal":  # the same photo read at about 6 px/mm, the failure the real photos showed
        small = stem + "-small"
        decode(stem + ".dng", small, round(2016 * 6 / s["ppm"]))
        with open(small + ".json") as f:
            small_read = json.load(f).get("read")
        os.remove(small + ".json")
        os.remove(small + ".f32")
    else:
        small_read = None
    os.remove(stem + ".dng")
    with open(stem + ".json") as f:
        m = json.load(f)
    with open(stem + ".truth.json") as f:
        truth = json.load(f)
    rec = dict(
        name=name,
        settings=truth["settings"],
        truth=truth["truth"],
        reasons=m["reasons"],
        found=bool(m.get("corners")),
    )
    if rec["found"]:
        rec["read"] = m.get("read")  # none when the measurement itself refused
    # where the detector put the card (also when it refused) and where it is
    rec["read_small"] = small_read
    rec["corners"], rec["candidate"] = truth["corners"], m.get("candidate") or m.get(
        "corners"
    )
    # the statistics describe the picture, not the detector: a refused photo is measured at its true corners
    m["corners"] = m.get("corners") or truth["corners"]
    with open(stem + ".json", "w") as f:
        json.dump(m, f)
    try:
        rec["stats"] = stats.all_stats(
            real_stats.load(stem, tuple(np.array(run.camera.NOISE) * s["noise"]))[0]
        )
    except (ValueError, IndexError, np.linalg.LinAlgError) as err:
        if s["family"] == "normal":
            raise
        rec["stats"] = None  # the card is not where the statistics look (cut off)
        print(name, "no statistics:", err)
    if jpeg:
        rgb = np.fromfile(stem + ".f32", "<f4").reshape(m["h"], m["w"], 3)
        Image.fromarray(compose.phone_form(rgb)).save(
            stem + ".UNVALIDATED.jpg", quality=92
        )
    os.remove(stem + ".f32")
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("transport")
    ap.add_argument("out")
    ap.add_argument("first", type=int)
    ap.add_argument("last", type=int)
    ap.add_argument("--family", default="normal")
    ap.add_argument("--keep", help="keep each photo's reading and truth here")
    ap.add_argument(
        "--jpeg",
        action="store_true",
        help="also the camera-app form (unvalidated: no real JPEG exists)",
    )
    a = ap.parse_args()
    t, tex = run.load(a.transport)
    recs = []
    with tempfile.TemporaryDirectory() as tmp:
        for seed in range(a.first, a.last + 1):
            if a.family.startswith("series-"):
                s = scenes.series(a.family.split("-")[1], seed, seed=1)
            else:
                s = scenes.draw(seed, a.family)
            recs.append(one(t, tex, s, a.keep or tmp, f"{a.family}-{seed}", a.jpeg))
            r = recs[-1]
            print(
                r["name"],
                "found" if r["found"] else "refused",
                r["reasons"],
                flush=True,
            )
            with open(a.out, "w") as f:
                json.dump(recs, f, default=float)


if __name__ == "__main__":
    main()
