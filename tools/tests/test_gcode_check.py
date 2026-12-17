"""gcode_check.py --cells: single-card default and per-card faces of a multi-card plate."""

import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location(
    "gcode_check", pathlib.Path(__file__).parents[1] / "gcode_check.py"
)
gc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gc)

LAYOUT = {
    "depth": 6,
    "height": 20,
    "cells": [{"index": 1, "x0": 3, "x1": 13, "z0": 10, "z1": 20}],
    "strips": [],
}


def wall(y, tool, h):
    """One outer-wall line along x at bed y, in a layer topped at z=12 (mid 11.9)."""
    return [
        f"T{tool}",
        "; CHANGE_LAYER",
        "; Z_HEIGHT: 12.0",
        f"; LAYER_HEIGHT: {h}",
        "; FEATURE: Outer wall",
        f"G1 X70 Y{y} Z12",
        f"G1 X80 Y{y} E1.0",
    ]


# card A faces at y 10 and 16 (tools 0 and 1), card B faces at y 30 and 36 (tools 2 and 3)
LINES = wall(10, 0, 0.2) + wall(16, 1, 0.2) + wall(30, 2, 0.2) + wall(36, 3, 0.2)


def comps(res, face):
    return sorted(res["cell1"][face])


class GcodeCheckCells(unittest.TestCase):
    def test_single_card_default_unchanged(self):
        res = gc.card_cells(LINES[:14], LAYOUT, 68.5, 1.5)
        self.assertEqual((comps(res, "front"), comps(res, "back")), ([0], [1]))

    def test_plate_default_reads_outer_faces(self):
        res = gc.card_cells(LINES, LAYOUT, 68.5, 1.5)
        self.assertEqual((comps(res, "front"), comps(res, "back")), ([0], [3]))

    def test_per_card_faces(self):
        a = gc.card_cells(LINES, LAYOUT, 68.5, 1.5, y_front=10)
        b = gc.card_cells(LINES, LAYOUT, 68.5, 1.5, y_front=30)
        self.assertEqual((comps(a, "front"), comps(a, "back")), ([0], [1]))
        self.assertEqual((comps(b, "front"), comps(b, "back")), ([2], [3]))

    def test_missing_face_is_an_error(self):
        with self.assertRaises(SystemExit):
            gc.card_cells(LINES, LAYOUT, 68.5, 1.5, y_front=20)


if __name__ == "__main__":
    unittest.main()
