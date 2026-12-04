"""Joint wall + top-down wedge light-model engine (cone camera, same conventions as photofit_cone)."""

import sys, json, math, numpy as np

SP = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad"
sys.path.insert(0, SP + "/joint")
sys.path.insert(0, SP + "/models")
from kern import wallp, top


def wall(fil, zend, P, D, core, mu, al, g, Rb, N, seed, Ri):
    return wallp(fil, zend, P, D, core, mu, al, g, Rb, N, seed, Ri, 1)


import photofit_cone as PC
from common import lab_lin
from black_patch import effective_ratios

C, M, Y, K, W = 0, 1, 2, 3, 4
LH = 0.2
RI = 0.6
NW = (
    20000
)  # wall photons per channel (reciprocal estimator, exact boundaries ~ app mc.ts)
NT = 6000  # top-down photons per channel (reciprocal estimator, ~9x more efficient)
NINV = 12000
RP = 0.9  # paper under the wedge, in white-normalised units (check print: paper = 0.9)
DB = 1.2  # wedge base thickness
YB = (1.68, 3.96)
YEDGE = 6.0  # sample box distance from the K|W base boundary, tile half-depth (mm)
WALL = PC.items
BASE = np.array(PC.base)


def lab(v):
    return np.array(lab_lin(*np.clip(v, 1e-6, None)))


# ---------------- de00 ----------------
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


def de76(a, b):
    return float(np.linalg.norm(np.asarray(a) - np.asarray(b)))


# ---------------- wedge data ----------------
WD = json.load(open(SP + "/joint/wedge_lin.json"))
ROWS = [("Cyan", C), ("Magenta", M), ("Yellow", Y), ("White", W), ("Black", K)]
TH = [0.2, 0.4, 0.6, 0.8, 1.2, 1.6]


def wedge_meas(photo="p1"):
    """raw linear RGB per row: bare (vW,vK) and tiles {t:(overW,overK)}"""
    out = {}
    for nm, f in ROWS:
        r = WD[photo][nm]
        out[f] = dict(
            vW=np.array(r[0]["overW"]),
            vK=np.array(r[0]["overK"]),
            tiles={
                t: (np.array(r[i + 1]["overW"]), np.array(r[i + 1]["overK"]))
                for i, t in enumerate(TH)
            },
        )
    return out


WM = wedge_meas("p1")
# ---------------- check print + black mixes ----------------
CK_NAMES = [
    "Sky",
    "Pink",
    "Orange",
    "Leaf",
    "Purple",
    "Brown",
    "Olive",
    "Navy",
    "Forest",
    "Peach",
    "Teal",
]
CK_MIX = [
    ([0, 4], [0.25, 0.75]),
    ([1, 4], [0.2, 0.8]),
    ([1, 2], [0.3, 0.7]),
    ([0, 2], [0.35, 0.65]),
    ([0, 1], [0.4, 0.6]),
    ([0, 1, 2], [0.15, 0.35, 0.5]),
    ([0, 1, 2], [0.2, 0.1, 0.7]),
    ([0, 1, 3], [0.85, 0.1, 0.05]),
    ([0, 2, 3], [0.55, 0.4, 0.05]),
    ([1, 2, 4], [0.1, 0.3, 0.6]),
    ([0, 2], [0.8, 0.2]),
]


def _ck_lab():
    from PIL import Image, ImageOps

    def lin(c):
        c = c / 255
        return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

    im = ImageOps.exif_transpose(
        Image.open(
            "/root/.claude/uploads/c0772a2f-22fb-53b3-9406-0acb0a9f016c/36f2a2e2-image.jpg"
        )
    ).convert("RGB")
    a = np.asarray(im).astype(float)
    s = im.size[0] / 2000
    g = lambda x, yy, h=12, w=22: lin(
        np.median(
            a[
                int(yy * s) - h : int(yy * s) + h,
                max(0, int(x * s) - w) : int(x * s) + w,
            ].reshape(-1, 3),
            0,
        )
    )
    xs = [108, 268, 415, 565, 715, 860, 1012, 1160, 1310, 1465, 1615, 1765, 1915]
    v = [g(x, 1000) for x in xs]
    pw = [g(x, 1150, 20, 50) for x in xs]
    return [lab(v[i] / pw[i] * 0.9) for i in range(11)]


CK_LAB = _ck_lab()
# black-in-colour data: Y+K / K+W from print 1 (wall items), C+K / M+K from IMG_2768 (Lab, paper-normalised)
BLK = [
    ("Y+K 20%", [Y, K], [0.8, 0.2]),
    ("Y+K 33%", [Y, K], [0.67, 0.33]),
    ("Y+K 50%", [Y, K], [0.5, 0.5]),
]
BLK_LAB = {
    n: lab(it[5])
    for it in WALL
    for n in ["Y+K 20%", "Y+K 33%", "Y+K 50%"]
    if it[0] == n.replace("%", "%K")
}
for n, c, ps in (
    (
        "C",
        C,
        [(5, (19.0, -3.0, -5.2)), (20, (18.6, -1.3, -2.7)), (50, (13.3, -1.0, -0.5))],
    ),
    ("M", M, [(5, (23.5, 7.3, -4.1)), (20, (19.6, 3.1, -1.1)), (50, (8.8, -0.3, 1.1))]),
):
    for p, l in ps:
        nm = f"{n}+K {p}%"
        BLK.append((nm, [c, K], [1 - p / 100, p / 100]))
        BLK_LAB[nm] = np.array(l)
BLK = [b for b in BLK if not b[0].endswith(" 5%")] + [
    b for b in BLK if b[0].endswith(" 5%")
]


# ---------------- model ----------------
class Model:
    def __init__(s, mu, Rb, g=None, alb=None):
        s.mu = np.array(mu, float)
        s.Rb = float(Rb)
        s.g = np.zeros(5) if g is None else np.array(g, float)
        s.alb = None if alb is None else np.array(alb, float)

    def copy(s):
        return Model(
            s.mu.copy(), s.Rb, s.g.copy(), None if s.alb is None else s.alb.copy()
        )


CACHE = {}


def _wall(fil, zend, D, core, ch, m, N=NW, seed=None):
    fs = tuple(sorted(set(list(fil) + ([core] if core >= 0 else []))))
    key = (
        "w",
        tuple(fil),
        tuple(np.round(zend, 6)),
        D,
        core,
        ch,
        tuple(m.mu[fs, ch]),
        tuple(m.alb[fs, ch]),
        tuple(m.g[list(fs)]),
        m.Rb,
        N,
    )
    if key not in CACHE:
        mu = np.ascontiguousarray(m.mu[:, ch])
        al = np.ascontiguousarray(m.alb[:, ch])
        CACHE[key] = wall(
            np.array(fil),
            np.array(zend, float),
            LH,
            D,
            core,
            mu,
            al,
            m.g,
            m.Rb,
            N,
            11 + ch if seed is None else seed,
            RI,
        )
    return CACHE[key]


def _top(fs, t, side, ch, m):
    fl = tuple(sorted({K, W} | ({fs} if t > 0 else set())))
    key = (
        "t",
        fs,
        t,
        side,
        ch,
        tuple(m.mu[fl, ch]),
        tuple(m.alb[fl, ch]),
        tuple(m.g[list(fl)]),
    )
    if key not in CACHE:
        mu = np.ascontiguousarray(m.mu[:, ch])
        al = np.ascontiguousarray(m.alb[:, ch])
        lo, hi = YB if side == "W" else (-YB[1], -YB[0])
        CACHE[key] = top(
            fs if t > 0 else -1,
            t,
            K,
            W,
            DB,
            mu,
            al,
            m.g,
            RP,
            NT,
            21 + ch,
            RI,
            lo,
            hi,
            YEDGE,
        )
    return CACHE[key]


def invert(m, fs=range(5), chs=range(3)):
    if m.alb is None:
        m.alb = np.full((5, 3), 0.9)
    for f in fs:
        for ch in chs:
            key = ("inv", f, ch, m.mu[f, ch], m.g[f], m.Rb, BASE[f][ch])
            if key not in CACHE:
                lo, hi = 0.0, 0.999999
                a = m.alb.copy()
                for _ in range(24):
                    mid = (
                        1 - math.sqrt((1 - lo) * (1 - hi)) if lo > 0 else (lo + hi) / 2
                    )
                    a[f, ch] = mid
                    r = wall(
                        np.array([f]),
                        np.array([LH]),
                        LH,
                        1.2,
                        -1,
                        np.ascontiguousarray(m.mu[:, ch]),
                        np.ascontiguousarray(a[:, ch]),
                        m.g,
                        m.Rb,
                        NINV,
                        5 + ch,
                        RI,
                    )
                    if r < BASE[f][ch]:
                        lo = mid
                    else:
                        hi = mid
                CACHE[key] = (lo + hi) / 2
            m.alb[f, ch] = CACHE[key]
    return m


def stack(comps, rat):
    return PC.stack(list(comps), list(rat))


def pred_mix(m, comps, rat, patch=False, D=1.2, core=-1):
    if patch:
        rat = effective_ratios(list(comps), list(rat))
    keep = [(c, r) for c, r in zip(comps, rat) if r > 1e-9]
    fil, z = stack([c for c, _ in keep], [r for _, r in keep])
    return np.array([_wall(fil, z, D, core, ch, m) for ch in range(3)])


def pred_item(m, it):
    name, comps, rat, core, D, _ = it
    return pred_mix(m, comps, rat, False, D, core)


def pred_tile(m, f, t, side):
    return np.array([_top(f, t, side, ch, m) for ch in range(3)])


def wedge_pairs(m, photo_meas=None):
    """returns list of (f,t,side,pred_lin,meas_lin_normalised); per-row two-point normalisation with the bare tile"""
    WMx = WM if photo_meas is None else photo_meas
    Wp = pred_tile(m, K, 0, "W")
    Kp = pred_tile(m, K, 0, "K")
    out = []
    for nm, f in ROWS:
        d = WMx[f]
        vW, vK = d["vW"], d["vK"]
        for t in TH:
            for side, v in zip(("W", "K"), d["tiles"][t]):
                meas = Kp + (v - vK) / (vW - vK) * (Wp - Kp)
                out.append((f, t, side, pred_tile(m, f, t, side), meas))
    return out


# ---------------- scoring ----------------
def wall_errs(m, items=WALL):
    return [(it[0], de76(lab(pred_item(m, it)), lab(it[5]))) for it in items]


def wedge_errs(m, photo_meas=None, metric=de76):
    return [
        ((f, t, s), metric(lab(p), lab(q)))
        for f, t, s, p, q in wedge_pairs(m, photo_meas)
    ]


def wedge_contrast(m, photo_meas=None):
    """dE00 between over-W and over-K halves: model vs measured (measured normalised = same as raw up to the per-row linear map)"""
    P = wedge_pairs(m, photo_meas)
    d = {}
    for f, t, s, p, q in P:
        d[(f, t, s)] = (p, q)
    res = {}
    for nm, f in ROWS:
        res[nm] = [
            (
                de00(lab(d[(f, t, "W")][0]), lab(d[(f, t, "K")][0])),
                de00(lab(d[(f, t, "W")][1]), lab(d[(f, t, "K")][1])),
            )
            for t in TH
        ]
    return res


def ck_errs(m, patch=True):
    return [
        (CK_NAMES[i], de00(lab(pred_mix(m, c, r, patch)), CK_LAB[i]))
        for i, (c, r) in enumerate(CK_MIX)
    ]


def blk_errs(m, patch=False):
    return [
        (
            n,
            de00(lab(pred_mix(m, c, r, patch)), BLK_LAB[n]),
            lab(pred_mix(m, c, r, patch)),
            BLK_LAB[n],
        )
        for n, c, r in BLK
    ]


def shipped():
    J = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
    return Model(J["mut"], J["rback"], alb=J["albedo"])
