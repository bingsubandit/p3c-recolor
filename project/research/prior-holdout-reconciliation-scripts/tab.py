import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
import ev as RE

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/recon",
)
from px import *

hexes, tds, names, mixes = load("holdout", "singles")
mu = np.array([mu_prior(h, t) for h, t in zip(hexes, tds)])
tgt = np.array([[max(0.02, v * 0.85) for v in hexlin(h)] for h in hexes])
M = np.repeat(mu[:, None], 3, 1)
at = RE.inv_alb(M, tgt)
# bisection at 8000 photons, 22 iters
nf = len(hexes)
lo = np.zeros((nf, 3))
hi = np.full((nf, 3), 0.99999)
jobs = [([0], [LAYER], LAYER, 7 + c) for i in range(nf) for c in range(3)]
mm = M.reshape(-1, 1)
for it in range(22):
    mid = np.where(lo > 0, 1 - np.sqrt((1 - lo) * (1 - hi)), (lo + hi) / 2)
    r = run(jobs, mm, mid.reshape(-1, 1), 8000).reshape(nf, 3)
    below = r < tgt
    lo = np.where(below, mid, lo)
    hi = np.where(below, hi, mid)
ab = (lo + hi) / 2
# check solo reflectance at 100k photons, fresh seed
chk = [([0], [LAYER], LAYER, 991 + c) for i in range(nf) for c in range(3)]
Rt = run(chk, mm, at.reshape(-1, 1), 100000).reshape(nf, 3)
Rb = run(chk, mm, ab.reshape(-1, 1), 100000).reshape(nf, 3)
for i in range(nf):
    print(
        f"{names[i][:18]:18s} mu {mu[i]:5.2f} tgt {np.round(tgt[i],3)} tab-alb {np.round(1-at[i],5)} R {np.round(Rt[i],3)} | bis 1-alb {np.round(1-ab[i],5)} R {np.round(Rb[i],3)}"
    )
print(
    "solo dE table %.2f  bisect %.2f"
    % (
        np.median([de00(lab(t), lab(r)) for t, r in zip(tgt / 0.85, Rt / 0.85)]),
        np.median([de00(lab(t), lab(r)) for t, r in zip(tgt / 0.85, Rb / 0.85)]),
    )
)
np.savez("albs.npz", at=at, ab=ab, mu=mu)
