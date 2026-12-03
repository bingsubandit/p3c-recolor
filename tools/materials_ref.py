#!/usr/bin/env python3
"""Reference values for app/src/lib/lightmodel/v2/materials.test.ts -> app/tests/fixtures/materials_v2_ref.json.

Calls mdl.py::materials (calibration-print-design-scripts) on a few recipes and parameter sets and records
the sub-layer stack and the optics of every material (base and virtual), per channel.

Usage: python3 tools/materials_ref.py <dir containing mdl.py and cpk.py>
"""

import json, sys, pathlib
import numpy as np

sys.path.insert(0, sys.argv[1])
import mdl  # noqa: E402

C, M, Y, K, W = 0, 1, 2, 3, 4
CASES = [
    ("K/W 30/70", [K, W], [0.3, 0.7], dict(dK=0.002, dC=0.002, hW=0.1, hC=0.3)),
    ("K/C 40/60", [C, K], [0.6, 0.4], dict(dK=0.004, dC=0.003, hW=0.1, hC=0.3)),
    ("C/M/K", [C, M, K], [0.3, 0.2, 0.5], dict(dK=0.002, dC=0.004, hW=0.2, hC=0.35)),
    ("W/K/Y", [W, K, Y], [0.5, 0.15, 0.35], dict(dK=0.003, dC=0.002, hW=0.1, hC=0.25)),
    (
        "K/M 10/90 no dispersal",
        [K, M],
        [0.1, 0.9],
        dict(dK=0.002, dC=0.002, hW=0.0, hC=0.0),
    ),
]
P = 0.2
th0 = mdl.base_theta(1)
out = {"layer": P, "cases": []}
for name, comps, ratios, p in CASES:
    th = th0.copy()
    for k, v in p.items():
        th[mdl.IX[k]] = v
    mu, al, g = mdl.optics(th)
    case = dict(
        name=name,
        comps=comps,
        ratios=ratios,
        params=p,
        ri=float(th[mdl.IX["Ri"]]),
        mut=mu.tolist(),
        alb=al.tolist(),
        g=g.tolist(),
        channels=[],
    )
    for ch in range(3):
        fil, z, mut, alb, gg = mdl.materials(th, comps, ratios, P, ch)
        case["channels"].append(
            dict(
                fil=[int(x) for x in fil],
                zend=z.tolist(),
                mut=mut.tolist(),
                alb=alb.tolist(),
                g=gg.tolist(),
            )
        )
    out["cases"].append(case)
dest = (
    pathlib.Path(__file__).resolve().parent.parent
    / "app/tests/fixtures/materials_v2_ref.json"
)
dest.write_text(json.dumps(out, indent=1))
print("wrote", dest)
