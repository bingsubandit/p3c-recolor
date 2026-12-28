#!/usr/bin/env python3
"""The render's own noise against the sensor's, per sensor pixel (CYCLES.md, "Noise budget").

python noise.py SCENE.json TAGS.json X Y W H OUT.json [--seeds 32] [--spp 64] [--threads 2]
X Y W H: a part of the scene's crop in decoded pixels. Renders it with independent seeds, converts to the camera's
codes per sensor pixel and prints: the variance ratio render / sensor at this many samples (so spp * ratio samples
reach the sensor's own), the shape of the residuals, specks, and the correlation of neighbours."""

import argparse
import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../camera"))
sys.path.insert(0, HERE)

import colour  # noqa: E402
import params as p  # noqa: E402
import sensor  # noqa: E402

SCALE = 8  # render pixels per decoded pixel, so 4 per sensor pixel


def per_sensor_pixel(image, tags):
    """A render (linear sRGB, 4 x 4 pixels to a sensor pixel) as codes above black of the three camera channels."""
    codes = image @ np.linalg.inv(colour.camera_to_srgb(tags)).T * p.SPAN
    h, w = codes.shape[0] // 4, codes.shape[1] // 4
    return codes[: 4 * h, : 4 * w].reshape(h, 4, w, 4, 3).mean((1, 3))


def sensor_variance(mean, iso):
    """Codes^2 of one raw sample of each channel at these levels (params.py; before the green filter)."""
    b, read = sensor.noise_terms(iso)
    return b * np.maximum(mean, 0) + read**2 + p.OFFSET**2


def statistics(renders, iso, spp):
    """renders: (seeds, rows, columns, 3) in codes."""
    k = len(renders)
    mean = renders.mean(0)
    residual = renders - mean
    var = (residual**2).sum(0) / (k - 1)
    ratio = var / sensor_variance(mean, iso)
    out = dict(spp=spp, seeds=k, channels={})
    for c, name in enumerate("RGB"):
        r, m = residual[..., c] * np.sqrt(k / (k - 1)), mean[..., c]
        z = r / np.sqrt(np.maximum(var[..., c], 1e-12))
        lag = [
            float((a * b).sum() / np.sqrt((a**2).sum() * (b**2).sum()))
            for a, b in ((r[:, :, 1:], r[:, :, :-1]), (r[:, 1:], r[:, :-1]))
        ]
        specks = np.abs(r) / np.sqrt(sensor_variance(mean, iso)[..., c])
        out["channels"][name] = dict(
            level_codes=np.quantile(m, [0.05, 0.5, 0.95]).round(1).tolist(),
            ratio_at_this_spp=np.quantile(ratio[..., c], [0.5, 0.95, 0.99])
            .round(4)
            .tolist(),
            spp_for_sensor_noise=[
                int(np.ceil(spp * q))
                for q in np.quantile(ratio[..., c], [0.5, 0.95, 0.99])
            ],
            # z is each residual over its own pixel's spread; a Gaussian read with `seeds` samples has the excess
            # kurtosis -6 / (seeds + 1)
            excess_kurtosis=float((z**4).mean() / (z**2).mean() ** 2 - 3),
            excess_kurtosis_gaussian=-6 / (k + 1),
            largest_over_sensor_sigma=float(specks.max()),
            share_over_5_sensor_sigma=float((specks > 5).mean()),
            lag1_horizontal_vertical=lag,
        )
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("tags")
    ap.add_argument("x", type=int)
    ap.add_argument("y", type=int)
    ap.add_argument("w", type=int)
    ap.add_argument("h", type=int)
    ap.add_argument("out")
    ap.add_argument("--seeds", type=int, default=32)
    ap.add_argument("--spp", type=int, default=64)
    ap.add_argument("--threads", type=int, default=2)
    a = ap.parse_args()
    import scene as sc

    with open(a.scene) as f:
        spec = json.load(f)
    with open(a.tags) as f:
        tags = json.load(f)
    cam = spec["camera"]
    x, y = cam["crop"][0] + a.x, cam["crop"][1] + a.y
    with tempfile.TemporaryDirectory() as tmp:
        scene = sc.build(
            spec, sc.draw_alpha(list(spec["name"].encode())), tmp, a.threads
        )
        sc.film(
            scene,
            spec,
            cam["width"] * SCALE,
            cam["height"] * SCALE,
            cam["f"] * SCALE,
            tuple(v * SCALE for v in (x, y, a.w, a.h)),
        )
        renders, start = [], time.time()
        for k in range(a.seeds):
            renders.append(per_sensor_pixel(sc.shot(scene, 201 + k, a.spp, tmp), tags))
    out = statistics(np.array(renders), tags["ISO"], a.spp)
    out.update(
        scene=spec["name"],
        iso=tags["ISO"],
        seconds_per_sensor_pixel_and_spp=(time.time() - start)
        / (a.seeds * a.spp * renders[0].shape[0] * renders[0].shape[1]),
    )
    with open(a.out, "w") as f:
        json.dump(out, f, indent=1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
