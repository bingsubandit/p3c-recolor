#!/usr/bin/env python3
"""A scene's photos as the app decoded them (render_pilot.sim.ts), side by side in one picture to look at.

python contact.py READ_DIR OUT.jpg"""

import glob
import json
import sys

import numpy as np
from PIL import Image

ACROSS, WIDE = 4, 504


def main():
    read, out = sys.argv[1:]
    tiles = []
    for path in sorted(glob.glob(f"{read}/*.rgba")):
        with open(path[: -len("rgba")] + "json") as f:
            size = json.load(f)
        rgba = np.fromfile(path, "u1").reshape(size["h"], size["w"], 4)
        image = Image.fromarray(rgba[..., :3])
        tiles.append(image.resize((WIDE, round(WIDE * size["h"] / size["w"]))))
    if not tiles:
        return
    high = tiles[0].height
    sheet = Image.new("RGB", (ACROSS * WIDE, -(-len(tiles) // ACROSS) * high))
    for i, tile in enumerate(tiles):
        sheet.paste(tile, (i % ACROSS * WIDE, i // ACROSS * high))
    sheet.save(out, quality=85)


if __name__ == "__main__":
    main()
