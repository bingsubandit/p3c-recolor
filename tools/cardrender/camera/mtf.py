#!/usr/bin/env python3
"""The limit on the spread from real edges: a slanted-edge MTF per colour, with no assumed shape of the blur, of every
long straight edge in development photos. An edge of the scene can only be softer than a step, so the camera blurs no
more than its sharpest edges show.

python mtf.py measure OUT.json PHOTO.dng ...   (needs rawpy and opencv; the photos are private)
python mtf.py bound [EDGES.json]               (the committed edges_mtf.json by default)

Rule of the bound, per colour: each edge's MTF at MTF_FREQUENCY gives the Gaussian sigma that, with the pixel box (and
for green the green filter), would pass as much. In each half of the frame (radius below and above 0.5) take the
third smallest, so that one or two odd edges do not set it; the limit is the mean of the two, to 0.05 px."""

import json
import os
import sys

import numpy as np
from scipy.optimize import least_squares
from scipy.special import erf

import params as p

H, BIN = 14, 0.25  # half width of the profile and its bin, sensor px
FREQUENCIES = (0.1, p.MTF_FREQUENCY, 0.25)
CFA = np.array([[2, 1], [1, 0]])
EDGES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "edges_mtf.json")
# never opened: the six comparison photos, set N and the closed card photos
CLOSED = {80, 86, 89, 94, 97, 99, *range(18, 35), *range(61, 66)}


def profile(d, v):
    edges = np.arange(-H, H + BIN, BIN)
    i = np.digitize(d, edges) - 1
    k = (i >= 0) & (i < len(edges) - 1)
    n = np.bincount(i[k], minlength=len(edges) - 1)
    total = np.bincount(i[k], v[k], minlength=len(edges) - 1)
    at, ok = edges[:-1] + BIN / 2, n > 0
    if ok.mean() < 0.9:
        return None
    return at, np.interp(at, at[ok], total[ok] / n[ok])


def analyse(d, v):
    """MTF at FREQUENCIES, 10 to 90 % width, overshoot and noise of one colour's samples at distances d from the edge."""
    r = profile(d, v)
    if r is None:
        return None
    x, y = r
    left, right = x < -7, x > 7
    pl, pr = np.polyfit(x[left], y[left], 1), np.polyfit(x[right], y[right], 1)
    if np.polyval(pr, 0) <= np.polyval(pl, 0):
        return None
    # each side's own slope (shading) is taken off
    z = (y - np.where(x < 0, pl[0] * x, pr[0] * x) - pl[1]) / (pr[1] - pl[1])
    line = np.diff(z) / BIN
    xm = x[1:] - BIN / 2
    taper = 0.5 + 0.5 * np.cos(np.pi * (np.abs(xm) - 6) / 4)
    line = line * np.where(np.abs(xm) < 6, 1.0, np.where(np.abs(xm) < 10, taper, 0))
    area = line.sum() * BIN
    # sinc^2: the binning and the difference
    mtf = [
        float(
            abs((line * np.exp(-2j * np.pi * f * xm)).sum())
            * BIN
            / area
            / np.sinc(f * BIN) ** 2
        )
        for f in FREQUENCIES
    ]
    smooth, xs = np.convolve(z, np.ones(3) / 3, "same")[4:-4], x[4:-4]
    cross = []
    for level in (0.1, 0.9):
        k = np.where(smooth >= level)[0]
        if not len(k) or k[0] == 0:
            return None
        cross.append(
            np.interp(level, smooth[k[0] - 1 : k[0] + 1], xs[k[0] - 1 : k[0] + 1])
        )
    return dict(
        mtf=mtf,
        w=float(cross[1] - cross[0]),
        over=float(max(smooth.max() - 1, -smooth.min())),
        noise=float(np.std(np.diff(z[x > 7])) / np.sqrt(2)),
    )


def segment(a, yy, xx, colour, d, t):
    """One piece of edge: line shape from the green samples (a straight line plus a bend), then one profile per colour.
    d: distance from the found line, t: place along it from -1 to 1. Returns (per colour, line residual) or None."""
    g = colour == 1
    z = a[yy, xx]
    step = lambda q, e: q[2] + (q[3] - q[2]) * 0.5 * (
        1 + erf((e - q[0]) / (abs(q[1]) + 1e-3) / np.sqrt(2))
    )
    start = [0, 1.3, np.percentile(z[g], 10), np.percentile(z[g], 90)]
    fit = dict(loss="soft_l1", f_scale=0.02, max_nfev=60)
    q = least_squares(lambda q: step(q, d[g]) - z[g], start, **fit).x
    dd = d - q[0]
    for _ in range(2):
        along, off = [], []
        for j in range(12):
            k = g & (t >= -1 + j / 6) & (t < -1 + (j + 1) / 6) & (np.abs(dd) < 6)
            if k.sum() < 20:
                continue
            res = lambda u: step([u[0], *q[1:]], dd[k]) - z[k]
            along.append(-1 + (j + 0.5) / 6)
            off.append(
                least_squares(res, [0], loss="soft_l1", f_scale=0.05, max_nfev=30).x[0]
            )
        if len(along) < 8:
            return None
        bend = np.polyfit(along, off, 2)
        rms = float(np.std(np.array(off) - np.polyval(bend, along)))
        dd = dd - np.polyval(bend, t)
    out = []
    for c in range(3):
        r = analyse(dd[colour == c], z[colour == c])
        if r is None:
            return None
        out.append(r)
    return out, rms


def edges_of(path):
    import cv2
    import rawpy

    n = os.path.basename(path).split("_")[-1].split(".")[0]
    if int(n) in CLOSED:
        raise SystemExit(f"{n} is closed and is not opened")
    with rawpy.imread(path) as r:
        a = (r.raw_image[: p.HEIGHT, : p.WIDTH].astype("f4") - p.BLACK) / p.SPAN
    green = (a[0::2, 1::2] + a[1::2, 0::2]) / 2
    view = np.clip(
        np.sqrt(np.maximum(green, 0) / max(np.percentile(green, 99.5), 1e-3)), 0, 1
    )
    view = (cv2.GaussianBlur(view, (0, 0), 1.2) * 255).astype("u1")
    found = (
        cv2.createLineSegmentDetector(cv2.LSD_REFINE_ADV).detect(view)[0].reshape(-1, 4)
        * 2
        + 0.5
    )
    out = []
    for x1, y1, x2, y2 in found:
        length = np.hypot(x2 - x1, y2 - y1)
        if length < 80:
            continue
        ux, uy = (x2 - x1) / length, (y2 - y1) / length
        angle = np.degrees(np.arctan2(uy, ux)) % 180
        pieces = max(1, int(length * 0.84 // 240))
        for s in range(pieces):
            t0, t1 = (length * (0.08 + 0.84 * (s + i) / pieces) for i in (0, 1))
            if t1 - t0 < 1:
                continue
            mx, my = x1 + ux * (t0 + t1) / 2, y1 + uy * (t0 + t1) / 2
            half = int(np.hypot((t1 - t0) / 2, H + 2)) + 2
            xa, ya = int(mx) - half, int(my) - half
            if xa < 0 or ya < 0 or xa + 2 * half > p.WIDTH or ya + 2 * half > p.HEIGHT:
                continue
            yy, xx = np.mgrid[ya : ya + 2 * half, xa : xa + 2 * half]
            dx, dy = xx + 0.5 - mx, yy + 0.5 - my
            d, t = -dx * uy + dy * ux, dx * ux + dy * uy
            k = (np.abs(d) < H) & (np.abs(t) < (t1 - t0) / 2)
            xx, yy, d, t = xx[k], yy[k], d[k], t[k] / ((t1 - t0) / 2)
            colour, z = CFA[yy % 2, xx % 2], a[yy, xx]
            lo, hi = (
                z[(colour == 1) & (d < -8)].mean(),
                z[(colour == 1) & (d > 8)].mean(),
            )
            sign = 1
            if lo > hi:
                lo, hi, sign = hi, lo, -1
            if hi - lo < 0.08 or lo > 0.4 * hi or z.max() > 0.97:
                continue
            r = segment(a, yy, xx, colour, d * sign, t)
            if r is None:
                continue
            radius = (
                np.hypot(mx - 0.497 * p.WIDTH, my - 0.503 * p.HEIGHT) / p.HALF_DIAGONAL
            )
            out.append(
                dict(
                    n=n,
                    R=radius,
                    ang=angle,
                    tilt=min(angle % 90, 90 - angle % 90),
                    L=t1 - t0,
                    rms=r[1],
                    ch=r[0],
                    step=float(hi - lo),
                    dark=float(lo / hi),
                )
            )
    return out


def good(e):
    """A step with a straight line, tilted against the pixels, long, strong, without bright or dark rim."""
    return (
        e["rms"] < 0.25
        and e["tilt"] > 1.5
        and e["L"] >= 80
        and e["step"] > 0.12
        and e["dark"] < 0.3
        and all(c["over"] < 0.08 and c["noise"] < 0.04 for c in e["ch"])
    )


def sigma(mtf, c, frequency=p.MTF_FREQUENCY):
    """The Gaussian sigma (px) that, with the pixel box (green: and the green filter), passes `mtf` at `frequency`."""
    gain = 1.0
    if c == 1:
        gain = float(
            (
                p.GREEN_KERNEL.sum(1) * np.cos(2 * np.pi * frequency * np.arange(-3, 4))
            ).sum()
        )
    left = min(mtf / (np.sinc(frequency) * gain), 0.999)
    return float(np.sqrt(-np.log(left) / (2 * np.pi**2 * frequency**2)))


def bound(edges):
    out = []
    for c in range(3):
        third = [
            sorted(
                sigma(e["ch"][c]["mtf"][1], c)
                for e in edges
                if good(e) and (e["R"] >= 0.5) == outer
            )[2]
            for outer in (False, True)
        ]
        out.append(round(round(float(np.mean(third)) / 0.05) * 0.05, 2))
    return tuple(out)


def rounded(v):
    if isinstance(v, (float, np.floating)):
        return round(float(v), 3)
    if isinstance(v, dict):
        return {k: rounded(x) for k, x in v.items()}
    return [rounded(x) for x in v] if isinstance(v, list) else v


def main():
    mode, args = sys.argv[1], sys.argv[2:]
    if mode == "measure":
        edges = [e for path in args[1:] for e in edges_of(path)]
        kept = [rounded(e) for e in edges if good(e)]
        with open(args[0], "w") as f:
            f.write(
                "[\n"
                + ",\n".join(json.dumps(e, separators=(",", ":")) for e in kept)
                + "\n]\n"
            )
        print(f"{len(edges)} edges measured, {len(kept)} good")
    else:
        with open(args[0] if args else EDGES) as f:
            print("SPREAD_SIGMA =", bound(json.load(f)))


if __name__ == "__main__":
    main()
