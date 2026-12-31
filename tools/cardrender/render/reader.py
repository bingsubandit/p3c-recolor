"""The reading of a rendered whole-card picture by the reader's formula, on fixed windows of the card: every colour
cell against the black strips (their logarithm interpolated along the card) and the white strips (a straight line along
the card) of its row. Not the app's detector or guards."""

import os
import sys

import numpy as np
from scipy.ndimage import map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, ".."))

import card  # noqa: E402
import colorimetry  # noqa: E402
import truth  # noqa: E402

ROWS = (2.0, 12.0)  # foot of the windows of the two rows of cells, mm


def project(cam, points):
    q = (np.asarray(points, float) - cam["eye"]) @ np.array(cam["rows"]).T
    return cam["f"] * q[..., :2] / q[..., 2:] + [cam["width"] / 2, cam["height"] / 2]


def window(image, cam, step, u0, u1, z0, z1):
    """Mean colour of the rectangle on the card's face, from a picture of 1/`step` of the camera's width."""
    s, t = np.meshgrid(np.linspace(u0, u1, 10), np.linspace(z0, z1, 16))
    at = project(cam, np.stack([s, 0 * s, t], -1)) / step
    return np.array(
        [
            map_coordinates(
                image[..., c],
                [at[..., 1] - 0.5, at[..., 0] - 0.5],
                order=1,
                mode="nearest",
            ).mean()
            for c in range(3)
        ]
    )


def layout_windows():
    """Cells (u0, u1, z0, z1, row) and, per strip, its middle: white and black."""
    lay = card.layout()
    cells = []
    for c in lay["cells"]:
        row = 1 if c["v0"] == 0 else 0
        z0 = lay["height"] - c["v1"] + 2
        cells.append((c["u0"] + 3, c["u1"] - 3, z0, lay["height"] - c["v0"] - 2, row))
    middle = lambda kind: [
        (s["u0"] + s["u1"]) / 2 for s in lay["strips"] if s["kind"] == kind
    ]
    return cells, middle("white"), middle("black")


def parts(image, cam, step):
    """The windows' colours of one picture: cells (16, 3), white (2, 4, 3), black (2, 5, 3)."""
    cells, white, black = layout_windows()

    def strips(centres, half):
        return np.array(
            [
                [
                    window(image, cam, step, u - half, u + half, z, z + 6)
                    for u in centres
                ]
                for z in ROWS
            ]
        )

    return (
        np.array([window(image, cam, step, *c[:4]) for c in cells]),
        strips(white, 1.8),
        strips(black, 0.7),
    )


def readings(cells, white, black):
    """Linear readings (16, 3) on the reader's scale from `parts`."""
    boxes, white_at, black_at = layout_windows()
    out = []
    for (u0, u1, _, _, row), colour in zip(boxes, cells):
        u = (u0 + u1) / 2
        k = [
            np.exp(np.interp(u, black_at, np.log(np.maximum(black[row, :, c], 1e-6))))
            for c in range(3)
        ]
        w = [np.polyval(np.polyfit(white_at, white[row, :, c], 1), u) for c in range(3)]
        out.append(truth.reading(colour, np.array(k), np.array(w)))
    return np.array(out)


def errors(read, true):
    """dE00 of each cell."""
    return colorimetry.de00(read, true)
