import numpy as np, numba, math

COSC = math.cos(math.radians(19.47))
SIN2 = 1 - COSC * COSC


@numba.njit(cache=True, inline="always")
def hg(ux, uy, uz, gg):
    xi = np.random.random()
    if abs(gg) < 1e-3:
        ct = 2 * xi - 1
    else:
        t = (1 - gg * gg) / (1 - gg + 2 * gg * xi)
        ct = (1 + gg * gg - t * t) / (2 * gg)
    if ct > 1:
        ct = 1.0
    if ct < -1:
        ct = -1.0
    st = math.sqrt(1 - ct * ct)
    ph = 2 * math.pi * np.random.random()
    cp = math.cos(ph)
    sp = math.sin(ph)
    if abs(uz) > 0.99999:
        return st * cp, st * sp, ct * (1.0 if uz > 0 else -1.0)
    d = math.sqrt(1 - uz * uz)
    return (
        st * (ux * uz * cp - uy * sp) / d + ux * ct,
        st * (uy * uz * cp + ux * sp) / d + uy * ct,
        -st * cp * d + uz * ct,
    )


@numba.njit(cache=True)
def wall(fil, zend, P, D, core, mut, alb, g, Rback, N, seed, Ri):
    """reflect2c (cone camera, vertical wall, back mirror Rback) + Henyey-Greenstein g per filament.
    x = depth into wall, z = along build direction (periodic sublayer stack). Returns cone-normalised R."""
    np.random.seed(seed)
    mumax = 0.0
    for k in range(fil.shape[0]):
        if mut[fil[k]] > mumax:
            mumax = mut[fil[k]]
    if core >= 0 and mut[core] > mumax:
        mumax = mut[core]
    cone = 0.0
    for n in range(N):
        x = 0.0
        z = np.random.random() * P
        u1 = np.random.random()
        u2 = np.random.random()
        ux = math.sqrt(u1)
        r = math.sqrt(1 - u1)
        uz = r * math.cos(2 * math.pi * u2)
        uy = r * math.sin(2 * math.pi * u2)
        w = 1.0
        for step in range(100000):
            s = -math.log(1.0 - np.random.random()) / mumax
            x += ux * s
            z += uz * s
            if x < 0.0:
                if np.random.random() < Ri:
                    x = -x
                    ux = -ux
                    continue
                if -ux > COSC:
                    cone += w
                break
            if x > D:
                if core < 0:
                    if np.random.random() < Rback:
                        x = 2 * D - x
                        ux = -ux
                        continue
                    break
                f = core
                if x > D + 6.0:
                    break
            else:
                zz = z % P
                f = fil[fil.shape[0] - 1]
                for k in range(fil.shape[0]):
                    if zz < zend[k]:
                        f = fil[k]
                        break
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-3:
                if np.random.random() < 0.1:
                    w *= 10.0
                else:
                    break
            ux, uy, uz = hg(ux, uy, uz, g[f])
    return cone / N / SIN2


@numba.njit(cache=True)
def top(fs, t, bK, bW, Db, mut, alb, g, Rp, N, seed, Ri, ylo, yhi, yedge):
    """Top-down tile, by reciprocity: photons enter cosine-weighted inside the camera cone at a point
    y~U[ylo,yhi]; escape anywhere through the top (prob 1-Ri) is counted. Equals the diffuse-in /
    cone-out reflectance with the same normalisation as wall().
    z = depth: slab filament fs for 0<z<t (fs<0 or t=0: no slab), base for t<z<t+Db:
    filament bK where y<0 and bW where y>=0. Below: paper, mirror with prob Rp. |y|>yedge: lost."""
    np.random.seed(seed)
    mumax = 0.0
    if fs >= 0 and t > 0 and mut[fs] > mumax:
        mumax = mut[fs]
    if mut[bK] > mumax:
        mumax = mut[bK]
    if mut[bW] > mumax:
        mumax = mut[bW]
    zmax = t + Db
    tot = 0.0
    for n in range(N):
        y = ylo + (yhi - ylo) * np.random.random()
        z = 0.0
        # cosine-weighted direction restricted to the cone: sin^2(theta) uniform in [0, SIN2]
        s2 = SIN2 * np.random.random()
        uz = math.sqrt(1 - s2)
        r = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        ux = r * math.cos(ph)
        uy = r * math.sin(ph)
        w = 1.0
        for step in range(200000):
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
            if y > yedge or y < -yedge:
                break
            if z < t:
                f = fs
            elif y < 0:
                f = bK
            else:
                f = bW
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
def wallr(fil, zend, P, D, mut, alb, g, Rback, N, seed, Ri):
    """Same expectation as wall() but by reciprocity: enter inside the cone (cosine-weighted),
    count every escape. ~3x lower MC noise for the same N."""
    np.random.seed(seed)
    mumax = 0.0
    for k in range(fil.shape[0]):
        if mut[fil[k]] > mumax:
            mumax = mut[fil[k]]
    tot = 0.0
    for n in range(N):
        x = 0.0
        z = np.random.random() * P
        s2 = SIN2 * np.random.random()
        ux = math.sqrt(1 - s2)
        r = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        uz = r * math.cos(ph)
        uy = r * math.sin(ph)
        w = 1.0
        for step in range(100000):
            s = -math.log(1.0 - np.random.random()) / mumax
            x += ux * s
            z += uz * s
            if x < 0.0:
                if np.random.random() < Ri:
                    x = -x
                    ux = -ux
                    continue
                tot += w
                break
            if x > D:
                if np.random.random() < Rback:
                    x = 2 * D - x
                    ux = -ux
                    continue
                break
            zz = z % P
            f = fil[fil.shape[0] - 1]
            for k in range(fil.shape[0]):
                if zz < zend[k]:
                    f = fil[k]
                    break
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
def wallp(fil, zend, P, D, core, mut, alb, g, Rback, N, seed, Ri, recip):
    """Vertical wall with physically exact boundary handling (photon moved to the surface, then
    reflected), which is what mc3c/app mc.ts approximate with their 0.017 mm step cap.
    recip=1: enter inside the camera cone, count all escapes (reciprocity, low noise);
    recip=0: diffuse in, count escapes inside the cone / sin^2."""
    np.random.seed(seed)
    mumax = 1e-9
    for k in range(fil.shape[0]):
        if mut[fil[k]] > mumax:
            mumax = mut[fil[k]]
    if core >= 0 and mut[core] > mumax:
        mumax = mut[core]
    tot = 0.0
    for n in range(N):
        x = 0.0
        z = np.random.random() * P
        if recip == 1:
            s2 = SIN2 * np.random.random()
        else:
            s2 = np.random.random()
        ux = math.sqrt(1 - s2)
        r = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        uz = r * math.cos(ph)
        uy = r * math.sin(ph)
        w = 1.0
        for step in range(400000):
            s = -math.log(1.0 - np.random.random()) / mumax
            x1 = x + ux * s
            if x1 < 0.0:
                tt = -x / ux
                z += uz * tt
                x = 0.0
                if np.random.random() < Ri:
                    ux = -ux
                    continue
                if recip == 1:
                    tot += w
                elif -ux > COSC:
                    tot += w
                break
            if core < 0 and x1 > D:
                tt = (D - x) / ux
                z += uz * tt
                x = D
                if np.random.random() < Rback:
                    ux = -ux
                    continue
                break
            x = x1
            z += uz * s
            if x > D:
                f = core
                if x > D + 6.0:
                    break
            else:
                zz = z % P
                f = fil[fil.shape[0] - 1]
                for k in range(fil.shape[0]):
                    if zz < zend[k]:
                        f = fil[k]
                        break
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-3:
                if np.random.random() < 0.1:
                    w *= 10.0
                else:
                    break
            ux, uy, uz = hg(ux, uy, uz, g[f])
    if recip == 1:
        return tot / N
    return tot / N / SIN2


@numba.njit(cache=True)
def wallfilm(fil, zend, P, D, core, mut, alb, g, Rback, N, seed, Ri, recip, film, tf):
    """Vertical wall with physically exact boundary handling (photon moved to the surface, then
    reflected), which is what mc3c/app mc.ts approximate with their 0.017 mm step cap.
    recip=1: enter inside the camera cone, count all escapes (reciprocity, low noise);
    recip=0: diffuse in, count escapes inside the cone / sin^2."""
    np.random.seed(seed)
    mumax = 1e-9
    for k in range(fil.shape[0]):
        if mut[fil[k]] > mumax:
            mumax = mut[fil[k]]
    if core >= 0 and mut[core] > mumax:
        mumax = mut[core]
    tot = 0.0
    for n in range(N):
        x = 0.0
        z = np.random.random() * P
        if recip == 1:
            s2 = SIN2 * np.random.random()
        else:
            s2 = np.random.random()
        ux = math.sqrt(1 - s2)
        r = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        uz = r * math.cos(ph)
        uy = r * math.sin(ph)
        w = 1.0
        for step in range(400000):
            s = -math.log(1.0 - np.random.random()) / mumax
            x1 = x + ux * s
            if x1 < 0.0:
                tt = -x / ux
                z += uz * tt
                x = 0.0
                if np.random.random() < Ri:
                    ux = -ux
                    continue
                if recip == 1:
                    tot += w
                elif -ux > COSC:
                    tot += w
                break
            if core < 0 and x1 > D:
                tt = (D - x) / ux
                z += uz * tt
                x = D
                if np.random.random() < Rback:
                    ux = -ux
                    continue
                break
            x = x1
            z += uz * s
            if x < tf:
                f = film
            elif x > D:
                f = core
                if x > D + 6.0:
                    break
            else:
                zz = z % P
                f = fil[fil.shape[0] - 1]
                for k in range(fil.shape[0]):
                    if zz < zend[k]:
                        f = fil[k]
                        break
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-3:
                if np.random.random() < 0.1:
                    w *= 10.0
                else:
                    break
            ux, uy, uz = hg(ux, uy, uz, g[f])
    if recip == 1:
        return tot / N
    return tot / N / SIN2
