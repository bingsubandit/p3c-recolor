#!/usr/bin/env python3
"""Are two renders of one scene the same within their noise?

python parity.py A1 A2 B1 B2    (folders with groups.npz; A1 A2 two seeds of one renderer, B1 B2 of the other)

The test, fixed before any of these pictures: each light group as luminance in blocks of 8 x 8 pixels; the noise of a
side's mean in a block is half its two seeds' difference. Over all blocks sum (A - B)^2 / sum (variance of A + of B)
is 1 for the same picture and grows with any difference: pass between 0.75 and 1.33. And the level of the whole picture
differs by less than 4 of its standard errors (the blocks taken as independent) or 0.5 %."""

import os
import sys

import numpy as np

GROUPS = ["world", "window", "lamp0", "lamp1"]
LUMA = np.array([0.2126, 0.7152, 0.0722])
BLOCK = 8
RATIO, ERRORS, LEVEL = (0.75, 1.33), 4.0, 0.005


def blocks(folder, group):
    with np.load(os.path.join(folder, "groups.npz")) as f:
        image = f[group].astype(float) @ LUMA
    h, w = (n // BLOCK * BLOCK for n in image.shape)
    image = image[:h, :w].reshape(h // BLOCK, BLOCK, w // BLOCK, BLOCK)
    return image.mean((1, 3))


def side(one, two):
    return (one + two) / 2, (one - two) ** 2 / 4


def compare(folders, group):
    a, va = side(*(blocks(f, group) for f in folders[:2]))
    b, vb = side(*(blocks(f, group) for f in folders[2:]))
    var = va + vb
    ratio = float(((a - b) ** 2).sum() / var.sum())
    level = float((a - b).mean() / b.mean())
    error = float(np.sqrt(var.sum()) / a.size / b.mean())
    ok = bool(
        RATIO[0] <= ratio <= RATIO[1] and abs(level) <= max(ERRORS * error, LEVEL)
    )
    return dict(group=group, ratio=ratio, level=level, error=error, ok=ok)


def main():
    rows = [compare(sys.argv[1:5], g) for g in GROUPS]
    for r in rows:
        print(
            f"{r['group']}: ratio {r['ratio']:.3f}, level {100 * r['level']:+.2f} % (standard error"
            f" {100 * r['error']:.2f} %) {'ok' if r['ok'] else 'NOT OK'}"
        )
    sys.exit(0 if all(r["ok"] for r in rows) else 1)


if __name__ == "__main__":
    main()
