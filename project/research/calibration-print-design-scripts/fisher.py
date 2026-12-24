import pickle, numpy as np, sys
from mdl import *
import feats as FT

SIG = {"wall": 1.2, "roof": 1.5, "roofT": 1.5, "top": 1.5, "back": 1.5}
SHEEN = {"wall": "sWall", "roof": "sRoof", "roofT": "sRoof", "top": "sTop"}
GAM = {"F": "gamF", "T": "gamT", "B": "gamB"}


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
        s.K0 = {}
        s.W0 = {}

    def ytrans(s, v, Kr, Wr, gam, sh, K0, W0, cls):
        if cls == "back":
            return lab(0.9 * np.clip(v, 1e-6, None) ** gam)
        vv = np.clip(v + sh, 1e-6, None) ** gam
        k = Kr**gam
        w = Wr**gam
        return lab(K0 + (vv - k) / (w - k) * (W0 - K0))

    def feat_J(s, f):
        """3xNP Jacobian (Lab per param) and y0 of a candidate feature"""
        si = s.si[f["spec"]]
        cls = f["cls"]
        ph = f["photo"]
        v = s.R0[si]
        dv = s.D[si]
        if cls == "back":
            Kr = Wr = K0 = W0 = None
            dK = dW = None
        else:
            ks, ws = FT.ref_specs(ph, cls)
            Kr = s.R0[s.si[ks]]
            Wr = s.R0[s.si[ws]]
            dK = s.D[s.si[ks]]
            dW = s.D[s.si[ws]]
            K0 = Kr
            W0 = Wr
        gi = IX[GAM[ph]]
        gam = s.th0[gi]
        shi = IX[SHEEN[cls]] if cls != "back" else None
        sh = s.th0[shi] if shi is not None else 0.0
        y0 = s.ytrans(v, Kr, Wr, gam, sh, K0, W0, cls)
        J = np.zeros((3, NP))
        e = 1e-5
        for c in range(3):
            vp = v.copy()
            vp[c] += e
            J += np.outer((s.ytrans(vp, Kr, Wr, gam, sh, K0, W0, cls) - y0) / e, dv[c])
            if cls != "back":
                kp = Kr.copy()
                kp[c] += e
                J += np.outer(
                    (s.ytrans(v, kp, Wr, gam, sh, K0, W0, cls) - y0) / e, dK[c]
                )
                wp = Wr.copy()
                wp[c] += e
                J += np.outer(
                    (s.ytrans(v, Kr, wp, gam, sh, K0, W0, cls) - y0) / e, dW[c]
                )
        J[:, gi] = (s.ytrans(v, Kr, Wr, gam + 1e-4, sh, K0, W0, cls) - y0) / 1e-4
        if shi is not None:
            J[:, shi] = (s.ytrans(v, Kr, Wr, gam, sh + 1e-5, K0, W0, cls) - y0) / 1e-5
        return J, y0

    def held_J(s, h):
        si = s.si[h["spec"]]
        ks, ws = FT.HREF
        Kr = s.R0[s.si[ks]]
        Wr = s.R0[s.si[ws]]
        v = s.R0[si]
        y0 = lab(Kr + (v - Kr) / (Wr - Kr) * (Wr - Kr))
        J = np.zeros((3, NP))
        e = 1e-5
        f = lambda v, k, w: lab(Kr + (v - k) / (w - k) * (Wr - Kr))
        for c in range(3):
            for arr, d, which in (
                (v, s.D[si], 0),
                (Kr, s.D[s.si[ks]], 1),
                (Wr, s.D[s.si[ws]], 2),
            ):
                a = [v.copy(), Kr.copy(), Wr.copy()]
                a[which][c] += e
                J += np.outer((f(*a) - y0) / e, d[c])
        return J, y0


def info_of(Jf, cls, k=1.0):
    return Jf.T @ Jf / (SIG[cls] ** 2) * k


PRIOR = np.diag(1 / PRIOR_SD**2)
