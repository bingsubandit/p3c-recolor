import sys, json, re, math, numpy as np

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/recon",
)
from lib import *
from fractions import Fraction

ROOT = "/home/claude/fs-app/data/benchmark/prusa/"
TDN = json.load(open(ROOT + "filament-td.json"))["td"]


def nm(n):
    n = re.sub(r"^\d+\s*-\s*", "", n).strip()
    if n.startswith(("Prusament", "PLA")):
        n = n.replace("Prusament PLA ", "").replace("PLA ", "", 1)
    return n


def load(s, order="bench"):
    R = [json.loads(l) for l in open(ROOT + s + "-set.jsonl")]
    td = {}
    names = {}
    for r in R:
        if len(r["combinations"]) == 1:
            h = r["hex"].lower()
            names[h] = nm(r.get("note", ""))
            if names[h] in TDN:
                td[h] = TDN[names[h]]
    src = [r for r in R if len(r["combinations"]) > 1] if order == "bench" else R
    hexes = list(
        dict.fromkeys(c["hex"].lower() for r in src for c in r["combinations"])
    )
    mixes = [
        dict(
            slots=[hexes.index(c["hex"].lower()) for c in r["combinations"]],
            ratios=[c["ratio"] for c in r["combinations"]],
            lab=(r["lab"]["L"], r["lab"]["a"], r["lab"]["b"]),
        )
        for r in R
        if len(r["combinations"]) > 1
    ]
    return hexes, [td.get(h) for h in hexes], [names.get(h, h) for h in hexes], mixes


def mu_prior(h, td, A=3.06, p=0.4, q=0.375, off=1.02, tdref=2.5):
    tmax = max(hexlin(h))
    ok = td is not None and td > 0
    mu = A * ((td if ok else tdref) / tdref) ** -p * (off - tmax) ** -q
    if lab(hexlin(h))[0] < 25:
        mu = max(mu, 14 / (td if ok else 2.15))
    if ok and td > 10:
        mu = min(mu, 14 / td)
    return min(250, mu)


def mu_legacy(h, td):
    return 14 / (td if td else 2.15)


def roles(hexes):
    L = [lab(hexlin(h)) for h in hexes]
    Ls = [l[0] for l in L]
    dk = int(np.argmin(Ls))
    wh = int(np.argmax(Ls))
    dark = [dk] if len(hexes) > 1 and Ls[dk] < 25 else []
    white = [wh] if Ls[wh] >= 70 and math.hypot(L[wh][1], L[wh][2]) <= 25 else []
    return dark, white


def den(rs):
    d = 1
    for r in rs:
        q = Fraction(r).limit_denominator(12).denominator
        d = d * q // math.gcd(d, q)
    return d


def evaluate(
    s="holdout",
    rule="prior",
    tdmode="pub",
    evalP=2000,
    invP=1000,
    iters=14,
    seed=7,
    invseed=7,
    geom="app",
    lh=0.15,
    level=1.0,
    cap=0.97,
    order="bench",
    mufn=None,
    ret=False,
    theta=90.0,
    nseeds=1,
    invmode="bisect",
):
    hexes, tds, names, mixes = load(s, order)
    if tdmode == "none":
        tds = [None] * len(tds)
    f = mufn or (mu_prior if rule == "prior" else mu_legacy)
    mu = np.array([f(h, t) for h, t in zip(hexes, tds)])
    tgt = np.array([[min(cap, max(0.02, v * level)) for v in hexlin(h)] for h in hexes])
    # bisection identical to invertChannel (seed invseed+c, layer model.layer)
    nf = len(hexes)
    lo = np.zeros((nf, 3))
    hi = np.full((nf, 3), 0.99999)
    jobs = [([0], [LAYER], LAYER, invseed + c) for i in range(nf) for c in range(3)]
    mm = np.repeat(mu, 3).reshape(-1, 1)
    for it in range(iters):
        mid = np.where(lo > 0, 1 - np.sqrt((1 - lo) * (1 - hi)), (lo + hi) / 2)
        r = run(jobs, mm, mid.reshape(-1, 1), invP, theta=90.0).reshape(nf, 3)
        below = r < tgt
        lo = np.where(below, mid, lo)
        hi = np.where(below, hi, mid)
    alb = (lo + hi) / 2
    if invmode == "table":
        import importlib

        sys.path.insert(
            0,
            "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
        )
        RE = importlib.import_module("ev")
        alb = RE.inv_alb(np.repeat(mu[:, None], 3, 1), tgt)
    mut = np.repeat(mu[:, None], 3, 1)
    dark, white = roles(hexes)
    mx = [
        (m["slots"], m["ratios"], LAYER if geom == "app" else den(m["ratios"]) * lh)
        for m in mixes
    ]
    P = 0
    for k in range(nseeds):
        P = P + predict(
            mx,
            mut,
            alb,
            evalP,
            dark=dark,
            white=white,
            patch=True,
            seed=seed + 1000 * k,
            theta=theta,
        )
    P = P / nseeds / level
    e = np.array([de00(m["lab"], lab(p)) for m, p in zip(mixes, P)])
    if ret:
        return e, dict(
            hexes=hexes, names=names, tds=tds, mu=mu, alb=alb, mixes=mixes, P=P
        )
    return e


def stats(e):
    return "%.2f / %.2f / %.2f" % (np.median(e), np.percentile(e, 90), e.mean())


if __name__ == "__main__":
    kw = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}
    print(stats(evaluate(**kw)), kw)
