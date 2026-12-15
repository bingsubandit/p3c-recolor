"""Regenerate reference_outputs.json from model_cone.json with the Python kernel (mc3c.reflect_slope_c).

    python3 reference/mc/make_reference_outputs.py

Keeps the parity cases (slots, ratios, angle) of the existing file and recomputes mu, albedo, Rback and
every case's `lin` (patch off, stack ascending slot = bottom, 2 x 40000 photons averaged per channel).
app/src/lib/lightmodel/parity.test.ts compares the TypeScript kernel against this file.
"""

import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from mc3c import reflect_slope_c as R  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
model = json.load(
    open(os.path.join(ROOT, "app/tests/fixtures/historical/model_cone.json"))
)
ref_path = os.path.join(HERE, "reference_outputs.json")
ref = json.load(open(ref_path))
mu = np.array(model["mut"])
alb = np.array(model["albedo"])
ref.update(
    mu=model["mut"], albedo=model["albedo"], Rback=model["rback"], Ri=model["ri"]
)
LH, D = ref["layer_mm"], ref["depth_mm"]
for case in ref["cases"]:
    order = sorted(range(len(case["slots0"])), key=lambda i: case["slots0"][i])
    fil = np.array([case["slots0"][i] for i in order])
    z = np.cumsum([case["ratios"][i] * LH for i in order])
    dark = 3 in case["slots0"]
    case["lin"] = [
        float(
            np.mean(
                [
                    R(
                        fil,
                        z,
                        LH,
                        D,
                        -1,
                        np.ascontiguousarray(mu[:, c]),
                        np.ascontiguousarray(alb[:, c]),
                        ref["Rback"],
                        40000,
                        seed + c,
                        ref["Ri"],
                        float(case["angle"]),
                    )
                    for seed in (1, 2)
                ]
            )
        )
        for c in range(3)
    ]
json.dump(ref, open(ref_path, "w"))
print("wrote", ref_path)
