"""3D rectilinear-cell Monte Carlo with the v2 kernel's physics (isotropic g=0, constant internal reflectance Ri at
every solid->air and solid->gap boundary, specular; entry in the 19.47 deg camera cone by reciprocity; every escape
through the outer surface counted; Lambert paper below z=0; implicit capture + roulette).
Geometry = union of axis-aligned boxes painted in order on a rectilinear grid (exact for box geometry).
Materials: 0 outside air (escape), 1 internal gap (cavity), >=2 solids."""

import math, numpy as np, numba

COSC = math.cos(math.radians(19.47))
SIN2 = 1 - COSC * COSC


class Geo:
    def __init__(self, lo, hi, periodic=(False, False, False)):
        self.lo, self.hi, self.per = lo, hi, periodic
        self.boxes = []

    def box(self, x0, x1, y0, y1, z0, z1, m):
        if x1 > x0 and y1 > y0 and z1 > z0:
            self.boxes.append((x0, x1, y0, y1, z0, z1, m))

    def build(self):
        E = []
        for a in range(3):
            s = {round(self.lo[a], 6), round(self.hi[a], 6)}
            for b in self.boxes:
                for v in (b[2 * a], b[2 * a + 1]):
                    if self.lo[a] < v < self.hi[a]:
                        s.add(round(v, 6))
            E.append(np.array(sorted(s)))
        n = [len(e) - 1 for e in E]
        mat = np.zeros(n, np.int8)
        c = [0.5 * (e[1:] + e[:-1]) for e in E]
        for x0, x1, y0, y1, z0, z1, m in self.boxes:
            ix = (c[0] > x0) & (c[0] < x1)
            iy = (c[1] > y0) & (c[1] < y1)
            iz = (c[2] > z0) & (c[2] < z1)
            mat[np.ix_(ix, iy, iz)] = m
        nm = max(n)
        EE = np.full((3, nm + 1), np.inf)
        for a in range(3):
            EE[a, : n[a] + 1] = E[a]
        return EE, np.array(n, np.int64), mat, np.array(self.per, np.bool_)


@numba.njit(cache=True)
def _find(E, n, v):
    lo, hi = 0, n - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if E[mid] <= v:
            lo = mid
        else:
            hi = mid - 1
    return lo


@numba.njit(cache=True)
def run(E, n, mat, per, mu, alb, ri, rp, rects, nb, N, seed):
    """rects: [k, 9] = axis, sign(inward), plane c, u-axis, u0, u1, v-axis, v0, v1. Tallies per rect, u-bin and exit
    face (2*axis + 1 if the exit is towards +axis)."""
    np.random.seed(seed)
    nr = rects.shape[0]
    esc = np.zeros((nr, nb, 6))
    cnt = np.zeros((nr, nb))
    lost = 0.0
    p = np.zeros(3)
    d = np.zeros(3)
    idx = np.zeros(3, np.int64)
    for r in range(nr):
        ax = int(rects[r, 0])
        sg = rects[r, 1]
        cpl = rects[r, 2]
        ua = int(rects[r, 3])
        u0 = rects[r, 4]
        u1 = rects[r, 5]
        va = int(rects[r, 6])
        v0 = rects[r, 7]
        v1 = rects[r, 8]
        for it in range(N):
            fu = np.random.random()
            b = min(nb - 1, int(fu * nb))
            p[ua] = u0 + (u1 - u0) * fu
            p[va] = v0 + (v1 - v0) * np.random.random()
            p[ax] = cpl + sg * 1e-7
            s2 = SIN2 * np.random.random()
            c0 = math.sqrt(1 - s2)
            r0 = math.sqrt(s2)
            ph = 2 * math.pi * np.random.random()
            d[ax] = sg * c0
            d[ua] = r0 * math.cos(ph)
            d[va] = r0 * math.sin(ph)
            for a in range(3):
                idx[a] = _find(E[a], n[a] + 1, p[a])
            cnt[r, b] += 1
            w = 1.0
            tau = -math.log(1 - np.random.random())
            for step in range(2000000):
                m = mat[idx[0], idx[1], idx[2]]
                mt = mu[m]
                tb = 1e30
                ab = -1
                for a in range(3):
                    if d[a] > 0:
                        t = (E[a, idx[a] + 1] - p[a]) / d[a]
                    elif d[a] < 0:
                        t = (E[a, idx[a]] - p[a]) / d[a]
                    else:
                        t = 1e30
                    if t < tb:
                        tb = t
                        ab = a
                if tb < 0:
                    tb = 0.0
                if mt * tb > tau:
                    t = tau / mt
                    for a in range(3):
                        p[a] += d[a] * t
                    w *= alb[m]
                    if w < 0.01:
                        if np.random.random() < 0.1:
                            w *= 10
                        else:
                            w = 0.0
                            break
                    ct = 2 * np.random.random() - 1
                    st = math.sqrt(1 - ct * ct)
                    ph = 2 * math.pi * np.random.random()
                    d[0] = st * math.cos(ph)
                    d[1] = st * math.sin(ph)
                    d[2] = ct
                    tau = -math.log(1 - np.random.random())
                    continue
                tau -= mt * tb
                for a in range(3):
                    if a != ab:
                        p[a] += d[a] * tb
                up = d[ab] > 0
                p[ab] = E[ab, idx[ab] + 1] if up else E[ab, idx[ab]]
                ni = idx[ab] + (1 if up else -1)
                wrap = False
                if ni < 0 or ni >= n[ab]:
                    if per[ab]:
                        wrap = True
                        ni = 0 if up else n[ab] - 1
                    elif ab == 2 and not up:
                        # paper under the base
                        if np.random.random() < rp:
                            cc = math.sqrt(np.random.random())
                            ss = math.sqrt(1 - cc * cc)
                            ph = 2 * math.pi * np.random.random()
                            d[2] = cc
                            d[0] = ss * math.cos(ph)
                            d[1] = ss * math.sin(ph)
                            continue
                        w = 0.0
                        break
                    else:
                        lost += w
                        w = 0.0
                        break
                jj0 = idx[0]
                jj1 = idx[1]
                jj2 = idx[2]
                if ab == 0:
                    jj0 = ni
                elif ab == 1:
                    jj1 = ni
                else:
                    jj2 = ni
                mb = mat[jj0, jj1, jj2]
                if m >= 2 and (mb == 0 or mb == 1):
                    if np.random.random() < ri:
                        d[ab] = -d[ab]
                        continue
                    if mb == 0:
                        esc[r, b, 2 * ab + (1 if up else 0)] += w
                        w = 0.0
                        break
                elif m == 1 and mb == 0:
                    lost += w
                    w = 0.0
                    break
                idx[ab] = ni
                if wrap:
                    p[ab] = E[ab, 0] if up else E[ab, n[ab]]
    return esc, cnt, lost


def lab(rgb):
    rgb = np.asarray(rgb, float)
    M = np.array(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.0721750],
            [0.0193339, 0.1191920, 0.9503041],
        ]
    )
    X = M @ rgb
    Wn = M @ np.ones(3)
    t = X / Wn
    f = np.where(t > (6 / 29) ** 3, np.cbrt(t), t / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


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
            else (h2 - h1 - 360 if h2 > h1 else h2 - h1 + 360)
        )
    )
    dH = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
    Lb = (L1 + L2) / 2
    Cbp = (C1p + C2p) / 2
    if C1p * C2p == 0:
        hb = h1 + h2
    elif abs(h1 - h2) <= 180:
        hb = (h1 + h2) / 2
    else:
        hb = (h1 + h2 + 360) / 2 if h1 + h2 < 360 else (h1 + h2 - 360) / 2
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
        * math.sin(math.radians(60 * math.exp(-(((hb - 275) / 25) ** 2))))
        * math.sqrt(Cbp**7 / (Cbp**7 + 25**7))
    )
    return math.sqrt(
        (dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)
    )


def dE(r1, r2):
    return de00(lab(r1), lab(r2))
