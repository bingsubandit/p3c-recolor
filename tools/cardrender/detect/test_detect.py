#!/usr/bin/env python3
"""The detection scenes: a draw follows from its seed, the face is all card with the print's edge places, the truth's
corners are inside the frame, and every lamp faces the card in its own light group."""

import unittest

import numpy as np

import draw
import stage

DRAWS = [draw.scene(s, i) for s in draw.STRATA for i in range(20)]


class Scene(unittest.TestCase):
    def test_a_draw_follows_from_its_seed(self):
        self.assertEqual(draw.scene("hard", 3), draw.scene("hard", 3))
        self.assertNotEqual(draw.scene("hard", 3), draw.scene("hard", 3, "locked"))

    def test_the_face_is_tiled(self):
        plan = stage.card()
        for q in [None, DRAWS[0], DRAWS[-1]]:
            materials, cells, _ = stage.materials_and_cells(plan, q)
            area = sum((x1 - x0) * (z1 - z0) for x0, x1, z0, z1, _, _ in cells)
            # strips and cells move their shared edges together: no gap, no overlap
            self.assertAlmostEqual(area, plan["width"] * plan["height"], 6)
            self.assertTrue(all(0 <= c[4] < len(materials) for c in cells))
            self.assertTrue(all(x1 > x0 for x0, x1, _, _, _, _ in cells))
            self.assertTrue(all(abs(sum(c[5]) - 0.2) < 1e-9 for c in cells))

    def test_the_card_is_in_the_frame(self):
        plan = stage.card()
        for q in DRAWS + [draw.line_scene()]:
            corners = np.array(
                stage.truth(stage.camera(q["view"], plan), plan)["corners"]
            )
            x, y = corners.T
            self.assertTrue((x > 0).all() and (x < stage.WIDTH).all(), q["name"])
            self.assertTrue((y > 0).all() and (y < stage.HEIGHT).all(), q["name"])

    def test_lamps_face_the_card(self):
        for q in DRAWS:
            for lamp in q["lamps"].values():
                quad = stage.lamp_quad(lamp)
                towards = stage.TARGET - quad["centre"]
                self.assertGreater(np.cross(quad["a"], quad["b"]) @ towards, 0)

    def test_the_line_scene_is_easy(self):
        q = draw.line_scene()
        self.assertIsNone(q["occluder"])
        self.assertTrue(all(v["distance"] >= 500 for v in q["lamps"].values()))


if __name__ == "__main__":
    unittest.main()
