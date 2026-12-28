#!/usr/bin/env python3
"""What the phone does to the light that reaches it, for a render made `scale` times finer than the photo's pixels
(render.py --scale 4): blur, the colour filter array, photon and read noise with the DNG's own NoiseProfile and
vignetting gain, then the 2 x 2 binning and colour matrix of the app's decoder (app/src/lib/calibration/raw/dng.ts).
The blur is measured on an edge of the photo, against the same edge of the render; nothing is chosen by eye."""

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import brentq, least_squares
from scipy.special import erf


def vignette_gain(opcode, x, y):
    """DNG FixVignetteRadial (opcode 3) at (x, y), as fractions of the image; `opcode` is the OpcodeList3 bytes."""
    k = np.frombuffer(bytes(opcode[20:76]), ">f8")
    cx, cy, w, h = k[5], k[6], 4224.0, 3024.0
    far = max(np.hypot((a - cx) * w, (b - cy) * h) for a in (0, 1) for b in (0, 1))
    r2 = (np.hypot((x - cx) * w, (y - cy) * h) / far) ** 2
    return float(1 + sum(k[i] * r2 ** (i + 1) for i in range(5)))


def sense(fine, scale, sigma, tags, matrix, gain, rng=None):
    """fine: linear sRGB (H*scale, W*scale, 3); sigma: extra blur in photo pixels. No noise without `rng`."""
    assert scale % 2 == 0
    mat = np.array(matrix).reshape(3, 3)
    blurred = gaussian_filter(
        np.asarray(fine, float), (sigma * scale, sigma * scale, 0), mode="nearest"
    )
    camera = blurred @ np.linalg.inv(mat).T
    s, o = tags["noise"]
    cfa = tags["cfa"]
    h, w = fine.shape[0] // scale, fine.shape[1] // scale
    half = scale // 2
    total, count = np.zeros((h, w, 3)), np.zeros(3)
    for i in range(2):
        for j in range(2):
            c = cfa[i * 2 + j]
            site = camera[i * half :, j * half :, c]
            # each photosite takes in its own quarter of the binned pixel
            v = sum(
                site[a : h * scale : scale, b : w * scale : scale]
                for a in range(half)
                for b in range(half)
            )
            v = v / half**2
            if rng is not None:
                v = v + rng.normal(
                    0, np.sqrt(np.maximum(s * gain * v, 0) + o * gain**2)
                )
            total[..., c] += v
            count[c] += 1
    return np.maximum((total / count) @ mat.T, 0)


def edge_width(image, edge, reach=6.0, step=0.25):
    """Sigma (pixels) of an error-function edge fitted across `edge` = (x0, y0, x1, y1), green channel; median over
    the profiles along it."""
    x0, y0, x1, y1 = edge
    along = np.array([x1 - x0, y1 - y0], float)
    length = np.linalg.norm(along)
    normal = np.array([-along[1], along[0]]) / length
    t = np.arange(-reach, reach + step, step)
    widths = []
    for a in np.arange(0, length, 1.0) / length:
        p = np.array([x0, y0]) + a * along + t[:, None] * normal
        v = map_coordinates(
            image[..., 1], [p[:, 1] - 0.5, p[:, 0] - 0.5], order=1, mode="nearest"
        )
        lo, hi = v[:4].mean(), v[-4:].mean()
        model = lambda q: q[2] + q[3] * erf((t - q[0]) / (np.sqrt(2) * q[1])) - v
        start = [
            t[np.argmax(np.abs(np.gradient(v)))],
            1.0,
            (lo + hi) / 2,
            (hi - lo) / 2,
        ]
        fit = least_squares(
            model, start, bounds=([-reach, 0.2, -1, -2], [reach, reach, 2, 2])
        )
        widths.append(fit.x[1])
    return float(np.median(widths))


def blur_of(photo, fine, scale, edges, tags, matrix, gain):
    """The extra sigma at which the simulated edges are as wide as the photo's (0 if already wider)."""
    want = np.mean([edge_width(photo, e) for e in edges])
    made = lambda sig: np.mean(
        [edge_width(sense(fine, scale, sig, tags, matrix, gain), e) for e in edges]
    ) - want
    if made(0.0) >= 0:
        return 0.0, float(want)
    return float(brentq(made, 0.0, 4.0, xtol=0.02)), float(want)
