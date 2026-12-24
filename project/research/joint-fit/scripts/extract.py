# Per-tile linear RGB from the wedge photos (same boxes and p30 statistic as wedge-results/m2.py)
import json, numpy as np, sys
from PIL import Image

WP = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/wedgephoto/"


def lin(c):
    c = np.asarray(c, float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


cfg = {
    "p1": (
        "full.png",
        1500 / 1512,
        {
            "Black": [[395, 615], [1130, 612], [390, 730], [1130, 730]],
            "Magenta": [[375, 740], [1125, 738], [370, 862], [1125, 862]],
            "White": [[390, 872], [1155, 880], [385, 1008], [1155, 1012]],
            "Cyan": [[375, 1012], [1150, 1018], [365, 1150], [1150, 1158]],
            "Yellow": [[370, 1140], [1175, 1160], [360, 1295], [1180, 1300]],
        },
    ),
    "p2": ("p2.png", 0.4464, json.load(open(WP + "p2q.json"))),
    "p3": ("p3.png", 0.4464, json.load(open(WP + "p3q.json"))),
}
out = {}
for name, (fn, scale, quads) in cfg.items():
    A = np.asarray(Image.open(WP + fn).convert("RGB")).astype(float)
    res = {}

    def P(q, u, v):
        TL, TR, BL, BR = [np.array(p) / scale for p in q]
        top = TL + (TR - TL) * u
        bot = BL + (BR - BL) * u
        return top + (bot - top) * v

    for nm, q in quads.items():
        res[nm] = []
        for i in range(7):
            u0, u1 = (i + 0.32) / 7, (i + 0.68) / 7
            pair = []
            for v0, v1 in ((0.17, 0.36), (0.64, 0.83)):  # top box = over WHITE base, bottom = over BLACK base
                pts = [P(q, u, v) for u in (u0, u1) for v in (v0, v1)]
                xs = [p[0] for p in pts]
                ys = [p[1] for p in pts]
                x0, x1, y0, y1 = (
                    int(max(xs[0], xs[1])),
                    int(min(xs[2], xs[3])),
                    int(max(ys[0], ys[2])),
                    int(min(ys[1], ys[3])),
                )
                px = A[y0:y1, x0:x1].reshape(-1, 3)
                Y = px @ [0.2126, 0.7152, 0.0722]
                k = np.argsort(Y)
                n = len(k)
                v = px[k[int(n * 0.1) : int(n * 0.5)]].mean(0)
                pair.append(lin(v).tolist())
            res[nm].append({"overW": pair[0], "overK": pair[1]})
    out[name] = res
# paper samples near the wedge in photo 1 (full-res px): left/right of rows, below the rows
A = np.asarray(Image.open(WP + "full.png").convert("RGB")).astype(float)
pap = []
for x, y in ((300, 800), (300, 1100), (1250, 800), (1250, 1100), (750, 1400)):
    px = A[y - 25 : y + 25, x - 25 : x + 25].reshape(-1, 3)
    pap.append(lin(np.median(px, 0)).tolist())
out["p1_paper"] = pap
json.dump(out, open("wedge_lin.json", "w"), indent=0)
for nm in ["Cyan", "Magenta", "Yellow", "White", "Black"]:
    print(
        nm,
        "bare W",
        np.round(out["p1"][nm][0]["overW"], 3),
        "bare K",
        np.round(out["p1"][nm][0]["overK"], 3),
    )
print("paper", np.round(pap, 3))
