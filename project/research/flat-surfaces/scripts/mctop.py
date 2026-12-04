"""Top-down Monte Carlo for a flat FDM top surface.
z points DOWN into the part (z=0 is the top surface). Layers k occupy zb[k]..zb[k+1];
each layer has a periodic XY pattern pat[k, ix, iy] (filament index) with cell size cx, cy.
Below zb[-1] a mirror reflects with prob Rback (same convention as the wall model mc3c).
Diffuse (cosine) illumination, Fresnel-ish constant internal reflection Ri at the top,
detection inside a cone (same COSC normalisation as mc3c -> output ~ linear RGB, white-normalised).
"""

import numpy as np, numba, math, json

COSC = math.cos(math.radians(19.47))
M = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
MUT = np.array(M["mut"])
ALB = np.array(M["albedo"])
RBACK = M["rback"]
RI = M["ri"]
C, Mg, Y, K, W = 0, 1, 2, 3, 4
NAMES = "CMYKW"


@numba.njit(cache=True)
def _run(zb, pat, cx, cy, mut, alb, Rback, Ri, N, seed, nbx, nby):
    np.random.seed(seed)
    L = zb.shape[0] - 1
    nx = pat.shape[1]
    ny = pat.shape[2]
    Px = nx * cx
    Py = ny * cy
    zmax = zb[L]
    mumax = 0.0
    for f in range(mut.shape[0]):
        if mut[f] > mumax:
            mumax = mut[f]
    hist = np.zeros((nbx, nby))
    tot = 0.0
    for n in range(N):
        x = np.random.random() * Px
        y = np.random.random() * Py
        z = 0.0
        u1 = np.random.random()
        ph = 2 * math.pi * np.random.random()
        uz = math.sqrt(u1)
        r = math.sqrt(1 - u1)
        ux = r * math.cos(ph)
        uy = r * math.sin(ph)
        w = 1.0
        for step in range(500000):
            s = -math.log(1.0 - np.random.random()) / mumax
            z1 = z + uz * s
            if z1 < 0.0:
                # reach top surface
                t = -z / uz
                x += ux * t
                y += uy * t
                z = 0.0
                if np.random.random() < Ri:
                    uz = -uz
                    continue
                if -uz > COSC:
                    tot += w
                    bx = int(((x % Px) / Px) * nbx)
                    by = int(((y % Py) / Py) * nby)
                    if bx >= nbx:
                        bx = nbx - 1
                    if by >= nby:
                        by = nby - 1
                    hist[bx, by] += w
                break
            if z1 > zmax:
                t = (zmax - z) / uz
                x += ux * t
                y += uy * t
                z = zmax
                if np.random.random() < Rback:
                    uz = -uz
                    continue
                break
            x += ux * s
            y += uy * s
            z = z1
            k = 0
            while k < L - 1 and z >= zb[k + 1]:
                k += 1
            ix = int((x % Px) / cx)
            iy = int((y % Py) / cy)
            if ix >= nx:
                ix = nx - 1
            if iy >= ny:
                iy = ny - 1
            f = pat[k, ix, iy]
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-3:
                if np.random.random() < 0.1:
                    w *= 10
                else:
                    break
            cz = 2 * np.random.random() - 1
            ph = 2 * math.pi * np.random.random()
            sz = math.sqrt(1 - cz * cz)
            uz = cz
            ux = sz * math.cos(ph)
            uy = sz * math.sin(ph)
    norm = N * (1 - COSC * COSC)
    return tot / norm, hist / norm * nbx * nby


def run(zb, pat, cx=1.0, cy=1.0, N=40000, seed=1, nbx=1, nby=1, depth=1.2):
    """returns linear RGB (3,), hist (3,nbx,nby)"""
    zb = np.asarray(zb, float)
    pat = np.asarray(pat, np.int64)
    if pat.ndim == 1:
        pat = pat[:, None, None]
    out = np.zeros(3)
    H = np.zeros((3, nbx, nby))
    for c in range(3):
        t, h = _run(
            zb,
            pat,
            cx,
            cy,
            MUT[:, c].copy(),
            ALB[:, c].copy(),
            RBACK,
            RI,
            N,
            seed + c,
            nbx,
            nby,
        )
        out[c] = t
        H[c] = h
    return out, H


def slab(layers, depth=1.2, fill=W):
    """layers: list of (filament, thickness) from the TOP down; remainder to depth filled with `fill`."""
    zb = [0.0]
    pat = []
    for f, t in layers:
        zb.append(zb[-1] + t)
        pat.append(f)
    if zb[-1] < depth - 1e-9:
        zb.append(depth)
        pat.append(fill)
    return zb, pat


# colour helpers
def lab(rgb):
    r, g, b = [max(0.0, v) for v in rgb]
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(X / 0.95047), f(Y), f(Z / 1.08883)
    return np.array((116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)))


def de(a, b):
    return float(np.linalg.norm(lab(a) - lab(b)))


def srgb(rgb):
    g = lambda c: 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055
    return [min(1, max(0, g(max(0, c)))) for c in rgb]
