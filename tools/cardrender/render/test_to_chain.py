"""python3 test_to_chain.py: a turned picture lands on the sensor's pixels as the app's applyOrientation shows them."""

import json
import os
import tempfile

import numpy as np

import to_chain
import colour  # noqa: E402
import params as p  # noqa: E402
import sensor  # noqa: E402
import testscene  # noqa: E402

# orientation -> where the sensor's pixel (x, y) is shown (app/src/lib/calibration/raw/orient.ts)
SHOWN = {
    1: lambda x, y, w, h: (x, y),
    3: lambda x, y, w, h: (w - 1 - x, h - 1 - y),
    6: lambda x, y, w, h: (h - 1 - y, x),
    8: lambda x, y, w, h: (y, w - 1 - x),
}


def check(orientation):
    width, height, scale = 40, 30, 4  # the sensor, and render px per decoded px
    sensor = np.arange(width * height, dtype="f4").reshape(height, width)
    swap = orientation in (6, 8)
    shown = np.zeros((width, height) if swap else (height, width), "f4")
    for y in range(height):
        for x in range(width):
            sx, sy = SHOWN[orientation](x, y, width, height)
            shown[sy, sx] = sensor[y, x]
    # a region of the shown picture in decoded px, rendered without any light model: the sensor's numbers
    x0, y0, w, h = 3, 2, 6, 4
    part = shown[2 * y0 : 2 * (y0 + h), 2 * x0 : 2 * (x0 + w)]
    fine = np.repeat(np.repeat(part, scale // 2, 0), scale // 2, 1)
    with tempfile.TemporaryDirectory() as tmp:
        facts = dict(
            camera=dict(width=shown.shape[1] // 2, height=shown.shape[0] // 2),
            scale=scale,
            region_decoded=[x0, y0, w, h],
        )
        with open(os.path.join(tmp, "facts.json"), "w") as f:
            json.dump(facts, f)
        np.save(os.path.join(tmp, "linear.npy"), np.dstack([fine] * 3))
        np.save(os.path.join(tmp, "frame.npy"), np.dstack([shown] * 3))
        tags = dict(Orientation=orientation)
        scene = to_chain.convert([tmp], tags, os.path.join(tmp, "out"))
        assert (scene["width"], scene["height"]) == (width, height)
        r, s = scene["region"], scene["samples_per_px"]
        region = np.load(os.path.join(tmp, "out", "region.npy"))
        want = sensor[r["y0"] : r["y0"] + r["h"], r["x0"] : r["x0"] + r["w"]]
        assert np.array_equal(region[::s, ::s, 0], want), orientation
        assert np.array_equal(
            np.load(os.path.join(tmp, "out", "frame.npy"))[..., 0], sensor
        ), orientation


def check_noise():
    """A flat render with known white noise: half of the samples against all of them gives its variance back."""
    tags, rng = dict(testscene.TAGS, ISO=125), np.random.default_rng(1)
    level, noise = 0.1, 0.004
    part = lambda: level + rng.normal(0, noise * 2**0.5, (1200, 1200, 3))
    a, b = part(), part()
    got = to_chain.noise_ratio((a + b) / 2, a, 64, 32, tags).mean((0, 1))
    to_codes = np.linalg.inv(colour.camera_to_srgb(tags)) * p.SPAN
    var = (to_codes**2).sum(1) * noise**2 / 16  # 4 x 4 samples per sensor px
    gain, read = sensor.noise_terms(125)
    want = var / (gain * to_codes.sum(1) * level + read**2)
    assert np.allclose(got, want, rtol=0.05), (got, want)


def check_parts():
    with tempfile.TemporaryDirectory() as tmp:
        dirs = []
        for k in range(4):
            dirs.append(os.path.join(tmp, str(k)))
            os.mkdir(dirs[k])
            with open(os.path.join(dirs[k], "facts.json"), "w") as f:
                facts = dict(alpha=0.2, camera={}, region_decoded=[], seeds=[k])
                json.dump(dict(facts, samples_per_pixel=16), f)
            np.save(os.path.join(dirs[k], "linear.npy"), np.full((4, 4, 3), k, "f4"))
            np.save(os.path.join(dirs[k], "frame.npy"), np.full((4, 4, 3), k, "f4"))
        facts, fine, _, half, half_samples = to_chain.load(dirs)
        assert (facts["samples_per_pixel"], half_samples) == (64, 32)
        assert np.allclose(fine, 1.5) and np.allclose(half, 0.5)


for o in SHOWN:
    check(o)
check_parts()
check_noise()
print("ok")
