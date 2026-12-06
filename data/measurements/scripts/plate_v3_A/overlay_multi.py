import sys, json, numpy as np
from PIL import Image, ImageDraw

# overlay_multi.py DECPREFIX OUT.png scale MEAS1.json [MEAS2.json ...]  (all pieces measured on the same photo)
pre, out, sc = sys.argv[1], sys.argv[2], float(sys.argv[3])
fs = sys.argv[4:]
m = json.load(open(pre + ".json"))
w, h = m["width"], m["height"]
a = np.fromfile(pre + ".f32", dtype="<f4").reshape(h, w, 3)
g = np.percentile(a, 99.5)
c = np.clip(a / g, 0, 1)
s = np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)
im = Image.fromarray((s * 255).astype("u1")).resize(
    (int(w * sc), int(h * sc)), Image.LANCZOS
)
dr = ImageDraw.Draw(im)
T = lambda p: (p[0] * sc, p[1] * sc)
for f in fs:
    d = json.load(open(f))
    for o in d["overlay"]:
        r = [r for r in d["readings"] if r["id"] == o["id"]][0]
        dr.polygon(
            [T(p) for p in o["win"]],
            outline=(255, 0, 0) if r["n"] == 0 else (255, 255, 0),
        )
        dr.polygon([T(p) for p in o["part"]], outline=(0, 255, 0))
    for p in d["clicks"]:
        X, Y = T(p)
        dr.ellipse([X - 5, Y - 5, X + 5, Y + 5], outline=(0, 200, 255), width=2)
im.save(out)
