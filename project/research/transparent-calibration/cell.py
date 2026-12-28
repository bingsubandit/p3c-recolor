"""One finite cell of see-through plastic (box w x h, thickness t) between dividers, traced backwards from the camera
(numba). Same optics as optics.py; it answers how far the flat-layer model is off in a cell of real size.

side 0: black plastic in contact (internal reflectance side_r); side 1: smooth open side (light that leaves is lost).
floor 0: bonded, internal reflectance floor_r; 1: air gap, then a Lambert board floor_r lit through the cell only;
floor 2: the same board shining with radiance 1 (light from behind) and the front dark.
"""

import numba as nb
import numpy as np


@nb.njit(fastmath=True)
def fres(mu, n):  # from inside
    s2 = n * n * (1 - mu * mu)
    if s2 >= 1:
        return 1.0
    ct = np.sqrt(1 - s2)
    a, b = (n * mu - ct) / (n * mu + ct), (mu - n * ct) / (mu + n * ct)
    return 0.5 * (a * a + b * b)


@nb.njit
def lam():
    mu = np.sqrt(np.random.random())
    p = 2 * np.pi * np.random.random()
    s = np.sqrt(1 - mu * mu)
    return s * np.cos(p), s * np.sin(p), mu


@nb.njit(parallel=True)
def trace(
    w, h, t, mua, mus, n, side, side_r, floor, floor_r, gap, hole, read, photons, seed
):
    blocks = 64
    out = np.zeros(
        (3, blocks)
    )  # value, d/d ln(mua), d/d ln(mus) (path weights: -mua L and collisions - mus L)
    r0 = ((n - 1) / (n + 1)) ** 2
    for b in nb.prange(blocks):
        np.random.seed(seed * 1000 + b)
        acc = da = ds = 0.0
        for _ in range(photons // blocks):
            x, y = (np.random.random() - 0.5) * read, (np.random.random() - 0.5) * read
            z, ux, uy, uz, wt = 0.0, 0.0, 0.0, 1.0, 1.0  # z down
            left = -np.log(1 - np.random.random()) / mus if mus > 0 else 1e30
            path, hits = 0.0, 0
            while True:
                dx = ((w / 2 if ux > 0 else -w / 2) - x) / ux if ux != 0 else 1e30
                dy = ((h / 2 if uy > 0 else -h / 2) - y) / uy if uy != 0 else 1e30
                dz = ((t if uz > 0 else 0.0) - z) / uz if uz != 0 else 1e30
                d = min(dx, dy, dz, left)
                x, y, z = x + d * ux, y + d * uy, z + d * uz
                wt *= np.exp(-mua * d)
                path += d
                if wt < 1e-3:
                    if np.random.random() > 0.1:
                        break
                    wt *= 10
                if d == left:
                    uz = 2 * np.random.random() - 1
                    p = 2 * np.pi * np.random.random()
                    s = np.sqrt(1 - uz * uz)
                    ux, uy = s * np.cos(p), s * np.sin(p)
                    left = -np.log(1 - np.random.random()) / mus
                    hits += 1
                    continue
                left -= d
                if d == dz:
                    if uz < 0:  # top face
                        z = 0.0
                        if np.random.random() < fres(-uz, n):
                            uz = -uz
                            continue
                        if floor != 2:
                            acc += wt
                            da -= wt * mua * path
                            ds += wt * (hits - mus * path)
                        break
                    z = t
                    if floor == 0:
                        wt *= floor_r
                        ux, uy, m = lam()
                        uz = -m
                        continue
                    if np.random.random() < fres(uz, n):
                        uz = -uz
                        continue
                    ax, ay = ux * n, uy * n
                    az = np.sqrt(max(1e-12, 1 - ax * ax - ay * ay))
                    alive = True
                    while True:
                        bx, by = x + gap * ax / az, y + gap * ay / az
                        if abs(bx) > hole / 2 or abs(by) > hole / 2:
                            alive = False
                            break
                        if floor == 2:
                            acc += wt
                            da -= wt * mua * path
                            ds += wt * (hits - mus * path)
                        wt *= floor_r
                        if wt < 1e-3:
                            alive = False
                            break
                        ax, ay, az = lam()
                        x, y = bx + gap * ax / az, by + gap * ay / az
                        if abs(x) > w / 2 or abs(y) > h / 2:
                            alive = False
                            break
                        ci = np.sqrt(1 - (1 - az * az) / (n * n))
                        if np.random.random() < fres(ci, n):
                            continue
                        ux, uy, uz = ax / n, ay / n, -ci
                        break
                    if not alive:
                        break
                    continue
                if side == 0:
                    wt *= side_r
                    a, c, m = lam()
                    if d == dx:
                        ux, uy, uz = (-m if x > 0 else m), a, c
                    else:
                        ux, uy, uz = a, (-m if y > 0 else m), c
                else:
                    if d == dx:
                        if np.random.random() > fres(abs(ux), n):
                            break
                        ux = -ux
                    else:
                        if np.random.random() > fres(abs(uy), n):
                            break
                        uy = -uy
        out[:, b] = np.array([acc, da, ds]) / (photons // blocks)
    return (1 - r0) * out


def reading(*args):
    """Value and its standard error."""
    v = trace(*args)[0]
    return v.mean(), v.std() / np.sqrt(len(v) - 1)
