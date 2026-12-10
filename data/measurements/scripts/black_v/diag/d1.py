"""D1, lack of fit against replicate noise (pre-registration: project/test-prints/black-V/post-V1/README.md).

Inputs: the scaled fit residuals r (rows 3*i + k, k = L, a, b; fit sigma 1.2 faces / 1.5 tiles), the Jacobian J of all
rows (prior rows included), the per-row Monte Carlo variance, and per frame the same residual function applied to that
frame's readings (same predictions and nuisance terms). Everything here is numpy and scipy only.

Method (the established formulation for each piece):
  * replicates: per view and Lab component, r[w, f] = mu_w + beta_f + e, Var e = s2[f, backing(w)] (window effects mu_w
    and frame effects beta_f fixed, variances by REML; for a variance-group model the REML equation is
    s2_g = e_g'e_g / (n_g - sum_{i in g} h_ii), h the weighted hat diagonal). Cross-check: Grubbs' estimators (1948) from
    the pairwise differences of frames. Frame-offset variance tau2: method of moments on beta_hat (variance of the F
    frame effects minus their mean sampling variance), truncated at 0.
  * Sigma_hat (one block per view and component) = diag(primary s2 by backing) + tau2 * 11' + diag(MC row variance).
    Components of different Lab channels and of different views are taken as uncorrelated.
  * F = r' Sigma_hat^-1 r / (n - p_eff) over the data rows, n = 3 * windows, p_eff = sum over the data rows of the hat
    diagonal of the FULL Jacobian (prior rows included): the effective number of parameters the data spent (penalised
    least squares). Reference F_0.95(n - p_eff, nu_hat), nu_hat from the Satterthwaite delta rule 1 / sum_k pi_k^2 / nu_k:
    pi_k = tr(Sigma_hat^-1 theta_k C_k) / n the share of variance component k, nu_k its degrees of freedom (REML:
    n_g - sum h for a group variance, F - 1 for tau2; the Monte Carlo variance is treated as known).
    nu_hat <= 4: unsupported (no verdict).
    (nu_hat as built: see the comment in analyse.)
  * Birge ratio sqrt(r'r / (n - p_eff)) and the Paule-Mandel tau (r'(I + tau2 I)^-1 r = n - p_eff, in fit-sigma units).
"""

import numpy as np
from scipy import stats

NU_MIN = 4.0


def _frame_effects_design(nw, nf):
    """Window effects (nw columns) and frame effects with sum-to-zero coding (nf - 1 columns); rows ordered w * nf + f."""
    X = np.zeros((nw * nf, nw + nf - 1))
    for w in range(nw):
        for f in range(nf):
            i = w * nf + f
            X[i, w] = 1.0
            if f < nf - 1:
                X[i, nw + f] = 1.0
            else:
                X[i, nw:] = -1.0
    return X


def reml_hetero(R, group):
    """R: (nw, nf) readings of nw windows in nf frames; group: (nw,) int group (backing) of each window.
    REML of the group-by-frame variances (Patterson and Thompson 1971): minimise
    0.5 [sum log s2 + log|X' W X| + sum w e^2] over log s2, W = diag(1/s2), e the weighted residual.
    Returns dict: s2 (nf, ng), df (nf, ng) = n_g - sum h (the REML degrees of freedom), beta (nf,), beta_cov."""
    from scipy.optimize import minimize

    R = np.asarray(R, float)
    nw, nf = R.shape
    group = np.asarray(group, int)
    ng = int(group.max()) + 1
    X = _frame_effects_design(nw, nf)
    y = R.reshape(-1)
    cell = np.array([[group[w], f] for w in range(nw) for f in range(nf)])
    flat = cell[:, 1] * ng + cell[:, 0]

    def parts(ls2):
        s2 = np.exp(ls2)[flat]
        wgt = 1.0 / s2
        XtWX = X.T @ (X * wgt[:, None])
        Ainv = np.linalg.pinv(XtWX)
        coef = Ainv @ (X.T @ (wgt * y))
        e = y - X @ coef
        return s2, wgt, XtWX, Ainv, coef, e

    def nll(ls2):
        s2, wgt, XtWX, _, _, e = parts(ls2)
        sign, logdet = np.linalg.slogdet(XtWX)
        return 0.5 * (np.log(s2).sum() + logdet + (wgt * e**2).sum())

    start = np.full(
        nf * ng,
        np.log(max(np.var(y - np.repeat(R.mean(axis=1), nf)) * nf / (nf - 1), 1e-12)),
    )
    best = minimize(
        nll,
        start,
        method="L-BFGS-B",
        bounds=[(np.log(1e-12), np.log(1e12))] * (nf * ng),
    )
    s2, wgt, XtWX, Ainv, coef, e = parts(best.x)
    h = wgt * np.einsum("ij,jk,ik->i", X, Ainv, X)
    s2m = np.exp(best.x).reshape(nf, ng)
    dfm = np.zeros((nf, ng))
    for f in range(nf):
        for g in range(ng):
            m = (cell[:, 0] == g) & (cell[:, 1] == f)
            dfm[f, g] = m.sum() - h[m].sum()
    T = np.zeros((nf, nf - 1))
    T[: nf - 1] = np.eye(nf - 1)
    T[nf - 1] = -1.0
    beta = T @ coef[nw:]
    cov = T @ Ainv[nw:, nw:] @ T.T
    return {
        "s2": s2m,
        "df": dfm,
        "beta": beta,
        "beta_var": np.diag(cov),
        "beta_cov": cov,
    }


def frame_offset_variance(beta, beta_cov):
    """Method of moments: variance of the nf frame effects minus their mean sampling variance, truncated at 0."""
    nf = len(beta)
    v = float(np.sum((beta - beta.mean()) ** 2) / (nf - 1))
    C = np.eye(nf) - np.ones((nf, nf)) / nf
    samp = float(np.trace(C @ beta_cov) / (nf - 1))
    return max(v - samp, 0.0), v, samp


def grubbs(R):
    """Grubbs' (three-cornered hat) variance of each frame from the pairwise difference variances; R (nw, nf), nf >= 3."""
    R = np.asarray(R, float)
    nf = R.shape[1]
    V = np.zeros((nf, nf))
    for f in range(nf):
        for g in range(f + 1, nf):
            V[f, g] = V[g, f] = np.var(R[:, f] - R[:, g], ddof=1)
    out = np.zeros(nf)
    for f in range(nf):
        est = []
        others = [g for g in range(nf) if g != f]
        for a in range(len(others)):
            for b in range(a + 1, len(others)):
                g, h = others[a], others[b]
                est.append(0.5 * (V[f, g] + V[f, h] - V[g, h]))
        out[f] = float(np.mean(est))
    return out


def hat_diag(J):
    """Diagonal of the hat matrix J (J'J)^-1 J' of the full Jacobian (pseudo-inverse: rank-deficient columns are harmless)."""
    J = np.asarray(J, float)
    U, s, _ = np.linalg.svd(J, full_matrices=False)
    keep = s > s.max() * 1e-10
    return np.sum(U[:, keep] ** 2, axis=1)


def paule_mandel(r, df):
    """tau (fit-sigma units) with sum r_i^2 / (1 + tau^2) = df; 0 when r'r <= df."""
    q = float(np.sum(np.square(r)))
    return 0.0 if q <= df else float(np.sqrt(q / df - 1.0))


def analyse(res, frames_primary=None):
    """res: the dict of resid-<v>.json (frames with None for windows a frame does not show). Returns the D1 report."""
    nobs = res["nObs"]
    nd = 3 * nobs
    r = np.asarray(res["r"], float)
    J = np.asarray(res["J"], float).reshape(res["m"], res["n"])
    rowvar = np.asarray(res["rowVar"], float)
    meta = res["meta"]
    H = hat_diag(J)
    prim = res.get("primary", frames_primary)
    report = {"views": {}, "n": nd}
    p_eff = float(H[:nd].sum())
    df = nd - p_eff
    # replicate model per view and component
    sigma = np.zeros((nd, nd))
    contrib = []  # (theta, C_k as (index array, kind), nu)
    comp_info = []
    for view in ("F", "T"):
        idx_w = [i for i, m in enumerate(meta) if m["view"] == view]
        frames = [f for f in res["frames"] if f["view"] == view]
        pk = prim[view]
        order = sorted(range(len(frames)), key=lambda j: frames[j]["key"] != pk)
        frames = [frames[j] for j in order]  # primary first
        nf = len(frames)
        group = [0 if meta[i]["backing"] == "K" else 1 for i in idx_w]
        vrep = {"frames": [f["key"] for f in frames], "components": []}
        for c, comp in enumerate("Lab"):
            R = np.array(
                [
                    [
                        np.nan
                        if frames[f]["r"][3 * i + c] is None
                        else frames[f]["r"][3 * i + c]
                        for f in range(nf)
                    ]
                    for i in idx_w
                ]
            )
            fit = reml_hetero(R, group)
            tau2, vbeta, samp = frame_offset_variance(fit["beta"], fit["beta_cov"])
            gr = grubbs(R) if nf >= 3 else None
            rows = np.array([3 * i + c for i in idx_w])
            s2p = fit["s2"][0]  # primary frame
            for g in (0, 1):
                sel = rows[np.array(group) == g]
                for j in sel:
                    sigma[j, j] += s2p[g]
            sigma[np.ix_(rows, rows)] += tau2
            for j in rows:
                sigma[j, j] += rowvar[j]
            comp_info.append(
                {
                    "view": view,
                    "c": c,
                    "rows": rows,
                    "group": np.array(group),
                    "s2p": s2p,
                    "dfp": fit["df"][0],
                    "tau2": tau2,
                    "nf": nf,
                }
            )
            vrep["components"].append(
                {
                    "comp": comp,
                    "s2_reml_primary_by_backing": {"K": s2p[0], "W": s2p[1]},
                    "s2_reml_all_frames": fit["s2"].tolist(),
                    "reml_df_primary": fit["df"][0].tolist(),
                    "beta": fit["beta"].tolist(),
                    "tau2_frame_offset": tau2,
                    "beta_variance_raw": vbeta,
                    "beta_sampling_variance": samp,
                    "grubbs_s2_by_frame": None if gr is None else gr.tolist(),
                }
            )
        report["views"][view] = vrep
    Sinv = np.linalg.inv(sigma)
    rd = r[:nd]
    Q = float(rd @ Sinv @ rd)
    # Satterthwaite degrees of freedom of every row's variance estimate (theta_k: primary REML variance of its backing group,
    # tau2, Monte Carlo variance known), then the reference F(df, nu_hat) with nu_hat matched to the MEAN of the plug-in statistic:
    # a row's term r^2 / var_hat has mean nu_i / (nu_i - 2) times its nominal one, so mean over the rows m = mean(nu_i / (nu_i - 2))
    # and the F(., nu_hat) with the same mean has nu_hat = 2 m / (m - 1). (Combining the degrees of freedom like a sum of
    # independent variance estimates, 1 / sum pi_k^2 / nu_k, would make the reference tighter with more groups, but the
    # plug-in inverse of a noisy variance is biased up whatever their number: synthetic null check in test_diag.py.)
    nu_rows = np.full(nd, np.inf)
    for ci in comp_info:
        for j, g in zip(ci["rows"], ci["group"]):
            th = [ci["s2p"][g], ci["tau2"]]
            nu = [max(float(ci["dfp"][g]), 1e-9), max(ci["nf"] - 1, 1)]
            tot = sum(th)
            den = sum(t**2 / n for t, n in zip(th, nu))
            nu_rows[j] = tot**2 / den if den > 0 else np.inf
    if np.any(nu_rows <= 2.0):
        nu_hat = 0.0
    else:
        mean_ratio = float(np.mean(nu_rows / (nu_rows - 2.0)))
        nu_hat = 2.0 * mean_ratio / (mean_ratio - 1.0) if mean_ratio > 1.0 else np.inf
    Fst = Q / df
    if nu_hat <= 0:
        crit, pval = float("nan"), float("nan")
    else:
        crit = (
            float(stats.f.ppf(0.95, df, nu_hat))
            if np.isfinite(nu_hat)
            else float(stats.chi2.ppf(0.95, df) / df)
        )
        pval = (
            float(stats.f.sf(Fst, df, nu_hat))
            if np.isfinite(nu_hat)
            else float(stats.chi2.sf(Q, df))
        )
    report["nu_rows_min"] = float(np.min(nu_rows))
    report.update(
        {
            "p_eff": p_eff,
            "df": df,
            "Q": Q,
            "F": Fst,
            "nu_hat": nu_hat,
            "F_crit_0.95": (crit if np.isfinite(crit) else None),
            "p_value": (pval if np.isfinite(pval) else None),
            "birge": float(np.sqrt(rd @ rd / df)),
            "paule_mandel_tau": paule_mandel(rd, df),
            "phi_hat": float(rd @ rd / df),
        }
    )
    # per view
    for view in ("F", "T"):
        rows = np.array(
            [
                3 * i + c
                for i, m in enumerate(meta)
                if m["view"] == view
                for c in range(3)
            ]
        )
        dfv = len(rows) - float(H[rows].sum())
        Qv = float(rd[rows] @ np.linalg.inv(sigma[np.ix_(rows, rows)]) @ rd[rows])
        report["views"][view].update(
            {
                "n": len(rows),
                "p_eff": float(H[rows].sum()),
                "df": dfv,
                "F": Qv / dfv,
                "birge": float(np.sqrt(rd[rows] @ rd[rows] / dfv)),
                "paule_mandel_tau": paule_mandel(rd[rows], dfv),
            }
        )
    if not np.isfinite(nu_hat) or nu_hat <= NU_MIN:
        report["verdict"] = "unsupported"
    else:
        report["verdict"] = "lack of fit" if Fst > crit else "no lack of fit detected"
    return report
