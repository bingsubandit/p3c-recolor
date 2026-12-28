"""The chain's effects on light, in the plan's order: spread (3), lateral colour (4), distortion (5), glare (6),
falloff (7, 8), movement (9), pixel area (10). Coordinates are sensor px with pixel (i, j) covering [j, j+1) x
[i, i+1) of (x, y), as the decoder's vignette correction takes them."""

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates, spline_filter

import params as p


class Frame:
    """The sensor's size and the centre every radial effect is about (the photo's vignette tag)."""

    def __init__(self, tags, width=p.WIDTH, height=p.HEIGHT):
        v = tags["Vignette"]
        self.w, self.h = width, height
        self.cx, self.cy = v["cx"] * width, v["cy"] * height
        self.k = v["k"]
        self.m2 = (
            max(self.cx, width - self.cx) ** 2 + max(self.cy, height - self.cy) ** 2
        )
        self.half = (
            p.HALF_DIAGONAL * np.hypot(width, height) / np.hypot(p.WIDTH, p.HEIGHT)
        )

    def radius(self, x, y):
        return np.hypot(x - self.cx, y - self.cy) / self.half

    def gain(self, x, y):
        """The tag's correction gain; the sensor receives the light divided by it (7)."""
        r2 = ((x - self.cx) ** 2 + (y - self.cy) ** 2) / self.m2
        k = self.k
        return 1 + r2 * (k[0] + r2 * (k[1] + r2 * (k[2] + r2 * (k[3] + r2 * k[4]))))

    def falloff(self, x, y, c):
        return np.exp(p.SHADE[c] * self.radius(x, y) ** 2) / self.gain(x, y)

    def lateral(self, x, y, c):
        """Where the light arriving at (x, y) in channel c would have fallen without lateral colour (4)."""
        if c not in p.LATERAL:
            return x, y
        c1, c3, c5 = p.LATERAL[c]
        r = self.radius(x, y)
        s = np.minimum(r, p.LATERAL_R_MAX)
        shift = s * (c1 + s * s * (c3 + s * s * c5))
        k = 1 - shift / np.maximum(r * self.half, 1e-9)
        return self.cx + (x - self.cx) * k, self.cy + (y - self.cy) * k

    def undistort(self, x, y, k1):
        """The pinhole place seen by sensor place (x, y): Brown radial, k1 > 0 is barrel (5)."""
        if not k1:
            return x, y
        f = 1 + k1 * self.radius(x, y) ** 2
        return self.cx + (x - self.cx) * f, self.cy + (y - self.cy) * f


def spread_sigma(r, c, filter_signal=True):
    """Gaussian sigma in px at radius r: the inner value, the outer value, linear between the two zones."""
    zones = (p.SPREAD_SIGMA[0][c], p.SPREAD_SIGMA[1][c])
    if c == 1 and not filter_signal:
        zones = p.SPREAD_SIGMA_GREEN_UNFILTERED
    return np.interp(r, p.EDGE_R, zones)


def spread(plane, c, frame, x0, y0, s, filter_signal=True):
    """A supersampled plane (s samples per px, first sample's pixel edge at x0, y0) blurred by the spread of channel c
    where it lies (3): linear in sigma between the blurs of at most three sigmas."""
    h, w = plane.shape
    x = x0 + (np.arange(w, dtype="f4") + 0.5) / s
    y = y0 + (np.arange(h, dtype="f4") + 0.5) / s
    sig = spread_sigma(frame.radius(x[None, :], y[:, None]), c, filter_signal).astype(
        "f4"
    )
    lo, hi = float(sig.min()), float(sig.max())
    if hi - lo < 0.02:
        return gaussian_filter(plane, (lo + hi) / 2 * s)
    levels = np.linspace(lo, hi, 3)
    pos = (sig - lo) / (hi - lo) * 2
    out = np.zeros_like(plane)
    for i, level in enumerate(levels):
        weight = np.clip(1 - np.abs(pos - i), 0, 1)
        out += weight * gaussian_filter(plane, float(level) * s)
    return out


def glare_spread(coarse, setting):
    """The glare image of a coarse frame (COARSE sensor px per px, borders included) for one setting (6)."""
    if setting == "veil":
        return None
    return gaussian_filter(
        coarse, (setting / p.COARSE, setting / p.COARSE, 0), mode="nearest"
    )


def sample(plane, x, y, x0, y0, scale):
    """plane at sensor places (x, y), bilinear; its pixel (0, 0) starts at (x0, y0) and is 1 / scale sensor px wide."""
    return map_coordinates(
        plane, [(y - y0) * scale - 0.5, (x - x0) * scale - 0.5], order=1, mode="nearest"
    )


def spline(plane):
    """Cubic spline coefficients, so that resampling the supersampled plane adds no blur of its own."""
    return spline_filter(plane, order=3, mode="mirror", output="f4")


def sample_spline(coeffs, x, y, x0, y0, scale):
    at = [(y - y0) * scale - 0.5, (x - x0) * scale - 0.5]
    return map_coordinates(
        coeffs, at, order=3, mode="mirror", prefilter=False, output="f4"
    )


def path(movement):
    """Offsets along a straight, evenly walked path whose sigma is movement[0] px at movement[1] degrees (9)."""
    if not movement:
        return [(0.0, 0.0)]
    sigma, angle = movement
    length = sigma * np.sqrt(12)
    n = max(8, int(np.ceil(length * 4)))
    t = ((np.arange(n) + 0.5) / n - 0.5) * length
    a = np.radians(angle)
    return [(float(u * np.cos(a)), float(u * np.sin(a))) for u in t]
