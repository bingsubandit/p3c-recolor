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
import nocard
import noise
import render
import scene_list
import setting
import stage
import summary
import surface
import twin

import blocks
import scene as sc

HERE = os.path.dirname(os.path.abspath(__file__))

DRAWS = [draw.scene(s, i) for s in draw.STRATA for i in range(20)]
LIST = scene_list.build()["scenes"]
CARDED = [s for s in LIST if not s.get("what")]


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
            "views snap scene_list setting surface noise nocard"
            " shots render compare summary contact twin"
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
            [s["scene"] for s in LIST[:6]], [f"dev-fault00{i}" for i in range(6)]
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
        for item in LIST:
            q = draw.listed(item)
            self.assertTrue(stage.inside(q["view"], stage.card_of(q)), item["scene"])

    def test_the_cloth_stands_at_its_gap_from_the_card(self):
        plan = stage.card()
        depth, height = plan["size"]["depth"], plan["height"]
        for item in LIST[:2]:
            behind = draw.listed(item)["behind"]
            x, y, z = setting.shirt(behind, plan, item["seed"])[0].T
            beside = (x > 10) & (x < plan["width"] - 10) & (z > 2) & (z < height)
            front = depth + behind["gap"] + setting.CONTACT
            self.assertAlmostEqual(y[beside].min(), front, delta=0.4)

    def test_a_gap_is_one_the_camera_sees(self):
        for item in LIST + scene_list.build("locked", "a" * 40)["scenes"]:
            if item.get("levels", {}).get("behind") != "gap":
                continue
            d = item["draw"]
            # cloth this far back is where the eye lands that passes the card's top edge
            hidden = (10 * d["rows"] + 1.5) / np.tan(np.radians(d["elevation"]))
            self.assertTrue(hidden <= d["gap"] <= 2 * hidden + 0.1, item["scene"])

    def test_most_cameras_are_at_20_to_35_degrees_and_some_at_10(self):
        angles = [s["draw"]["elevation"] for s in LIST if "draw" in s]
        low = sum(8 <= a <= 12 for a in angles)
        usual = sum(20 <= a <= 35 for a in angles)
        self.assertEqual(low + usual, len(angles))
        self.assertGreater(usual, 1.5 * low)
        self.assertGreater(low, len(angles) / 8)

    def test_a_listed_card_has_its_real_colours(self):
        by_card = {s["levels"]["card"]: draw.listed(s) for s in CARDED}
        with open(stage.card_optics.OPTICS) as f:
            albedo = json.load(f)["albedo"]
        ours = [p["albedo"] for p in by_card["cmykw"]["plastics"]]
        self.assertEqual(ours, albedo)
        brown = [p["albedo"] for p in by_card["brown"]["plastics"]]
        self.assertEqual([brown[0], brown[3], brown[4]], [albedo[i] for i in (0, 3, 4)])
        # brown is darker than skin in every channel
        self.assertTrue(all(a < b for a, b in zip(brown[1], brown[2])))

    def test_a_mixed_cell_is_one_plastic(self):
        materials = [
            dict(sigma_t=[10] * 3, albedo=[0.9] * 3),
            dict(sigma_t=[30] * 3, albedo=[0.1] * 3),
        ]
        cells = [[0, 1, z, z + 10, [0, 1], [0.1, 0.1]] for z in (0, 10)]
        spec = dict(materials=materials, blocks=[dict(cells=cells)])
        surface.blend(spec, 20)
        parts = sorted(spec["blocks"][0]["cells"], key=lambda c: (c[2], c[3]))
        self.assertEqual(
            [(c[2], c[3]) for c in parts], [(0, 10), (10, 19.84), (19.84, 20)]
        )
        mixed = spec["materials"][parts[0][4]]
        self.assertEqual(mixed["sigma_t"], [20] * 3)
        self.assertAlmostEqual(mixed["albedo"][0], (9 + 3) / 40)
        # black lies on top of the upper cell: its top face keeps it
        self.assertEqual(parts[2][4], 1)

    def test_the_cloths_ends(self):
        for item in LIST:
            if item["levels"]["behind"] == "none" or item.get("what"):
                continue
            q = draw.listed(item)
            b, width = q["behind"], stage.card_of(q)["width"]
            beyond = item["levels"]["extent"] == "beyond"
            self.assertEqual(b["x0"] < 0 and b["x1"] > width, beyond, item["scene"])


# photos 0110 to 0114 and 0121 to 0125 in the app's pixels, numbers only: the finder's outline, the face's corners and the
# far edge of the top face as the pose fitted to the photo projects them; True: read upside down
REAL_OUTLINES = [
    (
        "0110",
        [[213, 441], [1706, 403], [1654, 668], [282, 713]],
        [[217, 467], [1709, 429], [1658, 646], [279, 690]],
        [[243, 439], [1679, 404]],
        True,
    ),
    (
        "0111",
        [[456, 599], [1471, 590], [1443, 732], [483, 750]],
        [[457, 601], [1472, 590], [1444, 733], [483, 750]],
        [[468, 578], [1457, 569]],
        False,
    ),
    (
        "0112",
        [[227, 497], [1742, 497], [1688, 764], [284, 772]],
        [[232, 521], [1739, 520], [1691, 745], [280, 751]],
        [[262, 498], [1708, 498]],
        True,
    ),
    (
        "0113",
        [[354, 493], [1682, 492], [1627, 674], [396, 688]],
        [[355, 492], [1683, 492], [1628, 676], [395, 690]],
        [[372, 463], [1656, 465]],
        False,
    ),
    (
        "0114",
        [[353, 594], [1758, 580], [1698, 763], [405, 783]],
        [[353, 593], [1759, 578], [1699, 766], [404, 785]],
        [[374, 558], [1731, 544]],
        False,
    ),
    (
        "0121",
        [[578, 598], [1607, 630], [1567, 822], [617, 778]],
        [[584, 623], [1602, 658], [1572, 799], [613, 756]],
        [[599, 597], [1593, 630]],
        True,
    ),
    (
        "0122",
        [[359, 589], [1748, 626], [1699, 832], [417, 771]],
        [[359, 590], [1747, 627], [1702, 831], [416, 771]],
        [[390, 559], [1732, 591]],
        False,
    ),
    (
        "0123",
        [[298, 611], [1680, 629], [1629, 820], [342, 803]],
        [[298, 610], [1681, 629], [1630, 820], [344, 805]],
        [[323, 579], [1657, 598]],
        False,
    ),
    (
        "0124",
        [[625, 578], [1641, 567], [1611, 759], [658, 756]],
        [[629, 597], [1638, 588], [1615, 741], [655, 739]],
        [[643, 577], [1626, 567]],
        True,
    ),
    (
        "0125",
        [[615, 575], [1628, 562], [1600, 754], [647, 752]],
        [[619, 593], [1626, 584], [1603, 736], [646, 735]],
        [[633, 573], [1614, 563]],
        True,
    ),
]


class UpsideDown(unittest.TestCase):
    def test_the_ten_real_outlines(self):
        for number, outline, face, far, want in REAL_OUTLINES:
            with self.subTest(number):
                shift = summary.top_shift(outline, face, far)
                # far from the limit of 0.5 on both sides
                self.assertLess(abs(shift - want), 0.1)
                row = dict(found=True, corners=outline, fit=dict(mm=1.0))
                self.assertEqual(summary.upside_down(row, face, far), want)

    def test_a_refused_search_counts_and_a_miss_elsewhere_does_not(self):
        _, outline, face, far, _ = REAL_OUTLINES[0]
        points = [dict(x=x, y=y) for x, y in outline]
        row = dict(found=False, candidate=points, fit=dict(mm=1.9))
        self.assertTrue(summary.upside_down(row, face, far))
        self.assertFalse(summary.upside_down(row | dict(fit=dict(mm=40)), face, far))
        self.assertFalse(summary.upside_down(dict(found=False), face, far))

    def test_the_far_edge_is_the_top_faces_depth_away(self):
        plan = stage.card()
        view = dict(azimuth=0, elevation=30, roll=0, distance=200)
        cam = stage.camera(view, plan)
        face = stage.truth(cam, plan)["corners"]
        far = summary.top_face(cam, plan)
        # seen from above, the far edge lies higher in the picture
        self.assertLess(far[0][1], face[0][1] - 5)
        self.assertEqual(summary.top_shift(face, face, far), 0)
        self.assertAlmostEqual(summary.top_shift([*far, *face[2:]], face, far), 1)


class Region(unittest.TestCase):
    def test_a_region_rendered_a_pixel_too_wide_is_cut_to_its_box(self):
        picture = np.arange(11 * 9 * 3).reshape(9, 11, 3)
        box = [4, 2, 10, 8]
        np.testing.assert_array_equal(
            render.region_only(picture, box), picture[:8, :10]
        )
        np.testing.assert_array_equal(
            render.region_only(picture[:8, :10], box), picture[:8, :10]
        )


class OtherScenes(unittest.TestCase):
    def test_every_listed_card_has_its_planned_width(self):
        keys = set()
        for item in CARDED:
            d = item["draw"]
            plan = stage.card_of(draw.listed(item))
            keys.add(plan["key"])
            self.assertEqual(
                (len(plan["strips"]) - 1, plan["rows"]), (d["cols"], d["rows"])
            )
        self.assertGreater(len(keys), 3)

    def test_every_card_is_tiled(self):
        for key in draw.CARDS.values():
            plan = stage.card(key)
            q = draw.listed(LIST[0]) | dict(card=key, offsets={})
            _, cells, _ = stage.materials_and_cells(plan, q)
            area = sum((x1 - x0) * (z1 - z0) for x0, x1, z0, z1, _, _ in cells)
            # blanks are the base's plastic
            bare = sum(10 * 10 for _ in plan["blanks"])
            self.assertAlmostEqual(area, plan["width"] * plan["height"] - bare, 6, key)
            self.assertTrue(
                all(0 <= z0 < z1 <= plan["height"] for _, _, z0, z1, _, _ in cells)
            )

    def test_the_glare_lamps_stand_where_the_faces_mirror_them(self):
        seen = set()
        for item in LIST:
            q, level = draw.listed(item), item["levels"]["lamp"]
            seen.add(level)
            az, el = q["view"]["azimuth"], q["view"]["elevation"]
            if level == "glare":
                lamp = q["lamps"]["lamp0"]
                self.assertEqual((lamp["azimuth"], lamp["elevation"]), (-az, 2.0))
            if level == "behind":
                lamp = q["lamps"]["lamp1"]
                eye = stage.photos.direction(az, el)
                out = stage.photos.direction(lamp["azimuth"], lamp["elevation"])
                np.testing.assert_allclose(out, eye * [-1, -1, 1], atol=1e-9)
        self.assertEqual(seen, {"drawn", "glare", "behind"})

    def test_a_cover_stands_before_its_place_on_the_card(self):
        covered = [s for s in LIST if draw.listed(s)["cover"]]
        self.assertTrue({s["levels"]["cover"] for s in covered} >= {"end", "middle"})
        for item in covered:
            q = draw.listed(item)
            plan = stage.card_of(q)
            cam = stage.camera(q["view"], plan)
            verts = nocard.cover(q["cover"], cam, plan, q["seed"])["verts"]
            target = [q["cover"]["at"], 0, plan["height"] / 2]
            want = stage.project(cam, [target])[0]
            seen = stage.project(cam, verts)
            self.assertTrue((seen.min(0) < want).all() and (seen.max(0) > want).all())
            self.assertLess(verts[:, 1].mean(), 0, item["scene"])

    def test_the_scenes_without_a_readable_card(self):
        none = [s for s in LIST if s.get("what")]
        self.assertEqual({s["what"] for s in none}, set(scene_list.NO_CARD))
        plan = stage.card()
        for what in scene_list.NO_CARD:
            self.assertTrue(what in nocard.MADE or what in nocard.POSED, what)
            parts = nocard.instead(what, plan, 3)
            # something stands there, unless the card does or nothing should
            self.assertEqual(
                bool(parts),
                what in nocard.MADE and what != "empty-cloth-paper",
                what,
            )

    def test_the_paper_is_the_white_of_a_scene_without_a_card(self):
        locked = scene_list.build("locked", "a" * 40)["scenes"]
        for item in [s for s in LIST + locked if s.get("what")]:
            q = draw.listed(item)
            plan = stage.card_of(q)
            self.assertTrue(q["paper"], item["scene"])
            quads = stage.paper_quads(stage.camera(q["view"], plan), plan)
            self.assertGreaterEqual(len(quads), 2, item["scene"])


class Twins(unittest.TestCase):
    def test_each_twin_stands_as_its_photo_did(self):
        plan = stage.card()
        for name in twin.NAMES:
            d, spec, parts = twin.make(name)
            x, y = np.array(spec["truth"]["corners"]).T
            self.assertTrue((x > 0).all() and (x < stage.WIDTH).all(), name)
            self.assertTrue((y > 0).all() and (y < stage.HEIGHT).all(), name)
            # the mound touches the card's back, or stands 70 mm behind it
            mx, my, mz = parts[-1]["verts"].T
            beside = (mx > 10) & (mx < 109) & (mz > 2) & (mz < 20)
            gap = 70 if name == twin.GAP else 0
            self.assertAlmostEqual(
                my[beside].min() - plan["size"]["depth"], gap, delta=0.7
            )

    def test_the_regression_check(self):
        scenes = lambda upside: [
            dict(scene=n, upside_found=0, upside_refused=int(n in upside))
            for n in twin.NAMES
        ]
        check = lambda upside: summary.regression(scenes(upside))["passed"]
        self.assertTrue(check(twin.FAILING[:3]))
        self.assertFalse(check(twin.FAILING[:2]))
        self.assertFalse(check([*twin.FAILING, twin.GAP]))
        # the passing photos' twins do not decide
        self.assertTrue(check([*twin.FAILING, "0113"]))
        self.assertIsNone(summary.regression(scenes([])[:-1]))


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
