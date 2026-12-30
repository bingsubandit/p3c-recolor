#!/usr/bin/env python3
"""Where the noise of step 2's made-up photos comes from: arithmetic on the two renders of each view (STEPS.md).

python noise_share.py DIR...     each DIR of `photos.py render` with frame.npy and frame2.npy

Per lamp and window the noise variance of the mean of the two renders is estimated from their difference,
mean((a - b)^2) / 4 over the window's pixels, divided by the pixel count. A photo lit with weights w has the variance
sum w^2 var (lamps taken as independent); it is carried into the reading (c - k) / (w - k) to first order."""

import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (HERE, os.path.join(HERE, "..", "render"), os.path.join(HERE, "..")):
    sys.path.insert(0, folder)

import photos  # noqa: E402
import reader  # noqa: E402


def windows():
    """{kind: [(u0, u1, z0, z1)]} of the reader's windows, green."""
    cells, white, black = reader.layout_windows()
    strips = lambda at, half: [
        (u - half, u + half, z, z + 6) for z in reader.ROWS for u in at
    ]
    return dict(
        cell=[c[:4] for c in cells], white=strips(white, 1.8), black=strips(black, 0.7)
    )


def pixels(cam, step, u0, u1, z0, z1):
    """Indices (rows, columns) of the whole pixels inside a window of the face."""
    corners = (
        reader.project(cam, [[u0, 0, z0], [u1, 0, z0], [u1, 0, z1], [u0, 0, z1]]) / step
    )
    lo, hi = np.floor(corners.min(0)).astype(int), np.ceil(corners.max(0)).astype(int)
    s, t = np.meshgrid(np.linspace(u0, u1, 200), np.linspace(z0, z1, 200))
    at = (reader.project(cam, np.stack([s, 0 * s, t], -1)) / step).astype(int).reshape(
        -1, 2
    )
    at = np.unique(at[np.all((at >= lo) & (at < hi), 1)], axis=0)
    return at[:, 1], at[:, 0]


def analyse(folder, draws=400):
    with open(os.path.join(folder, "facts.json")) as f:
        facts = json.load(f)
    a = np.load(os.path.join(folder, "frame.npy"))[..., 1]
    b = np.load(os.path.join(folder, "frame2.npy"))[..., 1]
    found = windows()
    mean, var, top, zero = {}, {}, {}, {}
    for kind, boxes in found.items():
        m, v, t, z = [], [], [], []
        for box in boxes:
            rows, cols = pixels(facts["camera"], facts["step"], *box)
            x, y = a[:, rows, cols], b[:, rows, cols]
            d = (x - y) ** 2 / 4
            m.append((x + y).mean(1) / 2)
            v.append(d.mean(1) / len(rows))
            # share of the window's noise held by its worst 1 % of pixels, per lamp
            n = max(1, len(rows) // 100)
            t.append(np.sort(d, 1)[:, -n:].sum(1) / np.maximum(d.sum(1), 1e-30))
            z.append(((x == 0) & (y == 0)).mean(1))
        mean[kind], var[kind] = np.array(m).T, np.array(v).T  # (lamps, windows)
        top[kind], zero[kind] = np.array(t).T, np.array(z).T
    return facts, mean, var, top, zero


def shares(facts, mean, var, rng, draws):
    """Over `draws` lightings: each lamp's share of the reading's noise variance, and each surface's."""
    cells, white_at, black_at = reader.layout_windows()
    lamp = np.zeros((draws, 50))
    surface = np.zeros((draws, 3))
    spread = np.zeros((draws, len(cells)))
    for s in range(draws):
        w = photos.weights(facts["scene"], rng)
        parts = {k: w @ mean[k] for k in mean}
        per_lamp = {k: (w**2)[:, None] * var[k] for k in var}
        total_lamp, total_surface, rel = np.zeros(50), np.zeros(3), []
        for i, (u0, u1, _, _, row) in enumerate(cells):
            u = (u0 + u1) / 2
            white = parts["white"].reshape(2, 4)[row]
            black = parts["black"].reshape(2, 5)[row]
            wv = np.polyval(np.polyfit(white_at, white, 1), u)
            kv = np.exp(np.interp(u, black_at, np.log(np.maximum(black, 1e-6))))
            fit_w = np.linalg.pinv(np.vander(white_at, 2)).T @ np.array([u, 1])
            j = np.clip(np.searchsorted(black_at, u) - 1, 0, len(black_at) - 2)
            frac = (u - black_at[j]) / (black_at[j + 1] - black_at[j])
            fit_k = np.zeros(5)
            fit_k[j], fit_k[j + 1] = 1 - frac, frac
            fit_k = fit_k * kv / np.maximum(black, 1e-6)
            n = (parts["cell"][i] - kv) / (wv - kv)
            # derivatives of the reading by the cell, the white and the black
            dc, dw, dk = 1 / (wv - kv), -n / (wv - kv), (n - 1) / (wv - kv)
            c_part = dc**2 * per_lamp["cell"][:, i]
            w_part = dw**2 * (per_lamp["white"].reshape(50, 2, 4)[:, row] @ fit_w**2)
            k_part = dk**2 * (per_lamp["black"].reshape(50, 2, 5)[:, row] @ fit_k**2)
            all_parts = c_part + w_part + k_part
            total_lamp += all_parts / all_parts.sum()
            total_surface += (
                np.array([c_part.sum(), w_part.sum(), k_part.sum()]) / all_parts.sum()
            )
            rel.append(np.sqrt(all_parts.sum()) / abs(n))
        lamp[s], surface[s], spread[s] = (
            total_lamp / len(cells),
            total_surface / len(cells),
            rel,
        )
    return lamp, surface, spread


def main():
    for folder in sys.argv[1:]:
        facts, mean, var, top, zero = analyse(folder)
        lamp, surface, rel = shares(
            facts, mean, var, np.random.default_rng(photos.SEED_PHOTOS), 400
        )
        kinds = lambda d, l: {k: round(float(np.median(d[k][l])), 2) for k in d}
        small = lamp[:, 48:].sum(1)
        print(f"view {facts['view']} alpha {facts['alpha']}")
        print(
            f"  noise share of the two small lamps: median {np.median(small):.2f}, mean {small.mean():.2f}; "
            f"room lamps, largest single mean {lamp[:, :48].mean(0).max():.3f}"
        )
        print(
            f"  by surface (mean share): cell {surface[:, 0].mean():.2f}, white {surface[:, 1].mean():.2f}, black {surface[:, 2].mean():.2f}"
        )
        print(
            f"  relative noise of a reading (standard deviation), median {np.median(rel):.3f}, 90 % {np.quantile(rel, 0.9):.3f}"
        )
        print(
            f"  worst 1 % of pixels hold: room lamp {kinds(top, slice(0, 48))}, small lamp {kinds(top, slice(48, 50))}"
        )
        print(
            f"  pixels zero in both renders: room lamp {kinds(zero, slice(0, 48))}, small lamp {kinds(zero, slice(48, 50))}"
        )


if __name__ == "__main__":
    main()
