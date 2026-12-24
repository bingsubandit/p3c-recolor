import ctypes, numpy as np, json, math, os

H = os.path.dirname(os.path.abspath(__file__))
_L = ctypes.CDLL(H + "/libmcc.so")
_L.reflect.restype = ctypes.c_double
dp = np.ctypeslib.ndpointer(np.float64, flags="C")
ip = np.ctypeslib.ndpointer(np.int32, flags="C")
up = np.ctypeslib.ndpointer(np.uint32, flags="C")
_L.batch.argtypes = [
    ctypes.c_int,
    ip,
    ip,
    ip,
    dp,
    dp,
    ctypes.c_int,
    dp,
    dp,
    ctypes.c_double,
    ctypes.c_double,
    ctypes.c_int,
    up,
    ctypes.c_double,
    ctypes.c_double,
    dp,
]
BASE = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
RBACK, RI, LAYER, DEPTH = BASE["rback"], BASE["ri"], BASE["layer"], BASE["depth"]


def s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexlin(h):
    h = h.lstrip("#")
    return np.array([s2l(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4)])


def l2s(c):
    c = min(1, max(0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def linhex(l):
    return "#" + "".join("%02x" % round(l2s(x) * 255) for x in l)


M = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.072175],
        [0.0193339, 0.119192, 0.9503041],
    ]
)
WP = np.array([0.95047, 1.0, 1.08883])


def lab(lin):
    xyz = M @ np.asarray(lin, float) / WP
    e = 216 / 24389
    k = 24389 / 27
    f = np.where(xyz > e, np.cbrt(np.maximum(xyz, 0)), (k * xyz + 16) / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def linfromlab(L):
    fy = (L[0] + 16) / 116
    fx = fy + L[1] / 500
    fz = fy - L[2] / 200
    e = 216 / 24389
    k = 24389 / 27
    inv = lambda f: f**3 if f**3 > e else (116 * f - 16) / k
    xyz = np.array([inv(fx), inv(fy), inv(fz)]) * WP
    return np.linalg.solve(M, xyz)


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
    h = lambda b, a: 0 if (a == 0 and b == 0) else math.degrees(math.atan2(b, a)) % 360
    h1 = h(b1, a1p)
    h2 = h(b2, a2p)
    dL = L2 - L1
    dC = C2p - C1p
    if C1p * C2p == 0:
        dh = 0
    else:
        dh = h2 - h1
        if dh > 180:
            dh -= 360
        elif dh < -180:
            dh += 360
    dH = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
    Lb = (L1 + L2) / 2
    Cbp = (C1p + C2p) / 2
    if C1p * C2p == 0:
        hb = h1 + h2
    elif abs(h1 - h2) <= 180:
        hb = (h1 + h2) / 2
    elif h1 + h2 < 360:
        hb = (h1 + h2 + 360) / 2
    else:
        hb = (h1 + h2 - 360) / 2
    T = (
        1
        - 0.17 * math.cos(math.radians(hb - 30))
        + 0.24 * math.cos(math.radians(2 * hb))
        + 0.32 * math.cos(math.radians(3 * hb + 6))
        - 0.2 * math.cos(math.radians(4 * hb - 63))
    )
    dth = 30 * math.exp(-(((hb - 275) / 25) ** 2))
    RC = 2 * math.sqrt(Cbp**7 / (Cbp**7 + 25**7))
    SL = 1 + 0.015 * (Lb - 50) ** 2 / math.sqrt(20 + (Lb - 50) ** 2)
    SC = 1 + 0.045 * Cbp
    SH = 1 + 0.015 * Cbp * T
    RT = -math.sin(math.radians(2 * dth)) * RC
    return math.sqrt(
        (dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)
    )


BOOST, FLOOR = 3.0, 0.05


def eff_ratios(comps, ratios, dark, white):
    k = sum(r for c, r in zip(comps, ratios) if c in dark)
    if k <= 0:
        return list(ratios)
    if all(c in dark or c in white for c in comps):
        return list(ratios)
    kE = min(1, max(k, FLOOR) * BOOST)
    rest = 1 - k
    return [
        (r / k) * kE if c in dark else ((r * (1 - kE)) / rest if rest > 0 else 0)
        for c, r in zip(comps, ratios)
    ]


def stack(comps, ratios, layer):
    o = sorted(range(len(comps)), key=lambda i: comps[i])
    acc = 0
    fil = []
    z = []
    for i in o:
        acc += ratios[i] * layer
        fil.append(comps[i])
        z.append(acc)
    return fil, z


def run(jobs, mut, alb, photons, theta=90.0, rback=RBACK, ri=RI, depth=DEPTH):
    """jobs: list of (fil list (local idx into job's material arrays), zend list, layer, seed); mut/alb: (nj,nmat) arrays"""
    nj = len(jobs)
    nfs = np.array([len(j[0]) for j in jobs], np.int32)
    off = np.zeros(nj, np.int32)
    off[1:] = np.cumsum(nfs)[:-1]
    fil = np.array([f for j in jobs for f in j[0]], np.int32)
    z = np.array([v for j in jobs for v in j[1]], float)
    P = np.array([j[2] for j in jobs], float)
    seed = np.array([j[3] & 0xFFFFFFFF for j in jobs], np.uint32)
    mut = np.ascontiguousarray(mut, float)
    alb = np.ascontiguousarray(alb, float)
    out = np.zeros(nj)
    _L.batch(
        nj,
        off,
        nfs,
        fil,
        z,
        P,
        mut.shape[1],
        mut,
        alb,
        depth,
        rback,
        photons,
        seed,
        ri,
        theta,
        out,
    )
    return out


def invert(mut, target, photons, seed=5, iters=22, **kw):
    """mut,target: (nf,3). Returns albedo (nf,3) so a solo wall matches target. bisection like invertChannel."""
    nf = mut.shape[0]
    lo = np.zeros((nf, 3))
    hi = np.full((nf, 3), 0.99999)
    jobs = [([0], [LAYER], LAYER, seed + c) for i in range(nf) for c in range(3)]
    mm = mut.reshape(-1, 1)
    for it in range(iters):
        mid = np.where(lo > 0, 1 - np.sqrt((1 - lo) * (1 - hi)), (lo + hi) / 2)
        r = run(jobs, mm, mid.reshape(-1, 1), photons, **kw).reshape(nf, 3)
        below = r < target
        lo = np.where(below, mid, lo)
        hi = np.where(below, hi, mid)
    return (lo + hi) / 2


def predict(
    mixes, mut, alb, photons, dark=(), white=(), patch=True, layer=LAYER, seed=7, **kw
):
    """mixes: list of (comps(global idx), ratios[, layer]); mut/alb (nf,3). Returns (n,3) lin."""
    jobs = []
    mm = []
    aa = []
    for mx in mixes:
        comps, ratios = mx[0], mx[1]
        lay = mx[2] if len(mx) > 2 else layer
        er = eff_ratios(comps, ratios, dark, white) if patch else list(ratios)
        fil, z = stack(comps, er, lay)
        # drop zero-thickness
        for c in range(3):
            jobs.append((list(range(len(fil))), z, lay, seed + c))
            mm.append([mut[f][c] for f in fil] + [0] * (3 - len(fil)))
            aa.append([alb[f][c] for f in fil] + [0] * (3 - len(fil)))
    return run(jobs, np.array(mm), np.array(aa), photons, **kw).reshape(-1, 3)
