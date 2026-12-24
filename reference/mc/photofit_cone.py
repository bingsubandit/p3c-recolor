import sys, json, math, statistics as st, numpy as np, random

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models",
)
from mc2c import reflect2c


def reflect2(*a):
    return reflect2c(*a)[1]


from common import lab_lin, de, lin

S = json.load(
    open(
        "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/samples.json"
    )
)
WT = 0.85


def norm(key, row):
    v = [lin(c / 255) for c in S[key]["median"]]
    w = [
        lin(c / 255)
        for c in S[{"r1": "r1_5", "r2": "r2_13", "r3": "r3_13"}[row]]["median"]
    ]
    return [WT * a / b for a, b in zip(v, w)]


C, M, Y, K, W = 0, 1, 2, 3, 4
base = [norm(f"r1_{i+1}", "r1") for i in range(5)]
items = []  # (name, comps, ratios, core, depth, measured)
for i, p in enumerate((2, 5, 10, 20, 33, 50)):
    items.append(
        (f"Y+K {p}%K", [Y, K], [1 - p / 100, p / 100], -1, 1.2, norm(f"r2_{i+1}", "r2"))
    )
for i, p in enumerate((5, 10, 20, 33, 50)):
    items.append(
        (f"K+W {p}%K", [K, W], [p / 100, 1 - p / 100], -1, 1.2, norm(f"r2_{i+7}", "r2"))
    )
items.append(("C+M+Y equal", [C, M, Y], [1 / 3] * 3, -1, 1.2, norm("r2_12", "r2")))
k = 1
for a, b, n in ((C, Y, "C+Y"), (C, M, "C+M"), (M, Y, "M+Y")):
    for p in (25, 50, 75):
        items.append(
            (
                f"{n} {p}/{100-p}",
                [a, b],
                [p / 100, 1 - p / 100],
                -1,
                1.2,
                norm(f"r3_{k}", "r3"),
            )
        )
        k += 1
for a, n in ((C, "C"), (M, "M"), (Y, "Y")):
    items.append((f"{n}+W 50/50", [a, W], [0.5, 0.5], -1, 1.2, norm(f"r3_{k}", "r3")))
    k += 1
for i, (f, c, d, n) in enumerate(
    (
        (C, W, 0.42, "C over white core"),
        (C, K, 0.42, "C over black core"),
        (M, W, 0.42, "M over white core"),
        (M, K, 0.42, "M over black core"),
        (Y, W, 0.42, "Y over white core"),
        (Y, K, 0.42, "Y over black core"),
        (W, K, 0.42, "W over black core"),
        (Y, K, 0.84, "Y 2 walls over black core"),
    )
):
    items.append((n, [f], [1.0], c, d, norm(f"r1_{i+6}", "r1")))
LH = 0.2
NPH = 15000
Ri = 0.6


def stack(comps, ratios):
    o = sorted(
        range(len(comps)), key=lambda i: comps[i]
    )  # lower slot printed first (bottom)
    fil = np.array([comps[i] for i in o])
    z = np.cumsum([ratios[i] * LH for i in o])
    return fil, z


# ---------- light simulation ----------
def mc_pred(it, mu, alb, Rb):
    name, comps, rat, core, D, _ = it
    fil, z = stack(comps, rat)
    return [
        reflect2(
            fil,
            z,
            LH,
            D,
            core,
            np.ascontiguousarray(mu[:, ch]),
            np.ascontiguousarray(alb[:, ch]),
            Rb,
            NPH,
            11 + ch,
            Ri,
        )
        for ch in range(3)
    ]


def invert(mu, Rb):
    alb = np.zeros((5, 3))
    for f in range(5):
        for ch in range(3):
            lo, hi = 0.0, 0.99999
            for _ in range(22):
                mid = 1 - math.sqrt((1 - lo) * (1 - hi)) if lo > 0 else (lo + hi) / 2
                a = alb.copy()
                a[f, ch] = mid
                r = reflect2(
                    np.array([f]),
                    np.array([LH]),
                    LH,
                    1.2,
                    -1,
                    np.ascontiguousarray(mu[:, ch]),
                    np.ascontiguousarray(a[:, ch]),
                    Rb,
                    NPH,
                    5 + ch,
                    Ri,
                )
                if r < base[f][ch]:
                    lo = mid
                else:
                    hi = mid
            alb[f, ch] = (lo + hi) / 2
    return alb


def score(pred, meas):
    return de(lab_lin(*pred), lab_lin(*meas))


def fit_mc(train, perch=False):
    mu = np.full((5, 3), 10.0)
    Rb = 0.5

    def obj(mu, Rb):
        alb = invert(mu, Rb)
        return sum(score(mc_pred(it, mu, alb, Rb), it[5]) for it in train)

    best = obj(mu, Rb)
    keys = [(f, ch) for f in range(5) for ch in (range(3) if perch else [None])] + [
        "Rb"
    ]
    for itn in range(3):
        for kk in keys:
            for fct in (0.3, 0.6, 1.6, 3.0):
                m2 = mu.copy()
                R2 = Rb
                if kk == "Rb":
                    R2 = min(
                        0.98, max(0.02, Rb * fct if fct < 1 else 1 - (1 - Rb) / fct)
                    )
                else:
                    f, ch = kk
                    if ch is None:
                        m2[f, :] *= fct
                    else:
                        m2[f, ch] *= fct
                v = obj(m2, R2)
                if v < best:
                    best, mu, Rb = v, m2, R2
    return mu, Rb, invert(mu, Rb)


# ---------- strength model ----------
def st_pred(it, s, n):
    name, comps, rat, core, D, _ = it
    out = []
    for ch in range(3):
        ws = [r * s[c][ch] for c, r in zip(comps, rat)]
        t = sum(ws)
        out.append(sum(w / t * base[c][ch] ** (1 / n) for c, w in zip(comps, ws)) ** n)
    return out


def fit_st(train, perch=False):
    s = [[1.0] * 3 for _ in range(5)]
    n = 2.4
    obj = lambda s, n: sum(score(st_pred(it, s, n), it[5]) for it in train)
    best = obj(s, n)
    keys = [(f, ch) for f in range(5) for ch in (range(3) if perch else [None])] + ["n"]
    for itn in range(6):
        for kk in keys:
            for fct in (0.3, 0.6, 0.85, 1.2, 1.6, 3.0):
                s2 = [r[:] for r in s]
                n2 = n
                if kk == "n":
                    n2 = max(1, n * fct)
                else:
                    f, ch = kk
                    for c in range(3) if ch is None else [ch]:
                        s2[f][c] *= fct
                v = obj(s2, n2)
                if v < best:
                    best, s, n = v, s2, n2
    return s, n


if __name__ == "__main__":
    which = sys.argv[1]
    perch = sys.argv[2] == "1"
    fold = int(sys.argv[3])
    K = int(sys.argv[4])
    idx = list(range(len(items)))
    random.seed(3)
    random.shuffle(idx)
    if fold < 0:
        test = []
        train = items
    else:
        test = [items[i] for i in idx[fold::K]]
        train = [items[i] for i in idx if i not in idx[fold::K]]
    if which == "mc":
        mu, Rb, alb = fit_mc(train, perch)
        P = lambda it: mc_pred(it, mu, alb, Rb)
        info = {"mu": mu.tolist(), "Rb": Rb}
    else:
        s, n = fit_st(train, perch)

        def P(it):
            return st_pred(it, s, n) if it[3] < 0 else base[it[1][0]]

        info = {"s": s, "n": n}
    res = {
        "which": which,
        "perch": perch,
        "fold": fold,
        "info": info,
        "test": [(it[0], score(P(it), it[5])) for it in test],
        "train": [(it[0], score(P(it), it[5])) for it in train],
        "pred": {it[0]: [P(it), it[5]] for it in items},
    }
    print(json.dumps(res))
