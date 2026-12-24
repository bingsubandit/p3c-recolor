import sys, json, numpy as np
from PIL import Image, ImageDraw
from colorlib import lab, de00, lin

# photo1 quads in its own display coords (scale 1500/1512 like p2/p3 use 0.4464 of 2016)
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
    "p2": ("p2.png", 0.4464, json.load(open("p2q.json"))),
    "p3": ("p3.png", 0.4464, json.load(open("p3q.json"))),
}
STAT = sys.argv[1] if len(sys.argv) > 1 else "p30"
out = {}
for name, (fn, scale, quads) in cfg.items():
    im = Image.open(fn)
    A = np.asarray(im).astype(float)
    ov = im.copy()
    d = ImageDraw.Draw(ov)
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
            labs = []
            for (v0, v1), c in (((0.17, 0.36), "red"), ((0.64, 0.83), "lime")):
                pts = [P(q, u, v) for u in (u0, u1) for v in (v0, v1)]
                xs = [p[0] for p in pts]
                ys = [p[1] for p in pts]
                x0, x1, y0, y1 = (
                    int(max(xs[0], xs[1])),
                    int(min(xs[2], xs[3])),
                    int(max(ys[0], ys[2])),
                    int(min(ys[1], ys[3])),
                )
                d.rectangle([x0, y0, x1, y1], outline=c, width=3)
                px = A[y0:y1, x0:x1].reshape(-1, 3)
                if STAT == "median":
                    v = np.median(px, 0)
                else:
                    Y = px @ [0.2126, 0.7152, 0.0722]
                    k = np.argsort(Y)
                    n = len(k)
                    sel = k[
                        int(n * 0.1) : int(n * 0.5)
                    ]  # 10-50th pct by luminance: drops glare highlights and deepest shadow lines
                    v = px[sel].mean(0)
                labs.append(lab(v))
            res[nm].append(round(de00(*labs), 1))
    W, H = ov.size
    k = 900 / max(W, H)
    ov.resize((int(W * k), int(H * k))).save(name + "_ov2.png")
    out[name] = res
T = [0.2, 0.4, 0.6, 0.8, 1.2, 1.6]
for nm in ["Cyan", "Magenta", "Yellow", "White", "Black"]:
    v = np.array([out[p][nm][1:] for p in out])
    print(
        f"{nm:8s}",
        "  ".join(f"{a:.0f}±{b:.0f}" for a, b in zip(v.mean(0), v.std(0, ddof=1))),
        " per-photo:",
        [out[p][nm][1:] for p in out],
    )
json.dump(out, open(f"res2_{STAT}.json", "w"))
