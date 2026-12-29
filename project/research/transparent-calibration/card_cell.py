"""Cells of a card as printed, traced backwards from the camera (numba): rows of cells whose floors alternate, side walls
that send light back and let some through, a rough front. Extends cell.py; its checks are in card_walls.py.

wall_r, wall_t: share of the light meeting a wall from inside the plastic that comes back / reaches the next cell, both
Lambert; wall_t = -1: no wall, the plastic runs on. floor_a, floor_b: this row's floor and the neighbour rows' (bonded,
reflectance inside the plastic); -1: open, smooth or rough lower face, then a Lambert screen of reflectance `screen`
`gap` below, seen through the open cells only. behind: the screen shines (radiance 1) and the front is dark.
rough_top, rough_low: Beckmann roughness of the faces to air (0 smooth), multiple scattering by the random walk of Heitz
et al. 2016 (Multiple-scattering microfacet BSDFs with the Smith model) with heights uniform on -1 to 1.
"""

from math import erf, exp, inf, pi, sqrt

import numba as nb
import numpy as np

from cell import fres, lam


@nb.njit
def next_height(c, h, alpha):
    """Height of the next facet met from height h along a direction with cosine c to the outward normal; inf: none."""
    u = np.random.random()
    here = min(1.0, max(0.0, 0.5 * (h + 1)))
    if c > 0.9999:
        return inf
    if c < -0.9999:
        return 2 * u * here - 1
    if abs(c) < 1e-4:
        return h
    a = c / sqrt(1 - c * c) / alpha
    smith = 0.5 * (erf(a) - 1) + exp(-a * a) / (2 * sqrt(pi) * a)
    if c > 0 and u > 1 - here**smith:
        return inf
    return 2 * min(1.0, max(0.0, here / (1 - u) ** (1 / smith))) - 1


@nb.njit
def rough(dn, da, db, inside, alpha, n):
    """dn along the outward normal. Returns the direction after the surface and whether it is inside."""
    sd = alpha / np.sqrt(2)
    h = 1.0  # above the highest facet, on the ray's own side
    while True:
        side = 1.0 if inside else -1.0
        h = next_height(-side * dn, h, alpha)
        if h == inf:
            return dn, da, db, inside
        bound = abs(dn) + 4 * sd * np.hypot(da, db)
        while True:
            m = sd * np.sqrt(-2 * np.log(1 - np.random.random()))
            p = 2 * np.pi * np.random.random()
            sa, sb = m * np.cos(p), m * np.sin(p)
            q = side * (dn - sa * da - sb * db)
            if np.random.random() * bound < q:
                break
        l = np.sqrt(1 + sa * sa + sb * sb)
        ci = q / l
        mn, ma, mb = side / l, -side * sa / l, -side * sb / l
        e = n if inside else 1 / n
        ct2 = 1 - e * e * (1 - ci * ci)
        f = 1.0
        if ct2 > 0:
            # the reflectance is the same from both sides of the facet
            f = fres(ci, n) if inside else fres(np.sqrt(ct2), n)
        if np.random.random() < f:
            dn, da, db = dn - 2 * ci * mn, da - 2 * ci * ma, db - 2 * ci * mb
        else:
            k = np.sqrt(ct2) - e * ci
            dn, da, db = e * dn + k * mn, e * da + k * ma, e * db + k * mb
            inside = not inside
            h = -h


@nb.njit
def face(dn, da, db, inside, alpha, n):
    if alpha > 0:
        return rough(dn, da, db, inside, alpha, n)
    if inside:
        if np.random.random() < fres(dn, n):
            return -dn, da, db, True
        return np.sqrt(max(1e-12, 1 - n * n * (1 - dn * dn))), da * n, db * n, False
    ci = np.sqrt(1 - (1 - dn * dn) / (n * n))
    if np.random.random() < fres(ci, n):
        return -dn, da, db, False
    return -ci, da / n, db / n, True


@nb.njit(parallel=True)
def trace(
    w,
    t,
    mua,
    mus,
    n,
    wall_r,
    wall_t,
    floor_a,
    floor_b,
    behind,
    screen,
    gap,
    rough_top,
    rough_low,
    read,
    photons,
    seed,
):
    blocks = 64
    # value, d/d ln mua, d/d ln mus, d/d ln wall_r
    out = np.zeros((4, blocks))
    enter = 1.0 if rough_top > 0 else 1 - ((n - 1) / (n + 1)) ** 2
    h = w / 2
    for b in nb.prange(blocks):
        np.random.seed(seed * 1000 + b)
        acc, da, ds, dr = 0.0, 0.0, 0.0, 0.0
        for _ in range(photons // blocks):
            x, y = (np.random.random() - 0.5) * read, (np.random.random() - 0.5) * read
            z, ux, uy, uz, wt = 0.0, 0.0, 0.0, 1.0, enter  # z down
            if rough_top > 0:
                dn, ux, uy, into = rough(-1.0, 0.0, 0.0, False, rough_top, n)
                if not into:
                    continue
                uz = -dn
            here = True  # over floor_a
            left = -np.log(1 - np.random.random()) / mus if mus > 0 else 1e30
            path, hits, sides = 0.0, 0, 0
            while True:
                dx = ((h if ux > 0 else -h) - x) / ux if ux != 0 else 1e30
                dy = ((h if uy > 0 else -h) - y) / uy if uy != 0 else 1e30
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
                    if uz < 0:
                        z = 0.0
                        dn, ux, uy, into = face(-uz, ux, uy, True, rough_top, n)
                        uz = -dn
                        if into:
                            continue
                        if not behind:
                            acc += wt
                            da -= wt * mua * path
                            ds += wt * (hits - mus * path)
                            dr += wt * sides
                        break
                    z = t
                    floor = floor_a if here else floor_b
                    if floor >= 0:
                        wt *= floor
                        ux, uy, m = lam()
                        uz = -m
                        continue
                    uz, ux, uy, into = face(uz, ux, uy, True, rough_low, n)
                    alive = True
                    while not into:
                        # down to the screen and back up; the cells beside in the row are open too
                        y += gap * uy / uz
                        x += gap * ux / uz
                        if behind:
                            acc += wt
                            da -= wt * mua * path
                            ds += wt * (hits - mus * path)
                            dr += wt * sides
                        wt *= screen
                        ux, uy, m = lam()
                        x, y = x + gap * ux / m, y + gap * uy / m
                        if wt < 1e-3 or abs(y) > h or abs(x) > h:
                            alive = False
                            break
                        uz, ux, uy, into = face(-m, ux, uy, False, rough_low, n)
                    if not alive:
                        break
                    continue
                along_x = d == dx
                if wall_t < 0:
                    cross = True
                else:
                    wt *= wall_r + wall_t
                    cross = np.random.random() * (wall_r + wall_t) >= wall_r
                    if not cross:
                        sides += 1
                    a, c, m = lam()
                    v = ux if along_x else uy
                    m = m if (v > 0) == cross else -m
                    if along_x:
                        ux, uy, uz = m, a, c
                    else:
                        ux, uy, uz = a, m, c
                if along_x:
                    x = (-h if x > 0 else h) if cross else (h if x > 0 else -h)
                else:
                    y = (-h if y > 0 else h) if cross else (h if y > 0 else -h)
                    if cross:
                        here = not here
        out[:, b] = np.array([acc, da, ds, dr]) / (photons // blocks)
    return out


def reading(*args):
    v = trace(*args)[0]
    return v.mean(), v.std() / np.sqrt(len(v) - 1)
