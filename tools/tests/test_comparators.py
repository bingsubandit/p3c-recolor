"""Tests for tools/bench/comparators.py. Run: python3 -m unittest tools/tests/test_comparators.py"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TOOL = os.path.join(ROOT, "tools", "bench", "comparators.py")
sys.path.insert(0, os.path.join(ROOT, "tools", "bench"))
import prusa as PR  # noqa: E402
from bmm import blend_color_multi  # noqa: E402
from colorlib import lab_of_hex  # noqa: E402

HEXES = ["#0086d6", "#ec008c", "#f4ee2a", "#000000", "#ffffff"]


def run(*args):
    return subprocess.run(
        [sys.executable, TOOL, *args], capture_output=True, text=True, check=True
    )


class ComparatorsTest(unittest.TestCase):
    def test_refit_is_reproducible_from_the_fitting_set_alone(self):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "refit.json")
            run("fit", "--out", out)
            new = json.load(open(out))
        old = json.load(
            open(
                os.path.join(
                    ROOT,
                    "data/benchmark/production/comparators/prusa-refit-fitting-set.json",
                )
            )
        )
        self.assertEqual(new, old)
        self.assertEqual(old["fittingSet"], "data/benchmark/prusa/fitting-set.jsonl")

    def test_predict_matches_the_bench_formulas(self):
        recipes = [
            {"c": [1], "r": [1]},
            {"c": [2, 3], "r": [0.6, 0.4]},
            {"c": [1, 3, 4], "r": [0.5, 0.35, 0.15]},
        ]
        with tempfile.TemporaryDirectory() as d:
            job, out = os.path.join(d, "job.json"), os.path.join(d, "out.json")
            json.dump({"hexes": HEXES, "recipes": recipes}, open(job, "w"))
            run("predict", job, out)
            res = json.load(open(out))
        for i, rec in enumerate(recipes):
            parts = [(HEXES[c - 1], q) for c, q in zip(rec["c"], rec["r"])]
            hx = blend_color_multi(
                [h for h, _ in parts], [round(q * 100) for _, q in parts]
            )
            self.assertEqual(res["methods"]["bambu"][i], list(lab_of_hex(hx)))
            self.assertEqual(res["methods"]["prusa"][i], list(PR.predict(parts)))
        # a single filament is its own colour for every method
        for m in ("bambu", "prusa", "prusa_refit"):
            self.assertEqual(res["methods"][m][0], list(lab_of_hex(HEXES[0])))


if __name__ == "__main__":
    unittest.main()
