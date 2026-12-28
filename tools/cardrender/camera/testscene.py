"""Made-up inputs with known answers for the closure check and the unit tests: flat colours, and public camera
numbers (tags of an owner photo already in ../camera.py, the vignette coefficients of the measurement scripts)."""

import numpy as np

import params as p

TAGS = {
    "ColorMatrix1": [
        1.368439,
        -0.652183,
        -0.265952,
        -0.402541,
        1.458359,
        -0.039165,
        -0.037647,
        0.159268,
        0.598792,
    ],
    "ColorMatrix2": [
        1.00969,
        -0.372822,
        -0.141589,
        -0.389618,
        1.279998,
        0.087111,
        -0.098218,
        0.223354,
        0.449554,
    ],
    "CalibrationIlluminant1": 17,
    "CalibrationIlluminant2": 21,
    "AsShotNeutral": [0.393241, 1.0, 0.622114],
    "ISO": 125,
    "Orientation": 1,
    "Vignette": {"k": [2.99, -3.89, 14.20, -19.62, 9.30], "cx": 0.497, "cy": 0.503},
}


def scene(colour_at, region, width=p.WIDTH, height=p.HEIGHT, s=3, border=8):
    """colour_at(x, y) -> (..., 3) linear sRGB at sensor places; region (x0, y0, w, h)."""
    x0, y0, w, h = region
    at = lambda start, n, step: start + (np.arange(n, dtype="f4") + 0.5) * step
    grid = lambda x, y: colour_at(
        x[None, :] + 0 * y[:, None], y[:, None] + 0 * x[None, :]
    ).astype("f4")
    cw, ch = width // p.COARSE + 2 * border, height // p.COARSE + 2 * border
    return {
        "width": width,
        "height": height,
        "samples_per_px": s,
        "border": border,
        "region": {"x0": x0, "y0": y0, "w": w, "h": h},
        "fine": grid(at(x0, w * s, 1 / s), at(y0, h * s, 1 / s)),
        "coarse": grid(
            at(-border * p.COARSE, cw, p.COARSE), at(-border * p.COARSE, ch, p.COARSE)
        ),
    }
