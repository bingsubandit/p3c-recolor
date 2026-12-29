"""Synthetic photos of the card and their fit with the endless-slab model (used by verify.py and card_walls.py)."""

import numpy as np
from scipy.optimize import least_squares

import design as d
import optics as o
import physics as ph

CARD = (0.8, 2.0, 4.0, 6.0)
ang = o.Angles()
FLOOR_IN = float(np.sum(2 * ang.w * ang.mu * ang.f))
C_OUT = (1 - ang.r0) * (1 - ang.ext) / ang.n**2


def rho(r):  # Saunderson, closed form of optics.inside_of
    return r / (C_OUT + r * FLOOR_IN)


assert abs(rho(0.85) - o.inside_of(ang, 0.85)) < 1e-4
X = np.linspace(-50, 50, len(CARD))
SD = np.array(
    [d.SD_A] * 3
    + [d.SD_S, d.CLOUD_SLOPE, d.FIRST_LAYER, d.R_WHITE, d.R_BLACK]
    + [2, 2, 2, d.GRADIENT, d.VEIL] * 2
    + [1] * 3
)
MID = np.array(
    [0.5 * np.log(ph.BASE * (ph.BASE + 2))] * 3
    + [0.5 * np.log(ph.SCATTER[0] * ph.SCATTER[-1])]
    + [0] * 17
)


def physics(p):
    a, s = np.exp(p[:3]), np.exp(p[3] + p[4] * np.array([1, 0, -1]))
    k = len(CARD)
    lay = o.layer(ang, np.repeat(a, k), np.repeat(s, k), np.tile(CARD, 3) + p[5])
    one = np.ones(3 * k)
    rk, rw = o.BACK_K * np.exp(p[7]), o.BACK_W * np.exp(p[6])
    vals = [
        o.front(ang, lay, o.lambert_inside(ang, rho(rk) * one)),
        o.front(ang, lay, o.lambert_inside(ang, min(rho(rw), 0.999) * one)),
        o.back(ang, lay, 0.85 * one),
        o.front(ang, lay, o.air_board(ang, 0.85 * one)),
    ]
    return [v.reshape(3, k).T for v in vals], rk, rw


def photos(ph_vals, p, behind):
    (vk, vw, vt, vd), rk, rw = ph_vals
    e, g, v = np.exp(p[8:11]), p[11], p[12]
    xr = np.array([-55, 0, 55])
    light = lambda s, x: o.lab(s * e * np.exp(g * x / 100)[:, None] + v)
    out = [
        light(vk, X),
        light(vw, X),
        light(np.full((3, 3), rk), xr),
        light(np.full((3, 3), rw), xr),
    ]
    if behind:
        b, g2, v2, room = np.exp(p[13:16]), p[16], p[17], d.ROOM * np.exp(p[18:21])
        light2 = lambda s, x: o.lab(s * b * np.exp(g2 * x / 100)[:, None] + v2)
        out += [
            light2(vt + room * vd, X),
            light2(np.full((3, 3), rk) * room, xr),
            light2(np.full((3, 3), rw) * room, xr),
            light2(np.ones((2, 3)) + room * 0.85, xr[[0, 2]]),
        ]
    return np.concatenate(out).ravel()


def fit(y, behind, start):
    def res(p):
        return np.concatenate(
            [(photos(physics(p), p, behind) - y) / d.NOISE, (p - MID) / SD]
        )

    def jac(p):
        base, r0 = physics(p), None
        r0 = photos(base, p, behind)
        cols = []
        for i in range(len(p)):
            q = p.copy()
            q[i] += 1e-4
            cols.append((photos(physics(q) if i < 8 else base, q, behind) - r0) / 1e-4)
        return np.vstack([np.array(cols).T / d.NOISE, np.diag(1 / SD)])

    return least_squares(
        res, start, jac, method="trf", max_nfev=40, xtol=1e-5, ftol=1e-6
    ).x


def shown_error(fi, p):
    _, a, s = ph.FILAMENTS[fi]
    err = []
    for t in d.SHOWN_T:
        cols = []
        for aa, ss in (
            (np.array(a), np.full(3, s)),
            (np.exp(p[:3]), np.exp(p[3] + p[4] * np.array([1, 0, -1]))),
        ):
            lay = o.layer(ang, aa, ss, t)
            cols.append(
                o.lab(
                    np.array(
                        [
                            o.front(ang, lay, o.air_board(ang, np.full(3, 0.85))),
                            o.front(ang, lay, o.air_board(ang, np.full(3, 0.022))),
                            o.back(ang, lay, np.full(3, 0.85)),
                        ]
                    )
                )
            )
        err += list(o.de00(*cols))
    return np.array(err)
