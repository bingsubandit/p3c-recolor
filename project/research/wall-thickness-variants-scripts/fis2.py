"""Linearised posterior analysis for the wall-thickness study."""

import pickle, numpy as np
from wm import *
import wm, feats2 as F

SIG = {"wall": 1.2, "roof": 1.5, "roofT": 1.5, "top": 1.5}
SHEEN = {"wall": "sWall", "roof": "sRoof", "roofT": "sRoof", "top": "sTop"}
FREEI = np.array(FREE)


class Jac:
    def __init__(s, path):
        d = pickle.load(open(path, "rb"))
        s.specs = d["specs"]
        s.th0 = d["th0"]
        out = d["out"]
        s.si = {sp: i for i, sp in enumerate(s.specs)}
        n = len(s.specs)
        s.R0 = np.zeros((n, 3))
        s.D = np.zeros((n, 3, NP))
        for (si, ch, pi, sg), v in out.items():
            if pi < 0:
                s.R0[si, ch] = v
        for (si, ch, pi, sg), v in out.items():
            if pi >= 0 and sg == 1:
                s.D[si, ch, pi] = (v - out[(si, ch, pi, -1)]) / (2 * FD[pi])
        s.cache = {}

    def has(s, spec):
        return spec in s.si

    @staticmethod
    def ytrans(v, Kr, Wr, sh, K0, W0):
        return lab(K0 + (v + sh - Kr) / (Wr - Kr) * (W0 - K0))

    def feat_J(s, f):
        key = ("f", f["spec"], f["photo"], f["cls"])
        if key in s.cache:
            return s.cache[key]
        si = s.si[f["spec"]]
        cls = f["cls"]
        ks, ws = F.ref_specs(f["photo"], cls)
        Kr = s.R0[s.si[ks]]
        Wr = s.R0[s.si[ws]]
        dK = s.D[s.si[ks]]
        dW = s.D[s.si[ws]]
        v = s.R0[si]
        dv = s.D[si]
        shi = IX[SHEEN[cls]]
        sh = s.th0[shi]
        y0 = s.ytrans(v, Kr, Wr, sh, Kr, Wr)
        J = np.zeros((3, NP))
        e = 1e-5
        for c in range(3):
            vp = v.copy()
            vp[c] += e
            J += np.outer((s.ytrans(vp, Kr, Wr, sh, Kr, Wr) - y0) / e, dv[c])
            kp = Kr.copy()
            kp[c] += e
            J += np.outer((s.ytrans(v, kp, Wr, sh, Kr, Wr) - y0) / e, dK[c])
            wp = Wr.copy()
            wp[c] += e
            J += np.outer((s.ytrans(v, Kr, wp, sh, Kr, Wr) - y0) / e, dW[c])
        J[:, shi] = (s.ytrans(v, Kr, Wr, sh + 1e-5, Kr, Wr) - y0) / 1e-5
        s.cache[key] = (J, y0)
        return J, y0

    def held_J(s, h):
        si = s.si[h["spec"]]
        wi = s.si[F.HREF]
        v = s.R0[si]
        Wr = s.R0[wi]
        f = lambda v, w: lab(v / w * Wr)
        y0 = f(v, Wr)
        J = np.zeros((3, NP))
        e = 1e-6
        for c in range(3):
            vp = v.copy()
            vp[c] += e
            J += np.outer((f(vp, Wr) - y0) / e, s.D[si][c])
            wp = Wr.copy()
            wp[c] += e
            J += np.outer((f(v, wp) - y0) / e, s.D[wi][c])
        return J, y0


PRIOR = np.diag(1 / PRIOR_SD**2)


def design(JB, recgeo):
    """recgeo: list of (recipes, geoms). returns list of feature dicts present in the jacobian"""
    out = []
    seen = set()
    for recs, geoms in recgeo:
        for r in recs:
            for g in geoms:
                f = F.feat(r, g)
                if JB.has(f["spec"]) and (f["spec"], f["photo"]) not in seen:
                    seen.add((f["spec"], f["photo"]))
                    out.append(f)
    return out


def postcov(JB, feats):
    Fm = PRIOR.copy()
    for f in feats:
        J, _ = JB.feat_J(f)
        Fm += J.T @ J / SIG[f["cls"]] ** 2
    Fi = Fm[np.ix_(FREEI, FREEI)]
    S = np.zeros((NP, NP))
    S[np.ix_(FREEI, FREEI)] = np.linalg.inv(Fi)
    return S


def predsd(JB, S, held=None):
    held = F.HELD if held is None else held
    HJ = np.array([JB.held_J(h)[0] for h in held])
    q = np.einsum("hkp,pq,hkq->hk", HJ, S, HJ)
    return np.sqrt(q.sum(1))  # per target: RMS Lab distance (sqrt summed variance)


def summarize(sd, held=None):
    held = F.HELD if held is None else held
    g = np.array([h["geom"] for h in held])
    k = np.array([h["kind"] for h in held])
    rms = lambda m: float(np.sqrt(np.mean(sd[m] ** 2))) if m.any() else float("nan")
    out = {"all": rms(np.ones(len(sd), bool))}
    for gg in [
        "cav1",
        "cav2",
        "cav3",
        "cav4",
        "cav6",
        "inf2",
        "inf3",
        "solid",
        "thin0.84",
        "thin1.26",
        "top",
    ]:
        out[gg] = rms(g == gg)
    for kk in ["kc", "kw", "kmix", "mix", "solo"]:
        out["k:" + kk] = rms(k == kk)
    out["solo K solid"] = rms(
        (k == "solo") & (g == "solid") & np.array([h["rec"][0] == (K,) for h in held])
    )
    out["K-containing"] = rms(
        np.isin(k, ["kc", "kw", "kmix"]) | np.array([h["rec"][0] == (K,) for h in held])
    )
    return out
