#!/usr/bin/env python3
"""Why does the line scene differ with path guiding on and off? (scratch; python diag_guiding.py crop|exact ...)

crop on|off OUT MINUTES: the card's part of the line scene, seed after seed of 64 samples, each kept.
exact on|off OUT: two slabs against their exact values and the card patch against the check's expected value."""

import json
import os
import sys
import tempfile
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in ("..", "../../render", "../../detect"):
    sys.path.insert(0, os.path.join(HERE, folder))

import check  # noqa: E402
import scene as sc  # noqa: E402

import stage  # noqa: E402
import views  # noqa: E402

SCALE = 0.25


def crop(guiding, out, minutes):
    os.makedirs(out, exist_ok=True)
    draw = views.scene_of("line")
    spec = stage.spec(draw)
    corners = np.array(spec["truth"]["corners"]) * SCALE
    x0, y0 = (corners.min(0) - 4).astype(int)
    x1, y1 = (corners.max(0) + 4).astype(int)
    with tempfile.TemporaryDirectory() as tmp:
        blender = views.prepare(draw, spec, tmp, guiding=guiding)
        blender.view_layers[0].cycles.denoising_store_passes = False
        blender.render.use_persistent_data = True
        start, k = time.time(), 0
        while time.time() - start < 60 * minutes:
            get = views.shoot(
                blender,
                spec,
                tmp,
                64,
                5000 + k,
                SCALE,
                (int(x0), int(y0), int(x1 - x0), int(y1 - y0)),
            )
            np.savez_compressed(
                os.path.join(out, f"seed{k:03d}.npz"),
                **{g: get(f"Combined_{g}").astype("f4") for g in stage.GROUPS},
            )
            k += 1
            print(f"seed {k} after {time.time() - start:.0f} s", flush=True)


def exact(guiding, out):
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(HERE, "expected.json")) as f:
        expected = json.load(f)
    plain = check.cycles_scene

    def scene_with(case, threads):
        s = plain(case, threads)
        s.cycles.use_guiding = guiding
        return s

    check.cycles_scene = scene_with
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for name in ("slab-white", "slab-black", "card-patch"):
            if name == "card-patch":
                with open(os.path.join(HERE, "../../render/scenes/card_0056.json")) as f:
                    spec = json.load(f)
                scene = sc.build(spec, 0.2, tmp)
                cam = spec["camera"]
                x, y = cam["crop"][0] + 20, cam["crop"][1] + 30
                sc.film(scene, spec, cam["width"], cam["height"], cam["f"], (x, y, 40, 40))
                spp, seeds, channel = 1024, 8, 1
            else:
                which = "white6mm-ch1" if name == "slab-white" else "slab3"
                case = next(c for c in check.cases("slabs") if c["name"] == which)
                scene = check.cycles_scene(case, 0)
                spp, seeds, channel = case["spp"], 16, 0
            scene.cycles.device = "CPU"
            values = []
            for k in range(seeds):
                image = sc.shot(scene, 101 + k, spp, tmp)[..., channel]
                if name != "card-patch":
                    a, b = check.REGIONS["slab"]["all"]
                    image = image[:, a:b]
                values.append(float(image.mean()))
                v = np.array(values)
                if k:
                    want = expected[name]["all"]["value"]
                    se = v.std(ddof=1) / np.sqrt(len(v))
                    print(
                        f"{name} guiding {guiding}: {k + 1} seeds, {100 * (v.mean() / want - 1):+.3f} %"
                        f" +- {100 * se / want:.3f}",
                        flush=True,
                    )
            rows.append(dict(scene=name, spp=spp, values=values))
            with open(os.path.join(out, "exact.json"), "w") as f:
                json.dump(rows, f)


if __name__ == "__main__":
    what, on, out = sys.argv[1], sys.argv[2] == "on", sys.argv[3]
    crop(on, out, float(sys.argv[4])) if what == "crop" else exact(on, out)
