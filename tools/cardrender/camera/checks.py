#!/usr/bin/env python3
"""Noise constants per ISO and the acceptance lines A1 to A3 on DEVELOPMENT photos (never the six kept for the one
comparison). Needs numpy, scipy, rawpy and the owner's photos, which are private and not in the repository.

python checks.py constants|a1|a2 PHOTO.dng ...
python checks.py a3 EDGES.json          (the edge list of the measurement)"""

import json
import os
import sys

import numpy as np

import params as p
import sensor

KEPT = ("0080", "0086", "0089", "0094", "0097", "0099")
CONSTANT_PHOTOS_125 = (
    "0004",
    "0005",
    "0006",
    "0035",
)  # the photos behind the plan's ISO 125 model
B = 16  # block side on one colour's plane
PLANES = ((1, 1), (0, 1), (1, 0), (0, 0))  # R, G, G, B
COLOUR = (0, 1, 1, 2)
BINS = (0, 20, 60, 200, 600, 1500)  # level in codes above black
DARK = (
    60
)  # blocks below this level give the constant term: there it is most of the variance
_yy, _xx = np.mgrid[:B, :B] - (B - 1) / 2
_X = np.stack(
    [
        np.ones(B * B),
        _xx.ravel(),
        _yy.ravel(),
        (_xx * _yy).ravel(),
        _xx.ravel() ** 2,
        _yy.ravel() ** 2,
    ],
    1,
)
PROJECT = (_X @ np.linalg.pinv(_X)).astype("f4")
DOF = B * B - _X.shape[1]


def name(path):
    n = os.path.basename(path).split("_")[-1].split(".")[0]
    if n in KEPT:
        raise SystemExit(f"{n} is kept for the one comparison and is not opened")
    return n


def load(path):
    import rawpy

    name(path)
    with rawpy.imread(path) as r:
        m = r.raw_image[: p.HEIGHT, : p.WIDTH].astype("f4") - p.BLACK
    import subprocess

    iso = subprocess.run(
        ["exiftool", "-m", "-s3", "-ISO", path],
        capture_output=True,
        check=True,
        text=True,
    ).stdout
    return m, int(iso)


def blocks(m):
    """Per colour plane: block means, detrended residuals (blocks x B*B)."""
    out = []
    for dy, dx in PLANES:
        q = m[dy::2, dx::2]
        h, w = q.shape[0] // B, q.shape[1] // B
        q = q[: h * B, : w * B].reshape(h, B, w, B).swapaxes(1, 2).reshape(h * w, B * B)
        out.append((q.mean(1), q - q @ PROJECT.T))
    return out


def flat_blocks(bl, predicted):
    """Blocks whose 4 x 4 means vary no more than noise: the same choice for real and made-up mosaics."""
    keep = np.ones(len(bl[0][0]), bool)
    for (mean, res), c in zip(bl, COLOUR):
        low = res.reshape(-1, B // 4, 4, B // 4, 4).mean((2, 4))
        keep &= (low**2).mean((1, 2)) < 1.4 * predicted(c, mean) / 16
    return keep


def predictor(iso, a):
    b = np.array(p.NOISE_B125) * sensor.at_iso(p.GAIN, 125) / sensor.at_iso(p.GAIN, iso)
    return lambda c, m: a[c] + b[c] * np.maximum(m, 0), b


def constants(paths):
    by_iso = {}
    for path in paths:
        m, iso = load(path)
        if iso != 125 or name(path) in CONSTANT_PHOTOS_125:
            by_iso.setdefault(iso, []).append(blocks(m))
    out = {}
    for iso, photos in sorted(by_iso.items()):
        a = np.array(p.NOISE_A125, float)
        for _ in range(4):
            predicted, b = predictor(iso, a)
            samples = [[], [], []]
            for bl in photos:
                keep = flat_blocks(bl, predicted)
                for (mean, res), c in zip(bl, COLOUR):
                    k = keep & (mean < DARK)
                    v = (res[k] ** 2).sum(1) / DOF
                    samples[c].append(
                        v - b[c] * np.maximum(mean[k], 0) - (p.PRNU * mean[k]) ** 2
                    )
            # the median: fine paper or wood texture only ever adds, and in a minority of the blocks
            a = np.array([np.median(np.concatenate(x)) for x in samples])
        n = min(len(np.concatenate(x)) for x in samples)
        out[iso] = tuple(round(float(x), 2) for x in a)
        print(
            f"{iso}: {out[iso]}  read sigma {np.round(np.sqrt(a), 2)}  from {len(photos)} photo(s), at least {n} dark blocks"
        )
    out[125] = p.NOISE_A125
    print("NOISE_A =", dict(sorted(out.items())))


LEVELS = (0, 5, 10, 20, 40, 60, 100, 200, 400, 600, 1000, 1500)


def model_variance(iso, seed=1):
    """The same estimator on flat mosaics out of the chain's sensor, per colour, at LEVELS."""
    rng = np.random.default_rng(seed)
    table = np.zeros((len(LEVELS), 3))
    for i, level in enumerate(LEVELS):
        raw = sensor.expose(np.full((1024, 1024), level, "f4"), iso, rng)
        bl = blocks(raw.astype("f4") - p.BLACK)
        for c in range(3):
            table[i, c] = np.mean(
                [
                    (res**2).sum(1).mean() / DOF
                    for (_, res), k in zip(bl, COLOUR)
                    if k == c
                ]
            )
    return table


def a1(paths):
    cache, ratios, groups = {}, [], {}
    for path in paths:
        m, iso = load(path)
        if iso not in cache:
            cache[iso] = model_variance(iso)
        predicted, _ = predictor(iso, sensor.at_iso(p.NOISE_A, iso))
        bl = blocks(m)
        keep = flat_blocks(bl, predicted)
        row = []
        for plane, ((mean, res), c) in enumerate(zip(bl, COLOUR)):
            v = (res**2).sum(1) / DOF
            for j, (lo, hi) in enumerate(zip(BINS, BINS[1:])):
                k = keep & (mean >= lo) & (mean < hi)
                if k.sum() > 25:
                    want = np.interp(mean[k], LEVELS, cache[iso][:, c])
                    r = float(np.sqrt(v[k].mean() / want.mean()))
                    row.append((plane, j, r))
        ratios += row
        group = (
            "ISO 125 not behind the constants"
            if iso == 125 and name(path) not in CONSTANT_PHOTOS_125
            else "rest"
        )
        groups.setdefault(group, []).extend(row)
        r = np.array([x[2] for x in row])
        print(
            f"{name(path)} ISO {iso}: {len(r)} bins, median {np.median(r):.3f}, inside {np.mean(abs(r - 1) <= 0.1):.2f}"
        )
    for label, row in [("all", ratios), *groups.items()]:
        r = np.array([x[2] for x in row])
        print(
            f"A1 {label}: {len(r)} bins, inside 0.9 to 1.1: {np.mean((r >= 0.9) & (r <= 1.1)):.3f}, median {np.median(r):.3f}"
        )
        for j, (lo, hi) in enumerate(zip(BINS, BINS[1:])):
            s = np.array([x[2] for x in row if x[1] == j])
            if len(s):
                print(
                    f"   {lo}-{hi}: n {len(s)}, inside {np.mean((s >= 0.9) & (s <= 1.1)):.3f}, median {np.median(s):.3f}"
                )
        for label2, pl in (("R", (0,)), ("G", (1, 2)), ("B", (3,))):
            s = np.array([x[2] for x in row if x[0] in pl])
            print(
                f"   {label2}: inside {np.mean((s >= 0.9) & (s <= 1.1)):.3f}, median {np.median(s):.3f}"
            )


def correlations(bl, keep):
    """Diagonal green to green and red to blue correlation of the block residuals."""
    shape = lambda res: res[keep].reshape(-1, B, B) / np.sqrt((res[keep] ** 2).mean(1))[
        :, None, None
    ]
    r, g1, g2, b = (shape(res) for _, res in bl)

    def corr(u, v, shifts):
        out = []
        for i, j in shifts:
            a = u[:, max(0, -i) : B - max(0, i), max(0, -j) : B - max(0, j)]
            c = v[:, max(0, i) : B + min(0, i), max(0, j) : B + min(0, j)]
            out.append(float((a * c).mean()))
        return float(np.mean(out))

    return corr(g1, g2, ((0, 0), (0, 1), (-1, 0), (-1, 1))), corr(
        r, b, ((0, 0), (0, 1), (1, 0), (1, 1))
    )


def a2(paths):
    real = []
    for path in paths:
        m, iso = load(path)
        predicted, _ = predictor(iso, sensor.at_iso(p.NOISE_A, iso))
        bl = blocks(m)
        keep = flat_blocks(bl, predicted)
        keep &= bl[1][0] < 2500
        gg, rb = correlations(bl, keep)
        real.append((gg, rb))
        print(f"{name(path)} ISO {iso}: green {gg:.3f}, red-blue {rb:.3f}")
    r = np.array(real)
    print(
        f"A2 real, {len(r)} photos: green {r[:, 0].min():.3f} to {r[:, 0].max():.3f} (median {np.median(r[:, 0]):.3f}), "
        f"red-blue at most {np.abs(r[:, 1]).max():.3f}"
    )
    rng = np.random.default_rng(2)
    for iso, level in ((64, 500), (125, 100), (640, 20)):
        raw = sensor.expose(np.full((2048, 2048), level, "f4"), iso, rng)
        bl = blocks(raw.astype("f4") - p.BLACK)
        gg, rb = correlations(bl, np.ones(len(bl[0][0]), bool))
        print(f"A2 model ISO {iso} level {level}: green {gg:.3f}, red-blue {rb:.3f}")


def a3(path):
    with open(path) as f:
        edges = [
            e
            for e in json.load(f)
            if e["rms"] < 0.03
            and e["dark"][1] < 0.35
            and 0.5 < e["sig"][1] < 3
            and max(e["se_off"]) < 0.15
            and max(e["se_sig"]) < 0.2
        ]
    assert not {e["n"] for e in edges} & set(KEPT)
    radius = np.array([e["r"] for e in edges]) / p.HALF_DIAGONAL
    cos = np.array([e["cosr"] for e in edges])
    off = np.array([e["off"] for e in edges])
    use = radius * np.abs(cos) > 0.15
    for label, c, limit in (("blue", 2, 0.20), ("red", 0, 0.12)):
        c1, c3, c5 = p.LATERAL[c]
        s = np.minimum(radius, p.LATERAL_R_MAX)
        measured = off[:, c] - off[:, 1]
        left = measured - cos * s * (c1 + s * s * (c3 + s * s * c5))
        print(
            f"A3 {label}: {use.sum()} edges, median {np.median(np.abs(measured[use])):.3f} -> "
            f"{np.median(np.abs(left[use])):.3f} px (limit {limit}); the fit used these edges"
        )


if __name__ == "__main__":
    mode, args = sys.argv[1], sys.argv[2:]
    {"constants": constants, "a1": a1, "a2": a2, "a3": lambda v: a3(v[0])}[mode](args)
