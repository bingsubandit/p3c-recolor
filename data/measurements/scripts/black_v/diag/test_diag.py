"""Tests of D1, D2, D3 on synthetic inputs with known answers. Run: python3 -m pytest data/measurements/scripts/black_v/diag/test_diag.py"""

import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import d1  # noqa: E402
import d2  # noqa: E402
import d3  # noqa: E402


def test_reml_recovers_group_variances_and_frame_effects():
    rng = np.random.default_rng(1)
    nw, nf = 150, 4
    group = np.arange(nw) % 2
    sd = np.array([[1.0, 2.0], [0.5, 1.0], [2.0, 4.0], [1.0, 1.0]])  # (frame, group)
    beta = np.array([0.3, -0.3, 0.6, -0.6])
    mu = rng.normal(0, 5, nw)
    R = mu[:, None] + beta[None] + rng.normal(size=(nw, nf)) * sd[:, group].T
    fit = d1.reml_hetero(R, group)
    assert np.all(fit["s2"] / sd**2 < 2.2) and np.all(fit["s2"] / sd**2 > 0.45)
    # equal frames, two groups: pooled estimate is close
    R2 = (
        mu[:, None]
        + rng.normal(size=(nw, nf)) * np.where(group == 0, 1.0, 2.0)[:, None]
    )
    f2 = d1.reml_hetero(R2, group)
    assert np.allclose(f2["s2"].mean(axis=0), [1.0, 4.0], rtol=0.25)
    assert np.allclose(fit["beta"], beta, atol=0.4)
    # df of a group is below its size by the window and frame effects spent
    assert np.all(fit["df"] < nw / 2) and np.all(fit["df"] > nw / 2 - 40)


def test_grubbs_three_cornered_hat():
    rng = np.random.default_rng(2)
    nw = 4000
    sd = np.array([1.0, 2.0, 3.0, 1.5])
    mu = rng.normal(0, 10, nw)
    R = mu[:, None] + rng.normal(size=(nw, 4)) * sd
    assert np.allclose(d1.grubbs(R), sd**2, rtol=0.1)


def test_frame_offset_variance_zero_without_offsets_and_positive_with():
    rng = np.random.default_rng(3)
    nw, nf = 60, 4
    group = np.arange(nw) % 2
    mu = rng.normal(0, 3, nw)
    none = mu[:, None] + rng.normal(size=(nw, nf))
    t0 = d1.frame_offset_variance(
        *[d1.reml_hetero(none, group)[k] for k in ("beta", "beta_cov")]
    )[0]
    big = mu[:, None] + np.array([3.0, -3.0, 2.0, -2.0]) + rng.normal(size=(nw, nf))
    t1 = d1.frame_offset_variance(
        *[d1.reml_hetero(big, group)[k] for k in ("beta", "beta_cov")]
    )[0]
    assert t0 < 0.1 and 4.0 < t1 < 13.0


def synthetic_resid(rng, misfit=0.0, noise=1.0, nobs=48, npar=20, beta_sd=0.0):
    """A resid dict like the sim's: r orthogonal to J, other frames = primary + frame offset + new noise."""
    nd = 3 * nobs
    n = npar
    m = nd + n + 1
    J = rng.normal(size=(m, n))
    meta = []
    for i in range(nobs):
        view = "F" if i < nobs // 2 else "T"
        j = i % (nobs // 2)
        meta.append(
            {
                "id": f"{view}:{i}",
                "view": view,
                "unit": (j // 6) % 4,
                "recipe": "K10W90" if (j // 6) % 4 == 3 else "C",
                "backing": "K" if j % 2 == 0 else "W",
                "depth": 1 + (j // 2) % 3,
            }
        )
    mu = np.zeros(m)
    mu[:nd] = np.repeat(rng.normal(size=nobs) * misfit, 3)
    H = J @ np.linalg.pinv(J)
    e = rng.normal(size=m) * noise
    e[nd:] = 0
    r = (np.eye(m) - H) @ (mu + e)
    frames = []
    for view, keys in (("F", ["F0", "F1", "F2", "F3"]), ("T", ["T0", "T1", "T2"])):
        for k, key in enumerate(keys):
            beta = rng.normal() * beta_sd
            rr = []
            for i in range(nobs):
                if meta[i]["view"] != view:
                    rr += [None] * 3
                    continue
                for c in range(3):
                    if k == 0:
                        rr.append(float(r[3 * i + c]))
                    else:
                        # another frame: the same misfit mu (it is a property of the model), fresh noise
                        rr.append(float(mu[3 * i + c] + beta + rng.normal() * noise))
            frames.append({"key": key, "view": view, "r": rr})
    # the primary frame must show the same mu + its own noise: r already holds that (projected)
    return {
        "nObs": nobs,
        "n": n,
        "m": m,
        "meta": meta,
        "r": r.tolist(),
        "J": J.reshape(-1).tolist(),
        "rowVar": [0.0] * m,
        "frames": frames,
        "primary": {"F": "F0", "T": "T0"},
    }


def test_d1_null_false_positive_rate_is_near_nominal():
    """No misfit: among the runs with a supported verdict (nu_hat > 4) 'lack of fit' is rare and F is near 1."""
    v = [d1.analyse(synthetic_resid(np.random.default_rng(100 + s))) for s in range(40)]
    sup = [x for x in v if x["verdict"] != "unsupported"]
    assert len(sup) >= 10
    assert np.mean([x["verdict"] == "lack of fit" for x in sup]) <= 0.2
    assert 0.7 < np.median([x["F"] for x in sup]) < 1.5


def test_d1_detects_a_misfit_well_above_the_replicate_noise():
    reps = [
        d1.analyse(synthetic_resid(np.random.default_rng(s), misfit=3.0))
        for s in range(5, 11)
    ]
    for rep in reps:
        assert rep["birge"] > 2 and rep["paule_mandel_tau"] > 2
        assert rep["verdict"] in ("lack of fit", "unsupported")
    assert sum(r["verdict"] == "lack of fit" for r in reps) >= 3


def test_d1_p_eff_is_the_trace_of_the_data_part_of_the_hat():
    rng = np.random.default_rng(7)
    J = rng.normal(size=(30, 5))
    h = d1.hat_diag(J)
    assert h.sum() == pytest.approx(5.0)
    assert d1.paule_mandel(np.ones(10), 10) == 0.0
    assert d1.paule_mandel(2 * np.ones(10), 10) == pytest.approx(np.sqrt(3))


def test_d1_noise_larger_than_assumed_sigma_is_not_called_misfit():
    reps = [
        d1.analyse(synthetic_resid(np.random.default_rng(300 + s), noise=3.0))
        for s in range(20)
    ]
    sup = [r for r in reps if r["verdict"] != "unsupported"]
    assert all(r["birge"] > 2 for r in reps)  # the assumed sigma is too small ...
    assert (
        np.mean([r["verdict"] == "lack of fit" for r in sup]) <= 0.2
    )  # ... but the replicates say it is noise


def test_holm_matches_the_textbook_values():
    adj, rej = d2.holm([0.01, 0.04, 0.03, 0.005])
    assert np.allclose(adj, [0.03, 0.06, 0.06, 0.02])
    assert list(rej) == [True, False, False, True]


def _d2_inputs(rng, planted):
    res = synthetic_resid(rng)
    nobs = res["nObs"]
    meta = res["meta"]
    pi = np.exp(rng.normal(0, 0.2, nobs))
    J = np.array(res["J"]).reshape(res["m"], res["n"])
    blocks = d2.design_blocks(meta, pi)
    r = rng.normal(size=res["m"])
    if planted:
        Z = np.zeros(res["m"])
        Z[: 3 * nobs] = np.repeat(blocks[planted][:, 0], 3)
        r[: 3 * nobs] += 1.5 * Z[: 3 * nobs]
    r[3 * nobs :] = 0
    H = J @ np.linalg.pinv(J)
    res["r"] = ((np.eye(res["m"]) - H) @ r).tolist()
    return res, pi


def test_d2_null_has_no_rejection_and_planted_depth_effect_is_found():
    res, pi = _d2_inputs(np.random.default_rng(21), None)
    out = d2.analyse(res, pi)
    assert not any(v["reject_0.05"] for v in out.values())
    res, pi = _d2_inputs(np.random.default_rng(22), "depth")
    out = d2.analyse(res, pi)
    assert out["depth"]["reject_0.05"] and out["depth"]["p_holm"] < 0.01
    assert out["unit"]["q"] == 4


def test_d3_threshold_and_status():
    thr = d3.threshold(1.0, 100.0, False)
    assert thr == pytest.approx(3.94, abs=0.02)  # F_0.95(1, 100)
    assert d3.threshold(1.0, 100.0, True) < thr
    assert d3.point_status(10, 1, thr) == "excluded"
    assert d3.point_status(0.5, 0.2, thr) == "included"
    assert d3.point_status(thr, 1, thr) == "unclear"


def _profile(shape, values, sd=0.2):
    opt = [{"cost": 100.0, "costSd": sd / 4}] * 2
    pts = [
        {"value": v, "evals": [{"cost": 100.0 + shape(v) / 2, "costSd": sd / 4}] * 2}
        for v in values
    ]
    return opt, pts


@pytest.mark.parametrize(
    "shape, opt, onb, expected",
    [
        (lambda v: ((v - 0.5) / 0.07) ** 2, 0.5, False, "identified"),
        (lambda v: 0.0 * v, 0.5, False, "flat"),
        (lambda v: (max(v - 0.5, 0) / 0.03) ** 2, 0.5, False, "one-sided"),
        (
            lambda v: 40.0 * min(abs(v - 0.2), abs(v - 0.8)) ** 0.5 * 10
            if abs(v - 0.5) < 0.2
            else 0.0,
            0.2,
            False,
            "multimodal",
        ),
    ],
)
def test_d3_classes(shape, opt, onb, expected):
    values = list(np.linspace(0, 1, 11))
    o, pts = _profile(shape, values)
    out = d3.analyse_param("p", o, pts, 1.0, 100.0, (0.0, 1.0), opt, onb)
    assert out["class"] == expected, out["class"]


def test_d3_interval_interpolates_the_crossing_and_on_bound_uses_the_lower_level():
    values = [0.0, 0.1, 0.2, 0.3, 0.4, 0.5]
    o, pts = _profile(
        lambda v: (v / 0.1) ** 2, values
    )  # Delta = 100 v^2, optimum at the lower bound 0
    on = d3.analyse_param("p", o, pts, 1.0, 100.0, (0.0, 0.5), 0.0, True)
    off = d3.analyse_param("p", o, pts, 1.0, 100.0, (0.0, 0.5), 0.0, False)
    assert on["interval"]["high"] < off["interval"]["high"]
    assert on["interval"]["high"] == pytest.approx(
        np.sqrt(on["threshold"] / 100), abs=0.01
    )
    assert on["interval"]["low"] is None
    assert on["class"] == "one-sided"


def test_d3_unclear_point_waits_for_the_rerun():
    thr = d3.threshold(1.0, 100.0, False)
    o = [{"cost": 100.0, "costSd": 0.5}] * 2
    pts = [
        {"value": 0.0, "evals": [{"cost": 100.0, "costSd": 0.5}] * 2},
        {"value": 1.0, "evals": [{"cost": 100.0 + thr / 2, "costSd": 0.5}] * 2},
    ]
    out = d3.analyse_param("p", o, pts, 1.0, 100.0, (0.0, 1.0), 0.0, False)
    assert out["need_rerun"] == [1.0]
