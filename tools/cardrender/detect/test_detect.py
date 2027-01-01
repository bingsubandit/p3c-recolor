#!/usr/bin/env python3
"""The detection scenes: a draw follows from its seed, the face is all card with the print's edge places, the truth's
corners are inside the frame, and every lamp faces the card in its own light group."""

import json
import os
import subprocess
import sys
import tempfile
import unittest

import numpy as np

import draw
import noise
import scene_list
import setting
import stage

import blocks
import scene as sc

HERE = os.path.dirname(os.path.abspath(__file__))

DRAWS = [draw.scene(s, i) for s in draw.STRATA for i in range(20)]
LIST = scene_list.build()["scenes"]
BUILT = [s for s in LIST if not scene_list.needs(s)]


def one_block(cells, fine=0.5, width=4.0):
    """One 2 mm high block of these cells."""
    return dict(
        blocks=[
            dict(
                box=[0, width, 0, 1, 0, 2],
                cells=cells,
                fine=fine,
                window=[[0, width], [0, 1], [0, 2]],
            )
        ]
    )


def built(spec):
    with tempfile.TemporaryDirectory() as tmp:
        [part] = blocks.build(spec, tmp)
        verts, faces = sc.read_ply(os.path.join(tmp, "shell0.ply"))
    return part["grid"], verts, faces


class Sublayers(unittest.TestCase):
    def test_each_sublayer_holds_its_share_of_the_volume_in_order(self):
        plan = stage.card()
        materials, cells, _ = stage.materials_and_cells(plan)
        with open(stage.card_optics.OPTICS) as f:
            mut = json.load(f)["mut"]
        grid = blocks.material_grid(cells, [0, plan["width"], 0, 6, 0, plan["height"]])
        xs = (np.arange(grid.shape[1]) + 0.5) * plan["width"] / grid.shape[1]
        for c in plan["cells"]:
            x = np.argmin(abs(xs - (c["u0"] + c["u1"]) / 2))
            z0 = 10 if c["v0"] < 5 else 0
            layer = grid[z0 * 100 : z0 * 100 + 20, x]  # one 0.2 mm layer at 0.01 mm
            parts = sorted(zip(c["slots"], c["ratios"]))
            want = [
                materials.index(materials[m])
                for m, (_, r) in zip(dict.fromkeys(layer.tolist()), parts, strict=True)
                for _ in range(round(20 * r))
            ]
            self.assertEqual(layer.tolist(), want, c)
            # bottom up in slot order, each the plastic of its own filament
            self.assertEqual(
                [materials[m]["sigma_t"] for m in dict.fromkeys(layer.tolist())],
                [mut[s - 1] for s, _ in parts],
                c,
            )
            column = grid[z0 * 100 : (z0 + 10) * 100, x]
            np.testing.assert_array_equal(column, np.tile(layer, 50))

    def test_a_pure_cell_is_unchanged(self):
        pure = [[0, 2, 0, 2, 0, [0.2]], [2, 4, 0, 2, 1, [0.2]]]
        grid, verts, _ = built(one_block(pure))
        self.assertEqual(grid.shape, (40, 80))  # the 0.05 mm grid, no added rows
        # below the grooves of the top face only the block's own coarse rows
        z = np.unique(np.round(verts[:, 2], 4))
        self.assertEqual(z[z < 1.85].tolist(), [0, 0.5, 1, 1.5])
        mixed = [pure[0], [2, 4, 0, 2, [1, 2], [0.03, 0.17]]]
        grid, _, _ = built(one_block(mixed))
        self.assertEqual(grid.shape, (200, 80))
        np.testing.assert_array_equal(grid[:, :40], 0)

    def test_mesh_rows_at_sublayer_boundaries_and_mid_beads(self):
        cells = [[0, 4, 0, 2, [0, 1, 2], [0.07, 0.1, 0.03]]]
        layered = built(one_block(cells))
        z = set(np.round(layered[1][:, 2], 4).tolist())
        for k in range(10):
            for phase in (0, 0.035, 0.07, 0.12, 0.17, 0.185, 0.2):
                self.assertIn(round(0.2 * k + phase, 4), z)
        # the same mesh with one blended plastic: only the material differs
        blended = built(one_block([cells[0][:4] + [0, cells[0][5]]]))
        np.testing.assert_array_equal(layered[1], blended[1])
        np.testing.assert_array_equal(layered[2], blended[2])


class Programs(unittest.TestCase):
    def test_each_program_imports_by_itself(self):
        for name in (
            "views snap report metrics corners scene_list setting surface noise"
            " shots render compare summary contact"
        ).split():
            done = subprocess.run(
                [sys.executable, "-c", f"import {name}"],
                cwd=HERE,
                capture_output=True,
                text=True,
            )
            self.assertEqual(done.returncode, 0, done.stderr)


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
            self.assertTrue(
                all(0 <= m < len(materials) for c in cells for m in np.ravel(c[4]))
            )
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

    def test_cells_of_a_draw_are_made_of_its_plastics(self):
        plan = stage.card()
        q = DRAWS[0]
        materials, cells, _ = stage.materials_and_cells(plan, q)
        self.assertEqual(len(q["plastics"]), 5)
        for c, cell in zip(plan["cells"], cells[-len(plan["cells"]) :], strict=True):
            slots = sorted(c["slots"])
            got = [materials[m] for m in np.ravel(cell[4])]
            self.assertEqual(got, [q["plastics"][s - 1] for s in slots])

    def test_roughness_is_drawn_from_its_range(self):
        drawn = [q["alpha"] for q in DRAWS]
        self.assertTrue(all(sc.ALPHA_RANGE[0] <= a <= sc.ALPHA_RANGE[1] for a in drawn))
        self.assertGreater(np.ptp(drawn), 0.2)
        self.assertEqual(stage.spec(DRAWS[0])["alpha"], DRAWS[0]["alpha"])

    def test_the_line_scene_is_easy(self):
        q = draw.line_scene()
        self.assertIsNone(q["occluder"])
        self.assertTrue(all(v["distance"] >= 500 for v in q["lamps"].values()))


class TestSet(unittest.TestCase):
    def test_the_development_list(self):
        self.assertEqual(scene_list.build()["scenes"], LIST)
        self.assertEqual(len(LIST), 56)
        self.assertEqual(
            [s["scene"] for s in BUILT[:6]], [f"dev-fault00{i}" for i in range(6)]
        )

    def test_the_locked_list_needs_the_freeze_commit(self):
        for freeze in (None, "", "finder-dev-1", "abc123"):
            with self.assertRaises(ValueError):
                scene_list.build("locked", freeze)
        a, b = (scene_list.build("locked", c * 40)["scenes"] for c in "ab")
        self.assertEqual(len(a), 96)
        self.assertNotEqual([s["seed"] for s in a], [s["seed"] for s in b])

    def test_faults_of_one_seed_differ_in_their_named_levels_only(self):
        touch, gap, back = (draw.listed(s) for s in LIST[:3])
        for other in (gap, back):
            for key in ("view", "plastics", "offsets", "folds", "lamps", "hdri"):
                self.assertEqual(touch[key], other[key], key)
        self.assertEqual(
            touch["behind"] | dict(gap=gap["behind"]["gap"]), gap["behind"]
        )
        self.assertTrue(back["turned"])

    def test_a_turned_card_shows_its_mirrored_face_and_has_its_tab_behind(self):
        plan = stage.card()
        front, back = (stage.spec(draw.listed(LIST[i])) for i in (0, 2))
        self.assertEqual(front["truth"]["corners"], back["truth"]["corners"])
        cells = lambda s: [c[:2] for c in s["blocks"][0]["cells"]]
        for (a, b), (c, d) in zip(cells(front), cells(back), strict=True):
            self.assertAlmostEqual(c, plan["width"] - b)
            self.assertAlmostEqual(d, plan["width"] - a)
        depth = plan["size"]["depth"]
        self.assertLess(front["blocks"][2]["box"][3], 0)
        self.assertGreater(back["blocks"][2]["box"][2], depth)

    def test_every_listed_card_is_in_the_frame(self):
        plan = stage.card()
        for item in BUILT:
            q = draw.listed(item)
            self.assertTrue(stage.inside(q["view"], plan), item["scene"])

    def test_the_cloth_stands_at_its_gap_from_the_card(self):
        plan = stage.card()
        depth, height = plan["size"]["depth"], plan["height"]
        for item in LIST[:2]:
            behind = draw.listed(item)["behind"]
            x, y, z = setting.heap(behind, plan, 0.25, item["seed"])[0].T
            beside = (x > 10) & (x < plan["width"] - 10) & (z > 2) & (z < height)
            self.assertAlmostEqual(y[beside].min(), depth + behind["gap"], delta=0.15)

    def test_the_cloths_ends(self):
        width = stage.card()["width"]
        for item in BUILT:
            if item["levels"]["behind"] == "none":
                continue
            b = draw.listed(item)["behind"]
            beyond = item["levels"]["extent"] == "beyond"
            self.assertEqual(b["x0"] < 0 and b["x1"] > width, beyond, item["scene"])


class Noise(unittest.TestCase):
    def test_a_photo_of_known_noise(self):
        plan = stage.card()
        rng = np.random.default_rng(1)
        corners = [[10, 10], [10 + 119 * 8, 10], [10 + 119 * 8, 170], [10, 170]]
        flat = np.full((200, 1000, 3), 128.0)
        quiet = noise.photo_stats(flat + rng.normal(0, 0.5, flat.shape), corners, plan)
        loud = noise.photo_stats(flat + rng.normal(0, 8, flat.shape), corners, plan)
        self.assertAlmostEqual(quiet["px_per_mm"], 8, delta=0.1)
        self.assertGreater(loud["cells"], 8 * quiet["cells"])
        self.assertEqual(quiet["plain_along"], 1.0)

    def test_equal_halves_have_no_render_noise(self):
        half = np.full((80, 120, 3), 0.2, "f4")
        with open(os.path.join(HERE, "../render/scenes/card_0056.tags.json")) as f:
            tags = json.load(f)
        quad = [[10, 10], [60, 10], [60, 60], [10, 60]]
        self.assertEqual(noise.render_noise(half, half, [quad], np.ones(3), tags), 0)
        other = half * np.random.default_rng(2).uniform(0.9, 1.1, half.shape)
        self.assertGreater(
            noise.render_noise(half, other, [quad], np.ones(3), tags), 0.1
        )


if __name__ == "__main__":
    unittest.main()
