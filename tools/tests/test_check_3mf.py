"""Fixture tests for the calibration/test-print rules of tools/check_3mf.py.  Run: python3 -m unittest tools/tests/test_check_3mf.py"""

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
