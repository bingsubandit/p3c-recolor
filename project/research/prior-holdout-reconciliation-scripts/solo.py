from px import *

# Solo-wall reproduction error of the albedo inversion vs photons, Prusa fitting-set filaments only (no mixes used)
hexes, tds, names, mixes = load("fitting", "singles")
mu = np.array([mu_prior(h, t) for h, t in zip(hexes, tds)])
nf = len(hexes)
tgt = np.array([[min(0.97, max(0.02, v)) for v in hexlin(h)] for h in hexes])
mm = np.repeat(mu, 3).reshape(-1, 1)
chk = [([0], [LAYER], LAYER, 991 + c) for i in range(nf) for c in range(3)]
for N in (1000, 8000, 30000, 100000):
    lo = np.zeros((nf, 3))
    hi = np.full((nf, 3), 0.99999)
    jobs = [([0], [LAYER], LAYER, 7 + c) for i in range(nf) for c in range(3)]
    for it in range(14):
        mid = np.where(lo > 0, 1 - np.sqrt((1 - lo) * (1 - hi)), (lo + hi) / 2)
        r = run(jobs, mm, mid.reshape(-1, 1), N).reshape(nf, 3)
        below = r < tgt
        lo = np.where(below, mid, lo)
        hi = np.where(below, hi, mid)
    a = (lo + hi) / 2
    R = run(chk, mm, a.reshape(-1, 1), 400000).reshape(nf, 3)
    d = np.array([de00(lab(t), lab(x)) for t, x in zip(tgt, R)])
    rel = np.median(R / tgt - 1)
    print(
        f"inv photons {N:6d}: solo dE00 at independent 400k check median {np.median(d):.2f} max {d.max():.2f}; median rel. reflectance bias {100*rel:+.1f}%",
        flush=True,
    )
