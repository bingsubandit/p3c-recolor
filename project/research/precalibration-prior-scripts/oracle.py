import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

# per-filament grey mu oracle (albedo from hex inversion), fitted on that dataset's own mixes
out = {}
for s in sys.argv[1].split(","):
    F, MX, k = SETS[s]
    hx = list(F)
    idx = {h: i for i, h in enumerate(hx)}
    T = np.array([tgt(F[h], {}) for h in hx])
    dark, white = roles(hx)
    dk = [idx[h] for h in dark]
    wt = [idx[h] for h in white]
    mu = np.array([14 / tdof(F[h], {}) for h in hx])
    mixes = [
        ([idx[h] for h in m["hex"]], m["ratios"], geom_prusa(m["ratios"], 0.15))
        if k == "prusa"
        else ([idx[h] for h in m["hex"]], m["ratios"])
        for m in MX
    ]
    sc = 1 / WL if k == "prusa" else 1

    def errs(mu, I):
        M = np.repeat(mu[:, None], 3, 1)
        A = inv_alb(M, T)
        P = predict([mixes[i] for i in I], M, A, 3000, dark=dk, white=wt)
        return np.array([de00(MX[i]["lab"], lab(p * sc)) for i, p in zip(I, P)])

    allI = list(range(len(MX)))
    e = errs(mu, allI)
    print(s, "start median %.2f" % np.median(e), flush=True)
    uses = {i: [j for j, m in enumerate(mixes) if i in m[0]] for i in range(len(hx))}
    for sw, fs in enumerate(
        ((0.35, 0.6, 1.6, 2.8), (0.6, 0.8, 1.25, 1.6), (0.8, 0.9, 1.1, 1.25))
    ):
        for i in range(len(hx)):
            I = uses[i]
            best = e[I].sum()
            bv = None
            for f in fs:
                m2 = mu.copy()
                m2[i] *= f
                e2 = errs(m2, I)
                if e2.sum() < best:
                    best, bv, be = e2.sum(), m2[i], e2
            if bv is not None:
                mu[i] = bv
                e[I] = be
        print(
            s,
            "sweep",
            sw,
            "median %.2f p90 %.2f" % (np.median(e), np.percentile(e, 90)),
            flush=True,
        )
    for h, m in zip(hx, mu):
        L = lab(hexlin(h))
        out[s + h] = dict(
            set=s,
            hex=h,
            name=F[h]["name"],
            td=F[h]["td"],
            L=L[0],
            C=math.hypot(L[1], L[2]),
            mu=m,
        )
        print(
            "  %-28s %s td %-4s L %5.1f C %5.1f  mu_opt %6.2f  14/td %5.2f"
            % (
                F[h]["name"],
                h,
                F[h]["td"],
                L[0],
                math.hypot(L[1], L[2]),
                m,
                14 / tdof(F[h], {}),
            )
        )
json.dump(out, open("oracle_%s.json" % sys.argv[1].replace(",", "_"), "w"), indent=1)
