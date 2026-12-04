"""Parameterised light model + feature specs for the calibration-print design study."""

import json, math, numpy as np, zlib
from cpk import run

C, M, Y, K, W = 0, 1, 2, 3, 4
FN = "CMYKW"
J = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
# ---- parameters ----
PN = [f'lmu_{FN[f]}{"rgb"[c]}' for f in range(5) for c in range(3)] + [
    f'lalb_{FN[f]}{"rgb"[c]}' for f in range(5) for c in range(3)
]
PN += [f"g_{FN[f]}" for f in range(5)] + ["Ri", "Rb", "dK", "hW", "hC", "dC"]
PN += ["gamF", "gamT", "gamB", "sWall", "sRoof", "sTop"]
IX = {n: i for i, n in enumerate(PN)}
NP = len(PN)
NUIS = [IX[n] for n in ["gamF", "gamT", "gamB", "sWall", "sRoof", "sTop"]]


def logit(p):
    return math.log(p / (1 - p))


def base_theta(variant=1):
    mu = np.array(J["mut"], float)
    al = np.clip(np.array(J["albedo"], float), 1e-4, 1 - 1e-5)
    if variant == 1:  # nudged toward the top-down wedge (M less translucent, Y more translucent at depth)
        mu[M] *= 1.6
        mu[Y] *= 0.7
    th = np.zeros(NP)
    th[0:15] = np.log(mu).ravel()
    th[15:30] = np.vectorize(logit)(al).ravel()
    th[30:35] = [0.1, 0.1, 0.3, 0.3, 0.1]
    th[IX["Ri"]] = 0.6
    th[IX["Rb"]] = 0.9
    th[IX["dK"]] = 0.002
    th[IX["hW"]] = 0.1
    th[IX["hC"]] = 0.3
    th[IX["dC"]] = 0.002
    th[IX["gamF"]] = th[IX["gamT"]] = th[IX["gamB"]] = 1.0
    return th


PRIOR_SD = np.array(
    [0.7] * 15
    + [1.5] * 15
    + [0.25] * 5
    + [0.15, 0.08, 0.004, 0.3, 0.3, 0.004]
    + [0.1, 0.1, 0.1, 0.02, 0.02, 0.02]
)
FD = np.array(
    [0.25] * 15
    + [0.3] * 15
    + [0.08] * 5
    + [0.05, 0.03, 0.0015, 0.08, 0.08, 0.0015]
    + [0] * 6
)
LO = np.array(
    [-9] * 30
    + [-0.3] * 5
    + [0.2, 0.5, 0.0, 0.0, 0.0, 0.0]
    + [0.5, 0.5, 0.5, -0.1, -0.1, -0.1]
)
HI = np.array(
    [9] * 30
    + [0.8] * 5
    + [0.85, 0.99, 0.03, 1.0, 1.0, 0.03]
    + [1.5, 1.5, 1.5, 0.1, 0.1, 0.1]
)


def optics(th):
    mu = np.exp(th[0:15]).reshape(5, 3)
    al = 1 / (1 + np.exp(-th[15:30].reshape(5, 3)))
    g = th[30:35].copy()
    return mu, al, g


# ---- recipe -> materials ----
def materials(th, comps, ratios, P, ch):
    """returns fil(material idx per sublayer, bottom->top), zend, mut, alb, g (per material, this channel)"""
    mu, al, g = optics(th)
    comps = list(comps)
    r = np.array(ratios, float)
    mut = list(mu[:, ch])
    alb = list(al[:, ch])
    gg = list(g)
    if len(comps) > 1:
        dK = th[IX["dK"]]
        dC = th[IX["dC"]]
        add = np.zeros(len(comps))
        for i, c in enumerate(comps):
            if c == K:
                add[i] = dK / P
            elif c != W and r[i] < 0.5:
                add[i] = dC / P
        if add.sum() > 0:
            r = r + add
            r = r / r.sum()
        if K in comps:
            iK = comps.index(K)
            rK = r[iK]
            partners = [c for c in comps if c != K]
            h = th[IX["hW"]] if all(c == W for c in partners) else th[IX["hC"]]
            h = min(max(h, 0.0), 1.0)
            if h > 0 and rK < 1:
                film = (1 - h) * rK
                phi = (
                    h * rK / (1 - film)
                )  # volume fraction of dispersed K in the other sublayers
                muaK = mu[K, ch] * (1 - al[K, ch])
                musK = mu[K, ch] * al[K, ch]
                newc = []
                for i, c in enumerate(comps):
                    if c == K:
                        newc.append(K)
                        continue
                    mua = mu[c, ch] * (1 - al[c, ch]) * (1 - phi) + phi * muaK
                    mus = mu[c, ch] * al[c, ch] * (1 - phi) + phi * musK
                    mut.append(mua + mus)
                    alb.append(mus / (mua + mus))
                    gg.append(
                        (mu[c, ch] * al[c, ch] * (1 - phi) * g[c] + phi * musK * g[K])
                        / mus
                    )
                    newc.append(len(mut) - 1)
                rr = r.copy()
                rr[iK] = film
                rr = rr / rr.sum()
                o = sorted(range(len(comps)), key=lambda i: comps[i])
                fil = [newc[i] for i in o]
                z = np.cumsum([rr[i] * P for i in o])
                return np.array(fil), z, np.array(mut), np.array(alb), np.array(gg)
    o = sorted(range(len(comps)), key=lambda i: comps[i])
    fil = [comps[i] for i in o]
    z = np.cumsum([r[i] * P for i in o])
    return np.array(fil), z, np.array(mut), np.array(alb), np.array(gg)


# ---- raw spec ----
# spec tuple: (comps, ratios, P, theta, Dm, core, Dc, psi, trans)
def raw(th, spec, ch, N=8000, seed=None):
    comps, ratios, P, theta, Dm, core, Dc, psi, trans = spec
    fil, z, mut, alb, gg = materials(th, comps, ratios, P, ch)
    if seed is None:
        seed = (zlib.crc32(repr(spec).encode()) + ch * 7919) % (2**31)
    z = z.copy()
    z[-1] = P
    return run(
        float(theta),
        float(P),
        float(Dm),
        fil.astype(np.int64),
        z,
        int(core),
        float(Dc),
        float(th[IX["Rb"]]),
        np.ascontiguousarray(mut),
        np.ascontiguousarray(alb),
        np.ascontiguousarray(gg),
        float(th[IX["Ri"]]),
        float(psi),
        int(trans),
        N,
        seed,
    )


def affects(spec, pi):
    """does parameter pi change raw(spec) (any channel)? returns set of channels"""
    comps, ratios, P, theta, Dm, core, Dc, psi, trans = spec
    fs = set(comps) | ({core} if core >= 0 else set())
    n = PN[pi]
    if n.startswith("lmu_") or n.startswith("lalb_"):
        f = FN.index(n[-2])
        c = "rgb".index(n[-1])
        if f in fs:
            return {c}
        # dispersed K enters partner materials
        return set()
    if n.startswith("g_"):
        return {0, 1, 2} if FN.index(n[-1]) in fs else set()
    if n in ("Ri", "Rb"):
        return {0, 1, 2}
    if n == "dK":
        return {0, 1, 2} if (K in comps and len(comps) > 1) else set()
    if n == "hW":
        return (
            {0, 1, 2}
            if (K in comps and len(comps) > 1 and all(c in (K, W) for c in comps))
            else set()
        )
    if n == "hC":
        return (
            {0, 1, 2}
            if (K in comps and len(comps) > 1 and not all(c in (K, W) for c in comps))
            else set()
        )
    if n == "dC":
        return (
            {0, 1, 2}
            if (
                len(comps) > 1
                and any(c not in (K, W) and r < 0.5 for c, r in zip(comps, ratios))
            )
            else set()
        )
    return set()


# ---- colour ----
def lab(v):
    r, g, b = np.clip(v, 1e-6, None)
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Yy = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(X / 0.95047), f(Yy), f(Z / 1.08883)
    return np.array([116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)])
