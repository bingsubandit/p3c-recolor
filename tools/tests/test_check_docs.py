"""Tests for tools/check_docs.py. Run: python3 -m unittest tools/tests/test_check_docs.py"""

import importlib.util
import os
import tempfile
import unittest
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "cd", os.path.join(HERE, "..", "check_docs.py")
)
cd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cd)

FIELDS = "".join(f"## {f}\n\nx\n\n" for f in cd.REQUIRED_FIELDS)


def make(files):
    d = tempfile.TemporaryDirectory()
    root = Path(d.name)
    base = {
        "AGENTS.md": "# A\n<!-- sudsy:start -->\n<!-- sudsy:end -->\n",
        "README.md": "# R\n",
        "CLAUDE.md": "@AGENTS.md\n",
        "project/handoff.md": "# H\n" + FIELDS,
    }
    base.update(files)
    for name, text in base.items():
        p = root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
    return d, root


class CheckDocs(unittest.TestCase):
    def run_on(self, files):
        d, root = make(files)
        with d:
            return cd.main(["x", str(root)])

    def test_clean(self):
        self.assertEqual(self.run_on({}), 0)

    def test_broken_link(self):
        self.assertEqual(self.run_on({"README.md": "[x](missing.md)\n"}), 1)

    def test_good_link_fragment_and_code_ignored(self):
        files = {
            "README.md": "[x](AGENTS.md#a) [y](https://e.org/z) `[c](nope.md)`\n```\n[c](nope.md)\n```\n"
        }
        self.assertEqual(self.run_on(files), 0)

    def test_missing_handoff_field(self):
        self.assertEqual(self.run_on({"project/handoff.md": "# H\n## Commit\n"}), 1)

    def test_machine_path_and_session_url(self):
        self.assertEqual(self.run_on({"README.md": "see /home/user/x\n"}), 1)
        self.assertEqual(
            self.run_on({"README.md": "https://claude.ai/code/session_01\n"}), 1
        )

    def test_sudsy_block_and_wrapper(self):
        self.assertEqual(self.run_on({"AGENTS.md": "# A\n"}), 1)
        self.assertEqual(self.run_on({"CLAUDE.md": "rules here\n"}), 1)

    def test_dated_handoff_needs_successor(self):
        self.assertEqual(self.run_on({"project/handoff-2026-12-01.md": "# Old\n"}), 1)
        self.assertEqual(
            self.run_on(
                {
                    "project/handoff-2026-12-01.md": "> Superseded: [handoff](handoff.md)\n"
                }
            ),
            0,
        )


if __name__ == "__main__":
    unittest.main()
