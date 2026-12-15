"""Checks pieces.json against the intake file. Run: python3 -m unittest data/benchmark/production/test_pieces.py"""

import json
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
CARD = os.path.join(ROOT, "project/test-prints/card-2026-12-13")


def load(p):
    return json.load(open(p, encoding="utf-8"))


class PiecesDetection(unittest.TestCase):
    def setUp(self):
        pieces = load(os.path.join(HERE, "pieces.json"))["pieces"]
        piece = next(p for p in pieces if p["pieceId"] == "card-2026-12-13")
        self.piece = piece
        self.cells = len(load(os.path.join(CARD, "layout.json"))["cells"])
        self.intake = {
            i["photo"]: i
            for i in load(os.path.join(CARD, "intake/intake-dll.json"))["intake"]
        }

    def test_readable_cells_never_exceed_the_cell_count(self):
        for ph in self.piece["photos"]:
            n = ph["detection"]["readableCells"]
            if n is not None:
                self.assertLessEqual(n, self.cells, ph["name"])

    def test_apc_0056_is_14_of_16(self):
        ph = next(p for p in self.piece["photos"] if p["name"] == "APC_0056.dng")
        self.assertEqual(self.cells, 16)
        self.assertEqual(ph["detection"]["readableCells"], 14)

    def test_readable_cells_match_the_intake_unreadable_list(self):
        for ph in self.piece["photos"]:
            it = self.intake[ph["name"]]
            if ph["detection"]["status"] == "accepted":
                self.assertEqual(
                    ph["detection"]["readableCells"],
                    self.cells - len({u[0] for u in it["unreadable"]}),
                )

    def test_refusal_reason_is_the_intake_reasons(self):
        for ph in self.piece["photos"]:
            it = self.intake[ph["name"]]
            if ph["detection"]["status"] == "refused":
                self.assertEqual(ph["detection"]["reason"], "; ".join(it["reasons"]))

    def test_materials_are_the_ones_the_owner_confirmed(self):
        mats = self.piece["materials"]
        self.assertEqual(len(mats), 6)
        self.assertEqual(mats[0]["materialId"], "Snapmaker CMYK PLA Cyan")
        self.assertEqual(mats[3]["materialId"], "Overture opaque black PLA")
        self.assertEqual(mats[4]["materialId"], "Bambu PLA Jade White")
        self.assertTrue(mats[5]["empty"])
        self.assertNotIn(
            "materialId", mats[5]
        )  # a null would have to be listed in `missing`
        self.assertTrue(all(x.get("lot") is None for x in mats))
        self.assertIn(
            "not recorded by owner",
            [
                x["reason"]
                for x in self.piece["missing"]
                if x["path"] == "materials[*].lot"
            ],
        )

    def test_regenerated_file_is_current(self):
        r = subprocess.run(
            [sys.executable, os.path.join(HERE, "build_pieces.py"), "--check"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
