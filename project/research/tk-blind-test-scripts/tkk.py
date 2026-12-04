import sys, math, numpy as np, numba

SP = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad"
sys.path.insert(0, SP + "/joint")
from kern import hg, wallp, SIN2


@numba.njit(cache=True)
def topstrip(fs, t, strips, sw, Db, mut, alb, g, Rp, N, seed, Ri, ylo, yhi):
    """Top-down wedge tile by reciprocity (enter inside camera cone at y~U[ylo,yhi], count every top
    escape). z = depth: slab filament fs for 0<z<t; base for t<z<t+Db made of len(strips) strips of
    width sw along y (strip k for k*sw<=y<(k+1)*sw); y outside [0, n*sw): lost through the side.
    Below the base: paper, reflects with prob Rp (specular flip, as joint/kern.top)."""
    np.random.seed(seed)
    ns = strips.shape[0]
    mumax = 1e-9
    if fs >= 0 and t > 0 and mut[fs] > mumax:
        mumax = mut[fs]
    for k in range(ns):
        if mut[strips[k]] > mumax:
            mumax = mut[strips[k]]
    zmax = t + Db
    tot = 0.0
    ymax = ns * sw
    for n in range(N):
        y = ylo + (yhi - ylo) * np.random.random()
        z = 0.0
        s2 = SIN2 * np.random.random()
        uz = math.sqrt(1 - s2)
        r = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        ux = r * math.cos(ph)
        uy = r * math.sin(ph)
        w = 1.0
        for step in range(400000):
            s = -math.log(1.0 - np.random.random()) / mumax
            z1 = z + uz * s
            if z1 < 0.0:
                tt = -z / uz
                y += uy * tt
                z = 0.0
                if np.random.random() < Ri:
                    uz = -uz
                    continue
                tot += w
                break
            if z1 > zmax:
                tt = (zmax - z) / uz
                y += uy * tt
                z = zmax
                if np.random.random() < Rp:
                    uz = -uz
                    continue
                break
            y += uy * s
            z = z1
            if y < 0.0 or y >= ymax:
                break
            if z < t:
                f = fs
            else:
                k = int(y / sw)
                if k >= ns:
                    k = ns - 1
                f = strips[k]
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-3:
                if np.random.random() < 0.1:
                    w *= 10.0
                else:
                    break
            ux, uy, uz = hg(ux, uy, uz, g[f])
    return tot / N


@numba.njit(cache=True)
def topstripF(fs, t, strips, sw, Db, mut, alb, g, Rp, N, seed, Ri, ylo, yhi):
    """Top-down wedge tile by reciprocity (enter inside camera cone at y~U[ylo,yhi], count every top
    escape). z = depth: slab filament fs for 0<z<t; base for t<z<t+Db made of len(strips) strips of
    width sw along y (strip k for k*sw<=y<(k+1)*sw); y outside [0, n*sw): lost through the side.
    Below the base: paper, reflects with prob Rp (specular flip, as joint/kern.top)."""
    np.random.seed(seed)
    ns = strips.shape[0]
    mumax = 1e-9
    if fs >= 0 and t > 0 and mut[fs] > mumax:
        mumax = mut[fs]
    for k in range(ns):
        if mut[strips[k]] > mumax:
            mumax = mut[strips[k]]
    zmax = t + Db
    tot = 0.0
    ymax = ns * sw
    for n in range(N):
        y = ylo + (yhi - ylo) * np.random.random()
        z = 0.0
        s2 = SIN2 * np.random.random()
        uz = math.sqrt(1 - s2)
        r = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        ux = r * math.cos(ph)
        uy = r * math.sin(ph)
        w = 1.0
        for step in range(400000):
            s = -math.log(1.0 - np.random.random()) / mumax
            z1 = z + uz * s
            if z1 < 0.0:
                tt = -z / uz
                y += uy * tt
                z = 0.0
                c1 = -uz
                st2 = (1.0 - c1 * c1) * 2.25
                if st2 >= 1.0:
                    uz = -uz
                    continue
                c2 = math.sqrt(1.0 - st2)
                rs = (1.5 * c1 - c2) / (1.5 * c1 + c2)
                rp = (1.5 * c2 - c1) / (1.5 * c2 + c1)
                if np.random.random() < 0.5 * (rs * rs + rp * rp):
                    uz = -uz
                    continue
                tot += w
                break
            if z1 > zmax:
                tt = (zmax - z) / uz
                y += uy * tt
                z = zmax
                if np.random.random() < Rp:
                    uz = -uz
                    continue
                break
            y += uy * s
            z = z1
            if y < 0.0 or y >= ymax:
                break
            if z < t:
                f = fs
            else:
                k = int(y / sw)
                if k >= ns:
                    k = ns - 1
                f = strips[k]
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-3:
                if np.random.random() < 0.1:
                    w *= 10.0
                else:
                    break
            ux, uy, uz = hg(ux, uy, uz, g[f])
    return tot / N
