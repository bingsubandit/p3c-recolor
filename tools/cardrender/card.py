"""The card the app gives users today (card.json, written by app/sims/card_plan_dump.sim.ts) and its plastics from the
optics fixture."""

import json
import os

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OPTICS = os.path.join(HERE, "../../app/tests/fixtures/historical/model_cone.json")
BLACK_SLOT, WHITE_SLOT = 4, 5


def layout():
    with open(os.path.join(HERE, "card.json")) as f:
        return json.load(f)


def materials():
    """(mu_t, albedo) per material, each cell's blended by share, and the box list [u0, u1, z0, z1, material] of the
    face (z up from the foot)."""
    lay = layout()
    with open(OPTICS) as f:
        opt = json.load(f)
    mut = np.array(opt["mut"])
    mus = mut * np.array(opt["albedo"])
    mats = []

    def mat(slots, ratios):
        t = sum(r * mut[s - 1] for s, r in zip(slots, ratios))
        q = sum(r * mus[s - 1] for s, r in zip(slots, ratios))
        mats.append((t, q / t))
        return len(mats) - 1

    black, white = mat([BLACK_SLOT], [1]), mat([WHITE_SLOT], [1])
    h = lay["height"]
    boxes = [
        [s["u0"], s["u1"], 0, h, black if s["kind"] == "black" else white]
        for s in lay["strips"]
    ]
    for c in lay["cells"]:
        boxes.append(
            [c["u0"], c["u1"], h - c["v1"], h - c["v0"], mat(c["slots"], c["ratios"])]
        )
    return mats, boxes
