"""Camera RGB (before white balance) to linear sRGB from a photo's own tags, as the app's decoder derives it
(app/src/lib/calibration/raw/dng.ts, colourMatrix); closure.py checks the two against each other."""

import numpy as np

XYZ_TO_SRGB = np.array(
    [
        [3.2404542, -1.5371385, -0.4985314],
        [-0.969266, 1.8760108, 0.041556],
        [0.0556434, -0.2040259, 1.0572252],
    ]
)
BRADFORD = np.array(
    [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]]
)
D65 = np.array([0.95047, 1.0, 1.08883])
KELVIN = {
    1: 5500,
    2: 4200,
    3: 2850,
    4: 5500,
    9: 5500,
    10: 6500,
    11: 7500,
    12: 6400,
    13: 5000,
    14: 4200,
    15: 3500,
    17: 2856,
    18: 4874,
    19: 6774,
    20: 5500,
    21: 6504,
    22: 7500,
    23: 5003,
    24: 3200,
}


def cct(x, y):
    n = (x - 0.332) / (0.1858 - y)
    return 449 * n**3 + 3525 * n**2 + 6823.3 * n + 5520.33


def camera_to_srgb(tags):
    neutral = np.array(tags["AsShotNeutral"], float)
    mat = lambda key: None if key not in tags else np.array(tags[key], float).reshape(
        3, 3
    )
    a, b = mat("ColorMatrix1"), mat("ColorMatrix2")
    a, b = (a if a is not None else b), (b if b is not None else a)
    ca, cb = mat("CameraCalibration1"), mat("CameraCalibration2")
    ab = np.diag(tags.get("AnalogBalance", [1, 1, 1]))
    t1 = KELVIN.get(tags.get("CalibrationIlluminant1", 21), 6504)
    t2 = KELVIN.get(tags.get("CalibrationIlluminant2", 21), 6504)
    if t1 > t2:
        t1, t2, a, b, ca, cb = t2, t1, b, a, cb, ca

    def for_t(t):
        w = 1 if t1 == t2 else min(1, max(0, (1 / t - 1 / t2) / (1 / t1 - 1 / t2)))
        cm = w * a + (1 - w) * b
        if ca is not None and cb is not None:
            cc = w * ca + (1 - w) * cb
        else:
            cc = ca if ca is not None else cb if cb is not None else np.eye(3)
        return ab @ cc @ cm

    t = t2
    m = for_t(t)
    for _ in range(12):
        m = for_t(t)
        w = np.linalg.solve(m, neutral)
        s = w.sum()
        if not s > 0:
            break
        nt = cct(w[0] / s, w[1] / s)
        if not np.isfinite(nt) or abs(nt - t) < 1:
            break
        t = min(max(nt, t1 * 0.8), t2 * 1.2)
    cam2xyz = np.linalg.inv(m)
    white = cam2xyz @ neutral
    src, dst = BRADFORD @ (white / white[1]), BRADFORD @ D65
    adapt = np.linalg.inv(BRADFORD) @ np.diag(dst / src) @ BRADFORD
    return XYZ_TO_SRGB @ adapt @ cam2xyz
