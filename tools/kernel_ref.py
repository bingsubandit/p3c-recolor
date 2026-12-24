#!/usr/bin/env python3
"""Reference values for app/src/lib/lightmodel/v2/kernel.test.ts -> app/tests/fixtures/kernel_v2_ref.json.

A numba re-implementation of the v2 kernel physics, written independently of the TypeScript:
  - cpk.py::run (staircase face, flat top, HG g, reciprocal cone estimator) and
    joint-fit/scripts/kern.py::top (lateral K|W half base), with the generalised backing chain;
  - FIXED relative to cpk.py (do not port its defect): a photon that is internally reflected restarts from the
    exit facet (not from the start of its flight), and a back-reflector fold keeps the pending collision test;
  - outer-surface facets are found by explicit ray / segment intersection with every step of the staircase
    (the TypeScript uses an analytic layer walk), and transmitted photons are traced through the void.
Region boundaries inside the solid use the same Woodcock end-of-flight convention as cpk.py.

Usage: python3 tools/kernel_ref.py [photons_per_seed] [seeds]   (default 100000 x 8)
The case list is the single source of truth: kernel.test.ts reads the same JSON inputs.
"""

import json, math, sys, pathlib
import numpy as np, numba

COSC = math.cos(math.radians(19.47))
SIN2 = 1 - COSC * COSC
MAXR = 8


@numba.njit(cache=True)
def hg(ux, uy, uz, gg):
    xi = np.random.random()
    if abs(gg) < 1e-3:
        ct = 2 * xi - 1
    else:
        t = (1 - gg * gg) / (1 - gg + 2 * gg * xi)
        ct = (1 + gg * gg - t * t) / (2 * gg)
    ct = min(1.0, max(-1.0, ct))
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
def nearest(x, z, ux, uz, P, w, tmax):
    """Nearest staircase facet along the ray within tmax: returns (t, kind) kind 1 riser, 2 tread, 0 none."""
    zz = z + uz * tmax
    jlo = int(math.floor(min(z, zz) / P)) - 1
    jhi = int(math.floor(max(z, zz) / P)) + 1
    best = 1e30
    kind = 0
    for j in range(jlo, jhi + 1):
        if ux != 0.0:
            t = (j * w - x) / ux
            if t > 1e-12 and t < best and t <= tmax:
                zt = z + uz * t
                if zt >= j * P and zt <= (j + 1) * P:
                    best = t
                    kind = 1
        if w > 0 and uz != 0.0:
            t = ((j + 1) * P - z) / uz
            if t > 1e-12 and t < best and t <= tmax:
                xt = x + ux * t
                if xt >= j * w and xt <= (j + 1) * w:
                    best = t
                    kind = 2
    return best, kind


@numba.njit(cache=True)
def regof(end, n, d):
    for k in range(n):
        if d < end[k]:
            return k
    return n


@numba.njit(cache=True)
def run(
    mode,
    theta,
    psi,
    P,
    D,
    ri,
    split,
    xlo,
    xhi,
    zlo,
    zhi,
    trans,
    smat,
    szend,
    fmat,
    fzend,
    mut,
    alb,
    g,
    mumax,
    nreg,
    rstart,
    rend,
    rtype,
    rmat,
    rscale,
    term,
    termr,
    N,
    seed,
):
    np.random.seed(seed)
    cps = math.cos(math.radians(psi))
    sps = math.sin(math.radians(psi))
    tot = 0.0
    norm = 0.0
    wst = (
        0.0 if (theta >= 89.999 or theta <= 0.0) else P / math.tan(math.radians(theta))
    )
    L = math.sqrt(P * P + wst * wst)
    nx = -P / L
    nz = wst / L
    tx = wst / L
    tz = P / L
    for it in range(N):
        s2 = SIN2 * np.random.random()
        c0 = math.sqrt(1 - s2)
        r0 = math.sqrt(s2)
        ph = 2 * math.pi * np.random.random()
        if mode == 1:
            ax = r0 * math.cos(ph)
            uy = r0 * math.sin(ph)
            ux = ax * cps + c0 * sps
            uz = -ax * sps + c0 * cps
            if uz <= 1e-6:
                continue
            wgt = uz / c0
            x = xlo + (xhi - xlo) * np.random.random()
            z = 0.0
            inside = True
        else:
            an = c0
            at = r0 * math.cos(ph)
            uy = r0 * math.sin(ph)
            bn = an * cps - at * sps
            bt = an * sps + at * cps
            if bn <= 1e-6:
                continue
            wgt = bn / c0
            ux = -bn * nx + bt * tx
            uz = -bn * nz + bt * tz
            if zhi > zlo:
                s0 = (zlo + (zhi - zlo) * np.random.random() - P) / tz
            elif split > -1e50:
                s0 = (2 * split * np.random.random() - P) / tz
            else:
                s0 = np.random.random() * L
            x = tx * s0 + nx * 1e-4
            z = P + tz * s0 + nz * 1e-4
            inside = False
        norm += wgt
        w = wgt
        for step in range(400000):
            if not inside:
                h = x * nx + (z - P) * nz
                dn = ux * nx + uz * nz
                tm = (-h / dn if h < 0 else 0.0) if dn > 0 else 20 * L
                if tm > 20 * L:
                    tm = 20 * L
                t, kd = nearest(x, z, ux, uz, P, wst, tm)
                if kd == 0:
                    if dn > 0 and trans == 0:
                        tot += w
                    break
                x += ux * (t + 1e-9)
                z += uz * (t + 1e-9)
                inside = True
                continue
            sel = x if mode == 1 else z
            A = 0 if sel < split else 1
            if mode == 1:
                d = z
            else:
                d = x - math.floor(z / P) * wst
            k = regof(rend[A], nreg[A], d)
            if k < nreg[A] and rtype[A, k] == 1:
                u = uz if mode == 1 else ux
                if u == 0.0:
                    break
                bd = rend[A, k] if u > 0 else rstart[A, k]
                t = (bd - d) / u
                x += ux * t
                z += uz * t
                e = 1e-9 if u > 0 else -1e-9
                if mode == 1:
                    z += e
                else:
                    x += e
                continue
            s = -math.log(1.0 - np.random.random()) / mumax
            if mode == 1:
                z1 = z + uz * s
                if z1 < 0.0:
                    tt = -z / uz
                    x += ux * tt
                    z = 0.0
                    if np.random.random() < ri:
                        uz = -uz
                        continue
                    if trans == 0:
                        tot += w
                    break
                x1 = x + ux * s
            else:
                t, kd = nearest(x, z, ux, uz, P, wst, s)
                if kd != 0:
                    x += ux * t
                    z += uz * t
                    if np.random.random() < ri:
                        if kd == 1:
                            ux = -ux
                            x += 1e-9
                        else:
                            uz = -uz
                            z -= 1e-9
                        continue
                    x += ux * 1e-9
                    z += uz * 1e-9
                    inside = False
                    continue
                x1 = x + ux * s
                z1 = z + uz * s
            j1 = 0 if mode == 1 else int(math.floor(z1 / P))
            d1 = z1 if mode == 1 else x1 - j1 * wst
            sel1 = x1 if mode == 1 else z1
            B = 0 if sel1 < split else 1
            k1 = regof(rend[B], nreg[B], d1)
            fx = x1
            fz = z1
            fd = d1
            if (
                k1 != k
                and B == A
                and k1 < nreg[A]
                and rtype[A, k1] == 1
                and rtype[A, k] != 1
            ):
                if np.random.random() < ri:
                    bd = rend[A, k] if k1 > k else rstart[A, k]
                    if mode == 1:
                        fz = 2 * bd - z1
                        uz = -uz
                        fd = fz
                    else:
                        fx = 2 * (j1 * wst + bd) - x1
                        ux = -ux
                        fd = fx - j1 * wst
                    k1 = regof(rend[A], nreg[A], fd)
            if k1 >= nreg[B]:
                bd = rend[B, nreg[B] - 1]
                if trans == 1:
                    tot += w
                    break
                if term[B] == 1:
                    break
                if np.random.random() >= termr[B]:
                    break
                if term[B] == 0:
                    if mode == 1:
                        fz = 2 * bd - z1
                        uz = -uz
                        fd = fz
                    else:
                        fx = 2 * (j1 * wst + bd) - x1
                        ux = -ux
                        fd = fx - j1 * wst
                else:
                    cc = math.sqrt(np.random.random())
                    ss = math.sqrt(1 - cc * cc)
                    pp = 2 * math.pi * np.random.random()
                    if mode == 1:
                        fz = bd - 1e-9
                        uz = -cc
                        ux = ss * math.cos(pp)
                        fd = fz
                    else:
                        fx = j1 * wst + bd - 1e-9
                        ux = -cc
                        uz = ss * math.cos(pp)
                        fd = fx - j1 * wst
                    uy = ss * math.sin(pp)
                k1 = regof(rend[B], nreg[B], fd)
                if k1 >= nreg[B]:
                    x = fx
                    z = fz
                    continue
            x = fx
            z = fz
            ty = rtype[B, k1]
            if ty == 1:
                continue
            if ty == 2:
                m = rmat[B, k1]
                sc = 1.0
            else:
                if mode == 1:
                    dd = fd if ty == 0 else fd - rstart[B, k1]
                    zz = P - (dd % P)
                    if zz >= P:
                        zz = P * 0.999999
                else:
                    zz = z - math.floor(z / P) * P
                st = smat if ty == 0 else fmat
                ze = szend if ty == 0 else fzend
                m = st[st.shape[0] - 1]
                for q in range(st.shape[0]):
                    if zz < ze[q]:
                        m = st[q]
                        break
                sc = 1.0 if ty == 0 else rscale[B, k1]
            if np.random.random() * mumax > sc * mut[m]:
                continue
            w *= alb[m]
            if w < 1e-3 * wgt:
                if np.random.random() < 0.1:
                    w *= 10.0
                else:
                    break
            ux, uy, uz = hg(ux, uy, uz, g[m])
    return tot / max(norm, 1e-12)


def compile_layout(b, D, rback):
    start = [0.0]
    end = [D]
    typ = [0]
    mat = [-1]
    sc = [1.0]
    pos = D
    while True:
        k = b["kind"]
        if k == "mirror":
            return start, end, typ, mat, sc, 0, b.get("r", rback)
        if k == "escape":
            return start, end, typ, mat, sc, 1, 0.0
        if k == "lambert":
            return start, end, typ, mat, sc, 2, b["r"]
        if k == "solid":
            start.append(pos)
            pos += b["thickness"]
            end.append(pos)
            typ.append(2)
            mat.append(b["material"])
            sc.append(1.0)
            b = b["then"]
        elif k == "cavity":
            start.append(pos)
            pos += b["gap"]
            end.append(pos)
            typ.append(1)
            mat.append(-1)
            sc.append(0.0)
            start.append(pos)
            pos += b["farWall"]["depth"]
            end.append(pos)
            typ.append(3)
            mat.append(-1)
            sc.append(1.0)
            b = b["then"]
        else:
            start.append(pos)
            pos += b["thickness"]
            end.append(pos)
            typ.append(3)
            mat.append(-1)
            sc.append(b["density"])
            b = b["then"]


def call(case, N, seed):
    geo = case["geometry"]
    rback = case.get("rback", 1.0)
    bk = geo["backing"]
    win = geo.get("window")
    top = geo["mode"] == "top" or geo["theta"] <= 0
    split = -1e60
    xlo = xhi = zlo = zhi = 0.0
    if win and "xEdge" in win:
        bA, bB = win["left"], win["right"]
        split = win["xEdge"]
        xlo, xhi = win["x0"], win["x1"]
    elif "zSplit" in bk:
        bA, bB = bk["below"], bk["above"]
        split = bk["zSplit"]
        if top:
            bA = bB
    else:
        bA = bB = bk
    if win and "z0" in win:
        zlo, zhi = win["z0"], win["z1"]
    nreg = np.zeros(2, np.int64)
    rs = np.zeros((2, MAXR))
    re = np.zeros((2, MAXR))
    rt = np.zeros((2, MAXR), np.int64)
    rm = np.zeros((2, MAXR), np.int64)
    rsc = np.zeros((2, MAXR))
    term = np.zeros(2, np.int64)
    termr = np.zeros(2)
    for i, b in enumerate((bA, bB)):
        s, e, t, m, c, tm, tr = compile_layout(b, geo["depth"], rback)
        nreg[i] = len(t)
        rs[i, : len(t)] = s
        re[i, : len(t)] = e
        rt[i, : len(t)] = t
        rm[i, : len(t)] = m
        rsc[i, : len(t)] = c
        term[i] = tm
        termr[i] = tr
    st = case["stack"]
    fs = case.get("farStack", st)
    M = case["materials"]
    mut = np.array(M["mut"])
    mumax = max(60.0, mut.max())
    return run(
        1 if top else 0,
        geo["theta"],
        geo["psi"],
        geo["layer"],
        geo["depth"],
        case["ri"],
        split,
        xlo,
        xhi,
        zlo,
        zhi,
        1 if geo["mode"] == "transmit" else 0,
        np.array(st["mat"], np.int64),
        np.array(st["zend"]),
        np.array(fs["mat"], np.int64),
        np.array(fs["zend"]),
        mut,
        np.array(M["alb"]),
        np.array(M["g"]),
        mumax,
        nreg,
        rs,
        re,
        rt,
        rm,
        rsc,
        term,
        termr,
        N,
        seed,
    )


# materials: 0 white-ish scatterer, 1 dark absorber, 2 translucent forward scatterer with g, 3 clear-ish skin
MATS = {
    "mut": [25.0, 45.0, 10.0, 4.0],
    "alb": [0.97, 0.35, 0.88, 0.95],
    "g": [0.0, 0.0, 0.3, 0.1],
}
ST1 = {"mat": [3], "zend": [0.2]}
ST3 = {"mat": [0, 2, 1], "zend": [0.07, 0.14, 0.2]}
FAR = {"recipe": {"comps": [2], "ratios": [1]}, "depth": 1.2}


def case(name, geo, stack=ST3, ri=0.6, farStack=None, **kw):
    c = {"name": name, "geometry": geo, "stack": stack, "materials": MATS, "ri": ri}
    if farStack:
        c["farStack"] = farStack
    c.update(kw)
    return c


G = lambda mode, theta, psi, depth, backing, **kw: dict(
    mode=mode, theta=theta, psi=psi, depth=depth, layer=0.2, backing=backing, **kw
)
MIR = {"kind": "mirror", "r": 0.93}
CAV = {
    "kind": "cavity",
    "gap": 8.0,
    "farWall": FAR,
    "then": {"kind": "mirror", "r": 0.93},
}
CASES = [
    case("wall90_cavity", G("face", 90, 0, 1.2, CAV), farStack=ST3),
    case("wall90_mirror", G("face", 90, 0, 1.2, MIR)),
    case(
        "skin_over_K",
        G(
            "face",
            90,
            0,
            0.42,
            {
                "kind": "solid",
                "material": 1,
                "thickness": 10.0,
                "then": {"kind": "escape"},
            },
        ),
        stack=ST1,
    ),
    case(
        "skin_over_W",
        G(
            "face",
            90,
            0,
            0.42,
            {
                "kind": "solid",
                "material": 0,
                "thickness": 10.0,
                "then": {"kind": "escape"},
            },
        ),
        stack=ST1,
    ),
    case(
        "skin_zcore",
        G(
            "face",
            90,
            0,
            0.42,
            {
                "zSplit": 3.5,
                "below": {
                    "kind": "solid",
                    "material": 1,
                    "thickness": 10.0,
                    "then": {"kind": "escape"},
                },
                "above": {
                    "kind": "solid",
                    "material": 0,
                    "thickness": 10.0,
                    "then": {"kind": "escape"},
                },
            },
            window={"z0": 2.0, "z1": 5.0},
        ),
        stack=ST1,
    ),
    case("roof45_psi30", G("face", 45, 30, 1.2, CAV), farStack=ST3),
    case("roof45_psi0_mirror", G("face", 45, 0, 1.2, MIR)),
    case(
        "top_cavity_1mm",
        G(
            "top",
            0,
            0,
            1.0,
            {
                "kind": "cavity",
                "gap": 6.0,
                "farWall": FAR,
                "then": {"kind": "lambert", "r": 0.9},
            },
        ),
        farStack=ST3,
    ),
    case("top_psi45_lambert", G("top", 0, 45, 0.6, {"kind": "lambert", "r": 0.9})),
    case("top_transmit", G("transmit", 0, 0, 0.6, {"kind": "escape"}), stack=ST1),
]
for t in (0.2, 1.6):
    base = lambda m: {
        "kind": "solid",
        "material": m,
        "thickness": 3.0,
        "then": {"kind": "lambert", "r": 0.9},
    }
    for side, (x0, x1) in (("K", (-4.0, -1.7)), ("W", (1.7, 4.0))):
        CASES.append(
            case(
                f"wedge_t{t}_{side}",
                G(
                    "top",
                    0,
                    0,
                    t,
                    base(0),
                    window={
                        "x0": x0,
                        "x1": x1,
                        "xEdge": 0.0,
                        "left": base(1),
                        "right": base(0),
                    },
                ),
                stack={"mat": [3], "zend": [0.2]},
            )
        )

if __name__ == "__main__":
    N = int(sys.argv[1]) if len(sys.argv) > 1 else 100000
    S = int(sys.argv[2]) if len(sys.argv) > 2 else 8
    out = []
    for c in CASES:
        vals = np.array([call(c, N, 1000 + s) for s in range(S)])
        c = dict(c)
        c["ref"] = {
            "value": float(vals.mean()),
            "se": float(vals.std(ddof=1) / math.sqrt(S)),
            "photons": N * S,
        }
        print(c["name"], c["ref"], flush=True)
        out.append(c)
    p = (
        pathlib.Path(__file__).resolve().parent.parent
        / "app/tests/fixtures/kernel_v2_ref.json"
    )
    p.write_text(json.dumps({"cases": out}, indent=1))
