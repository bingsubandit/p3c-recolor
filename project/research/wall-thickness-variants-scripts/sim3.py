"""Nonlinear check: truth -> simulated photos -> damped GN fit (Broyden, base Jacobian start) -> held-out dE00.
Camera tone known (RAW/ladder). Held-out compared with common random numbers (parameter error only)."""

import sys, json, numpy as np, time
from multiprocessing import Pool
import wm
from wm import *
import feats2 as F
from fis2 import Jac, SIG, SHEEN, PRIOR, FREEI

wm.MUMAX = 20.0
NFIT = 4000
NTRUTH = 16000
NHELD = 6000


def _t(a):
    th, spec, ch, N, seed = a
    return raw(th, spec, ch, N, seed)


POOL = None


def raws(th, specs, N, seedoff=0):
    tasks = [
        (
            th,
            s,
            c,
            N,
            None if seedoff == 0 else (hash((repr(s), c)) + seedoff) % (2**31),
        )
        for s in specs
        for c in range(3)
    ]
    v = POOL.map(_t, tasks, chunksize=4)
    return {s: np.array(v[3 * i : 3 * i + 3]) for i, s in enumerate(specs)}


def observe(R, feats, th, JB):
    ys = []
    for f in feats:
        ks, ws = F.ref_specs(f["photo"], f["cls"])
        K0 = JB.R0[JB.si[ks]]
        W0 = JB.R0[JB.si[ws]]
        ys.append(
            Jac.ytrans(R[f["spec"]], R[ks], R[ws], th[IX[SHEEN[f["cls"]]]], K0, W0)
        )
    return np.array(ys)


def specs_for(feats):
    s = set(f["spec"] for f in feats)
    for f in feats:
        s |= set(F.ref_specs(f["photo"], f["cls"]))
    return sorted(s, key=repr)


def held_lab(R, held):
    Wr = R[F.HREF]
    return np.array([lab(R[h["spec"]] / Wr * 0.85) for h in held])


def de00(l1, l2):
    import math

    L1, a1, b1 = l1
    L2, a2, b2 = l2
    C1 = math.hypot(a1, b1)
    C2 = math.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cb**7 / (Cb**7 + 25**7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1 = math.degrees(math.atan2(b1, a1p)) % 360
    h2 = math.degrees(math.atan2(b2, a2p)) % 360
    dL = L2 - L1
    dC = C2p - C1p
    dh = (
        0
        if C1p * C2p == 0
        else (
            h2 - h1
            if abs(h2 - h1) <= 180
            else h2 - h1 - 360
            if h2 - h1 > 180
            else h2 - h1 + 360
        )
    )
    dH = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2))
    Lb = (L1 + L2) / 2
    Cbp = (C1p + C2p) / 2
    hb = (
        h1 + h2
        if C1p * C2p == 0
        else (
            (h1 + h2) / 2
            if abs(h1 - h2) <= 180
            else ((h1 + h2 + 360) / 2 if h1 + h2 < 360 else (h1 + h2 - 360) / 2)
        )
    )
    T = (
        1
        - 0.17 * math.cos(math.radians(hb - 30))
        + 0.24 * math.cos(math.radians(2 * hb))
        + 0.32 * math.cos(math.radians(3 * hb + 6))
        - 0.2 * math.cos(math.radians(4 * hb - 63))
    )
    SL = 1 + 0.015 * (Lb - 50) ** 2 / math.sqrt(20 + (Lb - 50) ** 2)
    SC = 1 + 0.045 * Cbp
    SH = 1 + 0.015 * Cbp * T
    RT = (
        -2
        * math.sqrt(Cbp**7 / (Cbp**7 + 25**7))
        * math.sin(math.radians(60 * math.exp(-(((hb - 275) / 25) ** 2))))
    )
    return math.sqrt(
        (dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)
    )


def draw_truth(seed, th0):
    r = np.random.default_rng(seed)
    sd = PRIOR_SD.copy()
    sd[0:15] = 0.35
    sd[15:30] = 0.3
    for n in ("gamF", "gamT", "gamB"):
        sd[IX[n]] = 0
    return np.clip(th0 + sd * r.standard_normal(NP), LO, HI)


def fit(JB, feats, y, th0, iters=7):
    free = list(FREEI)
    Jf = np.array([JB.feat_J(f)[0] for f in feats])
    sig = np.array([SIG[f["cls"]] for f in feats])
    A = (Jf / sig[:, None, None]).reshape(-1, NP)[:, free].copy()
    Pm = PRIOR[np.ix_(free, free)]
    Ps = np.sqrt(np.diag(Pm))
    th = th0.copy()
    specs = specs_for(feats)

    def resid(t):
        return (
            (y - observe(raws(t, specs, NFIT), feats, t, JB)) / sig[:, None]
        ).ravel()

    def obj(r, t):
        d = (t[free] - th0[free]) * Ps
        return float(r @ r + d @ d)

    r = resid(th)
    f0 = obj(r, th)
    lam = 1e-2
    for it in range(iters):
        H = A.T @ A + Pm
        g = A.T @ r - Pm @ (th[free] - th0[free])
        step = np.linalg.solve(H + lam * np.diag(np.diag(H)), g)
        tn = th.copy()
        tn[free] = np.clip(th[free] + step, LO[free], HI[free])
        dth = tn[free] - th[free]
        rn = resid(tn)
        fn = obj(rn, tn)
        if dth @ dth > 0:
            A += np.outer((r - rn) - A @ dth, dth) / (dth @ dth)
        if fn < f0:
            th, r, f0 = tn, rn, fn
            lam = max(lam / 3, 1e-4)
        else:
            lam *= 4
    return th, f0


def run_designs(SET, designs, truths, out):
    global POOL
    JB = Jac(f"jac_{SET}.pkl")
    th0 = JB.th0
    hs = sorted(set(h["spec"] for h in F.HELD) | {F.HREF}, key=repr)
    with Pool(4) as POOL_:
        POOL = POOL_
        for ts in truths:
            tru = draw_truth(ts, th0)
            Ht = held_lab(raws(tru, hs, NHELD, seedoff=0), F.HELD)
            H0 = held_lab(raws(th0, hs, NHELD), F.HELD)
            e0 = np.array([de00(a, b) for a, b in zip(H0, Ht)])
            rec = dict(set=SET, truth=ts, design="nofit", e=e0.tolist())
            out.write(json.dumps(rec) + "\n")
            out.flush()
            for dn, dz in designs.items():
                t0 = time.time()
                feats = dz(JB)
                specs = specs_for(feats)
                Rt = raws(tru, specs, NTRUTH, seedoff=17)
                rng = np.random.default_rng(ts + 99)
                y = (
                    observe(Rt, feats, tru, JB)
                    + rng.standard_normal((len(feats), 3))
                    * np.array([SIG[f["cls"]] for f in feats])[:, None]
                )
                th, f0 = fit(JB, feats, y, th0)
                Hp = held_lab(raws(th, hs, NHELD), F.HELD)
                e = np.array([de00(a, b) for a, b in zip(Hp, Ht)])
                rec = dict(
                    set=SET,
                    truth=ts,
                    design=dn,
                    nobs=len(feats),
                    obj=f0,
                    e=e.tolist(),
                    sec=round(time.time() - t0),
                    perr={PN[i]: float(th[i] - tru[i]) for i in range(30, NP)},
                )
                out.write(json.dumps(rec) + "\n")
                out.flush()
                print(
                    SET,
                    ts,
                    dn,
                    len(feats),
                    "med %.2f p90 %.2f" % (np.median(e), np.percentile(e, 90)),
                    "nofit %.2f" % np.median(e0),
                    rec["sec"],
                    "s",
                    flush=True,
                )
