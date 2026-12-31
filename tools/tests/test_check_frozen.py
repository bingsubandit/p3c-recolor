"""Tests for tools/check_frozen.py, on throwaway repositories."""

import importlib.util
import json
import os
import shutil
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "cf", os.path.join(HERE, "..", "check_frozen.py")
)
cf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cf)

LEDGER = {"read": [{"version": 1, "reason": "first", "output": [1.5]}]}
DESIGNS = {"card-a": {"cellW": 10}}


class Frozen(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)
        self.git("init", "-q")
        self.write(cf.STAGES, json.dumps(LEDGER))
        self.write(cf.DESIGNS, json.dumps(DESIGNS))
        self.commit("first")

    def git(self, *args):
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        subprocess.run(
            [
                "git",
                "-C",
                self.root,
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                *args,
            ],
            check=True,
            capture_output=True,
            env=env,
        )

    def write(self, path, text):
        full = os.path.join(self.root, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(text if isinstance(text, bytes) else text.encode())

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-qm", message)

    def test_adding_is_allowed(self):
        more = {"read": [*LEDGER["read"], {"version": 2, "output": [2]}], "fit": []}
        self.write(cf.STAGES, json.dumps(more, indent=2))
        self.write(cf.DESIGNS, json.dumps({**DESIGNS, "card-b": {"cellW": 12}}))
        self.commit("more")
        self.assertEqual(cf.problems(self.root), [])

    def test_a_changed_or_removed_ledger_entry_fails(self):
        self.write(cf.STAGES, json.dumps({"read": []}))
        self.write(cf.DESIGNS, json.dumps({"card-a": {"cellW": 11}}))
        self.commit("edit")
        self.assertEqual(
            cf.problems(self.root),
            [
                f"{cf.STAGES}: read version 1 is gone",
                f"{cf.DESIGNS}: design card-a changed",
            ],
        )

    def test_a_merge_is_followed(self):
        self.git("checkout", "-qb", "side")
        side = {"read": LEDGER["read"], "fit": [{"version": 1, "output": [1]}]}
        self.write(cf.STAGES, json.dumps(side))
        self.commit("side")
        self.git("checkout", "-q", "-")
        self.write("other", "x")
        self.commit("main")
        self.git("merge", "-q", "--no-ff", "-m", "merge", "side")
        self.write(cf.STAGES, json.dumps(LEDGER))
        self.assertEqual(
            cf.problems(self.root), [f"{cf.STAGES}: fit version 1 is gone"]
        )

    def test_a_shallow_clone_is_refused(self):
        self.write("other", "x")
        self.commit("second")
        shallow = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, shallow)
        self.git("clone", "-q", "--depth=1", f"file://{self.root}", shallow)
        self.assertIn("shallow", cf.problems(shallow)[0])


if __name__ == "__main__":
    unittest.main()
