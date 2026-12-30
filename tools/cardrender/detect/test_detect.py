#!/usr/bin/env python3
"""The detection pilot's scene: every lamp has a light group, the face is all card, and the truth's corners are the
ones the plan's numbers give."""

import unittest

import numpy as np

import stage


class Scene(unittest.TestCase):
    def test_every_lamp_in_a_group_and_every_group_used(self):
        self.assertEqual({stage.group_of(i) for i in range(50)}, set(stage.GROUPS))

    def test_the_face_is_tiled(self):
        plan = stage.card()
        materials, cells, _ = stage.materials_and_cells(plan)
        area = sum((x1 - x0) * (z1 - z0) for x0, x1, z0, z1, _, _ in cells)
        self.assertAlmostEqual(area, plan["width"] * plan["height"])
        self.assertTrue(all(0 <= c[4] < len(materials) for c in cells))
        self.assertTrue(all(abs(sum(c[5]) - 0.2) < 1e-9 for c in cells))

    def test_truth_corners(self):
        plan = stage.card()
        for view in stage.VIEWS.values():
            cam = stage.camera(view, plan)
            corners = np.array(stage.truth(cam, plan)["corners"])
            # top left, top right, bottom right, bottom left in the picture, all inside it
            tl, tr, br, bl = corners
            self.assertLess(tl[0], tr[0])
            self.assertLess(bl[0], br[0])
            self.assertLess(tl[1], bl[1])
            self.assertLess(tr[1], br[1])
            self.assertTrue(
                (corners > 0).all() and (corners < [cam["width"], cam["height"]]).all()
            )


if __name__ == "__main__":
    unittest.main()
