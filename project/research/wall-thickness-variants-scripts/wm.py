"""Wall-thickness study model: mdl_study parameter layout (47), 'Rb' slot reinterpreted as cavT (cavity transfer,
planar-gap side loss), gammas fixed (camera tone known). Kernel: fixed reference kernel (kern.py, from tools/kernel_ref.py)."""

import numpy as np, zlib, math
import mdl_study as MS
from mdl_study import IX, PN, NP, C, M, Y, K, W, lab, materials
from kern import run

MAXR = 8
MUMAX = 60.0


def base(setname):
    th = MS.base_theta(1)
    th[IX["Rb"]] = 0.9  # cavT
    if setname in ("TK", "TT"):
        mu = np.array([0.434, 0.385, 0.434])
        al = np.array([0.591, 0.578, 0.588])
        th[3 * K : 3 * K + 3] = np.log(mu)
        th[15 + 3 * K : 15 + 3 * K + 3] = np.log(al / (1 - al))
        th[30 + K] = 0.1
    if setname == "TT":
        for f in (C, M, Y):
            th[3 * f : 3 * f + 3] += math.log(0.2)
    return th


PRIOR_SD = MS.PRIOR_SD.copy()
FD = MS.FD.copy()
LO = MS.LO.copy()
HI = MS.HI.copy()
HI[IX["Rb"]] = 1.0
LO[IX["Rb"]] = 0.5
for n in ("gamF", "gamT", "gamB"):
    FD[IX[n]] = 0
FREE = [i for i in range(NP) if PN[i] not in ("gamF", "gamT", "gamB")]


def layout(D, back):
    rs = [0.0]
    re = [D]
    rt = [0]
    rm = [0]
    sc = [1.0]
    pos = D
    k = back[0]
    if k == "esc":
        term, tr = 1, 0.0
    elif k == "core":
        _, m, t = back
        rs.append(pos)
        pos += t
        re.append(pos)
        rt.append(2)
        rm.append(m)
        sc.append(1.0)
        term, tr = 1, 0.0
    elif k == "slab":
        _, m, t, r = back
        rs.append(pos)
        pos += t
        re.append(pos)
        rt.append(2)
        rm.append(m)
        sc.append(1.0)
        term, tr = 2, r
    elif k in ("cav", "cavL"):
        gap, far = back[1], back[2]
        rs.append(pos)
        pos += gap
        re.append(pos)
        rt.append(1)
        rm.append(0)
        sc.append(0.0)
        rs.append(pos)
        pos += far
        re.append(pos)
        rt.append(3)
        rm.append(0)
        sc.append(1.0)
        term, tr = (1, 0.0) if k == "cav" else (2, back[3])
    elif k == "inf":
        _, dens, t, far = back
        rs.append(pos)
        pos += t
        re.append(pos)
        rt.append(3)
        rm.append(0)
        sc.append(dens)
        rs.append(pos)
        pos += far
        re.append(pos)
        rt.append(3)
        rm.append(0)
        sc.append(1.0)
        term, tr = 1, 0.0
    n = len(rt)
    R = lambda a, dt: np.array([a + [0] * (MAXR - n)] * 2, dtype=dt)
    return (
        np.array([n, n], np.int64),
        R(rs, float),
        R(re, float),
        R(rt, np.int64),
        R(rm, np.int64),
        R(sc, float),
        np.array([term, term], np.int64),
        np.array([tr, tr]),
    )


def raw(th, spec, ch, N=8000, seed=None):
    comps, ratios, P, mode, theta, psi, D, back = spec
    fil, z, mut, alb, gg = materials(th, comps, ratios, P, ch)
    z = z.copy()
    z[-1] = P
    if seed is None:
        seed = (zlib.crc32(repr(spec).encode()) + ch * 7919) % (2**31)
    nreg, rs, re, rt, rm, sc, term, termr = layout(D, back)
    mut = np.ascontiguousarray(mut, float)
    mumax = max(MUMAX, float(mut.max()))
    fil = fil.astype(np.int64)
    return run(
        1 if mode == "top" else 0,
        float(theta),
        float(psi),
        float(P),
        float(D),
        float(th[IX["Ri"]]),
        -1e60,
        0.0,
        1.0,
        0.0,
        0.0,
        0,
        fil,
        z,
        fil,
        z,
        mut,
        np.ascontiguousarray(alb, float),
        np.ascontiguousarray(gg, float),
        mumax,
        nreg,
        rs,
        re,
        rt,
        rm,
        sc,
        term,
        termr,
        int(N),
        int(seed),
        float(min(th[IX["Rb"]], 1.0)),
    )


def affects(spec, pi):
    comps, ratios, P, mode, theta, psi, D, back = spec
    fs = set(comps)
    if back[0] in ("core", "slab"):
        fs.add(back[1])
    n = PN[pi]
    if n.startswith("lmu_") or n.startswith("lalb_"):
        f = MS.FN.index(n[-2])
        c = "rgb".index(n[-1])
        return {c} if f in fs else set()
    if n.startswith("g_"):
        return {0, 1, 2} if MS.FN.index(n[-1]) in fs else set()
    if n == "Ri":
        return {0, 1, 2}
    if n == "Rb":
        return {0, 1, 2} if back[0] in ("cav", "cavL") else set()
    sp = (comps, ratios, P, 90, D, -1, 0, 0, 0)
    return MS.affects(sp, pi) if n in ("dK", "hW", "hC", "dC") else set()
