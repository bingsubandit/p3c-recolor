import pickle, numpy as np, itertools
from wm import lab
from sim3 import de00

d = pickle.load(open("sat.pkl", "rb"))
R = d["R"]
Fv = d["F"]
TS = d["TS"]
print(
    "== K-vs-W hiding contrast dE00 (skin of thickness t over an opaque black core vs a white core, 8 mm) =="
)
print("set rec " + " ".join(f"{t:>5}" for t in TS) + "   t(dE<2)  t(dE<1)")


def cross(ts, es, thr):
    for i in range(1, len(ts)):
        if es[i] < thr <= es[i - 1]:  # log-linear interpolation
            a, b = np.log(es[i - 1]), np.log(es[i])
            return ts[i - 1] + (np.log(thr) - a) / (b - a) * (ts[i] - ts[i - 1])
    return 0.0 if es[0] < thr else float("inf")


SATS = {}
for st in ("S", "TK", "TT"):
    for nm, rc in d["RECS"].items():
        es = []
        for t in TS:
            vK = np.array([R[(st, rc, t, 0, c)] for c in range(3)])
            vW = np.array([R[(st, rc, t, 1, c)] for c in range(3)])
            es.append(de00(lab(vK), lab(vW)))
        SATS[(st, nm)] = es
        print(
            f"{st:3s} {nm:10s}"
            + " ".join(f"{e:5.1f}" for e in es)
            + f"   {cross(TS,es,2):6.2f}  {cross(TS,es,1):6.2f}"
        )
print(
    "\n== extinction vs albedo: posterior sd(log mu_t), sd(logit a), corr from side-on skins over K and W =="
)
f = lambda v: 116 * np.cbrt(max(v, 1e-6)) - 16
PR = np.diag([1 / 0.7**2, 1 / 1.5**2])
SIG = 1.2


def J(name, t):
    out = []
    for ci in (0, 1):
        dl = (f(Fv[(name, t, ci, 0.05, 0)]) - f(Fv[(name, t, ci, -0.05, 0)])) / 0.1
        da = (f(Fv[(name, t, ci, 0, 0.05)]) - f(Fv[(name, t, ci, 0, -0.05)])) / 0.1
        out.append([dl, da])
    return np.array(out)


res = {}
for name in d["CASES"]:
    Js = {t: J(name, t) for t in TS}

    def post(ts):
        Fm = PR.copy()
        for t in ts:
            Fm += Js[t].T @ Js[t] / SIG**2
        S = np.linalg.inv(Fm)
        return (
            np.sqrt(S[0, 0]),
            np.sqrt(S[1, 1]),
            S[0, 1] / np.sqrt(S[0, 0] * S[1, 1]),
            np.linalg.det(S),
        )

    singles = {t: post([t]) for t in TS}
    pairs = {p: post(p) for p in itertools.combinations(TS, 2)}
    bs = min(singles, key=lambda t: singles[t][3])
    bp = min(pairs, key=lambda p: pairs[p][3])
    ref = post([0.42])
    r042 = post([0.42, 0.42])
    print(
        f"{name:16s} 0.42 alone: sd(lmu) {ref[0]:.3f} sd(lalb) {ref[1]:.3f} corr {ref[2]:+.2f} | 0.42 x2: {r042[0]:.3f} {r042[1]:.3f}"
    )
    print(
        f'{"":16s} best single t={bs}: {singles[bs][0]:.3f} {singles[bs][1]:.3f} corr {singles[bs][2]:+.2f} | best pair {bp}: {pairs[bp][0]:.3f} {pairs[bp][1]:.3f} corr {pairs[bp][2]:+.2f}'
    )
    for p in [(0.42, 0.84), (0.42, 1.26), (0.42, 2.52), (0.42, 5.0), (0.42, 10.0)]:
        print(
            f'{"":16s}   pair {p}: {pairs[p][0]:.3f} {pairs[p][1]:.3f} corr {pairs[p][2]:+.2f}'
        )
    res[name] = dict(
        singles={str(k): v for k, v in singles.items()}, bestpair=bp, best=bs
    )
pickle.dump(dict(SATS=SATS, res=res), open("sat_an.pkl", "wb"))
