"""Every number of the camera chain, from project/research/camera-model-2026-12.md and the measurement scripts
behind it (development photos only). Effect numbers are those of the plan's table. Nothing here is set by eye."""

import numpy as np

BLACK, WHITE = 528, 4095
SPAN = WHITE - BLACK
WIDTH, HEIGHT = 4032, 3024
HALF_DIAGONAL = 2520.0  # radius R = distance from the centre / this, px
COARSE = 8  # sensor px per px of the coarse whole-frame render (4032 / 504)

# 3, remaining spread. Width of an edge as fitted on the raw samples (sharpest tenth, horizontal edges), R G B.
# Inner: R < 0.28; outer: R > 0.5. These are upper limits (print edges are not sharp).
EDGE_R = (0.28, 0.50)
EDGE_SIGMA = ((1.20, 1.39, 1.09), (1.61, 1.71, 1.33))
# The Gaussian that gives those edge widths after the pixel box (and, for green, the green filter): from
# calibrate_spread.py, which inverts the edge fit through this chain.
SPREAD_SIGMA = ((1.165, 1.458, 1.051), (1.584, 1.780, 1.299))

# green when the green filter acts on noise only (it then does not shape the edge): inner, outer
SPREAD_SIGMA_GREEN_UNFILTERED = (1.360, 1.686)

# 4, lateral colour: radial shift in px (outward positive) = c1 R + c3 R^3 + c5 R^5 (ca.py on edges.json)
LATERAL = {0: (0.3561, -2.7632, 2.6637), 2: (-0.3858, 10.9833, -15.1738)}
LATERAL_R_MAX = 0.8  # fit valid to here; held constant beyond

# 6, veiling glare: upper limits, each assuming the other scales are zero. sigma in px -> share; "veil": even share of
# the frame's mean, added.
GLARE = {
    48: 0.070,
    96: 0.040,
    192: 0.025,
    384: 0.024,
    768: 0.023,
    1536: 0.028,
    "veil": 0.0067,
}

# 8, falloff left after the tag's correction, colour part: ln(channel / green) rises by this times R^2 (shade.py)
SHADE = (0.023, 0.0, 0.018)

# 9, movement: upper limit of the path's sigma in px (0095 at 1/33 s, 0092 at 1/30 s)
MOVEMENT_LIMITS = (1.1, 2.3)

# 11, 13, noise at ISO 125: variance in codes^2 = a + b m (nheld.py; green after the green filter), R G B
NOISE_A125 = (8.0, 7.9, 7.5)
NOISE_B125 = (0.93, 0.71, 0.88)
# raw gain (green, electrons per code, before the green filter is allowed for) by ISO: noise.json of noise.py
GAIN = {
    64: 2.086,
    80: 1.960,
    100: 1.473,
    125: 1.120,
    160: 0.940,
    200: 0.781,
    250: 0.598,
    320: 0.585,
    400: 0.557,
    500: 0.558,
    640: 0.586,
}
# constant term per ISO, codes^2, R G B (green after the filter): checks.py constants (ISO 125: the plan's)
# ISO 250 and 320 are less certain (lead, Dec 28): the dark blocks there gave fine texture, not noise. 320: the dark-area
# read noise of noise.json; 250: variance in electrons interpolated between 200 and 320, in log ISO.
NOISE_A = {
    64: (4.45, 3.84, 4.2),
    80: (4.73, 4.89, 5.03),
    100: (6.41, 6.17, 6.41),
    125: (8.0, 7.9, 7.5),
    160: (8.35, 7.5, 7.8),
    200: (11.47, 11.61, 11.25),
    250: (17.68, 17.81, 17.48),
    320: (16.3, 16.3, 16.3),
    400: (17.76, 16.5, 17.93),
    500: (18.39, 17.54, 18.23),
    640: (18.68, 17.31, 17.24),
}

PRNU = 0.00485  # 12, pixel gain differences, middle of 0.46 to 0.51 %
OFFSET = 0.845  # 14, fixed offsets in codes, middle of 0.82 to 0.87
MAP_SEED = 16  # the two fixed maps are the camera's: the same for every photo

# 15, green filter (kern.py), by |offset|: centre, 4 diagonals, 4 at distance 2, 4 at (2,2), 8 at (1,3); sum 1
_K = {(0, 0): 0.869, (1, 1): 0.127, (0, 2): -0.064, (2, 2): -0.034, (1, 3): 0.002}


def _green_kernel():
    k = np.zeros((7, 7))
    for (a, b), v in _K.items():
        for y, x in ((a, b), (b, a)):
            for sy in (-1, 1):
                for sx in (-1, 1):
                    k[3 + sy * y, 3 + sx * x] = v
    return k / k.sum()


GREEN_KERNEL = _green_kernel()
GREEN_K2 = float((GREEN_KERNEL**2).sum())  # white-noise variance left after the filter
