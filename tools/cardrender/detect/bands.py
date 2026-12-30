#!/usr/bin/env python3
"""The present finder's evenness check (cardDetect.ts, stripsUniform) redone at given corners, to see what it sees:
eight bands of 0.6 mm inward from each strip end on the finder's finest lightness picture, a weighted quadratic through
them; per photo the median residual (grey levels) and the median chi-square (5 degrees of freedom), top and bottom ends
apart.

python bands.py NAME=PREFIX:CORNERS.json ...   PREFIX.rgba and PREFIX.json are the app's decoded photo"""

import json
import os
import sys

import numpy as np
from scipy.ndimage import correlate1d, map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import stage  # noqa: E402

LONGEST, PIX_CORR, BANDS, BAND_MM, TOLERANCE_MM = 1600, 6, 8, 0.6, 0.9
LUMA = np.array([0.2126, 0.7152, 0.0722])


def coverage(old, new):
    """(new, old) weights of an area resampling."""
    edges = np.arange(new + 1) * old / new
    x = np.arange(old)
    over = np.minimum(x + 1, edges[1:, None]) - np.maximum(x, edges[:-1, None])
    return np.maximum(over, 0) * new / old


def finest(rgba):
    """The finder's finest lightness picture and its scale over the decoded photo."""
    h, w = rgba.shape[:2]
    k = min(LONGEST, max(h, w)) / max(h, w)
    nw, nh = round(w * k), round(h * k)
    down, across = coverage(h, nh), coverage(w, nw)
    luma = sum(
        v * (down @ rgba[..., c].astype(float) @ across.T) for c, v in enumerate(LUMA)
    )
    for axis in (0, 1):
        luma = correlate1d(luma, np.array([1, 4, 6, 4, 1]) / 16, axis, mode="nearest")
    return luma, nw / w


def homography(width, height, corners):
    rows = []
    for (u, v), (x, y) in zip(
        [(0, 0), (width, 0), (width, height), (0, height)], corners
    ):
        rows.append([u, v, 1, 0, 0, 0, -u * x, -v * x, x])
        rows.append([0, 0, 0, u, v, 1, -u * y, -v * y, y])
    a = np.array(rows, float)
    return np.append(np.linalg.solve(a[:, :8], a[:, 8]), 1).reshape(3, 3)


def band(luma, h, u0, u1, v0, v1, px):
    """(mean, standard error) over 8 x 4 points, as readBand."""
    u = u0 + (u1 - u0) * (np.arange(8) + 0.5) / 8
    v = v0 + (v1 - v0) * (np.arange(4) + 0.5) / 4
    p = np.stack([*np.meshgrid(u, v), np.ones((4, 8))], -1) @ h.T
    x, y = p[..., 0] / p[..., 2], p[..., 1] / p[..., 2]
    values = map_coordinates(luma, [y - 0.5, x - 0.5], order=1, mode="nearest")
    n = values.size
    independent = max(1.0, min(n, (u1 - u0) * (v1 - v0) * px**2 / PIX_CORR))
    se = values.std(ddof=1) / np.sqrt(n) * np.sqrt(n / independent)
    return values.mean(), np.hypot(se, 1 / np.sqrt(12))


def ends(rgba, corners, plan):
    """[(top or bottom, rms residual, chi-square)] of every strip end."""
    luma, k = finest(rgba)
    h = homography(plan["width"], plan["height"], (np.array(corners) + 0.5) * k)
    at = lambda u: (h @ [u, 0, 1])[:2] / (h @ [u, 0, 1])[2]
    px = float(np.linalg.norm(at(1) - at(0)))
    margin = TOLERANCE_MM + 3 / px
    x = (np.arange(BANDS) + 0.5) * BAND_MM
    out = []
    for s in plan["strips"]:
        m = (s["u1"] - s["u0"]) / 4
        for end in ("top", "bottom"):
            read = []
            for d in x:
                a = margin + d - BAND_MM / 2
                v0, v1 = (
                    (a, a + BAND_MM)
                    if end == "top"
                    else (plan["height"] - a - BAND_MM, plan["height"] - a)
                )
                read.append(band(luma, h, s["u0"] + m, s["u1"] - m, v0, v1, px))
            y, se = np.array(read).T
            a = np.stack([np.ones(BANDS), x, x * x], 1)
            p = np.linalg.lstsq(a / se[:, None], y / se, rcond=None)[0]
            r = y - a @ p
            out.append(
                (end, s["kind"], np.sqrt(np.mean(r**2)), np.sum((r / se) ** 2), r)
            )
    return out


def summary(rows):
    pick = lambda end, i: float(np.median([r[i] for r in rows if r[0] == end]))
    return [
        pick("top", 2),
        pick("bottom", 2),
        pick("top", 3),
        pick("bottom", 3),
        *(
            float(np.median([r[2] for r in rows if r[1] == k]))
            for k in ("white", "black")
        ),
    ]


def main():
    plan, out = stage.card(), []
    for item in sys.argv[1:]:
        name, rest = item.split("=")
        prefix, path = rest.split(":")
        with open(prefix + ".json") as f:
            size = json.load(f)
        rgba = np.fromfile(prefix + ".rgba", "u1").reshape(size["h"], size["w"], 4)
        with open(path) as f:
            corners = json.load(f)["corners"]
        if isinstance(corners[0], dict):
            corners = [[c["x"], c["y"]] for c in corners]
        out.append(summary(ends(rgba, corners, plan)))
    q = np.quantile(out, [0.5, 0.1, 0.9], 0)
    print(f"{len(out)} photos; median over photos (10 % to 90 %)")
    for i, label in enumerate(
        [
            "residual top",
            "residual bottom",
            "chi-square top",
            "chi-square bottom",
            "residual white",
            "residual black",
        ]
    ):
        print(f"  {label:16s} {q[0, i]:6.2f}  ({q[1, i]:.2f} to {q[2, i]:.2f})")


if __name__ == "__main__":
    main()
