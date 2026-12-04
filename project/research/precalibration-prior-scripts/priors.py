import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from ev import *


def td_hex(f):
    L = lab(hexlin(f["hex"]))
    return math.exp(-1.0082 + 0.0209 * L[0] + 0.0132 * math.hypot(L[1], L[2]))


def tdof(f, th):
    if f.get("td"):
        return min(f["td"], th.get("tdmax", 100))
    return td_hex(f) * th.get("tdhs", 1.0) if th.get("tdhex") else th.get("dtd", 2.15)


def tgt(f, th):
    t = hexlin(f["hex"])
    if th.get("g", 1) != 1:  # darken/saturate: power on normalised channels
        t = t ** th["g"]
    return np.maximum(0.02, t * WL * th.get("s", 1.0))


def P_base(th):
    """app today: grey mu = K/TD^p, albedo inverted"""

    def f(fs):
        mu = np.array(
            [[th.get("K", 14) / tdof(f, th) ** th.get("p", 1)] * 3 for f in fs]
        )
        return mu, inv_alb(mu, np.array([tgt(f, th) for f in fs]))

    return f


def P_sa(th):
    """grey scattering mu_s = Ks/TD^p; per-channel mu_a inverted from hex"""

    def f(fs):
        mus = np.array(
            [[th.get("Ks", 14) / tdof(f, th) ** th.get("p", 1)] * 3 for f in fs]
        )
        mua = inv_mua(mus, np.array([tgt(f, th) for f in fs]))
        mut = mus + mua
        return mut, mus / mut

    return f


def P_gam(th):
    """per-channel mu_t = K/TD * (t_c/tmax)^-gam, albedo inverted"""

    def f(fs):
        T = np.array([tgt(f, th) for f in fs])
        g = np.array([[th.get("K", 14) / tdof(f, th) ** th.get("p", 1)] for f in fs])
        mu = g * (T / T.max(1, keepdims=True)) ** (-th.get("gam", 0.5))
        mu = np.minimum(mu, 250)
        return mu, inv_alb(mu, T)

    return f


SETS = {
    "MT": (CK_FIL, MT_MIX, "p3c"),
    "PF": (PF_FIL, PF_MIX, "prusa"),
    "PH": (PH_FIL, PH_MIX, "prusa"),
    "CK": (CK_FIL, CK_MIX, "p3c"),
}


def score(
    P, th, sets=("PF", "PH", "CK"), photons=3000, lh=0.15, patch=True, verbose=False
):
    out = {}
    for s in sets:
        F, MX, k = SETS[s]
        e = evaluate(P(th), F, MX, k, photons=photons, lh=lh, patch=patch)
        out[s] = (np.median(e), np.percentile(e, 90))
        if verbose and s == "CK":
            print("   CK", " ".join("%s:%.0f" % (m["name"], x) for m, x in zip(MX, e)))
    return out


def fmt(o):
    return " | ".join("%s %.1f/%.1f" % (k, v[0], v[1]) for k, v in o.items())


def P_eff(th):
    """TD constrains diffusion attenuation: mu_t*sqrt(3(1-a_best)) = c/TD (q=0.5); a from hex inversion; fixed point"""
    c = th.get("c", 14)
    q = th.get("q", 0.5)
    umin = th.get("umin", 1e-3)
    umax = th.get("umax", 1.0)
    it = th.get("it", 6)
    mx = th.get("mumax", 200)

    def f(fs):
        T = np.array([tgt(f, th) for f in fs])
        td = np.array([tdof(f, th) for f in fs])
        mu = c / td
        for _ in range(it):
            a = inv_alb(np.repeat(mu[:, None], 3, 1), T)
            u = np.clip(1 - a.max(1), umin, umax)
            mu_new = np.minimum(c / (td * (3 * u) ** q), mx)
            mu = np.exp(0.5 * np.log(mu) + 0.5 * np.log(mu_new))
        M = np.repeat(mu[:, None], 3, 1)
        return M, inv_alb(M, T)

    return f


def logmu_lin(f, b):
    L = lab(hexlin(f["hex"]))
    C = math.hypot(L[1], L[2])
    t = math.log(f["td"]) - math.log(2.5) if f.get("td") else b[2]
    return b[0] + b[1] * t + b[3] * (L[0] - 50) / 50 + b[4] * C / 50


def P_lin(th):
    b = th["b"]

    def f(fs):
        mu = np.array([[min(250, math.exp(logmu_lin(f, b)))] * 3 for f in fs])
        return mu, inv_alb(mu, np.array([tgt(f, th) for f in fs]))

    return f


BAD = {
    "Prusa Orange",
    "Azure Blue",
    "Fiberlogy Easy PLA Magenta",
    "Fiberlogy Easy PLA Cyan",
    "Simply Green",
}


def subset(s, excl):
    F, MX, k = SETS[s]
    MX = [m for m in MX if not any(F[h]["name"] in excl for h in m["hex"])]
    F = {h: F[h] for h in {h for m in MX for h in m["hex"]}}
    return F, MX, k


def cd(fun, x, steps, rounds=3):
    x = np.array(x, float)
    best = fun(x)
    st = np.array(steps, float)
    for r in range(rounds):
        for i in range(len(x)):
            for d in (1, -1):
                while True:
                    y = x.copy()
                    y[i] += d * st[i]
                    v = fun(y)
                    if v < best - 1e-3:
                        best, x = v, y
                        print("   ", np.round(x, 3), "%.3f" % v, flush=True)
                    else:
                        break
        st /= 2
    return x, best


def P_lg(th):
    """grey mu from P_lin features, times per-channel factor (t_c/t_max)^-gam (gam may be negative)"""
    b = th["b"]
    gam = th.get("gam", 0.0)

    def f(fs):
        T = np.array([tgt(f, th) for f in fs])
        g = np.array([[math.exp(logmu_lin(f, b))] for f in fs])
        mu = np.minimum(g * (T / T.max(1, keepdims=True)) ** (-gam), 250)
        return mu, inv_alb(mu, T)

    return f


def feat_mu(f, b):
    t = hexlin(f["hex"])
    tmax = t.max()
    td = f.get("td")
    lt = (
        (math.log(max(td, b[5] if len(b) > 5 else 0.0)) - math.log(2.5)) if td else b[2]
    )
    return (
        b[0]
        + b[1] * lt
        + b[3] * math.log(1.02 - tmax)
        + (b[4] * math.log(1.02 - t.min()) if len(b) > 4 else 0)
    )


def P_feat(th):
    b = th["b"]

    def f(fs):
        mu = np.array([[min(250, math.exp(feat_mu(f, b)))] * 3 for f in fs])
        return mu, inv_alb(mu, np.array([tgt(f, th) for f in fs]))

    return f


def P_featk(th):
    b = th["b"]
    LK = th.get("LK", 25)

    def f(fs):
        mus = []
        for x in fs:
            m = math.exp(feat_mu(x, b))
            L = lab(hexlin(x["hex"]))[0]
            if L < LK:
                m = max(m, 14 / (x["td"] if x.get("td") else 2.15))
            mus.append([min(250, m)] * 3)
        mu = np.array(mus)
        return mu, inv_alb(mu, np.array([tgt(x, th) for x in fs]))

    return f
