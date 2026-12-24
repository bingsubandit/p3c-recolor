"""Full simulation: print -> photo -> fit -> predict held-out, for a design (list of features).
Quasi-Gauss-Newton with the base-point Jacobian, residuals re-evaluated by MC each iteration."""

import sys, json, pickle, numpy as np, time
from multiprocessing import Pool
from mdl import *
import feats as FT
from fisher import Jac, SIG, SHEEN, GAM, PRIOR

NFIT = 8000
NTRUTH = 16000


def _task(a):
    th, spec, ch, N, seed = a
    return raw(th, spec, ch, N, seed)


POOL = None


def raws(th, specs, N, seedoff=0):
    tasks = [
        (th, s, c, N, None if seedoff == 0 else (hash((s, c)) + seedoff) % (2**31))
        for s in specs
        for c in range(3)
    ]
    vals = POOL.map(_task, tasks, chunksize=8)
    return {s: np.array(vals[3 * i : 3 * i + 3]) for i, s in enumerate(specs)}


def observe(R, feats, th):
    ys = []
    for f in feats:
        v = R[f["spec"]]
        cls = f["cls"]
        ph = f["photo"]
        gam = th[IX[GAM[ph]]]
        if cls == "back":
            ys.append(lab(0.9 * np.clip(v, 1e-6, None) ** gam))
            continue
        ks, ws = FT.ref_specs(ph, cls)
        Kr, Wr = R[ks], R[ws]
        sh = th[IX[SHEEN[cls]]]
        K0, W0 = JB.R0[JB.si[ks]], JB.R0[JB.si[ws]]
        ys.append(JB.ytrans(v, Kr, Wr, gam, sh, K0, W0, cls))
    return np.array(ys)


def held_pred(R):
    ks, ws = FT.HREF
    Kr, Wr = R[ks], R[ws]
    K0, W0 = JB.R0[JB.si[ks]], JB.R0[JB.si[ws]]
    return np.array(
        [lab(K0 + (R[h["spec"]] - Kr) / (Wr - Kr) * (W0 - K0)) for h in FT.HELD]
    )


def specs_for(feats):
    s = set(f["spec"] for f in feats)
    for f in feats:
        r = FT.ref_specs(f["photo"], f["cls"])
        if r:
            s |= set(r)
    return sorted(s, key=repr)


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
    t = th0.copy()
    sd = PRIOR_SD.copy()
    sd[0:15] = 0.35
    sd[15:30] = 0.0  # albedo: set by solo colour, keep; mu varies
    t = t + sd * r.standard_normal(NP)
    # solo-colour-consistent albedo is not enforced; the fit gets solos anyway
    return np.clip(t, LO, HI)


def fit(feats, y, th0, free, iters=7, log=None):
    """Levenberg-damped Gauss-Newton with Broyden rank-1 Jacobian updates (start: base-point Jacobian)."""
    Jf = np.array([JB.feat_J(f)[0] for f in feats])
    sig = np.array([SIG[f["cls"]] for f in feats])
    A = (Jf / sig[:, None, None]).reshape(-1, NP)[:, free].copy()
    Pm = PRIOR[np.ix_(free, free)]
    Ps = np.sqrt(np.diag(Pm))
    th = th0.copy()
    specs = specs_for(feats)

    def resid(t):
        R = raws(t, specs, NFIT)
        return ((y - observe(R, feats, t)) / sig[:, None]).ravel()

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
        # Broyden update: model residual change  r(th+d) ~ r(th) - A d
        if dth @ dth > 0:
            A += np.outer((r - rn) - A @ dth, dth) / (dth @ dth)
        if fn < f0:
            th, r, f0 = tn, rn, fn
            lam = max(lam / 3, 1e-4)
        else:
            lam *= 4
        if log:
            log(f"  it{it} obj {f0:.1f} lam {lam:.3g}")
    return th, float(np.sqrt(np.mean(r**2)))


def evaluate(design_name, feats, truth_seed, free_sets, noise=1.0):
    th0 = JB.th0
    tru = draw_truth(truth_seed, th0)
    specs = specs_for(feats)
    Rt = raws(tru, specs, NTRUTH, seedoff=17)
    rng = np.random.default_rng(truth_seed + 99)
    y = (
        observe(Rt, feats, tru)
        + rng.standard_normal((len(feats), 3))
        * np.array([SIG[f["cls"]] for f in feats])[:, None]
        * noise
    )
    hs = sorted(set(h["spec"] for h in FT.HELD) | set(FT.HREF), key=repr)
    if truth_seed not in HCACHE:
        HCACHE[truth_seed] = (
            held_pred(raws(tru, hs, NFIT)),
            held_pred(raws(th0, hs, NFIT)),
        )
    Ht, H0 = HCACHE[truth_seed]
    out = {}
    for nm, free in free_sets.items():
        st = th0.copy()
        if nm.endswith("gknown"):
            for n in ("gamF", "gamT", "gamB"):
                st[IX[n]] = tru[IX[n]]
            free = [i for i in free if PN[i] not in ("gamF", "gamT", "gamB")]
        th, rms = fit(feats, y, st, free)
        Hp = held_pred(raws(th, hs, NFIT))
        e = np.array([de00(a, b) for a, b in zip(Hp, Ht)])
        kinds = np.array([h["kind"] for h in FT.HELD])
        out[nm] = dict(
            rms=rms,
            med=float(np.median(e)),
            p90=float(np.percentile(e, 90)),
            **{k: float(np.median(e[kinds == k])) for k in sorted(set(kinds))},
            perr={PN[i]: float(th[i] - tru[i]) for i in range(30, NP)},
        )
    e0 = np.array([de00(a, b) for a, b in zip(H0, Ht)])
    out["nofit"] = dict(med=float(np.median(e0)), p90=float(np.percentile(e0, 90)))
    return out


JB = None
HCACHE = {}
