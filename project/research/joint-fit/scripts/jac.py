"""Local identifiability of (mu_t, albedo): Jacobian of Lab residuals w.r.t. log mu_t and logit albedo
(30 params, albedo free, no inversion), for walls alone and walls + wedge (photo 1).
usage: jac.py model.json|shipped out.json"""

import sys, json, numpy as np

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/joint",
)
import engine as E
from engine import *

src, out = sys.argv[1], sys.argv[2]
if src == "shipped":
    m = invert(Model(shipped().mu, shipped().Rb))
else:
    j = json.load(open(src))
    m = Model(j["mu"], j["Rb"], j.get("gv", j.get("gvec")), alb=j["alb"])
PURE = [(f'pure {"CMYKW"[f]}', [f], [1.0], -1, 1.2, list(BASE[f])) for f in range(5)]


def res_walls(m):
    return np.concatenate(
        [lab(pred_item(m, it)) - lab(it[5]) for it in list(WALL) + PURE]
    )


def res_wedge(m):
    return np.concatenate([lab(p) - lab(q) for f, t, s, p, q in wedge_pairs(m)])


def setp(m, k, val):
    m2 = m.copy()
    f, ch, kind = k
    if kind == "mu":
        m2.mu[f, ch] = np.exp(val)
    else:
        m2.alb[f, ch] = 1 / (1 + np.exp(-val))
    return m2


keys = [(f, ch, kind) for f in range(5) for ch in range(3) for kind in ("mu", "alb")]


def p0(k):
    f, ch, kind = k
    return (
        np.log(m.mu[f, ch])
        if kind == "mu"
        else np.log(m.alb[f, ch] / (1 - m.alb[f, ch]))
    )


H = 0.1
Jw = []
Jd = []
for k in keys:
    a = setp(m, k, p0(k) + H)
    b = setp(m, k, p0(k) - H)
    Jw.append((res_walls(a) - res_walls(b)) / (2 * H))
    Jd.append((res_wedge(a) - res_wedge(b)) / (2 * H))
    print(k, flush=True)
Jw = np.array(Jw).T
Jd = np.array(Jd).T
np.savez(out.replace(".json", ".npz"), Jw=Jw, Jd=Jd)


def stats(J, nw):
    # Fisher with unit (1 Lab unit) residual noise; tiny ridge prior (sd 3 in log/logit) only to keep it invertible
    F = J.T @ J + np.eye(J.shape[1]) / 9.0
    s = np.linalg.svd(J, compute_uv=False)
    Cv = np.linalg.inv(F)
    sd = np.sqrt(np.diag(Cv))
    tab = {}
    for i, k in enumerate(keys):
        if k[2] != "mu":
            continue
        j = i + 1
        tab[f'{"CMYKW"[k[0]]}{"RGB"[k[1]]}'] = dict(
            sd_logmu=float(sd[i]),
            sd_logitalb=float(sd[j]),
            corr=float(Cv[i, j] / sd[i] / sd[j]),
        )
    return dict(sv=s.tolist(), cond=float(s[0] / s[-1]), table=tab)


R = {"walls": stats(Jw, 1), "walls+wedge": stats(np.vstack([Jw, Jd]), 1)}
json.dump(R, open(out, "w"), indent=1)
for nm, r in R.items():
    print(nm, "cond", round(r["cond"]), "smallest sv", np.round(r["sv"][-5:], 3))
    print(
        " ".join(
            f"{k}:sd{v['sd_logmu']:.2f}/r{v['corr']:+.2f}"
            for k, v in r["table"].items()
        )
    )
