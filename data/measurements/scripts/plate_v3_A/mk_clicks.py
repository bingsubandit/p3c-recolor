import json, numpy as np

P = "/tmp/claude-0/s/258095967343/scratchpad/photos/diffuse/APC_%04d.dng"
ent = []


def T(n, piece, base, e, paper):
    ent.append(
        dict(
            key="D%d_T_%s" % (n, "ABC"[piece]),
            file=P % n,
            view="T",
            piece=piece,
            clicks=base + e,
            paper=paper,
        )
    )


def strip_v(top, bot, x1, x2):
    return [[x1, top], [x1, bot], [x2, bot], [x2, top]]


# T photos: A,B rows
Td = {
    10: {
        0: (
            [[465.3, 479.7], [458.9, 1456.6], [627.6, 1455.8], [638.1, 483.7]],
            [[537, 461.5], [525, 1480]],
        ),
        1: (
            [[678.4, 479.4], [673.0, 1453.1], [837.1, 1450.8], [849.3, 485.1]],
            [[750, 461.5], [749.5, 1478]],
        ),
    },
    11: {
        0: (
            [[495.1, 380.8], [515.6, 1593.7], [725.3, 1585.3], [708.5, 382.1]],
            [[590.5, 347.5], [608, 1629]],
        ),
        1: (
            [[757.5, 377.1], [781.2, 1580.6], [985.9, 1569.3], [968.0, 379.2]],
            [[871, 342], [893, 1613]],
        ),
    },
    12: {
        0: (
            [[519.7, 482.0], [528.7, 1491.8], [700.7, 1489.7], [698.2, 482.0]],
            [[588, 461], [599, 1517]],
        ),
        1: (
            [[740.1, 477.2], [747.7, 1487.7], [918.7, 1484.5], [918.8, 477.0]],
            [[823, 457], [830, 1511]],
        ),
    },
}
# wedge: BL, BR(front,x min), TL visible, TR from parallelogram
Wd = {
    10: dict(BL=(870, 1411), BR=(998, 1410.5), TL=(881, 497)),
    11: dict(BL=(1024.5, 1517), BR=(1173.5, 1516.5), TL=(1011, 392)),
    12: dict(BL=(950.5, 1441), BR=(1080.5, 1441.5), TL=(953, 490)),
}
for n, pc in Td.items():
    for piece, (base, e) in pc.items():
        top = min(p[1] for p in base)
        bot = max(p[1] for p in base)
        if piece == 0:
            x = min(base[0][0], base[1][0])
            paper = strip_v(top + 20, bot - 20, x - 90, x - 25)
        else:
            x = max(base[2][0], base[3][0])
            paper = strip_v(top + 20, bot - 20, x + 8, x + 26)
        T(n, piece, base, e, paper)
    w = Wd[n]
    BL = np.array(w["BL"])
    BR = np.array(w["BR"])
    TL = np.array(w["TL"])
    TR = BR + (TL - BL)
    c = np.array([756.0, 1008.0])
    sh = lambda p: 0.0094 * (p - c)
    FL = BR
    FR = TR - sh(TR)
    BRc = TL - sh(TL)
    BLc = BL
    E1 = BR + 0.2 * (TR - BR)
    E2 = TR
    clicks = [FL, FR, BRc, BLc, E1, E2]
    paper = strip_v(TL[1] + 20, BL[1] - 20, BR[0] + 25, BR[0] + 60)
    T(
        n,
        2,
        [[round(float(v), 1) for v in p] for p in clicks[:4]],
        [[round(float(v), 1) for v in p] for p in clicks[4:]],
        paper,
    )
# D11 C E1 read directly
for e in ent:
    if e["key"] == "D11_T_C":
        e["clicks"][4] = [1171.5, 1297.5]


def F(n, piece, l, r, paper):
    # l=(x, ytop, y_z9, y_z1) left ; r same
    cl = [
        [l[0], l[3]],
        [l[0], l[2]],
        [r[0], r[3]],
        [r[0], r[2]],
        [l[0] + 2, l[1]],
        [r[0] - 4, r[1]],
    ]
    ent.append(
        dict(
            key="D%d_F_%s" % (n, "AB"[piece]),
            file=P % n,
            view="F",
            piece=piece,
            clicks=cl,
            paper=paper,
        )
    )


def strip_h(y1, y2, x1, x2):
    return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]


F(14, 0, (300, 646, 701, 807), (1656, 668, 712, 819), strip_h(905, 955, 280, 1680))
F(
    15,
    1,
    (268, 757, 805.5, 902),
    (1651, 782, 830.5, 927),
    strip_h(1000, 1050, 260, 1660),
)
F(16, 1, (275, 783, 831, 927), (1640, 802, 850, 946), strip_h(1020, 1070, 280, 1660))
F(17, 1, (316, 722, 770, 867), (1692, 727, 775, 872), strip_h(950, 1000, 320, 1700))
json.dump(
    ent,
    open("/tmp/claude-0/s/258095967343/scratchpad/m6/clicks_D.json", "w"),
    default=float,
)
print(len(ent))
