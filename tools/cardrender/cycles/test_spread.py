#!/usr/bin/env python3
"""The noise-corrected spread on made-up photos whose spread is known."""

import unittest

import numpy as np

import photos


def made_up(noise, heavy, uneven=False, sets=400, cells=16, spread=0.02, seed=0):
    """(true, one, two): sets of 5 photos of `cells` linear readings, moved from photo to photo by `spread` (relative),
    and two independent noisy copies whose mean has `noise` times that standard deviation; `heavy` noise comes from
    Student's t with 3 degrees of freedom; `uneven` gives every cell its own spread and every photo its own noise."""
    rng = np.random.default_rng(seed)
    base = rng.uniform(0.05, 0.7, (cells, 3))
    of_cell = np.exp(rng.normal(0, 0.7, (cells, 1))) if uneven else 1.0
    of_photo = np.exp(rng.normal(0, 1.0, (sets, 5, 1, 1))) if uneven else 1.0
    true = base * (1 + spread * of_cell * rng.standard_normal((sets, 5, cells, 3)))

    def copy():
        if heavy:
            e = rng.standard_t(3, true.shape) / np.sqrt(3)
        else:
            e = rng.standard_normal(true.shape)
        return true + base * spread * noise * np.sqrt(2) * of_photo * e

    return true, copy(), copy()


class Spread(unittest.TestCase):
    def measure(self, noise, heavy, uneven=False):
        true, one, two = made_up(noise, heavy, uneven)
        want = np.median([photos.moved_in_a_set(s) for s in true])
        raw = np.median([photos.moved_in_a_set((a + b) / 2) for a, b in zip(one, two)])
        got = photos.spread_of(
            np.array([photos.moved_in_a_set(a, b) for a, b in zip(one, two)])
        )
        return want, raw, got

    def test_no_noise_gives_the_plain_statistic(self):
        want, _, got = self.measure(0.0, False)
        self.assertAlmostEqual(got / want, 1, delta=0.03)

    def test_the_corrected_figure_is_close_and_the_plain_one_is_above(self):
        # the corrected figure's error, as measured on these made-up photos: noise (as a share of the spread) and band
        for noise, band in ((0.3, 0.05), (0.5, 0.08), (1.0, 0.15), (2.0, 0.2)):
            for heavy in (False, True):
                for uneven in (False, True):
                    want, raw, got = self.measure(noise, heavy, uneven)
                    case = (noise, heavy, uneven, want, raw, got)
                    self.assertAlmostEqual(got / want, 1, delta=band, msg=case)
                    self.assertGreater(raw, want, msg=case)


if __name__ == "__main__":
    for noise in (0.3, 0.5, 1.0, 2.0):
        for heavy in (False, True):
            for uneven in (False, True):
                want, raw, got = Spread().measure(noise, heavy, uneven)
                print(
                    f"noise {noise} heavy {heavy} uneven {uneven}: corrected {got / want:.2f}, plain {raw / want:.2f} of the true"
                )
    unittest.main()
