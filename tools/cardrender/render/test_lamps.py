#!/usr/bin/env python3
"""Known answers for the lamp fit, the true values and the reading of rendered pictures. No renderer, no photo."""

import unittest

import numpy as np

import lightfit
import make_scene
import reader
import truth


def camera(width=1000, height=300, distance=200.0, f=1400.0):
    """Square to the card's face."""
    return dict(
        eye=[59.5, -distance, 10.0],
        rows=[[1, 0, 0], [0, 0, -1], [0, 1, 0]],
        f=f,
        width=width,
        height=height,
    )


def picture(cam, colour_at):
    """A picture of the face whose colour at (u, z) mm is colour_at(u, z)."""
    cx, cy = cam["width"] / 2, cam["height"] / 2
    x, y = np.meshgrid(np.arange(cam["width"]) + 0.5, np.arange(cam["height"]) + 0.5)
    depth = -cam["eye"][1]
    return colour_at(59.5 + (x - cx) * depth / cam["f"], 10 - (y - cy) * depth / cam["f"])


class Lamps(unittest.TestCase):
    def test_white_is_the_exact_slab_of_the_renderer(self):
        # Cycles MULTI_GGX gives 0.868, 0.876, 0.877 at alpha 0.1; the energy-losing surface gave 0.72
        np.testing.assert_allclose(
            make_scene.white_reflectance(), [0.866, 0.875, 0.876], atol=0.001
        )

    def test_fit_with_rows_of_known_response_gives_the_lamps_light_back(self):
        lights, _ = lightfit.room((0, 0), 0.0)
        gx, gy = np.meshgrid(np.arange(-60, 61, 6.0), np.arange(-60, 61, 6.0))
        points = np.stack([gx.ravel(), gy.ravel(), np.zeros(gx.size)], 1)
        points = points[np.linalg.norm(points, axis=1) > 20]
        boxes = [[-10, 10, -3, 3, 0, 20]]
        lamps = np.full((48, 3), 0.2)
        lamps[21] = 6.0
        paper = lightfit.transfer(points, lights, boxes) @ lamps
        walls = np.array([[u, -3.01, z] for u in (-8, 8) for z in (4, 14)], float)
        unit = lightfit.upright(walls, lights, boxes, 0.0, (0, 0), 0.9)
        rows = np.repeat(unit[:, :, None], 3, 2)
        found, _ = lightfit.fit(
            points, paper, (0, 0), 0.0, boxes, (rows, unit @ lamps)
        )
        radiance = np.array([q["radiance"] for q in found])
        np.testing.assert_allclose(unit @ radiance / (unit @ lamps), 1, atol=0.03)


class Reader(unittest.TestCase):
    def test_even_card_under_uneven_light_reads_each_cell(self):
        cells, white, black = reader.layout_windows()
        values = np.linspace(0.1, 0.8, 16)

        def colour(u, z):
            out = np.full(u.shape, 0.0)
            for (u0, u1, z0, z1, _), v in zip(cells, values):
                out[(u >= u0 - 3) & (u <= u1 + 3) & (z >= z0 - 2) & (z <= z1 + 2)] = v
            for s in reader.card.layout()["strips"]:
                k = (u >= s["u0"]) & (u <= s["u1"])
                out[k] = 0.85 if s["kind"] == "white" else 0.05
            # light that falls off along the card, the same for every surface
            light = 1.2 - 0.004 * u
            return np.stack([out * light] * 3, -1)

        cam = camera()
        read = reader.readings(*reader.parts(picture(cam, colour), cam, 1))
        light_free = truth.reading(values[:, None] * [1, 1, 1], 0.05, 0.85)
        np.testing.assert_allclose(read, light_free, atol=0.01)


if __name__ == "__main__":
    unittest.main()
