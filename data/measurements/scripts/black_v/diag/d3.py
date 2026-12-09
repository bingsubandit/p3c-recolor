"""D3, profile likelihood of the core parameters (pre-registration: post-V1/README.md).

For each grid point the parameter is held fixed and the rest refitted (the lowest cost over the refits is kept), the cost is
re-evaluated at 1M photons with common seeds 0 and 1, and Delta = 2 (cost_point - cost_optimum) (the chi-square difference; the
cost is 0.5 |r|^2 priors included). A point is inside the interval when Delta / phi_hat <= F_0.95(1, df) with phi_hat = r'r / df
(df = n - p_eff of D1), F_0.90 when the optimum sits on a bound (Self and Liang 1987: the boundary halves the chi-square of the
null, so the nominal 0.90 level of the unrestricted statistic gives the 0.95 one-sided level). A point is decided only when
Delta is clear of the threshold by 1.645 sd of Delta, otherwise it is rerun once at twice the photons. Classes: identified
(excluded on both sides, interval inside the bounds), one-sided (excluded on one side only), flat (no point excluded),
multimodal (excluded points between included ones).
"""

import numpy as np
from scipy import stats

Z_CLEAR = 1.645


def delta_and_sd(opt_evals, pt_evals):
    """Per seed Delta_s = 2 (c_pt - c_opt), sd_s = 2 sqrt(sd_pt^2 + sd_opt^2) (conservative: the common seeds correlate the
    two costs); mean over the seeds, sd of the mean for independent seeds."""
    d = np.array([2 * (p["cost"] - o["cost"]) for o, p in zip(opt_evals, pt_evals)])
    sd = np.array(
        [2 * np.hypot(p["costSd"], o["costSd"]) for o, p in zip(opt_evals, pt_evals)]
    )
    return float(d.mean()), float(np.sqrt((sd**2).sum()) / len(d))


def threshold(phi_hat, df, on_bound):
    return phi_hat * float(stats.f.ppf(0.90 if on_bound else 0.95, 1, df))


def point_status(delta, sd, thr):
    if delta - Z_CLEAR * sd > thr:
        return "excluded"
    if delta + Z_CLEAR * sd < thr:
        return "included"
    return "unclear"


def classify(values, statuses, bounds, opt):
    """values increasing; statuses 'included' | 'excluded' | 'unclear'. Returns class, interval (linear in the status
    boundary is not interpolated here: the interval is given by the extreme included points and the neighbouring excluded ones)."""
    inc = [i for i, s in enumerate(statuses) if s == "included"]
    exc = [i for i, s in enumerate(statuses) if s == "excluded"]
    if "unclear" in statuses:
        base = "undecided points: "
    else:
        base = ""
    if not exc:
        return base + "flat"
    if not inc:
        return base + "undecided"
    lo_i, hi_i = min(inc), max(inc)
    if any(lo_i < i < hi_i for i in exc):
        return base + "multimodal"
    left = any(i < lo_i for i in exc)
    right = any(i > hi_i for i in exc)
    if left and right:
        return base + "identified"
    return base + "one-sided"


def interval(values, deltas, thr, opt):
    """Interval of the parameter where Delta <= thr, the crossings by linear interpolation of Delta between grid points,
    None at a side where the grid never exceeds the threshold (the interval runs to that bound)."""
    v = np.asarray(values, float)
    d = np.asarray(deltas, float)
    order = np.argsort(v)
    v, d = v[order], d[order]
    k = int(np.argmin(np.abs(v - opt)))

    def cross(rng):
        for a, b in rng:
            if d[b] > thr >= d[a]:
                return float(v[a] + (thr - d[a]) / (d[b] - d[a]) * (v[b] - v[a]))
        return None

    left = cross([(i + 1, i) for i in range(k - 1, -1, -1)])
    right = cross([(i, i + 1) for i in range(k, len(v) - 1)])
    return {"low": left, "high": right}


def analyse_param(entry, opt_evals, points, phi_hat, df, bounds, opt, on_bound):
    """points: list of {value, evals: [{cost, costSd}, {cost, costSd}], rerun: optional same shape at 2x photons}."""
    thr = threshold(phi_hat, df, on_bound)
    rows = []
    for p in sorted(points, key=lambda q: q["value"]):
        dlt, sd = delta_and_sd(opt_evals, p["evals"])
        st = point_status(dlt, sd, thr)
        rerun = None
        if st == "unclear" and p.get("rerun") is not None:
            ro = p.get("rerun_opt") or opt_evals
            d2, s2 = delta_and_sd(ro, p["rerun"])
            st2 = point_status(d2, s2, thr)
            rerun = {"delta": d2, "sd": s2, "status": st2}
            dlt, sd, st = d2, s2, st2
        rows.append(
            {"value": p["value"], "delta": dlt, "sd": sd, "status": st, "rerun": rerun}
        )
    values = [r["value"] for r in rows]
    cls = classify(values, [r["status"] for r in rows], bounds, opt)
    iv = interval(values, [r["delta"] for r in rows], thr, opt)
    need_rerun = [
        r["value"] for r in rows if r["status"] == "unclear" and r["rerun"] is None
    ]
    return {
        "class": cls,
        "interval": iv,
        "threshold": thr,
        "F_level": 0.90 if on_bound else 0.95,
        "points": rows,
        "need_rerun": need_rerun,
    }
