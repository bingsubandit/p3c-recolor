"""sensor.py on a synthetic edge: the blur put in is the blur measured. python -m pytest, or python test_sensor.py"""

import numpy as np
from scipy.ndimage import gaussian_filter

import sensor

TAGS = dict(noise=[1.6e-4, 1e-6], cfa=[2, 1, 1, 0])
MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 1]


def test_blur_of_a_known_edge_is_recovered():
    y, x = np.mgrid[0:160, 0:160] / 4 + 0.125
    fine = np.repeat(np.where(x + 0.15 * y > 23, 0.8, 0.05)[..., None], 3, 2)
    photo = sensor.sense(
        gaussian_filter(fine, (4.0, 4.0, 0)), 4, 0.0, TAGS, MATRIX, 1.0
    )
    edges = [(23 - 0.15 * 8, 8, 23 - 0.15 * 32, 32)]
    sigma, _ = sensor.blur_of(photo, fine, 4, edges, TAGS, MATRIX, 1.0)
    assert abs(sigma - 1.0) < 0.1


def test_a_flat_patch_keeps_its_level_and_gets_the_profile_noise():
    fine = np.full((400, 400, 3), 0.2)
    out = sensor.sense(fine, 4, 0.5, TAGS, MATRIX, 2.0, np.random.default_rng(1))
    assert np.allclose(out.mean((0, 1)), 0.2, atol=0.001)
    var = TAGS["noise"][0] * 2 * 0.2 + TAGS["noise"][1] * 4
    assert abs(out[..., 0].var() / var - 1) < 0.05
    assert abs(out[..., 1].var() / (var / 2) - 1) < 0.05


if __name__ == "__main__":
    test_blur_of_a_known_edge_is_recovered()
    test_a_flat_patch_keeps_its_level_and_gets_the_profile_noise()
    print("ok")
