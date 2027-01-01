#!/usr/bin/env python3
"""The check expects 5.3's fault of a graphics card and none of the processor. Made-up values, no renderer."""

import json
import os
import unittest

import run

with open(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "expected.json")
) as f:
    EXPECTED = json.load(f)
EXACT = EXPECTED["slab-white"]["all"]["value"]


def passes(kind, value):
    values = [[value * (1 + 1e-4 * (k % 2))] for k in range(run.SEEDS)]
    (row,) = run.verdicts(kind, run.FAULT_SCENE, ["all"], values, EXPECTED)
    return row["ok"]


class Check(unittest.TestCase):
    def test_a_graphics_card_must_show_the_fault(self):
        for kind in ("HIP", "OPTIX", "CUDA"):
            self.assertTrue(passes(kind, EXACT * (1 - 0.0041)), kind)
            self.assertFalse(passes(kind, EXACT), kind)
            self.assertFalse(passes(kind, EXACT * (1 - 0.008)), kind)

    def test_the_processor_must_not(self):
        self.assertTrue(passes("CPU", EXACT))
        self.assertFalse(passes("CPU", EXACT * (1 - 0.0041)))

    def test_the_fault_scene_is_second(self):
        self.assertEqual(list(EXPECTED)[:2], ["slab-white", run.FAULT_SCENE])


if __name__ == "__main__":
    unittest.main()
