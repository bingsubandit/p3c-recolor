# P3C translucent black test v2: nub photos (IMG_2788-2793). Run with python3 -I from the scripts dir (needs colorlib.py, mlib.py geometry in tk2_geom.py).
import sys, json, os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageOps, ImageDraw
from colorlib import de00
from tk2_geom import PH
from mlib import lum, lin3, lab_lin

HEARTH = {
    "IMG_2788": "ea278c5a-a9f1-40a2-b8e3-badecdd450f3",
    "IMG_2789": "62331660-44b0-4862-9e31-d752b212f37f",
    "IMG_2790": "97f98548-940c-4ea9-bc6a-4ba47c5750b5",
    "IMG_2791": "0d317836-e671-4bce-bbd8-cae84aa53e2a",
    "IMG_2792": "65f19b09-22cd-4251-be16-41c595cd8fba",
    "IMG_2793": "a15436af-68c8-47ff-a66b-3d9c3f8155a5",
}
OUT = sys.argv[1] if len(sys.argv) > 1 else "."


def loadimg(img):
    u = HEARTH[img]
    return ImageOps.exif_transpose(
        Image.open(f"/mnt/user-data/uploads/hearth/{u}/{u}.jpeg")
    ).convert("RGB")


def px(A, b):
    x0, y0, x1, y1 = [int(round(v)) for v in b]
    return A[y0:y1, x0:x1].reshape(-1, 3).astype(float)


def stats(A, b):
    p = px(A, b)
    k = np.argsort(lum(p))
    n = len(k)
    pct = p[k[int(n * 0.1) : max(int(n * 0.5), int(n * 0.1) + 1)]].mean(0)
    clip = float((p.max(1) >= 250).mean())
    crush = float((p.max(1) <= 2).mean())
    return pct, np.median(p, 0), clip, crush


def edge_width(A, x0, y0, x1, y1):  # port of photoQuality.ts edgeWidth (px)
    L = lum(A[int(y0) - 1 : int(y1) + 2, int(x0) - 1 : int(x1) + 2].astype(float))
    gx = (
        L[:-2, 2:]
        + 2 * L[1:-1, 2:]
        + L[2:, 2:]
        - L[:-2, :-2]
        - 2 * L[1:-1, :-2]
        - L[2:, :-2]
    ) / 8
    gy = (
        L[2:, :-2]
        + 2 * L[2:, 1:-1]
        + L[2:, 2:]
        - L[:-2, :-2]
        - 2 * L[:-2, 1:-1]
        - L[:-2, 2:]
    ) / 8
    g = np.hypot(gx, gy).ravel()
    c = np.percentile(L, 95) - np.percentile(L, 5)
    if c < 30:
        return None
    q = np.percentile(g, 98)
    return float(c / q) if q > 1e-6 else None


def r1(v):
    return [round(float(t), 1) for t in v]


def r4(v):
    return [round(float(t), 4) for t in v]


res = {}
quality = {}
for p, g in PH.items():
    im = loadimg(g["img"])
    A = np.asarray(im)
    s = im.width / 1400
    n = len(g["names"])
    ov = im.copy()
    d = ImageDraw.Draw(ov)

    def box(reg, i):
        ys = g["y"][reg]
        y = ys[i] if isinstance(ys, list) else ys[0] + (ys[1] - ys[0]) * i / (n - 1)
        x = g["x"][i]
        hw = g["hw"][reg]
        hh = g["hh"][reg]
        return ((x - hw) * s, (y - hh) * s, (x + hw) * s, (y + hh) * s)

    col = {
        "top": "red",
        "slope": "lime",
        "wall": "cyan",
        "base": "orange",
        "paper": "magenta",
    }
    S = {}
    for reg in g["y"]:
        S[reg] = [stats(A, box(reg, i)) for i in range(n)]
        for i in range(n):
            d.rectangle(box(reg, i), outline=col[reg], width=3)
            if reg in ("wall", "top"):
                d.text(
                    (box(reg, i)[0], box(reg, i)[1] - 14),
                    f"{i+1} {g['names'][i]}",
                    fill="yellow",
                )
    ov.resize((int(ov.width * 0.7), int(ov.height * 0.7))).save(
        f"{OUT}/overlays/tk2_{g['img']}_{p}_overlay.png"
    )
    out = {}
    for reg in [r for r in g["y"] if r in ("wall", "slope", "top")]:
        out[reg] = {}
        Wp = lin3(S[reg][-1][0])
        Wm = lin3(S[reg][-1][1])
        for i, nm in enumerate(g["names"]):
            e = {}
            for stat, j in (("p", 0), ("med", 1)):
                raw = S[reg][i][j]
                v = lin3(raw)
                Wref = lin3(S[reg][-1][j])
                variants = {
                    "Wnub": v / Wref * 0.85,
                    "base": v / lin3(S["base"][i][j]) * 0.85,
                    "paper": v / lin3(S["paper"][i][j]) * 0.9,
                    "raw": v,
                }
                e[stat] = dict(
                    srgb=r1(raw),
                    **{
                        k: dict(lin=r4(vv), lab=r1(lab_lin(vv)))
                        for k, vv in variants.items()
                    },
                )
            e["clip"] = round(S[reg][i][2], 3)
            e["crush"] = round(S[reg][i][3], 3)
            out[reg][nm] = e
    res[p] = dict(
        img=g["img"],
        row=g["row"],
        kind=g["kind"],
        regions=out,
        base_srgb=[r1(S["base"][i][0]) for i in range(n)],
        paper_srgb=[r1(S["paper"][i][0]) for i in range(n)],
    )
    # quality (photoQuality.ts logic)
    dia = 105 * s
    reg0 = "wall" if "wall" in g["y"] else "top"
    ew = []
    for i in range(n):
        ys = g["y"][reg0]
        y = (
            ys[i] if isinstance(ys, list) else ys[0] + (ys[1] - ys[0]) * i / (n - 1)
        ) * s
        w = edge_width(
            A,
            g["x"][i] * s - dia * 0.6,
            y - 0.8 * dia,
            g["x"][i] * s + dia * 0.6,
            y + 0.6 * dia,
        )
        if w:
            ew.append(w / dia)
    blur = float(np.median(ew)) if ew else None
    basel = np.array([lum(lin3(S["base"][i][0])) for i in range(n)])
    W = lin3(S[reg0][-1][0])
    clips = {
        r: [(i + 1, round(S[r][i][2], 2)) for i in range(n) if S[r][i][2] > 0.05]
        for r in S
    }
    allclip = max(max(S[r][i][2] for i in range(n)) for r in S)
    allcrush = max(max(S[r][i][3] for i in range(n)) for r in S)
    quality[p] = dict(
        img=g["img"],
        nub_px=round(dia, 0),
        blur_rel=None if blur is None else round(blur, 3),
        blur_flag=None
        if blur is None
        else ("block" if blur > 0.18 else "warn" if blur > 0.09 else "ok"),
        max_box_clip_frac=round(allclip, 3),
        clipped_boxes={k: v for k, v in clips.items() if v},
        max_box_crush_frac=round(allcrush, 3),
        white_tint=round(float(W.max() / W.min()), 2),
        base_brightness_spread=round(float(basel.max() / basel.min()), 2),
        base_spread_flag="block"
        if basel.max() / basel.min() > 4
        else "warn"
        if basel.max() / basel.min() > 2
        else "ok",
        Wnub_over_base=round(float(lum(W) / lum(lin3(S["base"][-1][0]))), 2),
        Wnub_over_paper=round(float(lum(W) / lum(lin3(S["paper"][-1][0]))), 2),
        W_srgb=r1(S[reg0][-1][0]),
    )
json.dump(
    dict(results=res, quality=quality),
    open(f"{OUT}/tk2_nub_results.json", "w"),
    indent=1,
)
for p, q in quality.items():
    print(p, q)
