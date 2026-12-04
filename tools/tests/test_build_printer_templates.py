"""Tests for tools/build_printer_templates.py (classification of CLI output keys; no Studio needed).
Run: python3 -m unittest tools/tests/test_build_printer_templates.py"""

import importlib.util
import json
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "bpt", os.path.join(HERE, "..", "build_printer_templates.py")
)
bpt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bpt)
TEMPLATES = os.path.join(HERE, "..", "..", "app", "src", "assets", "templates")


class Classify(unittest.TestCase):
    base = {
        "printable_area": ["0x0", "256x0"],
        "wall_loops": "3",
        "layer_height": "0.2",
        "nozzle_temperature": ["220"] * 58,
        "foo": "1",
    }

    def pick(self, got, preset):
        return bpt.classify_and_pick(self.base, got, set(preset))

    def test_preset_keys_are_taken(self):
        keys, problems = self.pick(
            {**self.base, "printable_area": ["0x0", "180x0"]}, ["printable_area"]
        )
        self.assertEqual(keys, {"printable_area": ["0x0", "180x0"]})
        self.assertEqual(problems, [])

    def test_user_and_pinned_keys_stay_the_p3c(self):
        keys, _ = self.pick(
            {**self.base, "wall_loops": "2", "layer_height": "0.3"},
            ["wall_loops", "layer_height"],
        )
        self.assertEqual(keys, {})

    def test_per_slot_blocks_stay_the_p3c(self):
        keys, problems = self.pick(
            {**self.base, "nozzle_temperature": ["200"] * 59}, ["nozzle_temperature"]
        )
        self.assertEqual((keys, problems), ({}, []))

    def test_unclassified_difference_is_reported(self):
        _, problems = self.pick({**self.base, "foo": "2"}, [])
        self.assertEqual(problems, ["foo"])

    def test_extra_keys_follow_the_printer(self):
        keys, _ = self.pick({**self.base, "flush_multiplier": ["1", "1"]}, [])
        self.assertEqual(keys, {"flush_multiplier": ["1", "1"]})


class Generated(unittest.TestCase):
    def test_p3c_override_is_empty_and_all_models_have_a_pinned_template(self):
        cat = json.load(
            open(
                os.path.join(
                    HERE, "..", "..", "app", "src", "lib", "printers", "catalogue.json"
                )
            )
        )
        for m in cat["models"]:
            t = json.load(open(os.path.join(TEMPLATES, m["id"], "template.json")))
            self.assertEqual(t["meta"]["studioCommit"], cat["source"]["commit"])
            if m["id"] == "bambu-p3c":
                self.assertEqual(t["keys"], {})


if __name__ == "__main__":
    unittest.main()
