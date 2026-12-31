"""The true values of the rendered plastic: the exact radiance of an endless flat slab of each recipe under even light,
and the reading that the reader's formula would give of it."""

import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (os.path.join(HERE, ".."), os.path.join(HERE, "..", "cycles")):
    sys.path.insert(0, folder)

import card  # noqa: E402
import colorimetry  # noqa: E402
import exact  # noqa: E402


def slab(sigma_t, albedo, depth=6.0, streams=64):
    return np.array(
        [exact.radiance(sigma_t[c], albedo[c], depth, streams) for c in range(3)]
    )


def reading(cell, black, white):
    """(cell - black) / (white - black) on the reader's base colours."""
    part = (cell - black) / (white - black)
    return part * (colorimetry.WHITE - colorimetry.BLACK) + colorimetry.BLACK


def true_readings():
    """One row per colour cell of the card, in layout order."""
    mats, boxes = card.materials()
    black, white = (slab(*mats[i]) for i in (0, 1))
    cells = boxes[len(card.layout()["strips"]) :]
    return np.stack([reading(slab(*mats[b[4]]), black, white) for b in cells])
