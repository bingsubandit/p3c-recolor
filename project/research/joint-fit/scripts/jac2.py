"""Identifiability of mu_t in the shipped parametrisation (albedo re-inverted so each pure-filament wall
keeps its measured colour). The mu_t/albedo degeneracy is exactly how little the other data change
along that direction. Reduced Jacobian d(Lab residuals)/d(log mu_t[f,ch]) with re-inversion, walls vs walls+wedge.
usage: jac2.py model.json|shipped out.json"""

import sys, json, numpy as np

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint",
)
from engine import *

src, out = sys.argv[1], sys.argv[2]
if src == "shipped":
    m = invert(Model(shipped().mu, shipped().Rb))
else:
    j = json.load(open(src))
    m = invert(Model(j["mu"], j["Rb"], j.get("gvec")))


def rw(m):
    return np.concatenate([lab(pred_item(m, it)) - lab(it[5]) for it in WALL])


def rd(m):
    return np.concatenate([lab(p) - lab(q) for f, t, s, p, q in wedge_pairs(m)])


H = np.log(1.25)
Jw = []
Jd = []
names = []
for f in range(5):
    for ch in range(3):
        a = m.copy()
        a.mu[f, ch] *= np.exp(H)
        invert(a)
        b = m.copy()
        b.mu[f, ch] *= np.exp(-H)
        invert(b)
        Jw.append((rw(a) - rw(b)) / (2 * H))
        Jd.append((rd(a) - rd(b)) / (2 * H))
        names.append("CMYKW"[f] + "RGB"[ch])
        print(names[-1], flush=True)
Jw = np.array(Jw).T
Jd = np.array(Jd).T
np.savez(out.replace(".json", ".npz"), Jw=Jw, Jd=Jd)


def st(J, n):
    # residual noise: 3 Lab units per component (ΔE76 ~5 per item, i.e. model error, not photon noise)
    F = J.T @ J / 9.0
    s = np.linalg.svd(J / 3.0, compute_uv=False)
    sd = np.sqrt(np.diag(np.linalg.inv(F + np.eye(15) * 1e-6)))
    return dict(
        sv=s.tolist(),
        cond=float(s[0] / s[-1]),
        sens={
            nm: float(np.linalg.norm(J[:, i]) / np.sqrt(n))
            for i, nm in enumerate(names)
        },
        sd_logmu={nm: float(x) for nm, x in zip(names, sd)},
    )


R = {
    "walls": st(Jw, len(WALL)),
    "wedge": st(Jd, Jd.shape[0] // 3),
    "walls+wedge": st(np.vstack([Jw, Jd]), len(WALL) + Jd.shape[0] // 3),
}
json.dump(R, open(out, "w"), indent=1)
for k, r in R.items():
    print(k, "cond", round(r["cond"], 1), "sv min", round(r["sv"][-1], 3))
    print("  sd(log mu):", " ".join(f"{n}:{v:.2f}" for n, v in r["sd_logmu"].items()))
