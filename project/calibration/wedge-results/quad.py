import sys, json, numpy as np
from PIL import Image, ImageDraw
from colorlib import lab, de00

name, scale, quads = (
    sys.argv[1],
    float(sys.argv[2]),
    json.loads(open(sys.argv[3]).read()),
)
im = Image.open(name + ".png")
A = np.asarray(im).astype(float)
ov = im.copy()
d = ImageDraw.Draw(ov)
res = {}


def P(q, u, v):
    TL, TR, BL, BR = [np.array(p) / scale for p in q]
    top = TL + (TR - TL) * u
    bot = BL + (BR - BL) * u
    return top + (bot - top) * v


thick = ["bare", 0.2, 0.4, 0.6, 0.8, 1.2, 1.6]
for nm, q in quads.items():
    res[nm] = []
    for i in range(7):
        u0, u1 = (i + 0.25) / 7, (i + 0.75) / 7
        labs = []
        for (v0, v1), c in (((0.15, 0.40), "red"), ((0.62, 0.87), "lime")):
            pts = [P(q, u, v) for u in (u0, u1) for v in (v0, v1)]
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            x0, x1, y0, y1 = int(min(xs)), int(max(xs)), int(min(ys)), int(max(ys))
            d.rectangle([x0, y0, x1, y1], outline=c, width=3)
            labs.append(lab(np.median(A[y0:y1, x0:x1].reshape(-1, 3), 0)))
        res[nm].append(
            dict(
                t=thick[i],
                over_white=[round(float(v), 1) for v in labs[0]],
                over_black=[round(float(v), 1) for v in labs[1]],
                dE=round(de00(*labs), 1),
            )
        )
W, H = ov.size
k = 900 / max(W, H)
ov.resize((int(W * k), int(H * k))).save(name + "_ov.png")
for nm, r in res.items():
    print(nm, [(x["t"], x["dE"]) for x in r])
json.dump(res, open(name + "_res.json", "w"), indent=1)
