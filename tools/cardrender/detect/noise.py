"""The finder's own view of a photo's noise and plainness (cardDetectV2.ts: the picture is read at 1600 px on its long
side, noise is the median step of the whole picture, a patch is plain if nothing steps beyond 3 of it), so that made
photos can be set beside the real ones, and the render's own noise kept under what the real photos' patches have.
Levels are 8 bit."""

import os
import sys

import numpy as np

sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../camera")
)

import colour  # noqa: E402

LONG_SIDE = 1600
# the ten real development photos (0110 to 0114, 0121 to 0125): least and most
REAL = dict(
    picture=(0.79, 1.18),
    cells=(0.56, 0.8),
    plain_along=(0.91, 1.0),
    plain_down=(0.96, 1.0),
)
# a made photo whose patches carry more render noise than this is left out, and counted
MAX_RENDER_NOISE = 0.6
_KERNEL = np.array([1, 4, 6, 4, 1]) / 16


def resize(a, width, height):
    """Area average to width x height."""

    def along(a, n, axis):
        m = a.shape[axis]
        total = np.concatenate(
            [np.zeros_like(a.take([0], axis), "f8"), np.cumsum(a, axis, "f8")], axis
        )
        edge = np.arange(n + 1) * m / n
        i = np.minimum(edge.astype(int), m - 1)
        f = (edge - i).reshape([-1 if k == axis else 1 for k in range(a.ndim)])
        at = total.take(i, axis) + f * a.take(i, axis)
        return np.diff(at, axis=axis) * n / m

    return along(along(a, width, 1), height, 0)


def level(a, scale):
    """The picture resized by `scale` and smoothed, as the finder's fine level."""
    h, w = a.shape[:2]
    a = resize(a, round(w * scale), round(h * scale))
    for axis in (0, 1):
        pad = [(2, 2) if k == axis else (0, 0) for k in range(a.ndim)]
        p = np.pad(a, pad, "edge")
        a = sum(
            c * p.take(np.arange(j, j + a.shape[axis]), axis)
            for j, c in enumerate(_KERNEL)
        )
    return a


def shrunk(quad, share=0.7):
    q = np.asarray(quad, float)
    return q.mean(0) + (q - q.mean(0)) * share


def _inside(quad, shape):
    """Mask of the pixels inside a convex quad (x, y), corners in order."""
    y, x = np.mgrid[: shape[0], : shape[1]] + 0.5
    sides = [
        (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
        for a, b in zip(quad, np.roll(quad, -1, 0))
    ]
    return np.all(np.array(sides) >= 0, 0) | np.all(np.array(sides) <= 0, 0)


def _srgb(x):
    x = np.clip(x, 0, 1)
    return 255 * np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)


def render_noise(half_a, half_b, cells, gain, tags):
    """The render's noise on the card's cells, in the photo's levels at the finder's scale: rms step of the difference of
    two renders of half the samples. `half_a`, `half_b`: linear light over a region of the sensor's size; `cells`:
    quads in that region's px."""
    to_srgb = np.array(colour.camera_to_srgb(tags))
    mean = (half_a + half_b) / 2 * gain
    error = (half_a - half_b) / 2 * gain

    def decoded(rgb):
        # as the mosaic and the app's decoder give it: one pixel per 2 x 2, one colour per sensor pixel
        c = rgb @ np.linalg.inv(to_srgb).T
        c = c[: c.shape[0] // 2 * 2, : c.shape[1] // 2 * 2]
        green = (c[0::2, 1::2, 1] + c[1::2, 0::2, 1]) / 2
        return np.stack([c[0::2, 0::2, 0], green, c[1::2, 1::2, 2]], -1) @ to_srgb.T

    scale = LONG_SIDE / 2016
    mean, error = level(decoded(mean), scale), level(decoded(error), scale)
    out = []
    for quad in cells:
        mask = _inside(shrunk(quad) / 2 * scale, mean.shape[:2])
        if mask.sum() < 20:
            continue
        mu = mean[mask].mean(0)
        slope = (_srgb(mu * 1.01 + 1e-6) - _srgb(mu * 0.99)) / (0.02 * mu + 1e-6)
        e = error * slope
        both = mask[:, 1:] & mask[:, :-1]
        out.append(np.sqrt(np.mean(np.diff(e, axis=1)[both] ** 2, 0)))
    return float(np.median(out))


def _homography(width, height, quad):
    a = []
    for (u, v), (x, y) in zip([(0, 0), (width, 0), (width, height), (0, height)], quad):
        a += [
            [u, v, 1, 0, 0, 0, -u * x, -v * x, x],
            [0, 0, 0, u, v, 1, -u * y, -v * y, y],
        ]
    a = np.array(a, float)
    return np.r_[np.linalg.solve(a[:, :8], a[:, 8]), 1].reshape(3, 3)


def _sample(g, x, y):
    """Bilinear, pixel (i, j) centred at (i + 0.5, j + 0.5)."""
    x = np.clip(x - 0.5, 0, g.shape[1] - 1.001)
    y = np.clip(y - 0.5, 0, g.shape[0] - 1.001)
    i, j = x.astype(int), y.astype(int)
    a, b = (x - i)[..., None], (y - j)[..., None]
    top = g[j, i] * (1 - a) + g[j, i + 1] * a
    return top * (1 - b) + (g[j + 1, i] * (1 - a) + g[j + 1, i + 1] * a) * b


def photo_stats(rgb, corners, plan, turned=False):
    """Of a decoded photo (rows, columns, 3; 0 to 255) with the card's corners in its px (pixel centres at whole
    numbers, top left first): picture noise, rms step on the cells, and the shares of lines along and down the cells
    that are plain."""
    scale = LONG_SIDE / max(rgb.shape[:2])
    g = level(rgb.astype(float), scale)
    sigma = max((2 / 12) ** 0.5, 1.4826 * np.median(np.abs(np.diff(g, axis=1))))
    width, height = plan["width"], plan["height"]
    H = _homography(width, height, (np.asarray(corners) + 0.5) * scale)

    def read(u, v):
        p = H @ np.stack([u.ravel(), v.ravel(), np.ones(u.size)])
        return _sample(g, p[0] / p[2], p[1] / p[2]).reshape(*u.shape, -1)

    def point(u, v):
        p = H @ [u, v, 1]
        return p[:2] / p[2]

    px = np.linalg.norm(point(width / 2, height / 2) - point(width / 2 - 1, height / 2))
    # the fit tolerance plus the blur of the strip edges, mm
    margin = 0.9 + 3 / px
    step, rows = 0.5 / px, plan["height"] / 2
    steps, along, down = [], [], []
    for c in plan["cells"]:
        u0, u1 = (width - c["u1"], width - c["u0"]) if turned else (c["u0"], c["u1"])
        v0, v1 = c["v0"], c["v1"]
        inner_u = np.arange(u0 + margin, u1 - margin, step)
        inner_v = np.arange(v0 + margin, v1 - margin, step)
        if not len(inner_u) or not len(inner_v):
            continue
        plain = lambda a, b: np.abs(b - a).max() * 2 <= 3 * sigma
        for f in (0.25, 0.75):
            v = np.full_like(inner_u, v0 + rows * f)
            along.append(plain(read(inner_u, v), read(inner_u + step / 2, v)))
        for f in (0.25, 0.5, 0.75):
            u = np.full_like(inner_v, u0 + (u1 - u0) * f)
            down.append(plain(read(u, inner_v), read(u, inner_v + step / 2)))
        uu, vv = np.meshgrid(
            np.arange(u0 + margin, u1 - margin, 1 / px),
            np.arange(v0 + margin, v1 - margin, 1 / px),
        )
        z = read(uu, vv)
        steps.append(np.sqrt(np.mean(np.diff(z, axis=1) ** 2, (0, 1))))
    return dict(
        picture=float(sigma),
        cells=float(np.median(steps)) if steps else None,
        plain_along=float(np.mean(along)) if along else None,
        plain_down=float(np.mean(down)) if down else None,
        px_per_mm=float(px / scale),
    )
