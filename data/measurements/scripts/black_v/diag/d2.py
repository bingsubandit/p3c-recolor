"""D2, Gauss-Newton regression of the scaled residuals on [J, Z] (pre-registration: post-V1/README.md).

If the model is right the residual is orthogonal to the Jacobian columns and to every covariate Z of the design; a Z that
explains the residual after J is a structural misfit. By Frisch-Waugh-Lovell the coefficient of a block Z in the regression
of r on [J, Z] is that of M_J r on M_J Z (M_J: projection off the columns of J, prior rows included). Inference: Wald test of
the block with the cluster-robust (CR1) covariance, clusters = windows (the three Lab rows of a window; G = 48 for V1),
F = W / q against F(q, G - 1), then Holm (1979) over the blocks at FWER 0.05. The prior rows and the anchor row enter J and
the projection but carry no Z and are not clusters of the score sum (their residuals are exact functions of the parameters).
"""

import numpy as np
from scipy import stats

BLOCKS = [
    "depth",
    "backing",
    "depth_x_backing",
    "unit",
    "K10W90_x_depth",
    "log_PI",
    "view",
]


def design_blocks(meta, pi):
    """Covariate blocks at the window level: dict name -> (nobs, q) array. meta: per window dict (view, unit, recipe, backing, depth);
    pi: patch index per window (same order). V1 has 4 units (C, Y, W, K10W90), so the unit block has 4 columns."""
    depth = np.array([m["depth"] for m in meta], float)
    bw = np.array([1.0 if m["backing"] == "W" else 0.0 for m in meta])
    units = sorted({m["unit"] for m in meta})
    k10 = np.array([1.0 if m["recipe"] == "K10W90" else 0.0 for m in meta])
    return {
        "depth": depth[:, None],
        "backing": bw[:, None],
        "depth_x_backing": (depth * bw)[:, None],
        "unit": np.array(
            [[1.0 if m["unit"] == u else 0.0 for u in units] for m in meta]
        ),
        "K10W90_x_depth": (k10 * depth)[:, None],
        "log_PI": np.log(np.asarray(pi, float))[:, None],
        "view": np.array([1.0 if m["view"] == "T" else 0.0 for m in meta])[:, None],
    }


def _project_off(J):
    U, s, _ = np.linalg.svd(J, full_matrices=False)
    U = U[:, s > s.max() * 1e-10]
    return lambda v: v - U @ (U.T @ v)


def wald_block(r, J, Zwin, nobs, tol=1e-9):
    """Zwin (nobs, q): one row per window, repeated over its three Lab rows. Returns dict F, q, p, G, delta."""
    m = len(r)
    nd = 3 * nobs
    Z = np.zeros((m, Zwin.shape[1]))
    Z[:nd] = np.repeat(Zwin, 3, axis=0)
    proj = _project_off(J)
    rt = proj(r)
    Zt = np.column_stack([proj(Z[:, j]) for j in range(Z.shape[1])])
    # rank of the residualised block (columns the model already spans drop out)
    U, s, Vt = np.linalg.svd(Zt, full_matrices=False)
    keep = s > max(s.max(), 1e-300) * 1e-8
    q = int(keep.sum())
    if q == 0:
        return {"q": 0, "F": float("nan"), "p": float("nan"), "G": nobs}
    B = Zt @ Vt[keep].T  # orthogonal basis of the residualised block, (m, q)
    BtB = B.T @ B
    delta = np.linalg.solve(BtB, B.T @ rt)
    e = rt - B @ delta
    meat = np.zeros((q, q))
    for g in range(nobs):
        rows = slice(3 * g, 3 * g + 3)
        sg = B[rows].T @ e[rows]
        meat += np.outer(sg, sg)
    G = nobs
    k = J.shape[1] + q
    c = G / (G - 1) * (nd - 1) / max(nd - k, 1)
    Binv = np.linalg.inv(BtB)
    V = c * Binv @ meat @ Binv
    W = float(delta @ np.linalg.pinv(V) @ delta)
    F = W / q
    return {
        "q": q,
        "F": F,
        "p": float(stats.f.sf(F, q, G - 1)),
        "G": G,
        "delta": delta.tolist(),
    }


def holm(p, alpha=0.05):
    """Holm step-down adjusted p-values (same order as p) and the rejection flags at FWER alpha."""
    p = np.asarray(p, float)
    k = len(p)
    order = np.argsort(p)
    adj = np.empty(k)
    run = 0.0
    for rank, i in enumerate(order):
        run = max(run, min(1.0, (k - rank) * p[i]))
        adj[i] = run
    return adj, adj <= alpha


def analyse(res, pi):
    nobs = res["nObs"]
    r = np.asarray(res["r"], float)
    J = np.asarray(res["J"], float).reshape(res["m"], res["n"])
    blocks = design_blocks(res["meta"], pi)
    out = {}
    for name in BLOCKS:
        out[name] = wald_block(r, J, blocks[name], nobs)
    adj, rej = holm([1.0 if np.isnan(out[b]["p"]) else out[b]["p"] for b in BLOCKS])
    for b, a, x in zip(BLOCKS, adj, rej):
        out[b]["p_holm"] = float(a)
        out[b]["reject_0.05"] = bool(x)
    return out
