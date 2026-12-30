#!/usr/bin/env python3
"""Whether a made photo puts the card where its truth says, without a finder: the white strips' side edges (at the
draw's edge places) and the card's far top edge above them are located in the picture to a fraction of a pixel, and the similarity
transform that best carries the truth's places onto them moves the corners by the figure printed, in mm.

python corners.py READ_DIR/NAME PHOTOS_DIR/NAME.truth.json FACTS.json"""

import json
import os
import sys

import numpy as np
from scipy.ndimage import gaussian_filter1d, map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import metrics  # noqa: E402
import stage  # noqa: E402

REACH = 8  # px searched each side of the truth's place


def step(luma, at, direction):
    """Signed distance in px from `at` along the unit vector `direction` to the strongest step of lightness."""
    t = np.arange(-REACH, REACH + 0.01, 0.25)
    p = at + t[:, None] * direction
    line = map_coordinates(luma, [p[:, 1], p[:, 0]], order=3)
    d = np.abs(np.gradient(gaussian_filter1d(line, 2)))
    i = int(np.argmax(d))
    if not 0 < i < len(t) - 1:
        return None
    a, b, c = d[i - 1 : i + 2]
    return float(t[i] + 0.25 * (a - c) / (2 * (a - 2 * b + c)))


def marks(luma, truth, plan, offsets, silhouette):
    """[(truth place, unit normal of the edge, measured distance)] in px."""
    height, out = plan["height"], []
    for strip, quad in zip(plan["strips"], truth["strips"]):
        if strip["kind"] != "white":
            continue
        q = np.array(quad, float)
        wide = strip["u1"] - strip["u0"]
        at = lambda u, v, q=q: (1 - v) * (q[0] + u * (q[1] - q[0])) + v * (
            q[3] + u * (q[2] - q[3])
        )
        sides = []
        for side, key in ((0, "u0"), (1, "u1")):
            for row in (0, 1):
                move = offsets.get(str(round(strip[key], 3)), [0, 0])[row] / wide
                for v in np.linspace(0.08, 0.42, 6) + 0.5 * row:
                    sides.append((at(side + move, v), at(1, v) - at(0, v)))
        # across, the far edge of the top face against what is behind: nothing shades it, unlike the face's foot
        ends = [
            (silhouette(strip["u0"] + u * wide), at(u, 1) - at(u, 0))
            for u in np.linspace(0.3, 0.7, 5)
        ]
        for place, direction in sides + ends:
            n = direction / np.linalg.norm(direction)
            d = step(luma, place, n)
            if d is not None:
                out.append((place, n, d))
    return out


def fit(found, centre):
    """(shift x, shift y, turn, stretch) of the similarity about `centre` that best explains the distances along the
    normals, by iteratively reweighted least squares (Huber)."""
    rows = []
    for place, n, _ in found:
        x, y = place - centre
        rows.append([n[0], n[1], n[1] * x - n[0] * y, n[0] * x + n[1] * y])
    a, b = np.array(rows), np.array([d for _, _, d in found])
    w = np.ones_like(b)
    for _ in range(20):
        z = np.linalg.lstsq(a * w[:, None], b * w, rcond=None)[0]
        r = b - a @ z
        s = 1.4826 * np.median(np.abs(r)) + 1e-9
        w = np.sqrt(np.minimum(1, 1.345 * s / (np.abs(r) + 1e-12)))
    return z, float(s)


def main():
    prefix, truth_path, facts_path = sys.argv[1:]
    with open(truth_path) as f:
        truth = json.load(f)
    with open(facts_path) as f:
        facts = json.load(f)
    plan = stage.card()
    far = lambda u: (
        stage.project(facts["camera"], [(u, plan["size"]["depth"], plan["height"])])[0]
        - 0.5
    )
    found = marks(metrics.load(prefix), truth, plan, facts["draw"]["offsets"], far)
    corners = np.array(truth["corners"])
    centre = corners.mean(0)
    (dx, dy, turn, stretch), scatter = fit(found, centre)
    rel = corners - centre
    moved = np.stack(
        [
            dx - turn * rel[:, 1] + stretch * rel[:, 0],
            dy + turn * rel[:, 0] + stretch * rel[:, 1],
        ],
        1,
    )
    mm = np.linalg.norm(moved, axis=1) / (
        np.linalg.norm(corners[1] - corners[0]) / plan["width"]
    )
    print(
        f"{len(found)} edge places, scatter {scatter:.2f} px; corners off by"
        f" {np.round(mm, 3).tolist()} mm, worst {mm.max():.3f}"
    )


if __name__ == "__main__":
    main()
