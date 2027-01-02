#!/usr/bin/env python3
"""Every scene of the development list small and with few samples, each as its first photo is exposed (no camera chain),
on one contact sheet per kind (fault, hard, none, ordinary): to look at before any full render.

python preview.py OUT [--scenes FIRST-LAST] [--samples N]"""

import argparse
import json
import os
import tempfile

import numpy as np

import render
import scene_list
import shots
import snap
import stage
import views

# a quarter of the sensor's size
SCALE, SAMPLES, ACROSS, LABEL = 0.25, 32, 4, 30


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)


def tile(item, samples):
    """(picture in 0 to 1, what is written on it)."""
    with tempfile.TemporaryDirectory() as tmp:
        draw, spec, blender = render.chosen(item, tmp)
        get = views.shoot(blender, spec, tmp, samples, item["seed"], scale=SCALE)
        groups = {g: render.finite(get(f"Combined_{g}")) for g in stage.GROUPS}
    facts = dict(draw=draw, truth=spec["truth"])
    every = [
        snap.developed(groups, facts, shots.rng_of(facts, i)) for i in range(shots.EACH)
    ]
    first = every[0]
    light = snap.lit({g: v.astype("f4") for g, v in groups.items()}, first["weights"])
    levels = item.get("levels", {})
    text = f"{item['scene']}  {item.get('what') or levels.get('cover')}"
    text += f"  {levels.get('card')} {levels.get('lamp')}\n"
    white = "-" if first["level"] is None else f"{first['level']:.2f}"
    text += (
        f"white {white}, out of range {sum(not s['met'] for s in every)}/{shots.EACH},"
        f" redrawn: scene {draw['redraws']} ({draw['dim']} for exposure),"
        f" light {sum(s['redraws'] for s in every)}"
    )
    return srgb(light * first["gain"]), text


def sheet(tiles, path):
    from PIL import Image, ImageDraw

    high, wide = tiles[0][0].shape[:2]
    rows = -(-len(tiles) // ACROSS)
    step = high + LABEL
    out = Image.new("RGB", (ACROSS * wide, rows * step))
    for i, (picture, text) in enumerate(tiles):
        image = Image.fromarray((picture * 255).astype("u1"))
        x, y = i % ACROSS * wide, i // ACROSS * step
        # the text above the picture, not over it
        ImageDraw.Draw(out).text((x + 4, y + 2), text, fill=(255, 255, 0))
        out.paste(image, (x, y + LABEL))
    out.save(path, quality=88)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument(
        "--scenes", default="0-67", help="positions of the list, FIRST-LAST"
    )
    ap.add_argument("--samples", type=int, default=SAMPLES)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    first, last = (int(x) for x in a.scenes.split("-"))
    kinds = {}
    for item in scene_list.build()["scenes"][first : last + 1]:
        kind = item["scene"].split("-")[1].rstrip("0123456789")
        kinds.setdefault(kind, []).append(tile(item, a.samples))
        print(json.dumps(kinds[kind][-1][1]), flush=True)
        # written as they come, so that a stopped job leaves what it had
        sheet(kinds[kind], os.path.join(a.out, f"{kind}.jpg"))


if __name__ == "__main__":
    main()
