"""Known answers for every effect of the chain. python3 test_camera.py"""

import json
import unittest

import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.optimize import least_squares
from scipy.special import erf

import chain
import colour
import dng
import mtf
import optics
import params as p
import sensor
import tags as tag_reader
import testscene

T = testscene.TAGS
FRAME = optics.Frame(T)


def edge_mtf(sigma, c, filtered):
    """MTF at MTF_FREQUENCY of a step through a Gaussian, the pixel box and (filtered) the green filter."""
    n, s, slant = 96, 8, np.radians(5)
    at = (np.arange(n * s) + 0.5) / s - n / 2
    d = at[:, None] * np.cos(slant) - at[None, :] * np.sin(slant)
    plane = gaussian_filter((d > 0).astype("f4"), sigma * s, mode="nearest")
    pix = plane.reshape(n, s, n, s).mean((1, 3)).astype("f4")
    if filtered:
        pix = sensor.green_filter(pix)
    at = np.arange(n) + 0.5 - n / 2
    d = at[:, None] * np.cos(slant) - at[None, :] * np.sin(slant)
    mine = np.zeros((n, n), bool)
    for dy, dx, colour_ in sensor.SITES:
        if colour_ == c:
            mine[dy::2, dx::2] = True
    mine &= np.abs(d) < mtf.H
    mine[:8] = mine[-8:] = mine[:, :8] = mine[:, -8:] = False
    return mtf.analyse(d[mine], pix[mine])["mtf"][1]


def planes(raw):
    """Codes above black per colour: R, G (both), B."""
    m = raw.astype("f4") - p.BLACK
    return [
        np.stack([m[dy::2, dx::2] for dy, dx, c in sensor.SITES if c == k])
        for k in range(3)
    ]


class Spread(unittest.TestCase):
    def test_energy_and_flat_field(self):
        point = np.zeros((90, 90), "f4")
        point[45, 45] = 1
        out = optics.spread(point, 1, 3)
        self.assertAlmostEqual(float(out.sum()), 1, places=4)
        flat = optics.spread(np.ones((60, 90), "f4"), 0, 3)
        self.assertLess(np.abs(flat - 1).max(), 1e-5)

    def test_an_edge_reads_back_the_spread(self):
        """Spread, pixel box and green filter, read by the estimator that bounds them: its sigma is the chain's."""
        for c in range(3):
            read = mtf.sigma(edge_mtf(p.SPREAD_SIGMA[c], c, c == 1), c)
            self.assertAlmostEqual(read, p.SPREAD_SIGMA[c], delta=0.01)

    def test_green_without_the_filter_on_the_signal_passes_as_much(self):
        self.assertAlmostEqual(
            edge_mtf(p.SPREAD_SIGMA_GREEN_UNFILTERED, 1, False),
            edge_mtf(p.SPREAD_SIGMA[1], 1, True),
            delta=0.003,
        )
        self.assertEqual(
            optics.spread_sigma(1, filter_signal=False), p.SPREAD_SIGMA_GREEN_UNFILTERED
        )

    def test_the_spread_is_the_bound_of_the_real_edges(self):
        with open(mtf.EDGES) as f:
            edges = json.load(f)
        self.assertEqual(mtf.bound(edges), p.SPREAD_SIGMA)
        self.assertTrue(all(p.SPREAD_SIGMA_MIN < s for s in p.SPREAD_SIGMA))


class Geometry(unittest.TestCase):
    def test_lateral_colour_at_known_radius(self):
        for r, blue, red in ((0.3, 0.14, 0.04), (0.5, 0.71, -0.08), (0.7, 0.95, -0.25)):
            x = FRAME.cx + r * FRAME.half
            for c, want in ((2, blue), (0, red), (1, 0.0)):
                got = x - FRAME.lateral(np.float64(x), np.float64(FRAME.cy), c)[0]
                self.assertAlmostEqual(float(got), want, delta=0.01)

    def test_fringe_of_an_edge_through_the_chain(self):
        r = 0.5
        edge = FRAME.cx + r * FRAME.half + 0.3
        cy = int(FRAME.cy)
        x0 = int(edge) - 48
        colour_at = lambda x, y: np.where(
            (x > edge + 0.09 * (y - cy))[..., None], np.full(3, 0.5), np.full(3, 0.05)
        )
        scene = testscene.scene(colour_at, (x0, cy - 48, 96, 96))
        raw, _ = chain.run(scene, T, noise=False)
        m = raw.astype("f8") - p.BLACK
        ys, xs = np.mgrid[cy - 20 : cy + 20, x0 + 30 : x0 + 66]
        d = xs + 0.5 - edge - 0.09 * (ys + 0.5 - cy)
        values = m[ys, xs] * FRAME.gain(xs + 0.5, ys + 0.5)
        place = []
        for k in range(3):
            mine = np.zeros(ys.shape, bool)
            for dy, dx, c in sensor.SITES:
                if c == k:
                    mine |= (ys % 2 == dy) & (xs % 2 == dx)
            model = lambda q: q[2] + q[3] * 0.5 * (
                1 + erf((d[mine] - q[0]) / q[1] / np.sqrt(2))
            )
            v = values[mine]
            place.append(
                least_squares(lambda q: model(q) - v, [0, 1.5, v.min(), np.ptp(v)]).x[0]
            )
        self.assertAlmostEqual(place[2] - place[1], 0.71, delta=0.08)
        self.assertAlmostEqual(place[0] - place[1], -0.08, delta=0.05)

    def test_distortion(self):
        x = FRAME.cx + FRAME.half
        self.assertEqual(FRAME.undistort(x, FRAME.cy, None), (x, FRAME.cy))
        self.assertAlmostEqual(
            float(FRAME.undistort(x, FRAME.cy, 0.02)[0] - x),
            0.02 * FRAME.half,
            places=6,
        )

    def test_falloff(self):
        self.assertAlmostEqual(
            float(FRAME.gain(np.float64(p.WIDTH), np.float64(0))), 3.98, delta=0.06
        )
        x = np.float64(FRAME.cx + FRAME.half)
        ratio = FRAME.falloff(x, FRAME.cy, 0) / FRAME.falloff(x, FRAME.cy, 1)
        self.assertAlmostEqual(float(ratio), np.exp(0.023), places=6)

    def test_movement_path(self):
        offsets = np.array(optics.path((2.3, 30)))
        along = offsets @ [np.cos(np.radians(30)), np.sin(np.radians(30))]
        self.assertAlmostEqual(float(along.std()), 2.3, delta=0.02)
        self.assertAlmostEqual(float(along.mean()), 0, places=6)


class Glare(unittest.TestCase):
    def test_energy(self):
        coarse = np.zeros((200, 200, 3), "f4")
        coarse[90:110, 90:110] = 1
        for setting in (48, 96, 192):
            a = p.GLARE[setting]
            out = (1 - a) * coarse + a * optics.glare_spread(coarse, setting)
            self.assertAlmostEqual(float(out.sum() / coarse.sum()), 1, places=3)
            self.assertLess(float(out[100, 100, 0]), 1)
            self.assertGreater(float(out[85, 100, 0]), 0)

    def test_on_a_flat_frame(self):
        scene = testscene.scene(
            lambda x, y: np.full(x.shape + (3,), 0.2), (1900, 1400, 128, 128)
        )
        clean = chain.mosaic(scene, T)
        for setting in p.GLARE:
            got = chain.mosaic(scene, T, glare=setting) / clean
            want = 1 + p.GLARE["veil"] if setting == "veil" else 1
            self.assertAlmostEqual(float(got.mean()), want, places=4)


class Sensor(unittest.TestCase):
    def test_noise_mean_and_variance(self):
        for iso, level in ((125, 0), (125, 200), (640, 30), (64, 1000)):
            raw = sensor.expose(
                np.full((1600, 1600), level, "f4"), iso, np.random.default_rng(1)
            )
            read = sensor.at_iso(p.NOISE_A, iso)
            b = np.array(p.NOISE_B125) * p.GAIN[125] / p.GAIN[iso]
            for c, v in enumerate(planes(raw)):
                # the last term is the rounding to whole codes
                want = read[c] + b[c] * level + (p.PRNU * level) ** 2 + 1 / 12
                self.assertAlmostEqual(
                    float(v.mean()), level, delta=0.002 * level + 0.05
                )
                self.assertAlmostEqual(float(v.var()) / want, 1, delta=0.02)

    def test_green_correlation(self):
        raw = sensor.expose(
            np.full((1600, 1600), 100, "f4"), 125, np.random.default_rng(2)
        ).astype("f4")
        raw -= raw.mean()
        corr = lambda a, b: float(
            (a * b).mean() / np.sqrt((a * a).mean() * (b * b).mean())
        )
        self.assertAlmostEqual(
            corr(raw[0::2, 1::2], raw[1::2, 0::2]), 0.21, delta=0.015
        )
        self.assertLess(abs(corr(raw[0::2, 0::2], raw[1::2, 1::2])), 0.005)

    def test_green_filter_switch(self):
        step = np.zeros((400, 400), "f4")
        step[:, 200:] = 1000
        rng = lambda: np.random.default_rng(3)
        clean = sensor.expose(step, 125, rng(), noise=False, filter_signal=False)
        np.testing.assert_array_equal(clean, step + p.BLACK)
        self.assertFalse(
            np.array_equal(sensor.expose(step, 125, rng(), noise=False), clean)
        )
        flat = np.full((1600, 1600), 100, "f4")
        a, b = (
            sensor.expose(flat, 125, rng(), filter_signal=f).astype("i4")
            for f in (True, False)
        )
        self.assertLessEqual(int(np.abs(a - b).max()), 1)

    def test_dark_read_noise_at_250_and_320(self):
        for iso in (250, 320):
            self.assertTrue(all(3.1 <= np.sqrt(a) <= 4.3 for a in p.NOISE_A[iso]))
        electrons = lambda iso: np.array(p.NOISE_A[iso]) * p.GAIN[iso] ** 2
        t = np.log(250 / 200) / np.log(320 / 200)
        np.testing.assert_allclose(
            electrons(250), (1 - t) * electrons(200) + t * electrons(320), rtol=2e-3
        )

    def test_fixed_maps_are_fixed_and_noise_is_not(self):
        flat = np.full((64, 64), 500, "f4")
        a, b = (sensor.expose(flat, 125, np.random.default_rng(s)) for s in (1, 2))
        self.assertFalse(np.array_equal(a, b))
        self.assertTrue(
            all(
                np.array_equal(x, y)
                for x, y in zip(
                    sensor.fixed_maps((64, 64)), sensor.fixed_maps((64, 64))
                )
            )
        )

    def test_clipping(self):
        raw = sensor.expose(
            np.full((200, 200), 1.2 * p.SPAN, "f4"), 125, np.random.default_rng(1)
        )
        self.assertTrue((raw == p.WHITE).all())
        dark = sensor.expose(np.zeros((200, 200), "f4"), 640, np.random.default_rng(1))
        self.assertLess(int(dark.min()), p.BLACK)

    def test_iso_outside_the_measurements(self):
        with self.assertRaises(ValueError):
            sensor.noise_terms(1000)


class Files(unittest.TestCase):
    def test_white_is_the_as_shot_neutral(self):
        cam = np.linalg.solve(colour.camera_to_srgb(T), np.ones(3))
        np.testing.assert_allclose(cam / cam[1], T["AsShotNeutral"], rtol=1e-6)

    def test_vignette_opcode_round_trip(self):
        v = tag_reader.vignette(dng._vignette_opcode(T["Vignette"]))
        self.assertEqual(v, T["Vignette"])


class RenderNoise(unittest.TestCase):
    def test_with_the_render_noise_the_total_is_the_sensors(self):
        """A flat grey with white render noise of 0.9 of the sensor's variance, through spread and sensor."""
        level, ratio, iso, s = 300.0, 0.9, 125, 3
        b, read = sensor.noise_terms(iso)
        light = level / p.SPAN
        to_cam = np.linalg.inv(colour.camera_to_srgb(T))
        grey = np.linalg.solve(to_cam, [light] * 3)
        flat = lambda x, y: np.broadcast_to(grey, (*x.shape, 3))
        scene = testscene.scene(flat, (1800, 1350, 432, 336), s=s)
        rng = np.random.default_rng(3)
        fine = scene["fine"] @ to_cam.T.astype("f4")
        for c in range(3):  # variance per sensor px: the mean of its s * s samples
            var = ratio * (b[c] * level + read[c] ** 2)
            fine[..., c] += rng.normal(0, s * np.sqrt(var) / p.SPAN, fine.shape[:2])
        scene["fine"] = fine @ np.linalg.inv(to_cam).T.astype("f4")
        box = (slice(1380, 1656), slice(1830, 2202))  # inside the region, by the centre
        noisy = chain.mosaic(scene, T)
        clean = chain.mosaic(testscene.scene(flat, (1800, 1350, 432, 336), s=s), T)[box]
        half = np.full((*noisy.shape, 3), ratio, "f4")
        for rendered in ((half, p.SPREAD_SIGMA), None):
            raw = sensor.expose(
                noisy, iso, np.random.default_rng(4), True, False, rendered
            )
            noise = raw[box].astype(float) - p.BLACK - clean
            for dy, dx, c in sensor.SITES:
                if c == 1:  # here the green filter acts on the added noise only
                    continue
                v = noise[dy::2, dx::2]
                v = v - v.mean()
                want = b[c] * clean[dy::2, dx::2].mean() + read[c] ** 2 + p.OFFSET**2
                if rendered:
                    self.assertAlmostEqual(v.var() / want, 1, delta=0.05)
                    lag = (v[:, 1:] * v[:, :-1]).mean() / v.var()
                    self.assertLess(abs(lag), 0.03)
                else:  # the sensor's whole noise on top of the render's is too much
                    self.assertGreater(v.var() / want, 1.015)


if __name__ == "__main__":
    unittest.main()
