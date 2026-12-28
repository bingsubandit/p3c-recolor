"""Flat-layer optics of a see-through plastic, solved exactly by adding-doubling (numpy, batched).

Isotropic scattering, smooth Fresnel surfaces, one index for all plastics (bonded plastics have no surface between
them), camera along the normal, gloss left out (its mirror direction is dark in the photo protocol). Same problem as
tools/cardrender/cycles/exact.py, plus floors, an air gap, layer stacks and light from behind. Lengths mm.

Radiance vectors run over Gauss points in the cosine, split at the critical angle, with the normal added at weight 0.
"""

import numpy as np

N_PLA = 1.445 + 4892 / 589**2  # app/src/lib/genericOptics.ts, Hutchinson et al. 2006
BACK_K, BACK_W = 0.022, 0.85  # board reflectances, app/src/lib/lightmodel/v2/opacity.ts


def fresnel_inside(mu, n):
    s2 = n * n * (1 - mu * mu)
    out = np.ones_like(mu)
    ok = s2 < 1
    ct = np.sqrt(1 - s2[ok])
    rs = (n * mu[ok] - ct) / (n * mu[ok] + ct)
    rp = (mu[ok] - n * ct) / (mu[ok] + n * ct)
    out[ok] = 0.5 * (rs**2 + rp**2)
    return out


class Angles:
    def __init__(self, n=N_PLA, streams=12):
        self.n = n
        crit = np.sqrt(1 - 1 / n**2)
        x, w = np.polynomial.legendre.leggauss(streams)
        x, w = (x + 1) / 2, w / 2
        self.mu = np.concatenate([crit * x, crit + (1 - crit) * x, [1.0]])
        self.w = np.concatenate([crit * w, (1 - crit) * w, [0.0]])
        self.f = fresnel_inside(self.mu, n)
        self.m = len(self.mu)
        # diffuse light in air on the outside of the surface: reflected share
        inside = self.mu > crit
        self.ext = float(np.sum((2 * n * n * self.w * self.mu * self.f)[inside]))
        self.r0 = ((n - 1) / (n + 1)) ** 2


def layer(ang, mua, mus, d, doublings=22):
    """R, T (batch, m, m) of layers with absorption mua, scattering mus (1/mm) and thickness d (batched)."""
    mua, mus, d = (np.atleast_1d(np.asarray(v, float)) for v in (mua, mus, d))
    mua, mus, d = np.broadcast_arrays(mua, mus, d)
    m, eye = ang.m, np.eye(ang.m)
    st = np.maximum(mua + mus, 1e-9)
    h = (st * d / 2**doublings)[:, None, None]
    sc = (mus / st)[:, None, None] / 2 * np.tile(ang.w, (m, 1))
    a = (eye - sc) / ang.mu[:, None]
    b = sc / ang.mu[:, None]
    p, q = eye + h / 2 * a, h / 2 * b
    pm = eye - h / 2 * a
    system = np.block([[p, -q], [-q, p]])
    given = np.block([[pm, q], [q, pm]])
    both = np.linalg.solve(system, given)
    t, r = both[:, :m, :m], both[:, :m, m:]
    for _ in range(doublings):
        step = np.linalg.solve(np.swapaxes(eye - r @ r, 1, 2), np.swapaxes(t, 1, 2))
        step = np.swapaxes(step, 1, 2)
        r, t = r + step @ r @ t, step @ t
    return (
        r,
        t,
        r,
        t,
    )  # reflect from above, down through, reflect from below, up through


def add(ang, top, bot):
    """Two layers in optical contact, top over bot; each (R from above, T down, R from below, T up)."""
    eye = np.eye(ang.m)
    ra, ta, rb, tb = top
    sa, ua, sb, ub = bot
    g = np.linalg.inv(eye - rb @ sa)
    k = np.linalg.inv(eye - sa @ rb)
    return ra + tb @ sa @ g @ ta, ua @ g @ ta, sb + ua @ rb @ k @ ub, tb @ k @ ub


def lambert_inside(ang, rho):
    """Floor bonded to the plastic, reflecting the share rho of the light inside it (batched)."""
    rho = np.atleast_1d(rho)[:, None, None]
    return rho * np.tile(2 * ang.w * ang.mu, (ang.m, 1))


def air_board(ang, r):
    """Smooth lower face, thin air gap, Lambert board of reflectance r (batched)."""
    r = np.atleast_1d(r)
    down = 2 * ang.w * ang.mu * (1 - ang.f)
    up = ang.n**2 * (1 - ang.f)
    gain = (r / (1 - r * ang.ext))[:, None, None]
    return np.diag(ang.f) + gain * np.outer(up, down)


def front(ang, lay, floor):
    """Reflectance seen along the normal under a uniform sky, relative to a perfect white."""
    r, t, rb, tb = lay
    eye, f = np.eye(ang.m), np.diag(ang.f)
    total = r + tb @ floor @ np.linalg.inv(eye - rb @ floor) @ t
    source = ang.n**2 * (1 - ang.f)
    down = np.linalg.solve(
        eye - f @ total, np.broadcast_to(source[:, None], (len(r), ang.m, 1))
    )
    return (1 - ang.r0) / ang.n**2 * (total @ down)[:, -1, 0]


def back(ang, lay, rd):
    """Light from a Lambert screen of reflectance rd behind an air gap, relative to the bare screen."""
    r, t, rb, tb = lay
    eye, f = np.eye(ang.m), np.diag(ang.f)
    rd = np.atleast_1d(rd)
    floor = air_board(ang, rd)
    # the screen's own light, with what the lower face sends back to the screen (external reflection, rd)
    lit = (1 / (1 - rd * ang.ext))[:, None, None] * (ang.n**2 * (1 - ang.f))[
        None, :, None
    ]
    # up at the bottom: u = lit + floor d_b ; d_b = rb u + t d_t ; top: up = tb u + r d_t ; d_t = f up
    m = ang.m
    d_from_u = np.linalg.solve(eye - rb @ floor, rb @ lit)
    u0 = lit + floor @ d_from_u
    # response at the top to light coming down from the top face
    total = r + tb @ floor @ np.linalg.inv(eye - rb @ floor) @ t
    up = np.linalg.solve(eye - total @ f, tb @ u0)
    assert up.shape[1] == m
    return (1 - ang.r0) / ang.n**2 * up[:, -1, 0]


def bare_bonded(ang, rho):
    """What a photo shows of the bare floor material: rho seen through its own surface (Saunderson)."""
    nothing = layer(ang, 0.0, 0.0, 1e-6)
    return front(
        ang,
        tuple(
            np.broadcast_to(x, (len(np.atleast_1d(rho)), ang.m, ang.m)) for x in nothing
        ),
        lambert_inside(ang, rho),
    )


def inside_of(ang, r_air):
    """Inverse of bare_bonded by bisection (monotone)."""
    lo, hi = 0.0, 1.0
    for _ in range(50):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if bare_bonded(ang, mid)[0] < r_air else (lo, mid)
    return (lo + hi) / 2


M = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ]
)


def lab(rgb):
    """CIELAB of linear RGB (last axis), white = (1, 1, 1)."""
    x = np.maximum(np.asarray(rgb) @ M.T / M.sum(1), 0)
    f = np.where(
        x > (6 / 29) ** 3,
        np.cbrt(np.maximum(x, 1e-12)),
        x / (3 * (6 / 29) ** 2) + 4 / 29,
    )
    return np.stack(
        [
            116 * f[..., 1] - 16,
            500 * (f[..., 0] - f[..., 1]),
            200 * (f[..., 1] - f[..., 2]),
        ],
        -1,
    )


def de00(p, q):
    """CIEDE2000 (Sharma et al. 2005)."""
    L1, a1, b1 = np.moveaxis(np.asarray(p, float), -1, 0)
    L2, a2, b2 = np.moveaxis(np.asarray(q, float), -1, 0)
    cb = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    g = 0.5 * (1 - np.sqrt(cb**7 / (cb**7 + 25.0**7)))
    a1, a2 = (1 + g) * a1, (1 + g) * a2
    c1, c2 = np.hypot(a1, b1), np.hypot(a2, b2)
    h1, h2 = np.degrees(np.arctan2(b1, a1)) % 360, np.degrees(np.arctan2(b2, a2)) % 360
    dh = (h2 - h1 + 180) % 360 - 180
    dH = 2 * np.sqrt(c1 * c2) * np.sin(np.radians(dh / 2))
    Lm, cm = (L1 + L2) / 2, (c1 + c2) / 2
    hm = np.where(np.abs(h1 - h2) > 180, (h1 + h2 + 360) / 2, (h1 + h2) / 2)
    T = (
        1
        - 0.17 * np.cos(np.radians(hm - 30))
        + 0.24 * np.cos(np.radians(2 * hm))
        + 0.32 * np.cos(np.radians(3 * hm + 6))
        - 0.2 * np.cos(np.radians(4 * hm - 63))
    )
    sl = 1 + 0.015 * (Lm - 50) ** 2 / np.sqrt(20 + (Lm - 50) ** 2)
    sc, sh = 1 + 0.045 * cm, 1 + 0.015 * cm * T
    rt = (
        -2
        * np.sqrt(cm**7 / (cm**7 + 25.0**7))
        * np.sin(np.radians(60 * np.exp(-((((hm - 275) % 360) / 25) ** 2))))
    )
    x, y, z = (L2 - L1) / sl, (c2 - c1) / sc, dH / sh
    return np.sqrt(np.maximum(x * x + y * y + z * z + rt * y * z, 0))
