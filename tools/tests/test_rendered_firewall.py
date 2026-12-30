"""Made-up photos (tools/cardrender/detect) never reach a measurement ledger, a target or a fit input: every file they
write says source: rendered, and no data file the models read may hold that."""

import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
# the measurement ledger, the benchmarks and their targets, the recipes, and the fit inputs among tests and the app
GUARDED = ("data", "app/tests/fixtures", "app/src")


def rendered(value):
    """Whether a row anywhere in parsed JSON came from the renderer."""
    if isinstance(value, dict):
        return value.get("source") == "rendered" or any(map(rendered, value.values()))
    if isinstance(value, list):
        return any(map(rendered, value))
    return isinstance(value, str) and ".detect-only" in value


class Firewall(unittest.TestCase):
    def test_a_rendered_row_is_seen(self):
        self.assertTrue(rendered({"swatches": [{"L": 3, "source": "rendered"}]}))
        self.assertTrue(rendered(["a/front-00.detect-only.dng"]))
        self.assertFalse(rendered({"source": "photo", "rows": [1, "rendered"]}))

    def test_no_data_file_holds_one(self):
        paths = [p for folder in GUARDED for p in (ROOT / folder).rglob("*.json")]
        self.assertIn(ROOT / "data/measurements/measurements.json", paths)
        for path in paths:
            with self.subTest(path=str(path.relative_to(ROOT))):
                self.assertFalse(rendered(json.loads(path.read_text("utf-8"))))


if __name__ == "__main__":
    unittest.main()
