"""Fixture tests for the calibration/test-print and plate rules of tools/check_3mf.py.  Run: python3 -m unittest tools/tests/test_check_3mf.py"""

import importlib.util, json, os, subprocess, sys, tempfile, unittest, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHECK = os.path.join(HERE, "..", "check_3mf.py")
NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"'
CUBE_V = [
    (0, 0, 0),
    (1, 0, 0),
    (1, 1, 0),
    (0, 1, 0),
    (0, 0, 1),
    (1, 0, 1),
    (1, 1, 1),
    (0, 1, 1),
]
CUBE_T = [
    (0, 2, 1),
    (0, 3, 2),
    (4, 5, 6),
    (4, 6, 7),
    (0, 1, 5),
    (0, 5, 4),
    (1, 2, 6),
    (1, 6, 5),
    (2, 3, 7),
    (2, 7, 6),
    (3, 0, 4),
    (3, 4, 7),
]


def make(
    path, flush=("0", "0"), infill="100%", part_infill=None, part_name="U01 K core"
):
    mesh = "".join(f'<vertex x="{x}" y="{y}" z="{z}"/>' for x, y, z in CUBE_V)
    tris = "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in CUBE_T)
    sub = f'<?xml version="1.0"?><model unit="millimeter" {NS}><resources><object id="2" type="model"><mesh><vertices>{mesh}</vertices><triangles>{tris}</triangles></mesh></object></resources><build/></model>'
    main = f'<?xml version="1.0"?><model unit="millimeter" {NS}><resources><object id="1" type="model"><components><component p:path="/3D/Objects/o.model" objectid="2"/></components></object></resources><build><item objectid="1"/></build></model>'
    extra = (
        f'<metadata key="sparse_infill_density" value="{part_infill}"/>'
        if part_infill
        else ""
    )
    ms = (
        f'<config><object id="1"><metadata key="name" value="P3C calibration plate"/><part id="2"><metadata key="name" value="{part_name}"/>{extra}'
        '<metadata key="extruder" value="1"/><mesh_stat face_count="12"/></part></object></config>'
    )
    ps = json.dumps(
        {
            "flush_into_infill": flush[0],
            "flush_into_objects": flush[1],
            "sparse_infill_density": infill,
            "filament_colour": ["#FFFFFF"],
        }
    )
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("3D/3dmodel.model", main)
        z.writestr("3D/Objects/o.model", sub)
        z.writestr("Metadata/model_settings.config", ms)
        z.writestr("Metadata/project_settings.config", ps)


def run(**kw):
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "calibration plate.3mf")
        make(p, **kw)
        r = subprocess.run([sys.executable, CHECK, p], capture_output=True, text=True)
        return r.returncode, r.stdout


def moved(x, y, turn=False):
    """Item transform: at (x, y), optionally turned 90 degrees about z first."""
    return f"{'0 1 0 -1 0 0' if turn else '1 0 0 0 1 0'} 0 0 1 {x} {y} 0"


def plate(objects, plates="", ranges=None, **settings):
    """Run the checker on a self-made plate. objects: (size x, y, z, item transform[, layer height]), one filament
    per object; settings override the project settings (None removes one)."""
    with open(
        os.path.join(HERE, "..", "..", "app", "src", "lib", "towerSizes.json")
    ) as f:
        table = json.load(f)
    n = max(len(objects), 1)
    ps = {
        **table["settings"],
        "printable_area": ["0x0", "256x0", "256x256", "0x256"],
        "enable_prime_tower": "1",
        "layer_height": "0.2",
        "filament_colour": ["#FFFFFF"] * n,
        "wipe_tower_x": ["30"],
        "wipe_tower_y": ["15"],
        **settings,
    }
    ps = {k: v for k, v in ps.items() if v is not None}
    res, items, ms = "", "", ""
    for i, (sx, sy, sz, matrix, *height) in enumerate(objects, 1):
        mesh = "".join(
            f'<vertex x="{x * sx}" y="{y * sy}" z="{z * sz}"/>' for x, y, z in CUBE_V
        )
        tris = "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in CUBE_T)
        res += f'<object id="{i}" type="model"><mesh><vertices>{mesh}</vertices><triangles>{tris}</triangles></mesh></object>'
        items += f'<item objectid="{i}" transform="{matrix}"/>'
        lh = f'<metadata key="layer_height" value="{height[0]}"/>' if height else ""
        ms += f'<object id="{i}"><metadata key="extruder" value="{i}"/>{lh}</object>'
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "plate.3mf")
        with zipfile.ZipFile(p, "w") as z:
            z.writestr(
                "3D/3dmodel.model",
                f'<model unit="millimeter" {NS}><resources>{res}</resources><build>{items}</build></model>',
            )
            z.writestr(
                "Metadata/model_settings.config", f"<config>{ms}{plates}</config>"
            )
            z.writestr("Metadata/project_settings.config", json.dumps(ps))
            if ranges:  # object order (from 1) -> layer height of one range
                body = "".join(
                    f'<object id="{k}"><range min_z="0" max_z="5"><option opt_key="layer_height">{h}</option></range></object>'
                    for k, h in ranges.items()
                )
                z.writestr(
                    "Metadata/layer_config_ranges.xml", f"<objects>{body}</objects>"
                )
        r = subprocess.run([sys.executable, CHECK, p], capture_output=True, text=True)
        return r.returncode, r.stdout


class Plate(unittest.TestCase):
    def ok(self, objects, **settings):
        rc, out = plate(objects, **settings)
        self.assertEqual(rc, 0, out)
        return out

    def bad(self, message, objects, **settings):
        rc, out = plate(objects, **settings)
        self.assertEqual(rc, 1, out)
        self.assertIn(message, out)

    def test_on_bed(self):
        self.ok([(20, 20, 10, moved(236, 100))])

    def test_partly_off_bed(self):
        self.bad("partly off the bed", [(20, 20, 10, moved(240, 100))])

    def test_wholly_off_bed(self):
        self.bad(
            "wholly off the bed",
            [(20, 20, 10, moved(100, 100)), (20, 20, 10, moved(300, 100))],
        )

    def test_turn_keeps_long_box_on_bed(self):
        self.ok([(100, 10, 10, moved(250, 100, turn=True))])

    def test_turn_puts_long_box_off_bed(self):
        self.bad("partly off the bed", [(10, 100, 10, moved(50, 100, turn=True))])

    def test_turned_box_is_reported_turned(self):
        out = self.ok([(100, 10, 10, moved(100, 100, turn=True))])
        self.assertIn("on bed 1: x 90..100  y 100..200", out)

    def test_no_bed_in_file(self):
        self.ok([(20, 20, 10, moved(300, 100))], printable_area=None)

    def test_second_plate(self):
        second = moved(256 * 1.2 + 100, 100)  # plate 2 of Bambu's grid
        plates = "".join(
            f'<plate><metadata key="plater_id" value="{i}"/><model_instance><metadata key="object_id" value="{i}"/>'
            '<metadata key="instance_id" value="0"/></model_instance></plate>'
            for i in (1, 2)
        )
        two = [(20, 20, 10, moved(100, 100)), (20, 20, 10, second)]
        self.ok(two, plates=plates, wipe_tower_x=["30"] * 2, wipe_tower_y=["15"] * 2)
        for short in (
            {},
            {"wipe_tower_x": ["30"] * 2},
            {"wipe_tower_x": None, "wipe_tower_y": None},
        ):
            self.bad("entries for 2 plates", two, plates=plates, **short)
        # no tower, nothing to place
        self.ok(two, plates=plates, enable_prime_tower="0")

    def test_clear_of_tower(self):
        self.ok([(20, 20, 40, moved(100, 100)), (20, 20, 40, moved(140, 100))])

    def test_on_tower(self):
        self.bad(
            "is on the prime tower",
            [(20, 20, 40, moved(100, 100)), (20, 20, 40, moved(40, 20))],
        )

    def test_tower_grows_with_height(self):
        near = moved(70, 20)  # clear of the tower at 40 mm, not at 250 mm
        self.ok([(20, 20, 40, moved(100, 100)), (20, 20, 40, near)])
        self.bad(
            "is on the prime tower",
            [(20, 20, 250, moved(100, 100)), (20, 20, 40, near)],
        )

    def test_one_filament_has_no_tower(self):
        self.ok([(20, 20, 40, moved(40, 20))])

    def test_tower_off(self):
        self.ok(
            [(20, 20, 40, moved(100, 100)), (20, 20, 40, moved(40, 20))],
            enable_prime_tower="0",
        )

    def test_unmeasured_tower_settings(self):
        out = self.ok(
            [(20, 20, 40, moved(100, 100)), (20, 20, 40, moved(40, 20))],
            prime_tower_width="35",
        )
        self.assertIn("prime tower not checked", out)

    def test_equal_layer_heights(self):
        self.ok([(20, 20, 10, moved(100, 100), "0.2"), (20, 20, 10, moved(140, 100))])

    def test_unequal_layer_heights(self):
        self.bad(
            "unequal layer heights",
            [(20, 20, 10, moved(100, 100), "0.12"), (20, 20, 10, moved(140, 100))],
        )

    def test_height_ranges(self):
        two = [(20, 20, 10, moved(100, 100)), (20, 20, 10, moved(140, 100))]
        self.ok(two, ranges={1: "0.2"})
        self.bad("unequal layer heights", two, ranges={1: "0.12"})

    def test_unequal_layer_heights_without_tower(self):
        self.ok(
            [(20, 20, 10, moved(100, 100), "0.12"), (20, 20, 10, moved(140, 100))],
            enable_prime_tower="0",
        )


class T(unittest.TestCase):
    def test_clean(self):
        rc, out = run()
        self.assertEqual(rc, 0, out)
        self.assertNotIn("WARNING", out)
        self.assertNotIn("ERROR", out)

    def test_flush_infill_errors(self):
        rc, out = run(flush=("1", "0"))
        self.assertEqual(rc, 1)
        self.assertIn("flush_into_infill", out)

    def test_flush_objects_errors(self):
        rc, out = run(flush=("0", "1"))
        self.assertEqual(rc, 1)
        self.assertIn("flush_into_objects", out)

    def test_sparse_solid_part_warns(self):
        rc, out = run(infill="5%")
        self.assertEqual(rc, 0)
        self.assertIn("meant solid", out)

    def test_part_override_fixes(self):
        rc, out = run(infill="5%", part_infill="100%")
        self.assertNotIn("WARNING", out)

    def test_tower_exempt(self):
        rc, out = run(infill="0%", part_name="U01 C tower")
        self.assertNotIn("WARNING", out)


if __name__ == "__main__":
    unittest.main()
