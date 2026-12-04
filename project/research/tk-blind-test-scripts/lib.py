import sys, json, math, numpy as np

SP = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad"
sys.path.insert(0, SP + "/tkblind")
from tkk import topstrip, wallp

C, M, Y, K, W = 0, 1, 2, 3, 4
J = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
MU0 = np.array(J["mut"], float)
AL0 = np.array(J["albedo"], float)
RB = J["rback"]
RI = J["ri"]
G0 = np.zeros(5)


def lab(v):
    r, g, b = np.clip(v, 1e-7, None)
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Yy = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(X / 0.95047), f(Yy), f(Z / 1.08883)
    return np.array((116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)))


def de00(l1, l2):
    L1, a1, b1 = l1
    L2, a2, b2 = l2
    C1 = math.hypot(a1, b1)
    C2 = math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb**7 / (Cb**7 + 25**7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1 = math.degrees(math.atan2(b1, a1p)) % 360
    h2 = math.degrees(math.atan2(b2, a2p)) % 360
    dL = L2 - L1
    dC = C2p - C1p
    dh = (
        0
        if C1p * C2p == 0
        else (
            h2 - h1
            if abs(h2 - h1) <= 180
            else h2 - h1 - 360
            if h2 - h1 > 180
            else h2 - h1 + 360
        )
    )
    dH = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
    Lb = (L1 + L2) / 2
    Cbp = (C1p + C2p) / 2
    hb = (
        h1 + h2
        if C1p * C2p == 0
        else (
            (h1 + h2) / 2
            if abs(h1 - h2) <= 180
            else ((h1 + h2 + 360) / 2 if h1 + h2 < 360 else (h1 + h2 - 360) / 2)
        )
    )
    T = (
        1
        - 0.17 * math.cos(math.radians(hb - 30))
        + 0.24 * math.cos(math.radians(2 * hb))
        + 0.32 * math.cos(math.radians(3 * hb + 6))
        - 0.2 * math.cos(math.radians(4 * hb - 63))
    )
    SL = 1 + 0.015 * (Lb - 50) ** 2 / math.sqrt(20 + (Lb - 50) ** 2)
    SC = 1 + 0.045 * Cbp
    SH = 1 + 0.015 * Cbp * T
    RT = (
        -2
        * math.sqrt(Cbp**7 / (Cbp**7 + 25**7))
        * math.sin(math.radians(60 * math.exp(-(((hb - 275) / 25) ** 2))))
    )
    return math.sqrt(
        (dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)
    )


# ---- wedge geometry
STRIPS = np.array([Y, M, C, W])
SW = 4.0
DB = 1.2
RP = 0.9
HB = 0.45
SNAME = {Y: "Y", M: "M", C: "C", W: "W"}
TH = [0.0, 0.2, 0.4, 0.6, 0.8, 1.2, 1.6, 2.4, 3.2, 4.8]


def tile(mu, al, t, k, ch, N=6000, seed=None, g=G0, rp=RP, ri=RI):
    c = k * SW + SW / 2
    return topstrip(
        K,
        t,
        STRIPS,
        SW,
        DB,
        np.ascontiguousarray(mu[:, ch]),
        np.ascontiguousarray(al[:, ch]),
        g,
        rp,
        N,
        (31 + ch * 101 + k * 7 + int(t * 10) * 13) if seed is None else seed,
        ri,
        c - HB,
        c + HB,
    )


def wall1(mu, al, fil, zend, D, ch, N=20000, rb=RB, seed=None, core=-1, g=G0):
    return wallp(
        np.array(fil),
        np.array(zend, float),
        0.2,
        D,
        core,
        np.ascontiguousarray(mu[:, ch]),
        np.ascontiguousarray(al[:, ch]),
        g,
        rb,
        N,
        (11 + ch) if seed is None else seed,
        RI,
        1,
    )


# ---- measured wedge
R = json.load(open("/home/claude/fs-app/data/measurements/measurements.json"))


def wedge_meas(photos=("IMG_2796", "IMG_2797")):
    out = {}
    for r in R:
        if r["print"] != "P3C translucent black test v2" or "wedge" not in r["photo"]:
            continue
        ph = r["photo"][:8]
        if ph not in photos or r.get("measured") is None:
            continue
        sw = r["swatch"]
        import re

        m = re.match(r"wedge tile ([\d.]+) mm over (\w) strip", sw)
        m2 = re.match(r"wedge bare \(0 mm\) (\w) strip", sw)
        if m:
            t, s = float(m.group(1)), m.group(2)
        elif m2:
            t, s = 0.0, m2.group(1)
        else:
            continue
        out.setdefault((t, s), []).append(np.array(r["measured"]["lin"]))
    return {k: np.mean(v, 0) for k, v in out.items()}
