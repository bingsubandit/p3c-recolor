#!/usr/bin/env python3
"""Fits the constants of src/lib/printEstimate.ts on the Studio CLI slices and writes the leave-one-model-out
errors. Usage: estimate_fit.py DUMP.json OUT.json  (DUMP from scripts/estimate_dump.ts; tiles_64 is the same
slice as limits64 and is left out). Time = prepare + sum over layers of max(k * t_layer, slow_down_layer_time)
+ t_change * changes + t_pass * passes; grams = model grams + waste_mm3 * changes * density."""

import json, sys
import numpy as np
from scipy.optimize import least_squares

PREPARE, MIN_LAYER, DENSITY = (
    435.0,
    8.0,
    1.24,
)  # s (all slices), slow_down_layer_time, g/cm3
rows = {
    r["name"]: r
    for r in json.load(open(sys.argv[1]))
    if r["name"] != "tiles_64" and not r.get("fresh")
}
names = list(rows)


def time(r, x):
    k, tsw, tp = x
    t = np.array(r["layerSeconds"])
    return (
        PREPARE
        + np.maximum(k * t, MIN_LAYER).sum()
        + sum(r["switchesPerLayer"]) * tsw
        + tp * sum(r["layerPasses"])
    )


def grams(r, x):
    return r["modelGrams"] + x[0] * r["switches"] * DENSITY / 1000


def fit_t(ns):
    return least_squares(
        lambda x: [(time(rows[n], x) / rows[n]["cli"]["totalSeconds"] - 1) for n in ns],
        [1.2, 8, 0.5],
    ).x


def fit_g(ns):
    return least_squares(
        lambda x: [(grams(rows[n], x) / sum(rows[n]["cli"]["grams"]) - 1) for n in ns],
        [20],
    ).x


xt, xg = fit_t(names), fit_g(names)
print(
    "extrude_scale %.3f  change_seconds %.3f  pass_seconds %.3f  waste_mm3 %.2f"
    % (*xt, xg[0])
)
out = []
for n in names:
    r = rows[n]
    lt, lg = fit_t([m for m in names if m != n]), fit_g([m for m in names if m != n])
    cg = sum(r["cli"]["grams"])
    out.append(
        {
            "name": n,
            "layers": r["cli"]["layers"],
            "changes": r["cli"]["changes"],
            "seconds": r["cli"]["totalSeconds"],
            "grams": cg,
            "filamentGrams": r["cli"]["grams"],
            "fitSeconds": time(r, xt),
            "fitGrams": grams(r, xg),
            "heldOutSeconds": time(r, lt),
            "heldOutGrams": grams(r, lg),
        }
    )
    o = out[-1]
    print(
        "%-20s time %7.1f min fit %+6.1f%% held-out %+6.1f%% | grams %6.2f fit %+6.1f%% held-out %+6.1f%%"
        % (
            n,
            o["seconds"] / 60,
            100 * (o["fitSeconds"] / o["seconds"] - 1),
            100 * (o["heldOutSeconds"] / o["seconds"] - 1),
            cg,
            100 * (o["fitGrams"] / cg - 1),
            100 * (o["heldOutGrams"] / cg - 1),
        )
    )
for label, key, ref in (
    ("time", "heldOutSeconds", "seconds"),
    ("grams", "heldOutGrams", "grams"),
):
    a = np.abs([o[key] / o[ref] - 1 for o in out])
    print(
        "%s held-out |error|: median %.1f%% p90 %.1f%% max %.1f%%"
        % (label, 100 * np.median(a), 100 * np.percentile(a, 90), 100 * a.max())
    )
fresh = []
for r in json.load(open(sys.argv[1])):
    if not r.get("fresh"):
        continue
    cg = sum(r["cli"]["grams"])
    fresh.append(
        {
            "name": r["name"],
            "layers": r["cli"]["layers"],
            "changes": r["cli"]["changes"],
            "seconds": r["cli"]["totalSeconds"],
            "grams": cg,
            "filamentGrams": r["cli"]["grams"],
            "fitSeconds": time(r, xt),
            "fitGrams": grams(r, xg),
        }
    )
    print(
        "FRESH %-20s time %+6.1f%% grams %+6.1f%%"
        % (
            r["name"],
            100 * (fresh[-1]["fitSeconds"] / fresh[-1]["seconds"] - 1),
            100 * (fresh[-1]["fitGrams"] / cg - 1),
        )
    )
json.dump(
    {
        "fresh": fresh,
        "constants": {
            "extrudeScale": xt[0],
            "changeSeconds": xt[1],
            "passSeconds": xt[2],
            "wasteMm3": xg[0],
        },
        "models": out,
    },
    open(sys.argv[2], "w"),
    indent=1,
)
