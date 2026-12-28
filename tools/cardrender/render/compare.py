#!/usr/bin/env python3
"""The proof picture: each real crop beside its renders. Local only: it holds pixels of private photos.

python compare.py OUT.png SCENE.json PHOTO RENDER_DIR... [-- SCENE.json PHOTO RENDER_DIR...]
Also prints, per crop, the render over the photo in the crop's mean and its dark and bright parts."""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

import make_scene
import sensor

ZOOM = 4


def shown(rgb):
    x = np.clip(rgb, 0, 1)
    x = np.where(
        x <= 0.0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055
    )
    im = Image.fromarray((np.clip(x, 0, 1) * 255).astype("u1"))
    return im.resize((im.width * ZOOM, im.height * ZOOM), Image.NEAREST)


def main():
    out, rest = sys.argv[1], " ".join(sys.argv[2:]).split(" -- ")
    rows = []
    for group in rest:
        scene, photo, *renders = group.split()
        with open(scene) as f:
            spec = json.load(f)
        x, y, w, h = spec["camera"]["crop"]
        real = make_scene.load(photo)[0][y : y + h, x : x + w]
        tiles = [("photo", real)]
        for d in renders:
            image = np.load(os.path.join(d, "linear.npy"))
            with open(os.path.join(d, "facts.json")) as f:
                facts = json.load(f)
            if facts.get("scale", 1) > 1:
                cam, scale = spec["sensor"], facts["scale"]
                args = (cam, cam["matrix"], cam["gain"])
                sigma, width = sensor.blur_of(real, image, scale, spec["edges"], *args)
                image = sensor.sense(
                    image, scale, sigma, *args, np.random.default_rng(1)
                )
                print(
                    d,
                    f"edge sigma in the photo {width:.2f} px, blur added {sigma:.2f} px",
                )
            tiles.append((f"{os.path.basename(d)} {facts['spp']}spp", image))
            q = [np.quantile(a[..., 1], [0.1, 0.5, 0.9]) for a in (image, real)]
            print(d, "green render/photo at 10, 50, 90 %:", np.round(q[0] / q[1], 2))
        row = Image.new("RGB", (len(tiles) * (w * ZOOM + 8), h * ZOOM + 18), "white")
        for i, (name, a) in enumerate(tiles):
            row.paste(shown(a), (i * (w * ZOOM + 8), 18))
            ImageDraw.Draw(row).text(
                (i * (w * ZOOM + 8) + 2, 3), f"{spec['name']} {name}", fill="black"
            )
        rows.append(row)
    sheet = Image.new(
        "RGB", (max(r.width for r in rows), sum(r.height + 10 for r in rows)), "white"
    )
    top = 0
    for r in rows:
        sheet.paste(r, (0, top))
        top += r.height + 10
    sheet.save(out)


if __name__ == "__main__":
    main()
