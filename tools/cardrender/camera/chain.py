#!/usr/bin/env python3
"""From a linear render to a RAW file the app reads. Interface and order: README.md here.

python chain.py SCENE_DIR TAGS.json OUT.dng [--glare SETTING] [--movement SIGMA ANGLE] [--distortion K1]
                [--no-noise] [--green-filter signal|noise]
                [--seed N]
Writes OUT.dng and OUT.dng.truth.json."""

import argparse
import json
import os
import time

import numpy as np

import colour
import dng
import optics
import params as p
import sensor


def load_scene(folder):
    """scene.json with its arrays; the lights are summed (light adds exactly)."""
    with open(os.path.join(folder, "scene.json")) as f:
        scene = json.load(f)
    total = lambda key: sum(
        np.load(os.path.join(folder, light[key])).astype("f4")
        * np.array(light.get("scale", [1, 1, 1]), "f4")
        for light in scene["lights"]
    )
    scene["fine"], scene["coarse"] = total("region"), total("frame")
    if scene.get("render_noise"):
        scene["render_noise"] = np.load(os.path.join(folder, scene["render_noise"]))
    return scene


def mosaic(scene, tags, glare=None, movement=None, distortion=None, filter_signal=True):
    """The noiseless light on each sensor pixel, in codes above black."""
    frame = optics.Frame(
        tags, scene.get("width", p.WIDTH), scene.get("height", p.HEIGHT)
    )
    s = int(scene["samples_per_px"])
    # one sample per px only for pictures that card detection alone reads (../detect): no colour is taken from them
    if s < 3 and not scene.get("detection_only"):
        raise ValueError("at least 3 samples per sensor px")
    region, border = scene["region"], int(scene["border"])
    fine, coarse = scene["fine"], scene["coarse"]
    x0, y0, rw, rh = region["x0"], region["y0"], region["w"], region["h"]
    if fine.shape != (rh * s, rw * s, 3):
        raise ValueError(f"region array {fine.shape} is not {(rh * s, rw * s, 3)}")
    want = (frame.h // p.COARSE + 2 * border, frame.w // p.COARSE + 2 * border, 3)
    if coarse.shape != want:
        raise ValueError(f"frame array {coarse.shape} is not {want}")
    to_cam = np.linalg.inv(colour.camera_to_srgb(tags)).astype("f4")
    fine, coarse = fine @ to_cam.T, coarse @ to_cam.T
    offsets = optics.path(movement)
    # support of the filters and shifts: rendered samples nearer the region's edge than this are not used
    trim = int(
        np.ceil(4 * max(p.SPREAD_SIGMA) + 2 + (movement[0] * 2 if movement else 0))
    )
    edge = -border * p.COARSE
    amp = 0.0 if glare is None else p.GLARE[glare]
    wide = None if glare in (None, "veil") else optics.glare_spread(coarse, glare)
    inner = coarse[border : coarse.shape[0] - border, border : coarse.shape[1] - border]

    out = np.zeros((frame.h, frame.w), "f4")
    y, x = np.mgrid[0 : frame.h, 0 : frame.w].astype("f4") + 0.5
    ux, uy = frame.undistort(x, y, distortion)
    near = (
        (ux >= x0 + trim)
        & (ux < x0 + rw - trim)
        & (uy >= y0 + trim)
        & (uy < y0 + rh - trim)
    )
    planes = {
        c: optics.spread(
            fine[..., c], c, s, filter_signal, scene.get("spread_scale", 1.0)
        )
        for c in range(3)
    }
    planes = {c: optics.spline(v) for c, v in planes.items()}
    sub = (np.arange(s, dtype="f4") + 0.5) / s - 0.5

    def finish(value, c, at_x, at_y):
        """Glare (6), then falloff (7, 8)."""
        if glare == "veil":
            value = value + np.float32(amp * inner[..., c].mean())
        elif wide is not None:
            gx, gy = frame.undistort(at_x, at_y, distortion)
            value = (1 - amp) * value + amp * optics.sample(
                wide[..., c], gx, gy, edge, edge, 1 / p.COARSE
            )
        return value * frame.falloff(at_x, at_y, c).astype("f4")

    for dy, dx, c in sensor.SITES:
        sx, sy = x[dy::2, dx::2], y[dy::2, dx::2]
        take = near[dy::2, dx::2]
        value = np.empty(sx.shape, "f4")
        far = ~take
        fx, fy = frame.undistort(sx[far], sy[far], distortion)
        light = 0
        for ox, oy in offsets:
            light = light + optics.sample(
                coarse[..., c], fx + ox, fy + oy, edge, edge, 1 / p.COARSE
            )
        value[far] = finish(light / len(offsets), c, sx[far], sy[far])
        nx, ny = sx[take], sy[take]
        light = np.zeros(nx.shape, "f4")
        for j in range(s):
            for i in range(s):
                px, py = nx + sub[i], ny + sub[j]
                for ox, oy in offsets:  # movement (9) is of the image on the sensor
                    qx, qy = frame.undistort(px + ox, py + oy, distortion)
                    qx, qy = frame.lateral(qx, qy, c)
                    light += optics.sample_spline(planes[c], qx, qy, x0, y0, s)
        value[take] = finish(
            light / (s * s * len(offsets)), c, nx, ny
        )  # pixel area (10)
        out[dy::2, dx::2] = value
    return out * p.SPAN


def noise_map(scene, tags):
    """The render noise's ratio to the sensor's at each sensor pixel: the region's map, nothing outside it. The
    falloff (7) that follows dims the light and its render noise, the sensor's noise less."""
    frame = optics.Frame(
        tags, scene.get("width", p.WIDTH), scene.get("height", p.HEIGHT)
    )
    out = np.zeros((frame.h, frame.w, 3), "f4")
    r = scene["region"]
    place = (slice(r["y0"], r["y0"] + r["h"]), slice(r["x0"], r["x0"] + r["w"]))
    y, x = np.mgrid[place].astype("f4") + 0.5
    for c in range(3):
        out[(*place, c)] = scene["render_noise"][..., c] * frame.falloff(x, y, c)
    return out


def run(
    scene,
    tags,
    iso=None,
    glare=None,
    movement=None,
    distortion=None,
    noise=True,
    seed=0,
    filter_signal=True,
):
    iso = tags["ISO"] if iso is None else iso
    m = mosaic(scene, tags, glare, movement, distortion, filter_signal)
    rendered = None
    if scene.get("render_noise") is not None:
        sigma = [optics.spread_sigma(c, filter_signal) for c in range(3)]
        rendered = (noise_map(scene, tags), sigma)
    raw = sensor.expose(
        m, iso, np.random.default_rng(seed), noise, filter_signal, rendered
    )
    truth = {
        "iso": iso,
        "glare": glare,
        "movement": movement,
        "distortion": "not applied (no measured value)"
        if distortion is None
        else distortion,
        "noise": noise,
        "render_noise_mean_ratio": None
        if scene.get("render_noise") is None
        else scene["render_noise"].mean((0, 1)).tolist(),
        "green_filter": "signal and noise" if filter_signal else "noise only",
        "seed": seed,
        "clipped": float((raw >= p.WHITE).mean()),
    }
    return raw, truth


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene")
    ap.add_argument("tags")
    ap.add_argument("out")
    ap.add_argument("--glare", choices=[str(k) for k in p.GLARE])
    ap.add_argument("--movement", nargs=2, type=float, metavar=("SIGMA", "ANGLE"))
    ap.add_argument("--distortion", type=float)
    ap.add_argument("--no-noise", action="store_true")
    ap.add_argument("--green-filter", choices=("signal", "noise"), default="signal")
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    start = time.time()
    with open(a.tags) as f:
        tags = json.load(f)
    glare = a.glare if a.glare in (None, "veil") else int(a.glare)
    raw, truth = run(
        load_scene(a.scene),
        tags,
        glare=glare,
        movement=a.movement,
        distortion=a.distortion,
        noise=not a.no_noise,
        seed=a.seed,
        filter_signal=a.green_filter == "signal",
    )
    dng.write(a.out, raw, tags)
    with open(a.out + ".truth.json", "w") as f:
        json.dump(truth, f, indent=1)
    print(f"{a.out}: {time.time() - start:.1f} s")


if __name__ == "__main__":
    main()
