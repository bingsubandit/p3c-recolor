"""Tests for tools/json_equal.py. Run: python3 -m unittest tools/tests/test_json_equal.py"""

import os
import subprocess
import sys
import tempfile
import unittest

TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "json_equal.py")


def run(a, b):
    with tempfile.TemporaryDirectory() as d:
        paths = []
        for i, text in enumerate((a, b)):
            p = os.path.join(d, f"{i}.json")
            with open(p, "w") as f:
                f.write(text)
            paths.append(p)
        r = subprocess.run(
            [sys.executable, TOOL, *paths], capture_output=True, text=True
        )
        return r.returncode, r.stdout.strip()


class JsonEqual(unittest.TestCase):
    def test_reindented_and_reordered_is_equal(self):
        self.assertEqual(
            run('{"a":[1,2],"b":0.5}', '{\n  "b": 0.5,\n  "a": [1, 2]\n}'), (0, "True")
        )

    def test_different_value(self):
        self.assertEqual(run('{"a":1}', '{"a":2}'), (1, "False"))

    def test_bad_json(self):
        self.assertEqual(run("{", "{}")[0], 2)


if __name__ == "__main__":
    unittest.main()
