#!/usr/bin/env python3
"""Numbers of a card photo as the app decodes it, the same for real and made-up ones; statistics only.

python metrics.py OUT.json CARD.json NAME:PREFIX:CORNERS.json ...

PREFIX.rgba (display) and PREFIX.f32 (linear) with PREFIX.json {w, h}; CORNERS.json {"corners": 4 x {x, y}}, top left
first, of the card's face. Every figure is in decoded pixels or in the decoder's linear units."""

import json
import os
import sys

import numpy as np
from scipy.ndimage import map_coordinates, median_filter

LUMA = np.array([0.2126, 0.7152, 0.0722])


def homography(width, height, corners):
    """Face (u to the right, v down, mm) to image."""
    src = [(0, 0), (width, 0), (width, height), (0, height)]
    rows, rhs = [], []
    for (u, v), c in zip(src, corners):
        rows += [
            [u, v, 1, 0, 0, 0, -u * c["x"], -v * c["x"]],
            [0, 0, 0, u, v, 1, -u * c["y"], -v * c["y"]],
        ]
        rhs += [c["x"], c["y"]]
    return np.append(np.linalg.solve(rows, rhs), 1).reshape(3, 3)


def at(h, u, v):
    q = np.stack([u, v, np.ones_like(u)], -1) @ h.T
    return q[..., 0] / q[..., 2], q[..., 1] / q[..., 2]


def sample(image, x, y):
    return map_coordinates(image, [y - 0.5, x - 0.5], order=1, mode="nearest")


def measure(luma, card, corners):
    w, h = card["width"], card["height"]
    hom = homography(w, h, corners)
    px = np.array([[c["x"], c["y"]] for c in corners])
    out = dict(
        card_width_px=float(
            np.linalg.norm(px[1] - px[0]) + np.linalg.norm(px[2] - px[3])
        )
        / 2,
        card_width_share=float(np.ptp(px[:, 0])) / luma.shape[1],
        roll_deg=float(np.degrees(np.arctan2(*(px[1] - px[0])[::-1]))),
        image_median=float(np.median(luma)),
        image_q99=float(np.quantile(luma, 0.99)),
    )

    def window(u0, u1, v0, v1):
        u, v = np.meshgrid(np.linspace(u0, u1, 24), np.linspace(v0, v1, 60))
        return sample(luma, *at(hom, u, v))

    levels, noise = dict(white=[], black=[]), dict(white=[], black=[])
    residual = luma - median_filter(luma, 5)
    for s in card["strips"]:
        u0, u1 = s["u0"] + 0.8, s["u1"] - 0.8
        level = float(np.median(window(u0, u1, 2, h - 2)))
        levels[s["kind"]].append(level)
        u, v = np.meshgrid(np.linspace(u0, u1, 24), np.linspace(2, h - 2, 60))
        r = sample(residual, *at(hom, u, v))
        noise[s["kind"]].append(float(1.4826 * np.median(np.abs(r))))
    for kind in levels:
        out[f"{kind}_level"] = float(np.median(levels[kind]))
        out[f"{kind}_noise"] = float(np.median(noise[kind]))
    out["white_spread"] = float(max(levels["white"]) / max(min(levels["white"]), 1e-6))
    # what stands around the card: a ring one card height away from the face's edges
    u = np.r_[np.linspace(-0.2 * w, 1.2 * w, 80), np.linspace(-0.2 * w, 1.2 * w, 80)]
    v = np.r_[np.full(80, -h), np.full(80, 2 * h)]
    x, y = at(hom, u, v)
    inside = (x > 0) & (x < luma.shape[1]) & (y > 0) & (y < luma.shape[0])
    out["surround_over_white"] = float(
        np.median(sample(luma, x[inside], y[inside])) / out["white_level"]
    )
    # 10 to 90 % width of the strips' edges: the step across each inner strip boundary, averaged over rows
    widths = []
    scale = out["card_width_px"] / w
    for s in card["strips"]:
        for edge, sign in ((s["u0"], 1), (s["u1"], -1)):
            if edge <= 0.01 or edge >= w - 0.01 or s["kind"] != "black":
                continue
            d = np.arange(-8, 8.01, 0.25) / scale
            profiles = []
            for v0 in np.linspace(2, h - 2, 30):
                x, y = at(hom, edge + d, np.full(len(d), v0))
                profiles.append(sample(luma, x, y))
            p = np.median(profiles, 0)
            if sign > 0:  # black on the right of the edge
                p = p[::-1]
            lo, hi = np.median(p[:12]), np.median(p[-12:])
            if hi == lo:
                continue
            t = (p - lo) / (hi - lo)
            # the first crossing of each level from the dark side
            cross = [np.argmax(t > level) for level in (0.1, 0.9)]
            widths.append(abs(cross[1] - cross[0]) * 0.25)
    out["edge_10_90_px"] = float(np.median(widths))
    return out


def load(prefix):
    with open(prefix + ".json") as f:
        m = json.load(f)
    if os.path.exists(prefix + ".luma"):
        return np.fromfile(prefix + ".luma", "<f4").reshape(m["h"], m["w"])
    linear = np.fromfile(prefix + ".f32", "<f4")
    linear = linear.reshape(m["h"], m["w"], -1)[..., :3]
    return linear @ LUMA


def main():
    out, card_path, *items = sys.argv[1:]
    with open(card_path) as f:
        card = json.load(f)
    result = {}
    for item in items:
        name, prefix, corners = item.split(":")
        with open(corners) as f:
            result[name] = measure(load(prefix), card, json.load(f)["corners"])
    with open(out, "w") as f:
        json.dump(result, f, indent=1)
    for key in next(iter(result.values())):
        v = np.array([r[key] for r in result.values()])
        q = np.quantile(v, [0, 0.1, 0.5, 0.9, 1])
        print(f"{key:20s} " + " ".join(f"{x:9.4g}" for x in q))


if __name__ == "__main__":
    main()
