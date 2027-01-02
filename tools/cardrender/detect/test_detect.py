#!/usr/bin/env python3
"""The detection scenes: a draw follows from its seed, the face is all card with the print's edge places, the truth's
corners are inside the frame, and every lamp faces the card in its own light group."""

import contextlib
import hashlib
import io
import json
import re
import os
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import numpy as np

import check
import draw
import nocard
import noise
import render
import saved
import scene_list
import setting
import shots
import snap
import stage
import summary
import surface
import twin
import views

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
            "views snap scene_list setting surface noise nocard check preview"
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
        self.assertEqual(len(LIST), 68)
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

    def test_no_development_scene_is_a_locked_one(self):
        # the locked salt is a commit's hash, which the development salt cannot be; with a stand-in, by hash only
        self.assertIsNone(re.fullmatch("[0-9a-f]{40}", scene_list.DEV_SALT))

        def hashes(scenes):
            parts = ([s["seed"], s["levels"], s["draw"]] for s in scenes)
            return {
                hashlib.sha256(json.dumps(p, sort_keys=True).encode()).hexdigest()
                for p in parts
            }

        ordinary = [s for s in LIST if "ordinary" in s["scene"]]
        self.assertEqual(len(ordinary), scene_list.ORDINARY_DEV)
        self.assertEqual(LIST[-len(ordinary) :], ordinary)
        locked = scene_list.build("locked", "a" * 40)["scenes"]
        self.assertFalse(hashes(ordinary) & hashes(locked))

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


def blender_pixels(box, width, height):
    """(x0, y0, w, h), rows from the top, of the pixels Blender renders when views.shoot asks for `box`: its border
    edges in single precision, multiplied back and cut off (checked against renders of Blender 5.3.1)."""
    scene = mock.MagicMock()
    cam = dict(rows=np.eye(3), eye=(0, 0, 1), focus=1, aperture_radius=1)
    with mock.patch.dict(sys.modules, mathutils=mock.MagicMock()):
        sc.film(scene, dict(camera=cam), width, height, 1.0, views.aimed(box))
    r = scene.render
    x0, x1 = (cut(v, width) for v in (r.border_min_x, r.border_max_x))
    low, high = (cut(v, height) for v in (r.border_min_y, r.border_max_y))
    return [x0, height - high, x1 - x0, high - low]


def cut(fraction, size):
    return (np.float32(np.clip(fraction, 0, 1)) * np.float32(size)).astype(int)


class Region(unittest.TestCase):
    def test_every_development_scene_s_region_is_rendered_to_the_pixel(self):
        width, height = stage.WIDTH * views.SCALE, stage.HEIGHT * views.SCALE
        for item in LIST:
            box = render.region(stage.spec(draw.listed(item)))
            self.assertEqual(blender_pixels(box, width, height), box, item["scene"])

    def test_any_region_of_a_wide_spread_of_pictures_is_exact(self):
        rng = np.random.default_rng(1)
        for width, height in rng.integers(16, 16385, (200, 2)).tolist():
            w, h = int(rng.integers(1, width + 1)), int(rng.integers(1, height + 1))
            for x0, y0 in ((0, 0), (width - w, height - h)):
                box = [x0, y0, w, h]
                self.assertEqual(blender_pixels(box, width, height), box)
        # every edge of every picture up to 8192 px, as aimed gives it from the left and from the bottom
        for n in range(1, 8193):
            k = np.arange(n + 1)
            np.testing.assert_array_equal(cut((k + 0.5) / n, n), k)
            np.testing.assert_array_equal(cut(1 - (n - k - 0.5) / n, n), k)

    def test_a_render_of_another_size_than_asked_is_refused(self):
        spec = dict(camera=dict(width=16, height=12, f=10))
        channels = {"ViewLayer.Combined.R": np.zeros((5, 8))}
        with mock.patch.dict(sys.modules, bpy=mock.MagicMock()):
            with mock.patch.object(views.sc, "film"):
                with mock.patch.object(views, "read_exr", lambda path: channels):
                    with self.assertRaisesRegex(ValueError, "rendered"):
                        views.shoot(
                            mock.MagicMock(), spec, "", 1, 0, region=(0, 0, 8, 6)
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

    def test_every_listed_scene_passes_the_geometry_check(self):
        levels = set()
        for item in LIST:
            q = draw.listed(item)
            cover = item["levels"]["cover"]
            self.assertEqual(check.problems(q, cover), [], item["scene"])
            self.assertLess(q["redraws"], draw.REDRAWS)
            if q["cover"] and not q["what"]:
                levels.add((cover, q["cover"]["kind"]))
        self.assertEqual(levels, {("end", "finger"), ("middle", "cloth")})

    def test_the_check_finds_what_a_draw_has_wrong(self):
        item = next(
            s for s in LIST if s["levels"]["cover"] == "end" and not s.get("what")
        )
        q = draw.listed(item)
        plan = stage.card_of(q)
        # the finger moved to the middle of the card hides more than an end
        middle = q | dict(cover=q["cover"] | dict(at=plan["width"] / 2))
        self.assertIn(
            "the cover does not hide just one end", check.problems(middle, "end")
        )
        self.assertIn("something hides the card", check.problems(q, "none"))
        far = q | dict(view=q["view"] | dict(distance=q["view"]["distance"] * 12))
        self.assertIn(
            "the card is narrower than the finder searches",
            check.problems(far | dict(cover=None), "none"),
        )
        cut = q["view"] | dict(distance=q["view"]["distance"] / 6, place=[0, 0])
        self.assertIn(
            "the card is not wholly in the picture",
            check.problems(q | dict(view=cut, cover=None), "none"),
        )
        # a lamp half way between the camera and the card
        lamp = dict(
            side=30.0,
            distance=q["view"]["distance"] / 2,
            azimuth=q["view"]["azimuth"],
            elevation=q["view"]["elevation"],
        )
        cam = stage.camera(q["view"], plan)
        self.assertEqual(check.lamps_in_view(cam, dict(lamp0=lamp)), ["lamp0"])

    def test_a_finger_is_round_and_comes_from_outside_the_picture(self):
        for item in LIST:
            q = draw.listed(item)
            if not q["cover"] or q["cover"]["kind"] != "finger":
                continue
            plan = stage.card_of(q)
            cam = stage.camera(q["view"], plan)
            self.assertTrue(14 <= q["cover"]["wide"] <= 20)
            verts = nocard.cover(q["cover"], cam, plan, q["seed"])["verts"]
            self.assertFalse(check.in_picture(cam, verts[-48:]).any(), item["scene"])
            ring = verts[-48:] - verts[-48:].mean(0)
            np.testing.assert_allclose(
                np.linalg.norm(ring, axis=1), q["cover"]["wide"] / 2
            )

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

    def test_every_listed_lamp_is_measured_on_a_surface_turned_to_it(self):
        for item in LIST:
            for q in draw.listed(item)["lamps"].values():
                out = stage.photos.direction(q["azimuth"], q["elevation"])
                np.testing.assert_allclose(q["onto"], out)


class Exposure(unittest.TestCase):
    def scene(self, ground, white):
        """A picture of mostly `ground` with one white strip's worth of `white`, as developed takes it."""
        plan = stage.card()
        light = np.full((378, 504, 3), ground, "f4")
        light[100:140, 200:300] = white
        spot = [[x * 4, y * 4] for x in range(201, 299, 7) for y in range(101, 139, 5)]
        facts = dict(
            draw=dict(card=plan["key"], stratum="ordinary"),
            truth=dict(white=[spot]),
        )
        return light, facts

    def test_the_picture_is_metered_and_its_highlights_are_held(self):
        rng = np.random.default_rng(3)
        light, facts = self.scene(0.2, 0.9)
        for _ in range(20):
            gain, level, rg, bg = snap.exposure(light, facts, rng)
            out = light * gain
            average = np.exp(np.log(out @ snap.LUMA + 1e-4).mean())
            top = np.percentile(out.max(-1), 99)
            self.assertLessEqual(average, snap.KEY[1] * 1.001)
            self.assertLessEqual(top, snap.HIGHLIGHT[1] * 1.001)
            # one of the two rules binds
            self.assertTrue(
                average > snap.KEY[0] * 0.99 or top > snap.HIGHLIGHT[0] * 0.99
            )
            self.assertAlmostEqual(level, float(out[120, 250] @ snap.LUMA), 5)
            self.assertAlmostEqual(out[120, 250, 0] / out[120, 250, 1], rg, 5)

    def test_a_window_of_the_room_does_not_set_the_highlights(self):
        light, facts = self.scene(0.2, 0.3)
        light[:60] = 50.0
        shown = np.ones(light.shape[:2], bool)
        shown[:60] = False
        held = snap.exposure(light, facts, np.random.default_rng(3))[1]
        level = snap.exposure(light, facts, np.random.default_rng(3), None, shown)[1]
        self.assertGreater(level, 5 * held)
        groups = {g: light.copy() for g in stage.GROUPS}
        for g in stage.GROUPS[1:]:
            groups[g][:60] = 0
        np.testing.assert_array_equal(snap.surfaces(groups), shown)

    def test_without_a_white_strip_in_sight_there_is_no_white_level(self):
        light, facts = self.scene(0.2, 0.9)
        facts["truth"]["white"] = []
        gain, level, _, _ = snap.exposure(light, facts, np.random.default_rng(3))
        self.assertIsNone(level)
        self.assertTrue(np.isfinite(gain).all())
        self.assertEqual(snap.off_range(level), 0)

    def test_light_is_drawn_again_until_the_white_is_in_range_and_not_for_ever(self):
        flat, facts = self.scene(0.2, 0.9)
        groups = {g: flat / 4 for g in stage.GROUPS}
        made = snap.developed(groups, facts, np.random.default_rng(4))
        self.assertTrue(made["met"])
        self.assertTrue(snap.WHITE_LEVEL[0] <= made["level"] <= snap.WHITE_LEVEL[1])
        # a card in deep shadow beside bright ground cannot get there
        dark, facts = self.scene(0.9, 0.001)
        made = snap.developed(
            {g: dark / 4 for g in stage.GROUPS}, facts, np.random.default_rng(4)
        )
        self.assertFalse(made["met"])
        self.assertLess(made["redraws"], snap.TRIES)

    def test_stored_light_is_finite(self):
        got = render.finite(np.array([1.0, np.inf, np.nan, 1e30, -1.0]))
        np.testing.assert_array_equal(got, np.array([1, 65504, 0, 65504, 0], "f2"))


class TwoCards(unittest.TestCase):
    def test_a_reading_of_either_card_is_not_wrong(self):
        item = next(s for s in LIST if s.get("what") == "two-cards")
        q = draw.listed(item)
        spec = stage.spec(q)
        truth = spec["truth"]
        self.assertEqual(truth["unreadable"], "two-cards")
        rows = [
            dict(found=True, card=k, corners=c, fit=dict(mm=0.1), reasons=[])
            for k, c in enumerate((truth["corners"], truth["second"]))
        ]
        rows.append(rows[0] | dict(fit=dict(mm=3.0)))
        self.assertNotEqual(truth["corners"], truth["second"])
        with tempfile.TemporaryDirectory() as tmp:
            files = dict(
                facts=dict(
                    draw=q,
                    truth=truth,
                    camera=spec["camera"],
                    scene=item,
                    samples=1,
                    seconds={},
                ),
                pilot=rows,
                shots=[dict(left_out=False, render_noise=0.1)],
                stats={},
            )
            for name, value in files.items():
                with open(os.path.join(tmp, name + ".json"), "w") as f:
                    json.dump(value, f)
            got = summary.scene_of(tmp)
        self.assertEqual((got["wrong"], got["upside_found"]), (1, 0))


class ColourRefused(unittest.TestCase):
    def test_it_is_counted_and_leaves_the_outline_s_judgement(self):
        item = next(s for s in LIST if not s.get("what"))
        q = draw.listed(item)
        spec = stage.spec(q)
        truth = spec["truth"]
        row = dict(found=True, card=0, corners=truth["corners"], reasons=[])
        row["fit"] = dict(mm=0.1)
        why = "No usable reference."
        rows = [
            row,
            row | dict(colourRefused=why),
            row | dict(colourRefused=why, fit=dict(mm=3.0)),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            files = dict(
                facts=dict(
                    draw=q,
                    truth=truth,
                    camera=spec["camera"],
                    scene=item,
                    samples=1,
                    seconds={},
                ),
                pilot=rows,
                shots=[dict(left_out=False, render_noise=0.1)] * 3,
                stats={},
            )
            for name, value in files.items():
                with open(os.path.join(tmp, name + ".json"), "w") as f:
                    json.dump(value, f)
            with contextlib.redirect_stdout(io.StringIO()) as out:
                [got], _ = summary.table([tmp])
        self.assertEqual((got["found"], got["wrong"], got["left_out"]), (3, 1, 0))
        self.assertEqual(got["colour_refused"], {why: 2})
        self.assertEqual(summary.verdict(got), "found")
        self.assertIn("| found | 3 | 1 | 2 |", out.getvalue())
        self.assertIn("2 photos found whose colour reading refused", out.getvalue())


class Expected(unittest.TestCase):
    def run_table(self, expected, rows, left_out=False):
        item = next(s for s in LIST if not s.get("what"))
        spec = stage.spec(draw.listed(item))
        row = dict(found=True, card=0, corners=spec["truth"]["corners"], reasons=[])
        row["fit"] = dict(mm=0.1)
        with tempfile.TemporaryDirectory() as tmp:
            files = dict(
                facts=dict(
                    draw=draw.listed(item),
                    truth=spec["truth"],
                    camera=spec["camera"],
                    scene=item,
                    samples=1,
                    seconds={},
                ),
                pilot=[row] * rows,
                shots=[dict(left_out=left_out, render_noise=0.1)],
                stats={},
            )
            for name, value in files.items():
                with open(os.path.join(tmp, name + ".json"), "w") as f:
                    json.dump(value, f)
            args = ["summary.py", "table", "--expected", json.dumps(expected), tmp]
            code = 0
            with mock.patch.object(sys, "argv", args):
                with contextlib.redirect_stdout(io.StringIO()) as out:
                    try:
                        summary.main()
                    except SystemExit as e:
                        code = e.code
        return code, out.getvalue(), item["scene"]

    def test_a_missing_scene_makes_the_summary_incomplete(self):
        name = next(s for s in LIST if not s.get("what"))["scene"]
        code, out, _ = self.run_table([name, "dev-hard999"], 1)
        self.assertEqual(code, 1)
        self.assertTrue(out.startswith("**INCOMPLETE: 1 of 2 expected scenes"))
        self.assertIn("| dev-hard999 | - | - | no reading |", out)
        self.assertIn("1 with no reading", out)
        self.assertNotIn("Regression check", out)

    def test_a_scene_without_a_row_has_no_reading(self):
        name = next(s for s in LIST if not s.get("what"))["scene"]
        code, out, _ = self.run_table([name], 0)
        self.assertEqual(code, 1)
        self.assertIn("INCOMPLETE: 1 of 1", out)
        self.assertIn("| no reading | 0 |", out)
        # with every photo left out there is nothing to read
        code, out, _ = self.run_table([name], 0, left_out=True)
        self.assertEqual(code, 0)
        self.assertIn("| not judged |", out)
        self.assertNotIn("INCOMPLETE", out)

    def test_all_present(self):
        name = next(s for s in LIST if not s.get("what"))["scene"]
        code, out, _ = self.run_table([name], 1)
        self.assertEqual(code, 0)
        self.assertIn("| found |", out)
        self.assertNotIn("INCOMPLETE", out)
        self.assertNotIn("no reading", out)


class TopUp(unittest.TestCase):
    def test_the_samples_follow_from_the_noise(self):
        at = lambda m: [0.1] * (shots.CLEAN - 1) + [m] + [9.0] * (shots.CLEAN)
        self.assertEqual(shots.more_samples(256, at(0.6)), 0)
        # twice the limit needs four times the samples
        self.assertEqual(shots.more_samples(256, at(1.2)), 768)
        self.assertEqual(shots.more_samples(256, at(0.61)), shots.STEP)

    def test_samples_are_added_to_what_is_there(self):
        plan = [(1, 128), (2, 128)]
        seeds = []
        # every render is its seed's number, so the halves show what went into them
        render_ = lambda count, k: (
            seeds.append((k, count)),
            {g: np.full(2, float(k), "f4") for g in stage.GROUPS},
        )[1]
        level = [1.2, 0.5]
        halves, samples, passes, used = render.topped_up(
            [render_(c, k) for k, c in plan],
            256,
            lambda h: [level.pop(0)] * shots.EACH,
            render_,
            lambda: 10**9,
        )
        self.assertEqual(samples, 1024)
        self.assertEqual(seeds[2:], [(3, 384), (4, 384)])
        for half, (first, later) in zip(halves, ((1, 3), (2, 4))):
            want = (128 * first + 384 * later) / 512
            np.testing.assert_allclose(half["world"], want)
        self.assertEqual([p["clean"] for p in passes], [0, shots.EACH])
        self.assertEqual(used, 4)

    def test_time_ends_it(self):
        flat = {g: np.zeros(2, "f4") for g in stage.GROUPS}
        left = [200.0, 0.0]
        halves, samples, passes, _ = render.topped_up(
            [flat, flat],
            256,
            lambda h: [2.0] * shots.EACH,
            lambda count, k: flat,
            lambda: left.pop(0),
        )
        self.assertEqual((samples, len(passes)), (256 + 192, 2))

    def test_a_saved_scene_s_seeds_are_not_used_again(self):
        facts = dict(samples=256, scene=dict(samples=256))
        self.assertEqual(render.renders_of(facts), 2)
        self.assertEqual(render.renders_of(facts | dict(samples=512)), 4)
        self.assertEqual(render.renders_of(facts | dict(renders=8)), 8)

    def test_a_saved_scene_of_another_list_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            with open(os.path.join(tmp, "facts.json"), "w") as f:
                json.dump(dict(scene=LIST[1]), f)
            with self.assertRaisesRegex(ValueError, "not dev-fault000"):
                render.load(tmp, LIST[0])

    def test_the_same_scene_to_rounding(self):
        a = dict(x=[1.0, "a"], n=2)
        self.assertTrue(render.same(a, dict(x=[1.0 + 1e-12, "a"], n=2)))
        for b in (dict(x=[1.001, "a"], n=2), dict(x=[1.0], n=2), dict(n=2)):
            self.assertFalse(render.same(a, b))

    def test_a_later_run_s_saved_scene_wins(self):
        listing = "1 scene-a\n1 scene-b\n2 scene-a\n"
        self.assertEqual(
            saved.scenes(listing),
            [dict(scene="a", run="2"), dict(scene="b", run="1")],
        )
        self.assertEqual(saved.scenes(listing, ["b"]), [dict(scene="b", run="1")])
        with self.assertRaises(SystemExit):
            saved.scenes(listing, ["c"])

    def test_a_scene_short_of_clean_photos_is_not_judged(self):
        scene = lambda left, found, what=None: dict(
            scene="dev-ordinary000",
            levels=dict(x=1),
            photos=16,
            left_out=left,
            found=found,
            what=what,
            wrong=0,
            colour_refused={},
            rows=1,
        )
        self.assertEqual(summary.verdict(scene(9, 7)), "not judged")
        self.assertEqual(summary.verdict(scene(8, 5)), "found")
        self.assertEqual(summary.verdict(scene(8, 4)), "missed")
        self.assertEqual(summary.verdict(scene(0, 0, "keyboard")), "no card")
        wrong = scene(16, 1) | dict(wrong=1)
        got = summary.counts([wrong, scene(0, 16)])["ordinary"]
        self.assertEqual(
            (got["not judged"], got["found"], got["missed"], got["wrong"]), (1, 1, 0, 1)
        )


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
