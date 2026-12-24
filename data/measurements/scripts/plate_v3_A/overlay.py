import sys, json, numpy as np
from PIL import Image, ImageDraw

# overlay.py MEASURED.json DECPREFIX OUT.png [cx cy half zoom]
d = json.load(open(sys.argv[1]))
pre = sys.argv[2]
out = sys.argv[3]
m = json.load(open(pre + ".json"))
w, h = m["width"], m["height"]
a = np.fromfile(pre + ".f32", dtype="<f4").reshape(h, w, 3)
g = np.percentile(a, 99.5)
c = np.clip(a / g, 0, 1)
s = np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)
im = Image.fromarray((s * 255).astype("u1"))
if len(sys.argv) > 4:
    cx, cy, half, z = map(int, sys.argv[4:8])
else:
    cx, cy, half, z = w // 2, h // 2, max(w, h) // 2, 1
x0, y0 = max(0, cx - half), max(0, cy - half)
x1, y1 = min(w, cx + half), min(h, cy + half)
im = im.crop((x0, y0, x1, y1)).resize(((x1 - x0) * z, (y1 - y0) * z), Image.LANCZOS)
dr = ImageDraw.Draw(im)
T = lambda p: ((p[0] - x0) * z, (p[1] - y0) * z)
for o in d["overlay"]:
    bad = False
    r = [r for r in d["readings"] if r["id"] == o["id"]][0]
    col = (255, 0, 0) if r["n"] == 0 else (255, 255, 0)
    dr.polygon([T(p) for p in o["win"]], outline=col)
    dr.polygon([T(p) for p in o["part"]], outline=(0, 255, 0))
for p in d["clicks"]:
    X, Y = T(p)
    dr.ellipse([X - 4, Y - 4, X + 4, Y + 4], outline=(0, 200, 255), width=2)
for p in d["clickReproj"]:
    X, Y = T(p)
    dr.line([X - 6, Y, X + 6, Y], fill=(255, 0, 255))
    dr.line([X, Y - 6, X, Y + 6], fill=(255, 0, 255))
im.save(out)
