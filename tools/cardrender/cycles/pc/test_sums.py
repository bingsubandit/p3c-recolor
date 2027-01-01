#!/usr/bin/env python3
"""A sum that was stopped and gone on with equals an unbroken one, and no seed is used twice."""

import os
import subprocess
import sys
import tempfile
import unittest

import numpy as np

import sums

FACTS = dict(scene="t", batch=4)


def render(seed, samples):
    return dict(a=np.random.default_rng(seed).random((5, 7), "f4"))


class Sums(unittest.TestCase):
    def test_resume_equals_unbroken(self):
        with tempfile.TemporaryDirectory() as tmp:
            whole, parts = os.path.join(tmp, "w.npz"), os.path.join(tmp, "p.npz")
            a, seeds = sums.run(whole, FACTS, render, 24, 100)
            sums.run(parts, FACTS, render, 8, 100)
            b, again = sums.run(parts, FACTS, render, 24, 100)
            np.testing.assert_array_equal(a["a"], b["a"])
            self.assertEqual(seeds, again)
            self.assertEqual(len(set(seeds)), 6)

    def test_death_in_the_middle_of_a_write(self):
        with tempfile.TemporaryDirectory() as tmp:
            whole, broken = os.path.join(tmp, "w.npz"), os.path.join(tmp, "b.npz")
            a, _ = sums.run(whole, FACTS, render, 24, 100)
            code = "import sums, test_sums as t, sys; sums.run(sys.argv[1], t.FACTS, t.render, 24, 100)"
            done = subprocess.run(
                [sys.executable, "-c", code, broken],
                cwd=os.path.dirname(os.path.abspath(__file__)),
                env=dict(os.environ, **{sums.DIE: "3"}),
            )
            self.assertEqual(done.returncode, 9)
            self.assertEqual(len(sums.load(broken, FACTS)[1]), 2)
            b, seeds = sums.run(broken, FACTS, render, 24, 100)
            np.testing.assert_array_equal(a["a"], b["a"])
            self.assertEqual(len(set(seeds)), 6)

    def test_a_stop_stores_what_was_rendered(self):
        with tempfile.TemporaryDirectory() as tmp:
            whole, path = os.path.join(tmp, "w.npz"), os.path.join(tmp, "s.npz")
            a, _ = sums.run(whole, FACTS, render, 24, 100)
            done = []
            sums.run(
                path,
                FACTS,
                render,
                24,
                100,
                lambda s, n: done.append(n),
                every=3600,
                stop=lambda: len(done) > 0 and done[-1] >= 4,
            )
            self.assertEqual(len(sums.load(path, FACTS)[1]), 1)
            b, seeds = sums.run(path, FACTS, render, 24, 100, every=3600)
            np.testing.assert_array_equal(a["a"], b["a"])
            self.assertEqual(len(set(seeds)), 6)

    def test_other_settings_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "s.npz")
            sums.run(path, FACTS, render, 4, 100)
            with self.assertRaises(RuntimeError):
                sums.run(path, dict(FACTS, batch=8), render, 16, 100)


if __name__ == "__main__":
    unittest.main()
