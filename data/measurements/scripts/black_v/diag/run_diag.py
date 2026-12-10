"""Run D1, D2 and D3 of print V on the artifacts of black_v_diag.sim.ts.

  python3 run_diag.py --variant G2 --resid resid-G2.json --records ../../../black_v/V1_records.json \
      --profiles DIR_WITH_prof_AND_reeval_FILES --out diag-G2.json

D3 needs, in --profiles: grid-<v>.json, reeval-<v>-opt-opt-p1000000.json (the optimum, seeds 0 and 1), prof-<v>-<key>-<k>.json
per grid point and, for points D3 flags as unclear, reeval-<v>-<key>-<k>-p2000000.json plus reeval-<v>-opt-opt-p2000000.json.
Prints the report and the list of reruns still needed.
"""

import argparse
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import d1  # noqa: E402
import d2  # noqa: E402
import d3  # noqa: E402


def primary_pi(records, meta):
    prim = {"F": "V1_F_APC_0046", "T": "V1_T_APC_0043"}
    pi = {}
    for rec in records["records"]:
        if rec["photo_key"] == prim["F"] or rec["photo_key"] == prim["T"]:
            pi[rec["id"]] = rec["PI"]
    return [pi[m["id"]] for m in meta]


def load(path):
    with open(path) as f:
        return json.load(f)


def run_d3(v, res, d1rep, pdir):
    grid = load(os.path.join(pdir, f"grid-{v}.json"))["grid"]
    opt1 = load(os.path.join(pdir, f"reeval-{v}-opt-opt-p1000000.json"))["evals"]
    opt2f = os.path.join(pdir, f"reeval-{v}-opt-opt-p2000000.json")
    opt2 = load(opt2f)["evals"] if os.path.exists(opt2f) else None
    out = {}
    for key, g in grid.items():
        pts = []
        for f in sorted(glob.glob(os.path.join(pdir, f"prof-{v}-{key}-*.json"))):
            p = load(f)
            rr = os.path.join(pdir, f"reeval-{v}-{key}-{p['k']}-p2000000.json")
            pts.append(
                {
                    "value": p["value"],
                    "k": p["k"],
                    "evals": p["evals"],
                    "rerun": load(rr)["evals"] if os.path.exists(rr) else None,
                    "rerun_opt": opt2,
                }
            )
        out[key] = d3.analyse_param(
            key,
            opt1,
            pts,
            d1rep["phi_hat"],
            d1rep["df"],
            (g["bounds"]["lo"], g["bounds"]["hi"]),
            g["optimum"],
            g["onBound"],
        )
        out[key]["optimum"] = g["optimum"]
        out[key]["sd"] = g["sd"]
        out[key]["bounds"] = g["bounds"]
        out[key]["n_points_run"] = len(pts)
        out[key]["n_points_grid"] = len(g["points"])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--variant", required=True)
    ap.add_argument("--resid", required=True)
    ap.add_argument("--records", required=True)
    ap.add_argument("--profiles")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    res = load(a.resid)
    pi = primary_pi(load(a.records), res["meta"])
    rep = {
        "variant": a.variant,
        "photons": res["photons"],
        "cost": res["cost"],
        "costSd": res["costSd"],
    }
    rep["D1"] = d1.analyse(res)
    rep["D2"] = d2.analyse(res, pi)
    if a.profiles:
        rep["D3"] = run_d3(a.variant, res, rep["D1"], a.profiles)
    with open(a.out, "w") as f:
        json.dump(rep, f, indent=1, default=float)
    d = rep["D1"]
    print(
        f"{a.variant} D1: F {d['F']:.3f} nu_hat {d['nu_hat']:.2f} p_eff {d['p_eff']:.2f} df {d['df']:.2f} Birge {d['birge']:.3f} tau {d['paule_mandel_tau']:.3f} p {float('nan') if d['p_value'] is None else d['p_value']:.4f} -> {d['verdict']}"
    )
    for view in ("F", "T"):
        w = d["views"][view]
        print(
            f"  view {view}: F {w['F']:.3f} p_eff {w['p_eff']:.2f} Birge {w['birge']:.3f} tau {w['paule_mandel_tau']:.3f}"
        )
    print(
        "D2 (Holm-adjusted p): "
        + ", ".join(f"{b} {x['p_holm']:.4f}" for b, x in rep["D2"].items())
    )
    for key, x in rep.get("D3", {}).items():
        print(
            f"D3 {key}: {x['class']} interval {x['interval']} threshold {x['threshold']:.2f} rerun needed at {x['need_rerun']}"
        )


if __name__ == "__main__":
    main()
