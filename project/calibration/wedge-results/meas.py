from PIL import Image, ImageDraw
import numpy as np, math, json

im = Image.open("full.png")
A = np.asarray(im).astype(float)
s = 1512 / 1500
OX, OY = 330, 580
rows = {  # name: (xbounds incl bare start, (top y0,y1), (bot y0,y1))
    "Black": ([65, 165, 270, 378, 485, 590, 695, 800], (35, 75), (100, 140)),
    "Magenta": ([45, 150, 258, 365, 472, 580, 688, 795], (165, 205), (235, 270)),
    "White": ([60, 160, 272, 382, 492, 605, 715, 825], (300, 340), (375, 410)),
    "Cyan": ([45, 145, 255, 365, 478, 595, 705, 820], (440, 480), (510, 550)),
    "Yellow": ([40, 145, 260, 375, 490, 610, 725, 845], (575, 615), (655, 695)),
}


def box(x0, x1, y0, y1):
    return [int((x + OX) * s) for x in (x0, x1)] + [int((y + OY) * s) for y in (y0, y1)]


def med(b):
    x0, x1, y0, y1 = b
    return np.median(A[y0:y1, x0:x1].reshape(-1, 3), 0)


def lin(c):
    c = np.asarray(c) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lab(rgb):
    r, g, b = lin(rgb)
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(X / 0.9505), f(Y), f(Z / 1.089)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def de00(l1, l2):
    L1, a1, b1 = l1
    L2, a2, b2 = l2
    C1 = math.hypot(a1, b1)
    C2 = math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb**7 / (Cb**7 + 25**7)))
    a1p = (1 + G) * a1
    a2p = (1 + G) * a2
    C1p = math.hypot(a1p, b1)
    C2p = math.hypot(a2p, b2)
    h1 = math.degrees(math.atan2(b1, a1p)) % 360
    h2 = math.degrees(math.atan2(b2, a2p)) % 360
    dL = L2 - L1
    dC = C2p - C1p
    dh = h2 - h1
    if C1p * C2p == 0:
        dh = 0
    elif dh > 180:
        dh -= 360
    elif dh < -180:
        dh += 360
    dH = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
    Lb = (L1 + L2) / 2
    Cbp = (C1p + C2p) / 2
    hb = (h1 + h2) / 2 if abs(h1 - h2) <= 180 else (h1 + h2 + 360) / 2
    if C1p * C2p == 0:
        hb = h1 + h2
    T = (
        1
        - 0.17 * math.cos(math.radians(hb - 30))
        + 0.24 * math.cos(math.radians(2 * hb))
        + 0.32 * math.cos(math.radians(3 * hb + 6))
        - 0.20 * math.cos(math.radians(4 * hb - 63))
    )
    SL = 1 + 0.015 * (Lb - 50) ** 2 / math.sqrt(20 + (Lb - 50) ** 2)
    SC = 1 + 0.045 * Cbp
    SH = 1 + 0.015 * Cbp * T
    RT = (
        -2
        * math.sin(math.radians(60 * math.exp(-(((hb - 275) / 25) ** 2))))
        * math.sqrt(Cbp**7 / (Cbp**7 + 25**7))
    )
    return math.sqrt(
        (dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)
    )


thick = ["bare", 0.2, 0.4, 0.6, 0.8, 1.2, 1.6]
ov = im.copy()
d = ImageDraw.Draw(ov)
res = {}
for nm, (xb, top, bot) in rows.items():
    res[nm] = []
    for i in range(7):
        x0, x1 = xb[i] + 18, xb[i + 1] - 18
        bt = box(x0, x1, *top)
        bb = box(x0, x1, *bot)
        for b, c in ((bt, "red"), (bb, "lime")):
            d.rectangle([b[0], b[2], b[1], b[3]], outline=c, width=3)
        lt = lab(med(bt))
        lb = lab(med(bb))
        res[nm].append(
            dict(
                t=thick[i],
                over_white=[round(v, 1) for v in lt],
                over_black=[round(v, 1) for v in lb],
                dE=round(de00(lt, lb), 1),
            )
        )
ov.save("overlay.png")
ov.crop((int(300 * s), int(560 * s), int(1220 * s), int(1340 * s))).resize(
    (920, 780)
).save("overlay_crop.png")
for nm, r in res.items():
    print(nm, [(x["t"], x["dE"]) for x in r])
    print(
        "   over white L",
        [x["over_white"][0] for x in r],
        " over black L",
        [x["over_black"][0] for x in r],
    )
json.dump(res, open("results.json", "w"), indent=1)
