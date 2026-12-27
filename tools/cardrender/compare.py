#!/usr/bin/env python3
"""Draws against the real photos' statistics, and what the app read in them. Run:
python3 compare.py real_stats.json 0057,0059 DRAWS.json ...
The criterion (README.md) uses the draws of the normal family; the other families are listed."""

import json
import sys

import numpy as np
from scipy.stats import beta, binom

BLACK = np.array(
    [0.0221, 0.0223, 0.0255]
)  # the reader's scale: its default black and white bases
WHITE = 0.85


def lab(rgb):
    m = np.array(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.072175],
            [0.0193339, 0.119192, 0.9503041],
        ]
    )
    x = np.maximum(rgb, 0) @ m.T / [0.95047, 1, 1.08883]
    f = np.where(x > (6 / 29) ** 3, np.cbrt(x), x / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.stack(
        [
            116 * f[..., 1] - 16,
            500 * (f[..., 0] - f[..., 1]),
            200 * (f[..., 1] - f[..., 2]),
        ],
        -1,
    )


def de00(a, b):
    l1, a1, b1 = lab(a).T
    l2, a2, b2 = lab(b).T
    c = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    g = 0.5 * (1 - np.sqrt(c**7 / (c**7 + 25**7)))
    a1, a2 = a1 * (1 + g), a2 * (1 + g)
    c1, c2 = np.hypot(a1, b1), np.hypot(a2, b2)
    h1, h2 = np.degrees(np.arctan2(b1, a1)) % 360, np.degrees(np.arctan2(b2, a2)) % 360
    dh = (h2 - h1 + 180) % 360 - 180
    d_h = 2 * np.sqrt(c1 * c2) * np.sin(np.radians(dh / 2))
    lm, cm = (l1 + l2) / 2, (c1 + c2) / 2
    hm = np.where(np.abs(h1 - h2) <= 180, (h1 + h2) / 2, ((h1 + h2 + 360) / 2) % 360)
    t = (
        1
        - 0.17 * np.cos(np.radians(hm - 30))
        + 0.24 * np.cos(np.radians(2 * hm))
        + 0.32 * np.cos(np.radians(3 * hm + 6))
        - 0.2 * np.cos(np.radians(4 * hm - 63))
    )
    sl = 1 + 0.015 * (lm - 50) ** 2 / np.sqrt(20 + (lm - 50) ** 2)
    sc, sh = 1 + 0.045 * cm, 1 + 0.015 * cm * t
    rt = (
        -np.sin(np.radians(60 * np.exp(-(((hm - 275) / 25) ** 2))))
        * 2
        * np.sqrt(cm**7 / (cm**7 + 25**7))
    )
    dl, dc = (l2 - l1) / sl, (c2 - c1) / sc
    return np.sqrt(dl**2 + dc**2 + (d_h / sh) ** 2 + rt * dc * d_h / sh)


def readings(rec, key="read"):
    """{cell: linear reading} and the true values on the reader's scale."""
    r = rec.get(key)
    if not r:
        return {}, None
    t = rec["truth"]
    k, w, c = (np.array(t[x]) for x in ("black", "white", "cells"))
    truth = (c - k) / (w - k) * (WHITE - BLACK) + BLACK
    return {
        n["index"]: np.array(n["lin"])
        for n in r["nubs"]
        if n["index"] < len(c) and n["lin"] is not None
    }, truth


def errors(rec):
    got, truth = readings(rec)
    return (
        np.array([float(de00(v, truth[i])) for i, v in got.items()])
        if got
        else np.array([])
    )


def interval(k, n):
    return (
        0 if k == 0 else beta.ppf(0.025, k, n - k + 1),
        1 if k == n else beta.ppf(0.975, k + 1, n - k),
    )


def summary(name, recs):
    refused = sum(bool(r["reasons"]) or not r["found"] for r in recs)
    ok = [r for r in recs if not r["reasons"] and r.get("read")]
    e = [errors(r) for r in ok]
    e = [x for x in e if x.size]
    rms = [float(np.sqrt((x**2).mean())) for x in e]
    methods = {}
    for r in ok:
        methods[r["read"]["method"]] = methods.get(r["read"]["method"], 0) + 1
    short = sum(len(r["read"]["unreadable"]) > 0 for r in ok)
    print(
        f"{name:14s} n {len(recs):3d} refused {refused:3d}  accepted {len(ok):3d} (with unreadable cells {short}); "
        f'dE00 rms per photo: median {np.median(rms) if rms else float("nan"):.2f}, 90 % {np.percentile(rms, 90) if rms else float("nan"):.2f}, '
        f'worst {max(rms, default=float("nan")):.2f}; white used {methods}'
    )
    return refused


def main():
    with open(sys.argv[1]) as f:
        real = json.load(f)
    names = sys.argv[2].split(",")
    recs = []
    for p in sys.argv[3:]:
        with open(p) as f:
            recs += json.load(f)
    normal = [r for r in recs if r["settings"]["family"] == "normal"]
    outside = total = 0
    print(
        f'{len(normal)} draws of the normal family\n{"statistic":16s} {"2.5 %":>8s} {"median":>8s} {"97.5 %":>8s}  '
        + "  ".join(names)
    )
    for k in real["photos"]["r" + names[0]]:
        v = np.array([r["stats"][k] for r in normal], float)
        lo, med, hi = np.nanpercentile(v, [2.5, 50, 97.5])
        cells = []
        for n in names:
            x = real["photos"]["r" + n][k]
            ok = lo <= x <= hi
            outside += not ok
            total += 1
            cells.append(f'{x:8.3f}{" " if ok else "*"}')
        print(f"{k:16s} {lo:8.3f} {med:8.3f} {hi:8.3f}  " + " ".join(cells))
    limit = int(binom.ppf(0.95, total, 0.05))
    refused = summary("normal", normal)
    mine, theirs = interval(refused, len(normal)), interval(real["refused"], len(names))
    print(
        f"outside: {outside} of {total} (limit {limit}); refused {refused / len(normal):.0%} (95 % {mine[0]:.2f}..{mine[1]:.2f}), "
        f'real {real["refused"]} of {len(names)} ({theirs[0]:.2f}..{theirs[1]:.2f})'
    )
    print(
        "criterion:",
        "PASS"
        if outside <= limit and mine[0] <= theirs[1] and theirs[0] <= mine[1]
        else "FAIL",
    )
    # (a) the change of a reading at about 6 px/mm, against the photo-to-photo variance of the real photos
    d2 = []
    for r in normal:
        a, _ = readings(r)
        b, _ = readings(r, "read_small")
        d2 += [float(((a[i] - b[i]) ** 2).mean()) for i in a if i in b]
    print(
        f'(a) 6 px/mm change^2 / real photo variance: median-based {np.median(d2) / real["photo_var"]:.2f}, mean {np.mean(d2) / real["photo_var"]:.2f}'
        f' (real {real["small_change_ratio"]:.2f}, to appear: > 0.21)'
    )
    for family in sorted({r["settings"]["family"] for r in recs} - {"normal"}):
        summary(family, [r for r in recs if r["settings"]["family"] == family])


if __name__ == "__main__":
    main()
