#!/usr/bin/env python3
"""The spread Gaussian behind the measured edge widths: a slanted step edge goes through the spread, the pixel box and
(green) the green filter, the edge fit of the measurement (an error function on one channel's raw samples) reads its
width, and sigma is solved for so that the width is the measured one. Prints SPREAD_SIGMA of params.py."""

import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.optimize import brentq, least_squares
from scipy.special import erf

import params as p
import sensor

N, S, SLANT = 96, 8, np.radians(5)


def edge_mosaic(sigma, c):
    """A step from 0 to 1 across a nearly horizontal line through the middle, as channel c's sites of a mosaic."""
    at = (np.arange(N * S) + 0.5) / S - N / 2
    d = at[:, None] * np.cos(SLANT) - at[None, :] * np.sin(SLANT)
    plane = gaussian_filter((d > 0).astype("f4"), sigma * S, mode="nearest")
    pix = plane.reshape(N, S, N, S).mean((1, 3))
    return sensor.green_filter(pix.astype("f4")) if c == 1 else pix


def fitted_width(sigma, c):
    m = edge_mosaic(sigma, c)
    at = np.arange(N) + 0.5 - N / 2
    d = at[:, None] * np.cos(SLANT) - at[None, :] * np.sin(SLANT)
    mine = np.zeros((N, N), bool)
    for dy, dx, colour in sensor.SITES:
        if colour == c:
            mine[dy::2, dx::2] = True
    mine &= np.abs(d) < 16
    mine[:8] = mine[-8:] = mine[:, :8] = mine[:, -8:] = False
    model = lambda q: q[2] + q[3] * 0.5 * (
        1 + erf((d[mine] - q[0]) / q[1] / np.sqrt(2))
    )
    return abs(least_squares(lambda q: model(q) - m[mine], [0, 1.5, 0, 1]).x[1])


def solve(width, c):
    return brentq(lambda s: fitted_width(s, c) - width, 0.2, 3.0, xtol=1e-4)


if __name__ == "__main__":
    table = tuple(
        tuple(round(solve(w, c), 3) for c, w in enumerate(zone))
        for zone in p.EDGE_SIGMA
    )
    print("SPREAD_SIGMA =", table)
    sensor.green_filter = lambda m: m
    print(
        "SPREAD_SIGMA_GREEN_UNFILTERED =",
        tuple(round(solve(zone[1], 1), 3) for zone in p.EDGE_SIGMA),
    )
