"""Overlay of the measured windows on the decoded photo (display copy of the app's DNG decode) plus a magnified crop.
python3 -I overlay.py MEASURE.json PREVIEW.png OUT.png KEPT.json
Green: reference pin windows; yellow: skin windows kept; red: excluded by the patch rule; magenta: fit clicks; cyan: check corners."""

import json, math, sys
from PIL import Image, ImageDraw

m, png, out = sys.argv[1:4]
kept = json.load(open(sys.argv[4]))["readings"]
j = json.load(open(m))
im = Image.open(png).convert("RGB")
d = ImageDraw.Draw(im)
for k, r in j["readings"].items():
    col = (
        (255, 0, 0)
        if (r["gate"] or k not in kept)
        else ((0, 255, 0) if k.startswith("F:pin") else (255, 255, 0))
    )
    d.polygon([tuple(p) for p in r["win"]], outline=col)
for c in j["clicks"]:
    d.ellipse([c[0] - 4, c[1] - 4, c[0] + 4, c[1] + 4], outline=(255, 0, 255))
for c in j["checks"]:
    d.ellipse([c[0] - 4, c[1] - 4, c[0] + 4, c[1] + 4], outline=(0, 255, 255))
im.save(out)
