"""Unified MC kernel for the calibration-print design study (same conventions as mc.ts / joint/kern.py:
diffuse illumination, camera cone 19.47 deg, internal reflection Ri at the surface, Woodcock tracking,
albedo weighting, Henyey-Greenstein g per material). Reciprocal estimator: photons enter inside the
camera cone (projected-solid-angle weighted about the face normal, cone axis optionally tilted by psi)
and every escape through the macro surface is counted.
Geometry:
  theta in (0,90]: staircase face (layer j occupies z in [jP,(j+1)P], solid for x >= j*w, w=P/tan(theta)).
     depth d=x-j*w; d<Dm: sub-layer stack by z within layer; Dm<=d<Dm+Dc: core material; beyond: mirror Rb.
     (core<0: mirror Rb directly at Dm)
  theta == 0: flat top, z = depth. z<Dm: stack by depth (top sub-layer = last/highest slot at the surface);
     Dm<=z<Dm+Dc: core; beyond: mirror Rb (trans=1: count photons leaving the bottom instead; no mirror).
"""

import numpy as np, numba, math

COSC = math.cos(math.radians(19.47))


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


@numba.njit(cache=True, inline="always")
def matat(zz, fil, zend):
    n = fil.shape[0]
    for k in range(n):
        if zz < zend[k]:
            return fil[k]
    return fil[n - 1]


@numba.njit(cache=True)
def run(theta, P, Dm, fil, zend, core, Dc, Rb, mut, alb, g, Ri, psi, trans, N, seed):
    np.random.seed(seed)
    mumax = 60.0
    for k in range(fil.shape[0]):
        if mut[fil[k]] > mumax:
            mumax = mut[fil[k]]
    if core >= 0 and mut[core] > mumax:
        mumax = mut[core]
    sin2 = 1 - COSC * COSC
    cps = math.cos(math.radians(psi))
    sps = math.sin(math.radians(psi))
    tot = 0.0
    norm = 0.0
    if theta <= 0.0:
        zmax = Dm + (Dc if core >= 0 else 0.0)
        for n in range(N):
            s2 = sin2 * np.random.random()
            c0 = math.sqrt(1 - s2)
            r = math.sqrt(s2)
            ph = 2 * math.pi * np.random.random()
            # direction about cone axis, then tilt axis by psi in x-z plane (z=inward normal)
            ax = r * math.cos(ph)
            ay = r * math.sin(ph)
            az = c0
            ux = ax * cps + az * sps
            uy = ay
            uz = -ax * sps + az * cps
            if uz <= 1e-6:
                continue
            wgt = (
                uz / c0
            )  # projected-solid-angle reweight relative to cone-axis cosine sampling
            norm += wgt
            z = 0.0
            w = wgt
            for step in range(300000):
                s = -math.log(1.0 - np.random.random()) / mumax
                z1 = z + uz * s
                if z1 < 0.0:
                    z = 0.0
                    if np.random.random() < Ri:
                        uz = -uz
                        continue
                    if trans == 0:
                        tot += w
                    break
                if z1 > zmax:
                    z = zmax
                    if trans == 1:
                        tot += w
                        break
                    if np.random.random() < Rb:
                        uz = -uz
                        continue
                    break
                z = z1
                if z < Dm:
                    zz = P - (z % P)
                    if zz >= P:
                        zz = P * 0.999999
                    f = matat(zz, fil, zend)
                else:
                    f = core
                if np.random.random() * mumax > mut[f]:
                    continue
                w *= alb[f]
                if w < 1e-3 * wgt:
                    if np.random.random() < 0.1:
                        w *= 10.0
                    else:
                        break
                ux, uy, uz = hg(ux, uy, uz, g[f])
        return tot / max(norm, 1e-12)
    # staircase / wall
    if theta >= 89.999:
        wst = 0.0
    else:
        wst = P / math.tan(math.radians(theta))
    L = math.sqrt(P * P + wst * wst)
    nx = -P / L
    nz = wst / L  # outward macro normal
    tx = wst / L
    tz = P / L  # tangent (up the slope)
    for n in range(N):
        s2 = sin2 * np.random.random()
        c0 = math.sqrt(1 - s2)
        r = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        a_n = c0
        a_t = r * math.cos(ph)
        uy = r * math.sin(ph)
        # tilt the cone axis by psi towards +tangent; inward direction = -(normal) components
        b_n = a_n * cps - a_t * sps
        b_t = a_n * sps + a_t * cps
        if b_n <= 1e-6:
            continue
        wgt = b_n / c0
        ux = -b_n * nx + b_t * tx
        uz = -b_n * nz + b_t * tz
        s0 = (np.random.random() - 0.5) * 200 * L
        x = tx * s0 - nx * 1e-6 * 0 + nx * 1e-4
        z = P + tz * s0 + nz * 1e-4
        norm += wgt
        w = wgt
        inside = False
        for step in range(300000):
            s = -math.log(1.0 - np.random.random()) / mumax
            x1 = x + ux * s
            z1 = z + uz * s
            j = math.floor(z1 / P)
            in1 = x1 >= j * wst
            if not in1:
                if inside:
                    j0 = math.floor(z / P)
                    if np.random.random() < Ri:
                        if z1 >= (j0 + 1) * P and x1 >= j0 * wst:
                            uz = -uz
                        else:
                            ux = -ux
                        continue
                    inside = False
                x = x1
                z = z1
                h = x * nx + (z - P) * nz
                if h > 0 and ux * nx + uz * nz > 0:
                    tot += w
                    break
                continue
            inside = True
            x = x1
            z = z1
            d = x - j * wst
            if d > Dm and core < 0:
                if np.random.random() < Rb:
                    x = 2 * (j * wst + Dm) - x
                    ux = -ux
                    d = x - j * wst
                else:
                    break
            if core >= 0 and d > Dm + Dc:
                if np.random.random() < Rb:
                    x = 2 * (j * wst + Dm + Dc) - x
                    ux = -ux
                    d = x - j * wst
                else:
                    break
            if d > Dm and core >= 0:
                f = core
            else:
                f = matat(z - j * P, fil, zend)
            if np.random.random() * mumax > mut[f]:
                continue
            w *= alb[f]
            if w < 1e-3 * wgt:
                if np.random.random() < 0.1:
                    w *= 10.0
                else:
                    break
            ux, uy, uz = hg(ux, uy, uz, g[f])
    return tot / max(norm, 1e-12)
