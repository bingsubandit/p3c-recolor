import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from lib import *
from data import *
from scipy.interpolate import RegularGridInterpolator

WL = 0.85
T = np.load(
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior/soltab.npz"
)
_lm = np.log(T["MU"])
_lu = np.log(T["U"])
_R = T["R"]
_RI = RegularGridInterpolator((_lm, _lu), _R, bounds_error=False, fill_value=None)


def solo(mut, alb):
    """solo wall reflectance (table) for arrays"""
    lm = np.clip(np.log(np.asarray(mut, float)), _lm[0], _lm[-1])
    lu = np.clip(np.log(np.maximum(1 - np.asarray(alb, float), 1e-5)), _lu[0], _lu[-1])
    return _RI(np.stack([lm.ravel(), lu.ravel()], -1)).reshape(np.shape(lm))


def inv_alb(mut, target):
    """albedo so that solo(mut,alb)=target (mut,target same shape)"""
    mut = np.asarray(mut, float)
    target = np.asarray(target, float)
    out = np.zeros(mut.shape)
    us = np.exp(np.linspace(_lu[0], 0, 400))
    for idx in np.ndindex(mut.shape):
        r = solo(np.full(400, mut[idx]), 1 - us)  # decreasing in u
        out[idx] = 1 - np.exp(np.interp(target[idx], r[::-1], np.log(us)[::-1]))
    return out


def inv_mua(mus, target):
    """mu_a so that solo(mus+mua, mus/(mus+mua))=target"""
    mus = np.broadcast_to(np.asarray(mus, float), np.shape(target))
    out = np.zeros(np.shape(target))
    ma = np.exp(np.linspace(np.log(1e-4), np.log(2000), 500))
    for idx in np.ndindex(np.shape(target)):
        s = mus[idx]
        r = solo(s + ma, s / (s + ma))  # decreasing in mua
        out[idx] = np.exp(np.interp(target[idx], r[::-1], np.log(ma)[::-1]))
    return out


def Lstar(h):
    return lab(hexlin(h))[0]


def roles(fils):
    """app filamentRoles approx: dark = darkest with L*<25; white = lightest with L*>70 and C<25"""
    Ls = {h: lab(hexlin(h)) for h in fils}
    dk = min(Ls, key=lambda h: Ls[h][0])
    wh = max(Ls, key=lambda h: Ls[h][0])
    dark = [dk] if Ls[dk][0] < 25 else []
    white = [wh] if Ls[wh][0] > 70 and math.hypot(*Ls[wh][1:]) < 25 else []
    return dark, white


def geom_prusa(ratios, lh):
    from fractions import Fraction

    fr = [Fraction(r).limit_denominator(12) for r in ratios]
    d = 1
    for f in fr:
        d = d * f.denominator // math.gcd(d, f.denominator)
    return d * lh


def evaluate(
    prior, F, MX, kind, photons=3000, lh=0.15, patch=True, seed=7, ret_pred=False
):
    """prior(list of filament dicts)->(mut (n,3), alb (n,3)). kind 'prusa' (absolute Lab, layer-cadence) or 'p3c'."""
    hx = list(F)
    idx = {h: i for i, h in enumerate(hx)}
    mut, alb = prior([F[h] for h in hx])
    dark, white = roles(hx) if patch else ([], [])
    dk = [idx[h] for h in dark]
    wt = [idx[h] for h in white]
    mixes = []
    for m in MX:
        comps = [idx[h] for h in m["hex"]]
        if kind == "prusa":
            mixes.append((comps, m["ratios"], geom_prusa(m["ratios"], lh)))
        else:
            mixes.append((comps, m["ratios"]))
    # stack() sorts by comp index; for prusa keep given order -> relabel comps by position
    P = predict(mixes, mut, alb, photons, dark=dk, white=wt, patch=patch, seed=seed)
    sc = 1 / WL if kind == "prusa" else 1.0
    e = np.array([de00(m["lab"], lab(p * sc)) for m, p in zip(MX, P)])
    return (e, P) if ret_pred else e


def target_of(f, scale=1.0):
    return np.maximum(0.02, hexlin(f["hex"]) * WL * scale)
