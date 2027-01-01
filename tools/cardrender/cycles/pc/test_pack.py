#!/usr/bin/env python3
"""The parts stay under their size and give back the picture byte for byte."""

import os
import tempfile
import unittest
import zipfile

import pack


class Pack(unittest.TestCase):
    def test_parts_join_to_the_picture_and_the_report_holds_the_texts(self):
        with tempfile.TemporaryDirectory() as root:
            results = os.path.join(root, "results")
            os.makedirs(os.path.join(results, "line"))
            picture = os.urandom(2500)
            with open(os.path.join(results, "line", "groups.npz"), "wb") as f:
                f.write(picture)
            with open(os.path.join(results, "line", "facts.json"), "w") as f:
                f.write("{}")
            names = pack.scene(root, results, "line", size=1000)
            self.assertEqual(len(names), 3)
            self.assertEqual(pack.scene(root, results, "line", size=1000), [])
            for name in names:
                with zipfile.ZipFile(os.path.join(root, name)) as z:
                    self.assertLessEqual(sum(i.file_size for i in z.infolist()), 1000)
            pack.report(root, results)
            out = os.path.join(root, "out")
            pack.join(root, out)
            with open(os.path.join(out, "line", "groups.npz"), "rb") as f:
                self.assertEqual(f.read(), picture)
            self.assertEqual(
                sorted(os.listdir(os.path.join(out, "line"))),
                ["facts.json", "groups.npz"],
            )


if __name__ == "__main__":
    unittest.main()
