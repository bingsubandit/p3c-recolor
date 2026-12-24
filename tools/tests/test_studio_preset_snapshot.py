"""Tests for tools/studio_preset_snapshot.py. Run: python3 -m unittest tools/tests/test_studio_preset_snapshot.py"""

import importlib.util
import json
import os
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "snap",
    os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "studio_preset_snapshot.py"
    ),
)
snap = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snap)

IDX = {
    "root": {"name": "root", "a": ["1"], "b": ["1"], "c": ["1"]},
    "tmpl": {"name": "tmpl", "b": ["2"], "c": ["nil", "nil"], "d": ["2", "2"]},
    "leaf": {
        "name": "leaf",
        "inherits": "root",
        "include": ["tmpl"],
        "from": "system",
        "c": ["3", "3"],
        "e": ["nil"],
    },
}


class Flatten(unittest.TestCase):
    def test_parent_then_include_then_own_keys(self):
        f = snap.flatten(IDX, "leaf")
        self.assertEqual(f["a"], ["1"])  # from the parent
        self.assertEqual(f["b"], ["2"])  # the include overrides the parent
        self.assertEqual(
            f["c"], ["3", "3"]
        )  # the preset's own key wins over the include's nil
        self.assertEqual(f["d"], ["2", "2"])

    def test_nil_values_and_identity_keys_are_dropped(self):
        f = snap.flatten(IDX, "leaf")
        self.assertNotIn("e", f)
        for k in ("name", "inherits", "include", "from"):
            self.assertNotIn(k, f)

    def test_the_shipped_snapshot_names_its_preset_and_version(self):
        p = os.path.join(
            os.path.dirname(os.path.abspath(__file__)),
            "..",
            "..",
            "project/test-prints/s3c-job1/petg-translucent-p3c-preset.json",
        )
        d = json.load(open(p))
        self.assertEqual(d["preset"], "Bambu PETG Translucent @BBL P3C")
        self.assertEqual(d["bundleVersion"], "02.09.00.89")
        self.assertEqual(d["settings"]["filament_type"], ["PETG"])


if __name__ == "__main__":
    unittest.main()
